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
  delegation = pkgs.callPackage ./plugins/delegation/package.nix { };
  opencodeRuntime = pkgs.callPackage ./plugins/delegation/runtime-package.nix { };
  tools = import ../ai-tools {
    inherit lib pkgs;
    firefoxPackage = config.programs.firefox.package;
  };
  inherit (tools) codegraph firefoxMcp;

  # The version-pinned native backport exposes location config sources to
  # plugins. The wrapper also supplies project-opt-in MCP executables.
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
    text = ''exec ${lib.getExe opencodeRuntime} "$@"'';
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
      plugins = [
        anthropicAuthPluginV2
        "${opencodeConfigDirectory}/delegation"
      ];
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
    skills = {
      ast-grep = ./vendor/skills/ast-grep;
      data-scientist = ./vendor/skills/data-scientist;
      delegation = ./skills/delegation;
      eval-integrity = ./vendor/skills/eval-integrity;
      git-master = ./vendor/skills/git-master;
      lsp-setup = ./vendor/skills/lsp-setup;
      oss-reference = "${inputs.oss-ref}/skills/oss-reference";
      playwright = ./skills/playwright;
      ui-screenshot-review = ./skills/ui-screenshot-review;
      remove-ai-slops = ./vendor/skills/remove-ai-slops;
      security-review = ./vendor/skills/security-review;
      visual-qa = ./vendor/skills/visual-qa;
    };
  };

  xdg.configFile."opencode/commands/handoff.md".source = ./commands/handoff.md;
  xdg.configFile."opencode/presets".source = ./presets;
  # Explicit registration avoids auto-discovery adding a second policy layer.
  xdg.configFile."opencode/delegation".source = delegation;
  xdg.configFile."opencode/schemas/delegation-v1.json".source = "${delegation}/options.schema.json";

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
