"""1-D point mass ``q'' = u`` under a sampled guard-band law, fenced in ``[-1, 1]``.

The law pushes inward only near a wall while moving out, and coasts
otherwise; the input is held between samples. Claims: an inferred invariant
keeps the motion safe between samples at ``dt = 1/4``; the ``dt`` envelope;
and an explicit set that is inductive at the samples of ``dt = 1/8`` yet
unsafe between them (sample-only checking would accept it).
"""

from __future__ import annotations

import sympy as sp

from engine.dynamics import Box, ControlledFirstOrderSystem
from engine.figures import Slice, curve, figure, polygon, sampled_run, trace_curves
from engine.package import Study, describe_system
from engine.sampled import exact_zoh, sampled_loop
from engine.verify import Envelope, Invariance, SampledSafety, verify

ID = "double_integrator"
TITLE = "Double integrator: guard-band geofence, between samples"
R = sp.Rational
q, v, u = sp.symbols("q1 v1 u1", real=True)
BAND = R(1, 4)
LAW = sp.Piecewise((1, sp.And(q <= -1 + BAND, v < 0)), (-1, sp.And(q >= 1 - BAND, v > 0)), (0, True))
PLANT = ControlledFirstOrderSystem(state=(q, v), controls=(u,), rhs=(v, u), control_bounds=Box((-1.0,), (1.0,)))
SAFE = sp.Max(-q - 1, q - 1) <= 0
INITIAL = sp.Max(-q - R(3, 4), q - R(3, 4), sp.Abs(v) - R(1, 4)) <= 0
DT = R(1, 4)


def loop(dt: sp.Rational):
    return sampled_loop(exact_zoh(PLANT, dt), {u: LAW}, name="double-integrator")


def explicit_k() -> sp.Basic:
    """Inductive at the samples of ``dt = 1/8``, but the motion leaves ``[-1, 1]`` in between."""

    return sp.And(
        q + v / 4 <= R(33, 32), -R(1, 4) <= v, v <= R(1, 4), q <= 1,
        q + v / 8 <= R(129, 128), 4 * q + v > -R(113, 32), 16 * q + 2 * v >= -R(29, 2),
    )


def claims():
    K = explicit_k()
    return (
        SampledSafety("safety-dt-1-4", loop(DT), INITIAL, SAFE),
        Envelope("dt-envelope", "dt", loop, INITIAL, SAFE, values=(R(1, 8),), bracket=(DT, R(3, 4), 2)),
        Invariance("explicit-k-samples-dt-1-8", loop(R(1, 8)).closed_map(), INITIAL, SAFE, invariant=K),
        SampledSafety("explicit-k-between-dt-1-8", loop(R(1, 8)), INITIAL, SAFE, invariant=K),
    )


VIEW = Slice(((q, -1.25, 1.25), (v, -0.6, 0.6)))


def _sets(*extra):
    return [curve("safe", polygon(VIEW, sp.And(-1 <= q, q <= 1, -0.6 <= v, v <= 0.6)), "polygon"),
            curve("initial", polygon(VIEW, INITIAL), "polygon"), *extra]


def _figure(result, dt):
    curves = _sets()
    if result.invariant is not None:
        try:
            curves.append(curve("invariant", polygon(VIEW, result.invariant), "polygon"))
        except ValueError:  # not a conjunction of half-planes: the membership field still shows it
            pass
    traces = []
    ce = result.counterexample or {}
    if ce.get("kind", "").endswith("-trace"):
        samples = [[R(x) for x in s] for s in ce["states"]]
        if "tau" in ce:
            w = [[R(x) for x in d] for d in ce["disturbances"]] + [[R(x) for x in ce["exitDisturbance"]]]
            traces.append(trace_curves(loop(dt), samples, w, exit_tau=R(ce["tau"]), view=VIEW))
        else:
            traces.append(trace_curves(loop(dt), samples, view=VIEW))
    for point in ce.get("points", ()):
        state = (R(point["state"]["q1"]), R(point["state"]["v1"]))
        traces.append(trace_curves(loop(dt), [state], [()], exit_tau=R(point["tau"]), view=VIEW))
    fields = {"safe": SAFE} if result.invariant is None else {"safe": SAFE, "invariant": result.invariant}
    runs = [sampled_run(loop(dt), {q: R(1, 2), v: R(1, 4)}, VIEW, steps=24)]
    return figure(VIEW, fields=fields, vector=(v, LAW), curves=curves, trajectories=runs, traces=traces)


def study(**_options) -> Study:
    results = tuple(verify(c) for c in claims())
    safety, envelope, samples, between = results
    figures = {safety.id: _figure(safety, DT), between.id: _figure(between, R(1, 8))}
    figures.update({p.id: _figure(p, R(p.id.rsplit(":", 1)[1].replace("-", "/"))) for p in envelope.parts})
    return Study(
        ID, TITLE,
        describe_system(loop(DT), kind="sampled-loop", parameters={"dt": DT, "band": BAND, "thrust": 1},
                        description="exact zero-order hold of q'' = u; guard-band law held over each sample"),
        results, figures, summary=__doc__.split("\n\n")[1].replace("\n", " "),
    )
