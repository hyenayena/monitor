import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ModulePlugin} from '../../../src/api.js';
import {createMonitorCommand} from './commands.js';
import {currentChat, postToChat} from './deps/chat.js';
import {createLauncher} from './launch.js';
import {noopLog} from './log.js';
import {Monitors} from './monitors.js';
import {chatTarget} from './sink.js';

// yena's checkout: where chats start and the first root of the rules.
const PROJECT_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)), '..', '..');

const plugin: ModulePlugin = host => {
	const log = host.log ?? noopLog;
	const monitors = new Monitors({log});
	const onExit = (): void => monitors.dispose();
	process.on('exit', onExit);
	host.onDispose?.(() => {
		process.off('exit', onExit);
		monitors.dispose();
	});
	return [
		createMonitorCommand({
			monitors,
			log,
			launcher: createLauncher({dataDir: host.dataDir, projectDir: PROJECT_DIR, log}),
			target: () => chatTarget(currentChat(), text => postToChat({owner: 'monitor', text}), log),
			scrub: () => currentChat()?.opened?.scrub,
		}),
	];
};

export default plugin;
