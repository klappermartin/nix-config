import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ConfigGetOutput } from "@opencode/client";
import { parseOptions, type Declaration } from "./config";

export const pluginID = "directory.delegation";
export const packageName = "opencode-directory-delegation";

// Consume native entries, never independently discover ancestor files.
export async function declarations(
  entries: ConfigGetOutput, directory: string, installed: string,
): Promise<Declaration[]> {
  const canonical = await realpath(installed);
  const result: Declaration[] = [];
  for (const [layer, entry] of entries.entries()) {
    if (entry.type !== "document") continue;
    for (const [index, plugin] of (entry.info.plugins ?? []).entries()) {
      const target = typeof plugin === "string" ? plugin : plugin.package;
      if (target.startsWith("-") || target === "*" || target.endsWith(".*")) continue;
      let matches = target === packageName || target === pluginID;
      const path = target.startsWith("file://") ? fileURLToPath(target)
        : isAbsolute(target) ? target
        : target.startsWith("./") || target.startsWith("../")
          ? resolve(entry.path ? dirname(entry.path) : directory, target) : undefined;
      if (path) {
        // Unrelated removed plugin paths need not exist. The installed plugin's
        // canonical directory is the identity, including Home Manager symlinks.
        matches = await realpath(path).then((value) => value === canonical, () => false);
      }
      if (!matches) continue;
      const source = `${entry.path ?? `native-document[${layer}]`}#plugins[${index}]`;
      result.push({ source, options: parseOptions(
        typeof plugin === "string" ? {} : plugin.options ?? {}, source,
      ) });
    }
  }
  return result;
}
