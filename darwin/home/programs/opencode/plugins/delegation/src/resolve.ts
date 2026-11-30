import type { Declaration } from "./config";

export type ModelRef = { providerID: string; id: string; variant?: string };
export type NativeRole = {
  id: string; mode: "primary" | "subagent" | "all"; hidden: boolean;
  description?: string; model?: ModelRef; steps?: number;
};
export type Strategy =
  | { kind: "native"; model?: Readonly<ModelRef> }
  | { kind: "session" }
  | { kind: "explicit"; model: Readonly<ModelRef> };
export type Selected = {
  id: string; description: string; model: Strategy; steps?: number; source: string;
};
export type Selection = ReadonlyMap<string, Readonly<Selected>>;

export function eligible(role: NativeRole): boolean {
  return !role.hidden && role.mode !== "primary";
}

export function modelRef(value: string): ModelRef {
  const slash = value.indexOf("/");
  const [id, variant] = value.slice(slash + 1).split("#");
  return { providerID: value.slice(0, slash), id, ...(variant ? { variant } : {}) };
}

export function resolve(roles: readonly NativeRole[], declarations: readonly Declaration[]): Selection {
  const catalog = new Map(roles.filter(eligible).map((role) => [role.id, role]));
  let selected = new Map<string, Readonly<Selected>>(
    [...catalog.values()].map((role) => [role.id, Object.freeze({
      id: role.id, description: role.description ?? "",
      model: Object.freeze({ kind: "native" as const, model: role.model && Object.freeze({ ...role.model }) }),
      steps: role.steps, source: `native:${role.id}`,
    })]),
  );
  for (const { source, options } of declarations) {
    if (options.agents === undefined || options.agents === "inherit") continue;
    const next = new Map<string, Readonly<Selected>>();
    for (const [id, preference] of Object.entries(options.agents)) {
      const role = catalog.get(id);
      if (!role) throw new Error(`${source}: ${id} is not a visible native subagent`);
      if (preference === "inherit") {
        const inherited = selected.get(id);
        if (!inherited) throw new Error(`${source}: ${id} has no selected inherited entry`);
        next.set(id, inherited);
      } else {
        const model: Strategy = !preference.model || preference.model === "session"
          ? { kind: "session" }
          : { kind: "explicit", model: Object.freeze(modelRef(preference.model)) };
        next.set(id, Object.freeze({
          id, description: role.description ?? "", model: Object.freeze(model),
          steps: preference.steps, source,
        }));
      }
    }
    selected = next;
  }
  return selected;
}
