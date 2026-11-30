{ pkgs, home-manager }:
let
  make =
    settings:
    (home-manager.lib.homeManagerConfiguration {
      inherit pkgs;
      modules = [
        {
          home.username = "pi-fixture";
          home.homeDirectory = "/home/pi-fixture";
          home.stateVersion = "26.11";
          programs.pi-coding-agent = {
            enable = true;
            package = null;
            mutableSettings = true;
            inherit settings;
          };
        }
      ];
    }).config.home.activation;
  first = make {
    defaultProvider = "managed";
    enabledModels = [ "managed/model" ];
    packages = [
      "npm:fixture@2"
      "~/.pi/agent/local-packages/workflows"
    ];
  };
  second = make { defaultModel = "new-managed-model"; };
  script =
    activation:
    pkgs.writeText "pi-native-merge.sh" ''
      set -euo pipefail
      errorEcho() { echo "$*" >&2; }
      ${activation.piCodingAgentMutableSettings.data}
    '';
  runtime = pkgs.callPackage ../darwin/home/programs/pi/runtime/package.nix { };
in
assert !(make { } ? piCodingAgentMutableSettings);
pkgs.runCommand "pi-native-settings-test"
  {
    nativeBuildInputs = [
      pkgs.nodejs_22
      pkgs.bash
    ];
    PI_SDK_ROOT = "${runtime}/lib/node_modules/pi-monorepo";
    PI_MERGE_FIRST = script first;
    PI_MERGE_SECOND = script second;
  }
  ''
    node ${./pi-settings.mjs}
    touch "$out"
  ''
