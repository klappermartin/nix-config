#!/usr/bin/env python3
"""T0 native delegation compatibility probe, using only a loopback provider.

Requires OpenCode 2.4.x. No adapter is installed by this test. --keep retains
the isolated source API, plugin lifecycle, session and provider evidence.
Exits nonzero when the required native plugin config reader is missing.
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


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(body)
        messages = body.get("messages", [])
        # Dispatch once for each explicitly queued driver prompt, including when
        # native background-child notifications resume the coordinator.
        driver = next((i for i in range(len(messages) - 1, -1, -1)
                       if messages[i]["role"] == "user"
                       and isinstance(messages[i].get("content"), str)
                       and messages[i]["content"].startswith("DELEGATION_DRIVER:")), None)
        delta, reason = {"role": "assistant", "content": "fixture done"}, "stop"
        if driver is not None and not any(m["role"] == "tool" for m in messages[driver + 1:]):
            key = messages[driver]["content"]
            call = self.server.calls[key]
            delta = {"role": "assistant", "tool_calls": [{
                "index": 0, "id": key.replace(":", "_"), "type": "function",
                "function": {"name": call.get("tool", "subagent"),
                             "arguments": json.dumps(call.get("arguments", call))},
            }]}
            reason = "tool_calls"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for content, finish in [(delta, None), ({}, reason)]:
            chunk = {
                "id": "chatcmpl-probe", "object": "chat.completion.chunk", "created": 1,
                "model": body["model"],
                "choices": [{"index": 0, "delta": content, "finish_reason": finish}],
            }
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


class Probe(service.Fixture):
    def prepare(self, provider):
        self.version = self.run("--version").stdout.strip()
        assert self.version.startswith("opencode v2.4."), self.version
        print(self.version, flush=True)
        self.audit = self.root / "plugin.jsonl"
        self.plugin = self.root / "probe"
        shutil.copytree(ROOT / "tests/fixtures/opencode-delegation-probe", self.plugin)
        self.parent = Path(self.env["HOME"]) / "projects"
        self.child = self.parent / "child"
        self.sibling = self.parent / "sibling"
        self.child.mkdir(parents=True)
        self.sibling.mkdir()
        (self.parent / ".opencode").mkdir()
        (self.child / ".opencode").mkdir()
        self.run_config = {
            "model": "fixture/parent-a",
            "providers": {"fixture": {
                "package": "@opencode/ai/providers/openai-compatible",
                "settings": {"baseURL": f"http://127.0.0.1:{provider.server_port}/v1",
                             "apiKey": "synthetic"},
                "models": {
                    name: {"name": name, "capabilities": {"tools": True},
                           "limit": {"context": 100000, "output": 4096}}
                    for name in ("parent-a", "parent-b", "native", "preferred")
                },
            }},
            "agents": {
                "fixture-control": {"mode": "primary", "permissions": [
                    {"action": "*", "resource": "*", "effect": "allow"},
                    {"action": "execute", "resource": "*", "effect": "deny"},
                ]},
                "fixture-worker": {"mode": "subagent", "description": "Probe worker",
                                   "model": "fixture/native", "steps": 9},
                "fixture-other": {"mode": "subagent", "description": "Other probe worker"},
            },
            "plugins": [self.entry({"audit": str(self.audit), "globalMarker": True})],
            "policies": [
                {"action": "provider.use", "resource": "*", "effect": "deny"},
                {"action": "provider.use", "resource": "fixture", "effect": "allow"},
            ],
            "snapshots": False,
        }
        service.write_json(self.config / "opencode.json", self.run_config)
        service.write_json(self.parent / "opencode.json", {"plugins": [self.entry({
            "allowed": ["fixture-worker", "fixture-other"],
            "preferences": {"fixture-worker": {
                "model": {"providerID": "fixture", "id": "preferred"}, "steps": 3,
            }},
        })]})
        self.child_config = self.child / "opencode.json"
        self.child_options = {
            "allowed": ["fixture-worker"],
            "preferences": {"fixture-worker": {"model": "session"}},
        }
        service.write_json(self.child_config, {"plugins": [self.entry(self.child_options)]})
        # Native .opencode sources follow every direct ancestor source. A
        # symlink must retain the discovery location and its own declaration.
        service.write_json(self.parent / ".opencode/opencode.json", {
            "plugins": [self.entry(self.child_options)],
        })
        self.link_target = self.root / "linked.json"
        service.write_json(self.link_target, {"plugins": [self.entry(self.child_options)]})
        (self.child / ".opencode/opencode.json").symlink_to(self.link_target)
        self.before_start()
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        self.run("service", "set", "port", str(port))
        self.run("service", "start")
        info = self.api("get", "/api/info")
        self.pid = info["pid"]
        assert Path(info["paths"]["tmp"]).is_relative_to(self.root), info
        self.provider = provider
        self.counter = 0

    def before_start(self):
        pass

    def entry(self, options):
        return {"package": str(self.plugin), "options": {"audit": str(self.audit), **options}}

    def records(self, kind):
        if not self.audit.exists():
            return []
        return [r for line in self.audit.read_text().splitlines()
                if (r := json.loads(line))["kind"] == kind]

    def launch(self, location, model="parent-a"):
        return self.api("post", "/api/session", {
            "location": {"directory": str(location)}, "agent": "fixture-control",
            "model": {"providerID": "fixture", "id": model}, "title": "Delegation probe",
        })["data"]["id"]

    def dispatch(self, session, agent="fixture-worker", child=None, model=None):
        self.counter += 1
        text = f"DELEGATION_DRIVER:{self.counter}"
        call = {"agent": agent, "description": "Native delegation probe", "prompt": f"CHILD:{self.counter}"}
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
                  for part in m["content"] if part["type"] == "tool" and part["name"] == "subagent"]
        assert states, messages
        return states[0]

    def verify(self):
        self.blockers = []
        sources = self.api("get", "/api/config", location=self.child)
        service.write_json(self.root / "sources.json", sources)
        documents = [s for s in sources if s["type"] == "document" and "plugins" in s["info"]]
        assert [s["path"] for s in documents] == [
            str(self.config / "opencode.json"), str(self.parent / "opencode.json"), str(self.child_config),
            str(self.parent / ".opencode/opencode.json"), str(self.child / ".opencode/opencode.json"),
        ], documents
        assert documents[-1]["info"]["plugins"][0] == self.entry(self.child_options)
        print("PASS ordered, unmerged documents: direct ancestors, .opencode ancestors, symlink", flush=True)
        # Remove these extra declarations before probing per-location options.
        (self.child / ".opencode/opencode.json").unlink()
        (self.parent / ".opencode/opencode.json").unlink()

        parent_session = self.launch(self.sibling)
        child_session = self.launch(self.child)
        self.api("get", "/api/agent", location=self.child)
        self.api("get", "/api/agent", location=self.sibling)
        def loaded():
            setups = self.records("setup")
            disposed = self.records("dispose")
            for location in (self.child, self.sibling):
                active = sum(r["location"] == str(location) for r in setups) - sum(
                    r["location"] == str(location) for r in disposed)
                assert active == 1, (location, active)
            return setups
        setups = service.eventually(loaded)
        print("PASS repeated package references: one plugin instance per location", flush=True)
        if setups[-1]["data"]["configAPI"] != "function":
            self.blockers.append(
                "The native plugin context has no config.get reader. The HTTP source list "
                "works, but setup only receives the highest-priority options object."
            )
        else:
            plugin_sources = setups[-1]["data"]["sources"]
            assert len(plugin_sources) >= 3, plugin_sources
            assert any(s.get("path") == str(self.config / "opencode.json") for s in plugin_sources)
        assert all("globalMarker" not in r["data"]["options"] for r in setups), setups
        child_agents = self.api("get", "/api/agent", location=self.child)["data"]
        worker = next(a for a in child_agents if a["id"] == "fixture-worker")
        service.write_json(self.root / "child-agents.json", child_agents)
        assert worker.get("model", {}).get("id") == "native" and worker["steps"] == 9, worker
        print("OBSERVED setup-time transform precedes native configuration", flush=True)

        parent_result = self.dispatch(parent_session)
        assert parent_result["status"] == "completed", parent_result
        preferred = parent_result["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{preferred}/wait")
        assert self.api("get", f"/api/session/{preferred}")["data"]["model"]["id"] == "preferred"
        result = self.dispatch(child_session)
        assert result["status"] == "completed", result
        child = result["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{child}/wait")
        info = self.api("get", f"/api/session/{child}")["data"]
        assert info["model"]["id"] == "parent-a", info
        result_b = self.dispatch(self.launch(self.child, "parent-b"))
        child_b = result_b["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{child_b}/wait")
        assert self.api("get", f"/api/session/{child_b}")["data"]["model"]["id"] == "parent-b"
        transformed = self.api("get", "/api/agent", location=self.child)["data"]
        worker = next(a for a in transformed if a["id"] == "fixture-worker")
        assert "model" not in worker and "steps" not in worker, worker
        assert any(b["model"] == "preferred" for b in self.provider.requests)
        print("PASS late transform sets preferences and clears model/steps; both parent models inherited",
              flush=True)

        preferred_override = self.dispatch(parent_session, model="fixture/parent-b")
        explicit = preferred_override["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{explicit}/wait")
        assert self.api("get", f"/api/session/{explicit}")["data"]["model"]["id"] == "parent-b"
        override = self.dispatch(child_session, model="fixture/preferred")
        overridden = override["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{overridden}/wait")
        assert self.api("get", f"/api/session/{overridden}")["data"]["model"]["id"] == "preferred"
        continued = self.dispatch(child_session, child=child)
        assert continued["metadata"]["sessionID"] == child, continued
        self.api("post", f"/api/experimental/session/{child}/wait")
        assert self.api("get", f"/api/session/{child}")["data"]["model"]["id"] == "parent-a"
        print("PASS explicit tool model wins; allowed continuation keeps child ID/model", flush=True)

        before_children = self.api("get", f"/api/session?parentID={child_session}")["data"]
        request_start = len(self.provider.requests)
        denied = self.dispatch(child_session, agent="fixture-other")
        assert denied["status"] == "error", denied
        assert "delegation-probe: excluded agent" in str(denied), denied
        assert self.api("get", f"/api/session?parentID={child_session}")["data"] == before_children
        assert not any(any(m["role"] == "user" and "CHILD:" in str(m.get("content", ""))
                           for m in b["messages"]) for b in self.provider.requests[request_start:])
        print("PASS deny-only permission hook blocks new launch", flush=True)

        # Exclude the original child, keeping another target available so a
        # continuation can test the native permission boundary.
        self.child_options["allowed"] = ["fixture-other"]
        service.write_json(self.child_config, {"plugins": [self.entry(self.child_options)]})
        def reloaded():
            value = self.api("post", f"/api/session/{child_session}/permission", {
                "action": "subagent", "resources": ["fixture-worker"],
            })
            assert value["data"]["effect"] == "deny", value
        service.eventually(reloaded)
        before = len(self.records("permission"))
        resumed = self.dispatch(child_session, agent="fixture-other", child=child)
        after = self.records("permission")[before:]
        service.write_json(self.root / "continuation.json", {"result": resumed, "permissions": after})
        assert resumed["status"] == "completed", resumed
        assert any(r["data"]["resources"] == ["fixture-other"] for r in after), after
        self.api("post", f"/api/experimental/session/{child}/wait")
        changed = self.api("get", f"/api/session/{child}")["data"]
        service.write_json(self.root / "continued-child.json", changed)
        assert changed["agent"] == "fixture-other", changed
        assert changed["model"]["id"] == "parent-a", changed
        print("OBSERVED continuation switches role: resource-only deny hook does not protect old role",
              flush=True)

        # Prove that the supported tool hook can assert the actual old role
        # before native continuation switches it to the caller-supplied role.
        self.child_options["checkExisting"] = True
        service.write_json(self.child_config, {"plugins": [self.entry(self.child_options)]})
        def guard_loaded():
            setups = [r for r in self.records("setup") if r["location"] == str(self.child)]
            assert setups[-1]["data"]["options"].get("checkExisting"), setups
        service.eventually(guard_loaded)
        guarded = self.dispatch(child_session, agent="fixture-other", child=overridden)
        assert guarded["status"] == "error", guarded
        assert "delegation-probe: excluded agent" in str(guarded), guarded
        assert self.api("get", f"/api/session/{overridden}")["data"]["agent"] == "fixture-worker"
        print("PASS actual-child permission assertion closes continuation bypass", flush=True)

        contexts = self.records("context")
        assert any(r["data"].get("parentID") for r in contexts)
        assert any(not r["data"].get("parentID") for r in contexts)
        # Native catalog construction does not evaluate the dynamic permission hook.
        assert any("- fixture-other:" in r["data"].get("subagent", {}).get("description", "")
                   for r in contexts if r["location"] == str(self.child))
        for body in self.provider.requests:
            child_request = any(m["role"] == "user" and "CHILD:" in str(m.get("content", ""))
                                for m in body["messages"])
            markers = sum(str(m.get("content", "")).count("DELEGATION_PROBE_PRIMARY")
                          for m in body["messages"] if m["role"] == "system")
            assert markers == (0 if child_request else 1), (child_request, markers)
        print("PASS primary-only context injection; native catalog needs additional filtering", flush=True)
        assert any(r["data"]["type"] == "config.updated" for r in self.records("event"))
        assert any(r["location"] == str(self.child) for r in self.records("dispose"))
        self.same_service()
        print("PASS automatic reload, disposal, cross-location events; service PID unchanged", flush=True)
        service.write_json(self.root / "summary.json", {
            "version": self.version, "blockers": self.blockers,
            "status": "blocked" if self.blockers else "compatible",
        })
        if self.blockers:
            raise SystemExit("T0 BLOCKED: " + "\n".join(self.blockers))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    base = Path(tempfile.gettempdir()) / "opencode"
    base.mkdir(exist_ok=True)
    root = Path(tempfile.mkdtemp(prefix="delegation-", dir=base)).resolve()
    print(f"Artifacts: {root}", flush=True)
    fixture = Probe(root)
    provider = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
    provider.requests, provider.calls = [], {}
    threading.Thread(target=provider.serve_forever, daemon=True).start()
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
