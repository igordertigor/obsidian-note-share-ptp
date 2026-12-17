// SPDX-License-Identifier: GPL-3.0-or-later
import type { Modal } from 'obsidian';

export const MOBILE_KEYBOARD_SAFE_CLASS = 'note-share-ptp-modal';

/**
 * Keeps a focused text input inside `modal` visible above the mobile
 * on-screen keyboard. Call once, from `onOpen()`.
 */
export function enableMobileKeyboardSafeArea(modal: Modal): void {
	modal.modalEl.addClass(MOBILE_KEYBOARD_SAFE_CLASS);
}
