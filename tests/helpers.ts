import {spawn} from 'node:child_process';
import type {CommandContext} from '../../../src/api.js';
import type {ChatEvent, CurrentChat} from '../src/deps/chat.js';
import type {Launch, Sink, Spawned} from '../src/monitors.js';

/** The script without the sandbox: what the manager does with a process does not depend on it. */
export const plain = (script: string): Launch => () => spawn('/bin/sh', ['-c', script], {detached: true, stdio: ['ignore', 'pipe', 'pipe']}) as Spawned;

export const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export async function until(check: () => boolean, ms = 5000): Promise<void> {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error('Timed out waiting');
		await sleep(10);
	}
}

export function fakeSink() {
	const got: string[] = [];
	let ready: (() => void) | undefined;
	let closed: (() => void) | undefined;
	const state = {open: true, got, wake: () => ready?.(), close: () => closed?.(), undone: 0};
	const sink: Sink = {
		push: t => state.open && got.push(t) > 0,
		onReady: cb => ((ready = cb), () => void state.undone++),
		onClosed: cb => ((closed = cb), () => void state.undone++),
	};
	return {state, sink};
}

export function fakeChat(over: {admit?: () => void; steer?: boolean; opened?: boolean; profile?: boolean} = {}) {
	const sent: string[] = [];
	const steered: string[] = [];
	const subs = new Set<(e: ChatEvent) => void>();
	const session = {
		state: 'idle' as 'idle' | 'running' | 'closed',
		pendingPermissions: [] as unknown[],
		send: (t: string) => {
			if (session.state !== 'idle') throw new Error('A request is already running');
			sent.push(t);
		},
		...(over.steer !== false && {steer: (t: string) => void steered.push(t)}),
		subscribe: (cb: (e: ChatEvent) => void) => (subs.add(cb), () => void subs.delete(cb)),
	};
	const chat = {
		providerId: 'fake',
		origin: 'user',
		session,
		...(over.opened !== false && {opened: {admitSend: () => over.admit?.()}}),
		...(over.profile && {profile: {id: 'clan'}}),
	} as unknown as CurrentChat;
	return {chat, session, sent, steered, emit: (e: ChatEvent) => [...subs].forEach(cb => cb(e)), subs};
}

export function fakeCtx(over: Partial<CommandContext> = {}) {
	const out: string[] = [];
	const ctx: CommandContext = {print: t => void out.push(t), clear() {}, exit() {}, ...over};
	return {ctx, out};
}
