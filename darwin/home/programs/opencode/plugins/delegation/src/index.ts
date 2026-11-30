import { define } from "@opencode/plugin/promise/plugin";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { install } from "./runtime";
import { pluginID } from "./sources";

export default define({
  id: pluginID,
  async setup(ctx) {
    return install(ctx, fileURLToPath(new URL("../", import.meta.url)),
      await readFile(new URL("./contract.md", import.meta.url), "utf8"));
  },
});
