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
  mcp = import ../ai-tools/mcp.nix { inherit lib; };
  sharedSkills = import ../ai-tools/skills.nix inputs.oss-ref;
  skills = sharedSkills // {
    delegation = ./skills/delegation;
    lsp-setup = pkgs.callPackage ./skills/lsp-setup/package.nix { };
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
    workstation.pi.mcpServers = mcp.toPi (
      mcp.base {
        inherit (tools) codegraph;
        inherit lspTools;
      }
    );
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
