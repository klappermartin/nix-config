import { Ajv } from "ajv";
import schema from "../options.schema.json";

export type Preference = { model?: string; steps?: number };
export type Options = { $schema?: string; agents?: "inherit" | Record<string, "inherit" | Preference> };
export type Declaration = { source: string; options: Options };

// The schema is the validator; there is no second acceptance contract.
const validate = new Ajv({ allErrors: true, strict: true }).compile<Options>(schema);

export function parseOptions(value: unknown, source: string): Options {
  if (!validate(value)) {
    throw new Error(`${source}: ${validate.errors?.map((e) =>
      `${e.instancePath || "/"} ${e.message}${e.params.additionalProperty ? ` (${e.params.additionalProperty})` : ""}`,
    ).join("; ")}`);
  }
  return value;
}
