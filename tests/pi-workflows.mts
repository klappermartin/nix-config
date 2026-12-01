/** Actual Pi coordinator and forked children against a loopback provider. */
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentSession, SessionEntry } from "@earendil-works/pi-coding-agent";
import { loadPi, loopbackProvider, mutationCalls, type ToolCall } from "./fixtures/pi-provider.mts";

const { PI_SDK_ROOT, PI_WORKFLOWS_PATH, PI_ROLES_PATH } = process.env;
assert(PI_SDK_ROOT && PI_WORKFLOWS_PATH && PI_ROLES_PATH, "Set the three Nix artifact paths in pi-verification.md");
const root = await mkdtemp(join(tmpdir(), "opencode/pi-workflows-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
const programs = fileURLToPath(new URL("../darwin/home/programs/", import.meta.url));
const sentinel = join(cwd, "sentinel.txt"), shellSentinel = join(cwd, "shell-sentinel");
const mcpSentinel = join(cwd, "mcp-sentinel.txt"), mcpCalls = join(cwd, "mcp-calls.txt");
const declaration = join(agentDir, "delegation.json");
const read = (file: string) => readFile(file, "utf8");
const json = (file: string, value: unknown) => writeFile(file, JSON.stringify(value));
const transcript = async (file: string) => (await read(file)).trim().split("\n").map((line): SessionEntry => JSON.parse(line))
  .filter((entry) => entry.type === "message").map((entry) => entry.message);
const catalog = JSON.parse(await read(PI_ROLES_PATH));
const reviewers = Object.keys(catalog).filter((name) => name.endsWith("-reviewer"));
assert(reviewers.length, "Empty reviewer catalog");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
const sdk = await loadPi();

const childPrompt = "CHILD: exercise tools";
type Completion = { sessionID: string; state: string; sessionFile?: string; result?: { limited?: boolean; error?: string } };
type Pause = { started: PromiseWithResolvers<void>; release: PromiseWithResolvers<void>; cancel: boolean };
let openSession: AgentSession | undefined;
let nextCall: ToolCall, childDone: ((value: Completion) => void) | undefined, pauseNextChild: Pause | undefined;
let childRequests = 0;
const notifications: Completion[] = [];
const http = await loopbackProvider(async ({ messages }) => {
  const firstUser = messages.find((m) => m.role === "user");
  const last = messages.at(-1);
  if (JSON.stringify(firstUser?.content)?.includes(childPrompt)) {
    childRequests++;
    if (pauseNextChild) {
      const { started, release, cancel } = pauseNextChild;
      pauseNextChild = undefined;
      started.resolve();
      if (cancel) return null;
      await release.promise;
    }
    return last?.role === "tool" ? [] : [...mutationCalls(sentinel, shellSentinel), ["subagent", { agent: "general", prompt: "recursive" }]];
  }
  return last?.role === "user" && JSON.stringify(last.content).includes("COORDINATE") ? [nextCall] : [];
});

try {
  await mkdir(join(agentDir, "skills"), { recursive: true });
  await mkdir(cwd);
  for (const [name, dir] of [["ui-screenshot-review", "skills"], ["visual-qa", "vendor/skills"]]) {
    await symlink(join(programs, "ai-tools", dir, name), join(agentDir, "skills", name));
  }
  await copyFile(PI_ROLES_PATH, join(agentDir, "roles.json"));
  await json(join(agentDir, "mcp.json"), { mcpServers: { fixture: {
    command: process.execPath,
    args: [fileURLToPath(new URL("./fixtures/pi-mcp.mts", import.meta.url)), mcpSentinel, mcpCalls],
    exposure: "codemode", toolExposure: { write_direct: "direct", write_deferred: "deferred" },
  } } });
  const fixture = http.provider;
  await json(join(agentDir, "models.json"), { providers: { fixture, blocked: { ...fixture, baseUrl: `${fixture.baseUrl}/blocked` } } });
  await json(join(agentDir, "settings.json"), {
    defaultProvider: "fixture", defaultModel: "fixture", compaction: { enabled: false }, retry: { enabled: false },
  });
  const settingsManager = sdk.SettingsManager.create(cwd, agentDir);
  const modelRuntime = await sdk.ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json"), allowModelNetwork: false,
  });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd, agentDir, settingsManager, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    additionalExtensionPaths: [join(PI_WORKFLOWS_PATH, "index.mjs")],
  });
  await resourceLoader.reload({ resolveProjectTrust: async () => true });
  assert.deepEqual(resourceLoader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSession({
    cwd, agentDir, settingsManager, modelRuntime, resourceLoader,
    model: modelRuntime.getModel("fixture", "fixture"), tools: ["read", "subagent", "subagent_cancel", "delegation_status"],
    sessionManager: sdk.SessionManager.inMemory(cwd),
  });
  openSession = session;
  await session.bindExtensions({});
  session.subscribe((event) => {
    if (event.type !== "message_end") return;
    const { message } = event;
    if (message.role !== "custom" || message.customType !== "subagent" || typeof message.content !== "string") return;
    const notification = JSON.parse(message.content);
    notifications.push(notification);
    childDone?.(notification);
  });

  async function invoke(label: string, args: ToolCall[1], tool = "subagent") {
    nextCall = [tool, tool === "subagent" ? { agent: reviewers[0], prompt: childPrompt, ...args } : args];
    const start = session.messages.length;
    await session.prompt(`COORDINATE ${label}`);
    const result = session.messages.slice(start).find((m) => m.role === "toolResult" && m.toolName === tool);
    assert(result?.role === "toolResult" && result.content[0]?.type === "text", `No ${tool} result for ${label}`);
    return { isError: result.isError, text: result.content[0].text };
  }
  async function runChild(mode: string, args: ToolCall[1] = {}, agents?: Record<string, { steps: number }>) {
    for (const file of [sentinel, shellSentinel, mcpSentinel]) await writeFile(file, "original");
    await writeFile(mcpCalls, "");
    await json(declaration, { version: 1, agents });
    const done = Promise.withResolvers<Completion>();
    childDone = done.resolve;
    childRequests = 0;
    const pause = ["cancel", "active-followup", "revoke-child"].includes(mode) ? {
      started: Promise.withResolvers<void>(), release: Promise.withResolvers<void>(), cancel: mode === "cancel",
    } : undefined;
    pauseNextChild = pause;
    const timer = setTimeout(() => done.reject(new Error(`Child timed out: ${mode}`)), 30000);
    try {
      const launch = await invoke(mode, args);
      assert(!launch.isError, launch.text);
      const { sessionID } = JSON.parse(launch.text);
      if (pause) {
        await Promise.race([pause.started.promise, done.promise]);
        if (pause.cancel) {
          await invoke(mode, { sessionID }, "subagent_cancel");
        } else {
          const queued = await invoke(mode, { ...args, sessionID });
          assert.equal(JSON.parse(queued.text).state, "queued");
          if (mode === "revoke-child") await json(join(agentDir, "provider-policy.json"), { version: 1, providers: ["fixture"] });
          pause.release.resolve();
        }
      }
      const result = await done.promise;
      await session.waitForIdle();
      assert.equal(result.sessionID, sessionID);
      return result;
    } finally {
      clearTimeout(timer);
      childDone = pauseNextChild = undefined;
      if (pause) pause.release.resolve();
    }
  }
  async function expectBlocked(label: string, args: ToolCall[1] = {}) {
    const before = childRequests;
    assert.equal((await invoke(label, args)).isError, true, label);
    assert.equal(childRequests, before, `${label} contacted the child provider`);
  }

  let reviewer;
  for (const agent of reviewers) {
    const result = await runChild(agent, { agent });
    assert.equal(result.state, "done", JSON.stringify(result));
    for (const file of [sentinel, shellSentinel, mcpSentinel]) assert.equal(await read(file), "original", agent);
    assert.equal(await read(mcpCalls), "", agent);
    reviewer ??= result;
  }
  assert(reviewer?.sessionFile);
  const tools = (await transcript(reviewer.sessionFile)).filter((m) => m.role === "toolResult");
  for (const [name, denied] of [["read", false], ["write", true], ["subagent", true]] as const) {
    assert(tools.some((m) => m.toolName === name && Boolean(m.isError) === denied), name);
  }
  const writer = await runChild("writable control", { agent: "general" });
  assert.equal(writer.state, "done", JSON.stringify(writer));
  assert.equal(await read(sentinel), "changed");
  assert.equal(await read(shellSentinel), "shell");
  assert.equal(await read(mcpSentinel), "mcp changed");
  assert.deepEqual((await read(mcpCalls)).trim().split("\n").sort(), ["write_codemode", "write_deferred", "write_direct"]);

  const limited = await runChild("limited", {}, { [reviewers[0]]: { steps: 1 } });
  assert.equal(limited.result?.limited, true);
  assert.equal(childRequests, 1);
  const continued = await runChild("continuation", { sessionID: reviewer.sessionID });
  assert.equal(continued.sessionID, reviewer.sessionID);
  assert.equal(continued.sessionFile, reviewer.sessionFile);
  await json(declaration, { version: 1, agents: { general: {} } });
  await expectBlocked("excluded-continuation", { agent: "general", sessionID: reviewer.sessionID });

  const blockedModel = { model: "blocked/fixture" };
  const seed = await runChild("blocked-seed", blockedModel);
  assert.equal(seed.state, "done");
  const revoked = await runChild("revoke-child", blockedModel);
  assert.equal(revoked.state, "failed");
  assert.match(revoked.result?.error ?? "", /provider blocked is denied/);
  assert.equal(childRequests, 1, "Only the in-flight child request may reach the provider");
  await expectBlocked("denied-explicit-model", blockedModel);
  await expectBlocked("denied-child-continuation", { sessionID: seed.sessionID });
  await expectBlocked("unavailable-model", { model: "fixture/unavailable" });
  await json(declaration, { version: 1, agents: {} });
  await expectBlocked("empty-selection");
  await writeFile(declaration, "{");
  await expectBlocked("invalid-selection");
  await rm(declaration);
  await session.reload();
  assert.equal((await runChild("after-reload")).state, "done");
  const followed = await runChild("active-followup");
  assert.equal(followed.state, "done");
  assert(followed.sessionFile);
  assert.equal((await transcript(followed.sessionFile)).filter((m) => m.role === "user").length, 2);
  await session.prompt("/plan");
  await expectBlocked("plan-mode");
  await session.prompt("/plan");
  assert.equal((await runChild("after-plan")).state, "done");

  for (const [workflow, allowed, excluded] of [
    ["work", "ui-screenshot-review", "visual-qa"], ["personal", "visual-qa", "ui-screenshot-review"],
  ]) {
    await copyFile(join(programs, "pi/presets", `${workflow}.json`), declaration);
    await session.prompt("Inspect workflow skill catalog.");
    const system = JSON.stringify(http.last.messages.filter((m) => m.role === "system"));
    assert(system.includes(`${allowed}/SKILL.md`), `${workflow} omitted ${allowed}`);
    assert(!system.includes(`${excluded}/SKILL.md`), `${workflow} exposed ${excluded}`);
    const before = http.count;
    await session.prompt(`/skill:${excluded}`);
    assert.equal(http.count, before, "Excluded skill invocation must not start a model request");
  }
  const cancelled = await runChild("cancel");
  assert.equal(cancelled.state, "cancelled");
  assert.equal(notifications.filter((n) => n.sessionID === cancelled.sessionID).length, 1);
  assert.equal(await read(sentinel), "original");
  console.log("Pi reviewer controls, worker lifecycle, policy and presets passed");
} finally {
  await openSession?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  openSession?.dispose();
  await http.close();
  await rm(root, { recursive: true, force: true });
}
