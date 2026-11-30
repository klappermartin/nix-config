#!/usr/bin/env bash
set -euo pipefail

root=${1:?repository root is required}

# Shared agents and commands must inherit the active session model. A model
# pinned in either frontmatter would bypass the user's normal selection (and
# requires separate policy review for work repositories).
for directory in \
  "$root/darwin/home/programs/opencode/agents" \
  "$root/darwin/home/programs/opencode/commands"; do
  [[ -d $directory ]] || continue

  if grep -RInE '^[[:space:]]*model:[[:space:]]*[^[:space:]#]' "$directory"; then
    echo 'OpenCode agents and commands must not pin a model.' >&2
    exit 1
  fi
done

# Keep Nix-defined agents and commands model-neutral as well. This catches a
# future `model = "provider/model";` in the shared OpenCode module.
if grep -RInE '(^|[[:space:].])model[[:space:]]*=' \
  "$root/darwin/home/programs/opencode"/*.nix \
  "$root/darwin/home/programs/opencode"/*/*.nix 2>/dev/null; then
  echo 'Shared Nix OpenCode agents and commands must not pin a model.' >&2
  exit 1
fi

# These .jsonc presets deliberately use the strict JSON subset. Check their
# portable deployment references, including after moving the checkout.
oc="$root/darwin/home/programs/opencode"
for preset in work personal; do
  file="$oc/presets/$preset.jsonc"
  jq -e '(.instructions | length > 0) and
    (has("providers") or has("model") | not) and
    all(.policies[]; .action == "skill.use")' "$file" >/dev/null
  while IFS= read -r instruction; do
    case "$instruction" in
      '~/.config/opencode/presets/'*) test -s "$oc/presets/${instruction##*/}" ;;
      *) echo "Unpackaged preset instruction: $instruction" >&2; exit 1 ;;
    esac
  done < <(jq -r '.instructions[]' "$file")
  jq -e --arg expected "~/.config/opencode/presets/$preset.md" \
    '.instructions == [$expected]' "$file" >/dev/null
done

test -s "$oc/plugins/delegation/package-lock.json"
jq -e '.version == "1.0.0" and .exports == "./dist/index.js"' \
  "$oc/plugins/delegation/package.json" >/dev/null
jq -e '.additionalProperties == false and .properties.agents.oneOf[0].const == "inherit"' \
  "$oc/plugins/delegation/options.schema.json" >/dev/null
