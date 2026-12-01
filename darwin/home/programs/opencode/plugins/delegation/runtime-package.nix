{ lib, opencode }:
assert lib.assertMsg (
  opencode.version == "2.4.1"
) "Revalidate the delegation config-reader backport when updating OpenCode.";
opencode.overrideAttrs (old: {
  version = "${old.version}-delegation.1";
  inherit (old) src node_modules;
  patches = (old.patches or [ ]) ++ [ ./native-config-reader.patch ];
  patchFlags = (old.patchFlags or [ "-p1" ]) ++ [ "--fuzz=0" ];
  env = old.env // {
    OPENCODE_VERSION = "${old.version}-delegation.1";
  };
})
