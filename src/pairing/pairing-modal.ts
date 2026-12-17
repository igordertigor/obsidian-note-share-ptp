// SPDX-License-Identifier: GPL-3.0-or-later
import { App, Modal, Notice } from 'obsidian';
import type { TurnConfigRecord } from '../connectivity/turn-config';
import type { SidecarStore } from '../sidecar/sidecar-store';
import { enableMobileKeyboardSafeArea } from '../utils/mobile-modal';
import { PairingService, type PairingStatus } from './pairing-service';

/** Modal that runs the start/join short-code pairing ceremony. */
export class PairingModal extends Modal {
	private service: PairingService | null = null;
	private countdownTimer: number | null = null;
	private closed = false;

	constructor(
		app: App,
		private readonly sidecar: SidecarStore,
		private readonly localUserId: string | null,
		private readonly getDisplayName: () => string,
		private readonly getTurnConfig: () => TurnConfigRecord | null,
		private readonly onPaired?: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		enableMobileKeyboardSafeArea(this);
		this.closed = false;
		this.renderInitial();
	}

	onClose(): void {
		this.closed = true;
		this.stopCountdown();
		this.service?.cancel(false);
		this.service = null;
		this.contentEl.empty();
	}

	private createService(): PairingService {
		this.service?.cancel(false);
		const service = new PairingService({
			sidecar: this.sidecar,
			localUserId: this.localUserId,
			getDisplayName: this.getDisplayName,
			getTurnConfig: this.getTurnConfig,
			onStatus: (status) => {
				if (!this.closed) {
					this.renderStatus(status);
				}
			},
			onPaired: () => this.onPaired?.(),
		});
		this.service = service;
		return service;
	}

	private renderInitial(): void {
		this.stopCountdown();
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Pair a device' });
		contentEl.createEl('p', {
			text: 'Pair once with another person\'s device, then share any note with it.',
		});

		const startSection = contentEl.createDiv({
			cls: 'note-share-ptp-pairing-section',
		});
		startSection.createEl('button', {
			text: 'Start pairing',
			cls: 'mod-cta',
		}).addEventListener('click', () => {
			const service = this.createService();
			void service.startPairing();
		});

		const joinSection = contentEl.createDiv({
			cls: 'note-share-ptp-pairing-section',
		});
		joinSection.createEl('h3', { text: 'Join with a code' });
		joinSection.createEl('p', {
			text: 'Enter the code shown on the other device before it expires.',
		});
		const input = joinSection.createEl('input', {
			type: 'text',
			placeholder: 'e.g. amber-cedar-lotus-mint',
		});
		input.addClass('note-share-ptp-pairing-input');
		const joinButton = joinSection.createEl('button', {
			text: 'Join pairing',
		});
		const join = () => {
			const raw = input.value.trim();
			if (!raw) {
				new Notice('Enter a pairing code first.');
				return;
			}
			const service = this.createService();
			void service.joinPairing(raw);
		};
		joinButton.addEventListener('click', join);
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				join();
			}
		});
	}

	private renderStatus(status: PairingStatus): void {
		switch (status.state) {
			case 'waiting':
				this.renderWaiting(status);
				break;
			case 'success':
				this.renderSuccess(status.peer.userId, status.peer.nickname);
				break;
			case 'failed':
				this.renderFailed(status.message);
				break;
			case 'cancelled':
				this.close();
				break;
		}
	}

	private renderWaiting(
		status: Extract<PairingStatus, { state: 'waiting' }>,
	): void {
		this.stopCountdown();
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', {
			text: status.role === 'initiator' ? 'Waiting for device' : 'Joining pairing',
		});
		if (status.role === 'initiator') {
			contentEl.createEl('p', {
				text: 'Enter this code on the other device:',
			});
		} else {
			contentEl.createEl('p', {
				text: `Looking for a device waiting for code ${status.code}…`,
			});
		}
		contentEl.createDiv({
			text: status.code,
			cls: 'note-share-ptp-pairing-code',
		});
		const expiryEl = contentEl.createEl('p', {
			cls: 'note-share-ptp-pairing-expiry',
		});
		const updateExpiry = () => {
			const seconds = Math.max(
				0,
				Math.ceil((status.expiresAt - Date.now()) / 1000),
			);
			expiryEl.setText(
				seconds > 0 ? `Code expires in ${seconds}s` : 'Code expired',
			);
		};
		updateExpiry();
		this.countdownTimer = window.setInterval(updateExpiry, 500);

		contentEl
			.createEl('button', { text: 'Cancel pairing' })
			.addEventListener('click', () => {
				this.service?.cancel();
			});
	}

	private renderSuccess(userId: string, nickname: string): void {
		this.stopCountdown();
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Device paired' });
		contentEl.createEl('p', {
			text: `Paired with ${nickname}. Its pinned identity is ${userId.slice(0, 8)}…`,
		});
		contentEl.createEl('p', {
			text: 'You can change the local display nickname at any time; it does not affect the pinned identity or existing shares.',
		});
		contentEl.createEl('p', {
			text: 'When this device shares a note with you later, it will be announced and held pending until you review it with the "show note share status" command.',
		});
		const label = contentEl.createEl('label', { text: 'Nickname' });
		label.addClass('note-share-ptp-field-label');
		const input = contentEl.createEl('input', {
			type: 'text',
			value: nickname,
		});
		input.addClass('note-share-ptp-pairing-input');
		const actions = contentEl.createDiv({ cls: 'note-share-ptp-modal-actions' });
		actions
			.createEl('button', { text: 'Save nickname', cls: 'mod-cta' })
			.addEventListener('click', () => {
				const nextNickname =
					input.value.trim() || nickname || 'Paired device';
				void this.sidecar
					.renamePairedDevice(userId, nextNickname)
					.then((updated) => {
						if (updated) {
							new Notice('Nickname saved.');
						}
					})
					.catch((error: unknown) => {
						console.error('[note-share-ptp] rename failed', error);
						new Notice('Could not save nickname.');
					});
			});
		actions
			.createEl('button', { text: 'Done' })
			.addEventListener('click', () => this.close());
	}

	private renderFailed(message: string): void {
		this.stopCountdown();
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Pairing failed' });
		contentEl.createEl('p', { text: message });
		const actions = contentEl.createDiv({ cls: 'note-share-ptp-modal-actions' });
		actions
			.createEl('button', { text: 'Back', cls: 'mod-cta' })
			.addEventListener('click', () => {
				this.service = null;
				this.renderInitial();
			});
		actions
			.createEl('button', { text: 'Close' })
			.addEventListener('click', () => this.close());
	}

	private stopCountdown(): void {
		if (this.countdownTimer !== null) {
			window.clearInterval(this.countdownTimer);
			this.countdownTimer = null;
		}
	}
}
