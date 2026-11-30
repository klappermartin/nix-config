import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOptions } from "../src/config";
import { resolve, type NativeRole } from "../src/resolve";
import { declarations } from "../src/sources";
import { mkdtemp, mkdir, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const roles: NativeRole[] = [
  { id: "general", mode: "subagent", hidden: false, model: { providerID: "native", id: "default" }, steps: 7 },
  { id: "review", mode: "subagent", hidden: false },
  { id: "custom", mode: "all", hidden: false },
  { id: "build", mode: "primary", hidden: false },
  { id: "maintenance", mode: "subagent", hidden: true },
];
const layers = (...options: unknown[]) => options.map((value, index) => ({
  source: `layer-${index}`, options: parseOptions(value, `layer-${index}`),
}));

test("root inherits eligible native roles and their settings", () => {
  const result = resolve(roles, []);
  assert.deepEqual([...result.keys()], ["general", "review", "custom"]);
  assert.deepEqual(result.get("general")?.model, { kind: "native", model: { providerID: "native", id: "default" } });
  assert.equal(result.get("general")?.steps, 7);
  assert.deepEqual(resolve(roles, layers({}, { agents: "inherit" })), result);
});

test("three layers replace exact sets and preserve explicitly inherited preferences", () => {
  const result = resolve(roles, layers(
    { agents: { general: { model: "fixture/coder#careful", steps: 3 }, review: {} } },
    { agents: { general: "inherit" } }, {},
  ));
  assert.deepEqual([...result.keys()], ["general"]);
  assert.deepEqual(result.get("general")?.model,
    { kind: "explicit", model: { providerID: "fixture", id: "coder", variant: "careful" } });
  assert.equal(result.get("general")?.source, "layer-0");
  assert.equal(result.get("general")?.steps, 3);
});

for (const fresh of [{}, { model: "session" }, { steps: 2 }]) {
  test(`fresh ${JSON.stringify(fresh)} resets earlier preferences`, () => {
    const result = resolve(roles, layers(
      { agents: { general: { model: "fixture/old", steps: 14 } } },
      { agents: { general: fresh } },
    )).get("general");
    assert.deepEqual(result?.model, { kind: "session" });
    assert.equal(result?.steps, "steps" in fresh ? fresh.steps : undefined);
  });
}

test("empty selection denies all; only a fresh object can reintroduce an excluded role", () => {
  assert.equal(resolve(roles, layers({ agents: {} }, { agents: "inherit" })).size, 0);
  assert.deepEqual([...resolve(roles, layers({ agents: {} }, { agents: { review: {} } })).keys()], ["review"]);
  assert.throws(() => resolve(roles, layers({ agents: {} }, { agents: { review: "inherit" } })),
    /layer-1: review has no selected inherited entry/);
});

for (const target of ["unknown", "build", "maintenance"]) {
  test(`reject ineligible target ${target} with source`, () => {
    assert.throws(() => resolve(roles, layers({ agents: { [target]: {} } })), /layer-0:.*not a visible/);
  });
}

for (const invalid of [
  null, [], { agents: null }, { agent: {} }, { agents: ["general"] },
  { agents: { general: { fallback: "session" } } },
  ...[0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1].map((steps) => ({ agents: { general: { steps } } })),
  ...["inherit", "provider", "/model", "provider/", "provider/model#", "provider/model#a#b", "p/has space"]
    .map((model) => ({ agents: { general: { model } } })),
]) {
  test(`schema rejects ${JSON.stringify(invalid)}`, () => {
    assert.throws(() => parseOptions(invalid, "project.json"), /project.json:/);
  });
}

test("native source order and canonical directory identity preserve declaration boundaries", async () => {
  const root = await mkdtemp(join(tmpdir(), "delegation-sources-"));
  try {
    const installed = join(root, "installed");
    await mkdir(installed);
    await symlink(installed, join(root, "alias"));
    const result = await declarations([
      { type: "document", path: join(root, "opencode.json"), info: {
        plugins: [{ package: "./alias", options: { agents: { general: {} } } }],
      } },
      { type: "directory", path: root },
      { type: "document", path: join(root, "child.json"), info: {
        plugins: [
          { package: "/missing-unrelated", options: { invalid: true } },
          { package: pathToFileURL(installed).href, options: { agents: {} } },
        ],
      } },
    ], root, installed);
    assert.equal(result.length, 2);
    assert.equal(resolve(roles, result).size, 0);
    assert.match(result[1].source, /child.json#plugins\[1\]$/);
  } finally {
    await rm(root, { recursive: true });
  }
});
