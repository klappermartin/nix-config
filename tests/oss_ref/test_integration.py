from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest


def git(*args: str) -> None:
    subprocess.run(["git", *args], check=True, capture_output=True, text=True)


def oss_ref(*args: str, env: dict[str, str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [os.environ["OSS_REF_BIN"], *args], env=env, check=check, capture_output=True, text=True
    )


@pytest.fixture
def environment(tmp_path: Path) -> dict[str, object]:
    project = tmp_path / "projects" / "app with spaces"
    metadata = project / "node_modules" / "@fixture" / "library" / "package.json"
    metadata.parent.mkdir(parents=True)
    upstream = tmp_path / "upstream"
    git("init", "-q", str(upstream))
    git("-C", str(upstream), "config", "user.email", "test@example.invalid")
    git("-C", str(upstream), "config", "user.name", "Test")
    (upstream / "source.txt").write_text("first\n")
    git("-C", str(upstream), "add", "source.txt")
    git("-C", str(upstream), "commit", "-qm", "first")
    git("-C", str(upstream), "tag", "library@1.0.0")
    (upstream / "source.txt").write_text("second\n")
    git("-C", str(upstream), "commit", "-am", "second")
    git("-C", str(upstream), "tag", "library@1.1.0")
    metadata.write_text(json.dumps({"name": "@fixture/library", "version": "1.0.0"}))
    manifest = project / ".oss-references.json"
    manifest.write_text(
        json.dumps(
            {
                "references": {
                    "library": {
                        "package": "@fixture/library",
                        "repository": str(upstream),
                        "ref": "library@{version}",
                        "path": "repos/library",
                    }
                }
            }
        )
    )
    env = os.environ | {
        "OSS_REFERENCES_ROOT": str(tmp_path / "store"),
        "OSS_REFERENCES_CONSUMER_ROOTS": str(tmp_path / "projects"),
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_TERMINAL_PROMPT": "0",
    }
    return {"project": project, "manifest": manifest, "metadata": metadata, "env": env}


def test_sync_check_upgrade_and_dirty_checkout(environment: dict[str, object]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    metadata = environment["metadata"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path) and isinstance(metadata, Path)

    assert oss_ref("check", str(manifest), env=env, check=False).returncode == 1
    oss_ref("sync", str(manifest), env=env)
    oss_ref("check", str(manifest), env=env)
    target = (project / "repos/library").resolve()
    assert (target / "source.txt").read_text() == "first\n"

    metadata.write_text(json.dumps({"name": "@fixture/library", "version": "1.1.0"}))
    assert oss_ref("check", str(manifest), env=env, check=False).returncode == 1
    oss_ref("sync", str(manifest), env=env)
    target = (project / "repos/library").resolve()
    assert (target / "source.txt").read_text() == "second\n"

    git("-C", str(target), "config", "remote.origin.url", "wrong-repository")
    assert oss_ref("check", str(manifest), env=env, check=False).returncode == 1
    assert oss_ref("sync", str(manifest), env=env, check=False).returncode == 1
    git("-C", str(target), "config", "remote.origin.url", str(Path(str(environment["project"])).parents[1] / "upstream"))

    (target / "source.txt").write_text("edited\n")
    assert oss_ref("check", str(manifest), env=env, check=False).returncode == 1
    assert oss_ref("sync", str(manifest), env=env, check=False).returncode == 1


def test_sync_preserves_real_directories_and_last_working_link(environment: dict[str, object]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    metadata = environment["metadata"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path) and isinstance(metadata, Path)
    oss_ref("sync", str(manifest), env=env)
    destination = project / "repos/library"
    old_target = destination.resolve()
    destination.unlink()
    destination.mkdir()
    keep = destination / "keep.txt"
    keep.write_text("keep\n")
    assert oss_ref("sync", str(manifest), env=env, check=False).returncode == 1
    assert keep.read_text() == "keep\n"
    keep.unlink()
    destination.rmdir()
    oss_ref("sync", str(manifest), env=env)
    metadata.write_text(json.dumps({"name": "@fixture/library", "version": "9.9.9"}))
    assert oss_ref("sync", str(manifest), env=env, check=False).returncode == 1
    assert destination.resolve() == old_target


def test_manifest_path_escape_is_rejected(environment: dict[str, object]) -> None:
    env = environment["env"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(manifest, Path)
    data = json.loads(manifest.read_text())
    data["references"]["library"]["path"] = "../outside"
    manifest.write_text(json.dumps(data))
    assert oss_ref("sync", str(manifest), env=env, check=False).returncode == 2


def test_prune_keeps_broken_links_into_store(environment: dict[str, object]) -> None:
    env = environment["env"]
    assert isinstance(env, dict)
    root = Path(env["OSS_REFERENCES_ROOT"])
    projects = Path(env["OSS_REFERENCES_CONSUMER_ROOTS"])
    protected = root / "protected@1"
    relative = root / "relative@1"
    aliased = root / "aliased@1"
    orphan = root / "orphan@1"
    protected.mkdir(parents=True)
    relative.mkdir()
    aliased.mkdir()
    orphan.mkdir()
    link = projects / "other/repos/link"
    link.parent.mkdir(parents=True)
    link.symlink_to(protected / "missing")
    relative_link = projects / "relative/repos/link"
    relative_link.parent.mkdir(parents=True)
    relative_link.symlink_to("../../../store/relative@1")
    alias = root.parent / "alias-target"
    alias.symlink_to(aliased, target_is_directory=True)
    aliased_link = projects / "aliased/repos/link"
    aliased_link.parent.mkdir(parents=True)
    aliased_link.symlink_to(alias, target_is_directory=True)
    result = oss_ref("prune", "--dry-run", env=env)
    assert "orphan@1  orphan" in result.stdout
    assert "protected@1" not in result.stdout
    assert "relative@1" not in result.stdout
    assert "aliased@1" not in result.stdout
    oss_ref("prune", "--yes", env=env)
    assert protected.is_dir()
    assert relative.is_dir()
    assert aliased.is_dir()
    assert not orphan.exists()


@pytest.mark.parametrize("reference_path", ["vendor refs/lib[1]*?", "repos/library "])
def test_init_select_sync_and_repeat(environment: dict[str, object], reference_path: str) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    metadata = environment["metadata"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path) and isinstance(metadata, Path)
    manifest.unlink()
    upstream = project.parents[1] / "upstream"
    installed = json.loads(metadata.read_text())
    installed["repository"] = {"type": "git", "url": f"git+{upstream.as_uri()}", "directory": "packages/library"}
    metadata.write_text(json.dumps(installed))
    (project / "package.json").write_text(json.dumps({"dependencies": {"@fixture/library": "^1.0.0"}}))
    instructions = project / "AGENTS.md"
    instructions.write_bytes(b"# Our project\r\n\r\nKeep this guidance.\r\n")
    ignore = project / ".gitignore"
    ignore.write_text("node_modules/\n")
    git("init", "-q", str(project))

    # Setup does not depend on the local store configuration or installed packages.
    setup_env = env | {"OSS_REFERENCES_CONSUMER_ROOTS": str(project / "missing-consumer-root")}
    result = oss_ref("init", "--project", str(project), env=setup_env)
    assert "@fixture/library" in result.stdout
    assert json.loads(manifest.read_text()) == {"references": {}}
    oss_ref("check", str(manifest), env=env)
    assert not Path(env["OSS_REFERENCES_ROOT"]).exists()
    assert instructions.read_bytes().startswith(b"# Our project\r\n\r\nKeep this guidance.\r\n")
    with instructions.open("a") as output:
        output.write("\n## More project rules\nKeep this too.\n")

    oss_ref(
        "init", "@fixture/library", "--project", str(project),
        "--ref", "library@{version}", "--path", reference_path, env=setup_env,
    )
    entry = json.loads(manifest.read_text())["references"]["@fixture/library"]
    assert entry == {
        "package": "@fixture/library",
        "repository": upstream.as_uri(),
        "ref": "library@{version}",
        "path": reference_path,
    }
    oss_ref("sync", str(manifest), env=env)
    oss_ref("check", str(manifest), env=env)
    assert (project / reference_path / "source.txt").read_text() == "first\n"
    git("-C", str(project), "check-ignore", reference_path)
    not_ignored = subprocess.run(
        ["git", "-C", str(project), "check-ignore", "vendor refs/lib1anything", "repos/library", ".oss-references.json", "AGENTS.md"],
        capture_output=True, text=True, check=False,
    )
    assert not_ignored.returncode == 1

    paths = (manifest, instructions, ignore)
    before = {path: (path.read_bytes(), path.stat().st_mtime_ns) for path in paths}
    oss_ref("init", "@fixture/library", "--project", str(project), env=setup_env)
    assert before == {path: (path.read_bytes(), path.stat().st_mtime_ns) for path in paths}
    assert instructions.read_text().endswith("## More project rules\nKeep this too.\n")
    assert ignore.read_text().startswith("node_modules/\n")

    # Extending the manifest preserves existing entries and does not require an install.
    oss_ref(
        "init", "another", "--project", str(project),
        "--repository", str(upstream), "--ref", "library@{version}", env=setup_env,
    )
    entries = json.loads(manifest.read_text())["references"]
    assert entries["@fixture/library"] == entry
    assert entries["another"]["path"] == "repos/another"


@pytest.mark.parametrize(
    "options",
    [
        ["--ref", "v{version}"],
        ["../escape", "--repository", "unused", "--ref", "v{version}"],
        ["other", "--repository", "unused"],
        ["other", "--repository", "unused", "--ref", "main"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "../escape"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "repos"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "AGENTS.md"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", ".git/config"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "node_modules/other"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "NODE_MODULES/refs/other"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", "agents.MD"],
        ["other", "--repository", "unused", "--ref", "v{version}", "--path", ".GIT/config"],
        ["@fixture/library", "--ref", "different@{version}"],
    ],
)
def test_init_invalid_selection_leaves_project_untouched(environment: dict[str, object], options: list[str]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path)
    original = manifest.read_bytes()
    result = oss_ref("init", "--project", str(project), *options, env=env, check=False)
    assert result.returncode == 2
    assert manifest.read_bytes() == original
    assert not (project / "AGENTS.md").exists()
    assert not (project / ".gitignore").exists()
    assert not Path(env["OSS_REFERENCES_ROOT"]).exists()


@pytest.mark.parametrize("reference_path", ["vendor/library", "vendor/nested/library"])
def test_init_rejects_non_directory_reference_parents(environment: dict[str, object], reference_path: str) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path)
    parent = project / "vendor"
    parent.write_text("Existing project file\n")
    original = manifest.read_bytes()
    result = oss_ref(
        "init", "other", "--project", str(project), "--repository", "unused",
        "--ref", "v{version}", "--path", reference_path, env=env, check=False,
    )
    assert result.returncode == 2
    assert "non-directory parent" in result.stderr
    assert parent.read_text() == "Existing project file\n"
    assert manifest.read_bytes() == original
    assert not (project / "AGENTS.md").exists()
    assert not (project / ".gitignore").exists()
    assert not Path(env["OSS_REFERENCES_ROOT"]).exists()


@pytest.mark.parametrize("filename", [".oss-references.json", ".gitignore", "AGENTS.md"])
def test_init_does_not_follow_configuration_symlinks(environment: dict[str, object], filename: str) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path)
    original = manifest.read_bytes()
    target = project.parent / "shared-file"
    target.write_text('{"references": {}}\n' if filename == manifest.name else "Shared configuration\n")
    link = project / filename
    link.unlink(missing_ok=True)
    link.symlink_to(target)
    before = target.read_bytes()
    result = oss_ref("init", "--project", str(project), env=env, check=False)
    assert result.returncode == 2
    assert target.read_bytes() == before
    assert link.is_symlink()
    if filename != manifest.name:
        assert manifest.read_bytes() == original


def test_init_no_agents_and_malformed_block(environment: dict[str, object]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path)
    instructions = project / "AGENTS.md"
    instructions.write_text("Custom guidance\n<!-- oss-ref:start -->\nUnclosed block\n")
    before = instructions.read_bytes()
    result = oss_ref("init", "--project", str(project), env=env, check=False)
    assert result.returncode == 2
    assert not (project / ".gitignore").exists()
    oss_ref("init", "--project", str(project), "--no-agents", env=env)
    assert instructions.read_bytes() == before
    git("init", "-q", str(project))
    git("-C", str(project), "check-ignore", "repos/library")


def test_init_rejects_symlinked_reference_parents(environment: dict[str, object]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path)
    outside = project.parent / "outside"
    outside.mkdir()
    (project / "refs").symlink_to(outside, target_is_directory=True)
    original = manifest.read_bytes()
    result = oss_ref(
        "init", "other", "--project", str(project), "--repository", "unused",
        "--ref", "v{version}", "--path", "refs/other", env=env, check=False,
    )
    assert result.returncode == 2
    assert manifest.read_bytes() == original
    assert not (outside / "other").exists()


@pytest.mark.parametrize("repository", ["github:fixture/library", "fixture/library", "git+https://github.com/fixture/library"])
def test_init_infers_repository_from_hoisted_metadata(environment: dict[str, object], repository: str) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    metadata = environment["metadata"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path) and isinstance(metadata, Path)
    manifest.unlink()
    installed = json.loads(metadata.read_text())
    installed["repository"] = repository
    hoisted = project.parent / "node_modules/@fixture/library/package.json"
    hoisted.parent.mkdir(parents=True)
    metadata.unlink()
    hoisted.write_text(json.dumps(installed))
    oss_ref("init", "@fixture/library", "--project", str(project), "--ref", "v{version}", env=env)
    entry = json.loads(manifest.read_text())["references"]["@fixture/library"]
    assert entry["repository"] == "https://github.com/fixture/library"
    assert entry["path"] == "repos/@fixture/library"
    assert not Path(env["OSS_REFERENCES_ROOT"]).exists()


def test_init_explicit_repository_without_installed_metadata(environment: dict[str, object]) -> None:
    env = environment["env"]
    project = environment["project"]
    manifest = environment["manifest"]
    metadata = environment["metadata"]
    assert isinstance(env, dict) and isinstance(project, Path) and isinstance(manifest, Path) and isinstance(metadata, Path)
    manifest.unlink()
    metadata.unlink()
    result = oss_ref(
        "init", "@fixture/library", "--project", str(project), "--ref", "v{version}", env=env, check=False,
    )
    assert result.returncode == 1
    assert not manifest.exists()
    assert not (project / ".gitignore").exists()
    assert not (project / "AGENTS.md").exists()
    oss_ref(
        "init", "@fixture/library", "--project", str(project), "--ref", "v{version}",
        "--repository", "https://github.com/fixture/library.git", "--no-agents", env=env,
    )
    assert json.loads(manifest.read_text())["references"]["@fixture/library"]["ref"] == "v{version}"
    assert not (project / "AGENTS.md").exists()
