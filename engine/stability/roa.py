"""The largest certified sublevel set, by exact rational bisection on the level.

:func:`bisect_level` takes a function ``level -> ConditionSet`` (for instance
:func:`engine.properties.lyapunov.region_of_attraction_conditions` with every
argument but the level fixed) and a bracket ``[lower, upper]``. Each probe is
decided on every requested solver; a level is *certified* when its claim
standing is ``closed`` or ``closed-by-both`` (which includes non-vacuity).
The bracket is narrowed at exact midpoints (no floats), so every probe level
is a rational with a power-of-two denominator over the bracket. Certification
need not be monotone in the level; the result reports the best certified
probe (largest for a region of attraction, smallest with ``seek="smallest"``
for an invariant outer bound such as an absorbing ellipsoid), the final bracket
and every probe.

:func:`measured_attraction_level` is a **measured** estimate, never a
certificate: it integrates sample initial states numerically and reports the
smallest ``V`` among samples that do not reach the equilibrium. A sublevel set
below that value contains no sampled failure. It is evidence to compare the
certified level against, with sampling and integration error.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Mapping, Sequence

import numpy as np
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.properties.continuous import ConditionSet
from engine.smt.solvers import SOLVERS
from engine.smt.standing import STANDING_CLOSED, STANDING_CLOSED_BY_BOTH
from engine.smt.transition import DecidedConditions

CERTIFIED = (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH)
MEASURED = "measured"
LARGEST = "largest"
SMALLEST = "smallest"


@dataclass(frozen=True)
class LevelProbe:
    level: sp.Rational
    standing: str
    conditions: tuple[tuple[str, str], ...]
    decided: DecidedConditions

    @property
    def certified(self) -> bool:
        return self.standing in CERTIFIED

    def to_dict(self) -> dict:
        return {
            "level": str(self.level),
            "standing": self.standing,
            "conditions": dict(self.conditions),
        }


@dataclass(frozen=True)
class LevelSearch:
    """``certified`` is the best certified probe (``None`` if none was);
    the certified end of ``bracket`` is certified, the other end is not."""

    certified: sp.Rational | None
    bracket: tuple[sp.Rational, sp.Rational]
    probes: tuple[LevelProbe, ...]

    def to_dict(self) -> dict:
        return {
            "certifiedLevel": None if self.certified is None else str(self.certified),
            "bracket": [str(b) for b in self.bracket],
            "probes": [p.to_dict() for p in self.probes],
        }


def _probe(conditions_at, level, solvers, rlimits) -> LevelProbe:
    decided = conditions_at(level).decide(solvers=solvers, rlimits=rlimits)
    return LevelProbe(
        level=level,
        standing=decided.standing.standing,
        conditions=tuple((c.query_id, c.standing) for c in decided.standing.conditions),
        decided=decided,
    )


def bisect_level(
    conditions_at: Callable[[sp.Rational], ConditionSet],
    lower: object,
    upper: object,
    *,
    iterations: int,
    seek: str = LARGEST,
    solvers: Sequence[str] = SOLVERS,
    rlimits: Mapping[str, int] | None = None,
) -> LevelSearch:
    """Bisect ``[lower, upper]``: probe both ends, then ``iterations`` midpoints.

    ``seek="largest"`` (a region of attraction: smaller levels are easier)
    expects ``lower`` certified and ``upper`` not; ``seek="smallest"`` (an
    invariant outer bound: larger levels are easier) the reverse. If the easy
    end is not certified the search reports no level; if the hard end is, it
    reports that end.
    """

    lo, hi = sp.Rational(lower), sp.Rational(upper)
    if not 0 < lo < hi:
        raise ValueError("the bracket must satisfy 0 < lower < upper")
    if iterations < 0:
        raise ValueError("iterations must be non-negative")
    if seek not in (LARGEST, SMALLEST):
        raise ValueError(f"seek must be {LARGEST!r} or {SMALLEST!r}")
    easy, hard = (lo, hi) if seek == LARGEST else (hi, lo)
    probes = [_probe(conditions_at, hard, solvers, rlimits)]
    if probes[0].certified:
        return LevelSearch(hard, (hard, hard), tuple(probes))
    probes.append(_probe(conditions_at, easy, solvers, rlimits))
    if not probes[-1].certified:
        return LevelSearch(None, (lo, hi), tuple(probes))
    for _ in range(iterations):
        mid = (lo + hi) / 2
        probe = _probe(conditions_at, mid, solvers, rlimits)
        probes.append(probe)
        if probe.certified == (seek == LARGEST):
            lo = mid
        else:
            hi = mid
    levels = [p.level for p in probes if p.certified]
    best = max(levels) if seek == LARGEST else min(levels)
    return LevelSearch(best, (lo, hi), tuple(probes))


@dataclass(frozen=True)
class MeasuredLevel:
    """Smallest ``V`` over samples that failed to reach ``x*`` (``inf`` if none)."""

    level: float
    samples: int
    failures: int
    horizon: float
    tolerance: float
    label: str = MEASURED

    def to_dict(self) -> dict:
        return {
            "label": self.label,
            "level": None if not np.isfinite(self.level) else self.level,
            "samples": self.samples,
            "failures": self.failures,
            "horizon": self.horizon,
            "tolerance": self.tolerance,
        }


def _vectorised(system: FirstOrderSystem):
    compiled = sp.lambdify(system.state, list(system.rhs), modules="numpy")

    def field(points: np.ndarray) -> np.ndarray:
        values = compiled(*points.T)
        return np.stack([np.broadcast_to(np.asarray(v, dtype=float), points.shape[:1]) for v in values], axis=1)

    return field


def measured_attraction_level(
    system: FirstOrderSystem,
    function: sp.Basic,
    equilibrium: Mapping[sp.Symbol, object],
    samples: np.ndarray,
    *,
    horizon: float,
    step: float = 1e-2,
    tolerance: float = 1e-3,
    escape: float = 1e3,
) -> MeasuredLevel:
    """Integrate every sample with fixed-step RK4 and report the smallest ``V``
    among samples farther than ``tolerance`` from ``x*`` at ``horizon``
    (or that left the ball of radius ``escape``). Measured, not certified."""

    samples = np.asarray(samples, dtype=float)
    target = np.array([float(sp.sympify(equilibrium[x])) for x in system.state])
    field = _vectorised(system)
    state = samples.copy()
    escaped = np.zeros(len(state), dtype=bool)
    with np.errstate(over="ignore", invalid="ignore"):
        for _ in range(int(round(horizon / step))):
            live = ~escaped
            x = state[live]
            k1 = field(x)
            k2 = field(x + step / 2 * k1)
            k3 = field(x + step / 2 * k2)
            k4 = field(x + step * k3)
            state[live] = x + step / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
            escaped |= ~np.all(np.isfinite(state), axis=1) | (np.linalg.norm(state, axis=1) > escape)
    distance = np.linalg.norm(np.where(escaped[:, None], np.inf, state - target), axis=1)
    failed = escaped | (distance > tolerance)
    values = sp.lambdify(system.state, sp.sympify(function), modules="numpy")(*samples.T)
    values = np.broadcast_to(np.asarray(values, dtype=float), (len(samples),))
    level = float(values[failed].min()) if failed.any() else float("inf")
    return MeasuredLevel(level, len(samples), int(failed.sum()), horizon, tolerance)


__all__ = [
    "CERTIFIED",
    "LevelProbe",
    "LevelSearch",
    "LARGEST",
    "MEASURED",
    "SMALLEST",
    "MeasuredLevel",
    "bisect_level",
    "measured_attraction_level",
]
