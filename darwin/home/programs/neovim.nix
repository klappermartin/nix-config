{
  config,
  lib,
  pkgs,
  ...
}:
{
  options.workstation.checkoutDirectory = lib.mkOption {
    type = lib.types.str;
    default = "${config.home.homeDirectory}/nix";
    description = "Absolute path to the writable nix-config checkout on this Mac.";
  };

  config = {
    programs.neovim = {
      enable = true;
      vimAlias = true;
      withPython3 = false;
      withRuby = false;
      # Load Home Manager's provider settings without replacing the starter's init.lua.
      sideloadInitLua = true;
      extraPackages = with pkgs; [
        fd
        ripgrep
        tree-sitter
      ];
    };

    # :Lazy update writes lazy-lock.json back to the checkout.
    xdg.configFile."nvim".source =
      config.lib.file.mkOutOfStoreSymlink "${config.workstation.checkoutDirectory}/darwin/home/programs/nvim";
  };
}
