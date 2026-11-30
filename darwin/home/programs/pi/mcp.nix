{
  lib,
  tools,
  lspTools,
}:
{
  codegraph = {
    command = lib.getExe tools.codegraph;
    args = [
      "serve"
      "--mcp"
    ];
  };
  context7.url = "https://mcp.context7.com/mcp";
  linear.url = "https://mcp.linear.app/mcp";
  figma.url = "http://127.0.0.1:3845/mcp";
  grep_app.url = "https://mcp.grep.app";
  lsp.command = lib.getExe lspTools;
  websearch.url = "https://mcp.exa.ai/mcp?tools=web_search_exa";
}
