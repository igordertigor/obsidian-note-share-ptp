## ADDED Requirements

### Requirement: Listing active shared notes
The system SHALL let a user view every currently active share — the
note and the paired devices it is shared with — as the Shared notes
section of the combined status view, display-only.

#### Scenario: Viewing active shares
- **WHEN** a user opens the combined status view with at least one
  active share
- **THEN** the Shared notes section shows that note's name and the
  nicknames of every paired device it is shared with

#### Scenario: Opening a shared note from the list
- **WHEN** a user clicks a note's name in the Shared notes section
- **THEN** the system opens that note in the workspace without closing
  the status view

#### Scenario: No active shares
- **WHEN** a user opens the combined status view with no active shares
- **THEN** the Shared notes section shows that no notes are currently
  shared
