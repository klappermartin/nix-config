{
  inputs,
  nixpkgs,
  pkgs,
  self,
}:
{
  oss-references = inputs.oss-ref.checks.${pkgs.stdenv.hostPlatform.system}.typescript;
  oss-references-home-manager = inputs.oss-ref.checks.${pkgs.stdenv.hostPlatform.system}.home-manager;

  opencode-config =
    let
      home = self.darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper";
      inherit (home.programs.opencode) settings;
      definitions = builtins.attrValues settings.agents ++ builtins.attrValues (settings.commands or { });
      markdown = pkgs.lib.filterAttrs (
        path: _: builtins.match "opencode/(agents|commands)/.*\\.md" path != null
      ) home.xdg.configFile;
    in
    assert (settings.model or null) == null;
    assert builtins.all (entry: (entry.model or null) == null) definitions;
    pkgs.runCommand "opencode-config-tests"
      {
        nativeBuildInputs = [ pkgs.jq ];
        presets = home.xdg.configFile."opencode/presets".source;
      }
      ''
        bash ${./tests/opencode-config.sh} "$presets" ${
          pkgs.lib.escapeShellArgs (pkgs.lib.mapAttrsToList (_: file: "${file.source}") markdown)
        }
        touch "$out"
      '';

  # Typecheck/build and pure policy/resolver checks. Live provider/MCP fixtures
  # run separately because they open loopback sockets and spawn child sessions.
  pi-workflows = pkgs.callPackage ./darwin/home/programs/pi/extensions/workflows/package.nix { };

  pi-settings = import ./tests/pi-settings.nix {
    inherit pkgs;
    home-manager = inputs.home-manager;
  };

  pi-resources =
    let
      home = self.darwinConfigurations.mb-pro-m5.config.home-manager.users."martin.klapper";
      prefix = "${home.programs.pi-coding-agent.configDir}/skills/";
      # Interpolation copies path-valued sources into the sandbox input closure.
      skills = pkgs.lib.mapAttrs' (
        path: file: pkgs.lib.nameValuePair (pkgs.lib.removePrefix prefix path) "${file.source}"
      ) (pkgs.lib.filterAttrs (path: _: pkgs.lib.hasPrefix prefix path) home.home.file);
    in
    pkgs.runCommand "pi-resource-discovery-test"
      {
        nativeBuildInputs = [ pkgs.nodejs_22 ];
        PI_SDK_ROOT = "${pkgs.pi-coding-agent}/lib/node_modules/pi-monorepo";
        PI_RESOURCE_MAP = pkgs.writeText "pi-resources.json" (
          builtins.toJSON {
            inherit skills;
            handoff = "${home.home.file."${home.programs.pi-coding-agent.configDir}/prompts/handoff.md".source
            }";
          }
        );
      }
      ''
        node ${./tests/pi-resources.mjs}
        touch "$out"
      '';

  # Force every host's system evaluation without realizing its whole closure.
  host-evaluation = pkgs.writeText "darwin-host-evaluation.json" (
    builtins.toJSON (
      builtins.mapAttrs (
        _: host: builtins.unsafeDiscardStringContext host.system.drvPath
      ) self.darwinConfigurations
    )
  );

  # Evaluate the portable Home Manager baseline with Linux packages. This
  # checks composition only; it does not build or activate a Linux host.
  home-portability =
    let
      linuxPkgs = import nixpkgs {
        system = "x86_64-linux";
        config.allowUnfree = true;
        overlays = [ inputs.nur.overlays.default ];
      };
      home = inputs.home-manager.lib.homeManagerConfiguration {
        pkgs = linuxPkgs;
        modules = [
          ./modules/home/base.nix
          ./modules/home/profiles/personal.nix
          {
            home.username = "evaluation";
            home.homeDirectory = "/home/evaluation";
            workstation.ssh.keyFile = ".ssh/id_ed25519";
          }
        ];
      };
    in
    pkgs.writeText "linux-home-evaluation" (
      builtins.unsafeDiscardStringContext home.activationPackage.drvPath
    );
}
