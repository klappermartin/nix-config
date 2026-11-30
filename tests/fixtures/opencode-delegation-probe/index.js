// T0 compatibility probe only. This is not the installed delegation adapter.
// Plugin.define in @opencode/plugin 2.3.0 returns this object unchanged.
import { appendFileSync } from "node:fs";

export default {
  id: "fixture.delegation-probe",
  async setup(ctx) {
    const record = (kind, data) => appendFileSync(
      ctx.options.audit,
      JSON.stringify({ kind, location: ctx.location.directory, data }) + "\n",
    );
    record("setup", {
      options: ctx.options,
      configAPI: typeof ctx.config?.get,
      sources: ctx.config?.get ? await ctx.config.get() : undefined,
      version: ctx.app.version,
    });
    const transform = (editor) => {
      record("transform-before", editor.list().filter((agent) => agent.id.startsWith("fixture-")));
      for (const [id, preference] of Object.entries(ctx.options.preferences ?? {})) {
        editor.update(id, (agent) => {
          if (preference.model === "session") delete agent.model;
          else if (preference.model) agent.model = preference.model;
          if (preference.steps === undefined) delete agent.steps;
          else agent.steps = preference.steps;
        });
      }
      record("transform-after", editor.list().filter((agent) => agent.id.startsWith("fixture-")));
    };
    let registration = await ctx.agent.transform(transform);
    let late = false;
    await ctx.permission.hook("evaluate", (event) => {
      if (event.action !== "subagent") return;
      record("permission", event);
      if (ctx.options.allowed && event.resources.some((id) => !ctx.options.allowed.includes(id))) {
        event.effect = "deny";
        event.message = "delegation-probe: excluded agent";
      }
    });
    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "subagent") return;
      record("tool", event);
      if (!late) {
        // Native configuration registers after setup-time transforms in 2.3.0.
        // Test whether a later registration can override its model/step fields.
        late = true;
        await registration.dispose();
        registration = await ctx.agent.transform(transform);
        record("late-agents", await ctx.agent.list());
      }
      if (ctx.options.checkExisting && event.input.sessionID) {
        const child = await ctx.session.get({ sessionID: event.input.sessionID });
        await ctx.permission.assert({
          sessionID: event.sessionID,
          agent: event.agent,
          action: "subagent",
          resources: [child.agent],
          source: { type: "tool", messageID: event.messageID, id: event.id },
        });
      }
    });
    await ctx.session.hook("context", async (event) => {
      const session = await ctx.session.get({ sessionID: event.sessionID });
      record("context", {
        sessionID: event.sessionID, parentID: session.parentID,
        agent: event.agent, model: event.model, subagent: event.tools.subagent,
      });
      if (!session.parentID) event.system.push({ type: "text", text: "DELEGATION_PROBE_PRIMARY" });
    });
    const controller = new AbortController();
    const events = (async () => {
      for await (const event of ctx.event.subscribe({
        types: ["config.updated", "agent.updated"], signal: controller.signal,
      })) record("event", event);
    })().catch((error) => {
      if (!controller.signal.aborted) record("event-error", String(error));
    });
    return async () => {
      controller.abort();
      await events;
      record("dispose", {});
    };
  },
};
