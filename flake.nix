{
  description = "5head config";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    nixpkgs-stable-2511.url = "github:NixOS/nixpkgs/release-25.11";

    darwin = {
      url = "github:nix-darwin/nix-darwin";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    oss-ref = {
      # Private, unreleased pin; HTTPS uses the user's Git credential helper.
      url = "git+https://github.com/klappermartin/oss-ref.git?ref=main&rev=b99778274294d5249643635f7554ba198808b533";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.home-manager.follows = "home-manager";
    };

    nur = {
      url = "github:nix-community/NUR";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    nix-homebrew = {
      url = "github:zhaofengli-wip/nix-homebrew";
    };

    homebrew-core = {
      url = "github:homebrew/homebrew-core";
      flake = false;
    };

    homebrew-cask = {
      url = "github:homebrew/homebrew-cask";
      flake = false;
    };
  };

  outputs =
    inputs@{
      self,
      nixpkgs,
      darwin,
      ...
    }:
    let
      mkDarwin =
        host:
        darwin.lib.darwinSystem {
          specialArgs = { inherit inputs; };
          modules = [ host ];
        };
      pkgs = nixpkgs.legacyPackages.aarch64-darwin;
    in
    {
      formatter.aarch64-darwin = pkgs.nixfmt-tree;
      packages.aarch64-darwin.darwin-rebuild = darwin.packages.aarch64-darwin.darwin-rebuild;
      packages.aarch64-darwin.opencode-delegation-runtime =
        pkgs.callPackage ./darwin/home/programs/opencode/plugins/delegation/runtime-package.nix
          { };
      packages.aarch64-darwin.opencode-delegation =
        pkgs.callPackage ./darwin/home/programs/opencode/plugins/delegation/package.nix
          { };
      packages.aarch64-darwin.pi-runtime =
        pkgs.callPackage ./darwin/home/programs/pi/runtime/package.nix
          { };
      packages.aarch64-darwin.pi-workflows =
        pkgs.callPackage ./darwin/home/programs/pi/extensions/workflows/package.nix
          { };
      darwinConfigurations = {
        mb-pro = mkDarwin ./hosts/mb-pro;
        mb-pro-m5 = mkDarwin ./hosts/mb-pro-m5;
      };
      checks.aarch64-darwin = import ./checks.nix {
        inherit
          inputs
          nixpkgs
          pkgs
          self
          ;
      };
    };
}
