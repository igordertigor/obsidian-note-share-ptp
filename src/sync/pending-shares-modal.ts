// SPDX-License-Identifier: GPL-3.0-or-later
import { App, Modal, Notice } from 'obsidian';
import type { SidecarStore } from '../sidecar/sidecar-store';
import type { PendingShareRecord } from '../types';
import { enableMobileKeyboardSafeArea } from '../utils/mobile-modal';
import type { SyncEngine } from './sync-engine';

/**
 * Lists pending incoming shares with sender, editable destination, live
 * validation, content preview, and explicit accept/overwrite actions.
 */
export class PendingSharesModal extends Modal {
	private unsubscribePreview: (() => void) | null = null;
	private readonly previewEls = new Map<string, HTMLElement>();

	constructor(
		app: App,
		private readonly sidecar: SidecarStore,
		private readonly engine: SyncEngine,
		private readonly focusShareId?: string,
	) {
		super(app);
	}

	onOpen(): void {
		enableMobileKeyboardSafeArea(this);
		this.unsubscribePreview = this.engine.onPendingShareUpdate((shareId) => {
			this.refreshPreview(shareId);
		});
		this.render();
	}

	onClose(): void {
		this.unsubscribePreview?.();
		this.unsubscribePreview = null;
		this.previewEls.clear();
		this.contentEl.empty();
	}

	private refreshPreview(shareId: string): void {
		const el = this.previewEls.get(shareId);
		if (el) {
			el.setText(this.previewText(shareId));
		}
	}

	private previewText(shareId: string): string {
		const content = this.engine.getPendingPreview(shareId);
		return content.length > 0 ? content : 'No content received yet.';
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.previewEls.clear();
		contentEl.createEl('h2', { text: 'Pending shares' });
		const pending = this.sidecar.listPendingShares();
		if (pending.length === 0) {
			contentEl.createEl('p', {
				text: 'Nothing pending to review.',
			});
			return;
		}
		const ordered = [...pending].sort((a, b) => {
			if (a.shareId === this.focusShareId) {
				return -1;
			}
			if (b.shareId === this.focusShareId) {
				return 1;
			}
			return a.createdAt - b.createdAt;
		});
		for (const record of ordered) {
			this.renderRow(contentEl, record);
		}
	}

	private renderRow(container: HTMLElement, record: PendingShareRecord): void {
		const focused = record.shareId === this.focusShareId;
		const row = container.createDiv({
			cls: focused
				? 'note-share-ptp-pending-row is-focused'
				: 'note-share-ptp-pending-row',
		});
		const sender =
			this.sidecar.getPairedDevice(record.senderUserId)?.nickname ??
			record.senderUserId;
		row.createDiv({
			text: `From ${sender}`,
			cls: 'note-share-ptp-pending-sender',
		});

		const label = row.createEl('label', {
			text: 'Destination path',
			cls: 'note-share-ptp-field-label',
		});
		const inputId = `note-share-ptp-pending-destination-${record.shareId}`;
		label.htmlFor = inputId;
		const input = row.createEl('input', {
			type: 'text',
			value: record.suggestedPath,
		});
		input.id = inputId;
		input.addClass('note-share-ptp-pairing-input');
		if (focused) {
			input.focus({ preventScroll: true });
		}

		const feedback = row.createDiv({
			cls: 'note-share-ptp-pending-validation',
		});
		const previewEl = row.createEl('pre', {
			cls: 'note-share-ptp-pending-preview',
		});
		previewEl.setText(this.previewText(record.shareId));
		this.previewEls.set(record.shareId, previewEl);

		const actions = row.createDiv({ cls: 'note-share-ptp-modal-actions' });
		const acceptButton = actions.createEl('button', {
			text: 'Accept',
			cls: 'mod-cta',
		});

		const refreshValidation = (): void => {
			const check = this.engine.validateDestination(input.value);
			feedback.removeClass('is-error', 'is-warning');
			feedback.empty();
			if (check.kind === 'invalid' || check.kind === 'active-share') {
				feedback.setText(check.message);
				feedback.addClass('is-error');
				acceptButton.disabled = true;
			} else if (check.kind === 'existing-file') {
				feedback.setText(check.message);
				feedback.addClass('is-warning');
				acceptButton.disabled = false;
			} else {
				acceptButton.disabled = false;
			}
		};

		input.addEventListener('input', refreshValidation);
		refreshValidation();

		acceptButton.addEventListener('click', () => {
			const check = this.engine.validateDestination(input.value);
			refreshValidation();
			if (check.kind === 'invalid' || check.kind === 'active-share') {
				return;
			}
			if (check.kind === 'existing-file') {
				this.renderOverwriteConfirm(
					row,
					actions,
					check.path,
					() => {
						void this.submitAccept(record.shareId, check.path, true);
					},
				);
				return;
			}
			void this.submitAccept(record.shareId, check.path, false);
		});
	}

	private renderOverwriteConfirm(
		row: HTMLElement,
		actions: HTMLElement,
		path: string,
		onConfirm: () => void,
	): void {
		actions.hidden = true;
		const confirm = row.createDiv({
			cls: 'note-share-ptp-pending-confirm',
		});
		confirm.createEl('p', {
			text: `Overwrite "${path}"? The existing note will be replaced and its contents will not be merged.`,
		});
		const confirmActions = confirm.createDiv({
			cls: 'note-share-ptp-modal-actions',
		});
		confirmActions
			.createEl('button', { text: 'Overwrite', cls: 'mod-warning' })
			.addEventListener('click', () => {
				confirm.remove();
				onConfirm();
			});
		confirmActions
			.createEl('button', { text: 'Cancel' })
			.addEventListener('click', () => {
				confirm.remove();
				actions.hidden = false;
			});
	}

	private async submitAccept(
		shareId: string,
		path: string,
		overwrite: boolean,
	): Promise<void> {
		try {
			await this.engine.acceptPendingShare(shareId, path, { overwrite });
			new Notice(`Accepted share into "${path}".`);
			this.render();
		} catch (error) {
			console.error('[note-share-ptp] accepting pending share failed', error);
			new Notice(
				error instanceof Error
					? error.message
					: 'Could not accept this share.',
			);
		}
	}
}
