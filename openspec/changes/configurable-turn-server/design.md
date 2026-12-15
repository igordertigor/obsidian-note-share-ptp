## Context

Trystero currently joins rooms with its default WebRTC RTCConfiguration, which
includes public STUN servers but no TURN relay. Direct connections work on many
networks, but symmetric NAT / carrier-grade NAT (commonly cellular) cannot be
traversed with STUN alone. Trystero accepts a `turnConfig` room option (an array
of `TurnServerConfig` entries appended to its default ICE servers) and exposes
`turnConfigured` on `peer-connect-failed` room errors. This change adds an
optional, user-supplied TURN configuration without operating or selling a relay
service.

## Goals / Non-Goals

**Goals:**
- Let each device optionally configure one or more TURN/TURNS URLs and an
  optional username/credential pair for its own relay server/provider.
- Apply that configuration to every peer-connecting WebRTC room (pairing and
  paired-device sync rooms), while keeping TURN off by default and direct P2P
  preferred when available.
- Validate input and surface clear errors without discarding a previously valid
  configuration.
- Keep credentials local and out of notes, sidecar data, signaling, and logs.
- Apply changed settings to existing room sessions so a user who configures
  TURN specifically to fix a failing mobile connection sees it take effect
  without restarting the plugin.

**Non-Goals:**
- Bundling a default TURN provider, credentials, or maintainer-hosted relay.
- Selling, licensing, or provisioning TURN service/accounts.
- Force-relay mode (`iceTransportPolicy: 'relay'`).
- Multiple independent TURN server entries with different credentials; one
  URL list + one optional credential pair covers a provider's UDP/TCP/TLS
  endpoints.
- Reconnect/anti-entropy hardening and signaling-strategy changes.

## Decisions

### 1. One logical TURN configuration stored locally per device

Settings expose:
- `urls`: one or more `turn:` / `turns:` URLs, separated by whitespace, commas,
  or newlines (deduplicated, trimmed).
- `username` and `credential`: either both empty or both supplied; these apply
  to all configured URLs.

Store this in Obsidian's app-local storage via `app.loadLocalStorage` /
`app.saveLocalStorage` under a plugin-specific key, not in the vault's
`data.json` settings/sidecar file. `data.json` lives inside the vault and may
be synced/copied (Syncthing, iCloud, Obsidian Sync, git); credentials should not
ride along with note sync. The settings UI masks the credential input and
never logs it.

**Alternative considered:** store TURN fields in `NoteShareSettings`/`data.json`.
Rejected because credentials would be written into the vault tree and could be
exposed by vault sync/backups.

### 2. Pure parser/validator module, passed through a shared room-config helper

Add a small framework-independent helper (e.g. `src/connectivity/turn-config.ts`)
with:
- a serializable `TurnConfigRecord` shape (`urls`, `username`, `credential`);
- `parseTurnConfigInput(...)` / `validateTurnConfig(...)` returning either a
  normalized config or field-level errors;
- `toTrysteroTurnConfig(config)` producing Trystero's `TurnServerConfig[]`
  (`[{ urls, username, credential }]` when credentials are present, or
  `[{ urls }]` when both are intentionally blank for a no-auth server).

URL validation requires `turn:` or `turns:` scheme, non-empty host, and no
embedded whitespace. Both-or-neither credentials is enforced; both blank is
accepted for an explicitly configured no-auth server, with settings copy
warning that public/anonymous relays should not be trusted with sensitive use.
Invalid input is rejected before saving; the existing stored config remains
active. Clearing removes the stored record entirely.

A shared room-option helper supplies `turnConfig` to Trystero `joinRoom()`
calls. `turnConfig` is omitted entirely when no valid config is stored, so
default STUN-only behavior is unchanged.

### 3. Apply TURN to pairing and sync rooms, but not the identity probe

Pass the configured `turnConfig` to:
- `PairingService`'s ephemeral pairing room, so pairing also works across
  restrictive networks;
- `SyncRoomSession`'s long-lived per-paired-device rooms, so note sync can use
  relay candidates.

Do not pass it to `resolveLocalUserId`'s passive identity-probe room: that room
only resolves the local keypair/userId and never establishes peer connections,
so it should not trigger TURN allocations or contact a TURN server on load.
Direct host/srflx candidates stay enabled — TURN is only an ICE fallback.

### 4. Recreate active sync room sessions when TURN config changes

Existing WebRTC peer connections gathered their candidates with the old
RTCConfiguration; updating settings alone would not affect them. On a valid
settings save or clear, close all current `SyncRoomSession`s and reconcile the
room manager so they rejoin with the new room options. Pairing services always
read the latest config when created. This reconnects paired rooms once and is a
one-time cost when the user configures/clears TURN.

**Alternative considered:** only apply on next plugin reload/new room. Rejected
because a user adding TURN to fix a currently failing cellular connection would
otherwise not see it work until restarting Obsidian.

### 5. UI: optional section with explicit save/clear and status

Extend the plugin settings tab with a "TURN relay (optional)" section:
- URL text area/input, username, masked credential;
- a status line showing whether TURN is currently configured (e.g. URL count)
  and any validation error;
- **Save TURN settings**, **Clear**, and **Test TURN settings** actions.
- a test result line reporting whether the current form values yielded a relay
  candidate or which ICE failure occurred (never including credentials).
Copy explains that TURN is a fallback for restrictive networks such as
cellular, that the user supplies their own server/provider (no default is
bundled), and that the relay sees connection metadata but note contents remain
end-to-end encrypted.

### 6. Explicit TURN test action uses a temporary WebRTC probe

The settings tab offers **Test TURN settings**, which validates the current
form values, creates a temporary `RTCPeerConnection` with the parsed
configuration, creates a data channel/offer to start ICE gathering, and waits
for a `relay` candidate or ICE gathering completion/timeout (10 seconds). It
reports success with the relay transport or failure with candidate error
details (URL, code, text) and closes the probe connection. It does not persist
settings, does not force relay for normal rooms, and never includes credentials
in UI feedback or logs.

## Risks / Trade-offs

- **[Risk]** Syntax validation cannot prove the TURN server is reachable, has
  valid credentials, or supports the configured transports. → **Mitigation**:
  document provider URL examples (`turn:...?transport=udp`, `turn:...?transport=tcp`,
  `turns:...:5349?transport=tcp`), provide an explicit **Test TURN settings**
  action that allocates a temporary WebRTC relay candidate and surfaces concise
  ICE errors without logging credentials, keep the existing direct path enabled,
  and leave active ICE error logs visible for debugging.
- **[Risk]** Credentials are stored in plaintext in app-local storage on the
  device. → **Mitigation**: keep them out of vault files/sync, never log them,
  mask the UI input, and document using limited/short-lived provider credentials.
- **[Risk]** Recreating room sessions on settings save briefly disconnects all
  peers and triggers a new handshake. → **Mitigation**: only do this on
  explicit save/clear (not per keystroke), and rely on the existing state-vector
  handshake to resync on rejoin.
- **[Risk]** Relay bandwidth/keepalive usage counts against the user's own
  provider quota, especially for always-on mobile connections. → **Mitigation**:
  document that TURN is used only when direct ICE fails; no plugin-side
  metering exists or is needed for a user-supplied server.
- **[Risk]** Different peers may configure different TURN servers; standard
  ICE can often interop via relay candidates, but differing tests/servers may
  be less reliable than sharing one provider. → **Mitigation**: document that
  a single peer behind restrictive NAT often only needs TURN on that device,
  while if both sides need relay, using the same server/provider is most
  reliable.

## Migration Plan

Greenfield optional setting: on first load no TURN config exists, so behavior
is identical to the current STUN-only setup. Adding a config writes local
storage and recreates room sessions; clearing deletes local storage and
reverts to defaults. Rollback means clearing the setting (or removing the local
storage key); no note, sidecar, or snapshot migration is involved.

## Open Questions

- None blocking. Implementation can refine exact settings copy for the
  no-auth case, but both-blank is accepted and partial credentials are
  rejected.
