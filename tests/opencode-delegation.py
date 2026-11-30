#!/usr/bin/env python3
"""Actual delegation adapter acceptance tests with an isolated native service.

Build the plugin first (or set OPENCODE_DELEGATION_PLUGIN to its Nix output).
Use the packaged native runtime on PATH. No real provider credentials are used.
"""

import argparse
import concurrent.futures
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("delegation_probe", ROOT / "tests/opencode-delegation-probe.py")
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
service = probe.service


class Adapter(probe.Probe):
    def before_start(self):
        self.plugin = Path(os.environ.get(
            "OPENCODE_DELEGATION_PLUGIN",
            str(ROOT / "darwin/home/programs/opencode/plugins/delegation"),
        )).resolve()
        assert (self.plugin / "dist/index.js").is_file(), "Build the delegation plugin first"
        for path in [self.parent / "opencode.json", self.child_config,
                     self.parent / ".opencode/opencode.json", self.child / ".opencode/opencode.json"]:
            path.unlink()
        self.run_config["plugins"] = [self.entry({})]
        self.run_config["agents"]["fixture-hidden"] = {
            "mode": "subagent", "hidden": True, "description": "Maintenance fixture",
        }
        denied = json.loads(json.dumps(self.run_config["providers"]["fixture"]))
        denied["settings"]["baseURL"] += "/denied"
        self.run_config["providers"]["denied"] = denied
        service.write_json(self.config / "opencode.json", self.run_config)

    def entry(self, options):
        return {"package": str(self.plugin), "options": options}

    def invoke(self, session, tool, arguments):
        self.counter += 1
        text = f"DELEGATION_DRIVER:{self.counter}"
        self.provider.calls[text] = {"tool": tool, "arguments": arguments}
        self.api("post", f"/api/session/{session}/prompt", {"text": text})
        self.api("post", f"/api/experimental/session/{session}/wait")
        messages = self.api("get", f"/api/session/{session}/message")["data"]
        return next(part["state"] for message in messages if message["type"] == "assistant"
                    for part in message["content"] if part["type"] == "tool" and part["name"] == tool)

    def status(self, session):
        state = self.invoke(session, "delegation_status", {})
        assert state["status"] == "completed", state
        return json.loads(next(c["text"] for c in state["content"] if c["type"] == "text"))

    def wait_status(self, session, names, strategy=None, valid=True, error=None):
        def check():
            value = self.status(session)
            assert value["valid"] == valid, value
            assert {a["id"] for a in value["agents"]} == set(names), value
            if error:
                assert error in value.get("error", ""), value
            if strategy:
                assert next(a for a in value["agents"] if a["id"] == "fixture-worker")["model"]["kind"] == strategy, value
            return value
        return service.eventually(check)

    def write(self, path, agents):
        service.write_json(path, {"plugins": [self.entry({"agents": agents})]})

    def child_info(self, result, model=None):
        assert result["status"] == "completed", result
        child = result["metadata"]["sessionID"]
        self.api("post", f"/api/experimental/session/{child}/wait")
        info = self.api("get", f"/api/session/{child}")["data"]
        if model:
            assert info["model"]["id"] == model, info
            marker = f"CHILD:{self.counter}"
            assert any(b["model"] == model and any(
                m["role"] == "user" and marker in str(m.get("content", ""))
                for m in b["messages"]) for b in self.provider.requests), (model, marker)
        return info

    def deny(self, session, agent="fixture-other", child=None):
        before = {s["id"] for s in self.api("get", f"/api/session?parentID={session}")["data"]}
        start = len(self.provider.requests)
        result = self.dispatch(session, agent=agent, child=child)
        assert result["status"] == "error", result
        after = {s["id"] for s in self.api("get", f"/api/session?parentID={session}")["data"]}
        assert before == after, (before, after)
        marker = f"CHILD:{self.counter}"
        assert not any(any(m["role"] == "user" and marker in str(m.get("content", ""))
                           for m in b["messages"]) for b in self.provider.requests[start:])

    def verify(self):
        first = self.launch(self.child)
        sibling = self.launch(self.sibling)
        initial = self.status(first)
        assert initial["valid"], initial
        names = {a["id"] for a in initial["agents"]}
        assert {"general", "explore", "fixture-worker", "fixture-other"} <= names
        assert not {"fixture-control", "build", "fixture-hidden"} & names
        native = next(a for a in initial["agents"] if a["id"] == "fixture-worker")
        assert native["model"]["kind"] == "native" and native["steps"] == 9, native
        self.child_info(self.dispatch(first), "native")
        # A selected target does not upgrade existing native ask/deny rules.
        for effect in ("ask", "deny"):
            self.api("patch", f"/api/session/{first}", {"permissions": [{
                "action": "subagent", "resource": "fixture-worker", "effect": effect,
            }]})
            decision = self.api("post", f"/api/session/{first}/permission", {
                "action": "subagent", "resources": ["fixture-worker"],
            })["data"]
            assert decision["effect"] == effect, decision
            if effect == "ask":
                self.api("post", f"/api/session/{first}/permission/{decision['id']}/reply",
                         {"decision": "reject"})
        self.api("patch", f"/api/session/{first}", {"permissions": []})
        print("PASS native default selection/model/steps", flush=True)

        parent_config = self.parent / "opencode.json"
        self.write(parent_config, {
            "fixture-worker": {"model": "fixture/preferred", "steps": 3},
            "fixture-other": "inherit",
        })
        self.wait_status(first, ["fixture-worker", "fixture-other"], "explicit")
        kept = self.child_info(self.dispatch(first), "preferred")["id"]
        self.write(self.child_config, {"fixture-worker": {}})
        self.wait_status(first, ["fixture-worker"], "session")
        self.child_info(self.dispatch(first), "parent-a")
        second = self.launch(self.child, "parent-b")
        self.wait_status(second, ["fixture-worker"], "session")
        self.child_info(self.dispatch(second), "parent-b")
        agents = self.api("get", "/api/agent", location=self.child)["data"]
        worker = next(a for a in agents if a["id"] == "fixture-worker")
        assert "steps" not in worker and "model" not in worker, worker
        self.deny(first)
        self.child_info(self.dispatch(first, child=kept), "preferred")
        print("PASS exact-set replacement, two session models, cleared steps, allowed continuation", flush=True)

        self.child_info(self.dispatch(first, model="fixture/preferred"), "preferred")
        self.child_info(self.dispatch(sibling, model="fixture/parent-b"), "parent-b")
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            # API/catalog calls run concurrently without sharing driver counters.
            left = pool.submit(self.api, "get", "/api/agent", location=self.child)
            right = pool.submit(self.api, "get", "/api/agent", location=self.sibling)
            assert next(a for a in left.result()["data"] if a["id"] == "fixture-worker").get("model") is None
            assert next(a for a in right.result()["data"] if a["id"] == "fixture-worker")["model"]["id"] == "preferred"
        print("PASS explicit tool-model precedence and simultaneous location isolation", flush=True)

        deep = self.child / "nested"
        deep.mkdir()
        self.write(self.child_config, {"fixture-worker": "inherit"})
        self.wait_status(first, ["fixture-worker"], "explicit")
        self.write(deep / "opencode.json", "inherit")
        nested = self.launch(deep)
        value = self.wait_status(nested, ["fixture-worker"], "explicit")
        assert next(a for a in value["agents"] if a["id"] == "fixture-worker")["steps"] == 3
        self.write(self.child_config, {"fixture-other": {}})
        self.wait_status(first, ["fixture-other"])
        self.deny(first, agent="fixture-other", child=kept)
        assert self.api("get", f"/api/session/{kept}")["data"]["agent"] == "fixture-worker"
        print("PASS three-level inheritance and excluded-child continuation protection", flush=True)

        for invalid, error in [
            ({"fixture-worker": "inherit", "unknown": {}}, "unknown"),
            ({"fixture-control": {}}, "fixture-control"),
            ({"fixture-worker": {"fallback": "session"}}, "fallback"),
        ]:
            self.write(self.child_config, invalid)
            value = self.wait_status(first, [], valid=False, error=error)
            assert str(self.child_config) in value["error"], value
            self.deny(first, agent="fixture-worker")
        self.write(parent_config, {})
        self.write(self.child_config, {"fixture-worker": "inherit"})
        value = self.wait_status(first, [], valid=False, error="no selected inherited entry")
        assert "no selected inherited entry" in value["error"], value
        self.write(self.child_config, {"fixture-worker": {}})
        self.wait_status(first, ["fixture-worker"], "session")
        self.child_info(self.dispatch(first), "parent-a")
        self.write(self.child_config, {})
        self.wait_status(first, [])
        self.deny(first, agent="fixture-worker")
        print("PASS fail-closed invalid options, recovery, reintroduction, empty-set denial", flush=True)

        for model in ["denied/native", "fixture/missing"]:
            self.write(self.child_config, {"fixture-worker": {"model": model}})
            self.wait_status(first, ["fixture-worker"], "explicit")
            start = len(self.provider.requests)
            failed = self.child_info(self.dispatch(first))
            assert failed.get("outcome") == "failed", failed
            assert not any(any(m["role"] == "user" and f"CHILD:{self.counter}" in str(m.get("content", ""))
                               for m in b["messages"]) for b in self.provider.requests[start:])
        self.write(self.child_config, {"fixture-worker": {}})
        self.wait_status(first, ["fixture-worker"], "session")
        start = len(self.provider.requests)
        failed = self.dispatch(first, model="denied/native")
        assert failed["status"] == "error" and "not available" in str(failed), failed
        assert not any(any(m["role"] == "user" and f"CHILD:{self.counter}" in str(m.get("content", ""))
                           for m in b["messages"]) for b in self.provider.requests[start:])
        print("PASS denied provider and unavailable model receive no child requests; no fallback", flush=True)

        self.write(parent_config, {"fixture-other": {}})
        self.wait_status(sibling, ["fixture-other"])
        self.api("post", f"/api/session/{first}/move", {"directory": str(self.sibling)})
        self.wait_status(first, ["fixture-other"])
        self.deny(first, agent="fixture-worker")
        self.api("post", f"/api/session/{first}/move", {"directory": str(self.child)})
        self.wait_status(first, ["fixture-worker"])
        self.child_config.unlink()
        self.wait_status(first, ["fixture-other"])
        parent_config.unlink()
        self.wait_status(first, names, "native")
        print("PASS moves and config deletion restore destination/native settings", flush=True)

        origin = self.root / "git-origin"
        linked = self.sibling / "linked"
        subprocess.run(["git", "init", "-q", str(origin)], env=self.env, check=True, timeout=30)
        subprocess.run(["git", "-C", str(origin), "-c", "user.name=Fixture",
                        "-c", "user.email=test@example.invalid", "commit", "-q",
                        "--allow-empty", "-m", "Fixture"], env=self.env, check=True, timeout=30)
        subprocess.run(["git", "-C", str(origin), "worktree", "add", "-q", "--detach",
                        str(linked)], env=self.env, check=True, timeout=30)
        self.write(self.sibling / "opencode.json", {"fixture-other": {}})
        worktree = self.launch(linked)
        self.wait_status(worktree, ["fixture-other"])
        self.child_info(self.dispatch(worktree, agent="fixture-other"), "parent-a")
        self.deny(worktree, agent="fixture-worker")
        (self.sibling / "opencode.json").unlink()
        print("PASS external linked worktree uses its destination selection", flush=True)

        # Repeated references through an actual symlink and file URL share the
        # same plugin ID and the resolver recognizes the canonical directory.
        alias = self.root / "adapter-alias"
        alias.symlink_to(self.plugin, target_is_directory=True)
        service.write_json(parent_config, {"plugins": [{
            "package": str(alias), "options": {"agents": {"fixture-worker": {}}},
        }]})
        service.write_json(self.child_config, {"plugins": [{
            "package": self.plugin.as_uri(), "options": {"agents": {"fixture-worker": "inherit"}},
        }]})
        self.wait_status(first, ["fixture-worker"], "session")
        plugins = self.api("get", "/api/plugin", location=self.child)["data"]
        assert len([p for p in plugins if p["id"] == "directory.delegation"]) == 1, plugins
        self.child_info(self.dispatch(first), "parent-a")
        print("PASS canonical symlink/file URL identity and one effective plugin", flush=True)

        # Rapid successive valid/invalid edits must converge on the final
        # declaration without retaining preferences from an intermediate state.
        for agents in [
            {"fixture-worker": {"model": "fixture/preferred", "steps": 2}},
            {"fixture-worker": {"invalid": True}},
            {"fixture-worker": {"model": "session"}},
        ]:
            self.write(self.child_config, agents)
        self.wait_status(first, ["fixture-worker"], "session")
        self.child_info(self.dispatch(first), "parent-a")
        print("PASS rapid reload convergence removes obsolete preferences", flush=True)

        # In-process source reads work without any shared-service discovery.
        standalone = subprocess.run(
            [self.oc, "--standalone", "debug", "agents"], cwd=self.child, env=self.env,
            capture_output=True, text=True, timeout=60,
        )
        assert standalone.returncode == 0, standalone.stderr
        print("PASS standalone runtime loads the bundled adapter", flush=True)

        for body in self.provider.requests:
            system = "\n".join(str(m.get("content", "")) for m in body["messages"] if m["role"] == "system")
            is_child = any(m["role"] == "user" and "CHILD:" in str(m.get("content", "")) for m in body["messages"])
            assert system.count("<directory-delegation>") == (0 if is_child else 1), system[:200]
            assert "You are an AI agent" in system
        print("PASS one primary contract, no child injection, base prompt retained", flush=True)

        # Removing the final reference unloads all registrations and restores
        # native roles/settings for future dispatch.
        parent_config.unlink()
        self.child_config.unlink()
        del self.run_config["plugins"]
        service.write_json(self.config / "opencode.json", self.run_config)
        def unloaded():
            plugins = self.api("get", "/api/plugin", location=self.child)["data"]
            assert not any(p["id"] == "directory.delegation" for p in plugins), plugins
        service.eventually(unloaded)
        self.child_info(self.dispatch(first), "native")
        self.same_service()
        print("PASS unload restores native behavior; shared service stays running", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    base = Path(tempfile.gettempdir()) / "opencode"
    base.mkdir(exist_ok=True)
    root = Path(tempfile.mkdtemp(prefix="delegation-runtime-", dir=base)).resolve()
    print(f"Artifacts: {root}", flush=True)
    fixture = Adapter(root)
    provider = ThreadingHTTPServer(("127.0.0.1", 0), probe.Provider)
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
