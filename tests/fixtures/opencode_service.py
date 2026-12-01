"""Isolated stock OpenCode service for the native delegation probe."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
from urllib.parse import urlencode

SOURCE = Path(__file__).resolve().parents[2] / "darwin/home/programs/opencode"


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def eventually(check):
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
        self.pid = None
        self.oc = os.environ.get("OPENCODE_BIN") or shutil.which("opencode")
        git = shutil.which("git")
        assert self.oc and git, "opencode and git are required"
        self.env = {
            "PATH": "/usr/bin:/bin:" + str(Path(git).parent),
            "GIT_CONFIG_NOSYSTEM": "1",
            "OPENCODE_DISABLE_AUTOUPDATE": "1",
            "OPENCODE_DISABLE_MODELS_FETCH": "1",
        }
        for key, directory in {
            "HOME": "home", "TMPDIR": "temp", "XDG_CONFIG_HOME": "home/.config",
            "XDG_DATA_HOME": "data", "XDG_STATE_HOME": "state",
            "XDG_CACHE_HOME": "cache", "XDG_RUNTIME_DIR": "runtime",
        }.items():
            path = root / directory
            path.mkdir(parents=True, exist_ok=True)
            self.env[key] = str(path)
        self.config = Path(self.env["XDG_CONFIG_HOME"]) / "opencode"
        self.config.mkdir()

    def run(self, *args, cwd=None):
        result = subprocess.run([self.oc, *args], cwd=cwd or self.root, env=self.env,
                                capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise AssertionError(f"{args}: {result.stdout}\n{result.stderr}")
        return result

    def api(self, method, path, body=None, location=None):
        if location is not None:
            path += "?" + urlencode({"location[directory]": str(location)})
        args = ["api", method, path]
        if body is not None:
            args += ["--data", json.dumps(body)]
        output = self.run(*args, cwd=location).stdout
        return json.loads(output) if output.strip() else None

    def same_service(self):
        assert self.api("get", "/api/info")["pid"] == self.pid, "service restarted"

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
