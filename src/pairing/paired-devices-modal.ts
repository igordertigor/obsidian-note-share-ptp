// SPDX-License-Identifier: GPL-3.0-or-later
import { App, Modal, Notice } from 'obsidian';
import type { SidecarStore } from '../sidecar/sidecar-store';
import { enableMobileKeyboardSafeArea } from '../utils/mobile-modal';

/** Lists paired devices and lets the user rename local nicknames. */
export class PairedDevicesModal extends Modal {
	constructor(
		app: App,
		private readonly sidecar: SidecarStore,
	) {
		super(app);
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
		contentEl.createEl('h2', { text: 'Paired devices' });
		const devices = this.sidecar.listPairedDevices();
		if (devices.length === 0) {
			contentEl.createEl('p', {
				text: 'No paired devices yet. Use the "pair a device" command to pair one.',
			});
			return;
		}
		for (const device of devices) {
			const row = contentEl.createDiv({ cls: 'note-share-ptp-device-row' });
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
							}
						})
						.catch((error: unknown) => {
							console.error('[note-share-ptp] rename failed', error);
							new Notice('Could not save nickname.');
						});
				});
		}
	}
}
