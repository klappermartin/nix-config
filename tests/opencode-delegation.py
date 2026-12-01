#!/usr/bin/env python3
"""Native delegation regression tests using a stock runtime and loopback provider.

Set OPENCODE_BIN to the built executable. --keep retains isolated API/provider
evidence. No plugin, real credential, or external provider is used.
"""

import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import socket
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("service_fixture", ROOT / "tests/opencode-service.py")
service = importlib.util.module_from_spec(spec)
spec.loader.exec_module(service)
PRIMARIES = ("build", "plan", "fixture-control")


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(body)
        self.server.paths.append(self.path)
        messages = body.get("messages", [])
        driver = next((i for i in range(len(messages) - 1, -1, -1)
                       if messages[i]["role"] == "user"
                       and isinstance(messages[i].get("content"), str)
                       and messages[i]["content"].startswith("DELEGATION_DRIVER:")), None)
        delta, reason = {"role": "assistant", "content": "fixture done"}, "stop"
        call = None
        if driver is not None and not any(m["role"] == "tool" for m in messages[driver + 1:]):
            call = {"name": "subagent", "arguments": self.server.calls[messages[driver]["content"]]}
        elif driver is None and any("STEP:" in str(m.get("content")) for m in messages):
            # Without a limit this takes three requests: two reads, then a summary.
            tools = {t["function"]["name"] for t in body.get("tools", [])}
            if "read" in tools and sum(m["role"] == "tool" for m in messages) < 2:
                call = {"name": "read", "arguments": {"path": str(self.server.sentinel)}}
        if call:
            delta = {"role": "assistant", "tool_calls": [{
                "index": 0, "id": f"call_{len(self.server.requests)}", "type": "function",
                "function": {"name": call["name"], "arguments": json.dumps(call["arguments"])},
            }]}
            reason = "tool_calls"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for content, finish in [(delta, None), ({}, reason)]:
            chunk = {
                "id": "chatcmpl-native", "object": "chat.completion.chunk", "created": 1,
                "model": body["model"],
                "choices": [{"index": 0, "delta": content, "finish_reason": finish}],
            }
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


def selection(*roles):
    rules = [{"action": "subagent", "resource": "*", "effect": "deny"}]
    rules += [{"action": "subagent", "resource": role, "effect": "allow"} for role in roles]
    return {"agents": {primary: {"permissions": rules} for primary in PRIMARIES}}


class NativeDelegation(service.Fixture):
    def prepare(self, provider):
        version = self.run("--version").stdout.strip()
        assert version.startswith("opencode v2."), version
        assert "-delegation." not in version, "Run this fixture against stock OpenCode"
        print(version, flush=True)
        self.provider = provider
        self.counter = 0
        self.parent = Path(self.env["HOME"]) / "projects"
        self.child = self.parent / "child"
        self.sibling = self.parent / "sibling"
        self.nested = self.child / "nested"
        self.nested.mkdir(parents=True)
        self.sibling.mkdir()
        self.child_config = self.child / "opencode.jsonc"
        provider.sentinel = self.child / "sentinel.txt"
        provider.sentinel.write_text("native read fixture\n")
        definition = {
            "package": "@opencode/ai/providers/openai-compatible",
            "settings": {"baseURL": f"http://127.0.0.1:{provider.server_port}/v1", "apiKey": "synthetic"},
            "models": {
                name: {"name": name, "capabilities": {"tools": True},
                       "limit": {"context": 100000, "output": 4096}}
                for name in ("parent-a", "parent-b", "native", "preferred")
            },
        }
        readonly = [
            {"action": "*", "resource": "*", "effect": "deny"},
            {"action": "read", "resource": "*", "effect": "allow"},
        ]
        shutil.copytree(service.SOURCE / "presets", self.config / "presets")
        service.write_json(self.config / "opencode.json", {
            "model": "fixture/parent-a",
            "instructions": ["~/.config/opencode/presets/delegation.md"],
            "providers": {
                "fixture": definition,
                "fixture-denied": {**definition, "settings": {
                    **definition["settings"],
                    "baseURL": f"http://127.0.0.1:{provider.server_port}/denied/v1",
                }},
            },
            "agents": {
                "fixture-control": {"mode": "primary", "description": "Native test coordinator"},
                **{role: {"mode": "subagent", "description": role, "permissions": readonly}
                   for role in ("fixture-a", "fixture-b", "fixture-c", "fixture-extra")},
            },
            "permissions": [{"action": "execute", "resource": "*", "effect": "deny"}],
            "policies": [
                {"action": "provider.use", "resource": "*", "effect": "deny"},
                {"action": "provider.use", "resource": "fixture", "effect": "allow"},
            ],
            "snapshots": False,
        })
        parent = selection("fixture-a", "fixture-b")
        parent["agents"]["fixture-a"] = {"model": "fixture/native", "steps": 9}
        for primary in PRIMARIES:
            parent["agents"][primary]["permissions"].append(
                {"action": "shell", "resource": "fixture-existing", "effect": "deny"})
        service.write_json(self.parent / "opencode.jsonc", parent)
        child = selection("fixture-b", "fixture-c")
        child["agents"]["fixture-b"] = {"model": "fixture/preferred", "steps": 2}
        service.write_json(self.child_config, child)
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        self.run("service", "set", "port", str(port))
        self.run("service", "start")
        info = self.api("get", "/api/info")
        self.pid = info["pid"]
        assert info["version"] == version.removeprefix("opencode v"), info
        assert Path(info["paths"]["tmp"]).is_relative_to(self.root), info

    def launch(self, location, primary="fixture-control", model="parent-a"):
        return self.api("post", "/api/session", {
            "location": {"directory": str(location)}, "agent": primary,
            "model": {"providerID": "fixture", "id": model}, "title": "Native delegation fixture",
        })["data"]["id"]

    def decision(self, session, role, expected, action="subagent"):
        value = self.api("post", f"/api/session/{session}/permission", {
            "action": action, "resources": [role],
        })["data"]
        assert value["effect"] == expected, value

    def dispatch(self, session, role, child=None, model=None, steps=False):
        self.counter += 1
        marker = f"{'STEP' if steps else 'CHILD'}:{self.counter}"
        text = f"DELEGATION_DRIVER:{self.counter}"
        call = {"agent": role, "description": "Native fixture assignment", "prompt": marker}
        if child:
            call["sessionID"] = child
        if model:
            call["model"] = model
        self.provider.calls[text] = call
        self.api("post", f"/api/session/{session}/prompt", {"text": text})
        self.api("post", f"/api/experimental/session/{session}/wait")
        messages = self.api("get", f"/api/session/{session}/message")["data"]
        service.write_json(self.root / f"messages-{self.counter}.json", messages)
        states = [part["state"] for m in messages if m["type"] == "assistant"
                  for part in m["content"] if part["type"] == "tool" and part["name"] == "subagent"
                  and part["state"].get("input", {}).get("prompt") == marker]
        assert len(states) == 1, states
        return states[0], marker

    def child_requests(self, marker):
        return [body for body in self.provider.requests if any(
            m["role"] == "user" and marker in str(m.get("content", "")).splitlines()
            for m in body.get("messages", []))]

    def allowed(self, session, role, expected_model, **options):
        state, marker = self.dispatch(session, role, **options)
        assert state["status"] == "completed", state
        child = state["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{child}/wait")
        info = self.api("get", f"/api/session/{child}")["data"]
        assert info["agent"] == role, info
        assert info["model"]["id"] == expected_model, info
        requests = self.child_requests(marker)
        assert requests and all(body["model"] == expected_model for body in requests), requests
        return child, requests

    def denied(self, session, role, **options):
        before = {s["id"] for s in self.api("get", f"/api/session?parentID={session}")["data"]}
        state, marker = self.dispatch(session, role, **options)
        assert state["status"] == "error", state
        after = {s["id"] for s in self.api("get", f"/api/session?parentID={session}")["data"]}
        assert before == after, (before, after)
        assert not self.child_requests(marker)

    def verify(self):
        sessions = {}
        for primary in PRIMARIES:
            session = sessions[primary] = self.launch(self.child, primary)
            for role, expected in (("fixture-a", "deny"), ("fixture-b", "allow"),
                                   ("fixture-c", "allow"), ("fixture-extra", "deny")):
                self.decision(session, role, expected)
            self.decision(session, "fixture-existing", "deny", action="shell")
            self.allowed(session, "fixture-b", "preferred")
            self.allowed(session, "fixture-c", "parent-a")
            self.denied(session, "fixture-a")
            self.denied(session, "fixture-extra")
        print("PASS complete child allowlists: build, plan, custom primary; unlisted roles denied", flush=True)

        first = sessions["fixture-control"]
        sibling = self.launch(self.sibling)
        self.allowed(sibling, "fixture-a", "native")
        self.denied(sibling, "fixture-c")
        second = self.launch(self.child, model="parent-b")
        self.allowed(second, "fixture-c", "parent-b")
        self.allowed(first, "fixture-b", "native", model="fixture/native")
        print("PASS sibling isolation, session-model inheritance and explicit model override", flush=True)

        # Native empty objects preserve upstream preferences, unlike the retired adapter.
        service.write_json(self.nested / "opencode.jsonc", {"agents": {"fixture-b": {}}})
        nested = self.launch(self.nested)
        _, limited = self.allowed(nested, "fixture-b", "preferred", steps=True)
        _, unlimited = self.allowed(first, "fixture-c", "parent-a", steps=True)
        assert len(limited) == 2, limited
        assert len(unlimited) == 3, unlimited
        assert self.provider.sentinel.read_text() == "native read fixture\n"
        service.write_json(self.nested / "opencode.jsonc", {
            "agents": {"fixture-b": {"model": "fixture/native", "steps": 1}},
        })

        def explicit_preferences():
            agents = self.api("get", "/api/agent", location=self.nested)["data"]
            role = next(a for a in agents if a["id"] == "fixture-b")
            assert role["model"]["id"] == "native" and role["steps"] == 1, role
        service.eventually(explicit_preferences)
        _, single = self.allowed(nested, "fixture-b", "native", steps=True)
        assert len(single) == 1, single
        print("PASS native preference merging and actual one/two/unlimited-step execution", flush=True)

        state, marker = self.dispatch(first, "fixture-c", model="fixture-denied/native")
        assert state["status"] == "error", state
        assert not self.child_requests(marker)
        assert not any(path.startswith("/denied/") for path in self.provider.paths)
        print("PASS provider policy blocks explicit model selection without a denied request", flush=True)

        old_child, _ = self.allowed(first, "fixture-b", "preferred")
        service.write_json(self.child_config, selection("fixture-c"))
        service.eventually(lambda: self.decision(first, "fixture-b", "deny"))
        self.denied(first, "fixture-b", child=old_child)
        # Native continuation authorizes the supplied role, not the previous role.
        continued, _ = self.allowed(first, "fixture-c", "preferred", child=old_child)
        assert continued == old_child
        self.allowed(sibling, "fixture-a", "native")
        print("PASS reload; native continuation can change an excluded child's role", flush=True)

        service.write_json(self.child_config, selection())
        service.eventually(lambda: self.decision(first, "fixture-c", "deny"))
        self.denied(first, "fixture-c")
        self.child_config.unlink()
        service.eventually(lambda: self.decision(first, "fixture-a", "allow"))
        self.allowed(first, "fixture-a", "native")
        self.allowed(first, "fixture-b", "parent-a")
        self.denied(first, "fixture-c")
        self.same_service()
        print("PASS deny-all, declaration deletion and inheritance recovery without service restart", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    base = Path(tempfile.gettempdir()) / "opencode"
    base.mkdir(exist_ok=True)
    root = Path(tempfile.mkdtemp(prefix="native-delegation-", dir=base)).resolve()
    print(f"Artifacts: {root}", flush=True)
    provider = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
    provider.requests, provider.paths, provider.calls = [], [], {}
    threading.Thread(target=provider.serve_forever, daemon=True).start()
    fixture = NativeDelegation(root)
    try:
        fixture.prepare(provider)
        fixture.verify()
    finally:
        service.write_json(root / "requests.json", provider.requests)
        try:
            fixture.stop()
        finally:
            provider.shutdown()
            provider.server_close()
            if not args.keep:
                shutil.rmtree(root)


if __name__ == "__main__":
    main()
