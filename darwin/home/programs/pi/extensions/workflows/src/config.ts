import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

export type Role = {
	description: string;
	system: string;
	tools: string[];
	mcp: boolean;
	reviewer?: boolean;
	model?: string;
	steps?: number;
};
export type Selection = Role & { model: string; source: string };
export type Snapshot = {
	agents: Record<string, Selection>;
	workflow: "work" | "personal" | null;
	sources: string[];
	error?: string;
};
type Preference = { model?: string; steps?: number };
type Declaration = {
	version: 1;
	$schema?: string;
	agents?: "inherit" | Record<string, "inherit" | Preference>;
	workflow?: "work" | "personal" | null;
};

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseDeclaration(value: unknown, source: string): Declaration {
	const fail = (detail: string): never => { throw new Error(`${source}: ${detail}`); };
	if (!record(value) || value.version !== 1) return fail("expected version 1");
	if (Object.keys(value).some((key) => !["version", "$schema", "agents", "workflow"].includes(key)))
		return fail("unknown declaration field");
	if (value.$schema !== undefined && typeof value.$schema !== "string") return fail("invalid $schema");
	if (value.workflow !== undefined && value.workflow !== null && value.workflow !== "work" && value.workflow !== "personal")
		return fail("workflow must be work, personal, or null");
	if (value.agents !== undefined && value.agents !== "inherit") {
		if (!record(value.agents)) return fail("agents must be inherit or a role map");
		for (const [id, preference] of Object.entries(value.agents)) {
			if (!/^[a-z][a-z0-9-]*$/.test(id)) return fail(`invalid role name ${id}`);
			if (preference === "inherit") continue;
			if (!record(preference) || Object.keys(preference).some((key) => !["model", "steps"].includes(key)))
				return fail(`invalid preferences for ${id}`);
			if (preference.model !== undefined && (typeof preference.model !== "string" ||
				(preference.model !== "session" && !/^[^\s/#]+\/[^\s#]+$/.test(preference.model))))
				return fail(`invalid model for ${id}; translate OpenCode #variants explicitly`);
			if (preference.steps !== undefined &&
				(!Number.isSafeInteger(preference.steps) || (preference.steps as number) < 1))
				return fail(`steps for ${id} must be a positive safe integer`);
		}
	}
	return value as Declaration;
}

export function resolveSelection(roles: Record<string, Role>, layers: Array<{ source: string; value: unknown }>): Snapshot {
	let agents: Record<string, Selection> = Object.fromEntries(Object.entries(roles).map(([id, role]) =>
		[id, { ...role, model: role.model ?? "session", source: `role:${id}` }]));
	let workflow: Snapshot["workflow"] = null;
	const sources: string[] = [];
	for (const { source, value } of layers) {
		const declaration = parseDeclaration(value, source);
		sources.push(source);
		if (declaration.workflow !== undefined) workflow = declaration.workflow;
		if (declaration.agents === undefined || declaration.agents === "inherit") continue;
		const next: Record<string, Selection> = Object.create(null);
		for (const [id, preference] of Object.entries(declaration.agents)) {
			if (!Object.hasOwn(roles, id)) throw new Error(`${source}: unknown role ${id}`);
			if (preference === "inherit") {
				if (!Object.hasOwn(agents, id)) throw new Error(`${source}: ${id} has no inherited selection`);
				next[id] = agents[id];
			} else {
				next[id] = { ...roles[id], model: preference.model ?? "session", steps: preference.steps, source };
			}
		}
		agents = next;
	}
	return { agents, workflow, sources };
}

function optionalJson(file: string): unknown | undefined {
	try { lstatSync(file); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	try { return JSON.parse(readFileSync(file, "utf8")); }
	catch (error) { throw new Error(`${file}: ${error instanceof SyntaxError ? "invalid JSON" : String(error)}`); }
}

export function loadSnapshot(cwd: string, agentDir: string, trusted: boolean): Snapshot {
	try {
		const rolesFile = join(agentDir, "roles.json");
		const roles = optionalJson(rolesFile);
		if (!record(roles)) throw new Error(`${rolesFile}: missing role catalog`);
		for (const [id, role] of Object.entries(roles)) {
			if (!record(role) || typeof role.description !== "string" || typeof role.system !== "string"
				|| !Array.isArray(role.tools) || !role.tools.every((tool) => typeof tool === "string")
				|| typeof role.mcp !== "boolean") throw new Error(`${rolesFile}: invalid role ${id}`);
		}
		const paths = [join(agentDir, "delegation.json")];
		if (trusted) {
			const ancestors: string[] = [];
			for (let directory = realpathSync(cwd); ; directory = dirname(directory)) {
				ancestors.unshift(join(directory, ".pi/delegation.json"));
				if (dirname(directory) === directory) break;
			}
			paths.push(...ancestors);
		}
		const layers = paths.flatMap((source) => {
			const value = optionalJson(source);
			return value === undefined ? [] : [{ source, value }];
		});
		return resolveSelection(roles as Record<string, Role>, layers);
	} catch (error) {
		return { agents: {}, workflow: null, sources: [], error: String(error) };
	}
}

export function modelParts(reference: string): { provider: string; id: string } {
	if (!/^[^\s/#]+\/[^\s#]+$/.test(reference)) throw new Error(`Invalid or untranslated model reference: ${reference}`);
	const slash = reference.indexOf("/");
	return { provider: reference.slice(0, slash), id: reference.slice(slash + 1) };
}

export function excludedSkill(workflow: Snapshot["workflow"]): string | undefined {
	return workflow === "work" ? "visual-qa" : workflow === "personal" ? "ui-screenshot-review" : undefined;
}
