import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
	parseTurnConfigInput,
	sanitizeTurnConfigRecord,
	toTrysteroTurnConfig,
} from '../src/connectivity/turn-config';
import { withTurnConfig } from '../src/connectivity/room-options';
import { testTurnConnection } from '../src/connectivity/turn-test';
import {
	TURN_STORAGE_KEY,
	TurnSettingsStore,
} from '../src/connectivity/turn-settings-store';
import { resolveLocalUserId } from '../src/identity/device-identity';
import NoteSharePlugin from '../src/main';
import { PairingService } from '../src/pairing/pairing-service';
import { RoomManager } from '../src/sync/room-manager';
import { notices, resetNotices } from './stubs/obsidian';
import { joins, resetJoins } from './stubs/trystero';

const SECRET = 'super-secret-turn-credential-12345';

function createFakeLocalStorageApp(): {
	app: {
		loadLocalStorage: (key: string) => unknown;
		saveLocalStorage: (key: string, data: unknown) => void;
	};
	writes: Array<{ key: string; data: unknown }>;
	read: (key: string) => unknown;
} {
	const store = new Map<string, unknown>();
	const writes: Array<{ key: string; data: unknown }> = [];
	return {
		app: {
			loadLocalStorage: (key: string) =>
				store.has(key) ? store.get(key) : null,
			saveLocalStorage: (key: string, data: unknown) => {
				writes.push({ key, data });
				if (data === null) {
					store.delete(key);
				} else {
					store.set(key, data);
				}
			},
		},
		writes,
		read: (key: string) => store.get(key),
	};
}

beforeEach(() => {
	resetJoins();
	resetNotices();
	(globalThis as Record<string, unknown>).indexedDB = {};
	(globalThis as Record<string, unknown>).window = {
		crypto: globalThis.crypto,
		setTimeout: globalThis.setTimeout,
		clearTimeout: globalThis.clearTimeout,
	};
});

test('parses and normalizes multiple TURN URLs separated by newlines, commas, and whitespace', () => {
	const result = parseTurnConfigInput({
		urls: ' turn:relay.example.com:3478?transport=udp, turns:relay.example.com:5349?transport=tcp\nTURN://relay.example.com:3478?transport=udp   turn:relay.example.com:3478?transport=udp ',
		username: 'user',
		credential: SECRET,
	});
	assert.equal(result.ok, true);
	if (!result.ok) {
		return;
	}
	assert.deepEqual(result.config.urls, [
		'turn:relay.example.com:3478?transport=udp',
		'turns:relay.example.com:5349?transport=tcp',
	]);
	assert.equal(result.config.username, 'user');
	assert.equal(result.config.credential, SECRET);
});

test('accepts no-auth server with both credential fields blank', () => {
	const result = parseTurnConfigInput({
		urls: 'turn:[::1]:3478',
		username: '  ',
		credential: '',
	});
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.deepEqual(result.config, {
			urls: ['turn:[::1]:3478'],
			username: '',
			credential: '',
		});
		assert.deepEqual(toTrysteroTurnConfig(result.config), [
			{ urls: ['turn:[::1]:3478'] },
		]);
	}
});

test('rejects malformed URLs and empty entries', () => {
	const cases = [
		'',
		'http://relay.example.com:3478',
		'turn:',
		'turn:///path',
		'turn:relay.example.com:3478 3478',
		'turn:a,,turn:b',
		'turn:a,\n',
	];
	for (const urls of cases) {
		const result = parseTurnConfigInput({
			urls,
			username: 'user',
			credential: SECRET,
		});
		assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(urls)}`);
		if (!result.ok) {
			assert.ok(result.errors.urls);
			assert.ok(!JSON.stringify(result.errors).includes(SECRET));
		}
	}
});

test('rejects partial credentials without exposing credential value', () => {
	const credentialOnly = parseTurnConfigInput({
		urls: 'turn:relay.example.com:3478',
		username: '',
		credential: SECRET,
	});
	assert.equal(credentialOnly.ok, false);
	if (!credentialOnly.ok) {
		assert.ok(credentialOnly.errors.credentials);
		assert.ok(!JSON.stringify(credentialOnly.errors).includes(SECRET));
	}
	const usernameOnly = parseTurnConfigInput({
		urls: 'turn:relay.example.com:3478',
		username: 'user',
		credential: '',
	});
	assert.equal(usernameOnly.ok, false);
	if (!usernameOnly.ok) {
		assert.ok(usernameOnly.errors.credentials);
	}
});

test('converts credentials to Trystero turnConfig and omits it when unset', () => {
	const withCreds = parseTurnConfigInput({
		urls: 'turn:relay.example.com:3478',
		username: 'user',
		credential: SECRET,
	});
	assert.equal(withCreds.ok, true);
	if (withCreds.ok) {
		assert.deepEqual(toTrysteroTurnConfig(withCreds.config), [
			{
				urls: ['turn:relay.example.com:3478'],
				username: 'user',
				credential: SECRET,
			},
		]);
	}
	const base = { appId: 'app', password: 'pw' };
	const withoutTurn = withTurnConfig(base, null);
	assert.equal('turnConfig' in withoutTurn, false);
	assert.deepEqual(withoutTurn, base);
	const withTurn = withTurnConfig(base, {
		urls: ['turn:relay.example.com:3478'],
		username: '',
		credential: '',
	});
	assert.deepEqual(withTurn.turnConfig, [
		{ urls: ['turn:relay.example.com:3478'] },
	]);
});

test('sanitizes persisted config and rejects invalid stored data', () => {
	assert.equal(sanitizeTurnConfigRecord(null), null);
	assert.equal(sanitizeTurnConfigRecord('not json'), null);
	assert.equal(sanitizeTurnConfigRecord({ urls: 'http://bad' }), null);
	assert.equal(
		sanitizeTurnConfigRecord({ urls: ['turn:a'], username: 'only' }),
		null,
	);
	assert.deepEqual(
		sanitizeTurnConfigRecord({
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		}),
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
	);
});

test('stores TURN config only in app-local storage with save/load/clear', () => {
	const fake = createFakeLocalStorageApp();
	const store = new TurnSettingsStore(fake.app as never);
	const config = {
		urls: ['turn:relay.example.com:3478'],
		username: 'user',
		credential: SECRET,
	};
	store.save(config);
	assert.deepEqual(fake.read(TURN_STORAGE_KEY), config);
	assert.equal(fake.writes.at(-1)?.key, TURN_STORAGE_KEY);
	assert.deepEqual(store.load(), config);
	store.clear();
	assert.equal(fake.read(TURN_STORAGE_KEY), undefined);
	assert.equal(fake.writes.at(-1)?.data, null);
	assert.equal(store.load(), null);
});

test('plugin save validates, retains previous config on error, persists locally, and clears', async () => {
	const local = new Map<string, unknown>();
	const dataWrites: unknown[] = [];
	const vaultWrites: unknown[] = [];
	const consoleOutput: string[] = [];
	const originalError = console.error;
	const originalWarn = console.warn;
	const originalLog = console.log;
	console.error = (...args: unknown[]) => {
		consoleOutput.push(args.map(String).join(' '));
	};
	console.warn = (...args: unknown[]) => {
		consoleOutput.push(args.map(String).join(' '));
	};
	console.log = (...args: unknown[]) => {
		consoleOutput.push(args.map(String).join(' '));
	};
	try {
		const app = {
			vault: {
				configDir: '.obsidian',
				on: () => ({}),
				modify: async (...args: unknown[]) => {
					vaultWrites.push(args);
				},
				create: async (...args: unknown[]) => {
					vaultWrites.push(args);
				},
			},
			workspace: {},
			loadLocalStorage: (key: string) =>
				local.has(key) ? local.get(key) : null,
			saveLocalStorage: (key: string, data: unknown) => {
				if (data === null) {
					local.delete(key);
				} else {
					local.set(key, data);
				}
			},
		};
		const plugin = new NoteSharePlugin(app as never, {} as never);
		plugin.loadData = async () => null;
		plugin.saveData = async (data: unknown) => {
			dataWrites.push(JSON.parse(JSON.stringify(data)));
		};
		await plugin.onload();

		const identityProbe = joins.find((entry) =>
			entry.roomId.startsWith('identity-probe:'),
		);
		assert.ok(identityProbe);
		assert.equal('turnConfig' in identityProbe.config, false);

		const saved = await plugin.saveTurnSettings({
			urls: 'turn:relay.example.com:3478, turns:relay.example.com:5349?transport=tcp',
			username: 'user',
			credential: SECRET,
		});
		assert.equal(saved.ok, true);
		const active = plugin.getTurnConfig();
		assert.ok(active);
		assert.deepEqual(local.get(TURN_STORAGE_KEY), active);

		const invalid = await plugin.saveTurnSettings({
			urls: 'http://not-turn.example.com',
			username: 'user',
			credential: SECRET,
		});
		assert.equal(invalid.ok, false);
		assert.deepEqual(plugin.getTurnConfig(), active);
		assert.deepEqual(local.get(TURN_STORAGE_KEY), active);

		const partial = await plugin.saveTurnSettings({
			urls: 'turn:relay.example.com:3478',
			username: 'user',
			credential: '',
		});
		assert.equal(partial.ok, false);
		assert.deepEqual(plugin.getTurnConfig(), active);
		assert.ok(!JSON.stringify(partial).includes(SECRET));

		const persisted = JSON.stringify({
			dataWrites,
			localStorage: Array.from(local.values()),
			vaultWrites,
			notices,
			consoleOutput,
		});
		assert.ok(!JSON.stringify(dataWrites).includes(SECRET));
		assert.ok(!JSON.stringify(vaultWrites).includes(SECRET));
		assert.ok(!JSON.stringify(notices).includes(SECRET));
		assert.ok(!consoleOutput.join('\n').includes(SECRET));
		assert.ok(persisted.length > 0);

		await plugin.clearTurnSettings();
		assert.equal(plugin.getTurnConfig(), null);
		assert.equal(local.has(TURN_STORAGE_KEY), false);
	} finally {
		console.error = originalError;
		console.warn = originalWarn;
		console.log = originalLog;
	}
});

test('TURN test detects relay candidate and never exposes credentials', async () => {
	let capturedConfig: RTCConfiguration | undefined;
	let closed = false;
	const fakePc = {
		iceGatheringState: 'new',
		onicecandidate: null as ((event: { candidate: unknown }) => void) | null,
		onicecandidateerror: null as ((event: unknown) => void) | null,
		onicegatheringstatechange: null as (() => void) | null,
		createDataChannel: () => ({}),
		createOffer: async () => ({ type: 'offer', sdp: 'v=0' }),
		setLocalDescription: async () => {
			queueMicrotask(() => {
				fakePc.onicecandidate?.({
					candidate: {
						type: 'relay',
						protocol: 'udp',
						candidate: 'candidate:1 1 udp 1 203.0.113.1 5000 typ relay',
					},
				});
			});
		},
		close: () => {
			closed = true;
		},
	};
	const result = await testTurnConnection(
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
		{
			timeoutMs: 1000,
			createPeerConnection: (configuration) => {
				capturedConfig = configuration;
				return fakePc as never;
			},
		},
	);
	assert.equal(result.ok, true);
	assert.equal(result.reason, 'success');
	assert.equal(result.relayProtocol, 'udp');
	assert.ok(!JSON.stringify(result).includes(SECRET));
	assert.equal(closed, true);
	assert.deepEqual(capturedConfig?.iceServers, [
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
	]);
});

test('TURN test reports ICE errors when no relay candidate is gathered', async () => {
	const fakePc = {
		iceGatheringState: 'new',
		onicecandidate: null as ((event: { candidate: unknown }) => void) | null,
		onicecandidateerror: null as ((event: unknown) => void) | null,
		onicegatheringstatechange: null as (() => void) | null,
		createDataChannel: () => ({}),
		createOffer: async () => ({ type: 'offer', sdp: 'v=0' }),
		setLocalDescription: async () => {
			queueMicrotask(() => {
				fakePc.onicecandidateerror?.({
					url: 'turn:relay.example.com:3478?transport=udp',
					errorCode: 401,
					errorText: 'Unauthorized',
				});
				fakePc.iceGatheringState = 'complete';
				fakePc.onicegatheringstatechange?.();
			});
		},
		close: () => undefined,
	};
	const result = await testTurnConnection(
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
		{
			timeoutMs: 1000,
			createPeerConnection: () => fakePc as never,
		},
	);
	assert.equal(result.ok, false);
	assert.equal(result.reason, 'no-relay-candidate');
	assert.match(result.message, /401/);
	assert.match(result.message, /Unauthorized/);
	assert.ok(!JSON.stringify(result).includes(SECRET));
});

test('pairing room includes configured turnConfig and omits it when unset', async () => {
	const makeService = (turnConfig: unknown) =>
		new PairingService({
			sidecar: {
				upsertPairedDevice: async () => undefined,
			} as never,
			localUserId: 'local-user',
			getDisplayName: () => 'Test device',
			getTurnConfig: () => turnConfig as never,
			onStatus: () => undefined,
		});

	const config = {
		urls: ['turn:relay.example.com:3478'],
		username: 'user',
		credential: SECRET,
	};
	const withTurn = makeService(config);
	await withTurn.startPairing();
	const joinedWithTurn = joins.find((entry) =>
		entry.roomId.startsWith('pairing:'),
	);
	assert.ok(joinedWithTurn);
	assert.deepEqual(joinedWithTurn.config.turnConfig, [
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
	]);
	withTurn.cancel(false);

	resetJoins();
	const withoutTurn = makeService(null);
	await withoutTurn.startPairing();
	const joinedWithoutTurn = joins.find((entry) =>
		entry.roomId.startsWith('pairing:'),
	);
	assert.ok(joinedWithoutTurn);
	assert.equal('turnConfig' in joinedWithoutTurn.config, false);
	withoutTurn.cancel(false);
});

test('sync rooms use turnConfig, restart with updated config, and identity probe stays direct', async () => {
	let currentConfig: {
		urls: string[];
		username: string;
		credential: string;
	} | null = {
		urls: ['turn:relay.example.com:3478'],
		username: 'user',
		credential: SECRET,
	};
	const device = {
		userId: 'peer-user',
		nickname: 'Peer',
		pairRoomId: 'pair-room',
		pairRoomPassword: 'pair-password',
		pairedAt: 1,
	};
	const sidecar = {
		listShares: () => [],
		listPendingShares: () => [],
		listPairedDevices: () => [device],
		getPairedDevice: (userId: string) =>
			userId === device.userId ? device : undefined,
	};
	const manager = new RoomManager({
		sidecar: sidecar as never,
		getTurnConfig: () => currentConfig,
		getDoc: () => undefined,
		getSharePath: () => undefined,
		isTrustedForShare: () => false,
		onShareDescriptor: () => undefined,
		onRemoteUpdate: () => undefined,
		logError: () => undefined,
	});
	manager.reconcile();
	const first = joins.find((entry) => entry.roomId === 'pair-room');
	assert.ok(first);
	assert.deepEqual(first.config.turnConfig, [
		{
			urls: ['turn:relay.example.com:3478'],
			username: 'user',
			credential: SECRET,
		},
	]);
	assert.equal('rtcConfig' in first.config, false);

	currentConfig = null;
	await manager.restartSessions();
	assert.equal(first.left, true);
	const rejoined = joins.filter((entry) => entry.roomId === 'pair-room');
	assert.equal(rejoined.length, 2);
	assert.equal('turnConfig' in rejoined[1]!.config, false);
	await manager.shutdown();

	resetJoins();
	const userId = await resolveLocalUserId();
	assert.equal(userId, 'local-test-user');
	const probe = joins.find((entry) =>
		entry.roomId.startsWith('identity-probe:'),
	);
	assert.ok(probe);
	assert.equal('turnConfig' in probe.config, false);
	assert.equal(probe.left, true);
});
