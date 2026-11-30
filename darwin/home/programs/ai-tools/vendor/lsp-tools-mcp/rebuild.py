#!/usr/bin/env python3
"""Rebuild the local LSP snapshot from pinned source and the adjacent patch."""

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

SOURCE = "https://github.com/code-yeongyu/oh-my-openagent.git"
REVISION = "b072d279110bdda2c6ac2525d0d24dc54d16148a"
BASELINE_SHA256 = "3ed3b394de2eee8fa38b7cad9134ee93b8a650a821c346356f1d742c19aa5923"
HERE = Path(__file__).resolve().parent


def run(*args, cwd, env=None):
    return subprocess.run(args, cwd=cwd, env=env, check=True, text=True, capture_output=True).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="new output .mjs path (must not exist)")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        parser.error(f"Refusing to overwrite {output}")
    bun = shutil.which("bun")
    if not bun or run(bun, "--version", cwd=HERE).strip() != "1.3.12":
        parser.error("Bun 1.3.12 must be on PATH to reproduce this snapshot")
    env = {**os.environ, "PATH": str(Path(bun).parent) + os.pathsep + os.environ["PATH"]}
    with tempfile.TemporaryDirectory(prefix="lsp-snapshot-") as temp:
        root = Path(temp)
        source = root / "source"
        run("git", "clone", "--depth", "1", "--filter=blob:none", "--sparse",
            "--branch", "v4.19.4", SOURCE, str(source), cwd=root)
        if run("git", "rev-parse", "HEAD", cwd=source).strip() != REVISION:
            raise RuntimeError("Upstream tag no longer matches the recorded revision")
        run("git", "sparse-checkout", "set", "packages/lsp-core",
            "packages/lsp-tools-mcp", "packages/mcp-stdio-core", cwd=source)
        package = source / "packages/lsp-tools-mcp"
        run("npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", cwd=package, env=env)
        run("npm", "run", "build", cwd=package, env=env)
        artifact = package / "dist/cli.js"
        if hashlib.sha256(artifact.read_bytes()).hexdigest() != BASELINE_SHA256:
            raise RuntimeError("Unpatched build does not reproduce the recorded baseline")
        patch = HERE / "open-document-sync.patch"
        run("git", "apply", "--check", str(patch), cwd=source)
        run("git", "apply", str(patch), cwd=source)
        run("npm", "run", "build", cwd=package, env=env)
        output.parent.mkdir(parents=True, exist_ok=True)
        with output.open("xb") as destination:
            destination.write(artifact.read_bytes())
    print(f"{hashlib.sha256(output.read_bytes()).hexdigest()}  {output}")


if __name__ == "__main__":
    main()
