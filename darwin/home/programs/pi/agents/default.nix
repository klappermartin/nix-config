{ lib }:
let
  reviewers = import ../../opencode/agents/reviewers.nix;
  readTools = [
    "read"
    "grep"
    "find"
    "ls"
  ];
in
lib.mapAttrs (_: role: {
  inherit (role) description;
  system = role.system;
  tools = readTools;
  mcp = false;
  reviewer = true;
}) reviewers
// {
  general = {
    description = "Implement a bounded assignment and verify the result.";
    system = "Complete the coordinator's assignment. Preserve unrelated changes and report checks and limitations. Do not delegate further.";
    tools = readTools ++ [
      "write"
      "edit"
      "bash"
    ];
    mcp = true;
  };
  explore = {
    description = "Inspect the codebase and trace behavior without modifications.";
    system = "Investigate the supplied scope. Cite concrete source evidence and return findings to the coordinator. Do not modify files or delegate.";
    tools = readTools;
    mcp = false;
  };
  librarian = {
    description = "Research official documentation and implementation references.";
    system = "Research the assigned question using authoritative sources. Return concise findings with citations and uncertainties. Do not modify project files or delegate.";
    tools = readTools ++ [ "bash" ];
    mcp = true;
  };
}
