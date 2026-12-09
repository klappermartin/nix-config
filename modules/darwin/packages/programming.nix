{
  pkgs,
  ...
}:
{
  home.packages = with pkgs; [
    ast-grep
    bun
    # Include Codex and Claude so CodexBar can find their configurations.
    claude-code
    codex
    colima
    dive
    docker
    # Provides docker-credential-osxkeychain for ~/.docker/config.json.
    docker-credential-helpers
    fx
    google-cloud-sdk
    goose-cli
    nixd
    nixfmt
    nodejs_22
    pnpm
    rainfrog
    ripgrep
    shellcheck
  ];

  programs.zed-editor = {
    enable = true;
    userKeymaps = [
      {
        context = "Workspace";
        use_key_equivalents = true;
        bindings =
          let
            temporary = action: [
              "zed::${action}UiFontSize"
              { persist = false; }
            ];
          in
          {
            "ctrl-cmd-=" = temporary "Increase";
            "ctrl-cmd-+" = temporary "Increase";
            "ctrl-cmd--" = temporary "Decrease";
            "ctrl-cmd-0" = temporary "Reset";
          };
      }
    ];
  };
}
