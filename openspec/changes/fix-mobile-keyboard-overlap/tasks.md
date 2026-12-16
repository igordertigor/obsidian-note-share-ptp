## 1. Shared helper

- [ ] 1.1 Add `src/utils/mobile-modal.ts` exporting the
      `note-share-ptp-modal` marker-class constant and
      `enableMobileKeyboardSafeArea(modal: Modal): void`, which adds the
      marker class to `modal.modalEl`.

## 2. Styling

- [ ] 2.1 Add the `.is-mobile .note-share-ptp-modal:focus-within
      .modal-content { padding-bottom: clamp(220px, 35vh, 360px); }` rule to
      `styles.css`.

## 3. Wire up existing modals

- [ ] 3.1 Call `enableMobileKeyboardSafeArea(this)` from `onOpen()` in
      `src/pairing/pairing-modal.ts` (covers both the join-code field and
      the post-pairing nickname field, since both render inside the same
      modal instance).
- [ ] 3.2 Call `enableMobileKeyboardSafeArea(this)` from `onOpen()` in
      `src/pairing/paired-devices-modal.ts`.
- [ ] 3.3 Call `enableMobileKeyboardSafeArea(this)` from `onOpen()` in
      `src/sync/share-note-modal.ts` for forward-compatibility, even though
      it has no text input today.

## 4. Verification

- [ ] 4.1 Run `npm run build`, `npm test`, and `npm run lint`.
- [ ] 4.2 Using `this.app.emulateMobile(true)` (or a real device/mobile
      emulator), open the pairing modal, focus the join-code field, and
      confirm the field stays visible above the on-screen keyboard; confirm
      the extra space disappears once focus leaves the modal.
- [ ] 4.3 Repeat the manual check for the post-pairing nickname field and
      the paired-devices modal's nickname field.
- [ ] 4.4 Confirm no visible layout change on desktop, and no visible
      change on mobile while a plugin modal is open but nothing inside it
      is focused.
- [ ] 4.5 If the `clamp(220px, 35vh, 360px)` gap is clearly too large or
      still insufficient on the devices tested, adjust the three constants
      in `styles.css` and re-verify.
