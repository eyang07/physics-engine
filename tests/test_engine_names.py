"""``engine/`` is general: no file under it names a case study or a system.

The drone, the pendulum, Lorenz, Van der Pol and the spring are case studies
(``casestudies/``) or system definitions (``systems/``); the engine must be
usable on a system that appears in none of them.
"""

from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
NAMES = re.compile(r"drone|pendulum|lorenz|van[\s_-]*der[\s_-]*pol|spring", re.IGNORECASE)
# (file, word) pairs that are unavoidable, with the reason.
ALLOW: dict[tuple[str, str], str] = {}


def test_engine_names_no_case_study_or_system() -> None:
    offenders = []
    for path in sorted((REPO_ROOT / "engine").rglob("*.py")):
        relative = str(path.relative_to(REPO_ROOT))
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            for match in NAMES.finditer(line):
                if (relative, match.group(0).lower()) not in ALLOW:
                    offenders.append(f"{relative}:{number}: {line.strip()}")
    assert offenders == []
