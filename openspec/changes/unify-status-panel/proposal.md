## Why

Device-level state currently lives in three places with two different
surfacing patterns: "Show paired devices" and "Show pending shares" are
each a standalone command/modal, while a note's active shares (who it's
shared with) have no listing UI anywhere at all. All three are
device-scoped, not file-scoped, and all three are the same shape of data
(a list of rows about peers/shareIds) — splitting them forces a user to
remember which command surfaces which fact, and makes discovering "what
am I currently sharing?" impossible short of inspecting sidecar data. A
single on-demand status view, with pending items surfaced first, replaces
the two existing commands and fills the missing third.

## What Changes

- **BREAKING**: the "Show paired devices" and "Show pending shares"
  commands and their modals are removed and replaced by a single
  "Show note share status" command/modal.
- The new modal shows three sections, in this order: **Pending shares**
  (unreviewed incoming shares, so anything needing a decision is seen
  first), **Paired devices** (unchanged listing + nickname renaming), and
  **Shared notes** (new — every active share's note, shown as a clickable
  link that opens the file, with the peer nicknames it's shared with;
  display-only, no actions yet).
- The Pending shares section is omitted entirely when there is nothing
  pending, rather than showing an explicit "nothing to review" message —
  so accepting the last pending share collapses back to a still-useful
  view (paired devices and shared notes) instead of an empty one. Paired
  devices and Shared notes keep their existing/new empty-state guidance
  text, since those sections can be meaningfully empty on their own
  (e.g. fresh install) independent of any inbox-clearing moment.
- The one-shot pending-share Notice still click-throughs into the
  combined modal, focused/scrolled to the new entry at the top of the
  Pending shares section.
- The pairing success screen's existing mention of the pending-shares
  review command is reworded to point at the new combined command.

## Capabilities

### New Capabilities
- `share-status-panel`: the single combined, on-demand status view
  (command, section ordering, empty-section rules) that supersedes the
  two separate listing commands.

### Modified Capabilities
- `device-pairing`: "Listing paired devices" is now presented as a
  section of the combined status view rather than its own modal/command;
  nickname renaming is unchanged.
- `incoming-share-review`: "On-demand review of pending shares" is now
  presented as the first section of the combined status view rather than
  its own modal/command; review/accept behavior is unchanged.
- `note-sync`: adds a new requirement that a user can list every
  currently active share (note + peers), display-only, as part of the
  combined status view.

## Impact

- `src/pairing/paired-devices-modal.ts` and `src/sync/pending-shares-modal.ts`
  are removed; their rendering logic is absorbed into a new combined
  modal (e.g. `src/status/status-modal.ts`).
- `main.ts`: removes the `show-paired-devices` and `show-pending-shares`
  commands and their imports, adds one `show-note-share-status` command;
  updates the pending-share Notice's click-through target.
- `src/pairing/pairing-modal.ts`: `renderSuccess`'s existing mention is
  reworded to reference the combined command.
- `src/sidecar/sidecar-store.ts`: no schema change — `listShares`,
  `listPairedDevices`, and `listPendingShares` already exist and are
  reused as-is.
- `styles.css`: new section-divider/heading styles for the combined
  modal; existing row styles are reused.
- `openspec/specs/device-pairing/spec.md` and
  `openspec/specs/incoming-share-review/spec.md`: delta updates; new
  `openspec/specs/share-status-panel/spec.md`; delta update to
  `openspec/specs/note-sync/spec.md`.
