{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  # Share Anthropic authentication across Macs; work-directory policy disables it.
  anthropicAuthPluginV2 = "@ex-machina/opencode-anthropic-auth@2.0.0-next.5";
  tools = import ../ai-tools {
    inherit lib pkgs;
    firefoxPackage = config.programs.firefox.package;
  };
  inherit (tools) codegraph firefoxMcp;
  sharedSkills = import ../ai-tools/skills.nix inputs.oss-ref;

  # Use stock OpenCode and supply project-opt-in MCP executables.
  opencode = pkgs.writeShellApplication {
    name = "opencode";
    runtimeInputs = [
      pkgs.ripgrep
      pkgs.mcp-nixos
      firefoxMcp
    ];
    runtimeEnv = {
      OPENCODE_DISABLE_AUTOUPDATE = "1";
    };
    text = ''exec ${lib.getExe pkgs.opencode} "$@"'';
  };

  opencodeConfigDirectory = "${config.xdg.configHome}/opencode";
  lspTools = tools.lspTools {
    name = "lsp-tools-mcp";
    configDirectory = opencodeConfigDirectory;
    projectConfig = ".opencode/lsp.json";
  };
in
{
  programs.opencode = {
    enable = true;
    package = opencode;
    settings = {
      agents = import ./agents/reviewers.nix;
      plugins = [ anthropicAuthPluginV2 ];
      instructions = [ "${opencodeConfigDirectory}/presets/delegation.md" ];
      mcp.servers = {
        codegraph = {
          type = "local";
          command = [
            (lib.getExe codegraph)
            "serve"
            "--mcp"
          ];
        };
        context7 = {
          type = "remote";
          url = "https://mcp.context7.com/mcp";
        };
        linear = {
          type = "remote";
          url = "https://mcp.linear.app/mcp";
          oauth = { };
        };
        figma = {
          type = "remote";
          url = "http://127.0.0.1:3845/mcp";
        };
        grep_app = {
          type = "remote";
          url = "https://mcp.grep.app";
        };
        lsp = {
          type = "local";
          command = [ (lib.getExe lspTools) ];
        };
        websearch = {
          type = "remote";
          url = "https://mcp.exa.ai/mcp?tools=web_search_exa";
        };
      };
    };
    agents.librarian = ./agents/librarian.md;
    skills = sharedSkills // {
      delegation = ./skills/delegation;
      lsp-setup = ../ai-tools/vendor/skills/lsp-setup;
    };
  };

  xdg.configFile."opencode/commands/handoff.md".source = ./commands/handoff.md;
  xdg.configFile."opencode/presets".source = ./presets;

  home.packages = [
    codegraph
    lspTools
    pkgs.mcp-nixos
    firefoxMcp
    pkgs.typescript-language-server
  ];

  # HM removes the old managed profiles. Retire the mutable selection created by
  # the former switcher separately, preserving it rather than deleting user data.
  home.activation.retireOmoProfile =
    lib.hm.dag.entryBetween [ "linkGeneration" ] [ "writeBoundary" ]
      ''
        active=${lib.escapeShellArg "${config.home.homeDirectory}/.omo/omo.jsonc"}
        retired=${lib.escapeShellArg "${config.xdg.stateHome}/home-manager/retired-config"}
        if [[ -f "$active" || -L "$active" ]]; then
          run mkdir -p "$retired"
          if [[ -L "$active" && -f "$active" ]]; then
            # Save the selected contents before HM removes the old profile targets.
            run ${pkgs.coreutils}/bin/cp -L --backup=numbered -T -- "$active" "$retired/omo.jsonc"
            run rm -- "$active"
          else
            run ${pkgs.coreutils}/bin/mv --backup=numbered -T -- "$active" "$retired/omo.jsonc"
          fi
        fi
      '';
}
