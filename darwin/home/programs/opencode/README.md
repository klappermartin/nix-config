# OpenCode

Home Manager installs OpenCode V2, MCP executables, the TypeScript language
server, and a small baseline of skills.

## MCP scope

| Scope | Servers |
| --- | --- |
| Global | Codebase Memory, Codegraph, Context7, grep.app, LSP, Exa web search, Linear, local Figma |
| Installed, enabled only by projects | `mcp-nixos`, `firefox-devtools-mcp` |

Installing a server does not enable it. Global configuration lives in
`~/.config/opencode/opencode.json`; project connections belong in the project's
`.opencode/opencode.json` or `opencode.jsonc`. OpenCode applies the configuration
for each project even though clients share a background service.

For example, a web project can opt in to the NixOS and Firefox MCPs with:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "nixos": { "type": "local", "command": ["mcp-nixos"] },
      "firefox": { "type": "local", "command": ["firefox-devtools-mcp"] }
    }
  }
}
```

The OpenCode wrapper puts these executables on the background service's PATH.
A project definition replaces the entire same-named global server object; include
all its required fields. Add `disabled: true` to a complete definition to keep a
server disconnected. Linear uses its remote MCP endpoint; Figma connects to the
local desktop MCP endpoint at `http://127.0.0.1:3845/mcp`.

The Firefox wrapper selects Firefox Developer Edition and enables page script
evaluation/debugging. Firefox launches on the first browser tool call, using a
temporary automation profile. MCP-NixOS provides package, Home Manager, and
nix-darwin option lookup.

## Skills and language servers

### Selecting a review preset

Home Manager installs the shared specialists and two optional native configs in
`~/.config/opencode/presets/`. Neither preset is selected globally. From a
directory whose descendants should use the work workflow, run:

```sh
mkdir -p .opencode
ln -s ~/.config/opencode/presets/work.jsonc .opencode/opencode.jsonc
```

Use `personal.jsonc` for the deeper workflow. Use a fresh directory for a first
trial. If a native config already exists, merge the preset's `instructions`,
`policies`, and `commands.review-ui` with it rather than replacing it or adding
a competing `.json`/`.jsonc` file. For a non-default XDG config home, adapt the `~/` instruction paths in a
consumer-owned copy. Do not nest opposing presets: instruction lists combine.

| Preset | Review of UI changes | Stop after |
| --- | --- | --- |
| Work | One `ui-reviewer` checks visual and interaction evidence | Initial review + one re-review |
| Personal | `visual-reviewer` checks appearance; `functional-reviewer` checks behavior | Initial review + two targeted re-review rounds |

The primary agent collects evidence inside the workspace. Reviewers receive a
bounded packet and have only read, glob and grep permissions. `code-reviewer`
and `security-reviewer` serve non-UI reviews. Missing evidence is **NOT VERIFIED**.
Round budgets are workflow instructions, not monetary caps; native `steps`
limits model turns per invocation. Subagents inherit the session model unless a
consumer sets `agents.<role>.model` in native config.

Keep provider definitions, credentials and eligibility rules private. For
example, a private **direct** `opencode.jsonc` at the work tree's parent can
set `provider.use` policies: deny `*` first, then allow the actual work and local
provider IDs. Ordinary settings merge global → direct ancestors → `.opencode`
ancestors (far to near in each group). Policies evaluate in reverse authority:
direct ancestors outrank `.opencode` policies, global outranks both, and managed
policies outrank user config. See [policy precedence](https://opencode.ai/docs/policies#precedence).
Neither public preset authorizes a provider. Inspect the available models at
each destination before using private data, especially for moved checkouts or
worktrees outside the protected ancestor.

To try the workflow, open a fresh session in each location and ask for the same
small UI change. Check the child roles and their evidence, then repeat without
image evidence and check that appearance is not approved. Automatic skill and
reviewer selection depends on the primary model: in a local text-only smoke
test, the model inspected source instead of completing the independent review.
Use `/review-ui <scope>` to explicitly request the selected workflow; a report
without the expected child reviews is incomplete. `opencode debug agents`
and `opencode models` inspect the active location. Changing the default agent
does not change an existing session's stored model.

**Start a new session when switching between work and personal workflows.**
OpenCode applies destination policies on a move and watches config changes, but
already-loaded skill instructions remain in the session's active context even
after that skill is denied. Moving a session or reloading configuration also
preserves its explicit model selection; a stored selection is not proof that
the provider remains allowed. These presets do not clear conversation context.

Roll back by removing only
the preset link you created (or its merged entries); retain all private policy.

See [runtime verification](../../../../tests/opencode-verification.md) for
repeatable permission/provider enforcement, concurrent-service and rendered UI
checks, including their observed results and limitations.

The existing Nix-managed skills are `ast-grep`, `git-master`, `lsp-setup`,
`visual-qa`, `playwright`, and `oss-reference`. The first four and the standalone
LSP CLI are snapshots under [`vendor/`](vendor/README.md); `playwright` is local,
and `oss-reference` comes from the repository-level [`skills/`](../../../../skills/)
directory.

Personal skills in `~/.agents/skills/` and `~/.claude/skills/` are managed outside
this repository. Project skills belong in `.agents/skills/` or `.opencode/skills/`.
OpenCode discovers them automatically and loads their instructions on demand.
Use one owner per installed skill path.

The LSP bridge reads user settings from `~/.config/opencode/lsp.json` and project
settings from `.opencode/lsp.json`. TypeScript/JavaScript tooling is supplied by
Nix; the language server prefers workspace TypeScript and has a compatible
fallback. Other language-server executables must be available in the environment
of the LSP process. These bridge settings are separate from OpenCode's native
LSP configuration.

## Versions and service

OpenCode, Codegraph, Codebase Memory, Firefox DevTools, MCP-NixOS, and the
TypeScript language server follow the flake's nixpkgs revision. The OpenCode
wrapper disables self-update.

Keep `OPENCODE_DB=opencode.db`: it selects the unified session/authentication
database. Credentials, sessions, and caches are runtime state, outside this repo.

After rebuilding changes to the executable or wrapper environment, restart the
service outside an active session:

```sh
opencode service restart
opencode mcp list
```

Opening a different project does not require restarting the server or manually
switching its configured MCPs and skills.

## Codegraph

Codegraph follows nixpkgs and runs with telemetry disabled.

Run `codegraph init` once at each repository root you want indexed. Existing
indexes sync automatically. Avoid initializing aggregate directories like `~/code`,
because ancestor indexes are discoverable. Keep `.codegraph/` out of Git, for
example using `.git/info/exclude`.

`codegraph.json` is optional index configuration, not an enable switch. Use its
`exclude` list for additional exclusions. See the upstream
[configuration](https://colbymchenry.github.io/codegraph/getting-started/configuration/)
and [MCP](https://colbymchenry.github.io/codegraph/reference/mcp-server/) documentation.
