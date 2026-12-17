// SPDX-License-Identifier: GPL-3.0-or-later
import { App, Modal, Notice } from 'obsidian';
import type { SidecarStore } from '../sidecar/sidecar-store';
import { enableMobileKeyboardSafeArea } from '../utils/mobile-modal';

export interface ShareNoteModalOptions {
	app: App;
	sidecar: SidecarStore;
	notePath: string;
	noteName: string;
	onShare: (peerUserIds: string[]) => Promise<void>;
}

/** Lets the user choose paired devices to share the active note with. */
export class ShareNoteModal extends Modal {
	private readonly sidecar: SidecarStore;
	private readonly notePath: string;
	private readonly noteName: string;
	private readonly onShare: (peerUserIds: string[]) => Promise<void>;
	private submitting = false;

	constructor(options: ShareNoteModalOptions) {
		super(options.app);
		this.sidecar = options.sidecar;
		this.notePath = options.notePath;
		this.noteName = options.noteName;
		this.onShare = options.onShare;
	}

	onOpen(): void {
		enableMobileKeyboardSafeArea(this);
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Share this note' });
		contentEl.createEl('p', {
			text: `Choose paired devices to share "${this.noteName}" with.`,
		});

		const devices = this.sidecar.listPairedDevices();
		if (devices.length === 0) {
			contentEl.createEl('p', {
				text: 'No paired devices yet. Use the "pair a device" command to pair one first.',
			});
			return;
		}

		const existing = this.sidecar.getShareByPath(this.notePath);
		const existingPeers = new Set(existing?.peers ?? []);
		const selected = new Set<string>();
		for (const device of devices) {
			const alreadyShared = existingPeers.has(device.userId);
			const row = contentEl.createDiv({ cls: 'note-share-ptp-device-row' });
			const label = row.createEl('label', {
				cls: 'note-share-ptp-checkbox-label',
			});
			const checkbox = label.createEl('input', { type: 'checkbox' });
			checkbox.checked = alreadyShared;
			checkbox.disabled = alreadyShared;
			label.appendText(
				alreadyShared
					? ` ${device.nickname} (already a peer)`
					: ` ${device.nickname}`,
			);
			if (!alreadyShared) {
				checkbox.addEventListener('change', () => {
					if (checkbox.checked) {
						selected.add(device.userId);
					} else {
						selected.delete(device.userId);
					}
				});
			}
		}

		const actions = contentEl.createDiv({ cls: 'note-share-ptp-modal-actions' });
		actions
			.createEl('button', {
				text: existing ? 'Add peers' : 'Start sharing',
				cls: 'mod-cta',
			})
			.addEventListener('click', () => {
				void this.submit(existingPeers, selected);
			});
		actions
			.createEl('button', { text: 'Cancel' })
			.addEventListener('click', () => this.close());
	}

	private async submit(
		existingPeers: Set<string>,
		selected: Set<string>,
	): Promise<void> {
		if (this.submitting) {
			return;
		}
		const peerIds = new Set(existingPeers);
		for (const id of selected) {
			peerIds.add(id);
		}
		if (existingPeers.size === 0 && peerIds.size === 0) {
			new Notice('Select at least one paired device.');
			return;
		}
		if (existingPeers.size > 0 && peerIds.size === existingPeers.size) {
			new Notice('This note is already shared with the selected devices.');
			this.close();
			return;
		}
		this.submitting = true;
		try {
			await this.onShare(Array.from(peerIds));
			this.close();
		} catch (error) {
			console.error('[note-share-ptp] share failed', error);
			new Notice('Could not share this note. Check the console for details.');
		} finally {
			this.submitting = false;
		}
	}
}
