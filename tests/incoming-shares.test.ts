import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as Y from 'yjs';
import { TFile } from 'obsidian';
import {
	SidecarStore,
	normalizeSidecarIndex,
} from '../src/sidecar/sidecar-store';
import { SnapshotStore } from '../src/sidecar/snapshot-store';
import type { PendingShareRecord } from '../src/types';
import { isValidNotePath, normalizeNotePath } from '../src/utils/note-path';
import { SyncEngine } from '../src/sync/sync-engine';
import { resetNotices } from './stubs/obsidian';
import { resetJoins } from './stubs/trystero';

const SENDER_ID = 'sender-user-1';
const SHARE_ID = 'ABCDEFGHIJKLMNOP';
const PLUGIN_DIR = '.obsidian/plugins/note-share-ptp';

function makeTFile(path: string, content: string): TFile {
	const file = new TFile() as TFile & {
		path: string;
		content: string;
		basename: string;
		extension: string;
	};
	file.path = path;
	file.content = content;
	file.basename = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
	file.extension = 'md';
	return file;
}

interface FakeFile extends TFile {
	path: string;
	content: string;
}

class FakeVault {
	configDir = '.obsidian';
	readonly files = new Map<string, FakeFile>();
	readonly writes: Array<{ kind: string; path: string; content: string }> = [];
	readonly binaries = new Map<string, Uint8Array>();
	readonly adapter = {
		exists: async (path: string): Promise<boolean> =>
			this.binaries.has(path),
		readBinary: async (path: string): Promise<ArrayBuffer> => {
			const bytes = this.binaries.get(path);
			if (!bytes) {
				throw new Error(`missing ${path}`);
			}
			const copy = new Uint8Array(bytes);
			return copy.buffer;
		},
		writeBinary: async (path: string, data: ArrayBuffer): Promise<void> => {
			this.binaries.set(path, new Uint8Array(data));
		},
		remove: async (path: string): Promise<void> => {
			this.binaries.delete(path);
		},
	};

	seed(path: string, content: string): FakeFile {
		const file = makeTFile(path, content) as FakeFile;
		this.files.set(path, file);
		return file;
	}

	getAbstractFileByPath(path: string): FakeFile | null {
		return this.files.get(path) ?? null;
	}

	async read(file: FakeFile): Promise<string> {
		return file.content;
	}

	async modify(file: FakeFile, content: string): Promise<void> {
		file.content = content;
		this.writes.push({ kind: 'modify', path: file.path, content });
	}

	async create(path: string, content: string): Promise<FakeFile> {
		const file = makeTFile(path, content) as FakeFile;
		this.files.set(path, file);
		this.writes.push({ kind: 'create', path, content });
		return file;
	}
}

function createSidecar(): {
	sidecar: SidecarStore;
	persisted: () => unknown;
} {
	let lastPersisted: unknown = null;
	const sidecar = new SidecarStore(async (index) => {
		lastPersisted = JSON.parse(JSON.stringify(index));
	});
	return { sidecar, persisted: () => lastPersisted };
}

async function seedPairedDevice(sidecar: SidecarStore): Promise<void> {
	await sidecar.upsertPairedDevice({
		userId: SENDER_ID,
		nickname: 'Jess',
		pairRoomId: 'pair-room',
		pairRoomPassword: 'pair-password',
		pairedAt: 1,
	});
}

function createEngine(
	sidecar: SidecarStore,
	vault: FakeVault,
): {
	engine: SyncEngine;
	pendingCreated: PendingShareRecord[];
} {
	const pendingCreated: PendingShareRecord[] = [];
	const snapshots = new SnapshotStore(
		{ vault } as never,
		PLUGIN_DIR,
	);
	const engine = new SyncEngine(
		{ vault } as never,
		sidecar,
		snapshots,
		{
			onPendingShareCreated: (record) => {
				pendingCreated.push(record);
			},
		},
	);
	return { engine, pendingCreated };
}

function remoteUpdate(text: string): Uint8Array {
	const doc = new Y.Doc();
	doc.getText('body').insert(0, text);
	return Y.encodeStateAsUpdate(doc);
}

function createRemoteSender(): {
	setText: (text: string) => Uint8Array;
} {
	const doc = new Y.Doc();
	const ytext = doc.getText('body');
	return {
		setText: (text: string) => {
			doc.transact(() => {
				ytext.delete(0, ytext.length);
				ytext.insert(0, text);
			});
			return Y.encodeStateAsUpdate(doc);
		},
	};
}

async function deliverDescriptor(
	engine: SyncEngine,
	shareId: string,
	path: string,
	senderUserId: string,
): Promise<void> {
	await (
		engine as unknown as {
			acceptIncomingShare: (
				shareId: string,
				path: string,
				senderUserId: string,
			) => Promise<void>;
		}
	).acceptIncomingShare(shareId, path, senderUserId);
}

async function deliverUpdate(
	engine: SyncEngine,
	shareId: string,
	update: Uint8Array,
	senderUserId: string,
): Promise<void> {
	await (
		engine as unknown as {
			applyRemoteUpdate: (
				shareId: string,
				update: Uint8Array,
				peerUserId: string,
				origin: { type: 'remote'; peerId: string; userId: string },
			) => Promise<void>;
		}
	).applyRemoteUpdate(shareId, update, senderUserId, {
		type: 'remote',
		peerId: 'peer-1',
		userId: senderUserId,
	});
}

beforeEach(() => {
	resetJoins();
	resetNotices();
	(globalThis as Record<string, unknown>).window = {
		setTimeout: globalThis.setTimeout,
		clearTimeout: globalThis.clearTimeout,
	};
});

test('validates note paths: .md only, no hidden segments, no traversal', () => {
	assert.equal(isValidNotePath('note.md'), true);
	assert.equal(isValidNotePath('folder/sub/note.md'), true);
	assert.equal(normalizeNotePath('folder//note.md'), 'folder/note.md');
	for (const invalid of [
		'',
		'note.txt',
		'folder/image.png',
		'.hidden/note.md',
		'folder/.hidden/note.md',
		'../note.md',
		'folder/../note.md',
		'/absolute/note.md',
		'folder/.md',
	]) {
		assert.equal(isValidNotePath(invalid), false, invalid);
		assert.equal(normalizeNotePath(invalid), null, invalid);
	}
});

test('persists pending shares with defaults for older sidecar data', async () => {
	const legacy = normalizeSidecarIndex({
		version: 1,
		identity: null,
		pairedDevices: {},
		shares: {},
	});
	assert.deepEqual(legacy.pendingShares, {});

	const { sidecar, persisted } = createSidecar();
	const record: PendingShareRecord = {
		shareId: SHARE_ID,
		suggestedPath: 'shared/note.md',
		senderUserId: SENDER_ID,
		createdAt: 123,
	};
	await sidecar.addPendingShare(record);
	assert.deepEqual(sidecar.getPendingShare(SHARE_ID), record);
	assert.deepEqual(sidecar.listPendingShares(), [record]);
	await assert.rejects(() => sidecar.addPendingShare(record));
	assert.deepEqual(
		(sidecar.data.pendingShares as Record<string, unknown>)[SHARE_ID],
		record,
	);
	assert.ok(persisted());
	const reloaded = new SidecarStore(async () => undefined, persisted());
	assert.deepEqual(reloaded.getPendingShare(SHARE_ID), record);
	const removed = await reloaded.removePendingShare(SHARE_ID);
	assert.equal(removed?.shareId, SHARE_ID);
	assert.equal(reloaded.getPendingShare(SHARE_ID), undefined);
});

test('first contact creates pending share only; content buffers until accept', async () => {
	const { sidecar } = createSidecar();
	await seedPairedDevice(sidecar);
	const vault = new FakeVault();
	const { engine, pendingCreated } = createEngine(sidecar, vault);
	await engine.initialize();

	await deliverDescriptor(engine, SHARE_ID, 'shared/note.md', SENDER_ID);
	assert.equal(sidecar.getShare(SHARE_ID), undefined);
	assert.equal(sidecar.getPendingShare(SHARE_ID)?.suggestedPath, 'shared/note.md');
	assert.equal(sidecar.getPendingShare(SHARE_ID)?.senderUserId, SENDER_ID);
	assert.equal(pendingCreated.length, 1);
	assert.equal(vault.writes.length, 0);
	assert.equal(vault.files.size, 0);

	const sender = createRemoteSender();
	await deliverUpdate(engine, SHARE_ID, sender.setText('Hello'), SENDER_ID);
	assert.equal(engine.getPendingPreview(SHARE_ID), 'Hello');
	assert.equal(vault.writes.length, 0);
	await deliverUpdate(engine, SHARE_ID, sender.setText('Hello world'), SENDER_ID);
	assert.equal(engine.getPendingPreview(SHARE_ID), 'Hello world');
	assert.equal(vault.writes.length, 0);

	// Re-announcement while pending is a no-op and does not re-notify.
	await deliverDescriptor(engine, SHARE_ID, 'shared/note.md', SENDER_ID);
	assert.equal(sidecar.listPendingShares().length, 1);
	assert.equal(pendingCreated.length, 1);

	// Untrusted sender update is ignored.
	await deliverUpdate(engine, SHARE_ID, remoteUpdate('Hello world!'), 'other-user');
	assert.equal(engine.getPendingPreview(SHARE_ID), 'Hello world');

	// Invalid destination rejected; valid destination promotes to active share.
	assert.equal(
		engine.validateDestination('shared/note.txt').kind,
		'invalid',
	);
	const check = engine.validateDestination('shared/note.md');
	assert.equal(check.kind, 'valid');
	await assert.rejects(() =>
		engine.acceptPendingShare(SHARE_ID, 'shared/note.txt'),
	);
	assert.equal(vault.files.size, 0);

	const record = await engine.acceptPendingShare(SHARE_ID, 'shared/note.md');
	assert.equal(record.path, 'shared/note.md');
	assert.deepEqual(record.peers, [SENDER_ID]);
	assert.equal(sidecar.getPendingShare(SHARE_ID), undefined);
	assert.equal(sidecar.getShare(SHARE_ID)?.path, 'shared/note.md');
	assert.equal(vault.files.get('shared/note.md')?.content, 'Hello world');
	assert.equal(vault.writes.length, 1);
	assert.equal(vault.writes[0]?.kind, 'create');

	// After acceptance, updates write back normally.
	await deliverUpdate(engine, SHARE_ID, sender.setText('Hello world again'), SENDER_ID);
	assert.equal(vault.files.get('shared/note.md')?.content, 'Hello world again');
});

test('choosing a destination detects collisions and requires explicit overwrite', async () => {
	const { sidecar } = createSidecar();
	await seedPairedDevice(sidecar);
	await sidecar.addShare({
		shareId: 'OTHERACTIVESHARE',
		path: 'busy.md',
		peers: [SENDER_ID],
		createdAt: 1,
	});
	const vault = new FakeVault();
	vault.seed('existing.md', 'original content');
	const { engine } = createEngine(sidecar, vault);
	await engine.initialize();
	await deliverDescriptor(engine, SHARE_ID, 'incoming.md', SENDER_ID);
	await deliverUpdate(engine, SHARE_ID, remoteUpdate('new content'), SENDER_ID);

	assert.equal(engine.validateDestination('busy.md').kind, 'active-share');
	assert.equal(engine.validateDestination('existing.md').kind, 'existing-file');
	const missing = engine.validateDestination('fresh.md');
	assert.equal(missing.kind, 'valid');

	await assert.rejects(
		() => engine.acceptPendingShare(SHARE_ID, 'busy.md'),
	);
	assert.equal(vault.files.get('busy.md'), undefined);
	await assert.rejects(
		() => engine.acceptPendingShare(SHARE_ID, 'existing.md'),
	);
	assert.equal(vault.files.get('existing.md')?.content, 'original content');
	assert.ok(sidecar.getPendingShare(SHARE_ID));

	await engine.acceptPendingShare(SHARE_ID, 'existing.md', { overwrite: true });
	assert.equal(vault.files.get('existing.md')?.content, 'new content');
	assert.equal(sidecar.getShare(SHARE_ID)?.path, 'existing.md');
	assert.equal(sidecar.getPendingShare(SHARE_ID), undefined);
});

test('rejects invalid local and incoming share paths', async () => {
	const { sidecar } = createSidecar();
	await seedPairedDevice(sidecar);
	const vault = new FakeVault();
	vault.seed('not-a-note.txt', 'text');
	const { engine, pendingCreated } = createEngine(sidecar, vault);
	await engine.initialize();

	await assert.rejects(() => engine.shareNote('not-a-note.txt', [SENDER_ID]));
	await assert.rejects(() =>
		engine.shareNote('.hidden/note.md', [SENDER_ID]),
	);
	for (const path of ['note.txt', '.hidden/note.md', '../escape.md', '/root.md']) {
		await deliverDescriptor(engine, SHARE_ID, path, SENDER_ID);
	}
	assert.equal(sidecar.listPendingShares().length, 0);
	assert.equal(sidecar.listShares().length, 0);
	assert.equal(pendingCreated.length, 0);
});

test('pending share and buffered preview survive a reload', async () => {
	const { sidecar, persisted } = createSidecar();
	await seedPairedDevice(sidecar);
	const vault = new FakeVault();
	const first = createEngine(sidecar, vault);
	await first.engine.initialize();
	const sender = createRemoteSender();
	await deliverDescriptor(first.engine, SHARE_ID, 'shared/reload.md', SENDER_ID);
	await deliverUpdate(first.engine, SHARE_ID, sender.setText('persisted preview'), SENDER_ID);
	await first.engine.shutdown();

	// Reload: new sidecar hydrated from persisted data and a fresh engine.
	const reloadedSidecar = new SidecarStore(
		async () => undefined,
		persisted() ?? sidecar.data,
	);
	const second = createEngine(reloadedSidecar, vault);
	await second.engine.initialize();
	assert.equal(
		reloadedSidecar.getPendingShare(SHARE_ID)?.suggestedPath,
		'shared/reload.md',
	);
	assert.equal(
		second.engine.getPendingPreview(SHARE_ID),
		'persisted preview',
	);
	assert.equal(vault.writes.length, 0);
	await second.engine.shutdown();
});
