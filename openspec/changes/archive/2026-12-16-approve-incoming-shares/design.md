## Context

Today, `SyncEngine.acceptIncomingShare` (`src/sync/sync-engine.ts`) turns a
`share-descriptor` message from a pinned, paired device straight into a
sidecar `SharedNoteRecord` and a running Yjs/room runtime, with only path
hygiene (`..`, leading `/`) as a guard — no extension check, no check for
an existing, unrelated file at that path. The first remote update then
flows through `applyRemoteUpdate` → `writeBack`, which calls
`vault.modify()`/`vault.create()` unconditionally. The threat model is not
an unpinned attacker — `room-session.ts` only invokes this after
`userId === device.userId` has already been verified — it's an *honest
mismatch*: a trusted peer's filename assumption colliding with something
the receiver already has, with no chance to object.

`openspec/specs/note-sync/spec.md` has no requirement at all for this
"first contact with a brand-new incoming share" moment; the automatic
behavior exists only in code. This change both narrows that behavior and
gives it a spec.

The existing three-tier state model in `docs/architecture.md` (visible
text / CRDT engine state / relationship state, all sidecar-owned) didn't
anticipate a fourth state: relationship *and* CRDT state existing, with
nothing yet visible. This design adds that state explicitly.

## Goals / Non-Goals

**Goals:**
- Nothing is ever written to the vault for a shareId the user hasn't
  explicitly accepted.
- Narrow what an incoming (or locally started) share can target: `.md`
  notes only, never a path with a hidden (`.`-prefixed) segment.
- Make a pending share discoverable without any new persistent UI
  surface (no sidebar, no status-bar/ribbon indicator).
- Let the user choose and validate the destination filename before
  anything is written, including an explicit, named confirmation for an
  overwrite.
- Re-announcement of a pending or already-decided share must be a no-op,
  never a duplicate or a repeat notification.

**Non-Goals:**
- An explicit decline signal back to the sender. Ignoring stays
  indistinguishable from "hasn't looked yet" for this change; a durable,
  announced decline is the future participants/leave work's job
  (Change 2 in `docs/architecture.md`'s delivery plan).
- A per-note participants sidebar. Pending shares are deliberately kept
  out of that future surface — they aren't anchored to an open file the
  way participant/sync status is.
- Any passive, always-visible indicator of pending count.
- Automatic expiry of a pending share, or a storage cap on how many can
  accumulate.
- Changing the trust model (pairing/pinning) itself, or broadening what
  can be shared beyond notes (no `.canvas`, no attachments).

## Decisions

**1. `.md`-only, no dot-prefixed path segments — enforced symmetrically.**
The same validator gates both `shareNote` (local start) and incoming
descriptor acceptance, so the rule can't drift between the two call
sites. Alternative considered: confine all incoming shares to one
configurable "shared notes" folder. Rejected — it contradicts the
existing "any note, anywhere" model from `docs/architecture.md`, and
becomes unnecessary once the destination is human-confirmed anyway (see
decision 3).

**2. A separate `pendingShares` sidecar section, not a status field on
`SharedNoteRecord`.** First-contact state (relationship known, content
maybe buffering, nothing materialized) is different enough from an
active share's state (running Yjs runtime, room reconciliation, a real
file) that overloading one record shape with a status flag would mean
every piece of code touching `shares` has to branch on it. A separate
map keeps the active-share runtime machinery exactly as it is today;
promotion is the only bridge between the two.

**3. Pending shares still receive real sync traffic; only the vault
write is gated.** `isTrustedForShare` (checked by `room-session.ts`
before routing `sync:<shareId>` content) is extended to also recognize a
pending record's shareId + peer, so the initial state-vector exchange and
any further updates keep flowing into an in-memory/snapshotted Y.Doc
while pending — enough to show a real content preview. The only thing
withheld is `writeBack`'s call into `vault.create`/`vault.modify`, which
simply never runs for a shareId that isn't yet in `shares`. Buffered
state is persisted via the existing `SnapshotStore`, keyed by shareId
exactly as active shares are, so a pending preview survives a plugin
reload. This follows directly from the conversation that produced this
proposal: pinning already crossed the trust boundary at pairing time;
receiving bytes into memory from a pinned peer isn't a new boundary,
writing them to a visible file is — and that's the one this change gates.

**4. Promotion reuses the buffered Y.Doc; it does not restart sync.**
Accepting a pending share creates the `SharedNoteRecord` via the existing
`sidecar.addShare`, materializes the file at the user-chosen path
(`vault.create`, or `vault.modify` after an explicit overwrite
confirmation), and hands the already-running Y.Doc/room wiring over to
the normal runtime path — the same one `loadRuntime` uses today. No
resync from scratch, no second initial-content exchange.

**5. Discoverability is a one-shot Notice + an on-demand command/modal +
a one-time pairing-success mention — deliberately not a sidebar or a
status indicator.** Pending shares are bursty and not file-contextual, so
they don't earn permanent chrome the way a future per-note participants
panel would. The pairing-success screen gets a one-time explanatory line
(new pairings only; already-paired devices rely on the Notice's own
wording being self-explanatory when a share actually lands — an accepted,
named gap for the pre-existing-pairing cohort).

**6. Collision handling: live inline validation while naming, then an
explicit, named "Overwrite?" confirmation at accept time.** No automatic
merge is ever attempted — merging an unrelated file's history into fresh
CRDT state has no sane semantics. A destination that collides with
*another active share's* path is a hard validation error (two shareIds
can't own one path); a destination that collides with an unrelated,
ordinary file is a soft warning the user can knowingly override.

**7. Re-announcement is idempotent by construction.** A `pendingShares`
entry is keyed by shareId; re-receiving the same descriptor while still
pending updates buffered content (if any) but never re-fires the Notice
or creates a second entry. Once promoted, the shareId is removed from
`pendingShares` entirely, so a later re-announcement for an
already-accepted shareId falls through to the existing (unchanged)
already-shared no-op path in `acceptIncomingShare`.

## Risks / Trade-offs

- **[Risk]** Extending `isTrustedForShare` to cover pending shares widens
  what that check accepts. → **Mitigation**: still scoped to one pinned
  peer id + one shareId; nothing reaches the vault as a result — worst
  case is wasted memory/snapshot storage for an unwanted pending share.
- **[Risk]** A chatty (not malicious, just over-eager) paired peer could
  accumulate many pending shares with no cap. → **Mitigation**: accepted
  for v1 given the trust model (pinned peers only); flagged as a possible
  future rate-limit/cap if it becomes a real problem, not solved here.
- **[Risk]** **BREAKING**: removes today's automatic-accept behavior. →
  **Mitigation**: only affects shareIds not yet known to the receiver at
  upgrade time; every already-materialized share is already in `shares`
  and is untouched by this change.
- **[Risk]** A user misses the one-shot Notice and forgets the review
  command exists. → **Mitigation**: pairing-success reminder for new
  pairings, self-explanatory Notice wording for everyone; the
  already-paired-before-this-ships gap is named, not solved, per Goals.
- **[Risk]** Indefinitely ignored pending shares grow sidecar/snapshot
  storage with no cleanup path. → **Mitigation**: explicitly out of scope
  (see Non-Goals and Open Questions); revisit only if it proves to matter
  in practice.
- **[Risk]** Silent ignore reintroduces the "ambiguous silence"
  anti-pattern `docs/architecture.md` explicitly rejected for Leave. →
  **Mitigation**: consciously accepted for v1 and documented as a named,
  temporary trade, not an oversight; resolved once explicit decline ships
  with the participants/leave work.

## Migration Plan

- Add `pendingShares: {}` as the default for the new sidecar section;
  existing persisted sidecar data without this key loads unaffected.
- No change to existing `shares` records or their runtimes.
- Ships enabled by default — the changed behavior is the point of this
  proposal, not something to gate behind a setting.
- Rollback: reverting to the previous plugin version restores
  immediate-accept behavior. Any `pendingShares` entries accumulated
  under the new version are simply not read by the old code (orphaned,
  harmless, cleanable later) — no data becomes invalid.

## Open Questions

- Should a pending share ever expire automatically if left undecided
  long enough, or is "no expiry" permanent policy here too (consistent
  with `docs/architecture.md`'s existing non-goal on automatic expiry)?
  Parked; revisit only if storage growth or peer confusion becomes real.
- When explicit decline lands (future change), should it delete the
  pending record outright, or leave a durable "declined" marker so a
  later re-announcement of the same shareId doesn't resurrect it? Not
  resolved here — flagged for that change.
- Does Obsidian's vault adapter actually allow writes into a
  `.`-prefixed path (e.g. under `.obsidian`) via `vault.create`/
  `vault.modify`? The containment guard is added regardless of the
  answer, but worth confirming empirically during implementation.
