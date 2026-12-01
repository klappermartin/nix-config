{ lib, pi-coding-agent }:
assert lib.assertMsg (
  pi-coding-agent.version == "1.6.1"
) "Revalidate the Pi request-policy guard before updating Pi.";
pi-coding-agent.overrideAttrs (old: {
  # Keep the upstream version: finalAttrs uses it in source/catalog URLs.
  pname = "pi-coding-agent-workflows";
  inherit (pi-coding-agent) src npmDeps modelData;
  patches = (old.patches or [ ]) ++ [ ./native-policy.patch ];
  patchFlags = (old.patchFlags or [ "-p1" ]) ++ [ "--fuzz=0" ];
  postPatch = (old.postPatch or "") + ''
    cp ${./provider-policy.ts} packages/coding-agent/src/core/provider-policy.ts
  '';
})
