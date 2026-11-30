import { test } from "node:test";
import assert from "node:assert/strict";
import { denied } from "../src/runtime";
import { inspect } from "../src/inspect";
import { parseOptions } from "../src/config";
import { resolve } from "../src/resolve";

test("enforcement rejects an empty or partially excluded target list", () => {
  const selected = resolve([{ id: "review", mode: "subagent", hidden: false }], []);
  assert.equal(denied(selected, ["review"]), false);
  assert.equal(denied(selected, ["review", "other"]), true);
  assert.equal(denied(selected, []), true);
  assert.equal(denied(new Map(), ["review"]), true);
});

test("diagnostic exposes preference provenance and invalid state", () => {
  const selected = resolve([{
    id: "review", mode: "subagent", hidden: false, description: "Read-only review",
  }], [{ source: "/project/opencode.json#plugins[0]", options: parseOptions({
    agents: { review: { model: "fixture/model#variant", steps: 4 } },
  }, "fixture") }]);
  const result = inspect("/project", { selection: selected, sources: ["fixture"] });
  assert.equal(result.valid, true);
  assert.equal(result.agents[0].model.kind, "explicit");
  assert.equal(result.agents[0].steps, 4);
  assert.equal(result.agents[0].source, "/project/opencode.json#plugins[0]");
  assert.equal(inspect("/project", { selection: new Map(), sources: [], error: "bad config" }).valid, false);
});
