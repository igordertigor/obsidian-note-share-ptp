// SPDX-License-Identifier: GPL-3.0-or-later
import { joinRoom } from 'trystero';
import * as Y from 'yjs';
import { APP_ID, SHARE_CONTROL_NAMESPACE } from '../constants';
import { withTurnConfig } from '../connectivity/room-options';
import type { TurnConfigRecord } from '../connectivity/turn-config';
import type { PairedDeviceRecord, ShareDescriptorMessage } from '../types';
import { decodeSyncEnvelope, encodeSyncEnvelope } from './sync-envelope';

type TrysteroRoom = ReturnType<typeof joinRoom>;

interface SyncAction {
	send: (
		data: Uint8Array,
		options?: { target?: string | string[] | null },
	) => Promise<void>;
	onMessage: (
		handler: (
			data: unknown,
			context: { peerId: string; userId: string },
		) => unknown,
	) => () => void;
}

interface ControlAction {
	send: (
		data: ShareDescriptorMessage,
		options?: { target?: string | string[] | null },
	) => Promise<void>;
	onMessage: (
		handler: (
			data: unknown,
			context: { peerId: string; userId: string },
		) => unknown,
	) => () => void;
}

export interface RemoteOrigin {
	readonly type: 'remote';
	readonly peerId: string;
	readonly userId: string;
}

export interface RoomSessionDeps {
	device: PairedDeviceRecord;
	getTurnConfig: () => TurnConfigRecord | null;
	getDoc: (shareId: string) => Y.Doc | undefined;
	getSharePath: (shareId: string) => string | undefined;
	isTrustedForShare: (shareId: string, userId: string) => boolean;
	onShareDescriptor: (
		shareId: string,
		path: string,
		peerUserId: string,
	) => void | Promise<void>;
	onRemoteUpdate: (
		shareId: string,
		update: Uint8Array,
		peerUserId: string,
		origin: RemoteOrigin,
	) => void | Promise<void>;
	logError: (message: string, error?: unknown) => void;
}

/**
 * One long-lived Trystero room for a paired device, multiplexing all notes
 * shared with that device over `sync:<shareId>` action namespaces.
 */
export class SyncRoomSession {
	private readonly room: TrysteroRoom;
	private readonly controlAction: ControlAction;
	private readonly actions = new Map<string, SyncAction>();
	private readonly actionUnsubs = new Map<string, () => void>();
	private readonly roomUnsubs: Array<() => void> = [];
	private readonly verifiedPeers = new Map<string, RemoteOrigin>();
	private closed = false;

	constructor(private readonly deps: RoomSessionDeps) {
		const { device } = deps;
		const baseConfig = {
			appId: APP_ID,
			identity: 'local' as const,
			password: device.pairRoomPassword,
		};
		this.room = joinRoom(
			withTurnConfig(baseConfig, deps.getTurnConfig()),
			device.pairRoomId,
		);
		this.controlAction = this.room.makeAction<ShareDescriptorMessage>(
			SHARE_CONTROL_NAMESPACE,
		);
		this.roomUnsubs.push(
			this.controlAction.onMessage((data, context) => {
				void this.handleControlMessage(
					data,
					context.peerId,
					context.userId,
				);
			}),
			this.room.onPeerJoin(
				(context) => this.handlePeerJoin(context.peerId, context.userId),
				{ replay: true },
			),
			this.room.onPeerLeave((context) => {
				this.verifiedPeers.delete(context.peerId);
			}),
			this.room.onError((error) => {
				if (error.code !== 'room-full') {
					this.deps.logError(`sync room error (${error.code})`, error);
				}
			}),
		);
	}

	hasShare(shareId: string): boolean {
		return this.actions.has(shareId);
	}

	getShareIds(): string[] {
		return Array.from(this.actions.keys());
	}

	/** Registers the share action and starts state-vector sync with peers. */
	addShare(shareId: string): void {
		if (this.closed) {
			return;
		}
		if (!this.actions.has(shareId)) {
			const action = this.room.makeAction<Uint8Array>(`sync:${shareId}`);
			const unsub = action.onMessage((data, context) => {
				void this.handleMessage(
					shareId,
					action,
					data,
					context.peerId,
					context.userId,
				);
			});
			this.actions.set(shareId, action);
			this.actionUnsubs.set(shareId, unsub);
		}
		for (const peerId of this.verifiedPeers.keys()) {
			this.sendShareToPeer(shareId, peerId);
		}
	}

	removeShare(shareId: string): void {
		const unsub = this.actionUnsubs.get(shareId);
		if (unsub) {
			try {
				unsub();
			} catch {
				// ignore
			}
		}
		this.actionUnsubs.delete(shareId);
		this.actions.delete(shareId);
	}

	/**
	 * Sends an update to every verified connected peer, optionally skipping the
	 * connection the update arrived on (used when forwarding remote updates).
	 */
	broadcastUpdate(
		shareId: string,
		update: Uint8Array,
		exclude?: RemoteOrigin,
	): void {
		const action = this.actions.get(shareId);
		if (!action || this.closed) {
			return;
		}
		const frame = encodeSyncEnvelope({ type: 'update', payload: update });
		for (const peerId of this.verifiedPeers.keys()) {
			if (
				exclude &&
				exclude.userId === this.deps.device.userId &&
				exclude.peerId === peerId
			) {
				continue;
			}
			void action.send(frame, { target: peerId }).catch((error) => {
				this.deps.logError('sync update send failed', error);
			});
		}
	}

	async close(): Promise<void> {
		if (this.closed) {
			return;
		}
		this.closed = true;
		for (const unsub of this.actionUnsubs.values()) {
			try {
				unsub();
			} catch {
				// ignore
			}
		}
		this.actionUnsubs.clear();
		this.actions.clear();
		for (const unsub of this.roomUnsubs) {
			try {
				unsub();
			} catch {
				// ignore
			}
		}
		this.roomUnsubs.length = 0;
		this.verifiedPeers.clear();
		try {
			await this.room.leave();
		} catch (error) {
			this.deps.logError('leaving sync room failed', error);
		}
	}

	private handlePeerJoin(peerId: string, userId: string): void {
		if (this.closed) {
			return;
		}
		// Verify the connecting peer's userId against the pinned record.
		if (userId !== this.deps.device.userId) {
			return;
		}
		if (!this.verifiedPeers.has(peerId)) {
			this.verifiedPeers.set(peerId, {
				type: 'remote',
				peerId,
				userId,
			});
		}
		for (const shareId of this.actions.keys()) {
			this.sendShareToPeer(shareId, peerId);
		}
	}

	private sendShareToPeer(shareId: string, peerId: string): void {
		const path = this.deps.getSharePath(shareId);
		if (path) {
			const descriptor: ShareDescriptorMessage = {
				kind: 'note-share-ptp/share-descriptor/v1',
				shareId,
				path,
			};
			void this.controlAction
				.send(descriptor, { target: peerId })
				.catch((error) => {
					this.deps.logError('share descriptor send failed', error);
				});
		}
		this.sendStateVector(shareId, peerId);
	}

	private async handleControlMessage(
		data: unknown,
		peerId: string,
		verifiedUserId: string,
	): Promise<void> {
		if (this.closed) {
			return;
		}
		const origin = this.verifiedPeers.get(peerId);
		if (
			!origin ||
			origin.userId !== verifiedUserId ||
			verifiedUserId !== this.deps.device.userId
		) {
			return;
		}
		if (typeof data !== 'object' || data === null) {
			return;
		}
		const candidate = data as Partial<ShareDescriptorMessage>;
		if (
			candidate.kind !== 'note-share-ptp/share-descriptor/v1' ||
			typeof candidate.shareId !== 'string' ||
			typeof candidate.path !== 'string'
		) {
			return;
		}
		try {
			await this.deps.onShareDescriptor(
				candidate.shareId,
				candidate.path,
				verifiedUserId,
			);
		} catch (error) {
			this.deps.logError('accepting share descriptor failed', error);
		}
	}

	private sendStateVector(shareId: string, peerId: string): void {
		const action = this.actions.get(shareId);
		const doc = this.deps.getDoc(shareId);
		if (!action || !doc || this.closed) {
			return;
		}
		const frame = encodeSyncEnvelope({
			type: 'state-vector',
			payload: Y.encodeStateVector(doc),
		});
		void action.send(frame, { target: peerId }).catch((error) => {
			this.deps.logError('state-vector send failed', error);
		});
	}

	private async handleMessage(
		shareId: string,
		action: SyncAction,
		data: unknown,
		peerId: string,
		verifiedUserId: string,
	): Promise<void> {
		if (this.closed) {
			return;
		}
		const origin = this.verifiedPeers.get(peerId);
		if (
			!origin ||
			origin.userId !== verifiedUserId ||
			verifiedUserId !== this.deps.device.userId
		) {
			return;
		}
		if (!this.deps.isTrustedForShare(shareId, verifiedUserId)) {
			return;
		}
		const envelope = decodeSyncEnvelope(data);
		const doc = this.deps.getDoc(shareId);
		if (!envelope || !doc) {
			return;
		}
		if (envelope.type === 'state-vector') {
			const update = Y.encodeStateAsUpdate(doc, envelope.payload);
			const frame = encodeSyncEnvelope({ type: 'update', payload: update });
			try {
				await action.send(frame, { target: peerId });
			} catch (error) {
				this.deps.logError('sync update response failed', error);
			}
			return;
		}
		try {
			await this.deps.onRemoteUpdate(
				shareId,
				envelope.payload,
				verifiedUserId,
				origin,
			);
		} catch (error) {
			this.deps.logError('applying remote update failed', error);
		}
	}
}
