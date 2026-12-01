import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { guardStatus, installProviderPolicyGuard } from "../src/provider-policy-runtime.ts";

test("reload reuses the guard; a runtime with ambiguous ownership denies both scopes", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-guard-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const agentDir = join(cwd, "agent");
  mkdirSync(agentDir);
  const runtime = { async prepareRequest(_model: { provider: string }) { return this; } };
  installProviderPolicyGuard(runtime, { cwd, agentDir });
  const guarded = runtime.prepareRequest;
  installProviderPolicyGuard(runtime, { cwd, agentDir });
  assert.equal(runtime.prepareRequest, guarded);
  assert.equal(await runtime.prepareRequest({ provider: "fixture" }), runtime);
  assert.equal(guardStatus(runtime, { cwd, agentDir: cwd }).active, false);
  assert.throws(() => installProviderPolicyGuard(runtime, { cwd, agentDir: cwd }), /another location/);
  assert.equal(guardStatus(runtime, { cwd, agentDir }).active, false);
  await assert.rejects(runtime.prepareRequest({ provider: "fixture" }), /another location/);
});

test("an unresolvable rebind cannot keep sending under the previous policy", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-guard-rebind-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const runtime = { async prepareRequest(_model: { provider: string }) { return "sent"; } };
  installProviderPolicyGuard(runtime, { cwd, agentDir: cwd });
  assert.throws(() => installProviderPolicyGuard(runtime, { cwd: join(cwd, "gone"), agentDir: cwd }), /binding failed/);
  await assert.rejects(runtime.prepareRequest({ provider: "fixture" }), /binding failed/);
});

test("an incompatible runtime cannot report successful installation", () => {
  assert.throws(() => installProviderPolicyGuard({}, { cwd: ".", agentDir: "." }), /missing ModelRuntime.prepareRequest/);
});
