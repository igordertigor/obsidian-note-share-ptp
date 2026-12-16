## MODIFIED Requirements

### Requirement: On-demand review of pending shares
The system SHALL let the user list every currently pending share on
demand, independent of any notice having been seen or dismissed,
presented as the first section of the combined status view rather than
its own command/modal.

#### Scenario: Listing pending shares
- **WHEN** a user opens the combined status view while at least one
  share is pending
- **THEN** the Pending shares section shows every pending share, each
  with the sending device's nickname and a proposed destination name

#### Scenario: No pending shares
- **WHEN** a user opens the combined status view and no share is
  currently pending
- **THEN** the view omits the Pending shares section entirely instead of
  showing a "nothing to review" message
