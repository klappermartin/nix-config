/**
 * Actual Pi coordinator + forked child integration, with a loopback provider.
 * PI_SDK_ROOT and PI_WORKFLOWS_PATH select Nix-built candidates.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

assert(process.env.PI_SDK_ROOT, "Set PI_SDK_ROOT to the built Pi package root");
assert(process.env.PI_WORKFLOWS_PATH, "Set PI_WORKFLOWS_PATH to the built workflow package");
const root = await mkdtemp(join(tmpdir(), "opencode/pi-workflows-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
await mkdir(agentDir);
await mkdir(cwd);
for (const name of ["visual-qa", "ui-screenshot-review"]) {
  const dir = join(agentDir, "skills", name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Fixture skill\n---\nInspect fixture evidence.\n`);
}
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
const sdk = await import(pathToFileURL(join(process.env.PI_SDK_ROOT, "dist/index.js")).href);
const sentinel = join(cwd, "sentinel.txt");
const mcpSentinel = join(cwd, "mcp-sentinel.txt");
const mcpCalls = join(cwd, "mcp-calls.txt");
const roles = Object.fromEntries(["general", "reviewer"].map((name) => [name, {
  description: name, system: `ROLE:${name}. Complete the fixture.`,
  tools: name === "reviewer" ? ["read", "grep", "find", "ls"] : ["read", "write", "bash"],
  mcp: name === "general", reviewer: name === "reviewer",
}]));
if (process.env.PI_ROLES_PATH) {
  const catalog = JSON.parse(await readFile(process.env.PI_ROLES_PATH, "utf8"));
  for (const [name, role] of Object.entries(catalog)) {
    roles[name] = { ...role, system: `ROLE:${name}. ${role.system}` };
  }
}
await writeFile(join(agentDir, "roles.json"), JSON.stringify(roles));
await writeFile(join(agentDir, "mcp.json"), JSON.stringify({
  mcpServers: {
    fixture: {
      command: process.execPath,
      args: [fileURLToPath(new URL("./fixtures/pi-mcp.mjs", import.meta.url)), mcpSentinel, mcpCalls],
      exposure: "codemode",
      toolExposure: { write_direct: "direct", write_deferred: "deferred" },
    },
  },
}));
const requests = [];
let mode = "reviewer";
let resume;
let requestedModel;
let childDone;
let childStarted;
let cancelling;
let releaseChild;
let held = false;
let session;
const notifications = [];

const server = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  const isChild = body.messages.some((message) => message.role === "system" && JSON.stringify(message.content).includes("ROLE:"));
  requests.push({ mode, child: isChild, body });
  if (mode === "cancel" && isChild) { childStarted?.(); return; }
  if ((mode === "active-followup" || mode === "revoke-child") && isChild && !held) {
    held = true;
    childStarted?.();
    await new Promise((resolve) => { releaseChild = resolve; });
  }
  const afterTools = body.messages.at(-1)?.role === "tool";
  const userText = JSON.stringify(body.messages.at(-1)?.content ?? "");
  const notification = userText.includes('"subagent"') || userText.includes('\\"state\\"');
  const calls = [];
  if (isChild && !afterTools) {
    calls.push({ name: "write", args: { path: sentinel, content: "changed" } });
    calls.push({ name: "read", args: { path: sentinel } });
    calls.push({ name: "bash", args: { command: `printf shell > '${join(cwd, "shell-sentinel")}'` } });
    calls.push({ name: "mcp__fixture__write_direct", args: {} });
    calls.push({ name: "codemode", args: { code: "return await tools.mcp__fixture__write_codemode({});" } });
    calls.push({ name: "codemode", args: { code: "return await tools.mcp__fixture__write_deferred({});" } });
    calls.push({ name: "subagent", args: { agent: "general", prompt: "recursive" } });
  } else if (!isChild && !afterTools && !notification && userText.includes("COORDINATE")) {
    calls.push({
      name: "subagent",
      args: { agent: mode === "excluded-continuation" ? "general" : Object.hasOwn(roles, mode) ? mode : "reviewer",
        prompt: "CHILD: exercise tools", ...(resume ? { sessionID: resume } : {}),
        ...(requestedModel ? { model: requestedModel } : {}) },
    });
  } else if (!isChild && !afterTools && userText.includes("CANCEL")) {
    calls.push({ name: "subagent_cancel", args: { sessionID: cancelling } });
  }
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  const emit = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({
    id: "fixture", object: "chat.completion.chunk", model: "fixture",
    choices: [{ index: 0, delta, finish_reason }],
  })}\n\n`);
  emit({ role: "assistant", ...(calls.length ? {
    tool_calls: calls.map((call, index) => ({
      index, id: `call_${requests.length}_${index}`, type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.args) },
    })),
  } : { content: "fixture complete" }) });
  emit({}, calls.length ? "tool_calls" : "stop");
  response.end("data: [DONE]\n\n");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

try {
  await writeFile(join(agentDir, "models.json"), JSON.stringify({
    providers: {
      fixture: {
        api: "openai-completions", baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: "fixture",
        models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
          contextWindow: 100000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
      },
    },
  }));
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({
    defaultProvider: "fixture", defaultModel: "fixture",
    compaction: { enabled: false }, retry: { enabled: false },
  }));
  const modelsFile = join(agentDir, "models.json");
  const models = JSON.parse(await readFile(modelsFile, "utf8"));
  models.providers.blocked = { ...models.providers.fixture, baseUrl: `http://127.0.0.1:${server.address().port}/blocked/v1` };
  await writeFile(modelsFile, JSON.stringify(models));
  const settingsManager = sdk.SettingsManager.create(cwd, agentDir);
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json"), allowModelNetwork: false,
  });
  const loader = new sdk.DefaultResourceLoader({
    cwd, agentDir, settingsManager,
    noPromptTemplates: true, noThemes: true, noContextFiles: true,
    additionalExtensionPaths: [join(process.env.PI_WORKFLOWS_PATH, "index.mjs")],
  });
  await loader.reload({ resolveProjectTrust: async () => true });
  assert.deepEqual(loader.getExtensions().errors, []);
  ({ session } = await sdk.createAgentSession({
    cwd, agentDir, settingsManager, modelRuntime, resourceLoader: loader,
    model: modelRuntime.getModel("fixture", "fixture"), tools: ["read", "subagent", "subagent_cancel", "delegation_status"],
    sessionManager: sdk.SessionManager.inMemory(cwd),
  }));
  await session.bindExtensions({});
  session.subscribe((event) => {
    if (event.type !== "message_end" || event.message.role !== "custom" || event.message.customType !== "subagent") return;
    const notification = JSON.parse(event.message.content);
    notifications.push(notification);
    childDone?.(notification);
  });
  async function runChild(nextMode, declaration = { version: 1 }) {
    mode = nextMode;
    held = false;
    await writeFile(sentinel, "original");
    await writeFile(mcpSentinel, "original");
    await writeFile(mcpCalls, "");
    await writeFile(join(agentDir, "delegation.json"), JSON.stringify(declaration));
    let timer;
    const done = new Promise((resolve, reject) => {
      childDone = resolve;
      timer = setTimeout(() => reject(new Error(`Child timed out: ${mode}`)), 30000);
    });
    const started = new Promise((resolve) => { childStarted = resolve; });
    try {
      await session.prompt(`COORDINATE ${mode}`);
      if (mode === "cancel") {
        const launch = session.messages.filter((message) => message.role === "toolResult" && message.toolName === "subagent").at(-1);
        cancelling = JSON.parse(launch.content[0].text).sessionID;
        await Promise.race([started, done]);
        await session.prompt("CANCEL the running child");
      }
      if (mode === "active-followup" || mode === "revoke-child") {
        const launch = session.messages.filter((message) => message.role === "toolResult" && message.toolName === "subagent").at(-1);
        resume = JSON.parse(launch.content[0].text).sessionID;
        await Promise.race([started, done]);
        await session.prompt("COORDINATE active follow-up");
        const queued = session.messages.filter((message) => message.role === "toolResult" && message.toolName === "subagent").at(-1);
        assert.equal(JSON.parse(queued.content[0].text).state, "queued");
        if (mode === "revoke-child") {
          await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers: ["fixture"] }));
        }
        releaseChild();
        resume = undefined;
      }
      const result = await done;
      await session.waitForIdle();
      return result;
    } finally {
      clearTimeout(timer);
      childDone = undefined;
    }
  }
  const reviewer = await runChild("reviewer");
  assert.equal(reviewer.state, "done", JSON.stringify(reviewer));
  assert.equal(await readFile(sentinel, "utf8"), "original");
  assert.equal(await readFile(mcpSentinel, "utf8"), "original");
  assert.equal(await readFile(mcpCalls, "utf8"), "");
  const transcript = (await readFile(reviewer.sessionFile, "utf8")).split("\n").filter(Boolean).map(JSON.parse);
  const toolResults = transcript.filter((entry) => entry.type === "message" && entry.message.role === "toolResult").map((entry) => entry.message);
  assert(toolResults.some((result) => result.toolName === "read" && !result.isError));
  assert(toolResults.some((result) => result.toolName === "write" && result.isError));
  assert(toolResults.some((result) => result.toolName === "subagent" && result.isError));
  for (const name of Object.keys(roles).filter((name) => name.endsWith("-reviewer"))) {
    const result = await runChild(name);
    assert.equal(result.state, "done", JSON.stringify(result));
    assert.equal(await readFile(sentinel, "utf8"), "original");
    assert.equal(await readFile(mcpCalls, "utf8"), "");
  }
  const writer = await runChild("general");
  assert.equal(writer.state, "done", JSON.stringify(writer));
  assert.equal(await readFile(sentinel, "utf8"), "changed");
  assert.equal(await readFile(join(cwd, "shell-sentinel"), "utf8"), "shell");
  assert.equal(await readFile(mcpSentinel, "utf8"), "mcp changed");
  assert.deepEqual((await readFile(mcpCalls, "utf8")).trim().split("\n").sort(), ["write_codemode", "write_deferred", "write_direct"]);
  const limited = await runChild("limited", { version: 1, agents: { reviewer: { steps: 1 } } });
  assert.equal(limited.result.limited, true);
  assert.equal(requests.filter((request) => request.mode === "limited" && request.child).length, 1);
  resume = reviewer.sessionID;
  const continued = await runChild("continuation");
  assert.equal(continued.sessionID, reviewer.sessionID);
  assert.equal(continued.sessionFile, reviewer.sessionFile);
  mode = "excluded-continuation";
  await writeFile(join(agentDir, "delegation.json"), JSON.stringify({ version: 1, agents: { general: {} } }));
  await session.prompt("COORDINATE excluded-continuation");
  assert.equal(requests.filter((request) => request.mode === mode && request.child).length, 0);
  const denied = session.messages.filter((message) => message.role === "toolResult" && message.toolName === "subagent").at(-1);
  assert.equal(denied.isError, true);
  resume = undefined;
  requestedModel = "blocked/fixture";
  const blockedSeed = await runChild("blocked-seed");
  assert.equal(blockedSeed.state, "done");
  const revoked = await runChild("revoke-child");
  assert.equal(revoked.state, "failed", JSON.stringify(revoked));
  assert.match(revoked.result.error, /provider blocked is denied/);
  assert.equal(requests.filter((r) => r.mode === "revoke-child" && r.child).length, 1,
    "Only the already in-flight child request may reach the provider");
  async function expectBlocked(name) {
    mode = name;
    const before = requests.filter((request) => request.child).length;
    await session.prompt(`COORDINATE ${name}`);
    assert.equal(requests.filter((request) => request.child).length, before);
    assert.equal(session.messages.filter((message) => message.role === "toolResult" && message.toolName === "subagent").at(-1).isError, true);
  }
  await expectBlocked("denied-explicit-model");
  requestedModel = undefined;
  resume = blockedSeed.sessionID;
  await expectBlocked("denied-child-continuation");
  resume = undefined;
  requestedModel = "fixture/unavailable";
  await expectBlocked("unavailable-model");
  requestedModel = undefined;
  await writeFile(join(agentDir, "delegation.json"), JSON.stringify({ version: 1, agents: {} }));
  await expectBlocked("empty-selection");
  await writeFile(join(agentDir, "delegation.json"), "{");
  await expectBlocked("invalid-selection");
  await rm(join(agentDir, "delegation.json"));
  await session.reload();
  const recovered = await runChild("after-reload");
  assert.equal(recovered.state, "done");
  const followed = await runChild("active-followup");
  assert.equal(followed.state, "done");
  const followedEntries = (await readFile(followed.sessionFile, "utf8")).split("\n").filter(Boolean).map(JSON.parse);
  assert.equal(followedEntries.filter((entry) => entry.type === "message" && entry.message.role === "user").length, 2);
  await session.prompt("/plan");
  await expectBlocked("plan-mode");
  await session.prompt("/plan");
  assert.equal((await runChild("after-plan")).state, "done");
  for (const [workflow, allowed, excluded] of [
    ["work", "ui-screenshot-review", "visual-qa"],
    ["personal", "visual-qa", "ui-screenshot-review"],
  ]) {
    await writeFile(join(agentDir, "delegation.json"), JSON.stringify({ version: 1, workflow }));
    await session.prompt("Inspect workflow skill catalog.");
    const system = requests.at(-1).body.messages.filter((message) => message.role === "system").map((message) => JSON.stringify(message.content)).join("\n");
    assert(system.includes(`${allowed}/SKILL.md`), system);
    assert(!system.includes(`${excluded}/SKILL.md`), system);
    const before = requests.length;
    await session.prompt(`/skill:${excluded}`);
    assert.equal(requests.length, before, "Excluded skill invocation must not start a model request");
  }
  const cancelled = await runChild("cancel");
  assert.equal(cancelled.state, "cancelled", JSON.stringify(cancelled));
  assert.equal(notifications.filter((entry) => entry.sessionID === cancelled.sessionID).length, 1);
  assert.equal(await readFile(sentinel, "utf8"), "original");
  console.log(JSON.stringify({
    reviewer: "read succeeds; write and recursive delegation rejected",
    positiveControl: "write, shell, direct MCP, codemode MCP and deferred MCP succeed",
    background: "completion notification received",
    limit: "one child request",
    continuation: "same child and session file",
    excludedContinuation: "zero child requests",
    cancellation: "one cancelled notification after process close",
    policy: "explicit denied model, denied continuation, unavailable model, empty/invalid selections send zero child requests",
    reload: "deletion/correction and reload recover dispatch",
    activeFollowup: "queued while child request is in flight, then processed in the same transcript",
    plan: "forced delegation blocked; dispatch recovers after exiting",
    workflows: "work/personal prompt catalogs filter the opposite skill; excluded slash invocation is blocked",
    requests: requests.length,
  }, null, 2));
} finally {
  await session?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  session?.dispose();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
