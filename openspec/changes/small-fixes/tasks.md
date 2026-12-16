## 1. Metadata

- [ ] 1.1 Update `LICENSE` copyright holder to Ingo Fruend and the year to
      2026, replacing the sample Dynalist Inc. notice.
- [ ] 1.2 Add a trailing period to the `manifest.json` description.
- [ ] 1.3 Set `package.json` `name` to `note-share-ptp` and update its
      description to match the plugin; sync the root metadata in
      `package-lock.json` without changing the version.

## 2. Linting

- [ ] 2.1 Reproduce the current `npm run lint` warnings and confirm the split:
      16 sentence-case false positives (acronyms/URL placeholders) and one
      `prefer-setting-definitions` warning.
- [ ] 2.2 Configure `obsidianmd/ui/sentence-case` with an acronym allowlist
      for the plugin's technical terms (TURN, P2P, STUN, NAT, URL(s)) and a
      narrow exception for `turn:`/`turns:` placeholders, keeping the rule
      enabled for real sentence-case violations.
- [ ] 2.3 Add a narrow, commented suppression for
      `obsidianmd/settings-tab/prefer-setting-definitions` on
      `NoteShareSettingTab`, explaining the Obsidian 1.13 API vs current
      `obsidian@1.12.3` typings / `minAppVersion` 1.8.7 constraint.
- [ ] 2.4 Run `npm run lint` and confirm it completes with zero warnings.

## 3. README remote services documentation

- [ ] 3.1 Add a remote-services section explaining Nostr relay signaling:
      what it is used for in pairing/sync, that relays are public and
      library-managed, that signaling is encrypted and note content is not
      sent, and what metadata relay operators can observe.
- [ ] 3.2 Document Google/Cloudflare STUN defaults: why they are used
      (public IP/port discovery for direct P2P), that no note content is sent,
      and what connection metadata providers see.
- [ ] 3.3 Ensure optional TURN is covered clearly as a user-supplied fallback:
      when it is contacted, what the relay can see, that note content remains
      end-to-end encrypted, and that it counts against provider quota; link to
      the existing TURN section for configuration details.
- [ ] 3.4 State the overall data boundary: note content only travels over the
      encrypted peer WebRTC channel between paired devices, and note that
      signaling/STUN defaults come from the bundled Trystero version.

## 4. Verification

- [ ] 4.1 Validate JSON files and run `npm run build`, `npm test`, and
      `npm run lint`.
- [ ] 4.2 Review the diff for scope: no runtime behavior/data changes, no
      secrets in README, and all listed remote services accurately described.
