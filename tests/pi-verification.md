# Pi migration verification

Implementation baseline: 2026-11-30, repository
`314e13ccc6c7adc7eb489cf8f5acc933d5c5505e`, Pi 1.6.0.
The initial working tree contained an unrelated untracked
`reconciled-consumer-paths.md`; preserve it.

Known-good activated system:
`/nix/store/yy4xhicski0xmrkbx2319fx3h8x231mm-darwin-system-26.11.594c680`.
This records recovery information, not a guarantee that garbage collection will
retain the generation indefinitely.

## Stock Pi policy extension — 2026-12-01

The candidate uses **stock nixpkgs Pi 1.6.1**. On the same binary the loopback
fixture sent one request with a restrictive policy but no extension, and zero
forbidden requests with the extension active. Denied direct runtime operations
did not enter request authentication. Tests are mandatory (no patched-method skip).

- `pi-compatibility.mjs`: concurrent isolated sessions; allowed and denied
  compaction; resume with a fresh runtime; denial during and after extension
  reload; provider re-registration, a new
  provider with a different API, virtual routing, deferred fetch/cancel, image
  and classifier calls.
- `pi-cli.mjs`: actual bundled CLI, normal `settings.packages` and explicit `-e`
  loading, active guard status, live policy edits, replacement runtimes after
  fork/new/resume, and the worktree/MCP/plan-mode checks.
- `pi-workflows.mjs`: all five reviewers; revoking a child's provider while its
  first request was in flight and a follow-up was queued prevented **all later
  requests** from that child. The full suite made 96 loopback requests.
- `pi-lsp.mjs`: real TypeScript diagnostics, navigation and config reload.
- `nix flake check` and both full Darwin host builds passed. Neither host was
  activated in this verification.

Use the [live fixture commands](#live-loopback-fixtures) below when updating Pi.
The following native-patch records describe earlier builds, not the current
enforcement mechanism.

## 27.05 input update — 2026-12-01 (previous native guard)

The request-policy guard was revalidated against Pi **1.6.1** using:

- Runtime: `/nix/store/jdv5mv33djyr12xrh4wqavfzz38d32nj-pi-coding-agent-workflows-1.6.1`
- Workflows: `/nix/store/sawnsjk9nizn7962ylqfhyhsnga1kva5-pi-workstation-workflows-1.0.0`
- The generated five-reviewer role catalog, selected through `PI_ROLES_PATH`.

The patch now includes surrounding upstream context and applies with
`--fuzz=0`, so an upstream change cannot silently discard its context.
The version guard and compatibility fixture now require 1.6.1.

All four isolated runtime suites passed:

- `pi-compatibility.mjs`: the extension hook still catches a thrown denial and
  sends a request; the native guard sends zero denied requests, including after
  policy changes before compaction/resume and in concurrent session scopes.
- `pi-workflows.mjs`: all five reviewers, positive mutation controls,
  continuation, cancellation, model/provider selection, reload and planning;
  90 loopback provider requests.
- `pi-cli.mjs`: external-worktree isolation, live provider denial, planning
  restrictions/recovery and project MCP trust boundaries.
- `pi-lsp.mjs`: real TypeScript diagnostics, definition navigation, correction
  freshness and configuration reload.

## Parity matrix

| Capability | Implementation owner | Verification / current state |
| --- | --- | --- |
| Writable settings and static resources | Native Home Manager Pi module | PASS: actual generated merger, SDK writes, repeat activation, removal, arrays/package identity |
| Shared and company MCP inventory | Nix module + native Pi MCP | Both hosts build; connection results below |
| Patched LSP | Shared executable wrapper | PASS: native Pi MCP/codemode, real TS diagnostics/navigation and refresh |
| Provider denial, including compaction/resume | Workflows extension on stock Pi | PASS when active: zero forbidden requests; positive compaction control succeeds |
| Skills and handoff | Shared assets + Pi prompts | PASS: twelve unique skills, prompt and bundled assets load; `$@` supported by pinned Pi |
| Directory role selection/inheritance | Workflow extension | PASS: resolver tests, canonical ancestry/trust, errors, edits/deletion; live recovery after reload |
| Reviewer tool restrictions | Child registry + MCP exclusions | PASS: all five Nix roles; native write/shell and actual MCP controls |
| Model preference/explicit override | Workflow extension | PASS: explicit denied and unavailable models do not launch; variant syntax rejected |
| Background children and continuation | Workflow extension | PASS: notification after close, in-flight follow-up, preserved transcript/model, excluded/denied continuation rejected |
| Turn limits | Child runtime | PASS: one-turn limit yields one child model request |
| Read-only planning | Workflow extension + native CLI dispatch | PASS via RPC: user shell, model write/shell, direct/codemode/deferred MCP denied; inspection and exit recovery succeed |
| Local model tool use | Generated Ollama catalog + scoped format reminder | PASS: Qwen 14B and Qwen3-Coder 30B native file reads in coordinators and read-only children; stock-prompt failure documented below |
| Work/personal UI workflows | Extension + preset assets | Catalog filtering and excluded invocation PASS; real rendered reviews NOT VERIFIED |
| Reload, resume, worktrees and isolation | Pi runtime + workflow resolver | PASS: SDK reload/resume and separate concurrent CLI processes in external Git worktrees |

## Compatibility spike

The original spike ran against Pi 1.6.0. The current fixture uses
`PI_WORKFLOWS_PATH` and `PI_SDK_ROOT` (commands below).
The fixture creates disposable agent/project directories, a loopback provider
and synthetic registered tools. It uses no real credentials or model calls.

Observed on the stock 1.6.0 package:

- Positive-control provider request reached the fixture once.
- A `before_provider_request` handler threw a denial error; Pi reported an
  extension error and still sent one request. This hook is not a policy gate.
- With `tools = [read, grep, find, ls]` and `excludeTools = [mcp__*]`, a forced
  synthetic MCP-shaped write failed, the sentinel remained unchanged, and read
  succeeded.

The user selected a narrowly scoped, version-pinned native request guard after
the provider-hook gap was demonstrated. Subsequent tests below extend this spike.

## Implemented candidate and checks

2026-11-30: the package, settings/resource checks and both complete host builds
passed from an unstaged-source snapshot. No activation has occurred.
`nix flake check --no-build --no-write-lock-file` also passed for that snapshot.

- Pi runtime: `/nix/store/1rm7d29gwxgranfvaf9pd7z9skp0mss5-pi-coding-agent-workflows-1.6.0`
- Workflow package: `/nix/store/lym3wd7wbj7kdg4x0by7f2ljnz9cvg86-pi-workstation-workflows-1.0.0`
- Personal `mb-pro`: `/nix/store/cwm2qvkzdajr3irx0ww662fb4ha6x283-darwin-system-26.11.594c680`
- Company `mb-pro-m5`: `/nix/store/36vla9va6z9r2a83r9vqhvhi25jbadj6-darwin-system-26.11.594c680`
- Source snapshot: `/private/var/folders/2d/p4wqbwf51ylc64rkv1ry4y8h0000gn/T/opencode/pi-nix-verified-xj553se8`

The snapshot copied existing Git-tracked and nonignored untracked files, excluding
the index/socket and unrelated generated output. It did not stage changes.
Concurrent `oss-ref` extraction was preserved; Pi uses its pinned flake input.
Subsequent edits extended the executable fixture assertions and documentation;
the production sources match the built snapshot.

The final Git-backed build exposed missing sandbox inputs in the resource check:
`toString` on path-valued Home Manager sources did not retain their dependencies,
so only the two string/derivation-backed skills were visible. The resource map now
uses path interpolation, and the fixture checks source accessibility before
loading resources. The normal Git-backed build then passed all four focused checks
and both hosts, producing the same host outputs listed above. The corrected
resource check is
`/nix/store/59g4qh7qi3c32gz9jmarrh23ygzcxbd9-pi-resource-discovery-test`.

Nix checks:

- `pi-workflows`: strict TypeScript build and seven pure resolver/policy tests.
- `pi-settings`: actual native Home Manager activation script, with only the home
  pathname redirected to disposable state. Tests undeclared values, ordinary
  arrays, package identity, Pi SDK writes, repeated activation, removed
  declarations, invalid JSON, and existing/new file permissions.
- `pi-resources`: native loader discovers twelve unique skills, handoff and the
  LSP/visual-review helper assets.
- Existing `opencode-config`: PASS after shared-wrapper extraction.

The LSP bundle and patch are byte-preserving moves. Reproduction instructions,
source pins and license remain under `darwin/home/programs/ai-tools/vendor/`.

### Follow-up verification

After `af70001`, `nix flake check --no-write-lock-file` (including builds, not just
evaluation) and both explicit host builds passed. The compatibility, five-reviewer
workflow (90 requests), and real LSP suites all passed again. Formatting verification
found one long interpolation in `checks.nix`; it now matches `nixfmt`.
The expanded CLI suite and 90-request workflow suite also passed against the
Qwen-compatible workflow package
`/nix/store/7cmmcix8fkisv7npslshahi1p51z2jva-pi-workstation-workflows-1.0.0`.
Both complete host builds passed with that package:

- Personal `mb-pro`: `/nix/store/l5hx84prb9pg8li387rnnfh3b5k1hrjl-darwin-system-26.11.594c680`
- Company `mb-pro-m5`: `/nix/store/svi8v3y9r1sfhhk7sxk4qvrwfnkydp7l-darwin-system-26.11.594c680`

`tests/pi-cli.mjs` adds actual separate Pi CLI processes driven through native RPC:

- Two concurrent processes in external Git worktrees resolve their physical
  ancestors' different roles/workflows, not the original repository's declaration.
- Session files remain distinct; changing work's provider policy denies its next
  request while the concurrently live personal process succeeds.
- `/plan` blocks user shell, model write/shell, direct MCP and both codemode/
  deferred MCP paths. Read succeeds, sentinels remain intact, and all mutation
  paths succeed after `/plan` exits.
- A project MCP opt-in works in its trusted worktree and is unavailable to an
  unrelated worktree or an untrusted process in the same worktree.

These exercise CLI/RPC command dispatch, not the terminal editor/rendering.

### Live loopback fixtures

```sh
runtime=$(nix build --no-link --print-out-paths .#pi-runtime)
workflows=$(nix build --no-link --print-out-paths .#pi-workflows)
export PI_SDK_ROOT="$runtime/lib/node_modules/pi-monorepo"
export PI_WORKFLOWS_PATH="$workflows"
node tests/pi-compatibility.mjs
node tests/pi-workflows.mjs
node tests/pi-lsp.mjs
node tests/pi-cli.mjs
```

For the complete five-reviewer test, additionally set `PI_ROLES_PATH` to the
generated `roles.json` source from the evaluated Home Manager configuration.
The verified catalog was
`/nix/store/44hbrscinfw9sas0yidqph0yil64b67y-pi-roles.json`.
The LSP fixture requires `typescript-language-server` on PATH.

`pi-compatibility.mjs` proves request-level denial and native SDK resume/compaction:
the compaction positive control made two extra requests; denied compaction and
resume made **zero extra requests** after policy changed.
Concurrent SDK sessions in allowed and denied locations independently produced
one and zero requests, respectively.

`pi-workflows.mjs` runs the actual packaged coordinator/worker with a loopback
provider and a real stdio MCP fixture. With the generated catalog it verifies:

- Allowed write, shell and direct/codemode/deferred MCP mutations succeed.
- Reviewers inspect files while attempted mutations and recursive dispatch fail.
- Background results arrive after process close; continuation retains its file.
- A follow-up queued during an in-flight child request is processed in the same
  transcript. Plan mode blocks forced delegation and exiting restores dispatch.
- Role-excluded continuation, denied explicit model, denied child continuation,
  unavailable model, empty selection and malformed selection launch no child.
- Correction/deletion plus real SDK reload recovers dispatch.
- Hard turn limit, cancellation and one terminal notification.
- Both workflows omit the opposite skill from the prompt catalog and block its
  explicit slash invocation.

Lifecycle bugs found during these checks were fixed: completion before cleanup,
cancellation overwritten by success, missing direct MCP allowance for permissive
children, and child retry configuration writing into global settings.

`pi-lsp.mjs` uses native Pi MCP/codemode and the patched bundle, not a fake LSP:
TypeScript error 2322 is reported, definition navigation succeeds, a saved
correction clears diagnostics, and disabling the server in `.pi/lsp.json` takes
effect without restarting the bridge.

These deterministic provider responses verify dispatch/enforcement, **not**
independent model judgment or screenshot interpretation.

## Live MCP connection results

Connections were checked with Pi's actual `mcp list --json` in scratch projects.

| Server | Result |
| --- | --- |
| Codegraph | PASS: actual `loadSnapshot` source/callers returned through Pi codemode |
| Codebase Memory | PASS: disposable TypeScript fixture indexed, symbol found, test index deleted |
| Context7 | PASS: Nix documentation library resolved through Pi |
| grep.app | PASS: Home Manager `builtins.toJSON` examples returned through Pi |
| Exa | PASS: official Nix string-interpolation reference found through Pi |
| LSP | Useful diagnostics/navigation operations passed as above |
| Linear | `needs-auth`; requires Pi OAuth sign-in on the personal host |
| Figma | `fetch failed`; local `127.0.0.1:3845` endpoint unavailable |
| MCP-NixOS | PASS: actual Home Manager `pi-coding-agent.mutableSettings` option returned |
| Firefox | Packaged for project opt-in; live operation pending |

An initial Codebase Memory check with a temporary HOME was correctly rejected
because the running account daemon used another cache directory. Retesting with
the ordinary account cache connected successfully. Existing daemon sessions were
not stopped. Connectivity/tool discovery alone does not establish useful-operation
parity for every remote integration.

The follow-up useful-operation checks used the generated company MCP configuration
in a disposable Pi agent directory, plus MCP-NixOS temporarily added to that
directory. Project opt-in/trust isolation was independently checked with the
deterministic MCP fixture in `pi-cli.mjs`. Codegraph warned that the existing index
uses extraction version 27 while its packaged engine uses 28; no reindex was done.
Codebase Memory had no project index, so its operation used and removed a tiny
disposable index rather than indexing this checkout.

## Live local model evidence

`tests/pi-models.mjs` uses the generated model catalog, a scratch agent directory
allowing only local Ollama, and a random token in a synthetic file. Success
requires an actual native `read` tool result and a final answer containing the
previously unseen token. It neither uses company data nor certifies company
policy approval.

```sh
export PI_MODELS_PATH="$(nix eval --raw \
  --no-write-lock-file \
  '.#darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper"' \
  --apply 'h: "${h.home.file."${h.programs.pi-coding-agent.configDir}/models.json".source}"')"
node tests/pi-models.mjs
```

With Ollama 0.40.17 and the two already-installed models, the initial checks found:

- **PASS — `qwen3:14b`**: native file read and correct final token, about 4.7 seconds.
  Both requests carried the configured `reasoning_effort: "none"`.
- **FAIL — `qwen3-coder:30b`**: the request includes the native `read` schema, but
  the model returns `<function=read>…</tool_call>` as plain text, with no tool call.
  Direct replay of Pi's payload to Ollama reproduces it with both streaming and
  non-streaming requests. A minimal request and the same payload without the
  stock Pi system prompt return structured tool calls. This is a reproducible
  prompt-sensitive compatibility gap; changing the token-limit field, shortening
  the tool schema, or removing Pi's tool-list section does not fix it. Even a
  minimal nonempty system message reproduces the missing opening tag.

After the user requested a workaround, direct A/B requests showed that a short
native format reminder fixes the missing opening tag while retaining the full
system prompt. `model-compatibility.ts` installs that reminder only for the exact
`ollama/qwen3-coder:30b` model, through Pi's structured `before_agent_start` sections.
The coordinator and worker both install it. It does not interpret arbitrary model
text as tool calls, grant tools, change provider policy, or alter the model default.
Revalidate it when the Ollama/model/runtime versions change.

The combined live test now **PASSES** with the built extension. Each model performs
a native file read and returns the unseen token, then the actual forked read-only
worker reads and reports a fresh token. Observed total times were about 2.9 seconds
for Qwen3-Coder and 8.1 seconds for Qwen 14B. `PI_MODEL_IDS` can select a comma-separated
subset for individual checks. The declared 30B-A3B/8B models are not installed and
were not downloaded. Remote authenticated model checks remain pending.

## Remaining acceptance and rollout

The implementation candidate is ready for the remaining environment-dependent
acceptance work, not OpenCode retirement:

1. Supply actual approved company provider IDs/scopes in private
   `~/.pi/agent/provider-policy.local.json`. It is currently absent. Company
   configuration intentionally requires it and denies requests without it.
2. Authenticate and check the intended remote provider and personal-host OAuth
   integrations. Test any further local models when installed; Qwen 14B and
   Qwen3-Coder now pass with their respective workarounds.
3. Complete useful operations for Linear, Figma, and optional Firefox on their
   intended hosts.
4. Exercise terminal-client input/rendering on-host. External-worktree isolation
   and plan-mode shell/MCP enforcement now pass through separate native CLI/RPC
   processes.
5. Replay the rendered browser scenarios from `tests/opencode-verification.md`
   with actual image-capable children: work's two-review maximum, personal's
   three-review maximum, persistent-defect termination and missing-evidence cases.
   **Independent rendered/security review: NOT VERIFIED**; this harness's
   delegation is blocked. Synthetic role tests are not independent reviews.
6. Back up private mutable state, activate **personal `mb-pro` first on its
   machine**, then company `mb-pro-m5`, with host-specific smoke checks.
7. Complete representative coexistence use before changing the default workflow
   or retiring OpenCode and its still-shared asset paths.

Recovery and configuration ownership are documented in
[`darwin/home/programs/pi/README.md`](../darwin/home/programs/pi/README.md).
No private credentials, sessions or policy contents were added to this repository.
