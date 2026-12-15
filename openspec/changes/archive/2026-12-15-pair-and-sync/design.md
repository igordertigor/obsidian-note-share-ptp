## Context

This is Change 1 from `docs/architecture.md`'s delivery plan: device pairing
plus a working, always-bidirectional sync engine for a single shared note,
targeting the household-shopping-list reference use case. The architecture
doc fixes the tech stack (Trystero + Yjs), the content model (flat `Y.Text`,
diff-on-save), the identity model (device keypairs, pinned public keys,
trust-on-first-use), and the state-ownership rules (nothing in frontmatter;
a path-keyed sidecar). It explicitly leaves two things undecided and marks
them as "an implementation detail for Change 1": the Yjs↔Trystero bridge
(bespoke vs. `y-trystero`/`y-webrtc-trystero`), and by extension the Trystero
room topology those bridges would assume. This design resolves both, plus the
supporting mechanics (pairing ceremony transport, loop prevention, sidecar
layout) needed to implement the proposal.

## Goals / Non-Goals

**Goals:**
- Decide how device pairing is actually transported and confirmed.
- Decide the Trystero room topology for note sync (one room per note vs.
  per paired device vs. something else) and justify it against the
  "pair once, share many notes" model from `docs/architecture.md`.
- Decide whether to depend on an existing Yjs↔Trystero bridge or write one.
- Decide the diff-on-save algorithm and the sidecar's on-disk layout.
- Specify how echo loops (network rebroadcast, file-write re-diffing) are
  avoided.

**Non-Goals:**
- The `participants` map, Leave, sidecar cleanup-on-zero-peers, and the
  sidebar (Change 2).
- `sendTo`/`receiveFrom` direction flags and read-only enforcement
  (Change 3).
- Choosing or configuring a non-default Trystero signaling strategy
  (defaults to the zero-config `trystero` package, which signals over
  public Nostr relays); swapping strategies later is a config change, not
  an architectural one.

## Decisions

### 1. Reuse Trystero's own device identity instead of a bespoke keypair

Trystero already gives every device a persistent, unforgeable `userId`:
by default (`identity: 'local'`) it generates a WebCrypto ECDSA P-256
keypair, stores the non-extractable private key in IndexedDB, and derives
`userId` from the public key. During connection setup, peers verify each
other's claimed `userId` against the live WebRTC DTLS certificate
fingerprint (RFC 8827) before any `onPeerJoin` fires, and signs updates so
late joiners can verify authorship. This already satisfies the
architecture doc's identity requirements: "trust anchor is a keypair, not
a name," "persistent... local... never leaves the device," and the
challenge/response check "before any content is trusted."

**Decision**: don't generate a second, separate app-level keypair. Treat a
peer's Trystero `userId` as the thing we pin during pairing (trust-on-first
-use) and check against on every reconnect. "Pinning" becomes: store the
`userId` string (plus a local nickname) in the sidecar; "verifying identity
before trusting content" becomes: ignore any Yjs traffic from a connected
peer whose `userId` isn't in the pinned list for that relationship.

**Alternative considered**: roll our own Ed25519/WebCrypto keypair and a
manual challenge/response (sign-a-nonce) handshake, independent of
Trystero's identity layer. Rejected — it would duplicate a security
property Trystero already provides at the transport layer, for no
additional guarantee, and double the amount of key material to manage and
explain to users.

### 2. Pairing ceremony: an ephemeral, code-protected Trystero room

The short code the two users exchange out of band becomes the `roomId`
(e.g. a fixed prefix plus the code) and `password` of a throwaway Trystero
room, under a dedicated `appId` (e.g. `note-share-ptp/pairing/v1`), joined
by both devices at pairing time. Trystero derives a PBKDF2-SHA256/AES-256
-GCM signaling key from the password, so only someone who knows the code
can decrypt the signaling exchange or complete the DTLS-bound handshake —
this reproduces the "unguessable, code-gated rendezvous" property the
architecture doc asks for, using the stack we already depend on, rather
than a separate magic-wormhole-style implementation.

Once connected, both sides exchange: their `userId`, a display nickname,
and a freshly-generated pair of random tokens (`pairRoomId`,
`pairRoomPassword`) that will become their long-lived per-device-pair room
(Decision 3). Both devices save a pinned-device record and leave the
pairing room; it is never rejoined.

**Alternative considered**: a real external magic-wormhole-protocol
implementation (SPAKE2-based PAKE over its own rendezvous server).
Rejected for v1 — it would add a second P2P stack and a dependency on
magic-wormhole's own (non-serverless-by-default) rendezvous
infrastructure, contradicting the "serverless" tech-stack choice, for a
security property (resistance to an eavesdropper who captures the
exchange and later brute-forces a short code) that's already
substantially mitigated by the code being single-use, short-lived, and
exchanged over a channel (voice call, text, in person) that's itself hard
for a passive network eavesdropper to observe.

### 3. One persistent Trystero room per paired device, not per note

A note can be shared with several peers, but — per
`docs/architecture.md` — pairing is already device-to-device and
independent of any note. Reusing the connection established at pairing
time for every note later shared with that device avoids needing a
separate way to tell an already-paired, possibly-offline device "here's a
new note and room secret for you," which would otherwise require its own
delivery mechanism before the note's own room could even be joined.

**Decision**: each paired device gets exactly one long-lived Trystero room
(`pairRoomId`/`pairRoomPassword` from Decision 2), joined whenever at
least one note is actively shared with that device and left when none
are. All notes shared with that device multiplex over it, each on its own
`makeAction` namespace `sync:<shareId>` (Trystero namespaces are capped at
32 UTF-8 bytes, so `shareId` is generated as 16 random base62 characters —
comfortably unguessable and well under the limit). A household list
shared with both Jess's phone and Dana's laptop therefore uses two
independent rooms (one per paired device), each carrying that note's
`sync:<shareId>` traffic — consistent with "a mesh of independent,
unilateral, per-device directional edges, not a hub-and-spoke model."

**Alternative considered**: one Trystero room per shared note, as
`y-trystero`/`y-webrtc-trystero` assume. Rejected — it reintroduces the
invite-delivery problem above (a recipient has no room to join until they
somehow learn its id/password), and would mean rejoining a fresh room for
every note instead of reusing the one connection pairing already set up.

### 4. A thin, bespoke Yjs↔Trystero bridge, not an existing provider

`y-trystero`/`y-webrtc-trystero` assume one room per `Y.Doc`. Decision 3's
topology (many notes multiplexed over one room per paired device) doesn't
match that shape, so neither library fits without being fought.

**Decision**: write a small internal bridge, scoped to this plugin's
exact needs: on `onPeerJoin` for a paired-device room, verify the
connecting peer's `userId` against the pinned record (Decision 1) and, for
every note currently shared with that device, run the classic two-step
handshake (send `Y.encodeStateVector(doc)`, answer any incoming state
vector with `Y.encodeStateAsUpdate(doc, theirStateVector)` so only the
missing diff is sent). After that, local edits produce `update` events
that get sent live over the matching `sync:<shareId>` action to that
peer.

**Alternative considered**: depend on `y-trystero`/`y-webrtc-trystero` and
run one additional room per note on top of the per-device pairing room.
Rejected as both more rooms/connections than necessary and a worse fit
for "pair once, share many notes" than Decision 3.

### 5. Diff-on-save via `lib0`'s `simpleDiffString`

`lib0` (already a transitive dependency of Yjs) exports
`diff.simpleDiffString(a, b)`, a common-prefix/common-suffix diff that
returns `{index, remove, insert}` — enough to turn "the file's full text
before" and "the file's full text after" into a minimal
delete-then-insert on `Y.Text`, without a new dependency or a full
Myers-diff implementation. On a debounced vault `modify` event for a
shared note's path: read the new text, diff it against the last text we
observed for that path, and if non-empty, apply
`ytext.delete(index, remove)` / `ytext.insert(index, insert)` inside a
`doc.transact(..., 'local')`-tagged transaction.

### 6. Loop prevention via transaction origin and a write-back guard

Applying a remote peer's update to the local `Y.Doc` also fires its
`update` event — without care, that would get rebroadcast back over the
same link and, separately, writing the merged text back to the note file
would retrigger the vault's `modify` event, which would otherwise get
re-diffed as if it were a new local edit.

**Decision**: tag every transaction with an origin — `'local'` for edits
captured from the file, or the sending peer's connection for a merged
remote update (`Y.applyUpdate(doc, update, peerConnection)`). The
`update` handler only broadcasts when `origin === 'local'`, and only
broadcasts to peers other than the one it came from when forwarding is
ever needed. Before writing merged text back to a file, record the
written content (or its hash) for that path with a short TTL; the
`modify` handler skips diffing if the new on-disk content matches what
was just written.

### 7. Sidecar layout: small JSON index plus one binary snapshot per note

The sidecar (architecture doc's "CRDT engine state" + "relationship
state" tiers) is split into:
- a JSON index, via the plugin's normal `loadData()`/`saveData()`,
  holding device identity metadata, paired-device records (`userId`,
  nickname, `pairRoomId`/`pairRoomPassword`), and the path↔`shareId` table
  (kept current from Obsidian's rename/delete vault events, per
  `docs/architecture.md`);
- one binary file per `shareId` under the plugin's data directory (via the
  vault adapter's binary read/write, not folded into the JSON index)
  holding the latest `Y.encodeStateAsUpdate(doc)` snapshot.

Keeping snapshots out of the JSON index avoids rewriting a growing JSON
blob on every edit and keeps each note's CRDT state independently
read/writable. Snapshot writes use their own trailing debounce (longer
than the diff-on-save debounce) and are flushed immediately on plugin
`onunload` and right after merging a remote update, bounding how much
could be lost to an unexpected shutdown without writing to disk on every
keystroke-triggered save.


### 8. Share announcements ride the paired-device room

Implementing Decision 3 surfaced one missing piece: a paired device that has no
shared note yet also needs to learn that a note was shared with it, and where
that note lives in its own vault. The per-device room is therefore kept joined
for every paired device (not only while a note is shared with it), and each
room always carries a small `share-control` action. Whenever a note is shared
with a device — or when that device connects later — the sharer sends a
`{shareId, path}` descriptor over that control action, followed by the usual
`sync:<shareId>` state-vector handshake. The recipient verifies the sender
against its pinned userId, creates the sidecar share entry and `Y.Doc` (empty,
so the sender's state is merged rather than duplicated), and creates/updates
the local file on the first accepted remote merge. Duplicate descriptors for an
already-known `shareId`/path add the sender as a peer, letting a note spread
across a mesh when both sides pair the new peer.

Accepted remote-origin updates are forwarded to the note's other connected
peers, excluding the connection they arrived on (per Decision 6's origin
tagging), so a device sharing a note with two peers relays between them while
staying loop-free: Yjs updates are idempotent, so a duplicate application
produces no further `update` event to forward.

## Risks / Trade-offs

- **[Risk]** A short, human-typable pairing code is brute-forceable in
  principle if guessed during the narrow window both devices are in the
  ephemeral room. → **Mitigation**: the room is joined only for the
  duration of one pairing attempt (timeout + leave on success or
  cancellation), and codes should be long enough to make guessing within
  that window impractical (e.g. several words, magic-wormhole-style).
- **[Risk]** Multiplexing several notes' sync traffic over one per-device
  room could let one large/busy note starve another's updates if they
  shared a single channel. → **Mitigation**: each note gets its own
  `makeAction` namespace (Decision 3), so Trystero's own per-action
  chunking/backpressure isolates them rather than this plugin
  hand-rolling multiplexing over one channel.
- **[Risk]** Debouncing the binary snapshot write (Decision 7) means a
  crash between "merged a remote/local update" and "snapshot flushed"
  loses that window's changes from disk. → **Mitigation**: bounded by a
  short debounce, plus immediate flush on `onunload` and after every
  remote merge; peers that still have the lost update will redeliver it
  on next reconnect since sync is state-vector-based, not log-based.
- **[Trade-off]** Reusing Trystero's own identity (Decision 1) ties our
  trust model to Trystero's implementation choices (ECDSA P-256,
  IndexedDB persistence). Acceptable since Trystero is already a
  foundational dependency per `docs/architecture.md`'s tech stack, and
  swapping it later would require re-pairing regardless of which identity
  model we'd used.

## Migration Plan

Greenfield feature — no existing users or sidecar data to migrate. First
load on an upgraded install simply finds no sidecar file and initializes
an empty one. No frontmatter or vault file changes are made to any note
until the user explicitly starts sharing it.

## Open Questions

- Should this change ship with `isDesktopOnly: true`? WebRTC and
  IndexedDB are both nominally available in Obsidian's mobile webview,
  but background-tab throttling and connection reliability on mobile are
  untested; deferring a mobile commitment to a later change (rather than
  blocking Change 1 on testing it) may be the pragmatic default.
- Exact wording/length of the pairing short code (word list vs. digits)
  is a UX detail to settle during implementation, not an architectural
  one — doesn't block this design.
