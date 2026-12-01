{
  config,
  lib,
  pkgs,
  ...
}:
let
  mcp = import ../../../darwin/home/programs/ai-tools/mcp.nix { inherit lib; };
in
{
  workstation.pi.mcpServers = mcp.toPi (mcp.company pkgs.codebase-memory-mcp);
  home.file."${config.programs.pi-coding-agent.configDir}/provider-policy.json".text =
    builtins.toJSON
      {
        version = 1;
        # The private file defines actual approved IDs; a picker is not a policy.
        requireLocal = true;
      };
}
