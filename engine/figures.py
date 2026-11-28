"""Figure data for a 2-D slice of a claim: Python computes, the viewer draws.

A figure is an **illustration, not evidence**: every number in it is a float
rounded to six significant digits, sampled on a grid or integrated
numerically, and nothing in it enters a standing. Exact evidence (sample
points of a counterexample trace) is carried as rational strings beside the
float arcs drawn between them.

A :class:`Slice` names two axis symbols with ranges and embeds every state
coordinate as an expression in them (identity for a state coordinate,
``sin(theta)`` for a recast sine, a constant for a coordinate held fixed).
:func:`figure` evaluates named scalar fields and an optional vector field on
the grid; :func:`level_curves` (marching squares) and :func:`polygon` (a 2-D
polytope from linear inequalities) produce curves; :func:`trajectory`
integrates sample motions (labelled ``measured``); :func:`trace_curves` turns
a sampled-loop counterexample into exact sample points plus densely sampled
arcs of the exact flow between them.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from itertools import combinations
from typing import Any, Mapping, Sequence

import numpy as np
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem

Axis = tuple[sp.Symbol, float, float]


def _round(value: float) -> float | None:
    return None if not np.isfinite(value) else float(f"{float(value):.6g}")


def _rounded(array: np.ndarray) -> list:
    return [[_round(v) for v in row] for row in np.atleast_2d(array)]


@dataclass(frozen=True)
class Slice:
    axes: tuple[Axis, Axis]
    embed: Mapping[sp.Symbol, sp.Basic] = field(default_factory=dict)
    resolution: int = 41

    def grid(self) -> tuple[np.ndarray, np.ndarray]:
        (_, x0, x1), (_, y0, y1) = self.axes
        return np.meshgrid(np.linspace(x0, x1, self.resolution), np.linspace(y0, y1, self.resolution))

    def evaluate(self, expression: sp.Basic) -> np.ndarray:
        """``expression`` (in state or axis symbols) on the grid, rows along y."""

        a, b = self.axes[0][0], self.axes[1][0]
        expr = sp.sympify(expression).xreplace(dict(self.embed))
        if isinstance(expr, sp.logic.boolalg.Boolean):
            expr = sp.Piecewise((1, expr), (0, True))
        X, Y = self.grid()
        compiled = sp.lambdify((a, b), expr, modules="numpy")
        with np.errstate(all="ignore"):
            try:
                values = compiled(X, Y)
            except (TypeError, ValueError):  # e.g. a Piecewise numpy cannot vectorise
                scalar = sp.lambdify((a, b), expr, modules="math")
                values = np.vectorize(lambda x, y: float(scalar(x, y)))(X, Y)
        return np.broadcast_to(np.asarray(values, dtype=float), X.shape)

    def to_dict(self) -> dict[str, Any]:
        return {
            "axes": [{"name": s.name, "range": [_round(lo), _round(hi)]} for s, lo, hi in self.axes],
            "embedding": {s.name: str(e) for s, e in self.embed.items()},
            "resolution": self.resolution,
        }


def level_curves(view: Slice, expression: sp.Basic, level: float = 0.0) -> list[list[list[float]]]:
    """Polylines of ``expression = level`` on the grid (marching squares)."""

    values = view.evaluate(expression) - float(level)
    X, Y = view.grid()
    segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
    n = view.resolution
    for i in range(n - 1):
        for j in range(n - 1):
            corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
            points = []
            for (p, q), (r, s) in zip(corners, corners[1:] + corners[:1]):
                u, v = values[p, q], values[r, s]
                if np.isfinite(u) and np.isfinite(v) and (u < 0) != (v < 0):
                    t = u / (u - v)
                    points.append((X[p, q] + t * (X[r, s] - X[p, q]), Y[p, q] + t * (Y[r, s] - Y[p, q])))
            segments += [(points[k], points[k + 1]) for k in range(0, len(points) - 1, 2)]
    return _chain(segments)


def _chain(segments) -> list[list[list[float]]]:
    key = lambda p: (round(p[0], 9), round(p[1], 9))  # noqa: E731
    lines: list[list[tuple[float, float]]] = []
    for a, b in segments:
        for line in lines:
            if key(line[-1]) == key(a):
                line.append(b)
                break
            if key(line[0]) == key(b):
                line.insert(0, a)
                break
        else:
            lines.append([a, b])
    return [[[_round(x), _round(y)] for x, y in line] for line in lines]


def _halfplanes(formula: sp.Basic) -> list[sp.Expr]:
    """``formula`` as ``AND_k e_k <= 0`` (strictness dropped: an outline only)."""

    if isinstance(formula, sp.And):
        return [h for arg in formula.args for h in _halfplanes(arg)]
    if isinstance(formula, (sp.Le, sp.Lt, sp.Ge, sp.Gt)):
        lhs = formula.lhs - formula.rhs if isinstance(formula, (sp.Le, sp.Lt)) else formula.rhs - formula.lhs
        if isinstance(lhs, sp.Add) and any(isinstance(t, sp.Max) for t in lhs.args):
            m = next(t for t in lhs.args if isinstance(t, sp.Max))
            return [h for arg in m.args for h in _halfplanes(sp.Le(arg + lhs - m, 0))]
        if isinstance(lhs, sp.Max):
            return [h for arg in lhs.args for h in _halfplanes(sp.Le(arg, 0))]
        absolute = [t for t in sp.Add.make_args(lhs) if isinstance(t, sp.Abs)]
        if absolute:
            rest = lhs - absolute[0]
            return _halfplanes(sp.Le(absolute[0].args[0] + rest, 0)) + _halfplanes(sp.Le(-absolute[0].args[0] + rest, 0))
        return [sp.expand(lhs)]
    raise ValueError(f"cannot outline {formula}: not a conjunction of linear inequalities")


def polygon(view: Slice, formula: sp.Basic) -> list[list[float]]:
    """Vertices (closed polyline) of a 2-D polytope given by linear inequalities."""

    a, b = view.axes[0][0], view.axes[1][0]
    planes = [sp.Poly(h.xreplace(dict(view.embed)), a, b) for h in _halfplanes(formula)]
    rows = [(float(p.coeff_monomial(a)), float(p.coeff_monomial(b)), float(p.coeff_monomial(1))) for p in planes]
    vertices = []
    for (p, q, r), (s, t, u) in combinations(rows, 2):
        det = p * t - q * s
        if abs(det) > 1e-12:
            x, y = (-r * t + q * u) / det, (-p * u + r * s) / det
            if all(c * x + d * y + e <= 1e-9 for c, d, e in rows):
                vertices.append((x, y))
    if not vertices:
        return []
    centre = np.mean(vertices, axis=0)
    unique = sorted({(round(x, 9), round(y, 9)) for x, y in vertices}, key=lambda v: np.arctan2(v[1] - centre[1], v[0] - centre[0]))
    return [[_round(x), _round(y)] for x, y in unique + unique[:1]]


def trajectory(
    system: FirstOrderSystem,
    start: Mapping[sp.Symbol, float],
    view: Slice,
    *,
    horizon: float,
    step: float = 1e-2,
    every: int = 5,
) -> dict[str, Any]:
    """A fixed-step RK4 motion from ``start``, projected on the slice axes (measured)."""

    rhs = sp.lambdify(system.state, list(system.rhs), modules="numpy")
    x = np.array([float(start[s]) for s in system.state])
    axes = [system.state.index(view.axes[k][0]) for k in range(2)]
    points = [x[axes]]
    for k in range(int(round(horizon / step))):
        k1 = np.array(rhs(*x), dtype=float)
        k2 = np.array(rhs(*(x + step / 2 * k1)), dtype=float)
        k3 = np.array(rhs(*(x + step / 2 * k2)), dtype=float)
        k4 = np.array(rhs(*(x + step * k3)), dtype=float)
        x = x + step / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
        if not np.all(np.isfinite(x)):
            break
        if (k + 1) % every == 0:
            points.append(x[axes])
    return {"label": "measured", "start": {s.name: _round(v) for s, v in start.items()}, "points": _rounded(np.array(points))}


def trace_curves(loop, samples: Sequence[Sequence[sp.Rational]], disturbances=(), *, exit_tau=None, view: Slice, density: int = 16) -> dict[str, Any]:
    """Exact sample points of a sampled-loop counterexample and the exact flow arcs between them.

    ``samples`` are the trace's states; ``disturbances`` one vector per interval
    (and one more for the exit interval when ``exit_tau`` is given, which then
    draws the last interval only up to the exit time). A counterexample leaves
    the safe set at its last sample (``exit_tau`` None) or at ``exit_tau`` in
    the interval after its last sample; ``exit`` records which, with the exact
    exit state, so the viewer never has to infer it.
    """

    axes = [loop.state.index(view.axes[k][0]) for k in range(2)]
    ws = [d.symbol for d in loop.disturbances]
    arcs = []
    intervals = [(j, loop.dt) for j in range(len(samples) - 1)]
    if exit_tau is not None:
        intervals.append((len(samples) - 1, sp.Rational(exit_tau)))
    exit_state = None
    for j, end in intervals:
        state = dict(zip(loop.state, samples[j]))
        w = dict(zip(ws, disturbances[j] if ws else ()))
        arc = [loop.exact_flow(state, w, end * sp.Rational(k, density)) for k in range(density + 1)]
        arcs.append([[_round(float(p[loop.state[i]])) for i in axes] for p in arc])
        exit_state = arc[-1]
    held = [[str(sp.Rational(x)) for x in d] for d in disturbances] if ws else []
    if exit_tau is None:
        exit_record = {"at": "sample", "index": len(samples) - 1}
    else:
        exit_record = {
            "at": "between", "interval": len(samples) - 1, "tau": str(exit_tau),
            "state": [str(exit_state[s]) for s in loop.state],
            "point": [_round(float(exit_state[loop.state[i]])) for i in axes],
        }
    return {
        "label": "counterexample",
        "stateNames": [s.name for s in loop.state],
        "disturbanceNames": [w.name for w in ws],
        "disturbances": held,
        "samples": [[str(v) for v in s] for s in samples],
        "sampleAxes": [[_round(float(s[i])) for i in axes] for s in samples],
        "arcs": arcs,
        "exitTau": None if exit_tau is None else str(exit_tau),
        "exit": exit_record,
    }


def sampled_run(loop, start: Mapping[sp.Symbol, sp.Rational], view: Slice, *, steps: int, density: int = 8) -> dict[str, Any]:
    """An exact undisturbed run of a sampled loop (samples and flow arcs), labelled ``simulated``."""

    state = {s: sp.Rational(start[s]) for s in loop.state}
    w = {d.symbol: sp.Integer(0) for d in loop.disturbances}
    samples = [tuple(state[s] for s in loop.state)]
    for _ in range(steps):
        state = loop.exact_step(state, w)
        samples.append(tuple(state[s] for s in loop.state))
    run = trace_curves(loop, samples, [tuple(w.values())] * steps, view=view, density=density)
    keep = ("samples", "sampleAxes", "arcs", "exitTau")
    return {"label": "simulated", **{k: run[k] for k in keep}}


def figure(
    view: Slice,
    *,
    fields: Mapping[str, sp.Basic] = {},
    vector: tuple[sp.Basic, sp.Basic] | None = None,
    curves: Sequence[Mapping[str, Any]] = (),
    trajectories: Sequence[Mapping[str, Any]] = (),
    traces: Sequence[Mapping[str, Any]] = (),
) -> dict[str, Any]:
    """The figure block of one claim; see ``docs/verification-result.md``."""

    payload: dict[str, Any] = {
        "note": "illustration only: floats, grids and numerical integration; not evidence",
        **view.to_dict(),
        "fields": {name: _rounded(view.evaluate(expr)) for name, expr in fields.items()},
        # "indicator": 1 inside a set, 0 outside; "scalar": a function's values.
        "fieldKinds": {
            name: "indicator" if isinstance(sp.sympify(expr), sp.logic.boolalg.Boolean) else "scalar"
            for name, expr in fields.items()
        },
        "curves": [dict(c) for c in curves],
        "trajectories": [dict(t) for t in trajectories],
        "traces": [dict(t) for t in traces],
    }
    if vector is not None:
        payload["vectorField"] = [_rounded(view.evaluate(component)) for component in vector]
    return payload


def curve(label: str, points: list, kind: str = "level-set") -> dict[str, Any]:
    return {"label": label, "kind": kind, "polylines": points if kind != "polygon" else [points]}


__all__ = ["Slice", "curve", "figure", "level_curves", "polygon", "sampled_run", "trace_curves", "trajectory"]
