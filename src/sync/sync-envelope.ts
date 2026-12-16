// SPDX-License-Identifier: GPL-3.0-or-later
import type { SyncEnvelope, SyncEnvelopeType } from '../types';

const TYPE_BYTE: Record<SyncEnvelopeType, number> = {
	'state-vector': 1,
	update: 2,
};

const BYTE_TYPE: Record<number, SyncEnvelopeType> = {
	1: 'state-vector',
	2: 'update',
};

/** Encodes a sync envelope as a single binary frame: [type, ...payload]. */
export function encodeSyncEnvelope(envelope: SyncEnvelope): Uint8Array {
	const out = new Uint8Array(1 + envelope.payload.byteLength);
	out[0] = TYPE_BYTE[envelope.type];
	out.set(envelope.payload, 1);
	return out;
}

/** Decodes a binary frame produced by {@link encodeSyncEnvelope}. */
export function decodeSyncEnvelope(data: unknown): SyncEnvelope | null {
	if (!(data instanceof Uint8Array) || data.byteLength < 1) {
		return null;
	}
	const type = BYTE_TYPE[data[0] ?? 0];
	if (!type) {
		return null;
	}
	return { type, payload: data.subarray(1) };
}
