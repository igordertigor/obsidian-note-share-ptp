// SPDX-License-Identifier: GPL-3.0-or-later
import { joinRoom } from 'trystero';
import { APP_ID } from '../constants';
import { randomBase62 } from '../utils/random';

/**
 * Resolves the local device's persistent Trystero `userId`.
 *
 * Trystero's `identity: 'local'` creates an ECDSA P-256 keypair once and
 * persists it in IndexedDB (keyed by appId), so the same userId is returned
 * across restarts. Trystero only exposes the resolved userId through a room,
 * so this joins a short-lived passive probe room and leaves immediately.
 */
export async function resolveLocalUserId(): Promise<string> {
	if (typeof indexedDB === 'undefined' || !window.crypto?.subtle) {
		throw new Error(
			'Persistent device identity requires IndexedDB and WebCrypto.',
		);
	}

	const probeRoomId = `identity-probe:${randomBase62(12)}`;
	const room = joinRoom(
		{ appId: APP_ID, identity: 'local', passive: true },
		probeRoomId,
	);
	try {
		await room.ready;
		const self = await room.getSelf();
		return self.userId;
	} finally {
		try {
			await room.leave();
		} catch {
			// Leaving the probe room is best-effort.
		}
	}
}
