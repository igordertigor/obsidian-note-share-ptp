## 1. Dependencies & scaffolding

- [x] 1.1 Add `trystero` and `yjs` to `package.json` (confirm `lib0` is
      pulled in transitively via `yjs` for `lib0/diff`).
- [x] 1.2 Add `src/types.ts` entries for: device identity record, paired
      -device record, per-note sidecar entry, and the sync-envelope shape
      used over `makeAction`.
- [x] 1.3 Add `src/identity/`, `src/pairing/`, `src/sync/`, and
      `src/sidecar/` module directories per the project's file-structure
      convention.

## 2. Device identity

- [x] 2.1 On `onload`, resolve the local device's Trystero `userId` via
      `identity: 'local'` and confirm it persists across reloads
      (manual check: restart Obsidian, log the same `userId`).
- [x] 2.2 Define the sidecar's identity section (nothing beyond what
      Trystero already persists needs to be generated — see design
      Decision 1 — but record anything this plugin needs to associate
      with it, e.g. a display name for "this device").

## 3. Sidecar storage layer

- [x] 3.1 Implement the JSON index (paired-device records,
      path↔`shareId` table) persisted via `loadData()`/`saveData()`.
- [x] 3.2 Implement per-`shareId` binary snapshot read/write via the
      vault adapter's binary I/O, under the plugin's data directory.
- [x] 3.3 Implement debounced snapshot persistence (trailing debounce,
      per design Decision 7) plus immediate flush on `onunload` and
      right after a remote update is merged.
- [x] 3.4 Register vault `rename` and `delete` event handlers that keep
      the path↔`shareId` table current (per design, no frontmatter
      marker is ever written).
- [x] 3.5 On `rename`/`delete` of a shared note's path, verify a
      duplicated file ("make a copy") is correctly treated as unshared
      (no sidecar entry created for the copy's new path).

## 4. Pairing ceremony

- [x] 4.1 Implement "start pairing": generate a short pairing code, join
      an ephemeral Trystero room (`appId` e.g.
      `note-share-ptp/pairing/v1`, `roomId`/`password` derived from the
      code), and show the code to the user with a cancel/expiry timer.
- [x] 4.2 Implement "join pairing": accept a user-entered code, join the
      same ephemeral room, and surface a clear failure state for a
      wrong/expired code (no partial pairing left behind).
- [x] 4.3 On successful connection in the pairing room, exchange
      `userId`, a proposed nickname, and freshly generated
      `pairRoomId`/`pairRoomPassword` tokens for the long-lived
      per-device-pair room.
- [x] 4.4 Persist the pinned peer record (identity + nickname + pair room
      credentials) to the sidecar on both sides, then leave the pairing
      room.
- [x] 4.5 Implement the paired-devices list UI (view nicknames, rename a
      paired device without affecting its pinned identity or existing
      shares).

## 5. Per-device room & Yjs↔Trystero bridge

- [x] 5.1 Implement join/leave lifecycle for a paired device's
      long-lived room: join when ≥1 note is actively shared with that
      device, leave when none remain (or on plugin `onunload`).
- [x] 5.2 On `onPeerJoin` for a paired-device room, verify the connecting
      peer's `userId` against the pinned record; ignore traffic from any
      peer that doesn't match.
- [x] 5.3 Implement the `sync:<shareId>` `makeAction` channel and the
      two-step handshake (send local state vector, answer an incoming
      state vector with the missing update) for every note currently
      shared with that peer.
- [x] 5.4 Implement live forwarding: a local-origin `update` event on a
      note's `Y.Doc` is sent over `sync:<shareId>` to every currently
      connected peer of that note.
- [x] 5.5 Implement transaction-origin tagging (`'local'` vs. the sending
      peer) so remote-origin updates are applied without being
      rebroadcast back over the link they arrived on.

## 6. Note sync engine: capturing local edits

- [x] 6.1 Implement "start sharing this note": create the note's
      `Y.Doc` (`body` as `Y.Text`, seeded from the note's current text),
      allocate a 16-char random base62 `shareId`, create the sidecar
      entry, and add the chosen paired device(s) as peers.
- [x] 6.2 Implement "add another peer to an already-shared note" without
      re-provisioning the existing `Y.Doc`/`shareId`.
- [x] 6.3 Register a debounced vault `modify` listener for shared note
      paths; on fire, read the new text and diff it against the last
      observed text using `lib0/diff`'s `simpleDiffString`.
- [x] 6.4 Apply a non-empty diff to the note's `Y.Text` inside a
      `'local'`-tagged transaction; skip entirely when the diff is empty.
- [x] 6.5 Confirm a save that doesn't change text produces no update and
      no network traffic.

## 7. Note sync engine: applying remote edits

- [x] 7.1 On an accepted incoming update (peer verified per 5.2), apply
      it to the note's `Y.Doc` tagged with the sending peer's connection
      as origin.
- [x] 7.2 Write the resulting `Y.Text` content back to the note's file
      via the vault API.
- [x] 7.3 Implement the write-back guard: record the content/hash just
      written for that path with a short TTL, and have the `modify`
      listener (6.3) skip re-diffing when the new on-disk content
      matches it.
- [x] 7.4 Manually verify convergence: two peers each edit a shared note
      while disconnected from each other, then reconnect, and confirm
      both edits are present on both sides afterward.

## 8. Commands & lifecycle wiring

- [x] 8.1 Add a command to start pairing with a new device.
- [x] 8.2 Add a command to start sharing the currently active note with
      one or more paired devices.
- [x] 8.3 Wire plugin `onload` to load the sidecar index, resolve device
      identity, and lazily (re)join any paired-device rooms needed for
      notes that already have active peers.
- [x] 8.4 Wire plugin `onunload` to flush pending snapshot writes and
      leave all joined rooms cleanly.

## 9. Manual verification against reference use case

- [ ] 9.1 Walk through the household-shopping-list scenario end to end
      on two separate devices/vaults: pair, share one note, edit on both
      sides (including while briefly offline), and confirm convergence
      and no content/frontmatter marker ever appears in the note itself.
