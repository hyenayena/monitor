import type {Logger} from '../../../src/api.js';
import type {CurrentChat, FollowUpTarget} from './deps/chat.js';
import type {Sink} from './monitors.js';

export type Post = (text: string) => Promise<unknown>;
export type Target = {sink: Sink} | {refused: string};

const RETRY_MS = 2000;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * The way into a chat in yena's service: events are its follow-ups, a message type of their own. The chat module starts
 * only so many turns with them after the user's last message; what does not go in stays here (`monitor wait`).
 */
export function followUpSink(target: FollowUpTarget): Target & {scrub?: (s: string) => string} {
	if ('refused' in target) return target;
	const {channel} = target;
	return {
		sink: {
			push: (_text, {id, description, status, lines}) => channel.push({from: `monitor ${id}`, title: description, status, text: lines}),
			onReady: channel.onReady,
			onClosed: channel.onClosed,
		},
		scrub: channel.scrub,
	};
}

/**
 * The way into the chat a monitor was started from. The monitor stays with that chat, whichever one is current later.
 * The provider decides whether it takes messages from modules (`admitSend`), when the monitor starts and at every event.
 */
export function chatTarget(chat: CurrentChat | undefined, post: Post, log: Logger): Target {
	if (!chat || chat.session.state === 'closed') return {refused: 'no chat is open'};
	if (chat.profile) return {refused: 'a module chat takes messages only from the user'};
	const {session, opened} = chat;
	const admit = (): void => {
		if (opened) opened.admitSend('module');
	};
	try {
		admit();
	} catch (err) {
		return {refused: messageOf(err)};
	}
	const ready = new Set<() => void>();
	const wake = (): void => {
		for (const cb of [...ready]) cb();
	};
	let retry: NodeJS.Timeout | undefined;
	const later = (): false => {
		retry ??= setTimeout(() => {
			retry = undefined;
			wake();
		}, RETRY_MS);
		retry.unref();
		return false;
	};
	return {
		sink: {
			push(text) {
				if (session.state === 'closed') return false;
				try {
					admit();
					if (!opened) {
						// The chat runs in this window: its own queue takes the message, also while it answers.
						post(text).catch(err => log.warn('monitor event refused', {reason: messageOf(err)}));
						return true;
					}
					if (session.state === 'running') {
						// Between the steps of the turn, as Claude Code does; a provider without it gets the events when the turn ends.
						if (!session.steer || session.pendingPermissions.length > 0) return later();
						session.steer(text);
					} else session.send(text);
					return true;
				} catch (err) {
					log.debug('monitor event waits', {reason: messageOf(err)});
					return later();
				}
			},
			onReady(cb) {
				ready.add(cb);
				return () => {
					ready.delete(cb);
					if (ready.size === 0) {
						clearTimeout(retry);
						retry = undefined;
					}
				};
			},
			onClosed(cb) {
				return session.subscribe(e => {
					if (e.type === 'state' && e.state === 'closed') cb();
				});
			},
		},
	};
}
