import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {scriptRunner} from '../src/public.js';
import {sandboxProblem} from '../src/sandbox.js';

const problem = sandboxProblem(process.env['PATH']);

test('a script runs to its end: its code, the end of its output, its folder, and what stops it', {skip: problem}, async () => {
	// Not under /tmp: the sandbox has a /tmp of its own.
	const root = realpathSync(mkdtempSync(path.join(process.cwd(), '.script-test-')));
	try {
		const cwd = path.join(root, "it's here");
		mkdirSync(cwd);
		mkdirSync(path.join(root, 'data', 'monitor'), {recursive: true});
		const log = {debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined} as never;
		const run = scriptRunner({dataDir: path.join(root, 'data', 'monitor'), projectDir: root, log});
		assert.deepEqual(await run('pwd; echo bad >&2; exit 3', {cwd, timeoutMs: 10_000}), {code: 3, output: `${cwd}\nbad\n`});
		const late = await run('echo first; sleep 30', {cwd, timeoutMs: 700});
		assert.equal(late.code, 124);
		assert.match(late.output, /first\n\n\(it took longer/);
		const stop = new AbortController();
		stop.abort();
		assert.match((await run('sleep 30', {cwd, timeoutMs: 10_000, signal: stop.signal})).output, /it was stopped/);
		assert.equal((await run('echo x > new', {cwd, timeoutMs: 10_000})).code !== 0, true, 'only isolated projects are writable');
	} finally {
		rmSync(root, {recursive: true, force: true});
	}
});
