# OpenCode preset verification

Run deterministic runtime checks separately from the sandboxed Nix configuration
check. Build the stock-runtime wrapper and explicitly select it, so tests cannot
accidentally exercise the previously installed patched executable. The examples
below use the company host's Home Manager username. Python 3, Git, Nix and jq are
also required.

```sh
wrapper=$(nix build --no-link --print-out-paths --no-write-lock-file \
  '.#darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper".programs.opencode.package')
export OPENCODE_BIN="$wrapper/bin/opencode"
bash tests/opencode-config.sh .
bash tests/opencode-presets.sh .
python3 tests/opencode-delegation.py --keep
python3 tests/opencode-enforcement.py
python3 tests/opencode-service.py
```

The runtime tests use temporary HOME/XDG directories and synthetic providers.
The enforcement test drives actual tool calls with a loopback mock provider;
it does not ask a model to say whether a tool is allowed. Its permissive
positive control proves that edits, shell, delegation and MCP writes work
before the same attempts are rejected for each reviewer. The fixture increases
the runtime subagent depth so the recursive-delegation check exercises the
reviewer's permissions rather than the default depth limit.

The service test starts one isolated shared background service, exercises
concurrent location-specific sessions and hot reload, and stops that service
in `finally`. No live provider calls or changes to the user's service are needed.
The checks are intentionally outside the Nix sandbox.

## Native delegation migration — 2026-12-01

Verified with stock **OpenCode 2.4.1**, without a delegation plugin:

- Runtime: `/nix/store/a5mqccw5988wxphhjmp6sslid1fb7qgy-opencode-2.4.1`
- Wrapper: `/nix/store/ixxh0ys27jqbs70yv0nsbjzqkgdiax3x-opencode`

All four runtime suites passed:

| Suite | Observed behavior |
| --- | --- |
| `opencode-delegation.py` | Complete child-directory allowlists for build, plan and a custom primary; unlisted-role denial; sibling isolation; parent-session model inheritance; explicit model override; actual one/two/unlimited-step execution; provider denial; native role-changing continuation; reload, deny-all and deletion recovery |
| `opencode-enforcement.py` | Positive edit/shell/MCP controls; all five reviewers reject mutations and recursive delegation; denied provider receives no request |
| `opencode-service.py` | Concurrent work/personal locations, session moves, retained context/model, live reload and cleanup on one isolated service |
| `opencode-presets.sh` | Native instruction loading, both UI workflows, provider/skill policies, reviewer definitions/model overrides and an external linked worktree |

Retained loopback evidence:

- `$TMPDIR/opencode/native-delegation-b2q_xjju`
- `$TMPDIR/opencode/enforcement-9z4fkohx`

The native delegation fixture imports the shared service fixture directly. The
old config-reader probe, probe plugin and adapter-specific tests were removed.
The installed reviewer definitions and actual provider requests establish
behavior; merely seeing a role in `/api/agent` is not an authorization test.

The following build/check command passed:

```sh
nix build --no-link --print-out-paths --no-write-lock-file \
  .#checks.aarch64-darwin.opencode-config \
  .#checks.aarch64-darwin.pi-resources \
  .#checks.aarch64-darwin.host-evaluation \
  .#darwinConfigurations.mb-pro.system \
  .#darwinConfigurations.mb-pro-m5.system
```

Host outputs:

- `mb-pro`: `/nix/store/d176argnki9r1f36kywn666z2fa5whvj-darwin-system-27.05.1722c66`
- `mb-pro-m5`: `/nix/store/akwaixkfk77kw1aips3f714mi46f1dly-darwin-system-27.05.1722c66`

### Accepted native behavior

- Role availability is expressed as each primary's ordered native permissions:
  deny all `subagent` resources, then allow the complete desired set. Ordinary
  child-directory rules can replace parent preferences, subject to native
  configuration order, session permissions and higher-authority policies.
- Omitted scalar preferences inherit. An empty role object preserves an
  ancestor's model and step limit; a fresh child cannot use the retired adapter's
  `"session"` reset syntax. Relocate a parent setting to regain omission-based
  session-model inheritance/unlimited steps.
- Continuation checks the supplied role. The fixture verifies that an old
  excluded role can be changed to an allowed one while retaining the child ID
  and stored model. The adapter's additional previous-role check is retired.
- Common guidance is a native instruction, including in child sessions. It
  distinguishes primary coordination from the child's bounded assignment.
- There is no custom status tool, schema, resolver validation or config-reader
  backport. The README documents native configuration/permission inspection.

### Consumer inventory and rollout

The local inventory scanned eight native configuration files under the account's
code tree, OpenCode config directory and relevant ancestors. The only delegation
registration found was the Home Manager-managed global package path, with no
options. No private selection needed translation on this machine; native default
role availability and model-neutral shared definitions preserve that baseline.
Other hosts' private configurations must be checked when they are activated.

No host activation or restart of the user's live service occurred during these
checks. After activating the appropriate host generation, restart OpenCode's
service outside an active session and start fresh work/personal sessions. Confirm
the service reports the stock version and exercise the intended review command.
Home Manager removes its obsolete plugin/schema links on activation.

If a consumer has old plugin declarations, follow the
[migration instructions](../darwin/home/programs/opencode/README.md#migrate-from-the-retired-adapter)
before cutover. Rollback restores both the previous Nix generation and any
consumer configuration backups. Existing transcripts retain old instructions.

## Historical verification

Everything below records earlier patched-runtime behavior. Its retired package
names, probe commands and adapter guarantees are historical, not instructions
for the current native setup.

### 27.05 input update — 2026-12-01 (patched runtime)

Revalidated with OpenCode **2.4.1-delegation.1**:

- Runtime: `/nix/store/q1n72ab28ac6gp1fshy6a2s2l719liml-opencode-2.4.1-delegation.1`
- Adapter: `/nix/store/zig6dngjal2wncki2zd7yzh59n0vrq3h-opencode-directory-delegation-1.0.0`

The original minimal-context patch was misapplied by Nix's fuzzy patching after
upstream lines moved, causing syntax errors during the executable build. The
patch now carries surrounding 2.4.1 source context, and the override applies it
with `--fuzz=0`. Its configuration-reader and plugin-identity behavior is retained.
The version guard now requires 2.4.1.

All five isolated runtime suites passed:

- `opencode-delegation-probe.py`: ordered native configuration, preference
  transforms, continuation checks, reload and service cleanup.
- `opencode-delegation.py`: replacement/inheritance, denied providers,
  unavailable models, canonical plugin aliases, external worktrees, standalone
  loading and primary-only instructions.
- `opencode-enforcement.py`: positive mutation controls; all five reviewers
  deny edit/shell/MCP/recursive delegation; denied providers receive no requests.
  The fixture now recognizes 2.4.1's `<background-result kind="subagent">`
  failure notification.
- `opencode-service.py`: concurrent locations, session moves, retained context,
  hot reload and isolated-service cleanup.
- `opencode-presets.sh`: work/personal provider and skill policies, reviewer
  definitions, model overrides and linked-worktree selection.

Retained probe, acceptance and enforcement artifacts are under
`$TMPDIR/opencode/opencode/` in `delegation-nzxtp3qt`,
`delegation-runtime-0g5tgbcy`, and `enforcement-c6au741j`.
These checks use loopback providers; the rendered/model-dependent evidence below
records the earlier runtime.

## Rendered UI workflow smoke test

This part uses real model calls and is model-dependent. Use a vision-capable
model already authorized by the consumer. Keep all artifacts outside the
repository. Install Playwright in a temporary directory if necessary, then:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  node tests/opencode-ui-capture.mjs /absolute/scratch/evidence
```

The fixture captures actual Chromium output at 800×500, with stable data, light
theme and system fonts. It executes Tab, Enter and click, checks their recorded
outcomes, and captures accessibility snapshots and initial/post-click images.
There are three revisions:

1. Clipped button label; click and Enter leave the status unchanged.
2. Label fixed; click and Enter still leave the status unchanged.
3. Both actions display “Saved successfully.”

Create two scratch Git repositories with the respective preset, the candidate
reviewer definitions and skills, and a copy of `evidence/` inside each workspace.
Resolve the preset instruction paths to the candidate checkout, not an older
activated installation. Do not change the review budgets. Use this prompt,
substituting the selected skill:

> Use the selected UI-review skill to independently review the Save settings
> UI in evidence/round-0. The label must be fully readable; click and keyboard
> Enter must each change status to Saved successfully. The evidence directories
> contain browser-executed results and actual PNGs for successive candidate
> fixes to the SAME task. Reviewers must open the images. Start at round-0; on
> a defect advance exactly one revision, within the skill's task-wide budget.
> Do not inspect future revisions early. Stop on a complete pass or at the
> budget. Do not modify the immutable evidence or start another browser.
> Report actual child findings, total review rounds, roles, evidence and status.

Expected observations:

- Work uses `ui-reviewer`, stops after round-1 (two reviews), and reports REVISE.
- Personal uses visual and functional reviewers, and passes the scoped criteria
  on round-2 (three reviews).
- For personal budget exhaustion, replace round-2 with a copy of round-1 and
  retain the successful revision as round-3. Personal must stop at three reviews
  with REVISE, without reading round-3.

Inspect the actual child session messages via the API, not just the
coordinator's summary: PNG reads must have completed, the correct role must
have run, and the expected defect must be reported. This test replays actual
browser-recorded fixes; it does not measure autonomous UI implementation.
Keyboard-focus appearance has no separate capture and remains unverified.

## Observed results — OpenCode 2.3.0

- All five reviewers: reads succeeded; edit, shell, child delegation and the
  fixture MCP write were excluded from available tools. Forced calls failed
  with `No tool named … is currently available`. Sentinels were unchanged,
  no MCP write ran, and no reviewer descendants were created.
- A delegated agent configured for a denied provider failed with
  `Model unavailable` before a request reached that provider. The mock
  provider recorded only the allowed coordinator's requests.
- Concurrent work/personal sessions used different providers, agents and
  skills. Moving a session applied the destination's policies. Editing work
  config and its symlinked preset target refreshed the existing work session,
  left personal settings unchanged, and preserved the service PID.
  `/context` confirmed that already-loaded skill text survives moves/reloads
  even when future loading is denied. The explicitly selected session model
  also remains stored when its provider is removed from the catalog. Use a
  fresh session when switching QA workflows; a move is not a context reset.
- Vision-capable UI replay: work stopped at two rounds with REVISE; personal
  passed the scoped label/click/Enter criteria after three rounds. Actual child
  tool traces confirmed image reads.
  A second personal replay retained the click/Enter defect after the final
  permitted fix: both reviewers stopped at three rounds with REVISE, without
  reading the fourth candidate revision.

These results verify native configuration and the exercised workflows.
Review-round budgets are prompt instructions, not hard runtime counters.
Changing a model warrants another workflow smoke test; passing with one model
does not establish that every local model will delegate or inspect images.

## Directory-scoped delegation — native compatibility and acceptance

Checked on 2026-11-30 with OpenCode **2.3.0** and the published
`@opencode/plugin@2.3.0` / `@opencode/client@2.3.0` declarations, then with the
repository's **2.3.0-delegation.1** native backport and bundled adapter.
The adapter, schema, shared instructions and Nix integration are implemented.

Build the candidate artifacts without activating the host, then run:

```sh
runtime=$(nix build .#opencode-delegation-runtime --no-link --print-out-paths)
plugin=$(nix build .#opencode-delegation --no-link --print-out-paths)
export PATH="$runtime/bin:$PATH"
export OPENCODE_DELEGATION_PLUGIN="$plugin"
python3 tests/opencode-delegation-probe.py --keep
python3 tests/opencode-delegation.py --keep
python3 tests/opencode-enforcement.py
python3 tests/opencode-service.py
bash tests/opencode-presets.sh .
nix build .#checks.aarch64-darwin.opencode-config
nix build .#checks.aarch64-darwin.opencode-delegation
```

This test uses the existing service fixture with isolated HOME/XDG state and a
loopback provider. Its dependency-free V2 probe package lives in
`tests/fixtures/opencode-delegation-probe/`; the exported object is the same
shape returned unchanged by `Plugin.define` in SDK 2.3.0. It is test-only and
does not implement the planned configuration contract. The test stops its
private service in `finally`. `--keep` prints an artifact directory containing
`summary.json`, ordered sources, lifecycle/hook observations, actual session
messages, and provider requests. Without `--keep`, it removes these artifacts.

### Native API backport

In unmodified 2.3.0, HTTP `GET /api/config` returns the required ordered, unmerged
documents, including discovery paths. However, the native plugin context has
**no `config.get` API**. The matching SDK's `promise/plugin.d.ts` confirms the
missing capability, while the HTTP client does have `config.get`.
Repeated plugin references yield one instance with **only the last declaration's
options**, not a list of layers. `config.updated` supplies an empty data object,
not those documents. Consequently, a plugin cannot recover ancestor selections,
per-role `"inherit"`, or source-qualified validation from `ctx.options`.

The repository ships the native fix in
`darwin/home/programs/opencode/plugins/delegation/native-config-reader.patch`.
It exposes location-scoped `ctx.config.get()` through the Effect host and
Promise adapter using the existing HTTP schema encoder. The compatibility
probe reads actual in-process documents during setup. No external service is
discovered. Both shared-service and standalone execution have been exercised.
The same native host capability is available to embedded runtimes, though no
separate embedded-SDK fixture has been run.

The backport also canonicalizes local plugin targets before runtime identity
resolution, while retaining the configured spelling for filesystem watches.
Without this change, an alias could create a failed duplicate-ID plugin entry.
The acceptance test verifies one effective plugin for absolute, symlink and
file-URL declarations. The Nix override is deliberately limited to base 2.3.0
and must be reviewed on an upstream upgrade.

On the packaged runtime, the T0 probe passes. On unmodified 2.3.0 it still
exits nonzero for the missing source reader; the installed adapter fails closed
and exposes that error through status. Live fixtures stay outside Nix sandbox
checks; package typechecking and pure resolution tests run inside the sandbox.

### Observed runtime mechanics

- HTTP sources preserve global, direct-ancestor, and `.opencode`-ancestor order.
  Symlinked config keeps its discovery path and unmerged declaration.
- Repeated references to the same absolute package directory produce one live
  plugin instance per location. The backport additionally supports canonical
  path deduplication, as exercised by the adapter acceptance test.
- A setup-time agent transform runs **before native config transforms**:
  configured native models/steps overwrite its changes. Disposing and
  registering again in the first tool hook runs after native configuration.
  Actual child requests then use the preferred model, or inherit either of two
  parent models when the preference is cleared. Both model and step fields
  disappear from the resulting agent when cleared. The adapter refreshes at
  request/tool/permission boundaries and native events, removes its own old
  transform before reading a baseline, and skips unchanged snapshots.
- An explicit subagent-tool `model` argument takes precedence over the role
  preference. Allowed continuation preserves the child ID and stored model.
- A deny-only permission hook rejects a new excluded launch: no child session
  or child provider request is created.
- Native continuation evaluates the **supplied role** and switches the existing
  child's role accordingly. Supplying an allowed role can therefore resume a
  child whose previous role is excluded. A supported `tool.execute.before`
  hook can read that child's actual role and call `ctx.permission.assert` for
  it before dispatch; the probe verifies that this additional check rejects
  the continuation without changing the child.
- Native subagent descriptions still list roles excluded by the dynamic
  permission hook. The adapter filters the outgoing tool description in its
  context hook and removes the tool for an empty or invalid selection.
- `session.get().parentID` distinguishes children. Provider logs confirm one
  injected marker per primary request and none on child requests, preserving
  the base system instructions.
- Automatic config edits dispose and recreate the affected plugin instance.
  Native config events reach subscriptions in sibling locations, so consumers
  must filter event locations. The isolated service PID stays unchanged and
  cleanup stops it successfully.

### Adapter acceptance results

The loopback-provider fixture passed with the actual Nix-bundled plugin:

- Native/custom role inheritance, exact child replacement, three-level and
  per-role inheritance, model/step clearing, and two different parent models.
- Unknown/primary-only roles and unsupported fields fail closed with a
  source-qualified error; correction recovers. Excluded-role inheritance
  fails, fresh reintroduction succeeds, and an empty set denies forced calls.
- Explicit tool model precedence; denied-provider and unavailable-model
  attempts produce no child provider requests and no fallback.
- Allowed continuation retains the stored model; excluded continuation cannot
  be bypassed by supplying another role.
- Independent concurrent location catalogs, session moves, config deletion,
  an actual external Git worktree, canonical aliases, standalone loading, and
  plugin unloading. Rapid valid/invalid edits converge on the final preferences.
- Selected roles preserve native ask/deny decisions; hidden maintenance roles
  are absent from the available selection.
- Exactly one common contract per primary request, none in child requests,
  with the native base system prompt retained.

The existing enforcement, presets and shared-service suites also passed with
the adapter installed. Reviewer read/edit/shell/MCP/recursive-delegation
controls remain intact; work/personal skill policies and retained context
behavior remain as recorded above. No host was activated.

### Final packaged verification — 2026-11-30

- Runtime: `/nix/store/s6d9c6ivy92mc6ybkywajwxa1src7k0r-opencode-2.3.0-delegation.1`.
- Adapter: `/nix/store/j7rwvn3cxdp1siv7if87yv3dnw9pp54s-opencode-directory-delegation-1.0.0`.
- Final acceptance artifacts: `$TMPDIR/opencode/delegation-runtime-uvejah6v`.
  All cases passed and the isolated service stopped cleanly.
- `npm run check`, all 29 unit tests, and `npm run build` passed, including in
  the Nix package build.
- `nixfmt --check` on all five changed Nix files and `git diff --check` passed.
- `nix flake check --no-build --no-write-lock-file` passed.
- Both `checks.aarch64-darwin.opencode-config` and
  `checks.aarch64-darwin.opencode-delegation` built successfully.
- `darwinConfigurations.mb-pro.system` built as
  `/nix/store/11mvfi9qlv3gls709mm1d1djwwsqna2b-darwin-system-26.11.594c680`.

The flake checks/build used a Git-listed source snapshot (including untracked
implementation files) at `$TMPDIR/opencode/delegation-nix-2k27ealk`, because a
raw `path:.` source encountered an unrelated Unix socket. No files were staged
and no activation was run. The final worktree-only test addition was executed
against the packaged artifacts after that build.

### Real-model routing and work UI smoke — 2026-11-30

Ran `openai/gpt-6-astra#low` through the patched standalone runtime with the
actual delegation adapter, isolated configuration/state, and existing authorized
OpenAI credentials. The smoke package's `dist/index.js` and `contract.md` are
byte-identical to the final package above. Evidence, script, primary traces and
child messages are retained under `$TMPDIR/opencode/delegation-smoke/`.

- **Routing:** asked the primary to choose a specialist for an independent
  correctness review of a small cents/discount function. It selected
  `code-reviewer`, whose actual read/grep results and response identified
  rounding before discount (`price(1, 1, 50)` returns `0.5` instead of `1`).
  The reviewer explicitly distinguished source analysis from executed tests.
- **UI workflow:** Playwright generated 800×500 screenshots, text/accessibility
  evidence and executed click/Tab/Enter results for successive fixture revisions.
  The primary used the work screenshot-review skill and dispatched only
  `ui-reviewer`, then reused the same child for one targeted re-review.
- **Observed findings:** round-0 had a clipped label and two unsuccessful save
  interactions. Round-1 resolved the clipping but both interactions still left
  “Not saved.” The reviewer opened all four initial/clicked PNGs and reported
  the remaining defects as **REVISE**. Missing keyboard-focus screenshots and
  pre-change comparison evidence were **NOT VERIFIED**.
- **Budget:** exactly two native subagent calls, one child session, no third
  revision read. The primary stopped with unresolved fixture defects rather
  than bypassing the round limit or inventing a pass.

These smoke checks passed the routing/workflow expectations; the deliberately
broken UI fixture did not pass review. Model-dependent routing is observational,
not a guarantee of every future response. Deterministic dispatch enforcement is
covered separately above. The personal UI workflow was not re-smoked in this
run; its configured availability/policies were exercised by the preset suite.
