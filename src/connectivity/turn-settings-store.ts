// SPDX-License-Identifier: GPL-3.0-or-later
import type { App } from 'obsidian';
import {
	sanitizeTurnConfigRecord,
	type TurnConfigRecord,
} from './turn-config';

/** App-local storage key for per-device TURN settings. */
export const TURN_STORAGE_KEY = 'note-share-ptp:turn-config';

/**
 * Stores TURN configuration in Obsidian's vault-scoped app-local storage,
 * deliberately outside the vault's `data.json` settings file so credentials
 * do not ride along with vault sync or backups.
 */
export class TurnSettingsStore {
	constructor(
		private readonly app: App,
		private readonly key = TURN_STORAGE_KEY,
	) {}

	load(): TurnConfigRecord | null {
		try {
			return sanitizeTurnConfigRecord(this.app.loadLocalStorage(this.key));
		} catch {
			return null;
		}
	}

	save(config: TurnConfigRecord): void {
		const record: TurnConfigRecord = {
			urls: [...config.urls],
			username: config.username,
			credential: config.credential,
		};
		this.app.saveLocalStorage(this.key, record);
	}

	clear(): void {
		this.app.saveLocalStorage(this.key, null);
	}
}
