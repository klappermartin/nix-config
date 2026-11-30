{
  imports = [
    ./jankyborders.nix
    ./sketchybar.nix
    ./skhd.nix
  ];

  services = {
    oss-references-pruner = {
      enable = true;
      dryRun = true;
    };
  };
}
