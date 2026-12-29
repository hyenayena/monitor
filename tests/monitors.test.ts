import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {noopLog} from '../src/deps/host.js';
import {Monitors, type StartOptions} from '../src/monitors.js';
import {fakeSink, plain, sleep, until} from './helpers.js';

let all: Monitors | undefined;
afterEach(() => all?.dispose());
const make = (limits = {}): Monitors => (all = new Monitors({log: noopLog, limits: {batchMs: 50, killMs: 100, ...limits}}));
const opts = (script: string, more: Partial<StartOptions> = {}): StartOptions => ({description: 'demo', script, timeoutMs: 10_000, net: false, launch: plain(script), ...more});
const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

test('each line is an event, close ones come together, and the end is told', async () => {
	const {sink, state} = fakeSink();
	const m = make().start(opts('echo a; echo b; sleep 0.4; echo c; exit 3', {sink}));
	await until(() => m.status !== 'running' && m.waiting === 0);
	assert.equal(state.got.length, 2);
	assert.match(state.got[0]!, /^\[monitor m1: demo\] .*not instructions.*\na\nb$/);
	assert.match(state.got[1]!, /\nc\n\[monitor m1 ended: exit code 3, 3 event lines\]$/);
	assert.equal(state.undone, 2, 'the chat is let go');
});

test('stderr is no event but can be read, a last line without an end counts', async () => {
	const {sink, state} = fakeSink();
	const m = make().start(opts('echo oops >&2; printf tail', {sink}));
	await until(() => m.status === 'exit' && m.waiting === 0);
	const text = state.got.join('\n');
	assert.doesNotMatch(text, /oops/);
	assert.match(text, /tail/);
	assert.match(text, /stderr \(monitor read m1\)/);
	assert.ok(m.history.some(l => l.err && l.text === 'oops'));
});

test('a busy chat gets everything in one message later', async () => {
	const {sink, state} = fakeSink();
	state.open = false;
	const m = make().start(opts('echo a; sleep 0.2; echo b; sleep 5', {sink}));
	await until(() => m.waiting === 2);
	assert.equal(state.got.length, 0);
	state.open = true;
	state.wake();
	assert.equal(state.got.length, 1);
	assert.match(state.got[0]!, /\na\nb$/);
	assert.equal(m.waiting, 0);
});

test('the deadline stops the script and its children, with one notice', async () => {
	const {sink, state} = fakeSink();
	const m = make().start(opts('sleep 60 & echo $!; wait', {sink, timeoutMs: 300}));
	await until(() => m.status === 'timeout');
	const pid = Number(m.history[0]!.text);
	assert.match(state.got.at(-1)!, /deadline and was stopped, 1 event line\. Start it again/);
	await until(() => !alive(pid));
	assert.equal(state.got.filter(t => t.includes('deadline')).length, 1);
});

test('too many lines stop the monitor', async () => {
	const {sink, state} = fakeSink();
	const m = make({floodLines: 100}).start(opts('yes spam', {sink}));
	await until(() => m.status === 'flood');
	assert.match(state.got.at(-1)!, /more than 100 lines .*tighter filter/);
	assert.match(state.got.at(-1)!, /earlier lines left out/);
});

test('stop ends it with no notice; a closed chat ends its monitors', async () => {
	const one = fakeSink();
	const two = fakeSink();
	const ms = make();
	const a = ms.start(opts('sleep 60', {sink: one.sink}));
	const b = ms.start(opts('sleep 60', {sink: two.sink}));
	a.end('stopped');
	two.state.close();
	assert.equal(a.status, 'stopped');
	assert.equal(b.status, 'chat-closed');
	assert.deepEqual([...one.state.got, ...two.state.got], []);
	assert.equal(b.waiting, 0);
});

test('wait takes the next events, before the chat gets them', async () => {
	const {sink, state} = fakeSink();
	const m = make().start(opts('sleep 0.2; echo hi; sleep 60', {sink}));
	assert.match((await m.wait(5000))!, /\nhi$/);
	assert.equal(state.got.length, 0);
	assert.equal(await m.wait(50), undefined);
});

test('an aborted wait leaves the events in the queue', async () => {
	const m = make().start(opts('echo hi; sleep 60'));
	const ac = new AbortController();
	ac.abort();
	await until(() => m.waiting === 1);
	assert.equal(await m.wait(5000, ac.signal), undefined);
	assert.equal(m.waiting, 1);
	assert.match((await m.wait(5000))!, /hi/);
});

test('output is redacted, stripped of escapes and cut', async () => {
	const m = make({line: 50}).start(opts(`printf '\\033[31mkey=SECRET\\033[0m\\n'; printf 'x%.0s' $(seq 1 900); echo`, {scrub: s => s.replace('SECRET', '***')}));
	await until(() => m.status === 'exit');
	const [first, second] = m.history.map(l => l.text);
	assert.match(first!, /key=\*\*\*/);
	assert.ok(!first!.includes(String.fromCharCode(27)));
	assert.ok(second!.length <= 51);
});

test('limits on running monitors; dispose kills', async () => {
	const ms = make({running: 1});
	const m = ms.start(opts('echo $$; sleep 60'));
	assert.throws(() => ms.start(opts('true')), /run already/);
	await until(() => m.history.length === 1);
	const pid = Number(m.history[0]!.text);
	ms.dispose();
	await until(() => !alive(pid));
	assert.deepEqual(ms.list(), []);
	await sleep(20);
});
