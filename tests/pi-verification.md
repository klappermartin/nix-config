# Pi migration verification

Implementation baseline: 2026-11-30, repository
`314e13ccc6c7adc7eb489cf8f5acc933d5c5505e`, Pi 1.6.0.
The initial working tree contained an unrelated untracked
`reconciled-consumer-paths.md`; preserve it.

Known-good activated system:
`/nix/store/yy4xhicski0xmrkbx2319fx3h8x231mm-darwin-system-26.11.594c680`.
This records recovery information, not a guarantee that garbage collection will
retain the generation indefinitely.

## Parity matrix

| Capability | Implementation owner | Verification / current state |
| --- | --- | --- |
| Writable settings and static resources | Native Home Manager Pi module | PASS: actual generated merger, SDK writes, repeat activation, removal, arrays/package identity |
| Shared and company MCP inventory | Nix module + native Pi MCP | Both hosts build; connection results below |
| Patched LSP | Shared executable wrapper | PASS: native Pi MCP/codemode, real TS diagnostics/navigation and refresh |
| Provider denial, including compaction/resume | Version-pinned Pi request guard | PASS: zero forbidden requests; positive compaction control succeeds |
| Skills and handoff | Shared assets + Pi prompts | PASS: twelve unique skills, prompt and bundled assets load; `$@` supported by pinned Pi |
| Directory role selection/inheritance | Workflow extension | PASS: resolver tests, canonical ancestry/trust, errors, edits/deletion; live recovery after reload |
| Reviewer tool restrictions | Child registry + MCP exclusions | PASS: all five Nix roles; native write/shell and actual MCP controls |
| Model preference/explicit override | Workflow extension | PASS: explicit denied and unavailable models do not launch; variant syntax rejected |
| Background children and continuation | Workflow extension | PASS: notification after close, in-flight follow-up, preserved transcript/model, excluded/denied continuation rejected |
| Turn limits | Child runtime | PASS: one-turn limit yields one child model request |
| Work/personal UI workflows | Extension + preset assets | Catalog filtering and excluded invocation PASS; real rendered reviews NOT VERIFIED |
| Reload, resume, worktrees and isolation | Pi runtime + workflow resolver | Resolver location isolation and SDK reload/resume PASS; concurrent external Git-worktree sessions pending |

## Compatibility spike

Run `node tests/pi-compatibility.mjs` against the installed Pi 1.6.0 SDK.
`PI_SDK_ROOT` can select a built candidate package root.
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

### Live loopback fixtures

```sh
runtime=$(nix build --no-link --print-out-paths .#pi-runtime)
workflows=$(nix build --no-link --print-out-paths .#pi-workflows)
export PI_SDK_ROOT="$runtime/lib/node_modules/pi-monorepo"
export PI_WORKFLOWS_PATH="$workflows"
node tests/pi-compatibility.mjs
node tests/pi-workflows.mjs
node tests/pi-lsp.mjs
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
| Codegraph | Connected; `codegraph_explore` discovered |
| Codebase Memory | Connected; 17 tools discovered with the account's normal cache |
| Context7 | Connected; both documentation tools discovered |
| grep.app | Connected; `searchGitHub` discovered |
| Exa | Connected; configured `web_search_exa` discovered |
| LSP | Useful diagnostics/navigation operations passed as above |
| Linear | `needs-auth`; requires Pi OAuth sign-in on the personal host |
| Figma | `fetch failed`; local `127.0.0.1:3845` endpoint unavailable |
| Firefox / MCP-NixOS | Packaged for project opt-in; live operations pending |

An initial Codebase Memory check with a temporary HOME was correctly rejected
because the running account daemon used another cache directory. Retesting with
the ordinary account cache connected successfully. Existing daemon sessions were
not stopped. Connectivity/tool discovery alone does not establish useful-operation
parity for every remote integration.

## Remaining acceptance and rollout

The implementation candidate is ready for the remaining environment-dependent
acceptance work, not OpenCode retirement:

1. Supply actual approved company provider IDs/scopes in private
   `~/.pi/agent/provider-policy.local.json`. It is currently absent. Company
   configuration intentionally requires it and denies requests without it.
2. Authenticate the intended remote provider and personal-host OAuth integrations.
   Run real remote/local model tool-use checks, including the Qwen workaround.
3. Perform useful operations for remaining MCPs and trusted optional project MCPs.
4. Run concurrent actual sessions in external Git worktrees and exercise plan-mode
   shell and MCP paths through the interactive client.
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
