import type {ModulePlugin, PluginHost} from '../../../src/api.js';
import {createMonitorCommand} from './commands.js';
import {currentChat, postToChat} from './deps/chat.js';
import {createLauncher} from './launch.js';
import {noopLog} from './log.js';
import {Monitors} from './monitors.js';
import {chatTarget} from './sink.js';

// yena's root: where chats start and the first root of the rules. The module's own place does not tell it: an installed
// module lies in yena's data folder, which scripts do not see.
export const projectDirOf = (host: Pick<PluginHost, 'build'>): string => host.build?.root?.path ?? process.cwd();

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
			launcher: createLauncher({dataDir: host.dataDir, projectDir: projectDirOf(host), log}),
			target: () => chatTarget(currentChat(), text => postToChat({owner: 'monitor', text}), log),
			scrub: () => currentChat()?.opened?.scrub,
		}),
	];
};

export default plugin;
