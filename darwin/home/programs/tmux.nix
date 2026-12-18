{
  pkgs,
  ...
}:
{
  programs.tmux = {
    enable = true;

    baseIndex = 1;
    extraConfig = ''
      # Allow x-keys (like C-left to move by full word)
      set-option -g xterm-keys on

      # extended keys for navigation in interactive tui applications
      set -g extended-keys on
      set -g extended-keys-format csi-u

      # use vi key in copy mode
      setw -g mode-keys vi

      # bind alt + Arrowkeys to move by word in cli
      bind -n M-Left send-keys M-b
      bind -n M-Right send-keys M-f

      # Resize tmux panes with Alt + vim motions
      bind -n M-h resize-pane -L 5
      bind -n M-j resize-pane -D 5
      bind -n M-k resize-pane -U 5
      bind -n M-l resize-pane -R 5

      # bind pane-sync to ctrl + b + g
      bind C-g set-window-option synchronize-panes

      # Temporarily re-set the shell var for use with tmux sensibleOnTop
      # see: https://github.com/nix-community/home-manager/issues/5952
      set -gu default-command
      set -g default-shell "$SHELL"
    '';
    clock24 = true;
    # keep in sync with ghostty scrollback-limit-lines and kitty scrollback_lines
    historyLimit = 50000;
    mouse = true;
    plugins = with pkgs; [
      {
        plugin = tmuxPlugins.tokyo-night-tmux;
        extraConfig = ''
          # common macOS L; no unicode support
          set -g @tokyo-night-tmux_window_id_style none
        '';
      }
      tmuxPlugins.vim-tmux-navigator
      tmuxPlugins.yank
    ];
    shell = "${pkgs.zsh}/bin/zsh";
    terminal = "tmux-256color";
    tmuxinator.enable = true;
  };
}
