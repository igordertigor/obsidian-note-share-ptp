// SPDX-License-Identifier: GPL-3.0-or-later
import { simpleDiffString } from 'lib0/diff';
import { TFile, normalizePath, type App, type TAbstractFile } from 'obsidian';
import * as Y from 'yjs';
import {
	MODIFY_DEBOUNCE_MS,
	WRITE_BACK_GUARD_TTL_MS,
} from '../constants';
import type { TurnConfigRecord } from '../connectivity/turn-config';
import type { SidecarStore } from '../sidecar/sidecar-store';
import type { SnapshotStore } from '../sidecar/snapshot-store';
import type { PendingShareRecord, SharedNoteRecord } from '../types';
import { normalizeNotePath } from '../utils/note-path';
import { generateShareId } from '../utils/random';
import { checkDestinationPath, type DestinationValidation } from './destination';
import { RoomManager } from './room-manager';
import type { RemoteOrigin } from './room-session';

export interface SyncEngineOptions {
	onPendingShareCreated?: (record: PendingShareRecord) => void;
	getTurnConfig?: () => TurnConfigRecord | null;
}

export interface AcceptPendingShareOptions {
	/** Must be true to replace an unrelated existing file at the destination. */
	overwrite?: boolean;
}

interface NoteRuntime {
	shareId: string;
	doc: Y.Doc;
	ytext: Y.Text;
	lastObservedText: string;
	guard: { content: string; expiresAt: number } | null;
	snapshotEncoder: () => Uint8Array;
	updateHandler: (update: Uint8Array, origin: unknown) => void;
}

/**
 * Yjs-per-note sync engine: diff-on-save capture, apply-remote merge and
 * write-back, sidecar bookkeeping, and vault rename/delete handling.
 */
export class SyncEngine {
	private readonly runtimes = new Map<string, NoteRuntime>();
	private readonly modifyTimers = new Map<string, number>();
	private readonly pendingUpdateListeners = new Set<(shareId: string) => void>();
	private readonly rooms: RoomManager;
	private disposed = false;

	constructor(
		private readonly app: App,
		private readonly sidecar: SidecarStore,
		private readonly snapshots: SnapshotStore,
		private readonly options: SyncEngineOptions = {},
	) {
		this.rooms = new RoomManager({
			sidecar,
			getTurnConfig: () => options.getTurnConfig?.() ?? null,
			getDoc: (shareId) => this.runtimes.get(shareId)?.doc,
			getSharePath: (shareId) => this.sidecar.getShare(shareId)?.path,
			isTrustedForShare: (shareId, userId) =>
				this.isTrustedForShare(shareId, userId),
			onShareDescriptor: (shareId, path, peerUserId) =>
				this.acceptIncomingShare(shareId, path, peerUserId),
			onRemoteUpdate: (shareId, update, peerUserId, origin) =>
				this.applyRemoteUpdate(shareId, update, peerUserId, origin),
			logError: (message, error) => {
				console.error(`[note-share-ptp] ${message}`, error);
			},
		});
	}

	/** Reconciles joined paired-device rooms (called after pairing completes). */
	refreshRooms(): void {
		if (!this.disposed) {
			this.rooms.reconcile();
		}
	}

	/**
	 * Recreates active paired-device room sessions so updated TURN settings take
	 * effect without restarting the plugin. Note/sidecar state is untouched.
	 */
	async restartRooms(): Promise<void> {
		if (!this.disposed) {
			await this.rooms.restartSessions();
		}
	}

	/**
	 * Restores persisted shared notes (active and pending) and joins needed
	 * paired-device rooms.
	 */
	async initialize(): Promise<void> {
		for (const share of this.sidecar.listShares()) {
			if (!this.runtimes.has(share.shareId)) {
				await this.loadRuntime(share);
			}
		}
		for (const pending of this.sidecar.listPendingShares()) {
			if (!this.runtimes.has(pending.shareId)) {
				await this.loadPendingRuntime(pending);
			}
		}
		this.rooms.reconcile();
	}

	/** Starts sharing a note, or adds peers to an already-shared note. */
	async shareNote(
		rawPath: string,
		requestedPeerUserIds: string[],
	): Promise<void> {
		const path = normalizeNotePath(rawPath);
		if (!path) {
			throw new Error(
				'Only Markdown (.md) notes outside hidden folders can be shared',
			);
		}
		const peers = Array.from(new Set(requestedPeerUserIds)).filter((userId) =>
			Boolean(this.sidecar.getPairedDevice(userId)),
		);
		if (peers.length === 0) {
			throw new Error('No paired devices selected');
		}

		const existing = this.sidecar.getShareByPath(path);
		if (existing) {
			if (!this.runtimes.has(existing.shareId)) {
				await this.loadRuntime(existing);
			}
			for (const userId of peers) {
				await this.sidecar.addPeerToShare(existing.shareId, userId);
			}
			this.rooms.reconcile();
			return;
		}

		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			throw new Error(`Note not found: ${path}`);
		}
		const initialText = await this.app.vault.read(file);
		const shareId = this.allocateShareId();
		const doc = new Y.Doc();
		const ytext = doc.getText('body');
		if (initialText.length > 0) {
			doc.transact(() => {
				ytext.insert(0, initialText);
			}, 'seed');
		}
		const runtime = this.createRuntime(shareId, doc, ytext, initialText);
		this.runtimes.set(shareId, runtime);
		const record: SharedNoteRecord = {
			shareId,
			path,
			peers,
			createdAt: Date.now(),
		};
		try {
			await this.sidecar.addShare(record);
		} catch (error) {
			this.disposeRuntime(runtime);
			throw error;
		}
		try {
			await this.snapshots.flush(shareId, runtime.snapshotEncoder);
		} catch (error) {
			console.error('[note-share-ptp] initial snapshot write failed', error);
		}
		this.rooms.reconcile();
	}

	/** Vault 'modify' event: debounced diff-on-save for shared notes. */
	handleVaultModify(file: TAbstractFile): void {
		if (this.disposed || !(file instanceof TFile)) {
			return;
		}
		const share = this.sidecar.getShareByPath(file.path);
		if (!share || !this.runtimes.has(share.shareId)) {
			return;
		}
		this.clearModifyTimer(share.shareId);
		const shareId = share.shareId;
		const timer = window.setTimeout(() => {
			this.modifyTimers.delete(shareId);
			void this.processLocalModify(shareId).catch((error) => {
				console.error('[note-share-ptp] local modify failed', error);
			});
		}, MODIFY_DEBOUNCE_MS);
		this.modifyTimers.set(shareId, timer);
	}

	/** Vault 'rename' event: keeps the path <-> shareId table current. */
	async handleVaultRename(
		file: TAbstractFile,
		oldPath: string,
	): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (file instanceof TFile) {
			await this.sidecar.renameSharePath(oldPath, file.path);
			return;
		}
		// Folder rename/move: update all shared notes nested beneath it.
		const prefix = oldPath.endsWith('/') ? oldPath : `${oldPath}/`;
		const nested = this.sidecar
			.listShares()
			.filter((share) => share.path.startsWith(prefix));
		for (const share of nested) {
			const suffix = share.path.slice(prefix.length);
			await this.sidecar.renameSharePath(
				share.path,
				normalizePath(`${file.path}/${suffix}`),
			);
		}
	}

	/** Vault 'delete' event: stops syncing the deleted note going forward. */
	async handleVaultDelete(file: TAbstractFile): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (file instanceof TFile) {
			const share = await this.sidecar.removeShareByPath(file.path);
			if (share) {
				await this.removeShareRuntime(share.shareId);
			}
			return;
		}
		const prefix = file.path.endsWith('/') ? file.path : `${file.path}/`;
		const nested = this.sidecar
			.listShares()
			.filter((share) => share.path.startsWith(prefix));
		for (const share of nested) {
			const removed = await this.sidecar.removeShareByPath(share.path);
			if (removed) {
				await this.removeShareRuntime(removed.shareId);
			}
		}
	}

	private async removeShareRuntime(shareId: string): Promise<void> {
		this.clearModifyTimer(shareId);
		this.rooms.reconcile();
		const runtime = this.runtimes.get(shareId);
		if (runtime) {
			this.disposeRuntime(runtime);
		}
		await this.snapshots.remove(shareId);
	}

	/** Flushes pending snapshots and leaves all joined rooms on unload. */
	async shutdown(): Promise<void> {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		for (const timer of this.modifyTimers.values()) {
			window.clearTimeout(timer);
		}
		this.modifyTimers.clear();
		this.pendingUpdateListeners.clear();
		try {
			await this.snapshots.flushAll();
		} catch (error) {
			console.error('[note-share-ptp] snapshot flush failed', error);
		}
		for (const runtime of Array.from(this.runtimes.values())) {
			this.disposeRuntime(runtime);
		}
		await this.rooms.shutdown();
	}

	/**
	 * Handles a share descriptor: an unknown shareId becomes a durable pending
	 * record with a buffered runtime; nothing is written to the vault until the
	 * user accepts it. Re-announcements are no-ops (except adding a peer to an
	 * already-active share, as before).
	 */
	private async acceptIncomingShare(
		shareId: string,
		rawPath: string,
		peerUserId: string,
	): Promise<void> {
		if (this.disposed || !/^[0-9A-Za-z]{16}$/.test(shareId)) {
			return;
		}
		const path = normalizeNotePath(rawPath);
		if (!path) {
			return;
		}
		const existing = this.sidecar.getShare(shareId);
		if (existing) {
			if (existing.path !== path) {
				return;
			}
			if (!existing.peers.includes(peerUserId)) {
				await this.sidecar.addPeerToShare(shareId, peerUserId);
				this.rooms.reconcile();
			}
			return;
		}
		const pending = this.sidecar.getPendingShare(shareId);
		if (pending) {
			if (pending.senderUserId !== peerUserId) {
				return;
			}
			if (!this.runtimes.has(shareId)) {
				await this.loadPendingRuntime(pending);
				this.rooms.reconcile();
			}
			return;
		}
		if (this.sidecar.getShareByPath(path)) {
			return;
		}
		const doc = new Y.Doc();
		const ytext = doc.getText('body');
		const snapshot = await this.snapshots.read(shareId);
		if (snapshot) {
			try {
				Y.applyUpdate(doc, snapshot, 'snapshot');
			} catch {
				// Ignore an unrelated/corrupt snapshot for a new incoming share.
			}
		}
		const runtime = this.createRuntime(
			shareId,
			doc,
			ytext,
			ytext.toJSON(),
		);
		this.runtimes.set(shareId, runtime);
		const record: PendingShareRecord = {
			shareId,
			suggestedPath: path,
			senderUserId: peerUserId,
			createdAt: Date.now(),
		};
		try {
			await this.sidecar.addPendingShare(record);
		} catch (error) {
			this.disposeRuntime(runtime);
			throw error;
		}
		this.rooms.reconcile();
		this.options.onPendingShareCreated?.(record);
	}

	/** Restores a pending share's buffered Yjs runtime from its snapshot. */
	private async loadPendingRuntime(
		pending: PendingShareRecord,
	): Promise<void> {
		const doc = new Y.Doc();
		const ytext = doc.getText('body');
		const snapshot = await this.snapshots.read(pending.shareId);
		if (snapshot) {
			try {
				Y.applyUpdate(doc, snapshot, 'snapshot');
			} catch (error) {
				console.error(
					`[note-share-ptp] ignoring corrupt snapshot for pending ${pending.shareId}`,
					error,
				);
			}
		}
		const runtime = this.createRuntime(
			pending.shareId,
			doc,
			ytext,
			ytext.toJSON(),
		);
		this.runtimes.set(pending.shareId, runtime);
	}

	/** Current merged content of a pending share, for preview rendering. */
	getPendingPreview(shareId: string): string {
		return this.runtimes.get(shareId)?.ytext.toJSON() ?? '';
	}

	/** Subscribes to content changes on pending shares; returns an unsubscribe. */
	onPendingShareUpdate(listener: (shareId: string) => void): () => void {
		this.pendingUpdateListeners.add(listener);
		return () => {
			this.pendingUpdateListeners.delete(listener);
		};
	}

	/** Validates a chosen destination path for a pending share acceptance. */
	validateDestination(rawPath: string): DestinationValidation {
		return checkDestinationPath(rawPath, {
			getShareByPath: (path) => this.sidecar.getShareByPath(path),
			getAbstractFileByPath: (path) =>
				this.app.vault.getAbstractFileByPath(path),
		});
	}

	/**
	 * Promotes a pending share to an active share: writes the buffered content
	 * to the chosen destination, creates the active record, and removes the
	 * pending record. The already-running Y.Doc continues syncing.
	 */
	async acceptPendingShare(
		shareId: string,
		rawDestination: string,
		options: AcceptPendingShareOptions = {},
	): Promise<SharedNoteRecord> {
		const pending = this.sidecar.getPendingShare(shareId);
		if (!pending) {
			throw new Error(`Pending share ${shareId} not found`);
		}
		const check = this.validateDestination(rawDestination);
		if (check.kind === 'invalid' || check.kind === 'active-share') {
			throw new Error(check.message);
		}
		if (check.kind === 'existing-file' && !options.overwrite) {
			throw new Error(
				`A note already exists at "${check.path}". Explicit overwrite confirmation is required.`,
			);
		}
		if (!this.runtimes.has(shareId)) {
			await this.loadPendingRuntime(pending);
		}
		const runtime = this.runtimes.get(shareId);
		if (!runtime) {
			throw new Error(`Pending share ${shareId} has no runtime`);
		}
		const destination = check.path;
		const content = runtime.ytext.toJSON();
		const existing = this.app.vault.getAbstractFileByPath(destination);
		if (existing && !(existing instanceof TFile)) {
			throw new Error(`Destination is not a note file: ${destination}`);
		}
		runtime.lastObservedText = content;
		runtime.guard = {
			content,
			expiresAt: Date.now() + WRITE_BACK_GUARD_TTL_MS,
		};
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, content);
		} else {
			await this.app.vault.create(destination, content);
		}
		const record: SharedNoteRecord = {
			shareId,
			path: destination,
			peers: [pending.senderUserId],
			createdAt: pending.createdAt,
		};
		await this.sidecar.addShare(record);
		await this.sidecar.removePendingShare(shareId);
		this.rooms.reconcile();
		return record;
	}

	private async loadRuntime(share: SharedNoteRecord): Promise<void> {
		const doc = new Y.Doc();
		const ytext = doc.getText('body');
		let loadedSnapshot = false;
		const snapshot = await this.snapshots.read(share.shareId);
		if (snapshot) {
			try {
				Y.applyUpdate(doc, snapshot, 'snapshot');
				loadedSnapshot = true;
			} catch (error) {
				console.error(
					`[note-share-ptp] ignoring corrupt snapshot for ${share.shareId}`,
					error,
				);
			}
		}
		const diskText = await this.readTextAtPath(share.path);
		if (!loadedSnapshot && diskText !== null && diskText.length > 0) {
			doc.transact(() => {
				ytext.insert(0, diskText);
			}, 'seed');
		}
		const runtime = this.createRuntime(
			share.shareId,
			doc,
			ytext,
			ytext.toJSON(),
		);
		this.runtimes.set(share.shareId, runtime);
		// Reconcile edits made to the file while the plugin was not running.
		if (
			loadedSnapshot &&
			diskText !== null &&
			diskText !== runtime.lastObservedText
		) {
			this.applyLocalText(runtime, diskText);
		}
	}

	private createRuntime(
		shareId: string,
		doc: Y.Doc,
		ytext: Y.Text,
		lastObservedText: string,
	): NoteRuntime {
		const runtime: NoteRuntime = {
			shareId,
			doc,
			ytext,
			lastObservedText,
			guard: null,
			snapshotEncoder: () => Y.encodeStateAsUpdate(doc),
			updateHandler: () => undefined,
		};
		runtime.updateHandler = (update, origin) => {
			this.handleDocUpdate(runtime, update, origin);
		};
		doc.on('update', runtime.updateHandler);
		return runtime;
	}

	private handleDocUpdate(
		runtime: NoteRuntime,
		update: Uint8Array,
		origin: unknown,
	): void {
		if (this.disposed) {
			return;
		}
		if (origin === 'local') {
			this.snapshots.schedule(runtime.shareId, runtime.snapshotEncoder);
			this.rooms.broadcastUpdate(runtime.shareId, update);
			return;
		}
		if (isRemoteOrigin(origin)) {
			// Forward to other connected peers, but never back over the link
			// the update arrived on.
			this.rooms.broadcastUpdate(runtime.shareId, update, origin);
		}
	}

	private async processLocalModify(shareId: string): Promise<void> {
		const runtime = this.runtimes.get(shareId);
		const share = this.sidecar.getShare(shareId);
		if (!runtime || !share || this.disposed) {
			return;
		}
		const file = this.app.vault.getAbstractFileByPath(share.path);
		if (!(file instanceof TFile)) {
			return;
		}
		const newText = await this.app.vault.read(file);
		const now = Date.now();
		if (runtime.guard) {
			if (now <= runtime.guard.expiresAt && newText === runtime.guard.content) {
				runtime.guard = null;
				runtime.lastObservedText = newText;
				return;
			}
			// Any other write means the guard no longer describes the file.
			runtime.guard = null;
		}
		if (newText === runtime.lastObservedText) {
			return;
		}
		this.applyLocalText(runtime, newText);
	}

	private applyLocalText(runtime: NoteRuntime, newText: string): boolean {
		const oldText = runtime.lastObservedText;
		if (oldText === newText) {
			return false;
		}
		const diff = simpleDiffString(oldText, newText);
		if (diff.remove === 0 && diff.insert.length === 0) {
			runtime.lastObservedText = newText;
			return false;
		}
		runtime.lastObservedText = newText;
		runtime.doc.transact(() => {
			if (diff.remove > 0) {
				runtime.ytext.delete(diff.index, diff.remove);
			}
			if (diff.insert.length > 0) {
				runtime.ytext.insert(diff.index, diff.insert);
			}
		}, 'local');
		return true;
	}

	private async applyRemoteUpdate(
		shareId: string,
		update: Uint8Array,
		peerUserId: string,
		origin: RemoteOrigin,
	): Promise<void> {
		const runtime = this.runtimes.get(shareId);
		const share = this.sidecar.getShare(shareId);
		const pending = this.sidecar.getPendingShare(shareId);
		if (!runtime || (!share && !pending) || this.disposed) {
			return;
		}
		if (!this.isTrustedForShare(shareId, peerUserId)) {
			return;
		}
		const beforeText = runtime.ytext.toJSON();
		let changed = false;
		const onChange = () => {
			changed = true;
		};
		runtime.doc.on('update', onChange);
		try {
			Y.applyUpdate(runtime.doc, update, origin);
		} finally {
			runtime.doc.off('update', onChange);
		}
		if (!changed) {
			return;
		}
		const afterText = runtime.ytext.toJSON();
		try {
			await this.snapshots.flush(shareId, runtime.snapshotEncoder);
		} catch (error) {
			console.error('[note-share-ptp] snapshot flush failed', error);
		}
		if (pending) {
			if (afterText !== beforeText) {
				for (const listener of this.pendingUpdateListeners) {
					listener(shareId);
				}
			}
			return;
		}
		if (afterText !== beforeText) {
			await this.writeBack(runtime, afterText);
		}
	}

	private async writeBack(
		runtime: NoteRuntime,
		content: string,
	): Promise<void> {
		const share = this.sidecar.getShare(runtime.shareId);
		if (!share) {
			return;
		}
		const sharePath = normalizeNotePath(share.path);
		if (!sharePath) {
			return;
		}
		const existing = this.app.vault.getAbstractFileByPath(sharePath);
		runtime.lastObservedText = content;
		runtime.guard = {
			content,
			expiresAt: Date.now() + WRITE_BACK_GUARD_TTL_MS,
		};
		try {
			if (existing instanceof TFile) {
				await this.app.vault.modify(existing, content);
			} else if (!existing) {
				await this.app.vault.create(sharePath, content);
			}
		} catch (error) {
			console.error('[note-share-ptp] writing remote edit failed', error);
		}
	}

	private isTrustedForShare(shareId: string, userId: string): boolean {
		const paired = this.sidecar.getPairedDevice(userId);
		if (!paired || paired.userId !== userId) {
			return false;
		}
		const share = this.sidecar.getShare(shareId);
		if (share) {
			return share.peers.includes(userId);
		}
		const pending = this.sidecar.getPendingShare(shareId);
		return Boolean(pending && pending.senderUserId === userId);
	}

	private allocateShareId(): string {
		let shareId = generateShareId();
		while (this.sidecar.getShare(shareId)) {
			shareId = generateShareId();
		}
		return shareId;
	}

	private async readTextAtPath(path: string): Promise<string | null> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			return null;
		}
		try {
			return await this.app.vault.read(file);
		} catch {
			return null;
		}
	}

	private disposeRuntime(runtime: NoteRuntime): void {
		this.clearModifyTimer(runtime.shareId);
		try {
			runtime.doc.off('update', runtime.updateHandler);
			runtime.doc.destroy();
		} catch (error) {
			console.error('[note-share-ptp] disposing doc failed', error);
		}
		this.runtimes.delete(runtime.shareId);
	}

	private clearModifyTimer(shareId: string): void {
		const timer = this.modifyTimers.get(shareId);
		if (timer !== undefined) {
			window.clearTimeout(timer);
			this.modifyTimers.delete(shareId);
		}
	}
}

function isRemoteOrigin(origin: unknown): origin is RemoteOrigin {
	return (
		typeof origin === 'object' &&
		origin !== null &&
		(origin as { type?: unknown }).type === 'remote'
	);
}
