{
  lib,
  pkgs,
  firefoxPackage,
}:
{
  firefoxMcp = pkgs.writeShellApplication {
    name = "firefox-devtools-mcp";
    text = ''
      exec ${lib.getExe pkgs.firefox-devtools-mcp} \
        --firefox-path ${lib.escapeShellArg "${firefoxPackage}/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox-devedition"} \
        --enable-script --start-url about:blank "$@"
    '';
  };
  codegraph = pkgs.writeShellApplication {
    name = "codegraph";
    runtimeEnv = {
      CODEGRAPH_TELEMETRY = "0";
      DO_NOT_TRACK = "1";
    };
    text = ''exec ${lib.getExe pkgs.codegraph} "$@"'';
  };
  lspTools =
    {
      name,
      configDirectory,
      projectConfig,
    }:
    pkgs.writeShellApplication {
      inherit name;
      runtimeInputs = [ pkgs.typescript-language-server ];
      runtimeEnv = {
        LSP_TOOLS_MCP_USER_CONFIG = "${configDirectory}/lsp.json";
        LSP_TOOLS_MCP_INSTALL_DECISIONS = "${configDirectory}/lsp-install-decisions.json";
        LSP_TOOLS_MCP_PROJECT_CONFIG = projectConfig;
      };
      text = ''
        exec ${pkgs.nodejs_22}/bin/node ${pkgs.callPackage ./vendor/lsp-tools-mcp/package.nix { }} "$@"
      '';
    };
}
