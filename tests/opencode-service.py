#!/usr/bin/env python3
"""Runtime regression test for OpenCode 2.3's shared service; no provider calls.

Requires opencode, git and nix-instantiate on PATH. Run from any directory.
All configuration, credentials, state and service lifecycle commands are isolated.
Policy denial blocks future skill activation; 2.3.0 retains already-loaded skill
messages in active context. Explicit session model selection also survives moves
and reloads, even if its provider is no longer in the location's allowed catalog.
These checks inspect API state, not a provider's eventual request or response.
"""

import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode


SOURCE = Path(__file__).resolve().parents[1] / "darwin/home/programs/opencode"


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def eventually(check):
    # Catalog endpoints expose snapshots while location services settle.
    deadline = time.monotonic() + 30
    while True:
        try:
            return check()
        except AssertionError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.25)


class Fixture:
    def __init__(self, root):
        self.root = root
        self.oc = shutil.which("opencode")
        assert self.oc, "opencode is required"
        git = shutil.which("git")
        assert git, "git is required"
        self.env = {
            "HOME": str(root / "home"),
            "PATH": "/usr/bin:/bin:" + str(Path(git).parent),
            "TMPDIR": str(root / "temp"),
            "GIT_CONFIG_NOSYSTEM": "1",
            "OPENCODE_DISABLE_AUTOUPDATE": "1",
            "OPENCODE_DISABLE_MODELS_FETCH": "1",
        }
        for name, directory in (
            ("XDG_CONFIG_HOME", "home/.config"),
            ("XDG_DATA_HOME", "data"),
            ("XDG_STATE_HOME", "state"),
            ("XDG_CACHE_HOME", "cache"),
            ("XDG_RUNTIME_DIR", "runtime"),
        ):
            self.env[name] = str(root / directory)
        for key, value in self.env.items():
            if key.startswith("XDG_") or key in ("HOME", "TMPDIR"):
                Path(value).mkdir(parents=True, exist_ok=True)
        self.config = Path(self.env["XDG_CONFIG_HOME"]) / "opencode"
        self.config.mkdir()
        self.locations = {}
        self.sessions = {}
        self.pid = None

    def run(self, *args, cwd=None, check=True):
        result = subprocess.run(
            [self.oc, *args], cwd=cwd or self.root, env=self.env,
            capture_output=True, text=True, timeout=60,
        )
        if check and result.returncode:
            raise AssertionError(f"{args}: {result.stdout}\n{result.stderr}")
        return result

    def api(self, method, path, body=None, location=None, error=None):
        if location is not None:
            path += "?" + urlencode({"location[directory]": str(location)})
        args = ["api", method, path]
        if body is not None:
            args += ["--data", json.dumps(body)]
        result = self.run(*args, cwd=location, check=error is None)
        value = json.loads(result.stdout) if result.stdout.strip() else None
        if error:
            assert result.returncode != 0, (path, "unexpected success", value)
            assert value["_tag"] == error, (path, value, result.stderr)
        return value

    def prepare(self):
        version = self.run("--version").stdout.strip()
        assert version.startswith("opencode v2.3."), version
        print(version, flush=True)
        nix = shutil.which("nix-instantiate")
        assert nix, "nix-instantiate is required"
        reviewers = json.loads(subprocess.run(
            [nix, "--eval", "--strict", "--json", str(SOURCE / "agents/reviewers.nix")],
            env=self.env, cwd=self.root, check=True, capture_output=True, text=True,
            timeout=60,
        ).stdout)
        providers = {
            name: {
                "package": "@opencode/ai/providers/openai-compatible",
                "settings": {"baseURL": "http://127.0.0.1:1/v1", "apiKey": "fixture"},
                "models": {"sample": {"name": "Sample"}},
            }
            for name in ("fixture-work", "fixture-local", "fixture-other")
        }
        plugin = Path(os.environ.get("OPENCODE_DELEGATION_PLUGIN", str(SOURCE / "plugins/delegation"))).resolve()
        assert (plugin / "dist/index.js").is_file(), "Build the delegation plugin first"
        write_json(self.config / "opencode.jsonc", {
            "agents": reviewers, "providers": providers,
            "plugins": [str(plugin)],
            "permissions": [{"action": "shell", "resource": "fixture-*", "effect": "allow"}],
        })
        shutil.copytree(SOURCE / "presets", self.config / "presets")
        for relative in ("skills/delegation", "skills/ui-screenshot-review", "vendor/skills/visual-qa"):
            source = SOURCE / relative
            shutil.copytree(source, self.config / "skills" / source.name)
        for profile, provider in (("work", "fixture-work"), ("personal", "fixture-other")):
            tree = Path(self.env["HOME"]) / "projects" / profile
            location = tree / "repo/src"
            location.mkdir(parents=True)
            (tree / ".opencode").mkdir()
            subprocess.run(["git", "init", "-q", str(tree / "repo")],
                           env=self.env, check=True, timeout=30)
            (tree / ".opencode/opencode.jsonc").symlink_to(
                self.config / "presets" / f"{profile}.jsonc"
            )
            write_json(tree / "opencode.jsonc", {
                "agents": {"code-reviewer": {
                    "model": {"providerID": provider, "model": "sample"},
                    "system": f"{profile} reviewer before reload",
                }},
                "policies": [
                    {"action": "provider.use", "resource": "*", "effect": "deny"},
                    {"action": "provider.use", "resource": provider, "effect": "allow"},
                    {"action": "provider.use", "resource": "fixture-local", "effect": "allow"},
                ] + ([{"action": "tool.use", "resource": "shell:fixture-before",
                       "effect": "deny"}] if profile == "work" else []),
            })
            self.locations[profile] = location
        # Service registration isolation alone does not change the default port.
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        self.run("service", "set", "port", str(port))
        self.run("service", "start")
        info = self.api("get", "/api/info")
        assert info["version"] == version.removeprefix("opencode v"), info
        assert Path(info["paths"]["tmp"]).is_relative_to(self.root), info
        self.pid = info["pid"]
        print(f"isolated service PID={self.pid}, port={port}", flush=True)

    def same_service(self):
        assert self.api("get", "/api/info")["pid"] == self.pid, "service restarted"

    def snapshot(self, profile):
        location = self.locations[profile]
        return {
            endpoint: self.api("get", f"/api/{endpoint}", location=location)["data"]
            for endpoint in ("agent", "skill", "model", "command")
        }

    def skill(self, session, name, allowed):
        result = self.api(
            "post", f"/api/experimental/session/{session}/skill",
            {"id": name, "resume": False},
            error=None if allowed else "SkillNotFoundError",
        )
        if not allowed:
            assert result["skill"] == name, result

    def permission(self, session, resource, effect, agent=None):
        body = {"action": "shell", "resources": [resource]}
        if agent:
            body["agent"] = agent
        result = self.api("post", f"/api/session/{session}/permission", body)
        assert result["data"]["effect"] == effect, result

    def active_skills(self, session):
        # Unlike /message (history), /context returns messages after compaction.
        messages = self.api("get", f"/api/session/{session}/context")["data"]
        return {m["id"]: (m["skill"], m["text"])
                for m in messages if m["type"] == "skill"}

    def retained_skills(self, session, before):
        current = self.active_skills(session)
        for message_id, content in before.items():
            assert current.get(message_id) == content, (
                "active skill instructions changed or retracted", message_id, content[0],
            )

    def selected_model(self, profile):
        session = self.api("get", f"/api/session/{self.sessions[profile]}")["data"]
        provider = "fixture-work" if profile == "work" else "fixture-other"
        assert session["model"]["providerID"] == provider, session["model"]
        assert session["model"]["id"] == "sample", session["model"]
        return session["model"]

    def check_location(self, profile, provider, allowed, denied, marker):
        snapshot = self.snapshot(profile)
        reviewers = {a["id"]: a for a in snapshot["agent"] if a["id"].endswith("-reviewer")}
        assert set(reviewers) == {
            "code-reviewer", "security-reviewer", "ui-reviewer",
            "visual-reviewer", "functional-reviewer",
        }, reviewers
        assert all(a["mode"] == "subagent" for a in reviewers.values())
        reviewer = reviewers["code-reviewer"]
        assert reviewer["model"]["providerID"] == provider, reviewer
        assert reviewer["model"]["id"] == "sample", reviewer
        assert marker in reviewer["system"], reviewer
        assert {m["providerID"] for m in snapshot["model"]} == {provider, "fixture-local"}
        session = self.sessions[profile]
        self.skill(session, "delegation", True)
        self.skill(session, allowed, True)
        self.skill(session, denied, False)
        messages = self.api("get", f"/api/session/{session}/message")["data"]
        assert any(m["type"] == "skill" and m["skill"] == allowed and m["text"] for m in messages)
        # This evaluates the server's real permission engine for an agent.
        self.permission(session, "fixture-reviewer", "deny", agent="code-reviewer")
        return snapshot

    def verify(self):
        def create(profile):
            session = self.api("post", "/api/session", {
                "location": {"directory": str(self.locations[profile])},
                "title": f"{profile} shared-service fixture",
                "model": {
                    "providerID": "fixture-work" if profile == "work" else "fixture-other",
                    "id": "sample",
                },
            })["data"]
            self.sessions[profile] = session["id"]

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(create, ("work", "personal")))
            work = pool.submit(eventually, lambda: self.check_location(
                "work", "fixture-work", "ui-screenshot-review", "visual-qa",
                "work reviewer before reload"))
            personal = pool.submit(eventually, lambda: self.check_location(
                "personal", "fixture-other", "visual-qa", "ui-screenshot-review",
                "personal reviewer before reload"))
            work.result()
            personal_before = personal.result()
        self.permission(self.sessions["work"], "fixture-before", "deny")
        self.permission(self.sessions["personal"], "fixture-before", "allow")
        self.same_service()
        print("PASS concurrent work/personal sessions: agents, models, skills and tool policy", flush=True)

        session = self.sessions["work"]
        model_before = self.selected_model("work")
        context_before = self.active_skills(session)
        assert any(skill == "ui-screenshot-review" and text
                   for skill, text in context_before.values())
        self.api("post", f"/api/session/{session}/move",
                 {"directory": str(self.locations["personal"])})
        self.skill(session, "visual-qa", True)
        self.skill(session, "ui-screenshot-review", False)
        self.permission(session, "fixture-before", "allow")
        self.retained_skills(session, context_before)
        assert self.selected_model("work") == model_before
        context_before = self.active_skills(session)
        assert any(skill == "visual-qa" and text for skill, text in context_before.values())
        self.api("post", f"/api/session/{session}/move",
                 {"directory": str(self.locations["work"])})
        self.skill(session, "ui-screenshot-review", True)
        self.skill(session, "visual-qa", False)
        self.permission(session, "fixture-before", "deny")
        self.retained_skills(session, context_before)
        assert self.selected_model("work") == model_before
        self.same_service()
        print("PASS session move round-trip: destination skill and tool policies applied", flush=True)
        print("PASS move context: denied skills' existing instructions retained; explicit model preserved",
              flush=True)

        context_before = self.active_skills(session)
        work_config = self.locations["work"].parents[1] / "opencode.jsonc"
        updated = json.loads(work_config.read_text())
        updated["agents"]["code-reviewer"]["system"] = "work reviewer after reload"
        updated["agents"]["code-reviewer"]["model"]["providerID"] = "fixture-local"
        updated["policies"] = [
            {"action": "provider.use", "resource": "*", "effect": "deny"},
            {"action": "provider.use", "resource": "fixture-local", "effect": "allow"},
            {"action": "tool.use", "resource": "shell:fixture-after", "effect": "deny"},
        ]
        write_json(work_config, updated)
        # Also exercise the symlinked preset target used by Home Manager.
        preset = self.config / "presets/work.jsonc"
        updated = json.loads(preset.read_text())
        updated["policies"] = [
            {"action": "skill.use", "resource": "ui-screenshot-review", "effect": "deny"},
        ]
        write_json(preset, updated)
        def reloaded():
            self.check_location("work", "fixture-local", "visual-qa",
                                "ui-screenshot-review", "work reviewer after reload")
            self.permission(self.sessions["work"], "fixture-before", "allow")
            self.permission(self.sessions["work"], "fixture-after", "deny")

        eventually(reloaded)
        assert self.snapshot("personal") == personal_before, "personal configuration changed"
        self.skill(self.sessions["personal"], "ui-screenshot-review", False)
        self.permission(self.sessions["personal"], "fixture-after", "allow")
        self.retained_skills(session, context_before)
        assert self.selected_model("work") == model_before
        self.selected_model("personal")
        self.same_service()
        print("PASS automatic hot reload: existing work session updated; personal unchanged; same PID", flush=True)
        print("PASS reload context: denied skills' existing instructions retained; explicit model preserved",
              flush=True)

    def stop(self):
        self.run("service", "stop")
        assert self.run("service", "status").stdout.strip() == "stopped"
        if self.pid:
            deadline = time.monotonic() + 10
            while True:
                try:
                    os.kill(self.pid, 0)
                except ProcessLookupError:
                    break
                assert time.monotonic() < deadline, f"service PID {self.pid} survived cleanup"
                time.sleep(0.1)
        print("PASS cleanup: isolated service stopped", flush=True)


def main():
    os.umask(0o077)
    base = Path(tempfile.gettempdir()) / "opencode"
    with tempfile.TemporaryDirectory(prefix="service-test-", dir=base if base.is_dir() else None) as tmp:
        fixture = Fixture(Path(tmp).resolve())
        try:
            fixture.prepare()
            fixture.verify()
        finally:
            fixture.stop()


if __name__ == "__main__":
    main()
