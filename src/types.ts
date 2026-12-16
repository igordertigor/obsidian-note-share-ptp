// SPDX-License-Identifier: GPL-3.0-or-later
/** Shared type definitions for the note-share-ptp plugin. */

/** Identity metadata stored in the sidecar for the local device. */
export interface DeviceIdentityRecord {
	/** Persistent Trystero userId derived from the local device keypair. */
	userId: string;
	/** Human-readable display name proposed to peers during pairing. */
	displayName: string;
}

/** A pinned paired device, keyed in the sidecar by its Trystero userId. */
export interface PairedDeviceRecord {
	/** Pinned Trystero userId (trust-on-first-use from pairing). */
	userId: string;
	/** Local display-only nickname. Changing it never affects identity. */
	nickname: string;
	/** Long-lived per-device-pair Trystero room id. */
	pairRoomId: string;
	/** Long-lived per-device-pair Trystero room password. */
	pairRoomPassword: string;
	/** Creation timestamp (ms since epoch). */
	pairedAt: number;
}

/** Per-note sidecar entry for a shared note. */
export interface SharedNoteRecord {
	/** 16-character base62, unguessable share id. */
	shareId: string;
	/** Current vault path of the shared note. */
	path: string;
	/** Pinned userIds of paired devices that are peers of this note. */
	peers: string[];
	/** Creation timestamp (ms since epoch). */
	createdAt: number;
}

/** A newly announced incoming share awaiting explicit user review. */
export interface PendingShareRecord {
	/** 16-character base62, unguessable share id. */
	shareId: string;
	/** Vault path suggested by the sender (not yet written). */
	suggestedPath: string;
	/** Pinned paired device that announced and sends this share. */
	senderUserId: string;
	/** Creation timestamp (ms since epoch). */
	createdAt: number;
}

/** The JSON sidecar index persisted via the plugin's data file. */
export interface SidecarIndex {
	version: 1;
	identity: DeviceIdentityRecord | null;
	pairedDevices: Record<string, PairedDeviceRecord>;
	shares: Record<string, SharedNoteRecord>;
	pendingShares: Record<string, PendingShareRecord>;
}

/** Kind of message carried in a {@link SyncEnvelope}. */
export type SyncEnvelopeType = 'state-vector' | 'update';

/**
 * Shape of the payload sent over a `sync:<shareId>` Trystero action.
 * On the wire it is encoded as a single binary frame (type byte + payload).
 */
export interface SyncEnvelope {
	type: SyncEnvelopeType;
	payload: Uint8Array;
}

/** Pairing-room handshake payload exchanged on connection. */
export interface PairingHello {
	kind: 'note-share-ptp/pairing-hello/v1';
	role: 'initiator' | 'joiner';
	userId: string;
	nickname: string;
	pairRoomId: string;
	pairRoomPassword: string;
}

/** Control message announcing a shared note over a paired-device room. */
export interface ShareDescriptorMessage {
	kind: 'note-share-ptp/share-descriptor/v1';
	shareId: string;
	path: string;
}

/** The long-lived room credentials for a paired-device relationship. */
export interface PairRoomCredentials {
	pairRoomId: string;
	pairRoomPassword: string;
}
