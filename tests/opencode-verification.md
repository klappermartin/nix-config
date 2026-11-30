# OpenCode preset verification

Run deterministic runtime checks separately from the sandboxed Nix configuration
check. They require OpenCode 2.3.x, Python 3, Git, Nix and (for the shell test) jq:

```sh
bash tests/opencode-config.sh .
bash tests/opencode-presets.sh .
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
