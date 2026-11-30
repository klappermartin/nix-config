#!/usr/bin/env bash
# Runtime check; requires OpenCode 2.3.x, jq, git and nix-instantiate.
set -euo pipefail
umask 077
src=$(cd "${1:-$(dirname "$0")/..}/darwin/home/programs/opencode" && pwd -P)
oc=$(command -v opencode)
plugin=${OPENCODE_DELEGATION_PLUGIN:-$src/plugins/delegation}
test -s "$plugin/dist/index.js" || { echo 'Build the delegation plugin first' >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
tmp=$(pwd -P)
home=$tmp/home
cfg=$home/.config/opencode
mkdir -p "$cfg/skills" "$tmp/runtime" "$tmp/temp"

clean() {
  env -i HOME="$home" PATH="/usr/bin:/bin:$(dirname "$(command -v git)")" \
    XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/data" \
    XDG_STATE_HOME="$home/state" XDG_CACHE_HOME="$home/cache" \
    XDG_RUNTIME_DIR="$tmp/runtime" TMPDIR="$tmp/temp" GIT_CONFIG_NOSYSTEM=1 \
    OPENCODE_DISABLE_AUTOUPDATE=1 OPENCODE_DISABLE_MODELS_FETCH=1 \
    "$@"
}
run() { clean "$oc" --standalone "$@"; }
version=$(clean "$oc" --version)
[[ $version == "opencode v2.3."* ]] || { echo "Expected 2.3.x, got $version" >&2; exit 1; }

clean "$(command -v nix-instantiate)" --eval --strict --json "$src/agents/reviewers.nix" |
  jq --arg plugin "$plugin" '{agents:., plugins:[$plugin], providers:(["fixture-work","fixture-local","fixture-other"] |
    map({key:.,value:{package:"@opencode/ai/providers/openai-compatible",
      settings:{baseURL:"http://127.0.0.1:1/v1",apiKey:"fixture"},
      models:{sample:{name:"Sample"}}}}) | from_entries)}' > "$cfg/opencode.jsonc"
cp -R "$src/presets" "$cfg/presets"
for skill in "$src"/skills/{delegation,ui-screenshot-review} "$src/vendor/skills/visual-qa"; do
  cp -R "$skill" "$cfg/skills/"
done

for profile in work personal; do
  tree=$home/projects/$profile
  mkdir -p "$tree/.opencode" "$tree/repo/src"
  clean git init -q "$tree/repo"
  ln -s "$cfg/presets/$profile.jsonc" "$tree/.opencode/opencode.jsonc"
  cd "$tree/repo/src"
  if [[ $profile == work ]]; then
    provider=fixture-work allowed=ui-screenshot-review denied=visual-qa
  else
    provider=fixture-other allowed=visual-qa denied=ui-screenshot-review
  fi
  # Model and provider selection belongs to a separate, consumer-owned document.
  model=sample
  jq -n --arg p "$provider" --arg m "$model" '{
    agents: {"code-reviewer": {model: {providerID:$p,model:$m}}},
    policies: [{action:"provider.use",resource:"*",effect:"deny"},
               {action:"provider.use",resource:$p,effect:"allow"},
               {action:"provider.use",resource:"fixture-local",effect:"allow"}]
  }' > "$tree/opencode.jsonc"

  run api get /api/config |
    jq -e --arg profile "$profile" '
      [.[] | .info.instructions[]?] ==
        [("~/.config/opencode/presets/"+$profile+".md")]
    ' >/dev/null
  run debug agents > "$tmp/agents"
  jq -e --arg p "$provider" --arg m "$model" '
    map(select(.id|endswith("-reviewer"))) as $rs |
    ($rs|map(.id)|sort) ==
      ["code-reviewer","functional-reviewer","security-reviewer","ui-reviewer","visual-reviewer"]
    and all($rs[]; .mode=="subagent" and (.system|length)>0 and (.description|length)>0
      and (if .id=="code-reviewer" then .model.providerID==$p and .model.id==$m
           else .model==null end)
      and (.permissions | .[(map(.action=="*" and .resource=="*")|rindex(true)):] |
        map(select(.effect!="deny" or .action=="*")) ==
        [{action:"*",resource:"*",effect:"deny"}] +
        (["read","glob","grep"]|map({action:.,resource:"*",effect:"allow"}))))
  ' "$tmp/agents" >/dev/null
  run models > "$tmp/models"
  awk -F/ -v p="$provider" 'NF && $1!=p && $1!="fixture-local" {exit 1}' "$tmp/models"
  grep -Fxq "fixture-local/$model" "$tmp/models"
  grep -Fxq "$provider/$model" "$tmp/models"

  session=$(run api post /api/session -d '{}' | jq -er '.data.id')
  endpoint=/api/experimental/session/$session/skill
  for name in delegation "$allowed"; do
    run api post "$endpoint" -d "{\"id\":\"$name\",\"resume\":false}"
  done
  if run api post "$endpoint" -d "{\"id\":\"$denied\",\"resume\":false}" \
      >"$tmp/error" 2>"$tmp/stderr"; then
    echo "$profile unexpectedly loaded $denied" >&2
    exit 1
  fi
  jq -e --arg id "$denied" '._tag=="SkillNotFoundError" and .skill==$id' "$tmp/error" >/dev/null
  run api get "/api/session/$session/message" |
    jq -e --arg id "$allowed" '([.data[]|select(.type=="skill" and (.text|length)>0)|.skill]|sort)
      == (["delegation",$id]|sort)' >/dev/null
  echo "PASS $profile: nested discovery, reviewers, model override, provider catalog and skill loading"
done

# A linked worktree can sit outside the checkout's policy ancestor.
repo=$home/projects/work/repo
clean git -C "$repo" -c user.name=Fixture -c user.email=test@example.invalid \
  commit -q --allow-empty -m Fixture
clean git -C "$repo" worktree add -q --detach "$home/projects/personal/linked"
cd "$home/projects/personal/linked"
run models > "$tmp/models"
grep -Fxq fixture-other/sample "$tmp/models"
if grep -Fxq fixture-work/sample "$tmp/models"; then
  echo 'Moved worktree retained its work provider' >&2
  exit 1
fi
