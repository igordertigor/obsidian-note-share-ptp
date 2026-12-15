export const notices: string[] = [];

export function resetNotices(): void {
	notices.length = 0;
}

export class Notice {
	constructor(message: unknown) {
		notices.push(String(message));
	}
}

export class Plugin {
	app: unknown;
	manifest = { id: 'note-share-ptp', name: 'Note Share ptp', version: '1.0.0' };
	constructor(app: unknown) {
		this.app = app;
	}
	async loadData(): Promise<unknown> {
		return null;
	}
	async saveData(_data: unknown): Promise<void> {
		// overridden by tests
	}
	registerEvent(_ref: unknown): void {}
	addCommand(_command: unknown): void {}
	addSettingTab(_tab: unknown): void {}
}

export class PluginSettingTab {
	constructor(
		public app: unknown,
		public plugin: unknown,
	) {}
}

export class Setting {
	constructor(_containerEl: unknown) {}
}

export class Modal {
	constructor(public app: unknown) {}
	open(): void {}
}

export class TFile {}

export function normalizePath(path: string): string {
	return path.replace(/\\/g, '/').replace(/\/+/g, '/');
}
