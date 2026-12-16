# Architecture: peer-to-peer note sharing

This document captures the design decisions behind `note-share-ptp` as they
emerged from exploration, before any implementation. It is the shared
context for the incremental OpenSpec changes that build this plugin — those
changes should reference this document rather than re-deriving or
duplicating the decisions below.

## Problem & scope

The plugin lets a user share a **single note** peer-to-peer with specific
other people, so that it stays in sync as either side edits it.

**In scope**: sharing a note with other people, each running their own
Obsidian vault with this plugin installed.

**Explicitly out of scope**:

- **Syncing your own devices.** That's assumed to already be solved (e.g.
  via Syncthing). This plugin only ever talks to *other people's* devices.
- **Non-Obsidian participants.** Every participant is assumed to run
  Obsidian with this plugin. No web-link or read-only-viewer fallback.
- **Live, keystroke-level collaborative editing.** No cursors, no presence,
  no CodeMirror-level operational transforms. Sync is eventually consistent,
  triggered by file saves, not keystrokes.
- **Automatic time-boxed expiry.** Ending a share is always a manual action.
- **Whole-vault sync.** Sharing is always scoped to one note at a time,
  chosen explicitly by the user — never a folder or the whole vault.
  Vault-wide sync remains a different tool's job (Syncthing, Obsidian
  Sync, etc.).

### Reference use cases

These three scenarios drove every decision below and should be the test for
any future design choice ("does this still work for all three?"):

1. **Household shopping list.** 2+ people living together, full
   bidirectional sync, concurrent add/delete is routine (e.g. both at a
   store at once), ongoing indefinitely. Needs to work off-LAN (edits
   happen while out running errands, not just at home).
2. **Cooking plan shared with a visiting friend.** One-way (you → her),
   read-only on her end, for a few weeks, then manually stopped.
3. **Shared trip logistics (you, partner, and family).** Not necessarily
   your own parents specifically — could as easily be another family
   entirely. 3-4 people, bidirectional, short-lived (duration of a trip),
   pairing may happen remotely (e.g. a phone call) rather than in person.
   May extend beyond pure logistics into something like a co-written trip
   diary — ongoing collaborative prose, not just a short list of facts,
   which reinforces why the content model (below) needs to handle prose
   well, not just lists.

## Tech stack

- **[Trystero](https://github.com/dmotz/trystero)** for serverless
  rendezvous and transport: peers find each other via a shared room
  id/password over pluggable signaling (BitTorrent/Nostr/MQTT/Firebase),
  then talk directly over an encrypted WebRTC data channel.
- **[Yjs](https://github.com/yjs/yjs)** as the CRDT that merges concurrent
  edits without conflicts.
- These compose directly: a Yjs update is a `Uint8Array`, and Trystero's
  `makeAction` natively supports `TypedArray`/`ArrayBuffer` payloads
  (chunked automatically, zero-copy for buffers over 16 KiB). Prior art
  already exists combining them (`y-trystero`, `y-webrtc-trystero`); we may
  depend on one of these or write a thinner bridge tailored to
  single-note sharing rather than whole-session collaboration. Not yet
  decided — an implementation detail for Change 1.

## Content model: flat text, any note

A shared note's body is represented as a single `Y.Text` covering the raw
markdown — **not** a structured `Y.Array`/`Y.Map` of list items. This is a
deliberate choice of generality over perfect merge semantics:

- Works for any note, not just list-shaped ones.
- Simpler: no per-note-type markdown parser/serializer.
- Accepted tradeoff: a concurrent edit *into* text that's concurrently
  deleted nearby (e.g. one person adds "lactose free" to "Milk" while
  another deletes the "Milk" line) can produce a structurally odd merge —
  the inserted fragment survives but may land somewhere unexpected. This is
  a known category of behavior in text CRDTs generally. Accepted as a rare
  edge case, not a blocker.

Sync is **diff-on-save**, not live editing: react to the vault's file
modify event (debounced), diff old vs. new text, apply the diff to `Y.Text`,
ship the resulting Yjs update. No CodeMirror/editor-level integration is
needed for any of the three reference use cases, including concurrent
edits — CRDT merge correctness doesn't depend on how fast updates
propagate, only on eventually seeing all of them.

## Identity, pairing & security

- **Peers are devices, not people.** Pairing is device-to-device and
  independent of any particular note: pair once with "Jess's phone," then
  add that paired device to as many notes' peer lists as wanted, no
  re-pairing per note. If Jess wants the note on her laptop too, that's her
  own sync problem (her own Syncthing/Obsidian Sync/etc.) once it's on one
  of her devices — this plugin doesn't model multi-device bundling per
  person.
- **Trust anchor is a keypair, not a name.** Each device generates a
  persistent asymmetric keypair locally; it never leaves the device.
  Human-readable nicknames ("Jess's phone") are local display labels only
  and carry no security meaning.
- **Pairing ceremony**: a magic-wormhole-style short-code exchange, usable
  in person, over a phone call, or via text — establishes a pinned public
  key for that device (trust-on-first-use, the same model as SSH host keys
  or Signal safety numbers).
- **Rendezvous vs. identity are different concerns.** The Trystero room
  id/password is just a rendezvous secret (must be unguessable, not derived
  from a human-readable name) — it controls who can *attempt* to connect.
  Identity is verified separately, via the pinned key from pairing (a
  challenge/response before any content is trusted), which is what
  actually prevents impersonation. WebRTC/DTLS encrypts the link but does
  not by itself prove who's on the other end.

## State ownership

Three tiers of state, deliberately kept separate:

```
1. VISIBLE TEXT        the markdown file itself — unchanged, as always
2. CRDT ENGINE STATE    the Y.Doc's binary state — sidecar only
3. RELATIONSHIP STATE   peer list, direction flags, participants map — sidecar only
4. PENDING STATE        announced share + buffered CRDT/snapshot, no file yet — sidecar
```

Tier 4 exists for incoming shares that have been announced (relationship and
buffered CRDT state may already be present) but not yet accepted by the local
user. Nothing is written to visible text until an explicit acceptance promotes
the pending record into an active share; ignoring a pending share leaves it
in place indefinitely and sends no decision to the sender.

**No marker is written into the note's frontmatter.** The sidecar
maintains its own `path <-> shareId` table, kept current via Obsidian's
rename/delete vault events — frontmatter isn't needed for this. Avoiding a
frontmatter marker also sidesteps a real failure mode: Obsidian's "make a
copy" duplicates file content verbatim, so a frontmatter `share-id` would
get copied into the new file and collide with the original. A path-keyed
sidecar entry simply doesn't exist for the copy, so it's correctly treated
as an ordinary, unshared note with no extra guard logic required.

Visibility into sharing state (which notes are shared, with whom, sync
status) is a dedicated sidebar UI, not something surfaced through
frontmatter.

**Sidecar cleanup.** A note's sidecar entry (CRDT state, participants
history, everything) only needs to exist for as long as the note has at
least one active peer relationship. Once a note has no remaining peers —
everyone left, or the user removed the last one — the sidecar can be
deleted entirely and the note reverts to being an ordinary, unshared file.
This doesn't contradict the "CRDT history is permanent" property from
Leaving, below: that property only matters while there's still an
audience depending on the history; once nobody else does, there's nothing
left to preserve.

**Known related risk, parked for later**: the sidecar is a plain file under
the plugin's data directory, which likely rides along with a user's own
Syncthing sync of their vault. If more than one of a user's own devices is
simultaneously a *live* P2P participant for the same note, Syncthing and
the plugin's own writes could race on that file — Syncthing doesn't
understand Yjs binary semantics and would produce a generic conflict copy
rather than a correct merge. Needs a design pass if/when it becomes
relevant; not a v1 blocker since the reference use cases don't require
simultaneous multi-device liveness per person.

## Sharing relationships: send-to / receive-from

Per note, per paired device, two independently toggleable directions:

- `sendTo`: do I transmit my updates to this peer?
- `receiveFrom`: do I apply this peer's updates to my copy?

```
Household list:   sendTo=yes / receiveFrom=yes  (full bidirectional)
Cooking plan:      sendTo=yes / receiveFrom=no   (one-way, to the friend)
Trip logistics:    sendTo=yes / receiveFrom=yes, for every pair in the group
```

"Read-only for the recipient" falls directly out of `receiveFrom=no` — no
separate feature needed. But note that `receiveFrom=no` only stops *her*
edits from reaching *you*; it does nothing to her local copy by itself. If
she must not be able to type into it at all, that has to be enforced
separately, in app logic, on her device: lock her editor view for that
note (preferred — a read-only CodeMirror extension scoped to the file;
exact Obsidian API surface for this needs verifying when built) rather than
silently reverting her edits after the fact (works, but feels like the app
is fighting her cursor).

Direction is a per-relationship setting, independent of and not to be
confused with "leaving" (below).

## Leaving a share

In a serverless P2P system, ending a share can never mean "make their copy
disappear" — once bytes have crossed the wire, they're the other device's
to keep. It can only ever mean "I stop sending you my future edits." There
is no owner: each note's sharing relationships are a mesh of independent,
unilateral, per-device directional edges, not a hub-and-spoke model.

**Leaving is leaving** — a single, explicit, permanent action, not a
temporary pause. It must only ever be set by a deliberate user action,
**never inferred from silence or a timeout** — silence is ambiguous (could
mean offline, on vacation, or simply a relationship that was always
one-way and never expected anything back), while an explicit declaration
is not.

Mechanism: a `participants` map lives inside the same `Y.Doc` as the note
body, as its own top-level Yjs shared type (e.g. `ydoc.getMap('participants')`
next to `ydoc.getText('body')`). Each entry holds a device's display name
and status (`active` / `left`). Because this map is synced through the
exact same mechanism as the note content, it inherits the same
eventual-consistency behavior for free — no separate ephemeral protocol
message is needed. The other side learns about it whenever the two devices
are next mutually online, the same condition that already governs all
content sync.

Reaction: when a device observes a peer's status flip to `left`, it
automatically removes that peer from its own `sendTo` list and surfaces a
notice (e.g. "Jess's phone left — no longer sending updates"). This is a
local, automatic, one-directional reaction; no further coordination is
needed from the device that left.

Because this is ordinary CRDT history, a `left` entry is permanent and
visible to everyone who was ever party to the note — a small, honest audit
trail, consistent with the fact that CRDT history in general can't be
selectively redacted per contributor.

## Visibility: participants sidebar

A sidebar panel per shared note lists each paired device with its status
(`active`/`left`) and sync freshness. Freshness is computed by comparing
Yjs state vectors between local and remote state (a real, derivable
signal — "fully synced" / "N changes behind" / "unknown, last seen offline")
rather than guessed from timing.

```
+- Shopping List --------------------+
| Participants                        |
|  * You               synced         |
|  * Jess's phone       synced         |
|  o Jess's laptop      -- (not paired)|
+--------------------------------------+
```

## Delivery plan

There is no clean feature-based slicing for this system — almost nothing
here delivers value alone (pairing without transport is pointless,
transport without the CRDT engine is pointless, and so on). The axis that
does work is **maturity**: build the whole stack thin, then thicken it,
in an order chosen for product value rather than technical convenience.
Each increment maps to one of the reference use cases.

| Change | Scope | Delivers |
|---|---|---|
| 1. Pair & sync | Device pairing (code exchange, pinned keys), Trystero room wiring, Y.Doc-per-note engine (diff-on-save, apply-remote, write-back), always-bidirectional sync for paired devices on one note. | Household shopping list |
| 2. Leave & participants | `participants` map, explicit Leave action, automatic local pruning on observed `left`, sidecar cleanup once a note has no peers left, sidebar panel with per-peer sync status. | Trip logistics (multi-party) + general visibility |
| 3. Direction & read-only | Per-peer `sendTo`/`receiveFrom` flags, hard read-only enforcement for receive-only peers, UI for choosing direction when pairing a peer into a note. | Cooking plan for a visiting friend |

Change 2 is deliberately built before Change 3: in Change 1's
always-bidirectional world there's no read-only peer yet, so "leaving"
never has to be distinguished from "expected silence from a one-way
relationship" — that distinction only matters once Change 3 exists, and
should be re-checked then (does a read-only peer still "Leave" sensibly?
expected to work unchanged, but worth a deliberate check in Change 3's
design rather than assuming it).

Time-boxed sharing (the friend's cooking plan) has no automatic expiry in
this plan — the sharer removes the peer manually when the time's up.

## Non-goals (v1)

- Personal multi-device sync (that's Syncthing's or similar's job).
- Non-Obsidian participants / web-link fallback.
- Live, keystroke-level collaborative editing (cursors, presence).
- Structured, list-aware CRDT modeling (flat text only, by choice).
- Automatic/time-based share expiry.
- Person-level identity bundling across a peer's multiple devices
  (pairing is strictly device-to-device).
- Selective redaction of a peer's historical contributions (an inherent
  CRDT limitation, not something planned to be worked around).

## Open questions / parked risks

- Syncthing vs. live-P2P-write races on the sidecar file, if a user runs
  more than one simultaneously-live device of their own for the same
  note.
- Composing Leave semantics with read-only peers, once Change 3 lands
  (see Delivery plan above).
- What happens to a note's sidecar entry and `participants` map if the
  underlying file is deleted outright (not formally left)? Not yet
  designed.
- Pending shares can be accepted or ignored, but explicit decline is
  deferred to the future participants/leave work: for now silence is
  intentionally indistinguishable from "not reviewed yet" because there is
  no durable, announced decline signal yet. This is a named temporary trade,
  to be resolved when the Leave mechanism lands.
