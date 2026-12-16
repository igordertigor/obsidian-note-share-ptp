## Context

The repository was created from `obsidian-sample-plugin` and still contains
sample metadata: `LICENSE` names Dynalist Inc., `package.json` uses
`obsidian-sample-plugin` with the sample description, and `manifest.json` has
an unterminated description. The plugin's actual remote-services footprint is
spread across Trystero defaults and existing TURN support; the README currently
documents only TURN. `npm run lint` currently reports 17 warnings: 16 sentence-
case warnings caused by uppercase technical acronyms/protocol URLs and one
`prefer-setting-definitions` warning.

Relevant current defaults from the pinned dependencies (`trystero@0.27.0`,
`@trystero-p2p/nostr@0.27.0`, `@trystero-p2p/core@0.27.0`):
- signaling uses Trystero's default Nostr strategy with a list of public
  `wss://` relays maintained by the library;
- default ICE servers are `stun:stun0.l.google.com:19302`,
  `stun:stun1.l.google.com:19302`, `stun:stun2.l.google.com:19302`, and
  `stun:stun.cloudflare.com:3478`;
- TURN is only added when the user saves their own configuration.

## Goals / Non-Goals

**Goals:**
- Make project metadata accurately identify the plugin and its author.
- Get `npm run lint` to zero warnings without weakening useful rules.
- Disclose every remote service the plugin contacts, why it is contacted, and
  what data each service can or cannot observe.

**Non-Goals:**
- No change to pairing, sync, signaling strategy, ICE configuration, TURN
  behavior, or stored data.
- No relocation or replacement of remote services, and no new privacy
  controls/settings.
- No version bump, release, or rewrite of unrelated sample-plugin README
  sections.
- No migration to Obsidian's declarative settings API in this change.

## Decisions

### 1. Metadata cleanup

- Change `LICENSE` to `Copyright (C) 2026 by Ingo Fruend`, removing the
  inherited Dynalist Inc. sample notice. Alternative of keeping the
  `2020-2026` range rejected because that range belongs to the sample
  template, not this project's history.
- Add a trailing period to the `manifest.json` description:
  `Peer-to-peer sharing of individual notes.`
- Set `package.json` `name` to `note-share-ptp` (matching the manifest id) and
  use a description consistent with the manifest, e.g.
  `Peer-to-peer sharing of individual notes.` Update the matching root
  metadata in `package-lock.json` so `npm ci` stays consistent; leave version
  unchanged.

### 2. Lint warning resolution

- The 16 sentence-case warnings are false positives caused by acronyms and
  literal protocol placeholders (`TURN`, `P2P`, `STUN`, `NAT`, `URL(s)`,
  `turn:`/`turns:`). The rule already supports options for this. Add a
  targeted override of `obsidianmd/ui/sentence-case` in `eslint.config.mts`
  with an acronym allowlist for the plugin's technical terms and narrow
  handling for URL placeholders (via rule ignore patterns or a line-level
  suppression where the placeholder itself is the issue). Keep the rule
  enabled for all other UI copy and keep `enforceCamelCaseLower` as
  recommended.
  - Alternative considered: disable the rule globally or convert acronyms to
    lowercase. Rejected because it would hide real sentence-case violations
    or produce incorrect UI labels (`Turn`, `nat`, etc.).
- The one genuine warning is `obsidianmd/settings-tab/prefer-setting-definitions`.
  The installed `obsidian` typings are `1.12.3` and do not contain
  `getSettingDefinitions()`; the plugin's `minAppVersion` is `1.8.7`.
  Implementing the declarative API now is not possible or supported for the
  existing minimum version. Add a narrow suppression with a comment on
  `NoteShareSettingTab` recording this, and note adoption as a follow-up when
  `minAppVersion` is raised for Obsidian 1.13+.

### 3. README remote-services disclosure

Add a dedicated "Remote services" (or "Network services and privacy") section
near the top of the README, before or alongside the existing TURN section,
with a short table/list covering:

1. **Nostr relay signaling**: Trystero's default strategy uses public Nostr
   WebSocket relays (library-managed list, not operated by this plugin) to
   discover peers and exchange WebRTC connection handshake/signaling for
   pairing and paired-device sync rooms. Trystero encrypts signaling with the
   room password; note content/filenames are not sent to relays. Relay
   operators can observe connection metadata such as IP address, timing, and
   traffic patterns.
2. **Google/Cloudflare STUN**: Trystero's default ICE configuration uses
   Google and Cloudflare STUN servers to discover the device's public
   IP/port candidate so peers can attempt a direct connection. STUN requests
   contain no note content; the providers see connection metadata (IP address,
   timing). These are always active defaults, not user-configured in this
   plugin.
3. **Optional TURN**: only contacted when the user configures their own TURN
   server; used as a relay fallback when direct ICE fails. TURN relays
   encrypted WebRTC traffic (so note content stays end-to-end encrypted) but
   sees connection metadata and traffic patterns, and relayed traffic counts
   against the user's provider quota. No TURN server is bundled or operated by
   the plugin; existing TURN configuration/privacy/credential guidance stays.

Also state that note content travels only over the encrypted peer-to-peer
WebRTC channel between paired devices, and reference the existing TURN section
instead of duplicating it. Note that the relay/STUN defaults come from the
bundled Trystero version and should be re-checked when Trystero is upgraded.

## Risks / Trade-offs

- **[Risk]** A broad lint suppression could mask future real UI copy issues.
  → Keep only a targeted rule option/narrow suppressions and retain the rule
  enabled; verify remaining warnings are gone without disabling all checks.
- **[Risk]** README could overclaim privacy (e.g., saying relays see nothing).
  → Describe metadata visibility explicitly and distinguish signaling/STUN
  from encrypted peer-to-peer/TURN payloads; check statements against
  `trystero@0.27.0` and `@trystero-p2p/core` defaults.
- **[Risk]** Trystero default relays/STUN servers can change in a dependency
  upgrade, making README stale. → State that defaults come from the bundled
  Trystero version and review this section when upgrading Trystero.
- **[Risk]** Manually editing `package-lock.json` could corrupt it. →
  Update via the package manager or edit only the root name/description, then
  verify with `npm ci`/build.

## Migration Plan

None needed. All changes are non-runtime metadata, documentation, and lint
configuration. Rollback is a straightforward revert of the changed files.

## Open Questions

- None blocking. During implementation, confirm the exact copyright year
  (`2026`) and package description wording with the author if desired.
