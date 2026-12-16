## Why

The plugin still carries `obsidian-sample-plugin` metadata (package name,
description, and sample copyright holder), the README documents the optional
TURN relay but does not disclose the default Nostr signaling relays or
Google/Cloudflare STUN servers, and `npm run lint` reports 17 warnings. These
are small, independent cleanups needed before publishing the plugin.

## What Changes

- Replace the sample copyright holder in `LICENSE` with the plugin author,
  Ingo Fruend.
- End the `manifest.json` description with a period.
- Give `package.json` the plugin's real name (`note-share-ptp`) and a
  description that reflects the plugin, keeping it in sync with the manifest.
  Sync the root package metadata in `package-lock.json` as well.
- Resolve all ESLint warnings:
  - Configure the sentence-case rule's acronym handling for terms such as
    TURN, P2P, STUN, NAT, and URL/URLs, and handle the literal `turn:`/`turns:`
    URL placeholder separately, so intentional technical casing is accepted
    while the rule stays enabled for real sentence-case violations.
  - Suppress the `prefer-setting-definitions` warning for
    `NoteShareSettingTab` with a documented rationale: the declarative
    settings API is not available in the project's installed Obsidian
    typings (`1.12.3`) and would require raising the minimum supported app
    version beyond `1.8.7`. Revisit when that minimum is raised.
- Expand `README.md` with a clear explanation of the remote services the
  plugin uses and why:
  - public Nostr relays for Trystero signaling (peer discovery and WebRTC
    connection handshake);
  - Google and Cloudflare STUN servers from Trystero's default ICE
    configuration (used to discover a direct connection path);
  - optional, user-supplied TURN relays (fallback when direct connectivity
    fails).
  Explain what each service can see and confirm that note content is not sent
  to signaling or STUN servers, and remains end-to-end encrypted through an
  optional TURN relay.

## Capabilities

### New Capabilities

None. This change updates project metadata, documentation, and lint
configuration only; it does not change runtime behavior.

### Modified Capabilities

None.

## Impact

- **Affected files**: `LICENSE`, `manifest.json`, `package.json`,
  `package-lock.json`, `eslint.config.mts` and/or targeted ESLint comments in
  `src/main.ts` / `src/settings.ts`, and `README.md`.
- **Dependencies**: none.
- **Runtime / data**: no runtime behavior, storage, protocol, or data-format
  changes; no version bump.
