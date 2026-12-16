// SPDX-License-Identifier: GPL-3.0-or-later
import { Notice, Plugin, normalizePath, type TFile } from 'obsidian';
import {
	parseTurnConfigInput,
	type TurnConfigInput,
	type TurnConfigParseResult,
	type TurnConfigRecord,
} from './connectivity/turn-config';
import { TurnSettingsStore } from './connectivity/turn-settings-store';
import { resolveLocalUserId } from './identity/device-identity';
import { PairedDevicesModal } from './pairing/paired-devices-modal';
import { PairingModal } from './pairing/pairing-modal';
import {
	DEFAULT_SETTINGS,
	NoteShareSettingTab,
	type NoteShareSettings,
} from './settings';
import { SidecarStore } from './sidecar/sidecar-store';
import { SnapshotStore } from './sidecar/snapshot-store';
import { PendingSharesModal } from './sync/pending-shares-modal';
import { ShareNoteModal } from './sync/share-note-modal';
import { SyncEngine } from './sync/sync-engine';

interface PersistedPluginData {
	settings?: Partial<NoteShareSettings>;
	sidecar?: unknown;
}

/**
 * Peer-to-peer note sharing plugin entry point: lifecycle wiring, commands,
 * and settings. Feature logic lives in the pairing/sync/sidecar modules.
 */
export default class NoteSharePlugin extends Plugin {
	settings!: NoteShareSettings;
	private sidecar!: SidecarStore;
	private syncEngine: SyncEngine | null = null;
	private localUserId: string | null = null;
	private turnStore!: TurnSettingsStore;
	private turnConfig: TurnConfigRecord | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		const pluginDir = normalizePath(
			`${this.app.vault.configDir}/plugins/${this.manifest.id}`,
		);
		const snapshots = new SnapshotStore(this.app, pluginDir);
		this.syncEngine = new SyncEngine(this.app, this.sidecar, snapshots, {
			onPendingShareCreated: (record) => {
				const sender =
					this.sidecar.getPairedDevice(record.senderUserId)?.nickname ??
					record.senderUserId;
				const notice = new Notice(
					`${sender} shared a note with you: "${record.suggestedPath}". Use the "Show pending shares" command to review it.`,
				);
				notice.messageEl?.addClass('note-share-ptp-clickable-notice');
				notice.messageEl?.addEventListener('click', () => {
					const pending = this.sidecar.listPendingShares();
					const focusShareId =
						pending.length === 1
							? pending[0]?.shareId
							: record.shareId;
					this.openPendingSharesModal(focusShareId);
				});
			},
			getTurnConfig: () => this.turnConfig,
		});

		await this.resolveIdentity();
		await this.syncEngine.initialize();

		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				this.syncEngine?.handleVaultModify(file);
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				void this.syncEngine?.handleVaultRename(file, oldPath).catch((error) => {
					console.error('[note-share-ptp] handling rename failed', error);
				});
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				void this.syncEngine?.handleVaultDelete(file).catch((error) => {
					console.error('[note-share-ptp] handling delete failed', error);
				});
			}),
		);

		this.addCommand({
			id: 'pair-device',
			name: 'Pair a device',
			callback: () => {
				new PairingModal(
					this.app,
					this.sidecar,
					this.localUserId,
					() => this.settings.deviceName,
					() => this.turnConfig,
					() => this.syncEngine?.refreshRooms(),
				).open();
			},
		});

		this.addCommand({
			id: 'show-paired-devices',
			name: 'Show paired devices',
			callback: () => {
				new PairedDevicesModal(this.app, this.sidecar).open();
			},
		});

		this.addCommand({
			id: 'show-pending-shares',
			name: 'Show pending shares',
			callback: () => {
				this.openPendingSharesModal();
			},
		});

		this.addCommand({
			id: 'share-active-note',
			name: 'Share active note with paired devices',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) {
					return false;
				}
				if (!checking) {
					this.openShareModal(file);
				}
				return true;
			},
		});

		this.addSettingTab(new NoteShareSettingTab(this.app, this));
	}

	onunload(): void {
		const engine = this.syncEngine;
		this.syncEngine = null;
		if (engine) {
			void engine.shutdown().catch((error) => {
				console.error('[note-share-ptp] shutdown failed', error);
			});
		}
	}

	/** Current per-device TURN configuration, or null when disabled. */
	getTurnConfig(): TurnConfigRecord | null {
		return this.turnConfig;
	}

	/**
	 * Validates, persists, and applies TURN settings locally. On validation
	 * failure the previously active configuration remains active.
	 */
	async saveTurnSettings(
		input: TurnConfigInput,
	): Promise<TurnConfigParseResult> {
		const result = parseTurnConfigInput(input);
		if (!result.ok) {
			return result;
		}
		try {
			this.turnStore.save(result.config);
		} catch {
			console.error('[note-share-ptp] saving TURN settings failed');
			return {
				ok: false,
				errors: { general: 'Could not save TURN settings on this device.' },
			};
		}
		this.turnConfig = result.config;
		await this.reconnectRoomsForTurnChange();
		const count = result.config.urls.length;
		new Notice(
			`TURN settings saved (${count} server URL${count === 1 ? '' : 's'}). Active rooms are reconnecting.`,
		);
		return result;
	}

	/** Removes saved TURN settings and reverts rooms to direct/STUN only. */
	async clearTurnSettings(): Promise<void> {
		try {
			this.turnStore.clear();
		} catch {
			console.error('[note-share-ptp] clearing TURN settings failed');
			new Notice('Could not clear TURN settings.');
			return;
		}
		this.turnConfig = null;
		await this.reconnectRoomsForTurnChange();
		new Notice('TURN settings cleared. Active rooms are reconnecting.');
	}

	async setDeviceDisplayName(name: string): Promise<void> {
		const next = name.trim() || DEFAULT_SETTINGS.deviceName;
		this.settings.deviceName = next;
		this.sidecar.updateDisplayName(next);
		await this.saveSettings();
	}

	private openPendingSharesModal(focusShareId?: string): void {
		const engine = this.syncEngine;
		if (!engine) {
			return;
		}
		new PendingSharesModal(
			this.app,
			this.sidecar,
			engine,
			focusShareId,
		).open();
	}

	private openShareModal(file: TFile): void {
		new ShareNoteModal({
			app: this.app,
			sidecar: this.sidecar,
			notePath: file.path,
			noteName: file.basename,
			onShare: async (peerUserIds) => {
				const engine = this.syncEngine;
				if (!engine) {
					throw new Error('Sync engine is not running');
				}
				await engine.shareNote(file.path, peerUserIds);
				const share = this.sidecar.getShareByPath(file.path);
				const count = share?.peers.length ?? 0;
				new Notice(
					`Sharing "${file.basename}" with ${count} paired device${count === 1 ? '' : 's'}.`,
				);
			},
		}).open();
	}

	private async resolveIdentity(): Promise<void> {
		try {
			const userId = await resolveLocalUserId();
			this.localUserId = userId;
			const existing = this.sidecar.data.identity;
			if (
				!existing ||
				existing.userId !== userId ||
				existing.displayName !== this.settings.deviceName
			) {
				await this.sidecar.setIdentity({
					userId,
					displayName: this.settings.deviceName,
				});
			}
		} catch (error) {
			console.error('[note-share-ptp] resolving device identity failed', error);
			this.localUserId = this.sidecar.data.identity?.userId ?? null;
			new Notice('Note share: could not resolve the local device identity.');
		}
	}

	private async reconnectRoomsForTurnChange(): Promise<void> {
		try {
			await this.syncEngine?.restartRooms();
		} catch {
			console.error(
				'[note-share-ptp] restarting rooms after TURN change failed',
			);
		}
	}

	private async loadSettings(): Promise<void> {
		const raw = (await this.loadData()) as PersistedPluginData | null;
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			raw?.settings ?? {},
		);
		this.sidecar = new SidecarStore(async (index) => {
			await this.saveData({ settings: this.settings, sidecar: index });
		}, raw?.sidecar);
		this.turnStore = new TurnSettingsStore(this.app);
		this.turnConfig = this.turnStore.load();
	}

	private async saveSettings(): Promise<void> {
		await this.saveData({
			settings: this.settings,
			sidecar: this.sidecar.data,
		});
	}
}
