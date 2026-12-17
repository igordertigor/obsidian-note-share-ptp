# Note Share ptp

Peer-to-peer sharing of individual notes between Obsidian vaults.

Each device has its own pinned keypair. You pair devices with a short code, then toggle per-note, per-device sync directions (send, receive, or both). Notes are merged with [Yjs](https://github.com/yjs/yjs) CRDTs and transmitted directly over encrypted WebRTC data channels using [Trystero](https://github.com/dmotz/trystero) — no central sync server.

## Features

- **Device pairing** — pair another person's Obsidian device with a short code, usable in person or remotely. Peers are authenticated against pinned public keys, not display names.
- **Per-note sharing** — share a single note, never a folder or the whole vault. Sharing state lives in plugin-local sidecar data, not in note frontmatter.
- **Directional sync** — per note and paired device, choose whether to send your edits, receive theirs, or both (one-way read-only sharing is just "send" without "receive").
- **Conflict-free merges** — concurrent edits from multiple people merge automatically via Yjs.
- **Offline edits** — changes are synced when the peer reconnects; no live keystroke-level collaboration is required.

## Usage

1. Open **Settings → Community plugins** and enable **Note Share ptp**.
2. Run **Pair a device** from the command palette and exchange the code with the other person.
3. Open the note you want to share and run **Share active note with paired devices**.
4. Use **Show note share status** to review paired devices, active shares, and pending incoming shares.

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

## Privacy and network use

- Note content is sent only to devices you explicitly pair and share a note with, over encrypted WebRTC data channels.
- Rendering/connection setup uses Trystero's public signaling relays and the configured WebRTC STUN/TURN infrastructure. No plugin-operated server receives note contents.
- Local state (device name, paired peers, sharing relationships, CRDT snapshots) is stored in the plugin's data under `.obsidian/plugins/note-share-ptp/`. No telemetry is collected.

## Development

Requires Node.js 18+.

```bash
npm install
npm run dev     # watch and rebuild main.js
npm run build   # type-check and produce a production main.js
npm run lint    # run ESLint
```

Manual test install: copy `main.js`, `manifest.json`, and `styles.css` into `<Vault>/.obsidian/plugins/note-share-ptp/`, then reload Obsidian and enable the plugin.

Design decisions and the sharing model are documented in [docs/architecture.md](docs/architecture.md).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
