import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";

await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: "dist/index.js",
  // Ajv's bundled CJS dependencies use require for Node builtins.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
await mkdir("dist", { recursive: true });
await copyFile(process.env.DELEGATION_CONTRACT ?? "../../presets/delegation.md", "dist/contract.md");
