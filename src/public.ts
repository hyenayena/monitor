import type {Logger} from '../../../src/api.js';
import {createLauncher} from './launch.js';

const OUTPUT_MAX = 64 * 1024;

const quote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/** Runs a script to its end in the sandbox monitors use, offline, and gives back the end of what it printed. */
export function scriptRunner(deps: {dataDir: string; projectDir: string; log: Logger}) {
	const launch = createLauncher(deps);
	return async (script: string, o: {cwd: string; timeoutMs: number; signal?: AbortSignal}): Promise<{code: number; output: string}> => {
		const child = (await launch(`cd ${quote(o.cwd)} || exit 126\n${script}`, false))();
		let output = '';
		const take = (b: Buffer): void => {
			output = (output + b.toString('utf8')).slice(-OUTPUT_MAX);
		};
		child.stdout.on('data', take);
		child.stderr.on('data', take);
		return new Promise((resolve, reject) => {
			let why: string | undefined;
			const kill = (reason: string): void => {
				why ??= reason;
				try {
					if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
				} catch {
					// quiet: the process is gone
				}
			};
			const timer = setTimeout(() => kill(`it took longer than ${Math.round(o.timeoutMs / 1000)} s`), o.timeoutMs);
			const abort = (): void => kill('it was stopped');
			o.signal?.addEventListener('abort', abort, {once: true});
			if (o.signal?.aborted) abort();
			const over = (): void => {
				clearTimeout(timer);
				o.signal?.removeEventListener('abort', abort);
			};
			child.on('error', err => {
				over();
				reject(err);
			});
			child.on('close', code => {
				over();
				resolve(why === undefined ? {code: code ?? 1, output} : {code: 124, output: `${output}\n(${why})`});
			});
		});
	};
}
