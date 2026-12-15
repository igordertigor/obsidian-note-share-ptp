## ADDED Requirements

### Requirement: Optional per-device TURN configuration
The system SHALL let each device optionally configure its own TURN relay server
details, with TURN disabled by default and no bundled default provider or
credentials.

#### Scenario: Fresh install has no TURN configuration
- **WHEN** the plugin loads on a device with no saved TURN configuration
- **THEN** no TURN servers are supplied to Trystero rooms and direct P2P/STUN
  connectivity behaves as before

#### Scenario: Saving a TURN configuration
- **WHEN** a user enters valid TURN URL(s) and optional username/credential in
  settings and saves
- **THEN** the normalized configuration is persisted locally on that device
  and survives plugin/Obsidian restarts

#### Scenario: Clearing a TURN configuration
- **WHEN** a user clears the TURN settings
- **THEN** the saved TURN configuration is removed and subsequent rooms use no
  TURN servers

### Requirement: TURN configuration validation and feedback
The system SHALL validate TURN settings before applying them and report
actionable errors without discarding a previously valid configuration.

#### Scenario: Rejecting malformed URLs
- **WHEN** a user saves a configuration containing an empty entry or a URL
  that is not a `turn:` or `turns:` URL with a host
- **THEN** the system shows a clear validation error, does not save the new
  configuration, and keeps any previously valid configuration active

#### Scenario: Rejecting incomplete credentials
- **WHEN** a user supplies a username without a credential or a credential
  without a username
- **THEN** the system reports that both must be provided together and leaves
  the active configuration unchanged

#### Scenario: Accepting multiple TURN URLs
- **WHEN** a user enters multiple `turn:`/`turns:` URLs separated by newlines,
  commas, or whitespace with a valid credential pair
- **THEN** the system trims and deduplicates them and saves them as one TURN
  configuration

### Requirement: TURN relay fallback for peer rooms
The system SHALL supply the configured TURN server(s) to every peer-connecting
WebRTC room, including the pairing room and per-paired-device sync rooms, while
keeping direct P2P candidates preferred when available.

#### Scenario: Pairing with TURN configured
- **WHEN** a pairing room is joined while a valid TURN configuration is stored
- **THEN** the room's WebRTC connections include the configured TURN servers as
  ICE relay candidates

#### Scenario: Note sync with TURN configured
- **WHEN** a per-paired-device sync room is joined while a valid TURN
  configuration is stored
- **THEN** the room's WebRTC connections include the configured TURN servers as
  ICE relay candidates, with direct P2P candidates still enabled

#### Scenario: Identity probe does not contact TURN
- **WHEN** `onload` resolves the local device identity in the passive probe room
- **THEN** that room is joined without TURN configuration and does not trigger
  TURN allocations

#### Scenario: Changing TURN settings applies to active rooms
- **WHEN** a user saves or clears valid TURN settings while paired-device rooms
  are joined
- **THEN** the system recreates those room sessions so the new ICE
  configuration takes effect

### Requirement: TURN credentials remain local and private
The system SHALL keep TURN configuration credentials local to the device and
out of vault note content, sidecar relationship/CRDT data, peer signaling, and
logs.

#### Scenario: Credentials are not written to vault or sidecar files
- **WHEN** TURN credentials are saved
- **THEN** they are stored only in app-local storage and not in any note,
  frontmatter, plugin `data.json` sidecar index, or CRDT snapshot

#### Scenario: Credentials are not exposed in UI or logs
- **WHEN** TURN settings are displayed or connection errors are logged
- **THEN** the credential field is masked and the credential value is never
  written to the console or notices

#### Scenario: Peer does not receive credentials
- **WHEN** two peers connect using the configured TURN server
- **THEN** each device uses its own local TURN credentials to gather relay
  candidates and credentials are not exchanged over signaling

### Requirement: TURN settings explain scope and privacy
The system SHALL explain in settings and documentation that TURN is optional,
user-supplied, and a metadata-visible relay fallback.

#### Scenario: User views TURN settings
- **WHEN** a user opens the plugin settings tab
- **THEN** the TURN section explains that it is optional for restrictive
  networks such as cellular, that users must supply their own server/provider
  because none is bundled, and that note content remains end-to-end encrypted
  while the relay sees connection metadata

### Requirement: TURN configuration connectivity test
The system SHALL let a user probe the current TURN settings for a relay
candidate without saving settings or exposing credentials.

#### Scenario: Testing valid TURN credentials
- **WHEN** a user selects **Test TURN settings** with valid TURN URLs and credentials
- **THEN** the plugin gathers a temporary WebRTC relay candidate and reports
  success including the relay transport without saving or logging the
  credential

#### Scenario: Testing unreachable or rejected TURN settings
- **WHEN** the probe gathers no relay candidate or receives an ICE error
- **THEN** the plugin reports an actionable failure (including ICE error details
  when available) without changing the saved TURN configuration or exposing the
  credential

#### Scenario: Testing invalid form input
- **WHEN** a user selects **Test TURN settings** with malformed URLs or partial credentials
- **THEN** the plugin shows the same field-level validation errors as save and
  does not start a network probe
