import {
	createAgentSession, createCodemodeExtension, createMcpExtension, createToolSearchExtension,
	DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager,
	type AgentSession,
} from "@earendil-works/pi-coding-agent";
import { modelParts, type Selection } from "./config.ts";
import { modelCompatibility } from "./model-compatibility.ts";
import { installProviderPolicyGuard } from "./provider-policy-runtime.ts";
import { providerPolicyExtension } from "./provider-policy-extension.ts";

export type Start = {
	type: "start";
	cwd: string;
	agentDir: string;
	sessionDir: string;
	sessionFile?: string;
	model: string;
	prompt: string;
	role: Selection;
	trusted: boolean;
};

let session: AgentSession | undefined;
let started = false;
let stopping = false;
let finishing = false;
let limited = false;
let turns = 0;
const queued: string[] = [];
const send = (message: unknown) => { if (process.connected) process.send?.(message); };

function stop() {
	stopping = true;
	void session?.abort();
}

async function run(input: Start) {
	const settingsManager = SettingsManager.create(input.cwd, input.agentDir);
	// Hard limits are per invocation. Automatic recovery must not reset the counter.
	settingsManager.applyOverrides({ retry: { enabled: false } });
	const modelRuntime = await ModelRuntime.create({
		authPath: `${input.agentDir}/auth.json`, modelsPath: `${input.agentDir}/models.json`,
		allowModelNetwork: false,
	});
	if (stopping) return;
	installProviderPolicyGuard(modelRuntime, input);
	const reference = modelParts(input.model);
	const model = modelRuntime.getModel(reference.provider, reference.id);
	if (!model) throw new Error(`Model unavailable: ${input.model}`);
	const resourceLoader = new DefaultResourceLoader({
		cwd: input.cwd, agentDir: input.agentDir, settingsManager,
		noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true,
		noContextFiles: input.role.reviewer === true,
		systemPrompt: `${input.role.system}\nDo not delegate. Report evidence and limitations to your coordinator.`,
		extensionFactories: [
			providerPolicyExtension(input.agentDir),
			modelCompatibility,
			...(input.role.mcp ? [createCodemodeExtension(), createToolSearchExtension(), createMcpExtension()] : []),
			(pi) => {
				pi.on("turn_start", (_event, ctx) => {
					turns++;
					if (input.role.steps !== undefined && turns > input.role.steps) {
						limited = true;
						// Abort synchronously; awaiting idle here would wait on this handler.
						void ctx.abort();
					}
				});
				pi.on("tool_call", (event) => {
					if (input.role.reviewer && !["read", "grep", "find", "ls"].includes(event.toolName))
						return { block: true, reason: "Reviewer tools are read-only" };
				});
			},
		],
	});
	await resourceLoader.reload({ resolveProjectTrust: async () => input.trusted });
	if (stopping) return;
	const manager = input.sessionFile
		? SessionManager.open(input.sessionFile)
		: SessionManager.create(input.cwd, input.sessionDir);
	if (manager.getCwd() !== input.cwd) throw new Error("Child session belongs to another working directory");
	({ session } = await createAgentSession({
		cwd: input.cwd, agentDir: input.agentDir, settingsManager, modelRuntime, model,
		resourceLoader, sessionManager: manager,
		tools: [...input.role.tools, ...(input.role.mcp ? ["codemode", "tool_search", "mcp__*"] : [])],
		excludeTools: input.role.mcp ? ["subagent", "subagent_cancel"] : ["mcp__*", "codemode", "tool_search", "subagent", "subagent_cancel"],
	}));
	if (stopping) return;
	// A resumed session must not fall back to a different model.
	if (session.model?.provider !== reference.provider || session.model.id !== reference.id)
		throw new Error("Resumed child model changed; start a new child instead");
	await session.bindExtensions({});
	if (stopping) return;
	send({ type: "ready", sessionFile: session.sessionFile, sessionId: manager.getSessionId() });
	const running = session.prompt(input.prompt);
	for (const prompt of queued.splice(0)) await session.prompt(prompt, { streamingBehavior: "followUp" });
	await running;
	const messages = session.messages;
	const failure = [...messages].reverse().find((message) => message.role === "assistant");
	return {
		type: "done", limited, turns: Math.min(turns, input.role.steps ?? turns),
		text: session.getLastAssistantText()?.slice(-32000) ?? "",
		error: failure?.role === "assistant" && failure.stopReason === "error" ? failure.errorMessage : undefined,
		sessionFile: session.sessionFile,
	};
}

process.on("message", (message: Start | { type: "followup"; prompt: string; requestID: string } | { type: "cancel" }) => {
	if (message.type === "cancel") { stop(); return; }
	if (message.type === "followup") {
		const reply = (error?: string) => send({ type: "followup", requestID: message.requestID, error });
		if (stopping || finishing) { reply("Child is stopping; continue after completion"); return; }
		if (!session) { queued.push(message.prompt); reply(); }
		else void session.prompt(message.prompt, { streamingBehavior: "followUp" }).then(
			() => reply(), (error) => reply(String(error)),
		);
		return;
	}
	if (started) return;
	started = true;
	void (async () => {
		let result: unknown;
		try {
			result = await run(message);
		} catch (error) {
			result = { type: "error", error: String(error) };
			process.exitCode = 1;
		} finally {
			finishing = true;
			send({ type: "finishing" });
			try {
				await session?.abort();
				await session?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
			} catch (error) {
				result = { type: "error", error: `Cleanup failed: ${error}` };
				process.exitCode = 1;
			} finally {
				session?.dispose();
				send(stopping ? { type: "cancelled" } : result);
				process.disconnect?.();
			}
		}
	})();
});
process.on("disconnect", stop);
process.on("SIGTERM", stop);
