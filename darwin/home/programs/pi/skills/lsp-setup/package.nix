{ runCommand }:
runCommand "pi-lsp-setup-skill" { } ''
  cp -R ${../../../ai-tools/vendor/skills/lsp-setup} "$out"
  chmod -R u+w "$out"
  cp ${./SKILL.md} "$out/SKILL.md"
  substituteInPlace "$out/scripts/verify-lsp.ts" \
    --replace-fail '"lsp-tools-mcp"' '"pi-lsp-tools-mcp"'
  substituteInPlace "$out/scripts/lsp-server-table.ts" \
    --replace-fail '".opencode/lsp.json"' '".pi/lsp.json"'
  substituteInPlace "$out/scripts/detect-lsp.ts" \
    --replace-fail '.codex/lsp-client.json AND .opencode/lsp.json' '.pi/lsp.json'
  # Keep the language-specific examples and attribution with the adapted scripts.
  find "$out/references" -name '*.md' -exec \
    sed -i 's|\.opencode/lsp.json|.pi/lsp.json|g' {} +
''
