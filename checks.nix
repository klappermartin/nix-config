{
  inputs,
  nixpkgs,
  pkgs,
  self,
}:
{
  oss-references = inputs.oss-ref.checks.${pkgs.stdenv.hostPlatform.system}.python;
  oss-references-home-manager = inputs.oss-ref.checks.${pkgs.stdenv.hostPlatform.system}.home-manager;

  opencode-config =
    pkgs.runCommand "opencode-config-tests"
      {
        nativeBuildInputs = with pkgs; [
          bash
          gnugrep
          jq
        ];
      }
      ''
        bash ${./tests/opencode-config.sh} ${./.}
        touch "$out"
      '';

  # Builds/typechecks and runs pure resolver tests offline. Live native-service
  # fixtures remain separate from the sandbox.
  opencode-delegation =
    pkgs.callPackage ./darwin/home/programs/opencode/plugins/delegation/package.nix
      { };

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
