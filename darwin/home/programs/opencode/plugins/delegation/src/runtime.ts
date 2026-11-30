import type { Context } from "@opencode/plugin/promise/plugin";
import type { ConfigGetOutput } from "@opencode/client";
import { declarations } from "./sources";
import { resolve, type Selection } from "./resolve";
import { inspect, type Snapshot } from "./inspect";

type Registration = { dispose(): Promise<void> };
// Small native backport shipped by runtime-package.nix; feature-detected so an
// unpatched runtime fails closed without preventing the primary's direct work.
type SourceContext = Context & { config?: { get(): Promise<ConfigGetOutput> } };
const empty = (error: string): Snapshot => ({ selection: new Map(), sources: [], error });

export function denied(selection: Selection, targets: readonly string[]): boolean {
  return targets.length === 0 || targets.some((id) => !selection.has(id));
}

export async function install(ctx: SourceContext, installed: string, contract: string) {
  let snapshot: Snapshot = empty("Delegation is initializing");
  let transform: Registration | undefined;
  let inputKey = "";
  let outputKey = "";
  let pending: Promise<void> | undefined;
  let disposed = false;
  const registrations: Registration[] = [];

  async function refresh() {
    if (disposed) return;
    if (pending) return pending;
    pending = (async () => {
      try {
        if (!ctx.config?.get) throw new Error(
          "directory.delegation requires the packaged OpenCode native config-reader backport",
        );
        const entries = await ctx.config.get();
        const key = JSON.stringify(entries);
        const current = await ctx.agent.list();
        if (key === inputKey && JSON.stringify(current.data) === outputKey) return;
        // Remove our old transform before reading a native baseline. Register
        // after native startup/config transforms, which otherwise overwrite us.
        snapshot = empty("Delegation configuration is refreshing");
        await transform?.dispose();
        transform = undefined;
        const baseline = (await ctx.agent.list()).data;
        const layers = await declarations(entries, ctx.location.directory, installed);
        const next = { selection: resolve(baseline, layers), sources: layers.map((layer) => layer.source) };
        if (disposed) return;
        transform = await ctx.agent.transform((editor) => {
          for (const role of next.selection.values()) {
            if (role.model.kind === "native") continue;
            editor.update(role.id, (draft) => {
              if (role.model.kind === "explicit") {
                // Validated provider/model syntax crosses the SDK's nominal ID boundary.
                draft.model = { ...role.model.model } as NonNullable<typeof draft.model>;
              }
              else delete draft.model;
              if (role.steps === undefined) delete draft.steps;
              else draft.steps = role.steps;
            });
          }
        });
        outputKey = JSON.stringify((await ctx.agent.list()).data);
        inputKey = key;
        snapshot = next;
      } catch (error) {
        await transform?.dispose();
        transform = undefined;
        inputKey = outputKey = "";
        snapshot = empty(error instanceof Error ? error.message : String(error));
      }
    })().finally(() => { pending = undefined; });
    return pending;
  }

  registrations.push(await ctx.permission.hook("evaluate", async (event) => {
    if (event.action !== "subagent") return;
    await refresh();
    if (snapshot.error || denied(snapshot.selection, event.resources)) {
      event.effect = "deny";
      event.message = snapshot.error ?? `Delegation is unavailable for: ${event.resources.join(", ")}`;
    }
  }));
  registrations.push(await ctx.tool.hook("execute.before", async (event) => {
    if (event.tool !== "subagent") return;
    await refresh();
    // Native continuation can switch roles. Assert the OLD role as well as the
    // supplied new role, through the same native permission engine.
    const input = event.input as { sessionID?: string };
    if (input.sessionID) {
      const child = await ctx.session.get({ sessionID: input.sessionID });
      await ctx.permission.assert({
        sessionID: event.sessionID, agent: event.agent, action: "subagent",
        resources: [child.agent ?? ""],
        source: { type: "tool", messageID: event.messageID, id: event.id },
      });
    }
  }));
  registrations.push(await ctx.session.hook("context", async (event) => {
    await refresh();
    const session = await ctx.session.get({ sessionID: event.sessionID });
    const tool = event.tools.subagent;
    if (tool) {
      if (snapshot.error || snapshot.selection.size === 0) delete event.tools.subagent;
      else {
        tool.description = "Delegate a bounded assignment to an available native subagent. "
          + "Children run in the background and notify you when idle. Reuse sessionID for follow-ups. "
          + "Do not poll, sleep, or duplicate their work. An explicit model argument overrides the role preference.\n\n"
          + "Available subagents:\n" + [...snapshot.selection.values()]
            .map((role) => `- ${role.id}: ${role.description}`).join("\n");
      }
    }
    if (session.parentID) return;
    const details = snapshot.error
      ? `Delegation is blocked: ${snapshot.error}. Continue direct work; report missing independent reviews.`
      : `Available delegation roles:\n${[...snapshot.selection.values()]
        .map((role) => `- ${role.id}: ${role.description}`).join("\n") || "(none)"}`;
    event.system.push({ type: "text", text: `<directory-delegation>\n${contract}\n\n${details}\n</directory-delegation>` });
  }));
  registrations.push(await ctx.tool.transform((editor) => {
    editor.namespace({ name: "delegation", description: "Inspect location-scoped delegation selection." });
    editor.add({
      name: "status", description: "Read effective delegation roles, preference strategies, sources and configuration errors.",
      input: { type: "object", properties: {}, additionalProperties: false },
      options: { namespace: "delegation", codemode: false },
      execute: async () => {
        await refresh();
        return { content: JSON.stringify(inspect(ctx.location.directory, snapshot), null, 2) };
      },
    });
  }));
  const controller = new AbortController();
  const events = (async () => {
    for await (const event of ctx.event.subscribe({
      types: ["config.updated", "agent.updated"], signal: controller.signal,
    })) {
      if (event.location?.directory !== ctx.location.directory
          || event.location?.workspaceID !== ctx.location.workspaceID) continue;
      await refresh();
    }
  })().catch((error) => {
    if (!disposed) snapshot = empty(`Delegation event stream failed: ${String(error)}`);
  });
  // Do not wait for native plugin activation from setup. The initial agent
  // event and every request boundary refresh after those registrations exist.
  return async () => {
    disposed = true;
    controller.abort();
    await events;
    await pending;
    await transform?.dispose();
    for (const registration of registrations.reverse()) await registration.dispose();
  };
}
