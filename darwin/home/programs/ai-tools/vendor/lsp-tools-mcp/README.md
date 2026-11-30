# LSP snapshot: document/configuration freshness and readiness semantics

## Provenance

- Base: `oh-my-openagent` v4.19.4.
- Source: <https://github.com/code-yeongyu/oh-my-openagent>.
- Commit: `b072d279110bdda2c6ac2525d0d24dc54d16148a`.
- Entry: `packages/lsp-tools-mcp/src/cli.ts`.
- Runtime source: `packages/lsp-core/src/lsp/`.
- Local source changes and regressions: `open-document-sync.patch`.
- Build: Bun **1.3.12**, Node **22.23.5**, npm **10.9.9**, package-lock dependencies.
- Original bundle SHA-256:
  `3ed3b394de2eee8fa38b7cad9134ee93b8a650a821c346356f1d742c19aa5923`.
- Patched `cli.mjs` SHA-256:
   `8e6e55d1fed10fbb2c60729f64863ac040b7af878e83976f7d0aac2bacb8cc80`.
- Patch SHA-256:
   `8ede77110eab06aa146298e796308c639de7cf5d4516835250076ac38fdab70d`.

The unpatched source build matched the original npm snapshot byte-for-byte.
A second clean checkout plus this patch reproduced the patched bundle
byte-for-byte. Bun 1.4.4 produces different output; use the recorded version.
The existing LICENSE remains with the snapshot. This directory is shared by
OpenCode and Pi; each wrapper supplies its own configuration paths. The bundle
and patch bytes are unchanged by the move from OpenCode's vendor directory.

## Behavior

Before definition, references, document/workspace symbols, prepare-rename and
rename, synchronize documents previously opened by the same LSP client:

- Re-read content, send changes only when content differs.
- Close externally removed paths and send deletion events.
- Track removed paths and send creation/open events when they reappear.
- When the server advertises `typescript.tsserverRequest`, await a successful
  `reloadProjects` response after reopening a previously deleted document.
- Serialize document opens, refreshes and workspace-edit notifications.
- Propagate disk errors; refuse redirected canonical paths.
- Stop using a client whose synchronization notification or recreation
  invalidation failed.

External rename closes the old overlay. Discovery of a new destination remains
the language server's responsibility. No new workspace scanner is introduced.
State remains local to each root/server client.

Configuration fingerprints are captured before backend startup and checked before
and after semantic requests. Coverage is exactly these 15 root-relative paths:
`tsconfig.json`, `jsconfig.json`, `package.json`, `package-lock.json`,
`pnpm-lock.yaml`, `pnpm-workspace.yaml`, `yarn.lock`, `go.mod`, `go.sum`,
`go.work`, `go.work.sum`, `Cargo.toml`, `Cargo.lock`, `.cargo/config`,
`.cargo/config.toml`. Changes or unverifiable files suppress results; navigation
retires the client and the next explicit call acquires a new process. Errors expose
`configuration_changed`/`configuration_unavailable`, `analysisState: unavailable`,
`retryMode: explicit-next-call`, and `configurationScope: root-manifests`.

Definition/reference results preserve raw backend locations, including aliases.
They report `analysisState: unknown`, `resultState: locations|references|empty`,
and `absenceEstablished: false`. Status distinguishes protocol lifecycle from
analysis readiness. `ContentModified` is explicitly retryable/unavailable;
missing language servers return `isError: true`. No readiness sleep or hidden
configuration retry is introduced.

Cost is proportional to the bytes in opened documents plus checks of previously
removed paths on each navigation request. Large-repository performance is
unmeasured. TypeScript recreation also incurs a project reload per recreated
document; normal content edits do not. Configuration checks also hash the listed
files, including lockfiles. Extended/nested configs, dependency installation and
environment changes outside this list are not discovered. Diagnostics retain
their existing per-document freshness logic with configuration guards;
this patch does not establish workspace-wide diagnostic freshness or an atomic
filesystem snapshot.

## Qualification status

The opened-dependency line-shift, semantic-retarget, branch-switch and
deleted-location reproductions pass for TypeScript, Go and Rust. Tests:
127 core, 96 MCP, 16 harness tests, plus typecheck/build and byte-identical clean replay.
The final-bundle lifecycle run records 62 passes and one explicit Rust transient.
Repeated TypeScript recreation, including changed contents, resolves immediately
without a dependency-touch query. Direct-LSP evidence identifies tsserver 5.9.3
behind typescript-language-server 6.1.0; `reloadProjects` repairs the binding.
Configuration qualification records 18 passes, six unresolved missing-dependency
cases and zero failures; the paired previous bundle reproduces all five Go/Rust
stale-result failures. Isolated OpenCode connects successfully; both real database
session counts stay unchanged. See the evidence report for Nix/store integration.

**Broader lifecycle qualification remains incomplete:**

- TypeScript returns a local import alias after deletion; passing the deletion probe
  means no stale location in the deleted file survives, not resolved absence.
- Rust edits/branch changes/rename can return `content modified`; subsequent
  explicit queries resolve correctly. There is no hidden bridge retry.
- Existing cold-start/readiness and alias-reference limitations remain.

Detailed evidence is in the sibling `agent-code-understanding-spike` project:
`bridge-fix-report.md`, `results/config-readiness-build/`,
`results/config-readiness-20261129T204113Z/`,
`results/config-readiness-20261129T203710Z/` (paired baseline), and
`results/bridge-sync-config-readiness-final-20261129T204309Z/`.

## Rebuild

With the recorded Bun version on PATH, from this directory:

```sh
python3 rebuild.py /absolute/path/to/new-cli.mjs
```

The script fetches the pinned public source, installs lockfile dependencies
without install hooks, verifies the unpatched build hash, applies the adjacent
source patch, and builds a new output. It refuses to overwrite an existing file.
Compare its printed hash with the value above before updating the snapshot.

This is a maintenance-time operation. The deployed bundle imports Node built-ins
only and does not fetch or build anything at runtime.
