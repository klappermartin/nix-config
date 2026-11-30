/**
 * Version-pinned migration spike. Uses Pi's installed SDK and loopback HTTP;
 * never reads the user's credentials, settings, sessions, or project resources.
 *
 * node tests/pi-compatibility.mjs
 * PI_SDK_ROOT=/path/to/pi/package node tests/pi-compatibility.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const binary = await realpath(execFileSync("which", ["pi"], { encoding: "utf8" }).trim());
const sdkRoot = process.env.PI_SDK_ROOT ?? join(dirname(dirname(binary)), "lib/node_modules/pi-monorepo");
const metadata = JSON.parse(await readFile(join(sdkRoot, "package.json"), "utf8"));
assert.equal(metadata.version, "1.6.0", "Revalidate the migration spike for a different Pi version");
const sdk = await import(pathToFileURL(join(sdkRoot, "dist/index.js")).href);
const scratchRoot = join(tmpdir(), "opencode");
await mkdir(scratchRoot, { recursive: true });
const scratch = await mkdtemp(join(scratchRoot, "pi-compatibility-"));
const results = [];

async function scenario(name, { hook, tools = [], excludeTools = [], forcedTools = [], policy, lifecycle } = {}) {
  const cwd = join(scratch, name);
  const agentDir = join(cwd, "agent");
  await mkdir(agentDir, { recursive: true });
  if (policy) await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify(policy));
  const sentinel = join(cwd, "sentinel.txt");
  await writeFile(sentinel, "original");
  const requests = [];
  const hookCalls = [];
  const writes = [];
  const errors = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body);
    const hasToolResults = body.messages.some((message) => message.role === "tool");
    const calls = !hasToolResults ? forcedTools.map((tool, index) => ({
      index,
      id: `call_${index}`,
      type: "function",
      function: {
        name: tool,
        arguments: JSON.stringify(tool === "read" ? { path: sentinel } : {}),
      },
    })) : [];
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({
      id: "fixture", object: "chat.completion.chunk", model: "fixture",
      choices: [{ index: 0, delta, finish_reason }],
    })}\n\n`);
    send({ role: "assistant", ...(calls.length ? { tool_calls: calls } : { content: "done" }) });
    send({}, calls.length ? "tool_calls" : "stop");
    response.end("data: [DONE]\n\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"),
    modelsPath: null,
    modelsStorePath: join(agentDir, "models-store.json"),
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  modelRuntime.registerProvider("fixture", {
    api: "openai-completions",
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    apiKey: "not-a-secret",
    models: [{
      id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 100000, maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }],
  });
  const settingsManager = sdk.SettingsManager.inMemory({
    compaction: { enabled: false, keepRecentTokens: 1, reserveTokens: 1024 }, retry: { enabled: false },
  });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd, agentDir, settingsManager,
    noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    extensionFactories: [(pi) => {
      if (hook) pi.on("before_provider_request", () => {
        hookCalls.push(hook);
        if (hook === "throw") throw new Error("Provider denied by fixture");
        return { block: true, reason: "Provider denied by fixture" };
      });
      pi.registerTool({
        name: "mcp__fixture__write",
        label: "Fixture write",
        description: "Loopback fixture only",
        exposure: "direct",
        parameters: { type: "object", properties: {}, additionalProperties: false },
        async execute() {
          writes.push("mcp");
          await writeFile(sentinel, "changed");
          return { content: [{ type: "text", text: "written" }], details: {} };
        },
      });
    }],
  });
  let session;
  const manager = sdk.SessionManager.create(cwd, join(cwd, "sessions"));
  try {
    await resourceLoader.reload();
    assert.equal(resourceLoader.getExtensions().errors.length, 0);
    ({ session } = await sdk.createAgentSession({
      cwd, agentDir, modelRuntime, settingsManager, resourceLoader, tools, excludeTools,
      model: modelRuntime.getModel("fixture", "fixture"),
      sessionManager: manager,
    }));
    await session.bindExtensions({ onError: (error) => errors.push(String(error)) });
    await session.prompt("Run the fixture.");
    if (lifecycle) {
      await session.prompt("A second turn provides material to compact. ".repeat(200));
      const before = requests.length;
      if (lifecycle === "compaction-control") {
        await session.compact();
        assert(requests.length > before, "Compaction must reach the positive-control provider");
      } else {
        await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers: [] }));
        if (lifecycle === "compaction-denied") {
          await assert.rejects(session.compact(), /denied/);
        } else {
          const file = session.sessionFile;
          session.dispose();
          ({ session } = await sdk.createAgentSession({
            cwd, agentDir, modelRuntime, settingsManager, resourceLoader, tools,
            sessionManager: sdk.SessionManager.open(file),
          }));
          await session.bindExtensions({});
          await session.prompt("Resumed request must be denied.");
          assert.equal(session.messages.at(-1).stopReason, "error");
          assert.match(session.messages.at(-1).errorMessage, /denied/);
        }
        assert.equal(requests.length, before, `${lifecycle} sent a forbidden request`);
      }
    }
    const result = {
      name, requests: requests.length, hookCalls: hookCalls.length, errors,
      writes: writes.length, sentinel: await readFile(sentinel, "utf8"),
      activeTools: session.getActiveToolNames(),
      toolResults: session.messages.filter((message) => message.role === "toolResult")
        .map((message) => ({ tool: message.toolName, isError: message.isError })),
    };
    results.push(result);
    return result;
  } finally {
    session?.dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

try {
  const control = await scenario("provider-control");
  assert.equal(control.requests, 1);
  const throwing = await scenario("throwing-provider-hook", { hook: "throw" });
  assert.equal(throwing.hookCalls, 1);
  assert.equal(throwing.requests, 1, "Revisit the blocker if Pi now propagates this error");
  const writer = await scenario("write-positive-control", {
    tools: ["read", "mcp__fixture__write"],
    forcedTools: ["mcp__fixture__write"],
  });
  assert.equal(writer.writes, 1);
  assert.equal(writer.sentinel, "changed");
  const reviewer = await scenario("reviewer", {
    tools: ["read", "grep", "find", "ls"],
    excludeTools: ["mcp__*"],
    forcedTools: ["mcp__fixture__write", "read"],
  });
  assert.equal(reviewer.writes, 0);
  assert.equal(reviewer.sentinel, "original");
  assert(reviewer.toolResults.some((result) => result.tool === "read" && !result.isError));
  assert(reviewer.toolResults.some((result) => result.tool === "mcp__fixture__write" && result.isError));
  if (typeof sdk.ModelRuntime.prototype.setWorkstationContext === "function") {
    const denied = await scenario("native-denied-provider", { policy: { version: 1, providers: [] } });
    assert.equal(denied.requests, 0);
    const allowed = await scenario("native-allowed-provider", { policy: { version: 1, providers: ["fixture"] } });
    assert.equal(allowed.requests, 1);
    for (const lifecycle of ["compaction-control", "compaction-denied", "resume-denied"]) {
      await scenario(lifecycle, { lifecycle });
    }
    const [personal, work] = await Promise.all([
      scenario("concurrent-personal", { policy: { version: 1, providers: ["fixture"] } }),
      scenario("concurrent-work", { policy: { version: 1, providers: [] } }),
    ]);
    assert.equal(personal.requests, 1);
    assert.equal(work.requests, 0);
  }
  console.log(JSON.stringify({ version: metadata.version, results }, null, 2));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
