{
  lib,
  buildNpmPackage,
  nodejs_22,
}:
buildNpmPackage {
  pname = "opencode-directory-delegation";
  version = "1.0.0";
  nodejs = nodejs_22;
  src = lib.cleanSourceWith {
    src = ./.;
    filter =
      path: _:
      !builtins.elem (baseNameOf path) [
        "node_modules"
        "dist"
        "result"
      ];
  };
  npmDepsHash = "sha256-Z2Ij8hGLB+WIKsscxMru9gnHiCcWxZCAZO/SLm9p4ZQ=";
  npmFlags = [ "--ignore-scripts" ];
  env.DELEGATION_CONTRACT = "${../../presets/delegation.md}";
  preBuild = ''
    npm run check
    npm test
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp -R dist package.json options.schema.json config.schema.json "$out/"
    runHook postInstall
  '';
  meta = {
    description = "Location-scoped native OpenCode delegation selection";
    platforms = lib.platforms.unix;
  };
}
