# OpenCode

Home Manager installs OpenCode V2, MCP executables, the TypeScript language
server, and a small baseline of skills.

## Directory-scoped delegation

Home Manager explicitly registers the bundled adapter at
`~/.config/opencode/delegation` (under your configured XDG config home). It also
installs `schemas/delegation-v1.json`. There is no npm install at startup.
Shared agents stay model-neutral and reviewers retain their read-only rules.
The adapter injects the common delegation contract once per primary model
request; work/personal presets select only the UI-review workflow.

Configure **plugin options** in ordinary `opencode.json(c)` files. Native
`agents` defines roles; the adapter's `options.agents` selects existing roles
and model/step preferences. Replace the package path below with the actual
absolute installation path (native plugin paths do not expand `~`).

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{
    "package": "/Users/me/.config/opencode/delegation",
    "options": {
      "agents": {
        "explore": "inherit",
        "librarian": { "model": "fixture/research" },
        "general": { "model": "session" },
        "code-reviewer": { "model": "fixture/reviewer#careful", "steps": 12 }
      }
    }
  }]
}
```

A child directory can replace this selection:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{
    "package": "/Users/me/.config/opencode/delegation",
    "options": {
      "agents": {
        "librarian": "inherit",
        "general": {}
      }
    }
  }]
}
```

Only librarian and general are now available. Librarian retains the parent's
research model; general uses the **calling session's** model. A deeper directory
without a declaration inherits that selection.

| Option | Result |
| --- | --- |
| No declaration, omitted `agents`, or `"agents": "inherit"` | Inherit the preceding selection |
| `"agents": { ... }` | Replace the whole set with exactly these keys |
| `"role": "inherit"` | Preserve that previously selected role's preferences |
| `"role": {}` or `{ "model": "session" }` | Fresh preferences: clear model and step overrides |
| Fresh object with `steps` only | Use the session model and this positive step limit |
| `"agents": {}` | Deny all subagent dispatch, including explicitly requested delegation |

Initially every visible, eligible native subagent is selected, including custom
roles, with its native model/steps intact. Hidden and primary-only agents are
ineligible. To reintroduce an excluded role, select it with a fresh object such
as `"code-reviewer": {}`; `"inherit"` is an error when no selected entry exists.
Unknown roles and option fields are errors. Errors include their source and
block delegation at that location until corrected; direct work remains possible.

Only `model` (`"session"` or `provider/model#variant`) and `steps` are preferences.
Role descriptions, instructions, modes, and permissions still come from native
agent configuration. A fresh object does not merge previous preferences.
An explicit subagent-tool model argument wins over the role preference; this is
not a model lock. Denied providers remain denied. An unavailable model fails
through native dispatch without automatic fallback.

The adapter reads **native ordered configuration entries**: ordinary global,
direct-ancestor, then `.opencode`-ancestor ordering, followed by higher-priority
native sources. Every `.opencode` document outranks every direct document.
Provider policies have their separate, higher-authority enforcement rules.
Use one config form consistently unless you intend the cross-form precedence.
Symlink and file-URL package spellings resolve to the same installed directory.

### Inspect, edit, and roll back

Ask the primary to call `delegation.status` (native tool name
`delegation_status`). It reports selected roles, native/session/explicit model
strategies, steps, source paths, and errors without provider credentials.
The native `/api/agent` catalog still contains primary and maintenance roles;
the outgoing subagent tool lists the effective selection and dispatch enforces it.

Edits and deletion refresh future requests/launches. Existing children keep their
stored model; continuing an excluded child is denied even when a different,
allowed role is supplied. Moves and external worktrees use the destination
configuration. Old conversation text and already-loaded skills are retained;
use a fresh session when switching workflows.

Removing a local declaration restores inheritance. Removing the adapter's
registration restores native behavior. A required but excluded UI/security
reviewer means **NOT VERIFIED**, never a substituted or inferred independent pass.

### Editor schema

`delegation/options.schema.json` is the versioned options schema used directly
by runtime validation. `delegation/config.schema.json` extends the published
OpenCode schema and validates plugin options for the installed `/delegation`
package path. Associate that companion schema with `opencode.json(c)` in your
editor. If the editor gives the root `$schema` precedence, set it to the local
companion file URL; the companion still references `https://opencode.ai/config.json`.
Adapt its package matcher when using a differently named package alias.
The options schema's `$id` identifies its version. The companion omits `$id`
so its relative options reference resolves to the installed sibling file.

An optional `$schema` inside the options object is accepted as an annotation,
but nested annotations alone do not associate a schema in every editor.
Native `{file:...}` substitution produces string content, so it is not used to
transport an options object.

### Native runtime compatibility

The packaged executable is `2.3.0-delegation.1`: nixpkgs OpenCode 2.3.0 with a
small native backport in `plugins/delegation/native-config-reader.patch`.
It exposes the runtime's own `ctx.config.get()` in both Effect and Promise
plugins and canonicalizes local plugin identities while retaining their
configured watch paths. It supports standalone execution without discovering
or starting another service. The Nix override rejects an unreviewed base-version
upgrade. Remove the backport once an upstream release supplies these capabilities.
On an unpatched runtime, the adapter reports the missing capability and denies
delegation rather than silently broadening access.

Builds do not activate a host. After intentionally activating the new executable,
restart the background service outside an active session as described below.
Ordinary delegation-config edits do not require a restart.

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
consumer sets `agents.<role>.model` in native config or selects a delegation
preference. Workflow reviewers must be in the effective available set.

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
