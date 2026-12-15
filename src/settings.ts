// SPDX-License-Identifier: GPL-3.0-or-later
import { App, PluginSettingTab, Setting, type ButtonComponent } from 'obsidian';
import type { TurnConfigValidationErrors } from './connectivity/turn-config';
import { parseTurnConfigInput } from './connectivity/turn-config';
import { testTurnConnection } from './connectivity/turn-test';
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

		this.renderTurnSection(containerEl);
	}

	private renderTurnSection(containerEl: HTMLElement): void {
		const current = this.plugin.getTurnConfig();
		let draftUrls = current?.urls.join('\n') ?? '';
		let draftUsername = current?.username ?? '';
		let draftCredential = current?.credential ?? '';

		new Setting(containerEl)
			.setName('TURN relay (optional)')
			.setHeading();
		containerEl.createEl('p', {
			text: 'TURN is an optional relay fallback for restrictive networks such as cellular data or symmetric NAT. You must supply your own TURN server or provider; none is bundled with this plugin. Enter both a username and credential, or leave both blank for a no-auth server — partial credentials are rejected. The relay sees connection metadata (such as IP addresses), while note content stays end-to-end encrypted. Credentials are stored only on this device, outside vault files, and are never logged. Avoid public or anonymous relays for sensitive notes.',
		});

		const statusEl = containerEl.createEl('p', {
			cls: 'note-share-ptp-turn-status',
		});
		const refreshStatus = (): void => {
			const active = this.plugin.getTurnConfig();
			if (active) {
				const count = active.urls.length;
				statusEl.setText(
					`TURN is configured with ${count} server URL${count === 1 ? '' : 's'}.`,
				);
			} else {
				statusEl.setText(
					'TURN is not configured; using direct P2P/STUN connectivity only.',
				);
			}
		};
		refreshStatus();

		let urlInputEl!: HTMLTextAreaElement;
		let usernameInputEl!: HTMLInputElement;
		let credentialInputEl!: HTMLInputElement;

		new Setting(containerEl)
			.setName('TURN server URLs')
			.setDesc(
				'Enter one or more turn: or turns: URLs separated by newlines, commas, or spaces. Example provider endpoints: turn:turn.example.com:3478?transport=udp and turns:turn.example.com:5349?transport=tcp.',
			)
			.addTextArea((text) => {
				text
					.setPlaceholder(
						'turn:turn.example.com:3478?transport=udp\nturns:turn.example.com:5349?transport=tcp',
					)
					.setValue(draftUrls)
					.onChange((value) => {
						draftUrls = value;
					});
				text.inputEl.rows = 3;
				text.inputEl.addClass('note-share-ptp-turn-urls');
				urlInputEl = text.inputEl;
			});

		new Setting(containerEl)
			.setName('Username (optional)')
			.setDesc('TURN username. Leave blank together with the credential for a no-auth server.')
			.addText((text) => {
				text
					.setPlaceholder('Optional username')
					.setValue(draftUsername)
					.onChange((value) => {
						draftUsername = value;
					});
				usernameInputEl = text.inputEl;
			});

		new Setting(containerEl)
			.setName('Credential (optional)')
			.setDesc(
				'TURN credential. This field is masked and stored only in this device\'s app-local storage.',
			)
			.addText((text) => {
				text
					.setPlaceholder('Optional credential')
					.setValue(draftCredential)
					.onChange((value) => {
						draftCredential = value;
					});
				text.inputEl.type = 'password';
				text.inputEl.autocomplete = 'off';
				credentialInputEl = text.inputEl;
			});

		const errorEl = containerEl.createDiv({
			cls: 'note-share-ptp-turn-errors',
		});
		const testResultEl = containerEl.createDiv({
			cls: 'note-share-ptp-turn-test-result',
		});
		let testButton: ButtonComponent | null = null;

		const clearInvalid = (): void => {
			urlInputEl.removeAttribute('aria-invalid');
			usernameInputEl.removeAttribute('aria-invalid');
			credentialInputEl.removeAttribute('aria-invalid');
		};

		const renderErrors = (errors: TurnConfigValidationErrors): void => {
			errorEl.empty();
			clearInvalid();
			if (errors.urls) {
				urlInputEl.setAttribute('aria-invalid', 'true');
				errorEl.createDiv({ text: `URLs: ${errors.urls}` });
			}
			if (errors.username) {
				usernameInputEl.setAttribute('aria-invalid', 'true');
				errorEl.createDiv({ text: `Username: ${errors.username}` });
			}
			if (errors.credential) {
				credentialInputEl.setAttribute('aria-invalid', 'true');
				errorEl.createDiv({ text: `Credential: ${errors.credential}` });
			}
			if (errors.credentials) {
				usernameInputEl.setAttribute('aria-invalid', 'true');
				credentialInputEl.setAttribute('aria-invalid', 'true');
				errorEl.createDiv({ text: `Credentials: ${errors.credentials}` });
			}
			if (errors.general) {
				errorEl.createDiv({ text: errors.general });
			}
		};

		const handleSave = async (): Promise<void> => {
			const result = await this.plugin.saveTurnSettings({
				urls: draftUrls,
				username: draftUsername,
				credential: draftCredential,
			});
			if (!result.ok) {
				renderErrors(result.errors);
				refreshStatus();
				return;
			}
			this.display();
		};

		const handleClear = async (): Promise<void> => {
			await this.plugin.clearTurnSettings();
			this.display();
		};

		const handleTest = async (): Promise<void> => {
			const parsed = parseTurnConfigInput({
				urls: draftUrls,
				username: draftUsername,
				credential: draftCredential,
			});
			if (!parsed.ok) {
				testResultEl.empty();
				testResultEl.removeClass('is-success', 'is-error');
				renderErrors(parsed.errors);
				return;
			}
			errorEl.empty();
			testResultEl.empty();
			testResultEl.removeClass('is-success', 'is-error');
			testResultEl.setText('Testing TURN settings…');
			testButton?.setDisabled(true).setButtonText('Testing TURN settings…');
			try {
				const result = await testTurnConnection(parsed.config);
				testResultEl.setText(result.message);
				testResultEl.addClass(result.ok ? 'is-success' : 'is-error');
			} catch {
				testResultEl.setText('TURN test failed unexpectedly.');
				testResultEl.addClass('is-error');
			} finally {
				testButton?.setDisabled(false).setButtonText('Test TURN settings');
			}
		};

		new Setting(containerEl)
			.addButton((button) =>
				button
					.setButtonText('Save TURN settings')
					.setCta()
					.onClick(() => {
						void handleSave();
					}),
			)
			.addButton((button) =>
				button.setButtonText('Clear').onClick(() => {
					void handleClear();
				}),
			)
			.addButton((button) => {
				testButton = button;
				button.setButtonText('Test TURN settings').onClick(() => {
					void handleTest();
				});
			});
	}
}
