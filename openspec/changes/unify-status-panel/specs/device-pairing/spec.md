## MODIFIED Requirements

### Requirement: Listing paired devices
The system SHALL let a user view the list of all devices currently
paired with the local device, independent of whether any note is
currently shared with them, presented as the Paired devices section of
the combined status view rather than a standalone command/modal.

#### Scenario: Viewing paired devices
- **WHEN** a user opens the combined status view
- **THEN** the Paired devices section shows every currently paired
  device with its local nickname

### Requirement: Pairing completion surfaces incoming-share awareness
The system SHALL, once per completed pairing ceremony, show the user a
one-time explanation of how a note shared with them later will surface
and how to review it, pointing at the combined status command.

#### Scenario: Success screen mentions reviewing incoming shares
- **WHEN** a pairing ceremony completes successfully
- **THEN** the pairing success screen shown to the user includes a note
  that incoming shares will be announced and can be reviewed with the
  "Show note share status" command
