---
name: lsp-setup
description: Configure and diagnose language servers used through this workstation's Pi LSP MCP bridge.
---

This setup uses the native Pi MCP client and the repository's patched
`lsp-tools-mcp` implementation. Pi does not provide a separate native LSP service.
Discover the actual tools in the `mcp__lsp` namespace before calling them.

Run `bun scripts/detect-lsp.ts <project>` from this skill directory to inventory
languages. Read `references/<language>/README.md` for the chosen language's server,
configuration and installation options; use its `.pi/lsp.json` example.
Run `bun scripts/verify-lsp.ts <existing-file>` for a real diagnostics roundtrip.
The prepared skill retains the complete upstream references and helper assets.

The Pi wrapper is `pi-lsp-tools-mcp`. Its configuration paths are:

- User servers: `~/.pi/agent/lsp.json`
- Installation decisions: `~/.pi/agent/lsp-install-decisions.json`
- Project servers: `.pi/lsp.json`

Use the bridge's configuration/diagnostic tools to determine the exact supported
shape before changing a file. Preserve existing servers. Nix supplies Node and
the TypeScript language server; workspace TypeScript takes precedence when
available. Other servers must be in the bridge process's PATH, preferably through
the project's development environment.

Verify with a real diagnostic request and a navigation request in the affected
project. Recheck after changing configuration or reopening a document. Report a
missing executable or unsupported server explicitly; configuration alone does
not establish that a language server works.
