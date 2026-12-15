// SPDX-License-Identifier: GPL-3.0-or-later
import { joinRoom } from 'trystero';
import {
	APP_ID,
	PAIRING_INITIATOR_TTL_MS,
	PAIRING_JOINER_TTL_MS,
} from '../constants';
import type { TurnConfigRecord } from '../connectivity/turn-config';
import { withTurnConfig } from '../connectivity/room-options';
import type { SidecarStore } from '../sidecar/sidecar-store';
import type {
	PairingHello,
	PairRoomCredentials,
	PairedDeviceRecord,
} from '../types';
import {
	generatePairingCode,
	generatePairRoomToken,
	isValidPairingCode,
	normalizePairingCode,
} from '../utils/random';

export type PairingRole = 'initiator' | 'joiner';

export type PairingStatus =
	| {
			state: 'waiting';
			role: PairingRole;
			code: string;
			expiresAt: number;
	  }
	| { state: 'success'; peer: PairedDeviceRecord }
	| { state: 'failed'; message: string }
	| { state: 'cancelled' };

export interface PairingServiceDeps {
	sidecar: SidecarStore;
	localUserId: string | null;
	getDisplayName: () => string;
	getTurnConfig: () => TurnConfigRecord | null;
	onStatus: (status: PairingStatus) => void;
	onPaired?: (record: PairedDeviceRecord) => void;
}

type TrysteroRoom = ReturnType<typeof joinRoom>;

interface PairingAction {
	send: (
		data: PairingHello,
		options?: { target?: string | string[] | null },
	) => Promise<void>;
	onMessage: (
		handler: (
			data: unknown,
			context: { peerId: string; userId: string },
		) => unknown,
	) => () => void;
}

const HELLO_KIND = 'note-share-ptp/pairing-hello/v1';

function isPairingHello(value: unknown): value is PairingHello {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	return (
		candidate.kind === HELLO_KIND &&
		(candidate.role === 'initiator' || candidate.role === 'joiner') &&
		typeof candidate.userId === 'string' &&
		typeof candidate.nickname === 'string' &&
		typeof candidate.pairRoomId === 'string' &&
		typeof candidate.pairRoomPassword === 'string' &&
		candidate.pairRoomId.length > 0 &&
		candidate.pairRoomPassword.length > 0
	);
}

function choosePairRoom(
	local: PairingHello,
	remote: PairingHello,
): PairRoomCredentials {
	if (local.role !== remote.role) {
		const initiator = local.role === 'initiator' ? local : remote;
		return {
			pairRoomId: initiator.pairRoomId,
			pairRoomPassword: initiator.pairRoomPassword,
		};
	}
	// Defensive deterministic tie-break if both sides somehow claim a role.
	const winner =
		local.userId < remote.userId
			? local
			: remote.userId < local.userId
				? remote
				: local;
	return {
		pairRoomId: winner.pairRoomId,
		pairRoomPassword: winner.pairRoomPassword,
	};
}

/**
 * Runs one short-code pairing attempt: join the ephemeral code-gated room,
 * exchange identities and pair-room credentials, persist the pinned peer.
 */
export class PairingService {
	private room: TrysteroRoom | null = null;
	private action: PairingAction | null = null;
	private unsubs: Array<() => void> = [];
	private timer: number | null = null;
	private role: PairingRole = 'initiator';
	private localHello: PairingHello | null = null;
	private sentTo = new Set<string>();
	private completed = false;
	private stopped = false;

	constructor(private readonly deps: PairingServiceDeps) {}

	async startPairing(): Promise<void> {
		if (!this.ensureIdentity()) {
			return;
		}
		const code = generatePairingCode();
		await this.begin(code, 'initiator', PAIRING_INITIATOR_TTL_MS);
	}

	async joinPairing(rawCode: string): Promise<void> {
		if (!this.ensureIdentity()) {
			return;
		}
		const code = normalizePairingCode(rawCode);
		if (!isValidPairingCode(code)) {
			this.emit({
				state: 'failed',
				message:
					'Pairing failed: that code is not valid. No device was paired.',
			});
			return;
		}
		await this.begin(code, 'joiner', PAIRING_JOINER_TTL_MS);
	}

	/** Stops an in-progress attempt and leaves the pairing room. */
	cancel(notify = true): void {
		if (this.stopped && !this.room) {
			return;
		}
		this.stopped = true;
		this.clearTimer();
		this.cleanupRoom();
		if (notify) {
			this.emit({ state: 'cancelled' });
		}
	}

	private ensureIdentity(): boolean {
		if (!this.deps.localUserId) {
			this.emit({
				state: 'failed',
				message:
					'Pairing failed: the local device identity is not available yet.',
			});
			return false;
		}
		return true;
	}

	private async begin(
		code: string,
		role: PairingRole,
		ttlMs: number,
	): Promise<void> {
		this.role = role;
		this.stopped = false;
		this.completed = false;
		this.sentTo.clear();
		const localUserId = this.deps.localUserId;
		if (!localUserId) {
			return;
		}
		const localHello: PairingHello = {
			kind: HELLO_KIND,
			role,
			userId: localUserId,
			nickname: this.deps.getDisplayName(),
			pairRoomId: generatePairRoomToken(),
			pairRoomPassword: generatePairRoomToken(),
		};
		this.localHello = localHello;

		let room: TrysteroRoom;
		try {
			const roomConfig = {
				appId: APP_ID,
				identity: 'local' as const,
				password: `pairing-room-password:${code}`,
				maxUsers: 2,
			};
			room = joinRoom(
				withTurnConfig(roomConfig, this.deps.getTurnConfig()),
				`pairing:${code}`,
			);
		} catch (error) {
			this.emit({
				state: 'failed',
				message: `Pairing failed: ${this.errorMessage(error)}`,
			});
			return;
		}
		this.room = room;

		try {
			this.action = room.makeAction<PairingHello>('pair');
			this.unsubs.push(
				room.onPeerJoin((context) => {
					void this.sendHello(context.peerId);
				}),
				room.onPeerLeave(() => {
					// Keep waiting until the expiry timer; the peer may retry.
				}),
				this.action.onMessage((data, context) => {
					void this.handleMessage(data, context.peerId, context.userId);
				}),
				room.onError((error) => {
					if (error.code === 'room-full') {
						this.fail('Pairing failed: the pairing room is already full.');
					}
				}),
			);
		} catch (error) {
			this.cleanupRoom();
			this.emit({
				state: 'failed',
				message: `Pairing failed: ${this.errorMessage(error)}`,
			});
			return;
		}

		const expiresAt = Date.now() + ttlMs;
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.fail(
				role === 'initiator'
					? 'Pairing code expired. Start pairing again to get a new code.'
					: 'Pairing failed: the code is wrong or expired. No device was paired.',
			);
		}, ttlMs);

		this.emit({ state: 'waiting', role, code, expiresAt });
	}

	private async sendHello(peerId: string): Promise<void> {
		if (this.sentTo.has(peerId) || !this.localHello || !this.action) {
			return;
		}
		this.sentTo.add(peerId);
		try {
			await this.action.send(this.localHello, { target: peerId });
		} catch (error) {
			this.sentTo.delete(peerId);
			console.error('[note-share-ptp] pairing hello send failed', error);
		}
	}

	private async handleMessage(
		data: unknown,
		peerId: string,
		verifiedUserId: string,
	): Promise<void> {
		if (this.stopped || this.completed || !isPairingHello(data)) {
			return;
		}
		if (data.userId !== verifiedUserId) {
			// Payload identity must match the transport-verified Trystero userId.
			return;
		}
		const localHello = this.localHello;
		if (!localHello) {
			return;
		}
		// Answer if needed so the other side can complete too.
		void this.sendHello(peerId);
		if (this.completed) {
			return;
		}
		this.completed = true;
		this.clearTimer();
		try {
			const credentials = choosePairRoom(localHello, data);
			const record: PairedDeviceRecord = {
				userId: data.userId,
				nickname: data.nickname.trim() || 'Paired device',
				pairRoomId: credentials.pairRoomId,
				pairRoomPassword: credentials.pairRoomPassword,
				pairedAt: Date.now(),
			};
			await this.deps.sidecar.upsertPairedDevice(record);
			this.cleanupRoom();
			this.stopped = true;
			this.deps.onPaired?.(record);
			this.emit({ state: 'success', peer: record });
		} catch (error) {
			this.completed = false;
			this.cleanupRoom();
			this.stopped = true;
			this.emit({
				state: 'failed',
				message: `Pairing failed: ${this.errorMessage(error)}`,
			});
		}
	}

	private fail(message: string): void {
		if (this.stopped || this.completed) {
			return;
		}
		this.stopped = true;
		this.clearTimer();
		this.cleanupRoom();
		this.emit({ state: 'failed', message });
	}

	private cleanupRoom(): void {
		for (const unsub of this.unsubs) {
			try {
				unsub();
			} catch {
				// ignore listener cleanup errors
			}
		}
		this.unsubs = [];
		const room = this.room;
		this.room = null;
		this.action = null;
		if (room) {
			void room.leave().catch(() => undefined);
		}
	}

	private clearTimer(): void {
		if (this.timer !== null) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
	}

	private emit(status: PairingStatus): void {
		this.deps.onStatus(status);
	}

	private errorMessage(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}
}
