{ lib, pkgs, ... }:
let
  mcp = import ../../../darwin/home/programs/ai-tools/mcp.nix { inherit lib; };
in
{
  home.packages = [ pkgs.codebase-memory-mcp ];
  programs.opencode.settings.mcp.servers = mcp.toOpenCode (mcp.company pkgs.codebase-memory-mcp);
}
