# Deny by default so newly installed tools cannot grant reviewers write access.
builtins.mapAttrs (
  _: role:
  role
  // {
    mode = "subagent";
    permissions = [
      {
        action = "*";
        resource = "*";
        effect = "deny";
      }
    ]
    ++
      map
        (action: {
          inherit action;
          resource = "*";
          effect = "allow";
        })
        [
          "read"
          "glob"
          "grep"
        ];
  }
) (import ../../ai-tools/reviewers.nix)
