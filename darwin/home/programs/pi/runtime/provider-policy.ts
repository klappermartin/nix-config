import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

type Scope = { path: string; providers: string[] };
type Policy = { version: 1; providers?: string[]; scopes?: Scope[]; requireLocal?: boolean };

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function providers(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((id) => typeof id === "string" && /^[a-zA-Z0-9_.-]+$/.test(id));
}

export function parsePolicy(value: unknown, source: string): Policy {
	const fail = () => { throw new Error(`${source}: invalid provider policy`); };
	if (!object(value) || value.version !== 1) return fail();
	if (Object.keys(value).some((key) => !["version", "providers", "scopes", "requireLocal"].includes(key))) return fail();
	if (value.providers !== undefined && !providers(value.providers)) return fail();
	if (value.requireLocal !== undefined && typeof value.requireLocal !== "boolean") return fail();
	if (value.scopes !== undefined) {
		if (!Array.isArray(value.scopes)) return fail();
		for (const scope of value.scopes) {
			if (!object(scope) || Object.keys(scope).some((key) => !["path", "providers"].includes(key))
				|| typeof scope.path !== "string" || !scope.path || !providers(scope.providers)) return fail();
		}
	}
	return value as Policy;
}

function readPolicy(path: string): Policy | undefined {
	try {
		lstatSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	// A dangling symlink, unreadable file, or malformed document fails closed.
	try {
		return parsePolicy(JSON.parse(readFileSync(path, "utf8")), path);
	} catch (error) {
		if (error instanceof SyntaxError) throw new Error(`${path}: invalid provider policy JSON`);
		throw error;
	}
}

function canonical(path: string): string {
	try { return realpathSync(path); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return resolve(path);
	}
}

function within(cwd: string, root: string): boolean {
	const rel = relative(root, cwd);
	return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`));
}

/** Every matching policy narrows access; project declarations cannot grant it. */
export function assertProviderAllowed(cwd: string, agentDir: string, provider: string): void {
	const location = canonical(cwd);
	const globalFile = join(agentDir, "provider-policy.json");
	const localFile = join(agentDir, "provider-policy.local.json");
	const global = readPolicy(globalFile);
	const local = readPolicy(localFile);
	if (global?.requireLocal && !local) throw new Error(`${localFile}: required private provider policy is missing`);
	const layers: Array<[string, Policy | undefined]> = [[globalFile, global], [localFile, local]];
	for (let directory = location; ; directory = dirname(directory)) {
		const file = join(directory, ".pi", "provider-policy.json");
		layers.push([file, readPolicy(file)]);
		if (dirname(directory) === directory) break;
	}
	for (const [file, policy] of layers) {
		if (!policy) continue;
		const lists = policy.providers === undefined ? [] : [policy.providers];
		for (const scope of policy.scopes ?? []) {
			const root = scope.path.startsWith("~/")
				? join(homedir(), scope.path.slice(2))
				: resolve(dirname(file), scope.path);
			if (within(location, canonical(root))) lists.push(scope.providers);
		}
		if (lists.some((allowed) => !allowed.includes(provider))) {
			throw new Error(`${file}: provider ${provider} is denied in ${location}`);
		}
	}
}
