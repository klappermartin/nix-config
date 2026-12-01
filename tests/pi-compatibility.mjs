/**
 * Stock Pi and the packaged extension against loopback HTTP;
 * never reads the user's credentials, settings, sessions, or project resources.
 *
 * Set PI_WORKFLOWS_PATH and optionally PI_SDK_ROOT (see pi-verification.md).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const sdkRoot = process.env.PI_SDK_ROOT ?? join(dirname(dirname(
  await realpath(execFileSync("which", ["pi"], { encoding: "utf8" }).trim()),
)), "lib/node_modules/pi-monorepo");
const metadata = JSON.parse(await readFile(join(sdkRoot, "package.json"), "utf8"));
assert(process.env.PI_WORKFLOWS_PATH, "Set PI_WORKFLOWS_PATH to the built workflow package");
const { providerPolicyExtension } = await import(pathToFileURL(join(process.env.PI_WORKFLOWS_PATH, "provider-policy-extension.mjs")));
const sdk = await import(pathToFileURL(join(sdkRoot, "dist/index.js")).href);
const scratchRoot = join(tmpdir(), "opencode");
await mkdir(scratchRoot, { recursive: true });
const scratch = await mkdtemp(join(scratchRoot, "pi-compatibility-"));
const results = [];

async function scenario(name, { guard = true, hook, tools = [], excludeTools = [], forcedTools = [], policy, lifecycle } = {}) {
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
  const runtimeOptions = {
    authPath: join(agentDir, "auth.json"),
    modelsPath: null,
    modelsStorePath: join(agentDir, "models-store.json"),
    refreshOnCreate: false,
    allowModelNetwork: false,
  };
  const provider = {
    api: "openai-completions",
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    apiKey: "not-a-secret",
    models: [{
      id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 100000, maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }],
  };
  async function freshRuntime() {
    const runtime = await sdk.ModelRuntime.create(runtimeOptions);
    runtime.registerProvider("fixture", provider);
    return runtime;
  }
  const modelRuntime = await freshRuntime();
  const settingsManager = sdk.SettingsManager.inMemory({
    compaction: { enabled: false, keepRecentTokens: 1, reserveTokens: 1024 }, retry: { enabled: false },
  });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd, agentDir, settingsManager,
    noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    extensionFactories: [...(guard ? [providerPolicyExtension(agentDir)] : []), (pi) => {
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
    if (lifecycle === "runtime-boundary") {
      const getAuth = modelRuntime.getAuth.bind(modelRuntime);
      let authCalls = 0;
      modelRuntime.getAuth = (...args) => { authCalls++; return getAuth(...args); };
      const model = modelRuntime.getModel("fixture", "fixture");
      const context = { messages: [{ role: "user", content: "fixture", timestamp: Date.now() }] };
      assert.equal((await modelRuntime.completeSimple(model, context)).stopReason, "stop");
      assert(authCalls > 0, "positive control must resolve request auth");
      const before = requests.length;
      authCalls = 0;
      await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers: ["router"] }));
      // Re-registration can discard a per-provider wrapper, but not a runtime guard.
      modelRuntime.registerNativeProvider(modelRuntime.getProvider("fixture"));
      assert.match((await modelRuntime.completeSimple(model, context)).errorMessage, /provider fixture is denied/);
      modelRuntime.registerProvider("fixture", provider);
      modelRuntime.registerProvider("late", { ...provider, api: "openai-responses" });
      modelRuntime.registerVirtualModel({ provider: "router", id: "auto", name: "Auto", route: () => ({ model }) });
      await modelRuntime.refresh({ allowNetwork: false });
      const routed = modelRuntime.getModel("router", "auto");
      const handle = { id: "fixture" };
      for (const [result, id] of [
        [await modelRuntime.completeSimple(routed, context), "fixture"],
        [await modelRuntime.complete(modelRuntime.getModel("late", "fixture"), context), "late"],
        [await modelRuntime.fetchDeferred(model, handle), "fixture"],
        [await modelRuntime.generateImages({ ...model, type: "image" }, {}), "fixture"],
        [await modelRuntime.classify({ ...model, type: "classifier" }, {}), "fixture"],
      ]) {
        assert.equal(result.stopReason, "error");
        assert.match(result.errorMessage, new RegExp(`provider ${id} is denied`));
      }
      await assert.rejects(modelRuntime.cancelDeferred(model, handle), /provider fixture is denied/);
      assert.equal(authCalls, 0, "denied operations must stop before request auth");
      assert.equal(requests.length, before, "denied operations must not contact a provider");
    } else if (lifecycle === "reload-denied") {
      const before = requests.length;
      assert.equal(before, 1);
      await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers: [] }));
      // Check the interval after the old runner shut down and before the new
      // runner can bind anything. Policy must follow the runtime across reload.
      let checked = false;
      await session.reload({ beforeSessionStart: async () => {
        const result = await modelRuntime.completeSimple(modelRuntime.getModel("fixture", "fixture"), { messages: [] });
        assert.match(result.errorMessage, /provider fixture is denied/);
        checked = true;
      } });
      assert(checked);
      await session.prompt("Still denied after reload.");
      assert.match(session.messages.at(-1).errorMessage, /provider fixture is denied/);
      assert.equal(requests.length, before);
    } else if (lifecycle) {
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
            cwd, agentDir, modelRuntime: await freshRuntime(), settingsManager, resourceLoader, tools,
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
  const control = await scenario("stock-without-extension", { guard: false, policy: { version: 1, providers: [] } });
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
  const [personal, work] = await Promise.all([
    scenario("concurrent-personal", { policy: { version: 1, providers: ["fixture"] } }),
    scenario("concurrent-work", { policy: { version: 1, providers: [] } }),
  ]);
  assert.equal(personal.requests, 1);
  assert.equal(work.requests, 0);
  for (const lifecycle of ["runtime-boundary", "reload-denied", "compaction-control", "compaction-denied", "resume-denied"]) {
    await scenario(lifecycle, { lifecycle });
  }
  console.log(JSON.stringify({ version: metadata.version, results }, null, 2));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
