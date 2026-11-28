"""Core never depends on labs: no module under ``engine/`` may import ``labs``."""

from __future__ import annotations

import ast
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def _imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            modules.add(node.module)
    return modules


def test_engine_never_imports_labs() -> None:
    engine_files = sorted((REPO_ROOT / "engine").rglob("*.py"))
    assert engine_files, "expected engine sources to scan"
    offenders = [
        f"{path.relative_to(REPO_ROOT)} imports {module}"
        for path in engine_files
        for module in sorted(_imported_modules(path))
        if module == "labs" or module.startswith("labs.")
    ]
    assert offenders == []
