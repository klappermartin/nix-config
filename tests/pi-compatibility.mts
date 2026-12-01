/** Stock Pi and the packaged request guard, with disposable state and loopback HTTP. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import type { AgentSession, CreateAgentSessionOptions, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
import { loadPi, loopbackProvider } from "./fixtures/pi-provider.mts";

const sdkRoot = process.env.PI_SDK_ROOT ?? join(dirname(dirname(
  await realpath(execFileSync("which", ["pi"], { encoding: "utf8" }).trim()),
)), "lib/node_modules/pi-monorepo");
assert(process.env.PI_WORKFLOWS_PATH, "Set PI_WORKFLOWS_PATH to the built workflow package");
const { providerPolicyExtension } = await import(pathToFileURL(join(process.env.PI_WORKFLOWS_PATH, "provider-policy-extension.mjs")).href);
const sdk = await loadPi(sdkRoot);
const scratchRoot = join(tmpdir(), "opencode");
await mkdir(scratchRoot, { recursive: true });
const scratch = await mkdtemp(join(scratchRoot, "pi-compatibility-"));

async function scenario(name: string, { guard = true, providers }: { guard?: boolean; providers?: string[] } = {}) {
  const cwd = join(scratch, name);
  const agentDir = join(cwd, "agent");
  await mkdir(agentDir, { recursive: true });
  const setPolicy = (providers: string[]) => writeFile(join(agentDir, "provider-policy.json"), JSON.stringify({ version: 1, providers }));
  if (providers) await setPolicy(providers);
  const http = await loopbackProvider();
  async function freshRuntime() {
    const runtime = await sdk.ModelRuntime.create({
      authPath: join(agentDir, "auth.json"), modelsPath: null, modelsStorePath: join(agentDir, "models-store.json"),
      refreshOnCreate: false, allowModelNetwork: false,
    });
    runtime.registerProvider("fixture", http.provider);
    return runtime;
  }
  const settingsManager = sdk.SettingsManager.inMemory({
    compaction: { enabled: false, keepRecentTokens: 1, reserveTokens: 1024 }, retry: { enabled: false },
  });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd, agentDir, settingsManager,
    noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
    extensionFactories: guard ? [providerPolicyExtension(agentDir)] : [],
  });
  let session: AgentSession | undefined;
  async function start(modelRuntime: ModelRuntime, sessionManager: SessionManager, model?: CreateAgentSessionOptions["model"]) {
    const { session } = await sdk.createAgentSession({
      cwd, agentDir, modelRuntime, model, sessionManager, settingsManager, resourceLoader, tools: [],
    });
    await session.bindExtensions({});
    return session;
  }
  try {
    await resourceLoader.reload();
    assert.equal(resourceLoader.getExtensions().errors.length, 0);
    const modelRuntime = await freshRuntime();
    const model = modelRuntime.getModel("fixture", "fixture");
    assert(model);
    session = await start(modelRuntime, sdk.SessionManager.create(cwd, join(cwd, "sessions")), model);
    await session.prompt("Run the fixture.");
    if (name === "runtime-boundary") {
      const auth = mock.method(modelRuntime, "getAuth");
      const context = { messages: [{ role: "user" as const, content: "fixture", timestamp: Date.now() }] };
      assert.equal((await modelRuntime.completeSimple(model, context)).stopReason, "stop");
      assert(auth.mock.callCount() > 0, "positive control must resolve request auth");
      const before = http.count;
      auth.mock.resetCalls();
      await setPolicy(["router"]);
      // Re-registration can discard a per-provider wrapper, but not a runtime guard.
      modelRuntime.registerNativeProvider(modelRuntime.getProvider("fixture")!);
      assert.match((await modelRuntime.completeSimple(model, context)).errorMessage ?? "", /provider fixture is denied/);
      modelRuntime.registerProvider("fixture", http.provider);
      modelRuntime.registerProvider("late", { ...http.provider, api: "openai-responses" });
      modelRuntime.registerVirtualModel({ provider: "router", id: "auto", name: "Auto", route: () => ({ model, thinkingLevel: "off" }) });
      await modelRuntime.refresh({ allowNetwork: false });
      const routed = modelRuntime.getModel("router", "auto")!;
      const handle = { id: "fixture", modelId: model.id, provider: model.provider, api: model.api };
      for (const [result, id] of [
        [await modelRuntime.completeSimple(routed, context), "fixture"],
        [await modelRuntime.complete(modelRuntime.getModel("late", "fixture")!, context), "late"],
        [await modelRuntime.fetchDeferred(model, handle), "fixture"],
        [await modelRuntime.generateImages({ ...model, type: "image", output: ["image"] }, { input: [] }), "fixture"],
        [await modelRuntime.classify({ ...model, type: "classifier", compat: undefined }, { state: {}, questions: {} }), "fixture"],
      ] as const) {
        assert.equal(result.stopReason, "error");
        assert.match(result.errorMessage ?? "", new RegExp(`provider ${id} is denied`));
      }
      await assert.rejects(modelRuntime.cancelDeferred(model, handle), /provider fixture is denied/);
      assert.equal(auth.mock.callCount(), 0, "denied operations must stop before request auth");
      auth.mock.restore();
      assert.equal(http.count, before, "denied operations must not contact a provider");
    } else if (name === "reload-denied") {
      assert.equal(http.count, 1);
      await setPolicy([]);
      // Check the interval after the old runner shut down and before the new
      // runner can bind anything. Policy must follow the runtime across reload.
      let checked = false;
      await session.reload({ beforeSessionStart: async () => {
        const result = await modelRuntime.completeSimple(model, { messages: [] });
        assert.match(result.errorMessage ?? "", /provider fixture is denied/);
        checked = true;
      } });
      assert(checked);
      await session.prompt("Still denied after reload.");
      const last = session.messages.at(-1);
      assert(last?.role === "assistant");
      assert.match(last.errorMessage ?? "", /provider fixture is denied/);
      assert.equal(http.count, 1);
    } else if (["compaction-control", "compaction-denied", "resume-denied"].includes(name)) {
      await session.prompt("A second turn provides material to compact. ".repeat(200));
      const before = http.count;
      if (name === "compaction-control") {
        await session.compact();
        assert(http.count > before, "Compaction must reach the positive-control provider");
      } else {
        await setPolicy([]);
        if (name === "compaction-denied") {
          await assert.rejects(session.compact(), /denied/);
        } else {
          const file = session.sessionFile;
          session.dispose();
          assert(file);
          session = await start(await freshRuntime(), sdk.SessionManager.open(file));
          await session.prompt("Resumed request must be denied.");
          const last = session.messages.at(-1);
          assert(last?.role === "assistant");
          assert.equal(last.stopReason, "error");
          assert.match(last.errorMessage ?? "", /denied/);
        }
        assert.equal(http.count, before, `${name} sent a forbidden request`);
      }
    }
    return http.count;
  } finally {
    session?.dispose();
    await http.close();
  }
}

try {
  assert.equal(await scenario("stock-without-extension", { guard: false, providers: [] }), 1);
  const [personal, work] = await Promise.all([
    scenario("concurrent-personal", { providers: ["fixture"] }),
    scenario("concurrent-work", { providers: [] }),
  ]);
  assert.equal(personal, 1);
  assert.equal(work, 0);
  for (const lifecycle of ["runtime-boundary", "reload-denied", "compaction-control", "compaction-denied", "resume-denied"]) {
    await scenario(lifecycle);
  }
  console.log("Pi provider policy and session lifecycle passed");
} finally {
  await rm(scratch, { recursive: true, force: true });
}
