{ lib, opencode }:
assert lib.assertMsg (
  opencode.version == "2.3.0"
) "Revalidate the delegation config-reader backport when updating OpenCode.";
opencode.overrideAttrs (old: {
  version = "${old.version}-delegation.1";
  inherit (old) src node_modules;
  patches = (old.patches or [ ]) ++ [ ./native-config-reader.patch ];
  env = old.env // {
    OPENCODE_VERSION = "${old.version}-delegation.1";
  };
})
