// SPDX-License-Identifier: GPL-3.0-or-later
import { App, Modal, Notice, TFile } from 'obsidian';
import type { SidecarStore } from '../sidecar/sidecar-store';
import type { PendingShareRecord, SharedNoteRecord } from '../types';
import { enableMobileKeyboardSafeArea } from '../utils/mobile-modal';
import type { SyncEngine } from '../sync/sync-engine';

/**
 * Combined on-demand note share status view: pending incoming shares,
 * paired devices, and currently active shared notes.
 */
export class NoteShareStatusModal extends Modal {
	private unsubscribePreview: (() => void) | null = null;
	private readonly previewEls = new Map<string, HTMLElement>();

	constructor(
		app: App,
		private readonly sidecar: SidecarStore,
		private readonly engine: SyncEngine,
		private readonly focusPendingShareId?: string,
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

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.previewEls.clear();
		contentEl.createEl('h2', { text: 'Note share status' });

		if (this.sidecar.listPendingShares().length > 0) {
			this.renderPendingSharesSection(contentEl);
		}
		this.renderPairedDevicesSection(contentEl);
		this.renderSharedNotesSection(contentEl);
	}

	private renderPendingSharesSection(container: HTMLElement): void {
		const section = container.createDiv({
			cls: 'note-share-ptp-status-section',
		});
		section.createEl('h3', { text: 'Pending shares' });
		const ordered = [...this.sidecar.listPendingShares()].sort((a, b) => {
			if (a.shareId === this.focusPendingShareId) {
				return -1;
			}
			if (b.shareId === this.focusPendingShareId) {
				return 1;
			}
			return a.createdAt - b.createdAt;
		});
		for (const record of ordered) {
			this.renderPendingRow(section, record);
		}
	}

	private renderPendingRow(
		container: HTMLElement,
		record: PendingShareRecord,
	): void {
		const focused = record.shareId === this.focusPendingShareId;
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

	private renderPairedDevicesSection(container: HTMLElement): void {
		const section = container.createDiv({
			cls: 'note-share-ptp-status-section',
		});
		section.createEl('h3', { text: 'Paired devices' });
		const devices = this.sidecar.listPairedDevices();
		if (devices.length === 0) {
			section.createEl('p', {
				text: 'No paired devices yet. Use the "pair a device" command to pair one.',
			});
			return;
		}
		for (const device of devices) {
			const row = section.createDiv({ cls: 'note-share-ptp-device-row' });
			row.createDiv({
				text: `Identity ${device.userId}`,
				cls: 'note-share-ptp-device-identity',
			});
			const input = row.createEl('input', {
				type: 'text',
				value: device.nickname,
			});
			input.addClass('note-share-ptp-pairing-input');
			row
				.createEl('button', { text: 'Save nickname' })
				.addEventListener('click', () => {
					const nickname =
						input.value.trim() || device.nickname || 'Paired device';
					void this.sidecar
						.renamePairedDevice(device.userId, nickname)
						.then((updated) => {
							if (updated) {
								input.value = nickname;
								new Notice('Nickname saved.');
								this.render();
							}
						})
						.catch((error: unknown) => {
							console.error('[note-share-ptp] rename failed', error);
							new Notice('Could not save nickname.');
						});
				});
		}
	}

	private renderSharedNotesSection(container: HTMLElement): void {
		const section = container.createDiv({
			cls: 'note-share-ptp-status-section',
		});
		section.createEl('h3', { text: 'Shared notes' });
		const shares = this.sidecar.listShares();
		if (shares.length === 0) {
			section.createEl('p', { text: 'Not sharing any notes yet.' });
			return;
		}
		for (const share of shares) {
			this.renderSharedNoteRow(section, share);
		}
	}

	private renderSharedNoteRow(
		container: HTMLElement,
		share: SharedNoteRecord,
	): void {
		const row = container.createDiv({ cls: 'note-share-ptp-shared-note-row' });
		const noteName = share.path.split('/').pop() ?? share.path;
		const link = row.createEl('a', {
			text: noteName,
			cls: 'note-share-ptp-note-link',
			href: '#',
		});
		link.addEventListener('click', (event) => {
			event.preventDefault();
			const file = this.app.vault.getAbstractFileByPath(share.path);
			if (!(file instanceof TFile)) {
				new Notice(`Could not find "${share.path}".`);
				return;
			}
			this.close();
			void this.app.workspace
				.getLeaf(false)
				.openFile(file)
				.catch((error: unknown) => {
					console.error('[note-share-ptp] opening shared note failed', error);
					new Notice(`Could not open "${share.path}".`);
				});
		});
		const peers = share.peers.map(
			(userId) => this.sidecar.getPairedDevice(userId)?.nickname ?? userId,
		);
		row.createDiv({
			text: peers.length > 0 ? `Shared with: ${peers.join(', ')}` : 'Not shared with any devices.',
			cls: 'note-share-ptp-note-peers',
		});
	}
}
