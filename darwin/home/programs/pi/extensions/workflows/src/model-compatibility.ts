import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Ollama 0.40.17/Qwen3-Coder can omit the opening tool-call tag with a custom system prompt. */
export function modelCompatibility(pi: ExtensionAPI): void {
	pi.on("before_agent_start", (event, ctx) => {
		if (ctx.model?.provider !== "ollama" || ctx.model.id !== "qwen3-coder:30b") return;
		event.systemPromptOptions.sections["ollama_tool_calls"] =
			"When calling a tool, use its native function-call format. Every <function=NAME> block must be "
			+ "inside a complete <tool_call>...</tool_call> envelope, including the opening <tool_call> tag. "
			+ "Do not print a partial function block as ordinary text.";
	});
}
