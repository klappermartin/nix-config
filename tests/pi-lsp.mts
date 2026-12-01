/** Native Pi MCP/codemode against the shared patched LSP bundle and real tsserver. */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, realpath, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { loadPi, loopbackProvider } from "./fixtures/pi-provider.mts";

const { PI_LSP_BUNDLE } = process.env;
assert(PI_LSP_BUNDLE, "Set PI_LSP_BUNDLE to the Nix-built standalone LSP bundle");

// tsserver needs the physical path on macOS (/var is a symlink).
const root = await realpath(await mkdtemp(join(tmpdir(), "opencode/pi-lsp-")));
const agentDir = join(root, "agent");
await mkdir(agentDir);
await mkdir(join(root, ".pi"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sdk = await loadPi();
const file = join(root, "fixture.ts");
const projectConfig = join(root, ".pi/lsp.json");
await writeFile(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));
const source = 'import { greeting } from "./definition";\nconsole.log(greeting);\n';
await writeFile(join(root, "definition.ts"), 'export const greeting = "hello";\n');
await writeFile(file, source + 'const value: string = 42;\n');
await writeFile(join(agentDir, "mcp.json"), JSON.stringify({
  mcpServers: { lsp: {
    command: process.execPath,
    args: [PI_LSP_BUNDLE],
    env: {
      LSP_TOOLS_MCP_USER_CONFIG: join(agentDir, "lsp.json"),
      LSP_TOOLS_MCP_INSTALL_DECISIONS: join(agentDir, "decisions.json"),
      LSP_TOOLS_MCP_PROJECT_CONFIG: ".pi/lsp.json",
    },
  } },
}));
let code: string;
const http = await loopbackProvider(({ messages }) =>
  messages.at(-1)?.role === "user" ? [["codemode", { code }]] : []);
let openSession: AgentSession | undefined;
try {
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: null, allowModelNetwork: false, refreshOnCreate: false,
  });
  modelRuntime.registerProvider("fixture", http.provider);
  const settingsManager = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd: root, agentDir, settingsManager, noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    extensionFactories: [sdk.createCodemodeExtension(), sdk.createMcpExtension()],
  });
  await resourceLoader.reload({ resolveProjectTrust: async () => true });
  const { session } = await sdk.createAgentSession({
    cwd: root, agentDir, modelRuntime, settingsManager, resourceLoader,
    model: modelRuntime.getModel("fixture", "fixture"), tools: ["codemode", "mcp__*"],
    sessionManager: sdk.SessionManager.inMemory(root),
  });
  openSession = session;
  await session.bindExtensions({});
  async function run(tool: string, position?: { line: number; character: number }) {
    const start = session.messages.length;
    code = `return await tools.mcp__lsp__${tool}(${JSON.stringify({ filePath: file, ...position })});`;
    await session.prompt(`Run ${tool}.`);
    const result = session.messages.slice(start).find((m) => m.role === "toolResult" && m.toolName === "codemode");
    assert(result?.role === "toolResult", `No fresh codemode result for ${tool}`);
    assert(!result.isError, JSON.stringify(result.content));
    return result.content.filter((item) => item.type === "text").map((item) => item.text).join("\n");
  }
  assert.match(await run("diagnostics"), /2322|not assignable/);
  assert.match(await run("goto_definition", { line: 2, character: 13 }), /\/definition\.ts:1:0\b/);
  await writeFile(file, source);
  assert.match(await run("diagnostics"), /No diagnostics/);
  await writeFile(projectConfig, JSON.stringify({ lsp: { typescript: { disabled: true } } }));
  assert.match(await run("diagnostics"), /disabled|No LSP server|no.*server/i);
  console.log("Pi LSP diagnostics, definition and config reload passed");
} finally {
  await openSession?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  openSession?.dispose();
  await http.close();
  await rm(root, { recursive: true, force: true });
}
