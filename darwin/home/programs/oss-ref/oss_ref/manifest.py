from __future__ import annotations

import json
import re
from pathlib import Path
from typing import cast

from .errors import OssRefError, ValidationError
from .models import Reference, ResolvedReference

_PACKAGE = re.compile(r"^(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$")
_VERSION = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def _text(value: object, field: str) -> str:
    if not isinstance(value, str) or not value or _CONTROL.search(value):
        raise ValidationError(f"{field} must be a non-empty text value")
    return value


def _object_map(value: object, field: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValidationError(f"{field} must be an object")
    object_map = cast(dict[object, object], value)
    if not all(isinstance(key, str) for key in object_map):
        raise ValidationError(f"{field} must be an object")
    return cast(dict[str, object], object_map)


def read_manifest(path: Path) -> tuple[Path, tuple[Reference, ...]]:
    try:
        raw = cast(object, json.loads(path.read_text()))
    except (OSError, json.JSONDecodeError) as error:
        raise ValidationError(f"invalid manifest: {path}: {error}") from error
    return path.parent.resolve(), parse_manifest(raw)


def validate_package_name(package: str) -> None:
    if not _PACKAGE.fullmatch(package):
        raise ValidationError(f"invalid package name: {package}")


def parse_manifest(raw: object) -> tuple[Reference, ...]:
    document = _object_map(raw, "manifest")
    if set(document) != {"references"}:
        raise ValidationError("expected a references object")
    reference_entries = _object_map(document["references"], "references")

    references: list[Reference] = []
    for name, raw_entry in reference_entries.items():
        name = _text(name, "reference name")
        entry = _object_map(raw_entry, name)
        if set(entry) != {"package", "repository", "ref", "path"}:
            raise ValidationError(f"{name}: expected package, repository, ref, and path")
        package = _text(entry["package"], f"{name}.package")
        repository = _text(entry["repository"], f"{name}.repository")
        template = _text(entry["ref"], f"{name}.ref")
        raw_path = _text(entry["path"], f"{name}.path")
        relative_path = Path(raw_path)
        validate_package_name(package)
        if "{version}" not in template:
            raise ValidationError(f"{name}: ref must contain {{version}}")
        if relative_path.is_absolute() or ".." in relative_path.parts or raw_path == ".":
            raise ValidationError(f"{name}: reference path must be relative and stay inside the project")
        references.append(Reference(name, package, repository, template, relative_path))
    return tuple(references)


def installed_metadata(project: Path, package: str) -> dict[str, object]:
    validate_package_name(package)
    for directory in (project, *project.parents):
        metadata = directory / "node_modules" / package / "package.json"
        if not metadata.is_file():
            continue
        try:
            raw = cast(object, json.loads(metadata.read_text()))
        except (OSError, json.JSONDecodeError) as error:
            raise OssRefError(f"cannot read installed metadata for {package}: {error}") from error
        metadata_values = _object_map(raw, f"installed metadata for {package}")
        if metadata_values.get("name") == package:
            return metadata_values
        raise OssRefError(f"cannot read installed version of {package}; install dependencies first")
    raise OssRefError(f"cannot read installed version of {package}; install dependencies first")


def installed_version(project: Path, package: str) -> str:
    version = installed_metadata(project, package).get("version")
    if isinstance(version, str) and _VERSION.fullmatch(version):
        return version
    raise OssRefError(f"cannot read installed version of {package}; install dependencies first")


def reference_destinations(project: Path, references: tuple[Reference, ...]) -> tuple[Path, ...]:
    destinations: list[Path] = []
    for reference in references:
        destination = (project / reference.relative_path).absolute()
        try:
            _ = destination.parent.resolve().relative_to(project)
        except ValueError as error:
            raise ValidationError(f"{reference.name}: reference path escapes project") from error
        if any(
            destination == existing or destination in existing.parents or existing in destination.parents
            for existing in destinations
        ):
            raise ValidationError(f"{reference.name}: overlapping reference path")
        destinations.append(destination)
    return tuple(destinations)


def resolve_references(manifest: Path) -> tuple[ResolvedReference, ...]:
    project, references = read_manifest(manifest)
    destinations = reference_destinations(project, references)
    resolved: list[ResolvedReference] = []
    for reference, destination in zip(references, destinations, strict=True):
        version = installed_version(project, reference.package)
        ref = reference.ref_template.replace("{version}", version)
        resolved.append(ResolvedReference(reference, version, ref, destination))
    return tuple(resolved)
