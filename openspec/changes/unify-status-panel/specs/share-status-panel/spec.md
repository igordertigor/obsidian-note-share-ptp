## ADDED Requirements

### Requirement: Single combined status command
The system SHALL provide exactly one on-demand command that opens a
single modal showing paired devices, active shares, and pending shares
together, replacing any separate per-concern listing command.

#### Scenario: Opening the combined status view
- **WHEN** a user runs the "Show note share status" command
- **THEN** the system opens one modal containing the Pending shares,
  Paired devices, and Shared notes sections

### Requirement: Pending shares section is shown first
The system SHALL order the combined status view's sections as Pending
shares, then Paired devices, then Shared notes, so that anything needing
a decision is visible without scrolling.

#### Scenario: Opening the view with something pending
- **WHEN** a user opens the combined status view while at least one
  share is pending
- **THEN** the Pending shares section appears above the Paired devices
  and Shared notes sections

### Requirement: Pending shares section disappears when there is nothing pending
The system SHALL omit the Pending shares section entirely — no heading,
no empty-state message — when no share is currently pending, rather than
displaying a persistent "nothing to review" message.

#### Scenario: Opening the view with nothing pending
- **WHEN** a user opens the combined status view and no share is
  currently pending
- **THEN** the view shows only the Paired devices and Shared notes
  sections, with no Pending shares heading or message

#### Scenario: Accepting the last pending share
- **WHEN** a user accepts the only remaining pending share from within
  the combined status view
- **THEN** the Pending shares section is removed from the view and the
  Paired devices and Shared notes sections remain visible

### Requirement: Paired devices and Shared notes always render, even when empty
The system SHALL always show the Paired devices and Shared notes section
headings, each with its own guidance text when it has no rows, since
either can be meaningfully empty independent of the Pending shares
section's state.

#### Scenario: No paired devices yet
- **WHEN** a user opens the combined status view before pairing any
  device
- **THEN** the Paired devices section shows guidance to use the pairing
  command, rather than being omitted

#### Scenario: No active shares yet
- **WHEN** a user opens the combined status view with at least one
  paired device but no active shares
- **THEN** the Shared notes section shows that no notes are currently
  shared, rather than being omitted

### Requirement: Pending-share notice opens the combined view, focused on the new entry
The system SHALL route the one-shot pending-share notice's click-through
to the combined status view, with the newly created pending entry
focused within the (first) Pending shares section.

#### Scenario: Clicking the pending-share notice
- **WHEN** a user clicks the notice shown for a newly pending share
- **THEN** the system opens the combined status view with that pending
  share's row focused at the top of the Pending shares section
