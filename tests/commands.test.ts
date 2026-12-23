import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {checkCommandDocs} from '../src/deps/core.js';
import {createMonitorCommand, parseTime} from '../src/commands.js';
import {noopLog} from '../src/log.js';
import {Monitors} from '../src/monitors.js';
import type {Target} from '../src/sink.js';
import {fakeCtx, fakeSink, plain, until} from './helpers.js';

let monitors: Monitors;
afterEach(() => monitors.dispose());

function setup(target: Target = {refused: 'API key only'}) {
	monitors = new Monitors({log: noopLog, limits: {batchMs: 20}});
	const launched: {script: string; net: boolean}[] = [];
	const cmd = createMonitorCommand({
		monitors,
		log: noopLog,
		launcher: async (script, net) => (launched.push({script, net}), plain(script)),
		target: () => target,
		scrub: () => undefined,
	});
	return {cmd, launched};
}

test('the docs are complete; starting asks, the rest is safe', () => {
	const {cmd} = setup();
	assert.deepEqual(checkCommandDocs(cmd), []);
	assert.equal(cmd.service, true);
	assert.deepEqual(cmd.subcommands!.map(s => [s.name, s.agent]), [['start', 'confirm'], ['list', 'safe'], ['read', 'safe'], ['wait', 'safe'], ['stop', 'safe']]);
});

test('start, wait, read, list, stop', async () => {
	const {cmd} = setup();
	const {ctx, out} = fakeCtx({caller: 'yena'});
	await cmd.run(['start', 'my watch', 'echo hello; sleep 60', '--timeout', '2m'], ctx);
	assert.match(out.join('\n'), /Monitor m1 started: my watch \(until 2m from now, no network\)/);
	assert.match(out.join('\n'), /API key only.*monitor wait m1/);
	out.length = 0;
	await cmd.run(['wait', 'm1'], ctx);
	assert.match(out.join('\n'), /\nhello$/);
	await cmd.run(['read', 'm1'], ctx);
	assert.match(out.at(-1)!, /^1: hello$/);
	await cmd.run(['list'], ctx);
	assert.match(out.at(-2)!, /m1 {2}my watch {2}\(running/);
	await cmd.run(['stop', 'm1'], ctx);
	assert.equal(monitors.get('m1')!.status, 'stopped');
	await cmd.run(['stop', 'm1'], ctx);
	assert.match(out.at(-1)!, /over already/);
});

test('events go to the chat by themselves when it takes them', async () => {
	const {sink, state} = fakeSink();
	const {cmd} = setup({sink});
	const {ctx, out} = fakeCtx({caller: 'yena'});
	await cmd.run(['start', 'w', 'echo hello'], ctx);
	assert.match(out.join('\n'), /comes to this chat as an event/);
	await until(() => state.got.length > 0);
	assert.match(state.got.join('\n'), /hello/);
});

test('an assistant gets the network only with the user\'s yes; the user is not asked', async () => {
	const {cmd, launched} = setup();
	await assert.rejects(async () => cmd.run(['start', 'w', 'true', '--net'], fakeCtx({caller: 'yena'}).ctx), /not allowed/);
	await assert.rejects(async () => cmd.run(['start', 'w', 'true', '--net'], fakeCtx({caller: 'yena', confirm: async () => false}).ctx), /not allowed/);
	assert.equal(launched.length, 0);
	await cmd.run(['start', 'w', 'true', '--net'], fakeCtx({caller: 'yena', confirm: async () => true}).ctx);
	await cmd.run(['start', 'w', 'true', '--net'], fakeCtx().ctx);
	assert.deepEqual(launched.map(l => l.net), [true, true]);
});

test('wrong input is refused before anything runs', async () => {
	const {cmd, launched} = setup();
	const {ctx} = fakeCtx();
	for (const args of [['start'], ['start', 'only one'], ['start', 'a', 'b', 'c'], ['start', ' ', 'true'], ['start', 'a', ' '], ['start', 'a', 'b', '--timeout', '31m'], ['start', 'a', 'b', '--timeout'], ['start', 'a', 'b', '--what'], ['wait'], ['read', 'm9'], ['nope']]) {
		await assert.rejects(async () => cmd.run(args, ctx), Error, args.join(' '));
	}
	assert.equal(launched.length, 0);
});

test('times', () => {
	assert.deepEqual(['5', '90s', '10m', '1500ms'].map(t => parseTime(t, 't', 1_800_000)), [5000, 90_000, 600_000, 1500]);
	for (const bad of ['0', '10ms', '1h', '-5', 'x', '']) assert.throws(() => parseTime(bad, 't', 1_800_000));
});
