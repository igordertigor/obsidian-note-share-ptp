## Context

This plugin's modals (`PairingModal`, `PairedDevicesModal`, and the plain
`Modal` subclass used elsewhere) are built with Obsidian's `Modal` base
class and render plain DOM via `contentEl.createEl(...)`. Obsidian sizes a
modal on mobile as:

```css
.modal {
	max-height: var(--dialog-max-height);
}
.is-phone .modal-container {
	--dialog-max-height: calc(100vh - var(--safe-area-inset-top));
}
```

`100vh` is computed from the *layout* viewport, which on iOS/Android does
not shrink when the on-screen keyboard appears — the keyboard overlays the
bottom of that viewport instead. So a modal that is already as tall as (or
taller than) the visible area has no extra room to scroll a lower-half input
up and out from under the keyboard: the browser/WebView's native
"scroll the focused field into view on focus" behavior has nothing to work
with, because the modal's own content box isn't taller than its visible
box. This is a known, confirmed-in-the-wild Obsidian issue (not something
this plugin caused) — see the Obsidian forum thread ["Mobile: Shrink modal
height on typing to accommodate the
keyboard"](https://forum.obsidian.md/t/mobile-shrink-modal-height-on-typing-to-accomodate-the-keyboard/117408),
which links plugin issues hitting the exact same symptom (Remotely Save,
Obsidian Tasks) and confirms there is no app-level fix yet; plugin authors
currently have to work around it themselves.

`obsidian-tasks` shipped a working, minimal fix for this exact problem
([PR #3918](https://github.com/obsidian-tasks-group/obsidian-tasks/pull/3918)):
add generous `padding-bottom` to the modal's content element, but **only**
while something inside the modal has focus (`:focus-within`), scoped to
`.is-mobile`. This manufactures the slack space the native scroll-into-view
behavior needs, without permanently making every modal taller or touching
layout on desktop.

## Goals / Non-Goals

**Goals:**
- While a text input inside one of this plugin's modals is focused on
  mobile, the input ends up visible above the on-screen keyboard, using the
  platform's native scroll behavior rather than reimplementing keyboard
  tracking.
- One shared mechanism, so this is "correct by construction" for every
  current modal with a text input and for any modal added later — no
  per-modal CSS to remember to copy.
- No visible change on desktop, and no visible change on mobile while
  nothing in the modal is focused.

**Non-Goals:**
- No JavaScript keyboard-height tracking (`VisualViewport` resize
  listeners, Capacitor `Keyboard` plugin, etc.). The CSS-only
  `:focus-within` technique already fully solves this for plain DOM modals
  and has a working precedent in another widely-used Obsidian plugin; a
  JS-driven approach would add complexity and failure modes (resize
  listener lifecycle, double-scroll fights with the WebView) for no
  behavioral gain here.
- No change to the TURN settings textarea in `NoteShareSettingTab`. Settings
  tabs are Obsidian's own full-page, natively-scrollable surface, a
  different DOM shape from a capped-height `Modal`; nothing here indicates
  it has the same symptom, and fixing it (if ever needed) is a separate,
  narrower change.
- No change to `ShareNoteModal`: it currently has no free-text input
  (checkboxes only), so there is nothing to keep visible above a keyboard.
  It still gets the marker class for forward-compatibility (see Decision 2)
  at zero behavioral cost today.
- No attempt to shrink/resize the whole modal (the `--dialog-max-height`
  `100vh`-to-`100dvh` fix the forum thread proposes is an Obsidian-core fix,
  out of this plugin's control, and `100dvh` support/behavior still varies
  enough across embedded mobile WebViews that relying on it alone is risky).

## Decisions

### 1. CSS-only `:focus-within` padding, scoped to `.is-mobile`

Add, in `styles.css`:

```css
.is-mobile .note-share-ptp-modal:focus-within .modal-content {
	padding-bottom: clamp(220px, 35vh, 360px);
}
```

- `.is-mobile` is the body class Obsidian already applies on phones and
  tablets (used by other plugins for exactly this kind of mobile-only
  override); scoping to it keeps desktop layout untouched.
- `:focus-within` on the modal's own root element means the padding exists
  only while an input/textarea inside the modal actually has focus (i.e.
  while a keyboard is plausibly showing), and disappears the instant focus
  leaves — no explicit show/hide bookkeeping needed.
- The `clamp(220px, 35vh, 360px)` bounds mirror `obsidian-tasks`'s shipped,
  device-tested values: enough slack on short phones (220px floor), scaling
  with taller screens (35vh), capped so very tall screens don't get an
  oversized blank area (360px floor isn't exceeded). Pixel-based bounds are
  used (not `rem`) so the fix's size doesn't move when the user changes
  Obsidian's font-size setting — the gap compensates for keyboard height,
  which is independent of text size.
- Alternative considered: change `--dialog-max-height` to use `100dvh`.
  Rejected as an app-level concern this plugin doesn't own and that the
  Obsidian team hasn't shipped; even if overridden locally, dynamic-viewport
  unit behavior during active keyboard transitions is inconsistent enough
  across mobile WebViews that it isn't a safe sole fix on its own.
- Alternative considered: a `VisualViewport`-driven JS resize/scroll
  handler. Rejected as more code and more failure surface (listener
  lifecycle across `onOpen`/`onClose`, interaction with Obsidian's own
  modal-close-on-outside-tap handling) for no improvement over the
  CSS-only technique for this plugin's simple, plain-DOM modals.

### 2. One shared helper/marker, not per-modal CSS classes

Add a tiny helper, e.g. `src/utils/mobile-modal.ts`:

```ts
const MOBILE_KEYBOARD_SAFE_CLASS = 'note-share-ptp-modal';

/** Keeps a focused text input inside `modal` visible above the mobile
 *  on-screen keyboard. Call once, from `onOpen()`. */
export function enableMobileKeyboardSafeArea(modal: Modal): void {
	modal.modalEl.addClass(MOBILE_KEYBOARD_SAFE_CLASS);
}
```

Call it from each modal's `onOpen()` (`PairingModal`, `PairedDevicesModal`,
and `ShareNoteModal` for forward-compatibility). The CSS rule in Decision 1
targets this one class, so:
- Adding a text input to any existing or future modal automatically gets
  the fix — nothing to remember per call site beyond the one existing
  `onOpen()` line every modal already has.
- The helper is the single place that encodes "this is how our modals avoid
  the mobile keyboard"; if the mechanism ever needs to change (e.g. an
  app-level fix lands and this becomes unnecessary, or a JS-based approach
  is needed for some new modal shape), it changes in one file.
- Alternative considered: add the marker class directly in each modal's
  `render()`/`onOpen()` by literal string (`this.modalEl.addClass('note-
  share-ptp-modal')`). Rejected only because a named helper documents
  *why* the class exists at the call site and is easier to grep for than a
  bare string repeated three-plus times.
- Alternative considered: a shared base class (e.g. `class
  KeyboardAwareModal extends Modal`) that all plugin modals extend instead
  of `Modal` directly. Rejected for this change: it would require touching
  every modal's class declaration and constructor chain for a one-line
  effect better expressed as a function call inside the `onOpen()` every
  modal already defines; revisit only if a second cross-cutting modal
  concern shows up and a shared base starts paying for itself.

### 3. No change to input `.focus()` calls

None of this plugin's modals currently call `.focus()` programmatically on
an input, so the `{ preventScroll: true }` precaution `obsidian-tasks` also
needed (to avoid its own autofocus call fighting the keyboard-avoidance
scroll) doesn't apply yet. If autofocus is added to a modal's primary input
in a future change, that change should pass `{ preventScroll: true }` to
avoid the same double-scroll conflict.

## Risks / Trade-offs

- **[Risk]** `clamp(220px, 35vh, 360px)` is a heuristic tuned by another
  plugin on specific devices (iPhone 17 Pro at several Obsidian/iOS text
  sizes), not derived from this plugin's own measurements. → Reuse the same
  bounds as a sound starting point (same problem, same `.modal-content`
  structure); adjust the three constants if manual testing on this
  plugin's actual modals (shorter than `obsidian-tasks`'s edit-task modal)
  shows the gap is noticeably too large or still insufficient.
- **[Risk]** `:focus-within` support: universally supported in the mobile
  WebViews Obsidian embeds (modern iOS/Android); no fallback needed.
- **[Risk]** A future modal might embed a focusable element where keeping
  the keyboard-safe padding active is undesirable (e.g. a non-text
  `contenteditable`-free widget that still matches `:focus-within`). →
  Scope is `.note-share-ptp-modal` only (opt-in via the helper), so any
  modal that doesn't call `enableMobileKeyboardSafeArea` is entirely
  unaffected; a modal that does call it but has no text input just never
  triggers the mobile-only `:focus-within` padding in practice (checkboxes
  don't bring up a keyboard).
- **[Trade-off]** The extra bottom padding is blank space purely to give
  the browser/WebView room to scroll into; it's only ever visible while
  actively typing on mobile, which matches the one plugin that has already
  shipped this trade-off to users.

## Migration Plan

None needed — additive CSS class and a new, non-breaking helper call in
existing `onOpen()` methods. No data, API, or stored-settings changes.
Rollback is removing the CSS rule, the helper module, and its three call
sites.

## Open Questions

- Exact `clamp()` bounds should be confirmed against this plugin's own
  modals during manual mobile testing (see tasks.md); the `obsidian-tasks`
  values are the starting point, not guaranteed final.
