# Pi workstation setup

Home Manager installs stock nixpkgs Pi (verified with **1.6.1**) and a Nix-built
workflow extension that enforces directory provider policy. **On-host acceptance
is incomplete**: the M5 has the candidate active; see the
[host checks and remaining steps](../../../../tests/pi-verification.md#remaining-acceptance-and-rollout).
Both clients remain installed during coexistence.

## Ownership

| Path under `~/.pi/agent` | Owner |
| --- | --- |
| `settings.json` | Writable; native Home Manager activation merges declared settings |
| `mcp.json`, `models.json` when declared | Nix |
| `roles.json`, `provider-policy.json`, `schemas/`, `presets/` | Nix |
| `skills/NAME`, `prompts/handoff.md`, `local-packages/workflows` | Individual Nix symlinks |
| `auth.json`, MCP OAuth state, sessions, trust, caches, package state | Pi |
| `provider-policy.local.json`, `delegation.json`, `lsp.json`, LSP install decisions | User/private configuration |

The agent directory itself remains writable. `programs.pi-coding-agent` owns the
executable, with Node, Bun, Git, TypeScript LSP and optional MCP executables on its
appended PATH. The previous raw Pi package-list entry is removed.

Only the stable `~/.pi/agent/local-packages/workflows` package identity is declared
in settings. No model default is imposed. The native merge:

- Reapplies declared values; preserves undeclared interactive values.
- Replaces ordinary arrays; merges `packages` by normalized package identity.
- Preserves values after their declaration is removed.
- Does nothing when `settings = { };`.
- Preserves an existing settings file's permissions; creates new files with mode
  `0600`. Invalid JSON is left untouched and activation fails.

`pi-settings` exercises the module's actual generated activation script and Pi
SDK writes against disposable files. Nix rollback does **not** restore mutable
settings, sessions, credentials or trust.

## Native MCP, models and LSP

`mcp.nix` defines Codegraph, Context7, Linear, Figma, grep.app, LSP and Exa.
The company module disables Linear/Figma with Pi's `enabled = false` and adds
Codebase Memory. Native Pi uses Streamable HTTP, not legacy SSE.

Use `pi mcp list --json` to inspect connections and `pi mcp login NAME` for OAuth.
Authentication records from OpenCode are not imported. `/mcp` can inspect state;
persist changes to Nix for Nix-owned servers instead of editing the store-backed
file. Reload after external configuration edits.

Firefox MCP and MCP-NixOS are available for **project opt-in**, for example:

```json
{
  "mcpServers": {
    "firefox": { "command": "firefox-devtools-mcp" },
    "nixos": { "command": "mcp-nixos" }
  }
}
```

Put that in `.pi/mcp.json` and grant project trust. Native Pi merges same-name
project entries over user entries; omitted properties retain user defaults.
Project configuration is ignored without project trust. Provider policy has
separate, narrowing-only rules below.

LSP runs through the shared, provenance-preserving bundle in
`../ai-tools/vendor/lsp-tools-mcp/`. Pi's wrapper is `pi-lsp-tools-mcp`, using:

- `~/.pi/agent/lsp.json`
- `~/.pi/agent/lsp-install-decisions.json`
- `.pi/lsp.json`

These are bridge conventions, not a native Pi LSP service. The OpenCode wrapper
continues using its existing paths. Copy intended non-secret server settings
deliberately when adopting Pi. Workspace TypeScript takes priority; other server
executables must be available to the MCP process, normally from the project dev
environment. The prepared LSP skill contains the complete references/scripts,
adapted to Pi's wrapper and paths.

The company Ollama model catalog is shared with OpenCode. It declares the four
existing models without downloading them. Qwen 14B uses Pi's supported
`samplingParams.reasoning_effort = "none"` for the OpenAI-compatible API.
The workflow extension adds a native tool-call format reminder only for
`ollama/qwen3-coder:30b`, in coordinators and children. Without it, Ollama 0.40.17
can emit partial tool markup as plain text with a nonempty system prompt. This
uses native tool parsing and retains the existing provider/tool enforcement.
Live file-tool checks pass for both models in coordinators and read-only children.
The other two local models and remote authenticated models remain unverified. See the
[live-model evidence](../../../../tests/pi-verification.md#live-local-model-evidence).
Use Pi `/login` and `/model` for remote providers.

## Custom provider policy

**The policy applies while the extension's guard is active.** Stock Pi does not
interpret these files. The workflow entry installs an instance-local guard at
`session_start`; each managed child installs it before creating its session.
The guard checks the resolved provider ID before that model request begins
authentication, including compaction and resumed requests. It survives reload
on the same runtime. Pi's `before_provider_request` event is too late for this:
a handler that throws does not veto the HTTP request.

Use `/delegation-status` to inspect `policyGuard.active`, the bound `cwd` and
`agentDir`, and any installation error. `providerError` separately reports a
policy denial or invalid policy for the selected model. If the workflow package
is missing or disabled (`-ne` without explicit `-e`), or installation fails,
**do not assume requests are protected**. An installation error is reported to
stderr and to Pi's extension-error handler; the ordinary CLI can continue.

For a policy-only CLI session, explicitly load `-e /path/to/workflows/provider-policy-extension.mjs`.
SDK clients with a custom agent directory can import the named factory
`providerPolicyExtension(agentDir)` from that entry, include it in their resource
loader's `extensionFactories`, and `await session.bindExtensions({})` before
making requests. Use the same `agentDir` for the factory, loader and session.

Policies are intersected:

1. Nix-owned `~/.pi/agent/provider-policy.json`.
2. Private `~/.pi/agent/provider-policy.local.json`.
3. Every canonical ancestor's `.pi/provider-policy.json`.

Any matching provider list must contain the provider; an empty list denies all.
Absent lists impose no restriction. A project can narrow, never broaden, access.
Invalid/unreadable documents and dangling links fail closed. Policies are read
on **every request**, independently of project trust.

Example private policy (replace the example ID with an approved actual ID):

```json
{
  "version": 1,
  "scopes": [
    { "path": "~/code/company", "providers": ["approved-provider"] }
  ]
}
```

Scope paths are canonicalized. Relative scope paths are relative to the policy
file's directory, and `~/` expands to the current home. No sibling-prefix match
is allowed. The company module requires the private file to exist, so requests
fail closed until its actual approved IDs/scopes are supplied.

Use [`schemas/provider-policy-v1.json`](schemas/provider-policy-v1.json) as an
editor schema association; policy documents intentionally accept only their
listed fields. This checks provider IDs, not endpoint hostnames: account for
alternative IDs that point at the same service. It is not an OS sandbox for
arbitrary shell programs or third-party extensions.
One model runtime is bound to one canonical working directory: start a new
session/runtime for a different location.

## Directory delegation

`roles.json` defines `general`, `explore`, `librarian`, and the five reviewers:
`code-reviewer`, `security-reviewer`, `ui-reviewer`, `visual-reviewer`,
`functional-reviewer`. Reviewers have only `read`, `grep`, `find`, `ls`, with
MCP/codemode, shell, edit/write and recursive delegation unavailable.
General/librarian workers can use native MCP; no child loads arbitrary project
extensions or launches further children.

Custom declarations use [`schemas/delegation-v1.json`](schemas/delegation-v1.json):

```json
{
  "version": 1,
  "workflow": "work",
  "agents": {
    "general": {},
    "ui-reviewer": { "model": "session", "steps": 8 },
    "code-reviewer": {}
  }
}
```

Resolution starts with the role catalog, then `~/.pi/agent/delegation.json`, then
**trusted** canonical ancestors' `.pi/delegation.json`, from filesystem root down
to the session cwd. There is no Git-root boundary. A symlink uses its target's
ancestry. An external worktree uses its own physical ancestry, not the original
checkout's declarations.

- Omission or `"agents": "inherit"` keeps the preceding selection.
- A role map replaces the whole selected set. `{}` disables delegation.
- Per-role `"inherit"` requires that role to be selected already.
- A fresh object resets inherited model/step preferences: unspecified model
  becomes `"session"`, unspecified steps becomes unlimited.
- Unknown roles/fields and invalid values block delegation with a source-qualified
  error. Direct work remains available unless provider policy also denies it.
- `workflow` is inherited independently; `null` clears it.

`/delegation-status` or `delegation_status` shows roles, sources, preferences,
workflow, current-model policy errors, and running child IDs.
Declarations refresh on status, prompt and dispatch; correction/deletion takes
effect on the next operation. Child tool/model/turn settings are fixed for that
invocation, while provider policy remains request-time.

`subagent` returns immediately; completion arrives after the worker closes.
Use the returned `sessionID` for a queued follow-up or later continuation.
Continuation preserves role/model/transcript, rechecks availability and policy,
and rejects role substitution. Explicit `model` overrides a new child's
preference; unavailable/denied models fail without fallback. OpenCode
`provider/model#variant` syntax is rejected: select a Pi model explicitly.
`steps` counts child model turns per worker invocation; it is not a token budget.

`subagent_cancel` cancels a worker; shutdown/reload closes remaining workers.
Cancellation cannot produce a success notification. `/plan` restricts tool
dispatch to inspection/status and blocks user shell commands and delegation.

There is no automatic import of OpenCode ancestor configuration. Translate the
**effective** selection into `.pi/delegation.json`; combine any old direct and
`.opencode`-ancestor layers deliberately, preserving replacement/reset semantics.

## UI workflows, skills and handoff

Neither UI workflow is selected globally. Copy the desired `presets/work.json`
or `presets/personal.json` into an appropriate `.pi/delegation.json`, merging any
intended role preferences rather than overwriting existing declarations.

- Work loads `ui-screenshot-review`, requires `ui-reviewer`, and allows the initial
  review plus **one** re-review.
- Personal loads `visual-qa`, requires `visual-reviewer` and `functional-reviewer`,
  and allows the initial review plus **two** re-review rounds.

`/review-ui SCOPE` starts the selected prompt workflow. The prompt skill catalog
and explicit invocation exclude the other UI skill. These round budgets are task-level prompt
contracts, distinct from hard `steps` limits. Missing required roles/images or
unexecuted interactions mean **NOT VERIFIED**. Use fresh sessions when changing
workflow: changing configuration does not erase retained conversation context.

| Skill | Migration |
| --- | --- |
| ast-grep | Reused complete directory |
| data-scientist | Reused complete directory |
| delegation | Pi-specific tool and continuation contract |
| eval-integrity | Reused complete directory |
| git-master | Reused complete directory |
| lsp-setup | Pi instructions, complete prepared references/scripts |
| oss-reference | Shared pinned `inputs.oss-ref` skill |
| playwright | Reused CLI-oriented skill |
| ui-screenshot-review | Reused bounded review/evidence contract |
| remove-ai-slops | Reused complete directory |
| security-review | Reused bounded reviewer contract |
| visual-qa | Reused complete directory and image/TUI helpers |

Each skill is linked once, without duplicate explicit `settings.skills` entries.
External `~/.agents/skills` and `~/.claude/skills` remain independently owned.
`/handoff FOCUS` uses Pi's `$@` prompt expansion and creates continuation context;
it does not convert OpenCode databases or session formats.

## Build, adoption and recovery

The extension is original repository code. Its dependencies come from the
locked stock Pi closure; it runs no startup npm installation. When updating Pi,
run the loopback and packaged CLI checks in the verification record. Only
`extensions/workflows/src/provider-policy-runtime.ts` depends on the private
`ModelRegistry.runtime` / `ModelRuntime.prepareRequest` seam. Revisit that adapter
if a check fails or Pi adds a supported pre-authentication request hook.

```sh
nix flake check --no-build --no-write-lock-file
nix build --no-link .#checks.aarch64-darwin.pi-workflows \
  .#checks.aarch64-darwin.pi-settings .#checks.aarch64-darwin.pi-resources
nix build --no-link .#darwinConfigurations.mb-pro.system
nix build --no-link .#darwinConfigurations.mb-pro-m5.system
```

Include new files in the evaluated flake source. For an unstaged working tree,
use a clean temporary source snapshot rather than assuming Git-backed flakes
include untracked files. Live fixtures and current results are in
[`tests/pi-verification.md`](../../../../tests/pi-verification.md).

Before activation, finish the live acceptance checks, stop affected Pi sessions,
and privately back up the existing `~/.pi` directory with restrictive permissions.
Record the current system generation and backup location outside this repository.
Inspect any existing static-file collisions; adopt them deliberately.

On the personal `mb-pro`, check the active output before switching; if needed,
use the [user-build activation steps](../../../../README.md#initial-setup) there.
On the M5 the private work policy and local model were checked; the approved
remote model still needs configuration and a live smoke check.

For recovery, switch the known-good explicit-host configuration, stop Pi, and
restore affected mutable files from the private backup while retaining newer
sessions. OpenCode and its state remain available. Retirement is a later step:
Pi still reuses assets under the OpenCode directory, which must be moved before
removing that module/directory.
