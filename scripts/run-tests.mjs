import { build } from 'esbuild';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const outdir = await mkdtemp(path.join(tmpdir(), 'note-share-ptp-tests-'));
const stubDir = path.resolve('tests/stubs');
const testFiles = (await readdir('tests'))
	.filter((name) => name.endsWith('.test.ts'))
	.sort();
const outputs = [];
try {
	for (const testFile of testFiles) {
		const outfile = path.join(outdir, `${path.basename(testFile, '.ts')}.mjs`);
		await build({
			entryPoints: [path.join('tests', testFile)],
			bundle: true,
			platform: 'node',
			format: 'esm',
			target: 'node20',
			outfile,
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
		outputs.push(outfile);
	}
	const result = spawnSync(
		process.execPath,
		['--test', ...outputs],
		{ stdio: 'inherit' },
	);
	process.exitCode = result.status ?? 1;
} finally {
	await rm(outdir, { recursive: true, force: true });
}
