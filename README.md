# Obsidian Sample Plugin

This is a sample plugin for Obsidian (https://obsidian.md).

This project uses TypeScript to provide type checking and documentation.
The repo depends on the latest plugin API (obsidian.d.ts) in TypeScript Definition format, which contains TSDoc comments describing what it does.

This sample plugin demonstrates some of the basic functionality the plugin API can do.

- Adds a ribbon icon, which shows a Notice when clicked.
- Adds a command "Open modal (simple)" which opens a Modal.
- Adds a plugin setting tab to the settings page.
- Registers a global click event and outputs a Notice on click.
- Registers a global interval which logs 'setInterval' to the console.

## TURN relay (optional)

Direct P2P/STUN connections work on many networks, but symmetric NAT and
carrier-grade NAT (for example cellular data) can block them. Each device can
optionally configure its own TURN server as an ICE relay fallback for pairing
and note-sync rooms. Direct P2P candidates stay enabled and are preferred;
TURN is only used when a direct path fails.

- **No bundled relay**: this plugin does not provide, host, or sell a TURN
  service. Supply your own server/provider (for example a self-hosted
  coturn/eturnal server or a hosted TURN service).
- **Configure in Obsidian**: open **Settings → Note Share ptp → TURN relay
  (optional)**, enter one or more `turn:` / `turns:` URLs, optional
  username/credential, then select **Save TURN settings**. Example endpoints:
  `turn:turn.example.com:3478?transport=udp`,
  `turn:turn.example.com:3478?transport=tcp`,
  `turns:turn.example.com:5349?transport=tcp`. Multiple URLs may be separated
  by newlines, commas, or spaces.
- **Test it**: select **Test TURN settings** to try the current form values
  without saving. The plugin allocates a temporary WebRTC relay candidate and
  reports success or the ICE error that prevented a relay candidate; credentials
  are never shown or logged.
- **Credentials**: enter a username and credential together, or leave both
  blank for an explicitly configured no-auth server. Partial credentials are
  rejected. Credentials are stored only in this device's app-local storage —
  never in notes, frontmatter, `data.json`, sidecar/CRDT files, or logs — and
  the credential field is masked in settings. Prefer limited or short-lived
  provider credentials.
- **Privacy**: a TURN relay sees connection metadata (such as IP addresses and
  traffic patterns), but note content remains end-to-end encrypted between
  paired devices. Avoid public or anonymous relays for sensitive notes.
- **Reconnect behavior**: saving or clearing valid TURN settings recreates
  active paired-device room sessions so the new ICE configuration takes effect
  without restarting Obsidian; this briefly reconnects peers and resyncs via
  the existing state-vector handshake.
- **Provider tips**: if both peers need a relay, using the same TURN
  server/provider on both sides is most reliable. TURN relay bandwidth counts
  against your provider quota. Syntax validation cannot confirm that the server
  is reachable or that credentials/transports work.

## First time developing plugins?

Quick starting guide for new plugin devs:

- Check if [someone already developed a plugin for what you want](https://obsidian.md/plugins)! There might be an existing plugin similar enough that you can partner up with.
- Make a copy of this repo as a template with the "Use this template" button (login to GitHub if you don't see it).
- Clone your repo to a local development folder. For convenience, you can place this folder in your `.obsidian/plugins/your-plugin-name` folder.
- Install NodeJS, then run `npm i` in the command line under your repo folder.
- Run `npm run dev` to compile your plugin from `src/main.ts` to `main.js`.
- Make changes to `src/main.ts` (or create new `.ts` files). Those changes should be automatically compiled into `main.js`.
- Reload Obsidian to load the new version of your plugin.
- Enable plugin in settings window.
- For updates to the Obsidian API run `npm update` in the command line under your repo folder.

## Releasing new releases

- Update your `manifest.json` with your new version number, such as `1.0.1`, and the minimum Obsidian version required for your latest release.
- Update your `versions.json` file with `"new-plugin-version": "minimum-obsidian-version"` so older versions of Obsidian can download an older version of your plugin that's compatible.
- Create new GitHub release using your new version number as the "Tag version". Use the exact version number, don't include a prefix `v`. See here for an example: https://github.com/obsidianmd/obsidian-sample-plugin/releases
- Upload the files `manifest.json`, `main.js`, `styles.css` as binary attachments. Note: The manifest.json file must be in two places, first the root path of your repository and also in the release.
- Publish the release.

> You can simplify the version bump process by running `npm version patch`, `npm version minor` or `npm version major` after updating `minAppVersion` manually in `manifest.json`.
> The command will bump version in `manifest.json` and `package.json`, and add the entry for the new version to `versions.json`

## Adding your plugin to the community plugin list

- Check the [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines).
- Publish an initial version.
- Make sure you have a `README.md` file in the root of your repo.
- Make a pull request at https://github.com/obsidianmd/obsidian-releases to add your plugin.

## How to use

- Clone this repo.
- Make sure your NodeJS is at least v18 (`node --version`).
- `npm i` to install dependencies.
- `npm run dev` to start compilation in watch mode.

## Manually installing the plugin

- Copy over `main.js`, `styles.css`, `manifest.json` to your vault `VaultFolder/.obsidian/plugins/your-plugin-id/`.

## Improve code quality with eslint

- [ESLint](https://eslint.org/) is a tool that analyzes your code to quickly find problems. You can run ESLint against your plugin to find common bugs and ways to improve your code.
- This project already has eslint preconfigured, you can invoke a check by running`npm run lint`
- Together with a custom eslint [plugin](https://github.com/obsidianmd/eslint-plugin) for Obsidan specific code guidelines.
- A GitHub action is preconfigured to automatically lint every commit on all branches.

## Document your code with TSDoc

- The sample code documents its classes, functions and settings with [TSDoc](https://tsdoc.org/) comments (`/** ... */`).
- Your editor shows these comments when you hover over a name or pick it from autocomplete, the same way it shows the documentation in `obsidian.d.ts`.
- You can document your own code the same way if you like. It is optional, and most helpful where a name alone does not explain what something does.

## Funding URL

You can include funding URLs where people who use your plugin can financially support it.

The simple way is to set the `fundingUrl` field to your link in your `manifest.json` file:

```json
{
	"fundingUrl": "https://buymeacoffee.com"
}
```

If you have multiple URLs, you can also do:

```json
{
	"fundingUrl": {
		"Buy Me a Coffee": "https://buymeacoffee.com",
		"GitHub Sponsor": "https://github.com/sponsors",
		"Patreon": "https://www.patreon.com/"
	}
}
```

## API Documentation

See https://docs.obsidian.md

## Contributing to this sample plugin

Only collaborators can open pull requests in this repository. To propose a change:

1. Fork the repository and commit the change on a branch in your fork.
2. [Open an issue](https://github.com/obsidianmd/obsidian-sample-plugin/issues/new) that explains the change and why it is needed, and links your branch or commit.
3. A maintainer reviews the proposal and, if it is accepted, lands the change.

If you created your plugin from this template, remove this section from your README.
