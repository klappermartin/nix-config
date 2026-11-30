{
  description = "5head config";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/release-26.11";
    nixpkgs-stable-2511.url = "github:NixOS/nixpkgs/release-25.11";
    # Keep Goose on the build fix merged after our main nixpkgs pin.
    nixpkgs-goose.url = "github:NixOS/nixpkgs/2f16d1a4f7d0a86325669e8fe77b72c1ef2aac44";

    darwin = {
      # Pin 26.11 until the nix-darwin-26.11 branch is available.
      url = "github:nix-darwin/nix-darwin/594c680c429be020d7130cc2b17d43c4760d17c7";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    home-manager = {
      # Pin 26.11 until the release-26.11 branch is available.
      url = "github:nix-community/home-manager/5f5abf5eb8de62d954232f3797b5bf4505656b91";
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
