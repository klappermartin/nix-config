import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveSelection, parseDeclaration, modelParts, loadSnapshot } from "../src/config.ts";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const roles = {
  general: { description: "implementation", system: "work", tools: ["write"], mcp: true, model: "native/default", steps: 9 },
  reviewer: { description: "review", system: "inspect", tools: ["read"], mcp: false, reviewer: true },
};
const layer = (agents: unknown, source = "fixture") => ({ source, value: { version: 1, agents } });

test("native defaults survive inheritance and fresh preferences clear both fields", () => {
  const inherited = resolveSelection(roles, [layer("inherit")]);
  assert.equal(inherited.agents.general.model, "native/default");
  assert.equal(inherited.agents.general.steps, 9);
  const selection = resolveSelection(roles, [
    layer({ general: { model: "fixture/research", steps: 3 }, reviewer: {} }),
    layer({ general: "inherit" }, "child"),
    layer({ general: {} }, "grandchild"),
  ]);
  assert.deepEqual(Object.keys(selection.agents), ["general"]);
  assert.equal(selection.agents.general.model, "session");
  assert.equal(selection.agents.general.steps, undefined);
  assert.equal(selection.agents.general.source, "grandchild");
});

test("empty selection denies dispatch; excluded inheritance fails but fresh reintroduction works", () => {
  assert.deepEqual(Object.keys(resolveSelection(roles, [layer({})]).agents), []);
  assert.throws(() => resolveSelection(roles, [layer({}), layer({ reviewer: "inherit" }, "child")]), /child.*no inherited/);
  const result = resolveSelection(roles, [layer({}), layer({ reviewer: {} })]);
  assert.deepEqual(Object.keys(result.agents), ["reviewer"]);
  assert.deepEqual(result.agents.reviewer.tools, ["read"]);
});

test("configuration rejects unknown roles, fields, variants and invalid turn limits", () => {
  assert.throws(() => resolveSelection(roles, [layer({ unknown: {} }, "bad")]), /bad.*unknown role/);
  for (const preference of [{ steps: 0 }, { steps: 1.5 }, { steps: Number.MAX_SAFE_INTEGER + 1 }, { model: "x/y#careful" }, { tools: [] }]) {
    assert.throws(() => resolveSelection(roles, [layer({ general: preference })]));
  }
  assert.throws(() => parseDeclaration({ version: 1, providers: [] }, "bad"), /unknown/);
  assert.throws(() => parseDeclaration({ version: 1, workflow: ["work"] }, "bad"), /workflow/);
  assert.deepEqual(modelParts("provider/org/model"), { provider: "provider", id: "org/model" });
});

test("trusted canonical ancestors, external locations, edits and deletions stay isolated", (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-locations-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const agent = join(root, "agent");
  const work = join(root, "work/project");
  const external = join(root, "external-worktree");
  for (const dir of [agent, work, external, join(root, "work/.pi"), join(external, ".pi")]) mkdirSync(dir, { recursive: true });
  const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value));
  write(join(agent, "roles.json"), roles);
  write(join(root, "work/.pi/delegation.json"), { version: 1, workflow: "work", agents: { reviewer: { steps: 2 } } });
  write(join(external, ".pi/delegation.json"), { version: 1, workflow: "personal", agents: { general: {} } });
  const alias = join(root, "alias");
  symlinkSync(work, alias);
  const first = loadSnapshot(alias, agent, true);
  assert.equal(first.workflow, "work");
  assert.equal(first.agents.reviewer.steps, 2);
  assert.equal(loadSnapshot(external, agent, true).workflow, "personal");
  assert.equal(loadSnapshot(work, agent, false).workflow, null);
  const declaration = join(root, "work/.pi/delegation.json");
  writeFileSync(declaration, "{");
  const invalid = loadSnapshot(work, agent, true);
  assert.deepEqual(invalid.agents, {});
  assert.match(invalid.error ?? "", /invalid JSON/);
  assert.equal(loadSnapshot(external, agent, true).workflow, "personal");
  rmSync(declaration);
  assert.equal(loadSnapshot(work, agent, true).workflow, null);
  assert.equal(first.workflow, "work", "Previously resolved snapshots are not mutated");
});
