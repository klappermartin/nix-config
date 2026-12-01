import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

assert(process.env.PI_SDK_ROOT && process.env.PI_MERGE_FIRST && process.env.PI_MERGE_SECOND,
  "Set PI_SDK_ROOT, PI_MERGE_FIRST and PI_MERGE_SECOND");
const root = await mkdtemp(join(tmpdir(), "pi-settings-"));
const agent = join(root, ".pi/agent");
const file = join(agent, "settings.json");
const sdk: typeof import("@earendil-works/pi-coding-agent") =
  await import(pathToFileURL(join(process.env.PI_SDK_ROOT, "dist/index.js")).href);
type StoredSettings = ReturnType<typeof sdk.SettingsManager.prototype.getGlobalSettings>;
const read = async (): Promise<StoredSettings> => JSON.parse(await readFile(file, "utf8"));
async function activate(source: string) {
  const script = (await readFile(source, "utf8")).replaceAll("/home/pi-fixture", root);
  execFileSync("bash", ["-c", script], { env: process.env, stdio: "pipe" });
}
try {
  await mkdir(agent, { recursive: true });
  await writeFile(file, JSON.stringify({
    defaultProvider: "interactive", defaultModel: "keep-me",
    enabledModels: ["old/model"], theme: "custom",
    packages: ["npm:fixture@1", "npm:user-owned@1", "./local-packages/workflows"],
  }));
  await activate(process.env.PI_MERGE_FIRST);
  let settings = await read();
  assert.equal(settings.defaultProvider, "managed");
  assert.equal(settings.defaultModel, "keep-me");
  assert.equal(settings.theme, "custom");
  assert.deepEqual(settings.enabledModels, ["managed/model"]);
  assert.deepEqual(settings.packages, ["npm:fixture@2", "npm:user-owned@1", "~/.pi/agent/local-packages/workflows"]);
  assert.equal((await lstat(file)).mode & 0o777, 0o644, "Existing file permissions are preserved");
  assert(!(await lstat(agent)).isSymbolicLink());
  const manager = sdk.SettingsManager.create(root, agent);
  manager.setDefaultProvider("pi-write");
  manager.setDefaultModel("pi-model");
  await manager.flush();
  assert.equal((await read()).defaultProvider, "pi-write");
  await activate(process.env.PI_MERGE_FIRST);
  settings = await read();
  assert.equal(settings.defaultProvider, "managed");
  assert.equal(settings.defaultModel, "pi-model");
  assert.equal(settings.packages?.length, 3);
  await activate(process.env.PI_MERGE_SECOND);
  settings = await read();
  assert.equal(settings.defaultProvider, "managed", "Removing a declaration preserves stored values");
  assert.equal(settings.defaultModel, "new-managed-model");
  const invalid = "{bad-json";
  await writeFile(file, invalid);
  await assert.rejects(activate(process.env.PI_MERGE_FIRST));
  assert.equal(await readFile(file, "utf8"), invalid);
  await rm(file);
  await activate(process.env.PI_MERGE_FIRST);
  assert.equal((await lstat(file)).mode & 0o777, 0o600, "New settings use the module's private mode");
  console.log("Native HM activation: overrides, preservation, arrays, package identity, SDK writes, reactivation, removal and invalid JSON passed");
} finally {
  await rm(root, { recursive: true, force: true });
}
