# OpenCode

Home Manager installs OpenCode V2, MCP executables, the TypeScript language
server, and a small baseline of skills.

## Native directory-scoped delegation

The wrapper runs stock nixpkgs OpenCode. Shared agents are model-neutral and
reviewers retain their read-only permissions. Common delegation guidance is
registered through native `instructions`; work/personal presets select the
UI-review workflow. There is no custom delegation plugin or runtime patch.

### Select a complete set of subagents

Put ordinary native configuration in `opencode.jsonc` at the directory whose
descendants should use it. A primary's `subagent` permissions control its launches:
deny everything first, then allow the complete desired set. Configure each
primary you use; this example covers `build` and `plan`.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "build": {
      "permissions": [
        { "action": "subagent", "resource": "*", "effect": "deny" },
        { "action": "subagent", "resource": "general", "effect": "allow" },
        { "action": "subagent", "resource": "code-reviewer", "effect": "allow" }
      ]
    },
    "plan": {
      "permissions": [
        { "action": "subagent", "resource": "*", "effect": "deny" },
        { "action": "subagent", "resource": "general", "effect": "allow" },
        { "action": "subagent", "resource": "code-reviewer", "effect": "allow" }
      ]
    }
  }
}
```

Use the same pattern under `agents.<name>.permissions` for a custom primary.
An unlisted role is denied even if it is added to the catalog later. The rules
only affect subagent launches; child agents use their own tool permissions.
The installed reviewer definitions deny mutations and recursive delegation.

A child directory can supply another complete permission block for each primary.
Its initial deny-all cancels earlier subagent allows, then its exceptions select
the new set. Keep only the deny-all rule to disable delegation. Omit the block
to inherit; removing a local declaration restores the remaining native rules.
An empty `agents` object or empty `permissions` array does **not** disable
delegation or erase inherited rules.

These are ordinary permission preferences, not higher-authority restrictions.
Native session permissions and configuration policies still participate in the
decision. Use `policies` for hard restrictions, such as approved providers:
broader policies can prevent a child from re-enabling a denied resource.

### Models and step limits

Consumer-owned native agent entries set explicit preferences:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "code-reviewer": { "model": "provider/model#variant", "steps": 12 }
  }
}
```

Replace the example model with an available actual model. These fields merge
with the shared role's description, instructions and permissions. A role without
a configured model uses the calling session's model. An explicit subagent-tool
model can override that preference; provider policy still applies.

Native configuration has no custom `"inherit"` or `"session"` preference values.
Omitted fields inherit, and `{}` does not clear an ancestor's model or step
limit. To return to session-model inheritance or unlimited steps, remove or move
the ancestor setting to narrower scopes. Otherwise supply an explicit replacement.
Shared role definitions therefore leave both fields unset.

### Configuration order and inspection

OpenCode merges global configuration, direct ancestor documents far-to-near,
then `.opencode` ancestor documents far-to-near, followed by higher-priority
sources. Every `.opencode` document outranks every direct document. Use one form
consistently for nested selections. Policies have their own reverse authority;
see [native permissions](https://opencode.ai/docs/permissions) and
[policy precedence](https://opencode.ai/docs/policies#precedence).

Use the published `$schema` shown above. Inspect sources and role definitions:

```sh
opencode api get /api/config
opencode api get /api/agent
```

The agent catalog is not an effective launch allowlist. Check a current session's
permission decision for a particular role (replace `SESSION_ID`):

```sh
opencode api post /api/session/SESSION_ID/permission \
  --data '{"action":"subagent","resources":["code-reviewer"]}'
```

Edits/deletion refresh future operations; moves and external worktrees use their
destination configuration. Native continuation authorizes the supplied role and
can change an existing child's role, including when its old role is now excluded.
Use a fresh child for a different assignment/role or after changing restrictions.
Use a fresh primary session when switching workflows: old instructions and
explicit session model selections are retained.

A required but unavailable reviewer means **NOT VERIFIED**, rather than a
substituted or inferred independent pass.

### Migrate from the retired adapter

Before activation, translate any consumer-owned registration of
`~/.config/opencode/delegation`:

1. Resolve its effective roles and model/step preferences across ancestors.
2. Express each primary's selection as a native deny-all-plus-allowlist block.
3. Move preferences to `agents.<role>.model` and `.steps`; handle inherited
   scalar resets by relocating the parent setting as described above.
4. Remove the old plugin entry and companion-schema association. Remove only
   that entry when the configuration also registers other plugins.
5. Replace references to `delegation_status`/`delegation.status` with native
   configuration and permission inspection.

The former empty role map becomes a deny-all permission rule, **not**
`agents: {}`. The adapter's per-role inheritance/reset syntax, custom validation
and previous-child-role check are retired.

Home Manager removes its old managed plugin/schema links on activation. It does
not rewrite consumer-owned project configurations. Back up files being migrated.
After activation, restart the background service outside an active session and
start fresh sessions. Ordinary configuration edits do not need a service restart.
Rollback restores both the previous Nix generation and matching consumer configs.

## MCP scope

| Scope | Servers |
| --- | --- |
| Global on both Macs | Codegraph, Context7, grep.app, LSP, Exa web search |
| Personal M2 | Linear, local Figma |
| Company M5 | Codebase Memory; Linear and Figma disabled |
| Installed, enabled only by projects | `mcp-nixos`, `firefox-devtools-mcp` |

The [shared inventory](../ai-tools/mcp.nix) renders these entries for each client.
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
consumer sets `agents.<role>.model` in native config. Workflow reviewers must be
permitted by the calling primary's native subagent permissions.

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
repeatable permission/provider enforcement, preset and rendered UI
checks, including their observed results and limitations.

[`default.nix`](default.nix) installs the [common skill catalog](../ai-tools/skills.nix)
plus OpenCode's `delegation` and `lsp-setup` skills. See [vendor provenance](../ai-tools/vendor/README.md)
for sources and licenses. The five [shared reviewer prompts](../ai-tools/reviewers.nix)
receive their OpenCode permissions in [`agents/reviewers.nix`](agents/reviewers.nix).
The [patched LSP CLI](../ai-tools/vendor/lsp-tools-mcp/README.md) is shared with Pi.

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
