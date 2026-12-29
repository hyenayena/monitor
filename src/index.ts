import type {ModulePlugin, PluginHost} from '../../../src/api.js';
import {createMonitorCommand} from './commands.js';
import {bindToChat, currentChat, followUps, postToChat} from './deps/chat.js';
import {createLauncher} from './launch.js';
import {noopLog} from './deps/host.js';
import {Monitors} from './monitors.js';
import {chatTarget, followUpSink} from './sink.js';

// yena's root: where chats start and the first root of the rules. The module's own place does not tell it: an installed
// module lies in yena's data folder, which scripts do not see.
export const projectDirOf = (host: Pick<PluginHost, 'build'>): string => host.build?.root?.path ?? process.cwd();

const plugin: ModulePlugin = host => {
	const log = host.log ?? noopLog;
	// Its events go to the chat that starts it, so the line must know the chat.
	bindToChat('monitor start');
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
			target: ctx => {
				const own = followUps(ctx);
				if (own) return followUpSink(own);
				const chat = currentChat();
				return {...chatTarget(chat, text => postToChat({owner: 'monitor', text}), log), ...(chat?.opened && {scrub: chat.opened.scrub})};
			},
		}),
	];
};

export default plugin;
