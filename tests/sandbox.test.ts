import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {bwrapArgs, sandboxProblem, scriptEnv, type SandboxInput} from '../src/sandbox.js';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'yena-monitor-test-')));
after(() => rmSync(root, {recursive: true, force: true}));
const at = (...p: string[]): string => path.join(root, ...p);
for (const d of ['tmp', 'data/account', 'data/md/projects/app', 'work/app/closed', 'work/other']) mkdirSync(at(d), {recursive: true});
for (const f of ['tmp/secret', 'data/account/vault', 'data/md/projects/app/doc', 'work/app/.env', 'work/app/fixed', 'work/app/closed/x', 'work/app/open', 'work/other/file']) writeFileSync(at(f), 'content');

const input: SandboxInput = {
	cwd: at('work'),
	dataRoot: at('data'),
	tmp: at('tmp'),
	writable: [at('work/app'), at('data/md/projects/app'), at('missing')],
	readOnly: [at('work/app/fixed')],
	deny: [at('work/app/.env'), at('work/app/closed'), at('data/account'), at('gone')],
	net: false,
};

test('mounts: closed paths come after what is writable; what is not there is left out', () => {
	const line = bwrapArgs(input).join(' ');
	assert.ok(line.indexOf(`--bind ${at('work/app')}`) < line.indexOf(`--ro-bind /dev/null ${at('work/app/.env')}`));
	assert.ok(line.indexOf(`--tmpfs ${at('data')}`) < line.indexOf(`--bind ${at('data/md/projects/app')}`));
	assert.ok(line.includes('--unshare-net'));
	assert.ok(!line.includes('missing') && !line.includes('gone') && !line.includes('data/account'));
	assert.ok(!bwrapArgs({...input, net: true}).includes('--unshare-net'));
});

test('a writable folder inside a closed one stays closed', () => {
	const args = bwrapArgs({...input, deny: [at('work')]});
	assert.ok(!args.join(' ').includes(`--bind ${at('work/app')}`));
});

test('the script gets no keys from the environment', () => {
	assert.deepEqual(scriptEnv({PATH: '/bin', ANTHROPIC_API_KEY: 'k', SSH_AUTH_SOCK: 's', HOME: '/h'}, '/tmp'), {PATH: '/bin', HOME: '/tmp', TMPDIR: '/tmp', TERM: 'dumb', NO_COLOR: '1'});
});

test('why the sandbox cannot start', () => {
	const run = (status: number, stderr: string) => () => ({status, stderr});
	assert.equal(sandboxProblem('/bin', run(0, ''), () => false), 'bubblewrap is not installed');
	assert.equal(sandboxProblem('/bin', run(0, ''), () => true), undefined);
	assert.match(sandboxProblem('/bin', run(1, 'bwrap: no\n'), () => true)!, /cannot start here \(bwrap: no\)/);
});

const problem = sandboxProblem(process.env['PATH']);
test('in the real sandbox', {skip: problem}, () => {
	const sh = (script: string) => spawnSync('bwrap', [...bwrapArgs(input), '--', '/bin/sh', '-c', script], {encoding: 'utf8', env: scriptEnv(process.env, input.tmp)});
	const reads = (p: string): boolean => sh(`test -s "${at(p)}"`).status === 0;
	assert.deepEqual(['work/other/file', 'work/app/open', 'work/app/fixed', 'data/md/projects/app/doc'].map(reads), [true, true, true, true]);
	assert.deepEqual(['tmp/secret', 'data/account/vault', 'work/app/.env', 'work/app/closed/x'].map(reads), [false, false, false, false]);
	const writes = (p: string): boolean => sh(`echo new > "${at(p)}"`).status === 0;
	assert.equal(writes('work/app/open'), true);
	assert.equal(readFileSync(at('work/app/open'), 'utf8'), 'new\n');
	assert.deepEqual(['work/other/file', 'work/app/fixed', 'work/app/closed/y'].map(writes), [false, false, false]);
	sh(`echo x > "${at('data/account/new')}"`);
	assert.equal(existsSync(at('data/account/new')), false);
	assert.equal(sh('ls /proc').stdout.trim(), '');
	assert.equal(sh('ls /sys/class/net 2>/dev/null; echo > /dev/tcp/1.1.1.1/80').status !== 0, true);
});
