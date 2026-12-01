{
  stdenvNoCC,
  fetchzip,
  fetchurl,
}:
let
  rev = "b072d279110bdda2c6ac2525d0d24dc54d16148a";
  # Match the bundler used to qualify the deployed file on both Macs.
  bun = fetchurl {
    url = "https://registry.npmjs.org/@oven/bun-darwin-aarch64/-/bun-darwin-aarch64-1.3.12.tgz";
    hash = "sha256-44mETE0DV/xi3bKcWaqlhhQlnfXnPuNH2bkH+WaeDCI=";
  };
in
stdenvNoCC.mkDerivation {
  name = "lsp-tools-mcp.mjs";
  src = fetchzip {
    name = rev;
    url = "https://codeload.github.com/code-yeongyu/oh-my-openagent/tar.gz/${rev}";
    extension = "tar.gz";
    hash = "sha256-ZUs5CPWVk4fStfyNuPUESEnYBjaXvlcoT/cVyfaoDYs=";
  };
  patches = [ ./open-document-sync.patch ];
  buildPhase = ''
    tar -xzf ${bun} -C "$TMPDIR" package/bin/bun
    cd packages/lsp-tools-mcp
    mkdir -p ../node_modules/@oh-my-opencode
    ln -s ../../lsp-core ../../mcp-stdio-core ../node_modules/@oh-my-opencode/
    "$TMPDIR/package/bin/bun" build src/cli.ts src/mcp.ts src/tools.ts src/request-context.ts src/lsp/manager.ts \
      --outdir dist --target node --format esm
  '';
  installPhase = ''
    echo "8e6e55d1fed10fbb2c60729f64863ac040b7af878e83976f7d0aac2bacb8cc80  dist/cli.js" | sha256sum -c
    cp dist/cli.js "$out"
  '';
  meta.platforms = [ "aarch64-darwin" ];
}
