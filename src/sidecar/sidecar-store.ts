// SPDX-License-Identifier: GPL-3.0-or-later
import type {
	DeviceIdentityRecord,
	PairedDeviceRecord,
	PendingShareRecord,
	SharedNoteRecord,
	SidecarIndex,
} from '../types';

export type SidecarPersistFn = (index: SidecarIndex) => Promise<void>;

const EMPTY_INDEX: SidecarIndex = {
	version: 1,
	identity: null,
	pairedDevices: {},
	shares: {},
	pendingShares: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizePairedDevices(
	raw: unknown,
): Record<string, PairedDeviceRecord> {
	const out: Record<string, PairedDeviceRecord> = {};
	if (!isRecord(raw)) {
		return out;
	}
	for (const [key, value] of Object.entries(raw)) {
		if (!isRecord(value)) {
			continue;
		}
		const {
			userId,
			nickname,
			pairRoomId,
			pairRoomPassword,
			pairedAt,
		} = value;
		if (
			typeof userId !== 'string' ||
			typeof nickname !== 'string' ||
			typeof pairRoomId !== 'string' ||
			typeof pairRoomPassword !== 'string' ||
			typeof pairedAt !== 'number'
		) {
			continue;
		}
		out[key] = { userId, nickname, pairRoomId, pairRoomPassword, pairedAt };
	}
	return out;
}

function sanitizeShares(raw: unknown): Record<string, SharedNoteRecord> {
	const out: Record<string, SharedNoteRecord> = {};
	if (!isRecord(raw)) {
		return out;
	}
	for (const [key, value] of Object.entries(raw)) {
		if (!isRecord(value)) {
			continue;
		}
		const { shareId, path, peers, createdAt } = value;
		if (
			typeof shareId !== 'string' ||
			typeof path !== 'string' ||
			!Array.isArray(peers) ||
			typeof createdAt !== 'number'
		) {
			continue;
		}
		const validPeers = peers.filter(
			(peer): peer is string => typeof peer === 'string',
		);
		out[key] = { shareId, path, peers: validPeers, createdAt };
	}
	return out;
}

function sanitizePendingShares(
	raw: unknown,
): Record<string, PendingShareRecord> {
	const out: Record<string, PendingShareRecord> = {};
	if (!isRecord(raw)) {
		return out;
	}
	for (const [key, value] of Object.entries(raw)) {
		if (!isRecord(value)) {
			continue;
		}
		const { shareId, suggestedPath, senderUserId, createdAt } = value;
		if (
			typeof shareId !== 'string' ||
			typeof suggestedPath !== 'string' ||
			typeof senderUserId !== 'string' ||
			typeof createdAt !== 'number'
		) {
			continue;
		}
		out[key] = { shareId, suggestedPath, senderUserId, createdAt };
	}
	return out;
}

function sanitizeIdentity(raw: unknown): DeviceIdentityRecord | null {
	if (!isRecord(raw)) {
		return null;
	}
	const { userId, displayName } = raw;
	if (typeof userId !== 'string' || typeof displayName !== 'string') {
		return null;
	}
	return { userId, displayName };
}

/** Normalizes persisted data loaded from data.json into a valid index. */
export function normalizeSidecarIndex(raw: unknown): SidecarIndex {
	if (!isRecord(raw)) {
		return {
			...EMPTY_INDEX,
			pairedDevices: {},
			shares: {},
			pendingShares: {},
		};
	}
	return {
		version: 1,
		identity: sanitizeIdentity(raw.identity),
		pairedDevices: sanitizePairedDevices(raw.pairedDevices),
		shares: sanitizeShares(raw.shares),
		pendingShares: sanitizePendingShares(raw.pendingShares),
	};
}

/**
 * Local sidecar for relationship state and the path <-> shareId table.
 * Persisted as JSON through the plugin's loadData()/saveData() mechanism.
 */
export class SidecarStore {
	private index: SidecarIndex;
	private saveChain: Promise<void> = Promise.resolve();

	constructor(
		private readonly persist: SidecarPersistFn,
		raw?: unknown,
	) {
		this.index = normalizeSidecarIndex(raw);
	}

	/** Returns a snapshot of the current index (treat as read-only). */
	get data(): SidecarIndex {
		return this.index;
	}

	async setIdentity(identity: DeviceIdentityRecord): Promise<void> {
		this.index.identity = identity;
		await this.save();
	}

	updateDisplayName(displayName: string): void {
		if (this.index.identity) {
			this.index.identity.displayName = displayName;
		}
	}

	listPairedDevices(): PairedDeviceRecord[] {
		return Object.values(this.index.pairedDevices);
	}

	getPairedDevice(userId: string): PairedDeviceRecord | undefined {
		return this.index.pairedDevices[userId];
	}

	async upsertPairedDevice(record: PairedDeviceRecord): Promise<void> {
		this.index.pairedDevices[record.userId] = record;
		await this.save();
	}

	/** Changes only the local nickname; identity, room creds and shares stay. */
	async renamePairedDevice(
		userId: string,
		nickname: string,
	): Promise<boolean> {
		const record = this.index.pairedDevices[userId];
		if (!record) {
			return false;
		}
		record.nickname = nickname;
		await this.save();
		return true;
	}

	listShares(): SharedNoteRecord[] {
		return Object.values(this.index.shares);
	}

	getShare(shareId: string): SharedNoteRecord | undefined {
		return this.index.shares[shareId];
	}

	getShareByPath(path: string): SharedNoteRecord | undefined {
		for (const share of Object.values(this.index.shares)) {
			if (share.path === path) {
				return share;
			}
		}
		return undefined;
	}

	async addShare(record: SharedNoteRecord): Promise<void> {
		if (this.index.shares[record.shareId]) {
			throw new Error(`Share ${record.shareId} already exists`);
		}
		this.index.shares[record.shareId] = record;
		await this.save();
	}

	async addPeerToShare(shareId: string, peerUserId: string): Promise<void> {
		const share = this.index.shares[shareId];
		if (!share || share.peers.includes(peerUserId)) {
			return;
		}
		share.peers.push(peerUserId);
		await this.save();
	}

	/** Updates the path for a share on rename. Returns true if updated. */
	async renameSharePath(oldPath: string, newPath: string): Promise<boolean> {
		const share = this.getShareByPath(oldPath);
		if (!share) {
			return false;
		}
		// A copy/other file already tracked at newPath is left untouched.
		if (this.getShareByPath(newPath)) {
			return false;
		}
		share.path = newPath;
		await this.save();
		return true;
	}

	/** Removes the share entry at path. Returns the removed record if any. */
	async removeShareByPath(path: string): Promise<SharedNoteRecord | null> {
		const share = this.getShareByPath(path);
		if (!share) {
			return null;
		}
		delete this.index.shares[share.shareId];
		await this.save();
		return share;
	}

	listPendingShares(): PendingShareRecord[] {
		return Object.values(this.index.pendingShares);
	}

	getPendingShare(shareId: string): PendingShareRecord | undefined {
		return this.index.pendingShares[shareId];
	}

	async addPendingShare(record: PendingShareRecord): Promise<void> {
		if (this.index.pendingShares[record.shareId]) {
			throw new Error(`Pending share ${record.shareId} already exists`);
		}
		if (this.index.shares[record.shareId]) {
			throw new Error(`Share ${record.shareId} already exists`);
		}
		this.index.pendingShares[record.shareId] = record;
		await this.save();
	}

	async removePendingShare(shareId: string): Promise<PendingShareRecord | null> {
		const pending = this.index.pendingShares[shareId];
		if (!pending) {
			return null;
		}
		delete this.index.pendingShares[shareId];
		await this.save();
		return pending;
	}

	/** Devices that need a room joined because at least one share uses them. */
	neededPeerUserIds(): Set<string> {
		const needed = new Set<string>();
		for (const share of Object.values(this.index.shares)) {
			for (const peer of share.peers) {
				needed.add(peer);
			}
		}
		return needed;
	}

	private cloneIndex(): SidecarIndex {
		return JSON.parse(JSON.stringify(this.index)) as SidecarIndex;
	}

	private save(): Promise<void> {
		const snapshot = this.cloneIndex();
		const write = this.saveChain
			.catch(() => undefined)
			.then(() => this.persist(snapshot));
		this.saveChain = write.catch(() => undefined);
		return write;
	}
}
