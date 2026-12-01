{
  lib,
  stdenvNoCC,
  nodejs_22,
  esbuild,
  typescript,
  pi-coding-agent,
}:
let
  runtime = pi-coding-agent;
  sdk = "${runtime}/lib/node_modules/pi-monorepo";
in
stdenvNoCC.mkDerivation {
  pname = "pi-workstation-workflows";
  version = "1.0.0";
  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./src
      ./tests
      ./package.json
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
      src/index.ts src/worker.ts tests/*.test.mts
    esbuild src/index.ts src/worker.ts src/provider-policy-extension.ts \
      --bundle --platform=node --format=esm --packages=external \
      --outdir=dist --out-extension:.js=.mjs
    runHook postBuild
  '';
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node --experimental-strip-types --test tests/*.test.mts
    runHook postCheck
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp dist/*.mjs "$out/"
    cp package.json "$out/"
    cp -r node_modules "$out/"
    runHook postInstall
  '';
  passthru = { inherit runtime; };
}
