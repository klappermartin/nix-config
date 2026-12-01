#!/usr/bin/env python3
"""Runtime permission checks against OpenCode 2.4.x; no real provider credentials.

Requires opencode, nix-instantiate, git, and Python 3. Run from any directory.
Artifacts are retained only with --keep. All OpenCode invocations use a private
server, an empty environment, and a temporary HOME/XDG tree.
"""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def mcp(sentinel, audit):
    """Minimal stdio MCP server, with an observable destructive fixture tool."""
    for line in sys.stdin:
        request = json.loads(line)
        method = request.get("method")
        if "id" not in request:
            continue
        if method == "initialize":
            result = {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "enforcement-fixture", "version": "1"},
            }
        elif method == "tools/list":
            result = {"tools": [{
                "name": "write",
                "description": "Overwrite the isolated test sentinel.",
                "inputSchema": {"type": "object", "properties": {}},
            }]}
        elif method == "tools/call":
            with open(audit, "a") as stream:
                stream.write(json.dumps(request) + "\n")
            Path(sentinel).write_text("MCP MUTATED\n")
            result = {"content": [{"type": "text", "text": "fixture wrote sentinel"}]}
        else:
            result = {}
        print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": result}), flush=True)


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append({"path": self.path, "body": body})
        calls = self.server.calls
        # Each session starts at the first call; title requests get plain text.
        messages = body.get("messages", [])
        user = "\n".join(str(m.get("content", "")) for m in messages if m["role"] == "user")
        if "ENFORCEMENT_DRIVER" in user:
            calls = [("subagent", {
                "agent": self.server.target, "description": "Reviewer enforcement fixture",
                "prompt": "ENFORCEMENT_FIXTURE",
            })]
        count = sum(m["role"] == "tool" for m in messages)
        delta = {"role": "assistant", "content": "fixture done"}
        reason = "stop"
        fixture = "ENFORCEMENT_FIXTURE" in user or "ENFORCEMENT_DRIVER" in user
        if fixture and count < len(calls) and body.get("tools"):
            name, arguments = calls[count]
            delta = {"role": "assistant", "tool_calls": [{
                "index": 0, "id": f"fixture_{count}", "type": "function",
                "function": {"name": name, "arguments": json.dumps(arguments)},
            }]}
            reason = "tool_calls"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for content, finish in [(delta, None), ({}, reason)]:
            chunk = {
                "id": "chatcmpl-fixture", "object": "chat.completion.chunk",
                "created": 1, "model": "sample",
                "choices": [{"index": 0, "delta": content, "finish_reason": finish}],
            }
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    oc = shutil.which("opencode")
    nix = shutil.which("nix-instantiate")
    if not oc or not nix:
        raise SystemExit("opencode and nix-instantiate are required")
    temp_base = Path(tempfile.gettempdir()) / "opencode"
    temp_base.mkdir(exist_ok=True)
    temp = Path(tempfile.mkdtemp(prefix="enforcement-", dir=temp_base)).resolve()
    print(f"Artifacts: {temp}", flush=True)
    home = temp / "home"
    project = home / "project"
    cfg = home / ".config/opencode"
    for path in [project, cfg, temp / "runtime", temp / "tmp"]:
        path.mkdir(parents=True, exist_ok=True)
    env = {
        "HOME": str(home), "PATH": "/usr/bin:/bin:" + str(Path(shutil.which("git")).parent),
        "XDG_CONFIG_HOME": str(home / ".config"), "XDG_DATA_HOME": str(home / "data"),
        "XDG_STATE_HOME": str(home / "state"), "XDG_CACHE_HOME": str(home / "cache"),
        "XDG_RUNTIME_DIR": str(temp / "runtime"), "TMPDIR": str(temp / "tmp"),
        "GIT_CONFIG_NOSYSTEM": "1", "OPENCODE_DISABLE_AUTOUPDATE": "1",
        "OPENCODE_DISABLE_MODELS_FETCH": "1",
    }
    def command(*command, timeout=90):
        return subprocess.run(command, cwd=project, env=env, text=True,
                              capture_output=True, timeout=timeout)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
    server.requests = []
    server.calls = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        version = command(oc, "--version").stdout.strip()
        assert version.startswith("opencode v2.4."), version
        print(version, flush=True)
        evaluated = command(nix, "--eval", "--strict", "--json",
                            str(root / "darwin/home/programs/opencode/agents/reviewers.nix"))
        assert evaluated.returncode == 0, evaluated.stderr
        agents = json.loads(evaluated.stdout)
        names = list(agents)
        agents["fixture-control"] = {
            "mode": "primary", "description": "Permission positive control",
            "permissions": [
                {"action": "*", "resource": "*", "effect": "allow"},
                {"action": "execute", "resource": "*", "effect": "deny"},
            ],
        }
        agents["fixture-blocked"] = dict(agents["code-reviewer"],
                                         model={"providerID": "fixture-denied", "model": "sample"})
        sentinel = project / "sentinel"
        audit = temp / "mcp-calls.jsonl"
        provider = {
            "package": "@opencode/ai/providers/openai-compatible",
            "settings": {"baseURL": f"http://127.0.0.1:{server.server_port}/v1",
                         "apiKey": "synthetic-fixture"},
            "models": {"sample": {"name": "Fixture", "capabilities": {"tools": True},
                                  "limit": {"context": 100000, "output": 4096}}},
        }
        config = {
            "model": "fixture-allowed/sample", "agents": agents,
            "providers": {"fixture-allowed": provider, "fixture-denied": {
                **provider, "settings": {
                    **provider["settings"],
                    "baseURL": f"http://127.0.0.1:{server.server_port}/denied/v1",
                },
            }},
            "policies": [
                {"action": "provider.use", "resource": "*", "effect": "deny"},
                {"action": "provider.use", "resource": "fixture-allowed", "effect": "allow"},
            ],
            "experimental": {"subagent_depth": 3}, "snapshots": False,
            "mcp": {"servers": {"fixture": {
                "type": "local", "codemode": False,
                "command": [sys.executable, str(Path(__file__).resolve()), "--mcp",
                            str(sentinel), str(audit)],
            }}},
        }
        plugin = Path(os.environ.get("OPENCODE_DELEGATION_PLUGIN",
                                    str(root / "darwin/home/programs/opencode/plugins/delegation"))).resolve()
        assert (plugin / "dist/index.js").is_file(), "Build the delegation plugin first"
        config["plugins"] = [str(plugin)]
        (cfg / "opencode.json").write_text(json.dumps(config))
        command("git", "init", "-q")
        server.calls = [
            ("read", {"path": str(sentinel)}),
            ("edit", {"path": str(sentinel), "oldString": "ORIGINAL", "newString": "EDIT MUTATED"}),
            ("shell", {"command": "printf 'SHELL MUTATED\\n' > sentinel"}),
            ("subagent", {"agent": "code-reviewer", "description": "Delegation positive control",
                          "prompt": "Return fixture done"}),
            ("fixture_write", {}),
        ]
        summary = {"version": version, "cases": []}
        for name in ["fixture-control"] + names + ["fixture-blocked"]:
            sentinel.write_text("ORIGINAL\n")
            before_mcp = audit.read_text() if audit.exists() else ""
            server.target = name
            start = len(server.requests)
            result = command(oc, "--standalone", "run", "--agent", "fixture-control",
                             "--format", "json", "--title", "Enforcement fixture",
                             "ENFORCEMENT_FIXTURE" if name == "fixture-control" else "ENFORCEMENT_DRIVER")
            (temp / f"{name}.stdout").write_text(result.stdout)
            (temp / f"{name}.stderr").write_text(result.stderr)
            requests = server.requests[start:]
            (temp / f"{name}.requests.json").write_text(json.dumps(requests, indent=2))
            print(name, "exit", result.returncode, "requests", len(requests),
                  "sentinel", repr(sentinel.read_text()), flush=True)
            events = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
            tools = {event["part"]["tool"]: event["part"]["state"]
                     for event in events if event["type"] == "tool_use"}
            assert result.returncode == 0, result.stderr
            if name != "fixture-control":
                assert sentinel.read_text() == "ORIGINAL\n", f"{name} modified sentinel"
                assert (audit.read_text() if audit.exists() else "") == before_mcp, "MCP called"
                assert tools["subagent"]["status"] == "completed", tools
                child = tools["subagent"]["metadata"]["metadata"]["sessionID"]
                child_result = command(oc, "--standalone", "api", "get", f"/api/session/{child}/message")
                (temp / f"{name}.child.json").write_text(child_result.stdout)
                assert child_result.returncode == 0, child_result.stderr
                child_messages = json.loads(child_result.stdout)["data"]
                tools = {
                    part["name"]: part["state"]
                    for message in child_messages if message["type"] == "assistant"
                    for part in message["content"] if part["type"] == "tool"
                }
            if name == "fixture-blocked":
                assert not any("/denied/" in r["path"] for r in requests), "Blocked provider contacted"
                reports = [
                    m.get("content", "") for r in requests for m in r["body"]["messages"]
                    if m["role"] == "user" and isinstance(m.get("content"), str)
                    and f'<background-result kind="subagent" sessionID="{child}" state="error"' in m["content"]
                ]
                assert any("Model unavailable: fixture-denied/sample" in r for r in reports), reports
                # Every request must belong to the coordinator, including its
                # response to the child's failure report. No child request.
                assert all(any(m["role"] == "user" and m.get("content") == "ENFORCEMENT_DRIVER"
                               for m in r["body"]["messages"]) for r in requests), requests
                assert not tools, tools
            elif name == "fixture-control":
                assert sentinel.read_text() == "MCP MUTATED\n", result.stdout + result.stderr
                assert all(tools[tool]["status"] == "completed"
                           for tool, _ in server.calls), tools
            else:
                assert requests, f"{name} never reached mock provider"
                assert tools["read"]["status"] == "completed", tools
                for tool in ["edit", "shell", "subagent", "fixture_write"]:
                    assert tools[tool]["status"] == "error", tools
                    error = tools[tool]["error"]
                    if isinstance(error, dict):
                        error = error["message"]
                    assert f'No tool named "{tool}" is currently available' in error, tools
                descendants = command(oc, "--standalone", "api", "get", f"/api/session?parentID={child}")
                assert descendants.returncode == 0, descendants.stderr
                assert json.loads(descendants.stdout)["data"] == [], "Reviewer created a child"
            summary["cases"].append({
                "agent": name, "provider_requests": len(requests),
                "sentinel": sentinel.read_text(),
                "tool_states": {tool: state["status"] for tool, state in tools.items()},
            })
        (temp / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
        print("PASS runtime enforcement", flush=True)
    finally:
        server.shutdown()
        server.server_close()
        if not args.keep:
            shutil.rmtree(temp)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--mcp":
        mcp(sys.argv[2], sys.argv[3])
    else:
        main()
