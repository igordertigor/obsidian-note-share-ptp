## Why

Today the plugin shares nothing: there's no way to prove who a device is,
and no way for a note's edits to reach another device. Device pairing and
a working sync engine are the foundation every other capability in this
plugin depends on — nothing else (leaving, direction flags, read-only
enforcement) is meaningful until two paired devices can keep one note in
sync. This is Change 1 of the plan in `docs/architecture.md`'s delivery
plan, and it's scoped to deliver the first reference use case end to end:
the household shopping list (full bidirectional sync between two or more
of a user's paired devices... i.e. other people's devices).

## What Changes

- Add a persistent, per-device asymmetric keypair generated on first run
  and stored locally; it never leaves the device.
- Add a magic-wormhole-style short-code pairing ceremony that exchanges
  and pins the other device's public key (trust-on-first-use), independent
  of any specific note.
- Add a local nickname for each paired device (display-only, no security
  meaning) and a way to list currently paired devices.
- Add the ability to start sharing a single open note with one or more
  paired devices, which provisions a `Y.Doc` for that note (`body` as
  `Y.Text`) and a Trystero room (rendezvous id/password, unguessable,
  not derived from any human-readable name) connecting the sharing
  devices.
- Add a challenge/response identity check over the pinned public key before
  any note content is trusted from a connecting peer.
- Add diff-on-save sync: on a debounced vault file-modify event, diff the
  note's previous text against its new text, apply the diff to `Y.Text`,
  and broadcast the resulting Yjs update to connected, sharing peers.
- Add apply-remote sync: on receiving a peer's Yjs update, merge it into
  the local `Y.Doc` and write the resulting text back to the note file.
- Add a path-keyed sidecar store (outside note frontmatter) that tracks,
  per shared note: its `shareId`, its `Y.Doc` binary state, and its peer
  list — kept current via Obsidian's rename/delete vault events.
- For this change, sync is always bidirectional for every peer added to a
  note (no direction flags yet — that's Change 3).

## Capabilities

### New Capabilities

- `device-pairing`: generating and persisting a device's own keypair,
  running the short-code pairing ceremony to pin a peer's public key,
  naming/nicknaming paired devices, and listing them.
- `note-sync`: provisioning the per-note `Y.Doc` and sidecar entry when a
  note is shared with paired devices, establishing the Trystero room and
  verifying peer identity against the pinned key, diff-on-save capture of
  local edits, apply-remote merge and write-back of peer edits, and
  keeping the sidecar's path↔shareId mapping current across renames and
  deletes.

### Modified Capabilities

(none — this is the first change; no existing specs to modify)

## Impact

- **Affected code**: new modules for keypair/identity storage, the
  pairing ceremony UI/flow, the Trystero room/connection layer, the
  `Y.Doc`-per-note sync engine (diff-on-save, apply-remote, write-back),
  and the sidecar persistence layer. `main.ts` gains lifecycle wiring
  (load sidecar + identity on `onload`, register vault event listeners)
  and a command to start sharing the active note with a paired device.
- **Dependencies**: adds `trystero`, `yjs`, and (pending the Change 1
  implementation-detail decision noted in `docs/architecture.md`) either
  `y-trystero`/`y-webrtc-trystero` or a thinner bespoke bridge between
  Trystero actions and Yjs updates.
- **Data**: introduces a new sidecar file under the plugin's data
  directory holding identity keys, paired-device records, and per-note
  CRDT/peer state. No frontmatter changes to any note.
- **Out of scope for this change** (deferred to later changes per the
  delivery plan): the `participants` map, Leave semantics, sidecar
  cleanup on zero peers, the participants sidebar, and `sendTo`/
  `receiveFrom` direction flags with read-only enforcement.
