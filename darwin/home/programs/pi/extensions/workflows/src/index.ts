import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { assertProviderAllowed } from "./provider-policy.ts";
import { registerProviderPolicy } from "./provider-policy-extension.ts";
import { excludedSkill, loadSnapshot, modelParts, type Snapshot } from "./config.ts";
import type { Start } from "./worker.ts";
import { modelCompatibility } from "./model-compatibility.ts";

type Child = {
	id: string;
	agent: string;
	cwd: string;
	model: string;
	sessionFile?: string;
	state: "running" | "done" | "failed" | "cancelled";
};
const readonlyTools = new Set(["read", "grep", "find", "ls", "delegation_status"]);
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], details: {} });
const identifier = /^[a-f0-9-]{36}$/;

export default function workflows(pi: ExtensionAPI) {
	const agentDir = getAgentDir();
	const policyGuard = registerProviderPolicy(pi, agentDir);
	modelCompatibility(pi);
	const running = new Map<string, { process: ChildProcess; child: Child; accepting: boolean }>();
	let plan = false;
	let closing = false;
	let previousTools: string[] | undefined;
	const snapshot = (ctx: ExtensionContext): Snapshot => loadSnapshot(ctx.cwd, agentDir, ctx.isProjectTrusted());
	const directory = (ctx: ExtensionContext) => join(agentDir, "workflow-children", ctx.sessionManager.getSessionId());
	const save = (ctx: ExtensionContext, child: Child) => {
		const root = directory(ctx);
		mkdirSync(root, { recursive: true, mode: 0o700 });
		const file = join(root, `${child.id}.json`);
		writeFileSync(`${file}.tmp`, JSON.stringify(child), { mode: 0o600 });
		renameSync(`${file}.tmp`, file);
	};
	const load = (ctx: ExtensionContext, id: string): Child => {
		if (!identifier.test(id)) throw new Error("Invalid child identifier");
		const child = JSON.parse(readFileSync(join(directory(ctx), `${id}.json`), "utf8")) as Child;
		if (child.id !== id || child.cwd !== realpathSync(ctx.cwd)) throw new Error("Child belongs to another location");
		return child;
	};
	const status = (ctx: ExtensionContext) => {
		let providerError: string | undefined;
		try {
			if (ctx.model) assertProviderAllowed(ctx.cwd, agentDir, ctx.model.provider);
		} catch (error) { providerError = String(error); }
		return {
			...snapshot(ctx), cwd: ctx.cwd, plan, providerError, policyGuard: policyGuard(ctx),
			running: [...running.values()].map(({ child }) => ({ id: child.id, agent: child.agent, state: child.state })),
		};
	};
	pi.on("session_start", () => { closing = false; });

	pi.registerTool({
		name: "delegation_status", label: "Delegation status",
		description: "Inspect effective roles, model preferences, workflow, sources and errors. Do not poll children.",
		parameters: Type.Object({}),
		execute: async (_id, _params, _signal, _update, ctx) => text(status(ctx)),
	});
	pi.registerCommand("delegation-status", {
		description: "Show directory-scoped agent configuration",
		handler: async (_args, ctx) => { ctx.ui.notify(JSON.stringify(status(ctx), null, 2), "info"); },
	});

	pi.registerTool({
		name: "subagent", label: "Subagent",
		description: "Launch an available role in the background, or send a follow-up using sessionID. Completion is delivered automatically. Do not poll or duplicate its work. An explicit model overrides the role preference, never provider policy.",
		parameters: Type.Object({
			agent: Type.String(), prompt: Type.String(),
			sessionID: Type.Optional(Type.String()), model: Type.Optional(Type.String()),
		}),
		async execute(_id, params, _signal, _update, ctx) {
			if (plan) throw new Error("Delegation is disabled in read-only plan mode");
			const selected = snapshot(ctx);
			if (selected.error) throw new Error(selected.error);
			const role = Object.hasOwn(selected.agents, params.agent) ? selected.agents[params.agent] : undefined;
			if (!role) throw new Error(`Role unavailable: ${params.agent}`);
			const cwd = realpathSync(ctx.cwd);
			let child: Child;
			if (params.sessionID) {
				child = load(ctx, params.sessionID);
				if (!selected.agents[child.agent]) throw new Error(`Previous child role is excluded: ${child.agent}`);
				if (params.agent !== child.agent) throw new Error("Continuation cannot change the child's role");
				if (params.model && params.model !== child.model) throw new Error("Continuation preserves the child's model");
			} else {
				const model = params.model ?? (role.model === "session"
					? ctx.model && `${ctx.model.provider}/${ctx.model.id}` : role.model);
				if (!model) throw new Error("No session model is selected");
				child = { id: randomUUID(), agent: params.agent, cwd, model, state: "running" };
			}
			const reference = modelParts(child.model);
			assertProviderAllowed(cwd, agentDir, reference.provider);
			if (!ctx.modelRegistry.find(reference.provider, reference.id)) throw new Error(`Model unavailable: ${child.model}`);
			const active = running.get(child.id);
			if (active) {
				if (!active.accepting || active.child.state === "cancelled")
					throw new Error("Child is stopping; wait for its completion notification before continuing");
				await new Promise<void>((resolve, reject) => {
					const requestID = randomUUID();
					const cleanup = () => {
						active.process.off("message", reply);
						active.process.off("close", closed);
					};
					const closed = () => { cleanup(); reject(new Error("Child finished before accepting follow-up; continue after notification")); };
					const reply = (message: { type?: string; requestID?: string; error?: string }) => {
						if (message.type !== "followup" || message.requestID !== requestID) return;
						cleanup();
						if (message.error) reject(new Error(message.error));
						else resolve();
					};
					active.process.on("message", reply);
					active.process.once("close", closed);
					active.process.send({ type: "followup", prompt: params.prompt, requestID }, (error) => {
						if (error) { cleanup(); reject(error); }
					});
				});
				return text({ sessionID: child.id, state: "queued" });
			}
			child.state = "running";
			save(ctx, child);
			const process = fork(fileURLToPath(new URL("./worker.mjs", import.meta.url)), [], {
				cwd, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"],
				env: { ...globalThis.process.env, PI_CODING_AGENT_DIR: agentDir },
			});
			const entry = { process, child, accepting: true };
			running.set(child.id, entry);
			let reported = false;
			let outcome: { state: Child["state"]; message: unknown } | undefined;
			let stderr = "";
			process.stdout?.resume();
			process.stderr?.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-8000); });
			const finish = (state: Child["state"], message: unknown) => {
				if (reported) return;
				reported = true;
				state = child.state === "cancelled" ? "cancelled" : state;
				child.state = state;
				save(ctx, child);
				running.delete(child.id);
				if (!closing) pi.sendMessage({
					customType: "subagent",
					content: JSON.stringify({ sessionID: child.id, agent: child.agent, state, result: message, sessionFile: child.sessionFile }),
					display: true,
				}, { triggerTurn: true, deliverAs: "followUp" });
			};
			process.on("message", (message: { type: string; sessionFile?: string; error?: string; limited?: boolean }) => {
				if (message.sessionFile) { child.sessionFile = message.sessionFile; save(ctx, child); }
				if (message.type === "finishing") entry.accepting = false;
				if (message.type === "done") outcome = { state: message.error || message.limited ? "failed" : "done", message };
				if (message.type === "error") outcome = { state: "failed", message };
				if (message.type === "cancelled") child.state = "cancelled";
			});
			process.once("error", (error) => { outcome = { state: "failed", message: String(error) }; });
			// Close follows exit and stdio drain: only then may continuation reopen the transcript.
			process.once("close", (code, signal) => finish(
				code === 0 && !signal && outcome ? outcome.state : "failed",
				outcome?.message ?? { code, signal, stderr },
			));
			const input: Start = {
				type: "start", cwd, agentDir, sessionDir: directory(ctx),
				sessionFile: child.sessionFile, model: child.model, prompt: params.prompt, role,
				trusted: ctx.isProjectTrusted(),
			};
			process.send(input);
			return text({ sessionID: child.id, state: "running" });
		},
	});
	pi.registerTool({
		name: "subagent_cancel", label: "Cancel subagent",
		description: "Cancel a running child by its returned sessionID.",
		parameters: Type.Object({ sessionID: Type.String() }),
		async execute(_id, params, _signal, _update, ctx) {
			load(ctx, params.sessionID);
			const active = running.get(params.sessionID);
			if (!active) return text("Child is not running");
			active.child.state = "cancelled";
			active.accepting = false;
			if (active.process.connected) active.process.send({ type: "cancel" });
			const timer = setTimeout(() => active.process.kill("SIGKILL"), 5000);
			timer.unref();
			active.process.once("exit", () => clearTimeout(timer));
			return text("Cancellation requested");
		},
	});

	pi.on("before_agent_start", (event, ctx) => {
		const current = snapshot(ctx);
		const excluded = excludedSkill(current.workflow);
		if (excluded && event.systemPromptOptions.skills)
			event.systemPromptOptions.skills = event.systemPromptOptions.skills.filter((skill) => skill.name !== excluded);
		event.systemPromptOptions.sections ??= {};
		event.systemPromptOptions.sections["directory_delegation"] = current.error
			? `Delegation is blocked: ${current.error}. Continue direct work; missing independent reviews are NOT VERIFIED.`
			: `Available roles: ${Object.keys(current.agents).join(", ") || "(none)"}. Use subagent for bounded independent assignments. Children notify on completion; do not poll or duplicate work. Reuse sessionID for follow-ups. Required excluded reviewers are NOT VERIFIED. Workflow: ${current.workflow ?? "none"}.`;
		if (current.workflow) event.systemPromptOptions.sections["ui_workflow"] = current.workflow === "work"
			? "For UI changes or verification, load ui-screenshot-review and use ui-reviewer. Initial review plus at most one re-review per task. Missing reviewer or evidence is NOT VERIFIED."
			: "For UI changes or verification, load visual-qa and use visual-reviewer and functional-reviewer. Initial review plus at most two re-review rounds per task. Missing reviewer or evidence is NOT VERIFIED.";
		if (plan) event.systemPromptOptions.sections["plan_mode"] = "Read-only plan mode. Inspect and discuss; do not modify files or delegate. The user exits with /plan.";
	});
	pi.on("input", (event, ctx) => {
		const excluded = excludedSkill(snapshot(ctx).workflow);
		if (excluded && (event.text.startsWith(`/skill:${excluded}`) || event.text.includes(`<skill name="${excluded}"`))) {
			ctx.ui.notify(`Skill ${excluded} is excluded by this workflow`, "error");
			return { action: "handled" };
		}
	});
	pi.on("tool_call", (event, ctx) => {
		if (plan && !readonlyTools.has(event.toolName)) return { block: true, reason: "Read-only plan mode" };
		const excluded = excludedSkill(snapshot(ctx).workflow);
		if (excluded && event.toolName === "read" && String(event.input.path ?? "").includes(`/${excluded}/SKILL.md`))
			return { block: true, reason: `Skill ${excluded} is excluded by this workflow` };
	});
	pi.on("user_bash", () => {
		if (plan) return { result: { output: "Read-only plan mode", exitCode: 1, cancelled: false, truncated: false } };
	});
	pi.registerCommand("plan", {
		description: "Toggle enforced read-only planning",
		handler: async (_args, ctx) => {
			plan = !plan;
			if (plan) {
				previousTools = pi.getActiveTools();
				pi.setActiveTools(previousTools.filter((tool) => readonlyTools.has(tool)));
			} else if (previousTools) {
				pi.setActiveTools(previousTools);
				previousTools = undefined;
			}
			ctx.ui.notify(`Plan mode ${plan ? "enabled" : "disabled"}`, "info");
		},
	});
	pi.registerCommand("review-ui", {
		description: "Run this location's selected independent UI review",
		handler: async (scope, ctx) => {
			const current = snapshot(ctx);
			if (current.error || !current.workflow) { ctx.ui.notify(current.error ?? "Select a work or personal workflow first", "error"); return; }
			const personal = current.workflow === "personal";
			pi.sendUserMessage(`Use ${personal ? "visual-qa" : "ui-screenshot-review"} for an independent UI review. `
				+ `Required roles: ${personal ? "visual-reviewer and functional-reviewer" : "ui-reviewer"}. `
				+ `Budget: initial review plus ${personal ? "two" : "one"} re-review rounds for this task. `
				+ "Inspect actual images and executed interaction evidence. Missing roles/evidence are NOT VERIFIED. "
				+ `Scope: ${scope}`);
		},
	});
	pi.on("session_shutdown", async () => {
		closing = true;
		await Promise.all([...running.values()].map(({ process, child }) => new Promise<void>((resolve) => {
			child.state = "cancelled";
			const timer = setTimeout(() => process.kill("SIGKILL"), 5000);
			process.once("close", () => { clearTimeout(timer); resolve(); });
			process.kill("SIGTERM");
		})));
	});
}
