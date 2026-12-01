import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { guardStatus, installProviderPolicyGuard, registryRuntime } from "./provider-policy-runtime.ts";

export function registerProviderPolicy(pi: ExtensionAPI, agentDir: string) {
	let installationError: string | undefined;
	pi.on("session_start", (_event, ctx) => {
		try {
			installProviderPolicyGuard(registryRuntime(ctx.modelRegistry), { cwd: ctx.cwd, agentDir });
			installationError = undefined;
		} catch (error) {
			installationError = `Provider policy installation failed: ${String(error)}`;
			console.error(installationError);
			throw new Error(installationError, { cause: error });
		}
	});
	return (ctx: ExtensionContext) => {
		if (installationError) return { active: false, error: installationError };
		try { return guardStatus(registryRuntime(ctx.modelRegistry), { cwd: ctx.cwd, agentDir }); }
		catch (error) { return { active: false, error: String(error) }; }
	};
}

// Named factory for SDK callers with an explicit agentDir; default Pi entry for -e.
export function providerPolicyExtension(agentDir: string) {
	return (pi: ExtensionAPI) => { registerProviderPolicy(pi, agentDir); };
}

export default function policy(pi: ExtensionAPI) {
	registerProviderPolicy(pi, getAgentDir());
}
