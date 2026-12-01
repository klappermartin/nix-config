# OpenCode verification

The routine configuration check is `nix build --no-link .#checks.aarch64-darwin.opencode-config`.
When changing presets, reviewer permissions or the locked runtime, use the candidate binary:

```sh
wrapper=$(nix build --no-link --print-out-paths --no-write-lock-file \
  '.#darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper".programs.opencode.package')
export OPENCODE_BIN="$wrapper/bin/opencode"
bash tests/opencode-presets.sh .
python3 tests/opencode-enforcement.py
```

The first exercises both shipped presets in nested directories and an external
worktree. The second uses a loopback provider: a control can mutate files and
call MCP; the five deployed reviewers cannot. Neither needs real credentials.

For changes affecting native child permissions run `python3 tests/opencode-delegation.py`.
It launches a shipped reviewer in an isolated service, revokes permission, and
checks that trying to resume it creates neither a child nor a provider request
from the revoked child. Add `--keep` to retain the messages and provider traffic.
On stock 2.4.1 an unchanged fixture intermittently returned `allow` for an
expected `deny` on initial inspection. Keep the artifacts if it recurs. This
observation alone does not establish that a disallowed child ran.

The separate service-migration suite and patched-runtime results are archived
at `git show d500a88:tests/opencode-verification.md` (including concurrent
sessions, moves, reload and retained context). See the [current integration README](../darwin/home/programs/opencode/README.md)
for native permission semantics and migration.

## Rendered UI workflow smoke test

Generate three revisions of the same synthetic UI in a scratch directory:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  node tests/opencode-ui-capture.mjs /absolute/scratch/evidence
```

In separate fresh scratch projects, select the work or personal preset and copy
the evidence inside. With approved image-capable children, run `/review-ui` on
the Save settings flow. Start at round 0 and advance one revision per review.
Check the children's actual image reads and the recorded click and Enter results:

| Revision | Expected observation |
| --- | --- |
| 0 | Label clipped; neither click nor Enter saves. |
| 1 | Label fixed; both interactions still fail. Work stops here with `REVISE`. |
| 2 | Both interactions save. Personal can pass the scoped criteria here. |

For budget exhaustion, substitute round 1's artifacts for round 2. Personal
must stop with the defect outstanding. Withhold the screenshots in a separate
run: missing visual evidence must be `NOT VERIFIED`. The fixture does not
capture keyboard-focus appearance.
