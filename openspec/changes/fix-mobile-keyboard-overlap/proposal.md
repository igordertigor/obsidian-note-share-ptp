## Why

On mobile, the on-screen keyboard regularly covers the text field the user is
typing into inside this plugin's modals — the pairing code field, the
nickname fields — because Obsidian's default modal sizing is computed from
the pre-keyboard viewport height, not the space actually left once the
keyboard is shown. The user can't see what they're typing without first
dismissing the keyboard, which is exactly the moment pairing codes (entered
during a live phone call or in person) are most error-prone to mistype.

## What Changes

- Add a small, reusable mobile-keyboard-visibility fix applied to this
  plugin's own modals: while a text input inside one of the plugin's modals
  has focus on mobile, the modal content gains enough extra scrollable space
  below the input so the platform's native "scroll focused field into view"
  behavior can actually lift it above the keyboard; the extra space
  disappears again once nothing inside the modal is focused.
- Apply this to every current modal that can be typed into on mobile:
  `PairingModal` (join-by-code field, post-pairing nickname field),
  `PairedDevicesModal` (per-device nickname field), and `PendingSharesModal`
  (destination-path field).
- Introduce one small shared helper (not copy-pasted per modal) so any
  future modal with a text input gets the same behavior automatically by
  construction, rather than needing this fix re-applied by hand.

## Capabilities

### New Capabilities
- `mobile-keyboard-visibility`: the cross-cutting requirement that a focused
  text input inside one of this plugin's modals stays visible above the
  on-screen keyboard on mobile, and the mechanism (shared helper + styling)
  that satisfies it for current and future modals.

### Modified Capabilities

None. `device-pairing` is affected only at the implementation level (its
modals adopt the shared helper); no pairing behavior or requirement changes.

## Impact

- **Affected files**: `src/pairing/pairing-modal.ts`,
  `src/pairing/paired-devices-modal.ts`, `src/sync/pending-shares-modal.ts`,
  `styles.css`; a new small shared helper module
  (`src/utils/mobile-modal.ts`).
- **Not affected now**: `src/sync/share-note-modal.ts` has no free-text
  input today, but should adopt the same helper if one is ever added. The
  TURN settings textarea lives in the plugin's `PluginSettingTab`, a
  different, already full-page/scrollable surface from a modal — out of
  scope here unless it's separately confirmed to have the same problem.
- **Dependencies**: none; CSS/DOM-only, no new packages.
- **Runtime / data**: no change to pairing, sync, or storage behavior; purely
  a visual/layout fix scoped to mobile. No version-sensitive API is used
  beyond the existing `Modal` class and the `is-mobile` body class Obsidian
  already applies.
