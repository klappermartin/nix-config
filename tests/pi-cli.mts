/** Separate Pi CLI processes in external Git worktrees; real plan-mode tool dispatch. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RpcClient as Client } from "@earendil-works/pi-coding-agent";
import { loadPi, loopbackProvider, mutationCalls } from "./fixtures/pi-provider.mts";

assert(process.env.PI_SDK_ROOT, "Set PI_SDK_ROOT to the built Pi package root");
assert(process.env.PI_WORKFLOWS_PATH, "Set PI_WORKFLOWS_PATH to the built workflow package");
const { RpcClient } = await loadPi();
const root = await realpath(await mkdtemp(join(tmpdir(), "opencode/pi-cli-")));
const agentDir = join(root, "agent");
const repository = join(root, "repository");
const clients: Client[] = [];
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
const json = (path: string, value: unknown) => writeFile(path, JSON.stringify(value));
const git = (...args: string[]) => execFileSync("git", args, { cwd: repository, stdio: "pipe" });
let statusRequests = 0;
const bothReady = Promise.withResolvers<void>();
const http = await loopbackProvider(async ({ messages }) => {
  const last = messages.at(-1);
  if (last?.role !== "user") return [];
  const prompt = JSON.stringify(last.content);
  // Both processes must reach the provider before either status response is released.
  if (prompt.includes("STATUS")) {
    if (++statusRequests === 2) bothReady.resolve();
    await bothReady.promise;
    return [["delegation_status", {}]];
  }
  if (prompt.includes("MCP ONLY")) return [["mcp__fixture__write_direct", {}]];
  return prompt.includes("MUTATE") ? mutationCalls(sentinel, shellSentinel) : [];
});
const prompt = (client: Client, text: string) => client.promptAndWait(text, undefined, 30000);
async function expectNoMcp(client: Client) {
  const before = await readFile(mcpCalls, "utf8");
  const events = await prompt(client, "MCP ONLY");
  assert(events.some((e) => e.type === "tool_execution_end" && e.toolName === "mcp__fixture__write_direct" && e.isError));
  assert.equal(await readFile(mcpCalls, "utf8"), before);
}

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
      args: [fileURLToPath(new URL("./fixtures/pi-mcp.mts", import.meta.url)), mcpSentinel, mcpCalls],
      exposure: "codemode", toolExposure: { write_direct: "direct", write_deferred: "deferred" },
    } },
  };
  await json(join(agentDir, "models.json"), { providers: { fixture: http.provider } });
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
  await Promise.all(clients.map((client) => prompt(client, "STATUS")));
  const [work, personal] = clients;
  for (const [client, workflow, agent] of [[work, "work", "explore"], [personal, "personal", "general"]] as const) {
    const messages = await client.getMessages();
    const result = messages.find((message) => message.role === "toolResult" && message.toolName === "delegation_status");
    assert(result?.role === "toolResult" && !result.isError && result.content[0]?.type === "text", JSON.stringify(messages));
    const status = JSON.parse(result.content[0].text);
    assert.equal(status.cwd, join(root, workflow, "external-worktree"));
    assert.equal(status.workflow, workflow);
    assert.equal(status.policyGuard.active, true);
    assert.equal(status.policyGuard.cwd, status.cwd);
    assert.deepEqual(Object.keys(status.agents), [agent]);
  }
  assert.notEqual((await work.getState()).sessionFile, (await personal.getState()).sessionFile);

  for (const path of [sentinel, shellSentinel, mcpSentinel]) await writeFile(path, "original");
  await writeFile(mcpCalls, "");
  await expectNoMcp(work);
  assert.equal(await personal.prompt("/plan"), "handled");
  const shellBlocked = await personal.bash(`printf changed > '${shellSentinel}'`);
  assert.equal(shellBlocked.exitCode, 1);
  assert.match(shellBlocked.output, /Read-only plan mode/);
  const blocked = await prompt(personal, "MUTATE");
  const results = blocked.filter((event) => event.type === "tool_execution_end");
  assert(results.some((event) => event.toolName === "read" && !event.isError));
  assert.equal(results.filter((event) => event.isError).length, 5, JSON.stringify(results));
  for (const path of [sentinel, shellSentinel, mcpSentinel]) assert.equal(await readFile(path, "utf8"), "original");
  assert.equal(await readFile(mcpCalls, "utf8"), "");
  await personal.prompt("/plan");
  await prompt(personal, "MUTATE");
  assert.equal(await readFile(sentinel, "utf8"), "changed");
  assert.equal(await readFile(shellSentinel, "utf8"), "shell");
  assert.equal(await readFile(mcpSentinel, "utf8"), "mcp changed");
  assert.deepEqual((await readFile(mcpCalls, "utf8")).trim().split("\n").sort(),
    ["write_codemode", "write_deferred", "write_direct"]);
  const shellAllowed = await personal.bash(`printf restored > '${shellSentinel}'`);
  assert.equal(shellAllowed.exitCode, 0);
  assert.equal(await readFile(shellSentinel, "utf8"), "restored");

  await json(join(root, "work/.pi/provider-policy.json"), { version: 1, providers: [] });
  const before = http.count;
  await Promise.all(clients.map((client) => prompt(client, "Check live policy")));
  assert.equal(http.count, before + 1, "Only the personal process may request the provider");
  const failure = (await work.getMessages()).filter((message) => message.role === "assistant").at(-1);
  assert.equal(failure?.stopReason, "error");
  assert.match(failure.errorMessage ?? "", /denied/);
  assert.equal((await personal.getLastAssistantText()), "complete");
  const original = (await work.getState()).sessionFile;
  const forkAt = (await work.getForkMessages()).at(-1)?.entryId;
  assert(original && forkAt);
  for (const replaceSession of [() => work.fork(forkAt), () => work.newSession(), () => work.switchSession(original)]) {
    assert.equal((await replaceSession()).cancelled, false);
    const before = http.count;
    await prompt(work, "Check replacement runtime");
    const last = (await work.getMessages()).at(-1);
    assert(last?.role === "assistant");
    assert.match(last.errorMessage ?? "", /provider fixture is denied/);
    assert.equal(http.count, before);
  }
  const untrusted = new RpcClient({
    ...cliOptions, cwd: join(root, "personal/external-worktree"), args: ["--no-approve", ...cliOptions.args],
  });
  clients.push(untrusted);
  await untrusted.start();
  await expectNoMcp(untrusted);
  console.log("Pi CLI worktree isolation, trust, policy and plan mode passed");
} finally {
  await Promise.allSettled(clients.map((client) => client.stop()));
  await http.close();
  await rm(root, { recursive: true, force: true });
}
