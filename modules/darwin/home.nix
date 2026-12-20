{ config, lib, ... }:
{
  imports = [
    ../home/base.nix
    ../../darwin/home/desktop.nix
    ../../darwin/home/programs
    ../../darwin/home/services
    ./packages/programming.nix
    ./packages/productivity.nix
    ./packages/communication.nix
    ./packages/other.nix
  ];

  targets.darwin = {
    linkApps.enable = false;
    copyApps.enable = true;
  };

  programs.firefox.darwinDefaultsId = "org.nixos.firefoxdeveloperedition.plist";

  # Older Nix store bundles share this bundle ID. Refresh the installed copy
  # so Launch Services sends external URLs to it after an upgrade.
  home.activation.registerFirefox = lib.hm.dag.entryAfter [ "copyApps" ] ''
    run /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
      -f ${lib.escapeShellArg "${config.home.homeDirectory}/${config.targets.darwin.copyApps.directory}/Firefox Developer Edition.app"} \
      || echo "Could not register Firefox Developer Edition with Launch Services" >&2
  '';

  # Load stored SSH key passphrases before Git signing is first used.
  launchd.agents.ssh-add-keychain = {
    enable = true;
    config = {
      ProgramArguments = [
        "/usr/bin/ssh-add"
        "--apple-load-keychain"
        "-q"
      ];
      RunAtLoad = true;
    };
  };
}
