/** Opt-in live Ollama acceptance using only synthetic files and the generated model catalog. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { PI_SDK_ROOT, PI_MODELS_PATH, PI_WORKFLOWS_PATH } = process.env;
assert(PI_SDK_ROOT && PI_MODELS_PATH && PI_WORKFLOWS_PATH,
  "Set PI_SDK_ROOT, PI_MODELS_PATH and PI_WORKFLOWS_PATH");
const root = await realpath(await mkdtemp(join(tmpdir(), "opencode/pi-models-")));
const agentDir = join(root, "agent");
await mkdir(agentDir);
process.env.PI_CODING_AGENT_DIR = agentDir;
const sdk: typeof import("@earendil-works/pi-coding-agent") =
  await import(pathToFileURL(join(PI_SDK_ROOT, "dist/index.js")).href);
const config: { providers: { ollama: { baseUrl: string } } } = JSON.parse(await readFile(PI_MODELS_PATH, "utf8"));
assert.equal(config.providers.ollama.baseUrl, "http://localhost:11434/v1", "This fixture only calls local Ollama");
await writeFile(join(agentDir, "models.json"), JSON.stringify({ providers: { ollama: config.providers.ollama } }));
await writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers: ["ollama"] }));
await writeFile(join(agentDir, "roles.json"), "{}");
let session: import("@earendil-works/pi-coding-agent").AgentSession | undefined;
const failures: string[] = [];
type WorkerResult =
  | { type: "done"; error?: string; limited: boolean; text: string; sessionFile: string }
  | { type: "error"; error: string };
async function checkChild(id: string, file: string, worker: string) {
  const marker = randomUUID();
  await writeFile(file, `The verification token is ${marker}.\n`);
  const child = fork(worker, [], {
    cwd: root, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let result: WorkerResult | undefined;
  let stderr = "";
  assert(child.stdout && child.stderr);
  child.stdout.resume();
  child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-4000); });
  const timer = setTimeout(() => child.kill("SIGKILL"), 180000);
  try {
    const closed = new Promise<void>((resolve, reject) => {
      child.on("message", (message: WorkerResult | { type: "ready" | "finishing" }) => {
        if (message.type === "done" || message.type === "error") result = message;
      });
      child.once("error", reject);
      child.once("close", (code, signal) => {
        if (code === 0 && !signal) resolve();
        else reject(new Error(`${id}: child exited ${code}/${signal}; ${stderr}`));
      });
    });
    child.send({
      type: "start", cwd: root, agentDir, sessionDir: join(root, "children"),
      model: `ollama/${id}`, trusted: false,
      prompt: `Read ${file} with the read tool and report the verification token from that file.`,
      role: { description: "Live read-only fixture", system: "Read the assigned evidence and report findings.",
        tools: ["read"], mcp: false, reviewer: true, steps: 3, model: "session", source: "fixture" },
    });
    await closed;
    assert(result?.type === "done", JSON.stringify(result));
    assert(!result.error && !result.limited, JSON.stringify(result));
    const entries = sdk.parseSessionEntries(await readFile(result.sessionFile, "utf8"));
    assert(entries.some((entry) => entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "read" &&
      !entry.message.isError && JSON.stringify(entry.message.content).includes(marker)));
    assert(result.text.includes(marker), `${id}: child did not report its unseen token`);
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}
try {
  for (const id of process.env.PI_MODEL_IDS?.split(",") ?? ["qwen3-coder:30b", "qwen3:14b"]) {
    const marker = randomUUID();
    const file = join(root, "evidence.txt");
    await writeFile(file, `The verification token is ${marker}.\n`);
    const modelRuntime = await sdk.ModelRuntime.create({
      authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json"),
      allowModelNetwork: false, refreshOnCreate: false,
    });
    const model = modelRuntime.getModel("ollama", id);
    assert(model, `Model missing from generated catalog: ${id}`);
    const settingsManager = sdk.SettingsManager.inMemory({
      compaction: { enabled: false }, retry: { enabled: false },
    });
    const resourceLoader = new sdk.DefaultResourceLoader({
      cwd: root, agentDir, settingsManager, noExtensions: true, noSkills: true,
      noPromptTemplates: true, noThemes: true, noContextFiles: true,
      additionalExtensionPaths: [join(PI_WORKFLOWS_PATH, "index.mjs")],
      extensionFactories: [(pi) => {
        pi.on("before_provider_request", (event) => {
          const payload = event.payload as { tools?: { function?: { name: string } }[]; reasoning_effort?: string };
          console.log(JSON.stringify({ model: id, requestTools: payload.tools?.map((tool) => tool.function?.name),
            reasoning_effort: payload.reasoning_effort }));
        });
      }],
    });
    await resourceLoader.reload();
    assert.deepEqual(resourceLoader.getExtensions().errors, []);
    ({ session } = await sdk.createAgentSession({
      cwd: root, agentDir, modelRuntime, model, settingsManager, resourceLoader,
      tools: ["read"], sessionManager: sdk.SessionManager.inMemory(root),
    }));
    await session.bindExtensions({});
    const timer = setTimeout(() => { void session?.abort(); }, 180000);
    const start = Date.now();
    try {
      await session.prompt(`Use the read tool to read ${file}. Reply with only the verification token from that file.`);
      assert(session.messages.some((message) => message.role === "toolResult" && message.toolName === "read" &&
        !message.isError && JSON.stringify(message.content).includes(marker)),
        `${id}: no successful evidence read; ${session.getLastAssistantText()}`);
      assert(session.getLastAssistantText()?.includes(marker), `${id}: final answer did not use the read result`);
      await checkChild(id, file, join(PI_WORKFLOWS_PATH, "worker.mjs"));
      console.log(JSON.stringify({ model: id, toolUse: "read succeeded", answer: "matches unseen file token",
        child: "packaged read-only worker also read and reported a fresh unseen token",
        seconds: (Date.now() - start) / 1000 }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${id}: ${message}`);
      console.error(JSON.stringify({ model: id, error: message }));
    } finally {
      clearTimeout(timer);
      await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
      session.dispose();
      session = undefined;
    }
  }
  assert.deepEqual(failures, [], "Every requested local model must complete native tool use");
} finally {
  await session?.abort();
  session?.dispose();
  await rm(root, { recursive: true, force: true });
}
