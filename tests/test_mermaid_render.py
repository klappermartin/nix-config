import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class MermaidRender(unittest.TestCase):
    def test_candidate_is_resolved_before_entering_scratch(self):
        script = Path(__file__).with_name("mermaid-render.sh").resolve()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            candidate = root / "candidate bin/mmdc"
            fallback = root / "installed/mmdc"
            for path, body in ((candidate, 'echo "<svg>second</svg>" > test.svg'),
                               (fallback, "exit 77")):
                path.parent.mkdir()
                path.write_text(f"#!/bin/sh\n{body}\n")
                path.chmod(0o755)
            for args, search in (([], f"./candidate bin:{fallback.parent}"),
                                 (["./candidate bin/mmdc"], fallback.parent)):
                with self.subTest(args=args):
                    subprocess.run(["bash", script, *args], cwd=root, check=True,
                                   env={**os.environ, "PATH": f"{search}:{os.environ['PATH']}"})
            self.assertFalse((root / "test.svg").exists())
