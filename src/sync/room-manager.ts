// SPDX-License-Identifier: GPL-3.0-or-later
import type * as Y from 'yjs';
import type { TurnConfigRecord } from '../connectivity/turn-config';
import type { SidecarStore } from '../sidecar/sidecar-store';
import type { PairedDeviceRecord } from '../types';
import { SyncRoomSession, type RemoteOrigin } from './room-session';

export interface RoomManagerDeps {
	sidecar: SidecarStore;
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
 * Owns the per-paired-device room sessions. A paired device's long-lived room
 * stays joined so note shares can always be announced to it; notes shared
 * with that device multiplex over the room on `sync:<shareId>` actions.
 */
export class RoomManager {
	private readonly sessions = new Map<string, SyncRoomSession>();
	private restarting = false;

	constructor(private readonly deps: RoomManagerDeps) {}

	/**
	 * Brings joined rooms/actions in line with the sidecar's current shares,
	 * including pending shares that still receive sync traffic.
	 */
	reconcile(): void {
		const shares = this.deps.sidecar.listShares();
		const sharesByDevice = new Map<string, string[]>();
		// Every paired device keeps its room open so share announcements can
		// reach it even before this side has any shared note with it.
		for (const device of this.deps.sidecar.listPairedDevices()) {
			sharesByDevice.set(device.userId, []);
		}
		for (const share of shares) {
			for (const userId of share.peers) {
				const list = sharesByDevice.get(userId);
				if (list) {
					list.push(share.shareId);
				}
			}
		}
		for (const pending of this.deps.sidecar.listPendingShares()) {
			const list = sharesByDevice.get(pending.senderUserId);
			if (list) {
				list.push(pending.shareId);
			}
		}

		for (const [userId, session] of Array.from(this.sessions.entries())) {
			const device = this.deps.sidecar.getPairedDevice(userId);
			if (!device) {
				this.sessions.delete(userId);
				void session.close();
				continue;
			}
			const deviceShares = sharesByDevice.get(userId) ?? [];
			sharesByDevice.set(userId, deviceShares);
			const desired = new Set(deviceShares);
			for (const shareId of deviceShares) {
				if (!session.hasShare(shareId)) {
					session.addShare(shareId);
				}
			}
			// Remove actions for shares that no longer include this device.
			for (const shareId of session.getShareIds()) {
				if (!desired.has(shareId)) {
					session.removeShare(shareId);
				}
			}
		}

		for (const [userId, deviceShares] of sharesByDevice) {
			if (this.sessions.has(userId)) {
				continue;
			}
			const device = this.deps.sidecar.getPairedDevice(userId);
			if (!device) {
				continue;
			}
			try {
				const session = this.createSession(device);
				this.sessions.set(userId, session);
				for (const shareId of deviceShares) {
					session.addShare(shareId);
				}
			} catch (error) {
				this.deps.logError(`joining room for device ${userId} failed`, error);
			}
		}
	}

	broadcastUpdate(
		shareId: string,
		update: Uint8Array,
		exclude?: RemoteOrigin,
	): void {
		for (const session of this.sessions.values()) {
			if (session.hasShare(shareId)) {
				session.broadcastUpdate(shareId, update, exclude);
			}
		}
	}

	/**
	 * Closes all joined paired-device rooms and rejoins them with the current
	 * room options (used after the TURN configuration changes).
	 */
	async restartSessions(): Promise<void> {
		if (this.restarting) {
			return;
		}
		this.restarting = true;
		try {
			const sessions = Array.from(this.sessions.values());
			this.sessions.clear();
			await Promise.all(sessions.map((session) => session.close()));
			this.reconcile();
		} finally {
			this.restarting = false;
		}
	}

	async shutdown(): Promise<void> {
		const sessions = Array.from(this.sessions.values());
		this.sessions.clear();
		await Promise.all(sessions.map((session) => session.close()));
	}

	private createSession(device: PairedDeviceRecord): SyncRoomSession {
		return new SyncRoomSession({
			device,
			getTurnConfig: this.deps.getTurnConfig,
			getDoc: this.deps.getDoc,
			getSharePath: this.deps.getSharePath,
			isTrustedForShare: this.deps.isTrustedForShare,
			onShareDescriptor: this.deps.onShareDescriptor,
			onRemoteUpdate: this.deps.onRemoteUpdate,
			logError: this.deps.logError,
		});
	}
}
