import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {Logger} from '../../../src/api.js';
import {commandError} from './deps/core.js';
import {loadProjects} from './deps/project.js';
import {resolvePolicy} from './deps/rules.js';
import type {Launch, Spawned} from './monitors.js';
import {bwrapArgs, sandboxProblem, scriptEnv} from './sandbox.js';

/**
 * A script runs in bubblewrap with what the rules module lets a chat touch, read when it starts. What a chat would have
 * to ask for is closed: a script in the background has nobody to ask. Without a working sandbox nothing runs.
 */
export function createLauncher(deps: {dataDir: string; projectDir: string; log: Logger}) {
	return async (script: string, net: boolean): Promise<Launch> => {
		const problem = sandboxProblem(process.env['PATH']);
		if (problem !== undefined) throw commandError('failed', `The monitor's sandbox cannot start: ${problem}`);
		const projects = await loadProjects(deps.dataDir);
		const policy = await resolvePolicy({provider: 'monitor', dataDir: deps.dataDir, projectDir: deps.projectDir, ...(projects && {projects})});
		if (policy.truncated) deps.log.warn('rules expansion truncated');
		const tmp = tmpdir();
		const mounts = bwrapArgs({
			cwd: deps.projectDir,
			dataRoot: path.dirname(deps.dataDir),
			tmp,
			writable: policy.writable,
			readOnly: [...policy.readOnly, ...policy.askWrite],
			deny: [...policy.deny, ...policy.askRead],
			net,
		});
		return () =>
			spawn('bwrap', [...mounts, '--', '/bin/sh', '-c', script], {
				cwd: deps.projectDir,
				env: scriptEnv(process.env, tmp),
				detached: true,
				stdio: ['ignore', 'pipe', 'pipe'],
			}) as Spawned;
	};
}
