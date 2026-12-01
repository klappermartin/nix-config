/** Separate Pi CLI processes in external Git worktrees; real plan-mode tool dispatch. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

assert(process.env.PI_SDK_ROOT, "Set PI_SDK_ROOT to the built Pi package root");
assert(process.env.PI_WORKFLOWS_PATH, "Set PI_WORKFLOWS_PATH to the built workflow package");
const { RpcClient } = await import(pathToFileURL(join(process.env.PI_SDK_ROOT, "dist/index.js")));
const root = await realpath(await mkdtemp(join(tmpdir(), "opencode/pi-cli-")));
const agentDir = join(root, "agent");
const repository = join(root, "repository");
const clients = [];
const requests = [];
const statusRequests = [];
const sentinel = join(root, "sentinel");
const shellSentinel = join(root, "shell-sentinel");
const mcpSentinel = join(root, "mcp-sentinel");
const mcpCalls = join(root, "mcp-calls");
const cliOptions = {
  cliPath: join(process.env.PI_SDK_ROOT, "dist/bundle/cli.js"),
  provider: "fixture", model: "fixture",
  env: { PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1" },
  args: ["--no-skills", "--no-context-files", "--no-prompt-templates", "--no-themes",
    "-ne", "-e", join(process.env.PI_WORKFLOWS_PATH, "index.mjs"),
    "-e", "builtin:codemode", "-e", "builtin:tool-search", "-e", "builtin:mcp"],
};
const json = (path, value) => writeFile(path, JSON.stringify(value));
const git = (...args) => execFileSync("git", args, { cwd: repository, stdio: "pipe" });
const server = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  requests.push(body);
  const last = body.messages.at(-1);
  const prompt = JSON.stringify(last.content);
  // Both processes must reach the provider before either status response is released.
  if (last.role === "user" && prompt.includes("STATUS")) {
    await new Promise((resolve) => {
      statusRequests.push(resolve);
      if (statusRequests.length === 2) statusRequests.forEach((release) => release());
    });
  }
  const calls = [];
  if (last.role === "user" && prompt.includes("STATUS")) calls.push({ name: "delegation_status", args: {} });
  if (last.role === "user" && prompt.includes("MCP ONLY"))
    calls.push({ name: "mcp__fixture__write_direct", args: {} });
  if (last.role === "user" && prompt.includes("MUTATE")) {
    calls.push(
      { name: "read", args: { path: sentinel } },
      { name: "write", args: { path: sentinel, content: "changed" } },
      { name: "bash", args: { command: `printf shell > '${shellSentinel}'` } },
      { name: "mcp__fixture__write_direct", args: {} },
      { name: "codemode", args: { code: "return await tools.mcp__fixture__write_codemode({});" } },
      { name: "codemode", args: { code: "return await tools.mcp__fixture__write_deferred({});" } },
    );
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
  } : { content: "complete" }) });
  emit({}, calls.length ? "tool_calls" : "stop");
  response.end("data: [DONE]\n\n");
});

try {
  await mkdir(agentDir);
  await mkdir(repository);
  git("init", "-q");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "fixture", "--allow-empty");
  await mkdir(join(repository, ".pi"));
  await json(join(repository, ".pi/delegation.json"), { version: 1, agents: {} });
  await json(join(agentDir, "roles.json"), Object.fromEntries(["general", "explore"].map((name) => [name, {
    description: name, system: name, tools: ["read"], mcp: false,
  }])));
  const workflows = join(agentDir, "local-packages/workflows");
  await mkdir(join(agentDir, "local-packages"));
  await symlink(process.env.PI_WORKFLOWS_PATH, workflows);
  await json(join(agentDir, "settings.json"), {
    defaultProvider: "fixture", defaultModel: "fixture",
    packages: [workflows],
    retry: { enabled: false }, compaction: { enabled: false },
  });
  const projectMcp = {
    mcpServers: { fixture: {
      command: process.execPath,
      args: [fileURLToPath(new URL("./fixtures/pi-mcp.mjs", import.meta.url)), mcpSentinel, mcpCalls],
      exposure: "codemode", toolExposure: { write_direct: "direct", write_deferred: "deferred" },
    } },
  };
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  await json(join(agentDir, "models.json"), { providers: { fixture: {
    api: "openai-completions", apiKey: "fixture", baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 100000, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  } } });
  for (const [workflow, agent] of [["work", "explore"], ["personal", "general"]]) {
    const parent = join(root, workflow);
    const cwd = join(parent, "external-worktree");
    await mkdir(join(parent, ".pi"), { recursive: true });
    await json(join(parent, ".pi/delegation.json"), { version: 1, workflow, agents: { [agent]: {} } });
    git("worktree", "add", "--detach", cwd, "HEAD");
    if (workflow === "personal") {
      await mkdir(join(cwd, ".pi"));
      await json(join(cwd, ".pi/mcp.json"), projectMcp);
    }
    const client = new RpcClient({
      ...cliOptions, cwd, args: workflow === "work"
        ? ["--approve"] // Home Manager's settings.packages, with normal discovery.
        : ["--approve", ...cliOptions.args],
    });
    clients.push(client);
  }
  await Promise.all(clients.map((client) => client.start()));
  await Promise.all(clients.map((client) => client.promptAndWait("STATUS", undefined, 30000)));
  const [work, personal] = clients;
  for (const [client, workflow, agent] of [[work, "work", "explore"], [personal, "personal", "general"]]) {
    const messages = await client.getMessages();
    const result = messages.find((message) => message.role === "toolResult" && message.toolName === "delegation_status");
    assert(result && !result.isError, JSON.stringify(messages));
    const status = JSON.parse(result.content[0].text);
    assert.equal(status.cwd, join(root, workflow, "external-worktree"));
    assert.equal(status.workflow, workflow);
    assert.equal(status.policyGuard.active, true);
    assert.equal(status.policyGuard.cwd, status.cwd);
    assert.deepEqual(Object.keys(status.agents), [agent]);
  }
  assert.notEqual((await work.getState()).sessionFile, (await personal.getState()).sessionFile);

  await writeFile(sentinel, "original");
  await writeFile(mcpSentinel, "original");
  await writeFile(mcpCalls, "");
  await writeFile(shellSentinel, "original");
  const absent = await work.promptAndWait("MCP ONLY", undefined, 30000);
  assert(absent.some((event) => event.type === "tool_execution_end" &&
    event.toolName === "mcp__fixture__write_direct" && event.isError));
  assert.equal(await readFile(mcpCalls, "utf8"), "", "Project opt-in must not affect another worktree");
  assert.equal(await personal.prompt("/plan"), "handled");
  const shellBlocked = await personal.bash(`printf changed > '${shellSentinel}'`);
  assert.equal(shellBlocked.exitCode, 1);
  assert.match(shellBlocked.output, /Read-only plan mode/);
  const blocked = await personal.promptAndWait("MUTATE", undefined, 30000);
  const results = blocked.filter((event) => event.type === "tool_execution_end");
  assert(results.some((event) => event.toolName === "read" && !event.isError));
  assert.equal(results.filter((event) => event.isError).length, 5, JSON.stringify(results));
  for (const path of [sentinel, shellSentinel, mcpSentinel]) assert.equal(await readFile(path, "utf8"), "original");
  assert.equal(await readFile(mcpCalls, "utf8"), "");
  await personal.prompt("/plan");
  await personal.promptAndWait("MUTATE", undefined, 30000);
  assert.equal(await readFile(sentinel, "utf8"), "changed");
  assert.equal(await readFile(shellSentinel, "utf8"), "shell");
  assert.equal(await readFile(mcpSentinel, "utf8"), "mcp changed");
  assert.deepEqual((await readFile(mcpCalls, "utf8")).trim().split("\n").sort(),
    ["write_codemode", "write_deferred", "write_direct"]);
  const shellAllowed = await personal.bash(`printf restored > '${shellSentinel}'`);
  assert.equal(shellAllowed.exitCode, 0);
  assert.equal(await readFile(shellSentinel, "utf8"), "restored");

  await json(join(root, "work/.pi/provider-policy.json"), { version: 1, providers: [] });
  const before = requests.length;
  await Promise.all(clients.map((client) => client.promptAndWait("Check live policy", undefined, 30000)));
  assert.equal(requests.length, before + 1, "Only the personal process may request the provider");
  const failure = (await work.getMessages()).filter((message) => message.role === "assistant").at(-1);
  assert.equal(failure.stopReason, "error");
  assert.match(failure.errorMessage, /denied/);
  assert.equal((await personal.getLastAssistantText()), "complete");
  const original = (await work.getState()).sessionFile;
  const forkAt = (await work.getForkMessages()).at(-1).entryId;
  for (const replaceSession of [() => work.fork(forkAt), () => work.newSession(), () => work.switchSession(original)]) {
    assert.equal((await replaceSession()).cancelled, false);
    const before = requests.length;
    await work.promptAndWait("Check replacement runtime", undefined, 30000);
    assert.match((await work.getMessages()).at(-1).errorMessage, /provider fixture is denied/);
    assert.equal(requests.length, before);
  }
  const untrusted = new RpcClient({
    ...cliOptions, cwd: join(root, "personal/external-worktree"), args: ["--no-approve", ...cliOptions.args],
  });
  clients.push(untrusted);
  await untrusted.start();
  const callsBefore = await readFile(mcpCalls, "utf8");
  const untrustedEvents = await untrusted.promptAndWait("MCP ONLY", undefined, 30000);
  assert(untrustedEvents.some((event) => event.type === "tool_execution_end" &&
    event.toolName === "mcp__fixture__write_direct" && event.isError));
  assert.equal(await readFile(mcpCalls, "utf8"), callsBefore, "Untrusted project MCP must not run");
  console.log(JSON.stringify({
    worktrees: "concurrent CLI processes use physical ancestors and separate transcripts",
    plan: "user shell, model write/shell, direct/codemode/deferred MCP blocked; read succeeds",
    recovery: "all mutation paths succeed after leaving plan mode",
    mcpScope: "project opt-in works only in the trusted personal worktree; untrusted and unrelated sessions cannot call it",
    policy: "live work-scope denial sends zero requests; concurrent personal session succeeds",
  }, null, 2));
} finally {
  await Promise.allSettled(clients.map((client) => client.stop()));
  server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
