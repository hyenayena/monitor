import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {PluginHost} from '../../../src/api.js';
import plugin, {projectDirOf} from '../src/index.js';
import {createLauncher} from '../src/launch.js';
import {noopLog} from '../src/deps/host.js';
import {Monitors} from '../src/monitors.js';
import {sandboxProblem} from '../src/sandbox.js';
import {until} from './helpers.js';

test('the plugin gives one command and takes its exit hook back on a reload', async () => {
	const before = process.listenerCount('exit');
	const undo: (() => void | Promise<void>)[] = [];
	const host = {dataDir: '/nowhere/monitor', events: {emit() {}, on: () => () => {}}, log: noopLog, onDispose: (f: () => void) => void undo.push(f)} as PluginHost;
	const commands = await plugin(host);
	assert.deepEqual(commands.map(c => c.name), ['monitor']);
	for (const f of undo) await f();
	assert.equal(process.listenerCount('exit'), before);
});

test('scripts start in yena\'s root, wherever the module is installed', () => {
	assert.equal(projectDirOf({build: {version: '1', modules: [], root: {mode: 'image', path: '/app'}}}), '/app');
	assert.equal(projectDirOf({}), process.cwd());
});

const problem = sandboxProblem(process.env['PATH']);

test('no sandbox, no script', {skip: problem === undefined}, async () => {
	await assert.rejects(createLauncher({dataDir: '/nowhere/monitor', projectDir: process.cwd(), log: noopLog})('true', false), /sandbox cannot start/);
});

test('a script runs with the rules module\'s real policy', {skip: problem}, async () => {
	const data = mkdtempSync(path.join(tmpdir(), 'yena-monitor-data-'));
	try {
		const launch = await createLauncher({dataDir: path.join(data, 'monitor'), projectDir: path.resolve(process.cwd(), '..', '..'), log: noopLog})('pwd; echo done', false);
		const child = launch();
		let out = '';
		child.stdout.on('data', b => (out += b));
		child.stderr.on('data', b => (out += b));
		const code = await new Promise(r => child.on('close', r));
		assert.equal(code, 0, out);
		assert.match(out, /done/);
	} finally {
		rmSync(data, {recursive: true, force: true});
	}
});

test('the deadline ends a sandboxed script too', {skip: problem}, async () => {
	const data = mkdtempSync(path.join(tmpdir(), 'yena-monitor-data-'));
	const monitors = new Monitors({log: noopLog, limits: {killMs: 100}});
	try {
		const launch = await createLauncher({dataDir: path.join(data, 'monitor'), projectDir: path.resolve(process.cwd(), '..', '..'), log: noopLog})('trap "" TERM; while true; do echo tick; sleep 0.3; done', false);
		let child: ReturnType<typeof launch> | undefined;
		const m = monitors.start({description: 'w', script: 's', timeoutMs: 700, net: false, launch: () => (child = launch())});
		await until(() => m.status === 'timeout');
		assert.ok(m.events > 0);
		await until(() => child!.exitCode !== null || child!.signalCode !== null);
		await until(() => child!.stdout.destroyed);
	} finally {
		monitors.dispose();
		rmSync(data, {recursive: true, force: true});
	}
});
