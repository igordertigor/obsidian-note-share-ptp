# incoming-share-review Specification

## Purpose
TBD - created by archiving change approve-incoming-shares. Update Purpose after archive.

## Requirements
### Requirement: Pending record for a new incoming share
The system SHALL represent a newly announced, not-yet-accepted incoming
share as a durable pending record, separate from an active share, that
survives an Obsidian/plugin restart.

#### Scenario: First contact creates a pending record
- **WHEN** a share descriptor arrives for a shareId the receiving device
  has never seen before
- **THEN** the system creates a pending record for that shareId and does
  not create an active share or a vault file

#### Scenario: A pending record persists across a reload
- **WHEN** the plugin reloads while a pending record has not yet been
  accepted
- **THEN** the pending record is still present afterward, unchanged

### Requirement: Content syncs into a pending share without touching the vault
The system SHALL continue to receive and merge sync content for a
pending share's identity, but SHALL NOT write any of it to the vault
until the share is accepted.

#### Scenario: Initial content arrives for a pending share
- **WHEN** the sender's initial note content is received for a pending
  shareId
- **THEN** the system merges it into that pending share's in-memory
  state without creating or modifying any vault file

#### Scenario: Further updates arrive while still pending
- **WHEN** the sender edits the note again while the receiver's copy is
  still pending
- **THEN** the system merges the update into the pending share's state
  without writing to the vault

### Requirement: One-shot notification of a new pending share
The system SHALL notify the user once when a share becomes newly
pending, and SHALL NOT repeat that notification for the same pending
share.

#### Scenario: Becoming pending triggers a single notice
- **WHEN** a pending record is created for a shareId
- **THEN** the system shows a notice naming the sender and pointing at
  the command to review pending shares

#### Scenario: Re-announcement does not repeat the notice
- **WHEN** the sender's device reconnects and re-announces a shareId
  that is already pending
- **THEN** the system does not show another notice and does not create a
  second pending record for that shareId

### Requirement: On-demand review of pending shares
The system SHALL let the user list every currently pending share on
demand, independent of any notice having been seen or dismissed.

#### Scenario: Listing pending shares
- **WHEN** the user runs the command to review pending shares
- **THEN** the system shows every pending share, each with the sending
  device's nickname and a proposed destination name

#### Scenario: No pending shares
- **WHEN** the user runs the command to review pending shares and none
  are pending
- **THEN** the system shows that there is nothing to review

### Requirement: Preview of incoming content before deciding
The system SHALL show the user a preview of a pending share's currently
known content before they decide whether to accept it.

#### Scenario: Preview reflects buffered content
- **WHEN** the user opens a pending share in the review command
- **THEN** the system displays the content currently merged into that
  pending share's state, even if more edits arrive from the sender later

### Requirement: Destination filename is chosen before acceptance
The system SHALL let the user review and edit the destination path for a
pending share before it is written anywhere, pre-filled from the
sender's suggested path.

#### Scenario: Destination is pre-filled but editable
- **WHEN** the user opens a pending share in the review command
- **THEN** the destination field initially shows the sender's suggested
  path and the user can change it before accepting

#### Scenario: Destination must be a vault note
- **WHEN** the user edits the destination to a path that is not a `.md`
  file, or that contains a path segment starting with `.`
- **THEN** the system rejects accepting until the destination is a valid
  vault note path

### Requirement: Collision detection and explicit overwrite confirmation
The system SHALL warn the user, before they accept, if the chosen
destination already exists as an unrelated file, and SHALL require an
explicit, separate confirmation naming the file before overwriting it.
The system SHALL NOT merge the pending share's content with an existing
file's content under any circumstance.

#### Scenario: Live warning while naming
- **WHEN** the user edits the destination to a path that already exists
  as a file not associated with this pending share
- **THEN** the system shows an inline warning that a note already exists
  at that path

#### Scenario: Accepting a colliding destination requires confirmation
- **WHEN** the user accepts a pending share whose destination still
  collides with an existing file
- **THEN** the system shows a separate confirmation naming the file that
  will be overwritten, and proceeds only if the user explicitly confirms

#### Scenario: A destination already owned by another active share is rejected
- **WHEN** the user's chosen destination matches the path of a different,
  already-active share
- **THEN** the system rejects accepting with that destination outright,
  without offering an overwrite confirmation

### Requirement: Accepting promotes a pending share to an active share
The system SHALL, on acceptance, write the pending share's current
content to the chosen destination and convert the pending record into an
active, syncing share, using the same ongoing sync state that was
already buffered while pending.

#### Scenario: Acceptance materializes the note and starts active sync
- **WHEN** the user accepts a pending share with a valid destination
- **THEN** the system creates or overwrites the file at that destination
  with the share's current content, creates an active share record for
  it, and the note continues to sync going forward

#### Scenario: The pending record is cleared once promoted
- **WHEN** a pending share has just been accepted
- **THEN** it no longer appears in the list of pending shares

### Requirement: Ignoring a pending share is a valid outcome
The system SHALL allow a pending share to remain undecided indefinitely
without error, and SHALL NOT notify the sender of a decision either way
while it remains undecided.

#### Scenario: Leaving a share pending
- **WHEN** the user closes the review command without accepting a
  pending share
- **THEN** the pending share remains exactly as it was, available for
  review again later, and nothing is sent to the sender about it
