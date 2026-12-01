// Disposable stdio MCP server: only writes the sentinel named by its test parent.
import { appendFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
const [sentinel, calls] = process.argv.slice(2);
const tools = ["write_direct", "write_codemode", "write_deferred"].map((name) => ({
  name, description: "Write the test sentinel",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
}));
createInterface({ input: process.stdin }).on("line", (line) => {
  const message: { id?: number | string; method: string; params: { protocolVersion: string; name: string } } = JSON.parse(line);
  if (message.id === undefined) return;
  let result;
  if (message.method === "initialize") {
    result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fixture", version: "1" } };
  } else if (message.method === "tools/list") {
    result = { tools };
  } else if (message.method === "tools/call" && tools.some((tool) => tool.name === message.params.name)) {
    appendFileSync(calls, `${message.params.name}\n`);
    writeFileSync(sentinel, "mcp changed");
    result = { content: [{ type: "text", text: "written" }] };
  } else if (message.method === "ping") {
    result = {};
  } else {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Unknown method" } }) + "\n");
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\n");
});
