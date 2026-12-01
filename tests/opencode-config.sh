#!/usr/bin/env bash
set -euo pipefail

presets=$1
shift
for definition; do
  # Only top-level frontmatter keys select a model; prompt examples are content.
  awk 'NR == 1 && $0 != "---" { exit }
       NR > 1 && $0 == "---" { exit }
       /^(model|"model"|\047model\047)[[:space:]]*:/ {
         print FILENAME ": model in frontmatter" > "/dev/stderr"; exit 1
       }' "$definition"
done

for profile in work personal; do
  file="$presets/$profile.jsonc"
  jq -e --arg instruction "~/.config/opencode/presets/$profile.md" '
    .instructions == [$instruction] and
    (.commands["review-ui"].template | type == "string" and test("\\S")) and
    (has("providers") | not) and .model == null and
    all(.agents[]?, .commands[]?; .model == null) and
    all(.policies[]?; .action == "skill.use")' "$file" >/dev/null ||
    { echo "Invalid preset: $file" >&2; exit 1; }
  test -s "$presets/$profile.md"
done
