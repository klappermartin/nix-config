import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { assertProviderAllowed } from "../src/provider-policy.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "pi-policy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const agent = join(root, "agent");
  const work = join(root, "work");
  const personal = join(root, "personal");
  for (const path of [agent, work, personal]) mkdirSync(path);
  const write = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data));
  return { root, agent, work, personal, write };
}

test("scope denial is request-time, canonical, and does not match sibling prefixes", (t) => {
  const { root, agent, work, personal, write } = fixture(t);
  const file = join(agent, "provider-policy.json");
  write(file, { version: 1, scopes: [{ path: work, providers: ["work-model"] }] });
  assertProviderAllowed(personal, agent, "personal-model");
  assertProviderAllowed(work, agent, "work-model");
  assert.throws(() => assertProviderAllowed(work, agent, "personal-model"), /is denied/);
  const alias = join(root, "alias");
  symlinkSync(work, alias);
  assert.throws(() => assertProviderAllowed(alias, agent, "personal-model"), /is denied/);
  const sibling = `${work}-other`;
  mkdirSync(sibling);
  assertProviderAllowed(sibling, agent, "personal-model");
  write(file, { version: 1, providers: [] });
  assert.throws(() => assertProviderAllowed(personal, agent, "personal-model"), /is denied/);
});

test("project policies narrow global/private policy and invalid edits fail closed", (t) => {
  const { agent, work, write } = fixture(t);
  write(join(agent, "provider-policy.json"), { version: 1, providers: ["a", "b"] });
  write(join(agent, "provider-policy.local.json"), { version: 1, providers: ["a"] });
  mkdirSync(join(work, ".pi"));
  const project = join(work, ".pi/provider-policy.json");
  write(project, { version: 1, providers: ["a", "b", "c"] });
  assertProviderAllowed(work, agent, "a");
  assert.throws(() => assertProviderAllowed(work, agent, "b"), /is denied/);
  assert.throws(() => assertProviderAllowed(work, agent, "c"), /is denied/);
  writeFileSync(project, "{");
  assert.throws(() => assertProviderAllowed(work, agent, "a"), /invalid provider policy JSON/);
  write(project, { version: 1, provider: ["a"] });
  assert.throws(() => assertProviderAllowed(work, agent, "a"), /invalid provider policy/);
});

test("required private file and dangling policy links cannot become allow-all", (t) => {
  const { root, agent, work, write } = fixture(t);
  write(join(agent, "provider-policy.json"), { version: 1, requireLocal: true });
  assert.throws(() => assertProviderAllowed(work, agent, "a"), /required private/);
  const local = join(agent, "provider-policy.local.json");
  symlinkSync(join(root, "missing"), local);
  assert.throws(() => assertProviderAllowed(work, agent, "a"), /ENOENT/);
  rmSync(local);
  write(local, { version: 1, providers: ["a"] });
  assertProviderAllowed(work, agent, "a");
});
