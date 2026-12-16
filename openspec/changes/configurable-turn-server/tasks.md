## 1. TURN configuration module and storage

- [x] 1.1 Add a framework-independent TURN config module (e.g.
      `src/connectivity/turn-config.ts`) defining the serializable config record,
      URL parsing/deduplication, validation (`turn:`/`turns:` scheme, non-empty
      host, no embedded whitespace, both-or-neither credentials, both-blank
      no-auth allowed), and conversion to Trystero `TurnServerConfig[]`.
- [x] 1.2 Add a local TURN settings store backed by Obsidian app-local storage
      (`app.loadLocalStorage` / `app.saveLocalStorage`, not vault `data.json`),
      with safe loading/sanitization of persisted data and a clear/remove
      operation.
- [x] 1.3 Ensure validation/normalization errors are field-appropriate for the
      settings UI and never include the credential value.

## 2. Apply TURN configuration to WebRTC rooms

- [x] 2.1 Add a shared room-options path that omits `turnConfig` entirely when
      no valid TURN config is stored and supplies it when one is.
- [x] 2.2 Pass the configured `turnConfig` into the pairing room in
      `PairingService` so pairing can use relay candidates across restrictive
      networks.
- [x] 2.3 Pass the configured `turnConfig` into `SyncRoomSession`'s
      per-paired-device room joins; keep direct P2P candidates enabled.
- [x] 2.4 Leave `resolveLocalUserId`'s passive identity-probe room without TURN
      configuration.
- [x] 2.5 Add a room-session restart/reconcile path (on valid TURN save or
      clear) that closes active sync room sessions and rejoins them with the
      new ICE configuration without altering note/sidecar state.

## 3. Settings UI and documentation

- [x] 3.1 Extend the settings tab with a "TURN relay (optional)" section:
      multi-URL input, username, masked credential input, current status/count,
      inline validation error area, **Save TURN settings**, and **Clear**
      actions wired to the plugin.
- [x] 3.2 Add settings copy explaining TURN is optional for restrictive
      networks such as cellular, that users supply their own server/provider
      (none bundled), that partial credentials are rejected, and that the relay
      sees connection metadata while note content stays end-to-end encrypted.
- [x] 3.3 Update README/documentation with provider-agnostic TURN guidance,
      example `turn:`/`turns:` URLs, the no-bundled-provider/privacy note, and
      the warning about anonymous/public relays.
- [x] 3.4 Wire save/clear handlers in `main.ts` to validate, persist locally,
      update in-memory TURN config, recreate active sync room sessions (and
      apply new config to subsequent pairing attempts), and show success/error
      feedback without logging credentials.
- [x] 3.5 Add a **Test TURN settings** action in the settings tab that validates
      the current form values, probes for a WebRTC relay candidate via a
      temporary peer connection, and reports success/ICE-error details without
      saving or logging credentials.
- [x] 3.6 Add automated checks for the TURN test probe success, ICE-error, and
      credential-redaction paths.

## 4. Verification

- [x] 4.1 Verify TURN config parsing/validation and local storage behavior
      (including invalid input retaining previous valid config and clear
      reverting to default) with automated checks or a test harness.
- [x] 4.2 Verify room wiring: pairing and sync room joins include configured
      `turnConfig` when set, omit it when unset, and identity-probe remains
      unaffected; verify credential values never appear in note files,
      `data.json`, sidecar/snapshots, notices, or console output.
- [x] 4.3 Run `npm run build` and `npm run lint` (ignoring untracked packaging
      artifacts or adding them to `.gitignore`).
- [x] 4.4 Manually verify against a TURN server: save valid TURN settings,
      confirm active paired-device rooms reconnect, phone-on-cellular sync
      succeeds via relay, clearing returns to direct-only behavior, and
      invalid/partial credentials show errors without changing active config.
