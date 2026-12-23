import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import type {PolicyRequest} from './rules.js';

const ENTRY = new URL('../../../project/src/public.ts', import.meta.url);
const MANIFEST = new URL('../../../project/yena.json', import.meta.url);

type Reader = NonNullable<PolicyRequest['projects']>;

/** The isolated projects (what a script may write). Not installed, or unable to say: nothing is writable. */
export async function loadProjects(moduleDataDir: string): Promise<Reader | undefined> {
	if (!existsSync(fileURLToPath(MANIFEST))) return undefined;
	try {
		const mod = (await import(ENTRY.href)) as {accessReader?: (dataDir: string) => Partial<Reader> | undefined};
		const reader = mod.accessReader?.(moduleDataDir);
		return typeof reader?.read === 'function' ? (reader as Reader) : undefined;
	} catch {
		return undefined;
	}
}
