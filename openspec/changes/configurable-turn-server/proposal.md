## Why

Direct P2P connections work on many networks but fail on symmetric NAT and
carrier-grade NAT — most visibly when one device is on cellular data — because
STUN alone cannot traverse those paths. The household-shopping-list reference
use case explicitly needs sync while out and about, so the plugin needs an
optional TURN relay fallback that each device can configure for its own
network/provider without the plugin maintainer hosting or bundling a relay
service.

## What Changes

- Add optional per-device TURN server settings: one or more TURN/TURNS URLs plus
  optional username/credential, with an explicit enable/clear action.
- Pass the configured TURN servers to Trystero's `turnConfig` for the peer
  WebRTC rooms used by pairing and note sync, so relay candidates are available
  whenever direct connectivity fails. Direct P2P remains preferred by ICE.
- Validate user-entered TURN configuration and surface actionable feedback for
  malformed/incomplete entries without breaking existing connectivity settings.
- Provide an explicit **Test TURN settings** action that probes the current form
  values for a WebRTC relay candidate and reports success or actionable ICE
  failure details without saving or logging credentials.
- Keep TURN credentials local to the device and out of note content/frontmatter
  and peer signaling; never log the credential.
- Document in settings/README that TURN is optional, that users supply their
  own server/provider (no default or bundled relay), and that TURN relays see
  connection metadata but not end-to-end-encrypted note content.
- No bundled default TURN provider, no maintainer-hosted relay, and no paid
  TURN service/monetization in this change.

## Capabilities

### New Capabilities

- `turn-connectivity`: optional, per-device TURN server configuration and
  applying it as a WebRTC relay fallback for pairing and note-sync rooms, while
  keeping direct P2P as the default and credentials local.

### Modified Capabilities

- None.

## Impact

- **Affected code**: plugin settings schema and settings tab UI (`settings.ts`,
  `main.ts`), shared Trystero room configuration used by pairing and note-sync
  rooms (`pairing-service.ts`, `room-session.ts`), and new TURN config
  parsing/validation helpers.
- **Data**: adds local plugin TURN settings; no change to note content,
  frontmatter, sidecar share/identity schema, or CRDT snapshot format.
- **Dependencies**: none new; uses Trystero's existing `turnConfig` room option.
- **Out of scope**: running/selling a TURN service, provider account/credential
  issuance, subscription/licensing UI, signaling-strategy changes, and
  reconnect/anti-entropy hardening.
