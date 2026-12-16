## Why

An incoming note share is currently accepted and written to disk fully
automatically: the moment a paired device announces a note, the system
creates a sidecar entry and, as soon as content arrives, writes it to the
sender-chosen vault path — overwriting whatever already exists there if
anything does. There is no restriction on what kind of path a peer can
name (no `.md`-only guard, no check for hidden-folder segments) and no
point at which the receiving user is asked to confirm the destination.
Because pairing already establishes a trusted, pinned peer, this isn't
primarily a malicious-attacker problem — it's an honest-mismatch problem:
a peer's filename assumption can silently collide with an unrelated note
the receiver already has. This needs an explicit human decision, and a
narrower blast radius, before anything is written.

## What Changes

- Incoming share paths are restricted to vault notes: `.md` extension
  only, and no path segment starting with `.` (closes the path hygiene
  gap beyond the existing `..`/leading-`/` checks). The same restriction
  applies when a user starts sharing a local note.
- **BREAKING**: a brand-new incoming share descriptor no longer
  auto-materializes a file. It creates a durable, pending record instead;
  nothing is written to the vault until the user explicitly accepts it.
  Already-accepted shares are unaffected and continue to sync exactly as
  today.
- A one-shot Notice announces a newly pending share and points at a new
  "Show pending shares" command; the Notice/command pair is the only
  surfacing mechanism — no persistent sidebar or status indicator, since
  pending shares aren't anchored to any open file the way a future
  per-note participants panel would be.
- The "Show pending shares" modal lists every pending share (sender
  nickname, editable destination filename pre-filled from the sender's
  suggestion, content preview) and lets the user accept or leave it
  pending. There is no explicit decline in this change — ignoring a
  pending share is a supported, permanent-for-now outcome; a real decline
  signal is deferred to the future participants/leave work.
- Accepting validates the destination live as the user edits the
  filename: a path colliding with an existing, unrelated file shows an
  inline warning, and accepting over it requires a separate explicit
  "Overwrite?" confirmation naming what will be replaced. No automatic
  merge is ever attempted.
- A pending share that is re-announced on reconnect does not re-notify or
  create a duplicate entry; a decision, once made, is remembered.
- The device-pairing success screen gains a one-time mention of the
  review command, so both sides of a fresh pairing know what to expect
  when a share eventually lands.

## Capabilities

### New Capabilities
- `incoming-share-review`: the pending-share lifecycle (durable pending
  records, one-shot notification, on-demand review surface, content
  preview, destination naming with collision confirmation, promotion to
  an active share on accept).

### Modified Capabilities
- `note-sync`: sharing a note (local or incoming) is restricted to `.md`
  paths with no hidden-folder segments; a new incoming share no longer
  writes to the vault on first contact — it is held pending review
  instead, and only a reviewed acceptance (from `incoming-share-review`)
  promotes it into an active, syncing share.
- `device-pairing`: a completed pairing ceremony now also surfaces a
  one-time mention of how incoming shares will be reviewed.

## Impact

- `src/sync/sync-engine.ts`: `acceptIncomingShare` no longer creates a
  `SharedNoteRecord`/runtime directly from a descriptor; it creates a
  pending record and buffers content without touching the vault.
  `writeBack` and `shareNote` gain the `.md`/hidden-segment path guard.
- `src/sidecar/sidecar-store.ts` (and `types.ts`): new `pendingShares`
  section in the sidecar index, persisted like `shares`.
- New UI: a "Show pending shares" command and modal (new file under
  `src/sync/`), following the existing `PairedDevicesModal` list-of-rows
  pattern; a new one-shot Notice.
- `src/pairing/pairing-modal.ts`: `renderSuccess` gains an explanatory
  line.
- `main.ts`: registers the new command, wires the Notice.
- `openspec/specs/note-sync/spec.md` and
  `openspec/specs/device-pairing/spec.md`: delta updates; new
  `openspec/specs/incoming-share-review/spec.md`.
