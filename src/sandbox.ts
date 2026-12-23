import {spawnSync} from 'node:child_process';
import {existsSync, lstatSync, realpathSync} from 'node:fs';
import path from 'node:path';

export type SandboxInput = {
	cwd: string;
	// yena's data folder (every module's): hidden as a whole.
	dataRoot: string;
	tmp: string;
	writable: readonly string[];
	readOnly: readonly string[];
	deny: readonly string[];
	net: boolean;
};

const real = (p: string): string | undefined => {
	try {
		return realpathSync(path.resolve(p));
	} catch {
		return undefined;
	}
};

const reals = (list: readonly string[]): string[] => [...new Set(list.map(real).filter((p): p is string => p !== undefined && p !== '/'))].sort();
const under = (p: string, dir: string): boolean => p === dir || p.startsWith(`${dir}/`);

/**
 * The mounts a script runs in: the root read-only, an empty /tmp and /proc (the container's holds start-up environments
 * and the service's sockets), the isolated projects writable, yena's data hidden; read-only and denied paths come last
 * so they win.
 */
export function bwrapArgs(input: SandboxInput): string[] {
	const dataRoot = real(input.dataRoot);
	const tmp = real(input.tmp) ?? path.resolve(input.tmp);
	const hidden = (p: string): boolean => under(p, tmp) || under(p, '/proc') || under(p, '/dev');
	const deny = reals(input.deny).filter(p => !hidden(p));
	const writable = reals(input.writable).filter(p => !hidden(p) && p !== dataRoot && !deny.some(d => under(p, d)));
	const inData = (p: string): boolean => dataRoot !== undefined && under(p, dataRoot);
	// Under the hidden data folder only what a writable folder brought back is there to be closed.
	const mounted = (p: string): boolean => !inData(p) || writable.some(w => inData(w) && under(p, w));
	const readOnly = reals(input.readOnly).filter(p => !hidden(p) && mounted(p));
	const bind = (p: string): string[] => ['--bind', p, p];
	const args = [
		'--ro-bind', '/', '/',
		'--dev', '/dev',
		'--tmpfs', '/proc',
		'--tmpfs', tmp,
		'--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts',
		...(input.net ? [] : ['--unshare-net']),
		'--die-with-parent', '--new-session',
		...writable.filter(p => !inData(p)).flatMap(bind),
		...(dataRoot === undefined ? [] : ['--tmpfs', dataRoot]),
		...writable.filter(inData).flatMap(bind),
		...readOnly.flatMap(p => ['--ro-bind', p, p]),
	];
	for (const d of deny) {
		if (!mounted(d)) continue;
		if (lstatSync(d).isDirectory()) args.push('--tmpfs', d, '--remount-ro', d);
		else args.push('--ro-bind', '/dev/null', d);
	}
	args.push('--chdir', input.cwd);
	return args;
}

const ENV_KEEP = ['PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ'];

/** Only what a script needs to run: the service's environment may hold keys. */
export function scriptEnv(base: NodeJS.ProcessEnv, tmp: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {HOME: tmp, TMPDIR: tmp, TERM: 'dumb', NO_COLOR: '1'};
	for (const k of ENV_KEEP) if (base[k] !== undefined) env[k] = base[k];
	return env;
}

type Run = (cmd: string, args: string[], opts: {encoding: 'utf8'; timeout: number}) => {status: number | null; stderr: string | null};

/** Why no script can run here, or undefined when it can. */
export function sandboxProblem(pathVar: string | undefined, run: Run = spawnSync, exists: (file: string) => boolean = existsSync): string | undefined {
	const dirs = (pathVar ?? '').split(path.delimiter).filter(Boolean);
	if (!dirs.some(dir => exists(path.join(dir, 'bwrap')))) return 'bubblewrap is not installed';
	const probe = ['--ro-bind', '/', '/', '--dev', '/dev', '--tmpfs', '/proc', '--unshare-user', '--unshare-pid', '--unshare-net', '--die-with-parent', '--', 'true'];
	const r = run('bwrap', probe, {encoding: 'utf8', timeout: 5000});
	if (r.status === 0) return undefined;
	const why = (r.stderr ?? '').trim().split('\n')[0]?.slice(0, 200);
	return `bubblewrap cannot start here${why ? ` (${why})` : ''}`;
}
