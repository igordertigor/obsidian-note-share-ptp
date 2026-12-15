// SPDX-License-Identifier: GPL-3.0-or-later
import { normalizePath, type App } from 'obsidian';
import { SNAPSHOT_DEBOUNCE_MS } from '../constants';

export type SnapshotEncoder = () => Uint8Array;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	return copy.buffer;
}

/**
 * Per-shareId binary Yjs snapshots stored under the plugin's data directory
 * via the vault adapter's binary I/O.
 */
export class SnapshotStore {
	private readonly pending = new Map<
		string,
		{ timer: number; encode: SnapshotEncoder }
	>();

	constructor(
		private readonly app: App,
		private readonly pluginDir: string,
	) {}

	pathFor(shareId: string): string {
		return normalizePath(`${this.pluginDir}/sync-${shareId}.bin`);
	}

	async read(shareId: string): Promise<Uint8Array | null> {
		const path = this.pathFor(shareId);
		const adapter = this.app.vault.adapter;
		try {
			if (!(await adapter.exists(path))) {
				return null;
			}
			const buffer = await adapter.readBinary(path);
			return new Uint8Array(buffer);
		} catch {
			return null;
		}
	}

	async write(shareId: string, bytes: Uint8Array): Promise<void> {
		const path = this.pathFor(shareId);
		await this.app.vault.adapter.writeBinary(path, toArrayBuffer(bytes));
	}

	async remove(shareId: string): Promise<void> {
		this.cancel(shareId);
		const path = this.pathFor(shareId);
		const adapter = this.app.vault.adapter;
		try {
			if (await adapter.exists(path)) {
				await adapter.remove(path);
			}
		} catch {
			// Removing an absent snapshot is harmless.
		}
	}

	/** Trailing-debounced snapshot persistence for a share. */
	schedule(shareId: string, encode: SnapshotEncoder): void {
		const existing = this.pending.get(shareId);
		if (existing) {
			window.clearTimeout(existing.timer);
		}
		const timer = window.setTimeout(() => {
			this.pending.delete(shareId);
			void this.write(shareId, encode()).catch((error) => {
				console.error('[note-share-ptp] snapshot write failed', error);
			});
		}, SNAPSHOT_DEBOUNCE_MS);
		this.pending.set(shareId, { timer, encode });
	}

	/** Immediately writes a share's latest snapshot, cancelling its debounce. */
	async flush(shareId: string, encode: SnapshotEncoder): Promise<void> {
		const existing = this.pending.get(shareId);
		if (existing) {
			window.clearTimeout(existing.timer);
			this.pending.delete(shareId);
		}
		await this.write(shareId, encode());
	}

	/** Flushes every pending snapshot write (used on plugin unload). */
	async flushAll(): Promise<void> {
		const entries = Array.from(this.pending.entries());
		this.pending.clear();
		await Promise.all(
			entries.map(async ([shareId, item]) => {
				window.clearTimeout(item.timer);
				await this.write(shareId, item.encode());
			}),
		);
	}

	cancel(shareId: string): void {
		const existing = this.pending.get(shareId);
		if (existing) {
			window.clearTimeout(existing.timer);
			this.pending.delete(shareId);
		}
	}
}
