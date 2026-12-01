import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { assertProviderAllowed } from "./provider-policy.ts";

type Scope = { cwd: string; agentDir: string };
type Prepare = (model: { provider: string }, ...args: unknown[]) => Promise<unknown>;
type Binding = Scope & { prepare: Prepare; error?: string };
const binding = Symbol.for("@workstation/pi-workflows/provider-policy/v1");
type Runtime = { prepareRequest: Prepare; [binding]?: Binding };

// Pi 1.6.1: ModelRegistry.runtime and ModelRuntime.prepareRequest are TS-private,
// ordinary JS properties. Keep this compatibility seam independent of SDK class identity.
export function registryRuntime(registry: unknown): unknown {
	return (registry as { runtime?: unknown } | null)?.runtime;
}

function inspect(runtime: unknown): Runtime {
	if (typeof (runtime as Partial<Runtime> | null)?.prepareRequest !== "function") {
		throw new Error("Pi provider-policy guard unavailable: missing ModelRuntime.prepareRequest");
	}
	return runtime as Runtime;
}

export function guardStatus(runtime: unknown, scope: Scope) {
	const target = inspect(runtime);
	const state = target[binding];
	if (!state) return { active: false, error: "Pi provider-policy guard not installed" };
	let error = state.error;
	if (!error && state.prepare !== target.prepareRequest) error = "Pi provider-policy guard replaced";
	if (!error && (state.cwd !== realpathSync(scope.cwd) || state.agentDir !== resolve(scope.agentDir))) {
		error = "Pi provider-policy guard is bound to another location";
	}
	return { active: !error, cwd: state.cwd, agentDir: state.agentDir, error };
}

export function installProviderPolicyGuard(runtime: unknown, scope: Scope): void {
	const target = inspect(runtime);
	const existing = target[binding];
	if (existing) {
		try {
			const { error } = guardStatus(target, scope);
			if (error) throw new Error(error);
		} catch (cause) {
			// Pi may continue after a session_start error. Even an unresolvable
			// new cwd must not leave the old location's policy usable.
			existing.error ??= `Pi provider-policy binding failed: ${String(cause)}`;
			throw new Error(existing.error, { cause });
		}
		return;
	}
	const cwd = realpathSync(scope.cwd);
	const agentDir = resolve(scope.agentDir);
	const original = target.prepareRequest;
	const state: Binding = {
		cwd, agentDir,
		async prepare(model, ...args) {
			if (state.error) throw new Error(state.error);
			assertProviderAllowed(cwd, agentDir, model.provider);
			return original.call(target, model, ...args);
		},
	};
	// Instance-local. A reload reuses this runtime; never uninstall during
	// session_shutdown or capture an ExtensionContext in this closure.
	Object.defineProperties(target, {
		prepareRequest: { value: state.prepare, configurable: true, writable: true },
		[binding]: { value: state },
	});
}
