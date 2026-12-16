## 1. Sidecar schema for pending shares

- [ ] 1.1 Add a `PendingShareRecord` type to `src/types.ts` (shareId,
      suggested path, sender peer userId, createdAt) and a `pendingShares`
      map to `SidecarIndex`, defaulting to `{}` for persisted data that
      predates it
- [ ] 1.2 Add `SidecarStore` methods: `addPendingShare`, `getPendingShare`,
      `listPendingShares`, `removePendingShare` (mirroring the existing
      `shares` accessors)

## 2. Shared path validation

- [ ] 2.1 Extract a single validator (e.g. `isValidNotePath`) used by both
      `shareNote` and `acceptIncomingShare`/destination validation: `.md`
      extension required, no path segment starting with `.`, plus the
      existing `..`/leading-`/` containment checks
- [ ] 2.2 Apply it in `shareNote` before resolving the local file
- [ ] 2.3 Apply it to an incoming descriptor's proposed path before a
      pending record is created

## 3. Pending-share lifecycle in the sync engine

- [ ] 3.1 Change `acceptIncomingShare` so a descriptor for an unknown
      shareId creates a pending record (via `SidecarStore`) and a
      buffered Y.Doc runtime, instead of an active `SharedNoteRecord`
- [ ] 3.2 Extend `isTrustedForShare` (or add an equivalent pending-aware
      check) so sync content for a pending shareId still routes to its
      buffered Y.Doc, without ever reaching `writeBack`
- [ ] 3.3 Persist buffered pending content via the existing
      `SnapshotStore`, keyed by shareId, so it survives a reload
- [ ] 3.4 Add `acceptPendingShare(shareId, destinationPath)`: validates
      the destination (section 2), warns/requires confirmation on
      collision (section 4), writes the file, creates the active
      `SharedNoteRecord` from the buffered runtime, and removes the
      pending record
- [ ] 3.5 Ensure a re-announced descriptor for an already-pending or
      already-active shareId is a no-op against this new flow (no
      duplicate pending record, no re-triggered notice)
- [ ] 3.6 Restore pending runtimes (and their buffered snapshots) on
      plugin load, alongside the existing active-share restore in
      `initialize()`

## 4. Destination validation and collision handling

- [ ] 4.1 Add a helper to detect whether a candidate destination path
      collides with an existing, unrelated vault file vs. another
      active share's path vs. nothing
- [ ] 4.2 Surface the "another active share already owns this path" case
      as a hard, non-overridable validation error
- [ ] 4.3 Surface the "an unrelated file already exists here" case as a
      soft warning that requires an explicit "Overwrite?" confirmation
      naming the file, with no automatic merge path

## 5. Notification and review UI

- [ ] 5.1 Fire a one-shot `Notice` when a pending record is first
      created, naming the sender and pointing at the review command
- [ ] 5.2 Add the "Show pending shares" command, registered in `main.ts`
- [ ] 5.3 Build a pending-shares modal (new file under `src/sync/`,
      following the `PairedDevicesModal` list-of-rows pattern): sender
      nickname, editable destination field pre-filled from the
      suggested path, live validation/collision warning, content
      preview, Accept action
- [ ] 5.4 Wire the Notice's click-through to open the modal (direct to
      the new entry when there's exactly one new arrival)
- [ ] 5.5 Handle the empty state ("nothing pending") in the modal

## 6. Pairing success screen

- [ ] 6.1 Add a one-time explanatory line to `renderSuccess` in
      `pairing-modal.ts` pointing at the "Show pending shares" command

## 7. Documentation

- [ ] 7.1 Update `docs/architecture.md`'s state-ownership section to name
      the pending tier explicitly, and add a line to its open-questions/
      non-goals noting decline is deferred and why

## 8. Verification

- [ ] 8.1 Manual pass: fresh pairing → share from the other side →
      confirm only a Notice + pending entry appear, no file is written
      until Accept
- [ ] 8.2 Manual pass: accept with a colliding destination requires the
      explicit overwrite confirmation and correctly replaces the file
- [ ] 8.3 Manual pass: reconnect the sender (e.g. restart its plugin)
      while a share is still pending and confirm no duplicate entry or
      repeat notice appears
- [ ] 8.4 Manual pass: reload the plugin while a share is pending and
      confirm the pending entry and its preview content survive
