## 1. Combined modal scaffold

- [x] 1.1 Create `src/status/status-modal.ts` with a `NoteShareStatusModal`
      class taking `app`, `sidecar`, `engine`, and an optional
      `focusPendingShareId`, following the existing `Modal` pattern from
      `PairedDevicesModal`/`PendingSharesModal`
- [x] 1.2 `render()` builds sections in order: Pending shares (omitted
      entirely when `sidecar.listPendingShares()` is empty), Paired
      devices (always rendered), Shared notes (always rendered)
- [x] 1.3 Subscribe to `engine.onPendingShareUpdate` in `onOpen()` and
      unsubscribe in `onClose()`, exactly as `PendingSharesModal` does
      today, so live content previews keep working inside the combined
      view

## 2. Absorb the Paired devices section

- [x] 2.1 Move the row-rendering logic from
      `src/pairing/paired-devices-modal.ts` (identity, nickname input,
      "Save nickname" button, `sidecar.renamePairedDevice`) into a
      private section-render method on `NoteShareStatusModal`
- [x] 2.2 Keep the existing empty-state text ("No paired devices yet...")
      when `sidecar.listPairedDevices()` is empty
- [x] 2.3 Delete `src/pairing/paired-devices-modal.ts`

## 3. Absorb the Pending shares section

- [x] 3.1 Move the row-rendering logic from
      `src/sync/pending-shares-modal.ts` (destination input, live
      validation via `engine.validateDestination`, preview via
      `engine.getPendingPreview`, overwrite confirmation, Accept via
      `engine.acceptPendingShare`) into a private section-render method
      on `NoteShareStatusModal`
- [x] 3.2 Re-render (or remove) the Pending shares section after a
      successful accept, so the section disappears once
      `sidecar.listPendingShares()` becomes empty instead of showing its
      old "Nothing pending to review" message
- [x] 3.3 Carry over the `focusPendingShareId` ordering/autofocus
      behavior (focused row sorts first, its destination input receives
      focus) into the new section
- [x] 3.4 Delete `src/sync/pending-shares-modal.ts`

## 4. New Shared notes section

- [x] 4.1 Add a private section-render method listing
      `sidecar.listShares()`: for each, the note's basename as a
      clickable link and the peer nicknames it's shared with (resolved
      via `sidecar.getPairedDevice`, falling back to the raw userId as
      the other rows do)
- [x] 4.2 Clicking a note's name closes the status view and opens the
      note via the workspace (e.g.
      `app.workspace.getLeaf(false).openFile(file)`)
- [x] 4.3 Add an empty-state line ("Not sharing any notes yet.") when
      `sidecar.listShares()` is empty
- [x] 4.4 Add styles for the new section (note-link row, section
      heading/divider) to `styles.css`, reusing existing row/action
      classes where they already fit

## 5. Wire up `main.ts`

- [x] 5.1 Replace the `show-paired-devices` and `show-pending-shares`
      commands with one `show-note-share-status` command
      ("Show note share status") that opens `NoteShareStatusModal`
- [x] 5.2 Replace `PairedDevicesModal`/`PendingSharesModal` imports with
      `NoteShareStatusModal`; remove the now-unused
      `openPendingSharesModal` private method (fold its focus-id logic
      into the new command's callback)
- [x] 5.3 Update the `onPendingShareCreated` Notice handler: reword the
      message to reference the "Show note share status" command, and
      point its click-through at the new modal with the same
      one-vs-many focus-id logic it has today

## 6. Pairing success screen

- [x] 6.1 Update `renderSuccess` in `src/pairing/pairing-modal.ts` to
      reference the "Show note share status" command instead of "Show
      pending shares"

## 7. Documentation

- [x] 7.1 No `docs/architecture.md` changes expected (this is a UI
      consolidation of already-documented, device-scoped surfaces); skip
      unless something written there turns out to name the old command
      ids directly

## 8. Verification

- [ ] 8.1 Manual pass: fresh install, no pairing yet → "Show note share
      status" shows Paired devices and Shared notes empty states, no
      Pending shares section
- [ ] 8.2 Manual pass: pair a device, share a note with it → Shared
      notes section shows the note, clicking it opens the file and
      closes the status view
- [ ] 8.3 Manual pass: receive a pending share → the Notice's
      click-through opens the combined view with Pending shares on top,
      the new entry focused
- [ ] 8.4 Manual pass: accept the only pending share from within the
      view → Pending shares section disappears, Paired devices and
      Shared notes remain visible and correct
- [ ] 8.5 Manual pass: rename a paired device's nickname from within the
      combined view, confirm it persists and updates the Shared notes
      section's peer labels too
