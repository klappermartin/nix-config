{ config, ... }:
{
  workstation.checkoutDirectory = "${config.home.homeDirectory}/code/klappermartin/nix-config";

  imports = [
    ../../modules/darwin/home.nix
    ../../modules/darwin/home/company-opencode.nix
    ../../modules/darwin/home/company-pi.nix
    ../../modules/darwin/home/local-ai.nix
    ../../modules/home/profiles/company.nix
  ];
}
