import { App, PluginSettingTab, Setting } from 'obsidian';
import type NoteSharePlugin from './main';

/** User-configurable plugin settings. */
export interface NoteShareSettings {
	/** Display name proposed to peers during the pairing ceremony. */
	deviceName: string;
}

/** Default values until the user changes them. */
export const DEFAULT_SETTINGS: NoteShareSettings = {
	deviceName: 'My device',
};

/** The plugin's tab in Obsidian's settings window. */
export class NoteShareSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: NoteSharePlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Device name')
			.setDesc(
				'Name shown to the other device during pairing. It is only a display name.',
			)
			.addText((text) =>
				text
					.setPlaceholder('My device')
					.setValue(this.plugin.settings.deviceName)
					.onChange((value) => {
						void this.plugin.setDeviceDisplayName(value).catch((error) => {
							console.error('[note-share-ptp] saving device name failed', error);
						});
					}),
			);
	}
}
