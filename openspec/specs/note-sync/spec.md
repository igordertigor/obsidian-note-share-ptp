# note-sync Specification

## Purpose
TBD - created by archiving change pair-and-sync. Update Purpose after archive.
## Requirements
### Requirement: Starting a share on a note
The system SHALL let a user start sharing a single, specific, currently
open note with one or more already-paired devices.

#### Scenario: Sharing a previously unshared note
- **WHEN** a user starts sharing an open note with a paired device
- **THEN** the system creates a sync engine for that note (covering its
  full text) and begins syncing with the selected device, without
  modifying the note's visible content or frontmatter

#### Scenario: Adding another peer to an already-shared note
- **WHEN** a user adds a second paired device as a peer on a note that is
  already shared with a first device
- **THEN** both devices become peers of that note and each receives the
  other's future edits once connected, without re-provisioning the note's
  existing sync state

### Requirement: Only pinned peers are trusted
The system SHALL only accept note content or edits from a device whose
identity is pinned (per the device-pairing capability) as a peer of that
specific note.

#### Scenario: Update from a pinned peer is accepted
- **WHEN** a connected device, pinned and added as a peer of a note,
  sends an update for that note
- **THEN** the system merges the update into the note's sync state

#### Scenario: Update from an unpinned or unrelated device is ignored
- **WHEN** a connecting device's identity is not pinned, or is pinned but
  not a peer of this particular note
- **THEN** the system does not merge any content it sends for that note

### Requirement: Diff-on-save capture of local edits
The system SHALL capture local edits to a shared note by comparing its
text before and after a save, not by observing individual keystrokes.

#### Scenario: Saving a local edit
- **WHEN** a shared note's file is modified and saved locally
- **THEN** the system computes the difference between the note's previous
  and new text and applies that difference to the note's sync state

#### Scenario: A save with no textual change is a no-op
- **WHEN** a shared note's file is reported as modified but its text is
  unchanged from what the system last observed
- **THEN** the system does not produce or send any update for that save

### Requirement: Local edits are sent to connected peers
The system SHALL transmit a shared note's local edits to every currently
connected peer of that note.

#### Scenario: Broadcasting a local edit
- **WHEN** a local edit to a shared note is captured
- **THEN** the system sends the resulting update to every peer of that
  note that is currently connected

#### Scenario: A disconnected peer misses nothing permanently
- **WHEN** a peer of a shared note is not currently connected at the time
  of a local edit
- **THEN** that peer receives the missed changes once it next connects,
  without any changes being permanently lost

### Requirement: Remote edits are merged and written back
The system SHALL merge an accepted remote update into the note's sync
state and write the resulting text back to the note's file.

#### Scenario: Receiving a remote edit
- **WHEN** an accepted update is received from a peer of a shared note
- **THEN** the system merges it into the note's sync state and updates
  the note's file content to match

#### Scenario: Writing back does not re-trigger a sync of itself
- **WHEN** the system writes merged content back to a note's file
- **THEN** the resulting file change is not itself captured and resent as
  if it were a new local edit

### Requirement: Peers converge to the same content
The system SHALL ensure that, given enough connectivity, every peer of a
shared note ends up with equivalent note content, regardless of the order
in which edits were made or delivered.

#### Scenario: Concurrent edits from different peers both survive
- **WHEN** two peers of the same note each save a non-conflicting edit
  while disconnected from each other, and later connect
- **THEN** both edits are present in every peer's copy of the note after
  they reconnect and sync

### Requirement: Sidecar tracks a note's path independent of frontmatter
The system SHALL track a shared note's identity by its vault path in a
sidecar store, without writing any marker into the note's own content or
frontmatter.

#### Scenario: Renaming a shared note
- **WHEN** a shared note is renamed or moved within the vault
- **THEN** the system updates the sidecar's record for that note to the
  new path and sync continues uninterrupted

#### Scenario: Duplicating a shared note
- **WHEN** a shared note is duplicated to a new file (e.g. "make a copy")
- **THEN** the new file is not itself treated as shared, since no
  sidecar record exists for its path

#### Scenario: Deleting a shared note's file
- **WHEN** a shared note's underlying file is deleted from the vault
- **THEN** the system stops syncing that note's content going forward

