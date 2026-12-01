#!/usr/bin/env python3
"""Dispatch a shipped reviewer, revoke access, and try to resume it in the same service."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from fixtures.opencode_service import SOURCE, Fixture, eventually, loopback_provider, write_json


def selection(*roles):
    rules = [{"action": "subagent", "resource": "*", "effect": "deny"}]
    rules.extend({"action": "subagent", "resource": role, "effect": "allow"} for role in roles)
    return {"agents": {"build": {"permissions": rules}}}


def verify(fixture, port, requests, calls):
    project = fixture.root / "projects" / "repo"
    project.mkdir(parents=True)
    reviewers = json.loads(subprocess.check_output(
        ["nix-instantiate", "--eval", "--strict", "--json", SOURCE / "agents/reviewers.nix"]))
    write_json(fixture.config / "opencode.json", {
        "model": "fixture/sample", "agents": reviewers, "snapshots": False,
        "providers": {"fixture": {
            "package": "@opencode/ai/providers/openai-compatible",
            "settings": {"baseURL": f"http://127.0.0.1:{port}/v1", "apiKey": "fixture"},
            "models": {"sample": {"name": "Sample", "capabilities": {"tools": True},
                                  "limit": {"context": 100000, "output": 4096}}},
        }},
    })
    role = "code-reviewer"
    write_json(project.parent / "opencode.jsonc", selection(role, "ui-reviewer"))
    local = project / "opencode.jsonc"
    write_json(local, selection(role))
    fixture.start()
    session = fixture.api("post", "/api/session", {
        "location": {"directory": str(project)}, "agent": "build",
        "model": {"providerID": "fixture", "id": "sample"}, "title": "Delegation fixture",
    })["data"]["id"]
    endpoint = f"/api/session/{session}"

    def decision(agent, expected):
        response = fixture.api("post", endpoint + "/permission", {"action": "subagent", "resources": [agent]})
        write_json(fixture.root / f"decision-{agent}.json", response)
        assert response["data"]["effect"] == expected, (agent, expected, response)

    def dispatch(marker, **options):
        driver = f"Delegate: {marker}"
        calls[driver] = {"agent": role, "description": "Review fixture", "prompt": marker, **options}
        fixture.api("post", endpoint + "/prompt", {"text": driver})
        fixture.api("post", f"/api/experimental/session/{session}/wait")
        messages = fixture.api("get", endpoint + "/message")["data"]
        write_json(fixture.root / f"{marker}.json", messages)
        states = [p["state"] for m in messages if m["type"] == "assistant" for p in m["content"]
                  if p["type"] == "tool" and p["name"] == "subagent"
                  and p["state"].get("input", {}).get("prompt") == marker]
        assert len(states) == 1, states
        return states[0]

    def child_contacted(marker):
        return any(m["role"] == "user" and marker in str(m.get("content", "")).splitlines()
                   for r in requests for m in r["body"]["messages"])

    decision("ui-reviewer", "deny")  # Check the first decision before any dispatch.
    allowed = dispatch("allowed-child")
    assert allowed["status"] == "completed", allowed
    child = allowed["metadata"]["sessionID"]
    fixture.api("post", f"/api/experimental/session/{child}/wait")
    assert child_contacted("allowed-child")

    write_json(local, selection())
    eventually(lambda: decision(role, "deny"))
    denied = dispatch("revoked-child", sessionID=child)
    assert denied["status"] == "error", denied
    assert not child_contacted("revoked-child")
    children = fixture.api("get", f"/api/session?parentID={session}")["data"]
    assert [s["id"] for s in children] == [child], children
    fixture.same_service()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keep", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    base = Path(tempfile.gettempdir()) / "opencode"
    base.mkdir(exist_ok=True)
    root = Path(tempfile.mkdtemp(prefix="native-delegation-", dir=base)).resolve()
    print(f"Artifacts: {root}", flush=True)
    calls = {}

    def next_tool(body):
        for message in reversed(body["messages"]):
            if message["role"] == "tool":
                break
            text = message.get("content")
            if message["role"] == "user" and isinstance(text, str) and text in calls:
                return "subagent", calls[text]

    fixture = Fixture(root)
    try:
        with loopback_provider(next_tool) as (port, requests):
            try:
                verify(fixture, port, requests, calls)
                print("PASS native delegation and revocation", flush=True)
            finally:
                write_json(root / "requests.json", requests)
                fixture.stop()
    finally:
        if not args.keep:
            shutil.rmtree(root)


if __name__ == "__main__":
    main()
