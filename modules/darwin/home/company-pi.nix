{
  config,
  lib,
  pkgs,
  ...
}:
{
  workstation.pi.mcpServers = {
    figma.enabled = false;
    linear.enabled = false;
    codebase_memory.command = lib.getExe pkgs.codebase-memory-mcp;
  };
  home.file."${config.programs.pi-coding-agent.configDir}/provider-policy.json".text =
    builtins.toJSON
      {
        version = 1;
        # The private file defines actual approved IDs; a picker is not a policy.
        requireLocal = true;
      };
}
