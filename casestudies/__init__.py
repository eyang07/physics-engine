"""Case studies: every example an equal, small, declarative file.

Each module names its system, sets, claims and any given candidate, calls
:func:`engine.verify.verify`, and returns an :class:`engine.package.Study`
that :func:`run` writes as a ``verification-result/v1`` package. Case
studies may import ``engine`` and ``systems``, never ``labs``.
"""

from __future__ import annotations

from importlib import import_module
from pathlib import Path

from engine.package import write_study

STUDIES = ("double_integrator", "drone", "controlled_spring", "damped_pendulum", "van_der_pol", "lorenz")
DEFAULT_OUT = Path("data/generated/casestudies")


def load(study_id: str):
    if study_id not in STUDIES:
        raise KeyError(f"unknown case study {study_id!r}; known: {', '.join(STUDIES)}")
    return import_module(f"casestudies.{study_id}")


def run(study_id: str, out: Path = DEFAULT_OUT, **options) -> Path:
    """Run one study and write ``out/<id>/result.json`` and its ``smt/`` files."""

    return write_study(load(study_id).study(**options), Path(out) / study_id)


__all__ = ["DEFAULT_OUT", "STUDIES", "load", "run"]
