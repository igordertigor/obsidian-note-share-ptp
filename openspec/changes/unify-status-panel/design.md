## Context

Today there are two separate, device-scoped (not file-scoped) listing
surfaces, each its own command and modal:

- `PairedDevicesModal` (`src/pairing/paired-devices-modal.ts`), opened by
  "Show paired devices" — lists paired devices, lets the user rename a
  local nickname.
- `PendingSharesModal` (`src/sync/pending-shares-modal.ts`), opened by
  "Show pending shares" (just shipped in `approve-incoming-shares`) —
  lists unreviewed incoming shares, with destination editing, collision
  validation, and an Accept action.

A third device-scoped fact — which notes are currently actively shared,
and with whom — has no listing UI at all. `SidecarStore.listShares()`
already exists and is used internally (room wiring, rename/delete
housekeeping), but nothing renders it for the user.

`docs/architecture.md`'s "Visibility: participants sidebar" section
describes a *different*, future, file-scoped surface (Change 2 in its
delivery plan): a per-note sidebar panel showing that note's
participants and sync freshness, opened while a shared note is active.
This change does not build that. It only consolidates the device-scoped,
on-demand surfaces that already exist or were just designed.

`approve-incoming-shares`'s design explicitly decided (Decision 5) that
pending-share discoverability should be "a one-shot Notice + an
on-demand command/modal... deliberately not a sidebar or a status
indicator," because pending shares are bursty and not file-contextual.
This change does not contradict that: the result is still a single
on-demand command/modal, opened deliberately, with no ambient badge or
persistent chrome. What changes is that it now also lists paired devices
and active shares in the same on-demand surface, and that the review
command the Notice points to is this combined one rather than a
pending-only one.

## Goals / Non-Goals

**Goals:**
- One on-demand command/modal replaces the two existing ones, plus
  covers the previously-missing "what am I currently sharing" gap.
- Pending shares — the one section that represents something the user
  may need to act on — are shown first, not last, so opening the modal
  (whether via the Notice or the command) surfaces anything needing a
  decision without scrolling.
- Clearing the last pending share collapses cleanly back to a view that
  still shows something useful (paired devices, shared notes), not an
  empty "nothing to review" dead end.
- Shared notes are individually openable (click a note name to open that
  file), without adding any new action beyond that for v1.

**Non-Goals:**
- No new persistent/ambient UI (status bar item, ribbon icon, sidebar
  leaf, badge count). This stays a `Modal`, opened on demand, exactly as
  today's two modals are.
- No "stop sharing"/leave action on the Shared notes section. There is
  no user-facing unshare command anywhere in the plugin yet (leaving is
  future work per `docs/architecture.md`'s Change 2); this change is
  display-only for that section.
- No change to the per-note participants sidebar described in
  `docs/architecture.md` — that remains separate, future, file-scoped
  work.
- No sidecar schema changes. `listShares`, `listPairedDevices`, and
  `listPendingShares` already exist and already return everything this
  view needs.
- No change to the pending-share lifecycle, validation, or acceptance
  logic in `sync-engine.ts` — only where its UI is hosted.

## Decisions

**1. One new capability (`share-status-panel`) owns the combined view,
rather than folding its requirements into one of the three existing
capabilities.** The ordering and empty-section rules are a cross-cutting
concern that doesn't belong to any single one of `device-pairing`,
`incoming-share-review`, or `note-sync` — none of them should have to
describe the other two's presence to specify its own listing
requirement. Each existing capability's "listing"/"review" requirement
is updated to say it is presented as a section of the combined view;
the combined view's own command, section order, and empty-section
behavior live in the new capability. This mirrors how
`incoming-share-review` itself was already split out of `note-sync`
rather than crammed into it.

**2. Section order is Pending shares → Paired devices → Shared notes —
urgent-first, not calm-first.** Alternative considered: Paired devices →
Shared notes → Pending shares (steady-state info first, action items
last). Rejected: a status view's one actionable section should be
visible the instant it opens, including when opened via the plain
command (no Notice, no deep-link) — scrolling to find out something
needs a decision defeats the point of consolidating in the first place.

**3. The Pending shares section is omitted entirely when empty; Paired
devices and Shared notes always render, with their own empty-state text
when empty.** These are different kinds of "empty": pending shares being
empty is the steady state almost all the time (nothing to review right
now) and showing a persistent "nothing pending" header would be noise at
the top of the modal on every open. Paired devices or Shared notes being
empty is a meaningful, occasional state (fresh install, or paired but
nothing shared yet) worth a line of guidance, same as today.

**4. Shared notes are display-only, plus one navigation affordance
(click to open).** Alternative considered: wait for this section until
a "stop sharing" action exists, so it isn't a half-finished feature.
Rejected — the proposal's whole motivation is that *some* visibility into
active shares is strictly better than the current *none*, and adding a
read action doesn't block or complicate adding a destructive one later.

**5. The combined modal lives in a new `src/status/` module, reusing
(not duplicating) the row-rendering logic that already exists in
`paired-devices-modal.ts` and `pending-shares-modal.ts`.** Both of those
files are deleted; their per-row rendering (nickname rename, destination
validation/accept) moves into section-render helpers inside the new
module rather than being reimplemented. Trystero/Yjs-facing logic in
`sync-engine.ts` is untouched — the modal still calls
`engine.validateDestination`, `engine.acceptPendingShare`,
`engine.onPendingShareUpdate`, `engine.getPendingPreview` exactly as
`PendingSharesModal` did.

**6. Opening a shared note does not close the modal.** Consistent with
the Pending shares section, where a user may want to act on several rows
in one sitting; treating "open a note" as a lightweight peek rather than
a navigate-away action keeps that consistent across sections.

**7. Command id: one new id, replacing two removed ones, not a rename of
either.** `show-paired-devices` and `show-pending-shares` are both
unreleased (the whole plugin is under a day old publicly), so command-id
stability (a real concern once users may have bound hotkeys) does not
apply yet. A clean new id (`show-note-share-status`) avoids the false
signal of "this command used to only show paired devices" surviving in
its id.

## Risks / Trade-offs

- **[Risk]** Removing two existing command ids is a breaking change for
  anyone who already bound a hotkey to either. → **Mitigation**: the
  plugin is unreleased; no real users have had the chance to do so yet.
- **[Risk]** Merging three independent pieces of row-rendering logic into
  one modal file risks it becoming a dumping ground. → **Mitigation**:
  each section's rendering is kept in its own private method (or a small
  per-section helper), mirroring the structure the two source modals
  already had, rather than flattening everything into one render pass.
- **[Risk]** A later "stop sharing" action (Change 2, participants/leave)
  will want to land in the Shared notes section this change introduces.
  → **Mitigation**: display-only now, explicitly scoped as a Non-Goal
  here so that future change can add the action without this one having
  guessed its shape wrong.

## Migration Plan

- Pure UI consolidation; no data migration. `SidecarStore`'s existing
  accessors are reused unchanged.
- Ships enabled by default — there is no prior released behavior to
  preserve a toggle for.
- Rollback: reverting this change restores the two separate commands;
  no persisted state depends on which modal(s) exist.

## Open Questions

- When the future "stop sharing"/leave action ships, does it live as an
  inline action on each Shared notes row in this same panel, or does it
  stay out of this panel entirely in favor of the future per-note
  participants sidebar? Not resolved here — flagged for that change.
- Should the Shared notes section eventually show per-peer sync
  freshness (as `docs/architecture.md`'s future participants sidebar
  does)? Out of scope here since no freshness signal is computed
  anywhere yet; revisit if that lands first.
