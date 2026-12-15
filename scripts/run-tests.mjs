import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const outdir = await mkdtemp(path.join(tmpdir(), 'note-share-ptp-tests-'));
const stubDir = path.resolve('tests/stubs');
try {
	await build({
		entryPoints: ['tests/turn-config.test.ts'],
		bundle: true,
		platform: 'node',
		format: 'esm',
		target: 'node20',
		outfile: path.join(outdir, 'turn-config.test.mjs'),
		plugins: [
			{
				name: 'test-stubs',
				setup(builder) {
					builder.onResolve({ filter: /^(obsidian|trystero)$/ }, (args) => ({
						path: path.join(stubDir, `${args.path}.ts`),
					}));
				},
			},
		],
	});
	const result = spawnSync(
		process.execPath,
		['--test', path.join(outdir, 'turn-config.test.mjs')],
		{ stdio: 'inherit' },
	);
	process.exitCode = result.status ?? 1;
} finally {
	await rm(outdir, { recursive: true, force: true });
}
