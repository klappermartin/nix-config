import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, readFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

assert(process.env.PI_SDK_ROOT && process.env.PI_RESOURCE_MAP, "Set PI_SDK_ROOT and PI_RESOURCE_MAP");
const root = await mkdtemp(join(tmpdir(), "pi-resources-"));
process.env.HOME = root;
const agentDir = join(root, ".pi/agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
const sdk: typeof import("@earendil-works/pi-coding-agent") =
  await import(pathToFileURL(join(process.env.PI_SDK_ROOT, "dist/index.js")).href);
const resources: { skills: Record<string, string>; handoff: string } =
  JSON.parse(await readFile(process.env.PI_RESOURCE_MAP, "utf8"));
try {
  await mkdir(join(agentDir, "skills"), { recursive: true });
  await mkdir(join(agentDir, "prompts"));
  for (const [name, source] of Object.entries(resources.skills)) {
    await symlink(source, join(agentDir, "skills", name));
  }
  await symlink(resources.handoff, join(agentDir, "prompts/handoff.md"));
  const loader = new sdk.DefaultResourceLoader({
    cwd: root, agentDir, settingsManager: sdk.SettingsManager.inMemory({}),
    noExtensions: true, noThemes: true, noContextFiles: true,
  });
  await loader.reload();
  const { skills, diagnostics } = loader.getSkills();
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(skills.map((skill) => skill.name).sort(), Object.keys(resources.skills).sort());
  assert.equal(loader.getPrompts().prompts.filter((prompt) => prompt.name === "handoff").length, 1);
  await access(join(agentDir, "skills/lsp-setup/scripts/verify-lsp.ts"));
  await access(join(agentDir, "skills/lsp-setup/references/typescript/README.md"));
  await access(join(agentDir, "skills/visual-qa/scripts/cli.ts"));
  console.log("Pi discovered the configured skills and handoff prompt");
} finally {
  await rm(root, { recursive: true, force: true });
}
