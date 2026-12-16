// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Shared constants for the plugin.
 *
 * A single Trystero appId is used for every room (pairing, identity probe,
 * and per-device sync rooms): Trystero's `identity: 'local'` keypair and the
 * resulting `userId` are scoped per `appId`, so using different appIds would
 * yield different identities in different room types and break pinned-peer
 * verification. Rooms are separated by their room ids and passwords instead.
 */
export const APP_ID = 'note-share-ptp/v1';

/** Trystero action namespace for paired-room share announcements. */
export const SHARE_CONTROL_NAMESPACE = 'share-control';

/** Delay before diffing a vault modify event (trailing debounce). */
export const MODIFY_DEBOUNCE_MS = 300;

/** Delay before persisting a note's binary Yjs snapshot (trailing debounce). */
export const SNAPSHOT_DEBOUNCE_MS = 1500;

/** How long a just-written file content is ignored by the modify handler. */
export const WRITE_BACK_GUARD_TTL_MS = 3000;

/** How long the starter waits for a peer to join the pairing room. */
export const PAIRING_INITIATOR_TTL_MS = 2 * 60 * 1000;

/** How long a joiner waits for a matching pairing room before failing. */
export const PAIRING_JOINER_TTL_MS = 30 * 1000;
