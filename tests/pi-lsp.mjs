/** Native Pi MCP/codemode against the shared patched LSP bundle and real tsserver. */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = await mkdtemp(join(tmpdir(), "opencode/pi-lsp-"));
const agentDir = join(root, "agent");
await mkdir(agentDir);
await mkdir(join(root, ".pi"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sdk = await import(pathToFileURL(join(process.env.PI_SDK_ROOT, "dist/index.js")));
const file = join(root, "fixture.ts");
const projectConfig = join(root, ".pi/lsp.json");
await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));
await writeFile(file, 'const greeting: string = 42;\nconsole.log(greeting);\n');
await writeFile(join(agentDir, "mcp.json"), JSON.stringify({
  mcpServers: { lsp: {
    command: process.execPath,
    args: [fileURLToPath(new URL("../darwin/home/programs/ai-tools/vendor/lsp-tools-mcp/cli.mjs", import.meta.url))],
    env: {
      LSP_TOOLS_MCP_USER_CONFIG: join(agentDir, "lsp.json"),
      LSP_TOOLS_MCP_INSTALL_DECISIONS: join(agentDir, "decisions.json"),
      LSP_TOOLS_MCP_PROJECT_CONFIG: ".pi/lsp.json",
    },
  } },
}));
let code;
const server = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  const call = body.messages.at(-1).role !== "tool";
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  const emit = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({
    id: "lsp", object: "chat.completion.chunk", model: "fixture", choices: [{ index: 0, delta, finish_reason }],
  })}\n\n`);
  emit({ role: "assistant", ...(call ? { tool_calls: [{
    index: 0, id: "lsp_call", type: "function", function: { name: "codemode", arguments: JSON.stringify({ code }) },
  }] } : { content: "complete" }) });
  emit({}, call ? "tool_calls" : "stop");
  response.end("data: [DONE]\n\n");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let session;
try {
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: null, allowModelNetwork: false, refreshOnCreate: false,
  });
  modelRuntime.registerProvider("fixture", {
    api: "openai-completions", apiKey: "fixture", baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    models: [{ id: "fixture", name: "Fixture", input: ["text"], reasoning: false, contextWindow: 100000, maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  });
  const settingsManager = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd: root, agentDir, settingsManager, noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    extensionFactories: [sdk.createCodemodeExtension(), sdk.createMcpExtension()],
  });
  await resourceLoader.reload({ resolveProjectTrust: async () => true });
  ({ session } = await sdk.createAgentSession({
    cwd: root, agentDir, modelRuntime, settingsManager, resourceLoader,
    model: modelRuntime.getModel("fixture", "fixture"), tools: ["codemode", "mcp__*"],
    sessionManager: sdk.SessionManager.inMemory(root),
  }));
  await session.bindExtensions({});
  async function run(source) {
    code = source;
    await session.prompt("Run the LSP fixture.");
    return JSON.stringify(session.messages.filter((message) => message.role === "toolResult").at(-1));
  }
  const args = JSON.stringify({ filePath: file });
  const diagnostic = await run(`return await tools.mcp__lsp__diagnostics(${args});`);
  assert.match(diagnostic, /2322|not assignable/, diagnostic);
  const navigation = await run(`return await tools.mcp__lsp__goto_definition(${JSON.stringify({ filePath: file, line: 2, character: 13 })});`);
  assert.match(navigation, /fixture\.ts/, navigation);
  assert(!navigation.includes('"isError":true'), navigation);
  await writeFile(file, 'const greeting: string = "hello";\nconsole.log(greeting);\n');
  const fixed = await run(`return await tools.mcp__lsp__diagnostics(${args});`);
  assert.match(fixed, /No diagnostics/, fixed);
  await writeFile(projectConfig, JSON.stringify({ lsp: { typescript: { disabled: true } } }));
  const disabled = await run(`return await tools.mcp__lsp__diagnostics(${args});`);
  assert.match(disabled, /disabled|No LSP server|no.*server/i, disabled);
  console.log(JSON.stringify({ diagnostics: "real TypeScript error", navigation: "definition found",
    freshness: "saved correction clears diagnostic", configuration: "disabled server picked up without restart" }));
} finally {
  await session?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  session?.dispose();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
