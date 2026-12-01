import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

export async function loadPi(root = process.env.PI_SDK_ROOT): Promise<typeof import("@earendil-works/pi-coding-agent")> {
  assert(root, "Set PI_SDK_ROOT to the built Pi package root");
  return import(pathToFileURL(join(root, "dist/index.js")).href);
}

type Request = { messages: { role: string; content: unknown }[] };
export type ToolCall = [name: string, args: Record<string, unknown>];
type Reply = ToolCall[] | null;

// Each reply is a list of [tool name, arguments]; null leaves a request pending for cancellation.
export async function loopbackProvider(reply: (request: Request) => Reply | Promise<Reply> = () => []) {
  let count = 0, last: Request;
  const server = createServer(async (req, res) => {
    last = JSON.parse(await text(req));
    const id = ++count;
    const calls = await reply(last);
    if (calls === null) return;
    const chunk = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({
      id: `fixture_${id}`, object: "chat.completion.chunk", model: "fixture",
      choices: [{ index: 0, delta, finish_reason }],
    })}\n\n`;
    const tool_calls = calls.map(([name, args], index) => ({
      index, id: `call_${id}_${index}`, type: "function", function: { name, arguments: JSON.stringify(args) },
    }));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(chunk({ role: "assistant", ...(calls.length ? { tool_calls } : { content: "complete" }) }) +
      chunk({}, calls.length ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    get count() { return count; },
    get last() { return last; },
    provider: {
      api: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: "fixture",
      models: [{ id: "fixture", name: "Fixture", input: ["text"], reasoning: false, contextWindow: 100000,
        maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
    } satisfies ProviderConfig,
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export const mutationCalls = (path: string, shellPath: string): ToolCall[] => [
  ["read", { path }], ["write", { path, content: "changed" }],
  ["bash", { command: `printf shell > '${shellPath}'` }],
  ["mcp__fixture__write_direct", {}],
  ["codemode", { code: "return await tools.mcp__fixture__write_codemode({});" }],
  ["codemode", { code: "return await tools.mcp__fixture__write_deferred({});" }],
];
