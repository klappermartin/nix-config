{ lib }:
{
  base = { codegraph, lspTools }: {
    codegraph.argv = [
      (lib.getExe codegraph)
      "serve"
      "--mcp"
    ];
    context7.url = "https://mcp.context7.com/mcp";
    linear.url = "https://mcp.linear.app/mcp";
    linear.oauth = { }; # Explicit on OpenCode; Pi negotiates OAuth itself.
    figma.url = "http://127.0.0.1:3845/mcp";
    grep_app.url = "https://mcp.grep.app";
    lsp.argv = [ (lib.getExe lspTools) ];
    websearch.url = "https://mcp.exa.ai/mcp?tools=web_search_exa";
  };

  company = codebaseMemory: {
    figma.enabled = false;
    linear.enabled = false;
    codebase_memory.argv = [ (lib.getExe codebaseMemory) ];
  };

  # Render only declared fields: the company module overlays the base entries.
  toOpenCode = lib.mapAttrs (
    _: server:
    removeAttrs server [
      "argv"
      "enabled"
    ]
    // lib.optionalAttrs (server ? url) { type = "remote"; }
    // lib.optionalAttrs (server ? argv) {
      type = "local";
      command = server.argv;
    }
    // lib.optionalAttrs (server ? enabled) { disabled = !server.enabled; }
  );

  toPi = lib.mapAttrs (
    _: server:
    removeAttrs server [
      "argv"
      "oauth"
    ]
    // lib.optionalAttrs (server ? argv) { command = builtins.head server.argv; }
    // lib.optionalAttrs (server ? argv && builtins.length server.argv > 1) {
      args = builtins.tail server.argv;
    }
  );
}
