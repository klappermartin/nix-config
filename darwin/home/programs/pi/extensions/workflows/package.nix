{
  lib,
  stdenvNoCC,
  nodejs_22,
  esbuild,
  typescript,
  callPackage,
}:
let
  runtime = callPackage ../../runtime/package.nix { };
  sdk = "${runtime}/lib/node_modules/pi-monorepo";
in
stdenvNoCC.mkDerivation {
  pname = "pi-workstation-workflows";
  version = "1.0.0";
  src = lib.fileset.toSource {
    root = ../..;
    fileset = lib.fileset.unions [
      ./src
      ./tests
      ./package.json
      ../../runtime/provider-policy.ts
      ../../runtime/policy.test.mjs
    ];
  };
  nativeBuildInputs = [
    nodejs_22
    esbuild
    typescript
  ];
  # Dependencies come from the same fixed-hash Pi closure; no npm install.
  buildPhase = ''
    runHook preBuild
    mkdir -p node_modules/@earendil-works node_modules/@types
    ln -s ${sdk} node_modules/@earendil-works/pi-coding-agent
    ln -s ${sdk}/node_modules/typebox node_modules/typebox
    ln -s ${sdk}/node_modules/@types/node node_modules/@types/node
    tsc --noEmit --strict --skipLibCheck --allowImportingTsExtensions \
      --module nodenext --moduleResolution nodenext --target es2022 \
      extensions/workflows/src/index.ts extensions/workflows/src/worker.ts
    esbuild extensions/workflows/src/index.ts extensions/workflows/src/worker.ts \
      --bundle --platform=node --format=esm --packages=external \
      --outdir=dist --out-extension:.js=.mjs
    runHook postBuild
  '';
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node --experimental-strip-types --test \
      runtime/policy.test.mjs extensions/workflows/tests/config.test.mjs
    runHook postCheck
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp dist/*.mjs "$out/"
    cp extensions/workflows/package.json "$out/"
    cp -r node_modules "$out/"
    runHook postInstall
  '';
  passthru = { inherit runtime; };
}
