## ADDED Requirements

### Requirement: Sharing is restricted to vault notes
The system SHALL only allow a note-sharing relationship to target a
`.md` file path with no path segment starting with `.`, whether the
share is started locally or proposed by an incoming share descriptor.

#### Scenario: Starting a share on a non-note file is rejected
- **WHEN** a user attempts to start sharing a currently open file whose
  path does not end in `.md`
- **THEN** the system refuses to start sharing that file

#### Scenario: An incoming descriptor naming a non-note path is rejected
- **WHEN** an incoming share descriptor's proposed path does not end in
  `.md`
- **THEN** the system does not create a pending share or an active share
  for it

#### Scenario: An incoming descriptor naming a hidden-folder path is rejected
- **WHEN** an incoming share descriptor's proposed path contains a path
  segment starting with `.`
- **THEN** the system does not create a pending share or an active share
  for it

### Requirement: A new incoming share is held for review before being written
The system SHALL NOT write a vault file for a share descriptor naming a
shareId it has not seen before; it SHALL instead hand it to the
incoming-share-review capability as a pending share, and SHALL only
write the file once that capability reports the share as accepted.

#### Scenario: First contact never writes to the vault on its own
- **WHEN** a share descriptor arrives for a shareId that is not yet
  tracked as a pending or active share
- **THEN** the system does not create or modify any vault file as a
  direct result of that descriptor

#### Scenario: Acceptance is the only path to a written file
- **WHEN** a pending share is accepted via the incoming-share-review
  capability
- **THEN** the system writes the file at the accepted destination and
  the note becomes an active share from that point on, following the
  existing write-back behavior for every update after that
