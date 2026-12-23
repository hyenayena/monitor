import assert from 'node:assert/strict';
import {test} from 'node:test';
import {noopLog} from '../src/log.js';
import {chatTarget} from '../src/sink.js';
import {fakeChat} from './helpers.js';

const target = (f: ReturnType<typeof fakeChat>, post: (t: string) => Promise<unknown> = async () => 'sent') => chatTarget(f.chat, post, noopLog);
const sinkOf = (f: ReturnType<typeof fakeChat>, post?: (t: string) => Promise<unknown>) => {
	const t = target(f, post);
	assert.ok('sink' in t);
	return t.sink;
};

test('an idle chat gets a message, a working one between its steps', () => {
	const f = fakeChat();
	const sink = sinkOf(f);
	assert.equal(sink.push('one'), true);
	f.session.state = 'running';
	assert.equal(sink.push('two'), true);
	assert.deepEqual([f.sent, f.steered], [['one'], ['two']]);
});

test('a working chat that cannot be steered, or waits for the user, gets it later', () => {
	for (const f of [fakeChat({steer: false}), fakeChat()]) {
		f.session.state = 'running';
		f.session.pendingPermissions = [{}];
		const sink = sinkOf(f);
		assert.equal(sink.push('x'), false);
		assert.deepEqual([f.sent, f.steered], [[], []]);
		sink.onReady(() => {})();
	}
});

test('refused where the provider takes no module messages, at the start and later', () => {
	const never = fakeChat({admit: () => { throw new Error('API key only'); }});
	assert.deepEqual(target(never), {refused: 'API key only'});
	let ok = true;
	const f = fakeChat({admit: () => { if (!ok) throw new Error('no'); }});
	const sink = sinkOf(f);
	ok = false;
	assert.equal(sink.push('x'), false);
	assert.deepEqual(f.sent, []);
	sink.onReady(() => {})();
});

test('no chat, a closed one and a module chat are refused', () => {
	assert.deepEqual(chatTarget(undefined, async () => 'sent', noopLog), {refused: 'no chat is open'});
	const closed = fakeChat();
	closed.session.state = 'closed';
	assert.ok('refused' in target(closed));
	assert.ok('refused' in target(fakeChat({profile: true})));
});

test('a chat in the window goes through chat\'s own queue', () => {
	const f = fakeChat({opened: false});
	const posted: string[] = [];
	assert.equal(sinkOf(f, async t => posted.push(t)).push('x'), true);
	assert.deepEqual([posted, f.sent], [['x'], []]);
});

test('a closed chat is told once', () => {
	const f = fakeChat();
	let closed = 0;
	const undo = sinkOf(f).onClosed(() => closed++);
	f.emit({type: 'state', state: 'idle'});
	f.emit({type: 'state', state: 'closed'});
	assert.equal(closed, 1);
	undo();
	assert.equal(f.subs.size, 0);
});
