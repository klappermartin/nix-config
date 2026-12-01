"""Isolated OpenCode environment and loopback provider for runtime checks."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import threading
import time

SOURCE = Path(__file__).resolve().parents[2] / "darwin/home/programs/opencode"


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


@contextmanager
def loopback_provider(next_tool):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append({"path": self.path, "body": body})
            call = next_tool(body)
            delta = {"role": "assistant", "content": "fixture done"}
            if call:
                name, arguments = call
                delta = {"role": "assistant", "tool_calls": [{
                    "index": 0, "id": f"call_{len(requests)}", "type": "function",
                    "function": {"name": name, "arguments": json.dumps(arguments)},
                }]}
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for content, finish in [(delta, None), ({}, "tool_calls" if call else "stop")]:
                chunk = {"id": "fixture", "object": "chat.completion.chunk", "model": body["model"],
                         "choices": [{"index": 0, "delta": content, "finish_reason": finish}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")

    requests = []
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield server.server_port, requests
        finally:
            server.shutdown()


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

    def run(self, *args):
        result = subprocess.run([self.oc, *args], cwd=self.root, env=self.env,
                                capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise AssertionError(f"{args}: {result.stdout}\n{result.stderr}")
        return result

    def api(self, method, path, body=None):
        args = ["api", method, path]
        if body is not None:
            args += ["--data", json.dumps(body)]
        output = self.run(*args).stdout
        return json.loads(output) if output.strip() else None

    def start(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        self.run("service", "set", "port", str(port))
        self.run("service", "start")
        info = self.api("get", "/api/info")
        self.pid = info["pid"]
        assert Path(info["paths"]["tmp"]).is_relative_to(self.root), info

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
