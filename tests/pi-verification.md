# Pi verification

## What to run

| Change | Check |
| --- | --- |
| Home Manager config, skills, prompts | `nix build --no-link .#checks.aarch64-darwin.pi-settings .#checks.aarch64-darwin.pi-resources`. Exercises mutable settings/SDK writes and native resource discovery. |
| Workflow extension | `nix build --no-link .#pi-workflows` typechecks, runs resolver/policy unit tests and bundles against the locked Pi. |
| Pi upgrade or request guard | `node tests/pi-compatibility.mts`: allowed requests reach a loopback provider; denied requests stop before auth, including reload, resume and compaction. |
| Worker, role or preset change | `node tests/pi-workflows.mts`: shipped work/personal presets, generated reviewers, writable control, continuation, revocation, turn limits and cancellation. |
| CLI loading, trust or planning | `node tests/pi-cli.mts`: separate CLI processes, external worktrees, project MCP trust, plan-mode restrictions and recovery. |
| Shared LSP bridge | `PI_LSP_BUNDLE=$(nix build --no-link --print-out-paths .#lsp-tools-bundle) node tests/pi-lsp.mts`: real TypeScript diagnostic, navigation, correction and config reload. Requires `typescript-language-server` on PATH. |

For the TypeScript fixtures, run Node 22.23.5 or later from the repository root with Nix-built artifacts.
The tests use disposable state and loopback sockets outside the Nix sandbox:

```sh
runtime=$(nix build --no-link --print-out-paths .#pi-runtime)
export PI_SDK_ROOT="$runtime/lib/node_modules/pi-monorepo"
export PI_WORKFLOWS_PATH="$(nix build --no-link --print-out-paths .#pi-workflows)"
export PI_ROLES_PATH="$(nix build --no-link --print-out-paths \
  '.#darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper".home.file."/Users/martin.klapper/.pi/agent/roles.json".source')"
mkdir -p "${TMPDIR:-/tmp}/opencode"
```

Stock Pi 1.6.1 does not enforce the workstation's policy files by itself. The
stock-control request went through without the extension; with the guard active
there were zero forbidden requests in the loopback tests. Re-run these checks
when Pi changes: the guard relies on a private pre-auth method. Earlier patch
experiments, build paths and detailed migration evidence are archived at
`git show d500a88:tests/pi-verification.md`.

## Live local model evidence

On Ollama 0.40.17 both `qwen3:14b` and `qwen3-coder:30b` performed a native file
read and returned its random marker in both the coordinator and read-only worker.
The coder model needed the model-specific tool-format reminder; without it the
model sometimes printed markup instead of calling the tool. To recheck with
locally installed models only, set the variables above and run:

```sh
export PI_MODELS_PATH="$(nix eval --raw --no-write-lock-file \
  '.#darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper"' \
  --apply 'h: "${h.home.file."${h.programs.pi-coding-agent.configDir}/models.json".source}"')"
node tests/pi-models.mts
```

This is an opt-in model compatibility check with its own scratch allowlist,
not evidence that any model is company-approved.

## Remaining acceptance and rollout

**Company M5, 2026-12-01 (`d500a88`):** the active system matched the evaluated
`mb-pro-m5.system`; installed Pi was 1.6.1 and used the candidate extension.

| Installed-client check | Observed |
| --- | --- |
| Terminal, before private policy setup | `/plan` toggled on and off. `/delegation-status` showed an active guard; an actual local prompt exited 1 for the missing required policy. |
| After private policy setup | The work-scoped provider IDs matched OpenCode's work catalog. In a disposable directory under that root, local Ollama read and returned a fresh random marker. A separate Pi session showed a denial for an excluded provider before any prompt was sent. The private file adds no rule outside the work tree. |
| MCP | Codebase Memory, Codegraph, Context7, grep.app, LSP and websearch connected; Linear and Figma were disabled by company config. Earlier useful operations are in the archived record. |
| Optional Firefox | Pi's packaged MCP transport drove headless Firefox with a disposable profile to a local HTML file; its snapshot contained the expected heading. |

1. **M5 — remote provider.** Register the approved endpoint/models privately
   for Pi, then repeat the random-file read with an approved remote model in a
   disposable project under the work scope. Eligibility alone does not register
   the model. Check external worktree paths separately if using them.
2. **Personal M2.** On that machine, compare `realpath /run/current-system` to
   `nix eval --raw .#darwinConfigurations.mb-pro.system.outPath`. If switching,
   stop Pi, privately back up `~/.pi` if present, record the current system
   path, and use the [user-build activation steps](../README.md#initial-setup)
   with `host=mb-pro`. Repeat the terminal and approved-model smoke. Sign in
   via `pi mcp login linear` and enable Figma's desktop MCP server. Retrieve
   one known test issue and one test design node through Pi.
3. **Review and coexistence.** In separate fresh trusted scratch projects, install
   the corresponding Pi preset as `.pi/delegation.json`. With approved image-capable
   children, run `/review-ui` on the [browser fixture](opencode-verification.md#rendered-ui-workflow-smoke-test).
   Work stops after at most two reviews, personal after three; missing images must
   not earn a visual pass. Independent rendered/security reviews remain unverified.
   Complete a representative daily task on each host before changing defaults.
