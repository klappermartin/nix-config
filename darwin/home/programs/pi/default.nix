{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.programs.pi-coding-agent;
  workflows = pkgs.callPackage ./extensions/workflows/package.nix { };
  tools = import ../ai-tools {
    inherit lib pkgs;
    firefoxPackage = config.programs.firefox.package;
  };
  lspTools = tools.lspTools {
    name = "pi-lsp-tools-mcp";
    configDirectory = cfg.configDir;
    projectConfig = ".pi/lsp.json";
  };
  json = pkgs.formats.json { };
  skills = {
    ast-grep = ../opencode/vendor/skills/ast-grep;
    data-scientist = ../opencode/vendor/skills/data-scientist;
    delegation = ./skills/delegation;
    eval-integrity = ../opencode/vendor/skills/eval-integrity;
    git-master = ../opencode/vendor/skills/git-master;
    lsp-setup = pkgs.callPackage ./skills/lsp-setup/package.nix { };
    oss-reference = "${inputs.oss-ref}/skills/oss-reference";
    playwright = ../opencode/skills/playwright;
    ui-screenshot-review = ../opencode/skills/ui-screenshot-review;
    remove-ai-slops = ../opencode/vendor/skills/remove-ai-slops;
    security-review = ../opencode/vendor/skills/security-review;
    visual-qa = ../opencode/vendor/skills/visual-qa;
  };
in
{
  options.workstation.pi.mcpServers = lib.mkOption {
    type = json.type;
    default = { };
    description = "Nix-owned Pi MCP servers, merged with host-specific definitions.";
  };

  config = {
    programs.pi-coding-agent = {
      enable = true;
      package = workflows.runtime;
      mutableSettings = true;
      extraPackages = [
        pkgs.nodejs_22
        pkgs.bun
        pkgs.git
        pkgs.mcp-nixos
        pkgs.typescript-language-server
        tools.firefoxMcp
        lspTools
      ];
      settings.packages = [ "${cfg.configDir}/local-packages/workflows" ];
    };
    workstation.pi.mcpServers = import ./mcp.nix { inherit lib tools lspTools; };
    home.file =
      lib.mapAttrs' (
        name: source:
        lib.nameValuePair "${cfg.configDir}/skills/${name}" {
          inherit source;
        }
      ) skills
      // {
        "${cfg.configDir}/local-packages/workflows".source = workflows;
        "${cfg.configDir}/mcp.json".source = json.generate "pi-mcp.json" {
          mcpServers = config.workstation.pi.mcpServers;
        };
        "${cfg.configDir}/roles.json".source = json.generate "pi-roles.json" (
          import ./agents { inherit lib; }
        );
        "${cfg.configDir}/provider-policy.json".text = lib.mkDefault (builtins.toJSON { version = 1; });
        "${cfg.configDir}/prompts/handoff.md".source = ./prompts/handoff.md;
        "${cfg.configDir}/presets".source = ./presets;
        "${cfg.configDir}/schemas".source = ./schemas;
      };
    home.packages = [ tools.codegraph ];
  };
}
