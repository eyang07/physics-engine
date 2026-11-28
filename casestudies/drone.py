"""3-D point-mass drone under the per-axis guard-band law: one test case among the others.

The plant ``q'' = u - g e3`` (``systems/drone_point_mass.py``) is sampled with
the input held; the geofence is ``[-1, 1]^2 x [0, 2]``. Claims: the vertical
axis is safe at all times; the 3-D geofence follows by composition of the
decoupled axes; under a bounded wind ``|w| <= 1/2`` held over each interval,
both the horizontal and the vertical axis are refuted with replayed traces;
and the planar loop does not keep out of a central obstacle (replayed trace).
No new controller is designed here.
"""

from __future__ import annotations

import sympy as sp

from engine.figures import Slice, curve, figure, level_curves, polygon, trace_curves
from engine.package import Study, describe_system
from engine.sampled import exact_rational, exact_zoh, sampled_loop
from engine.smt.transition import Disturbance
from engine.verify import BoundedSafety, Composition, SampledSafety, verify
from systems import drone_point_mass as drone

ID = "drone"
TITLE = "Drone point mass: per-axis geofence, wind and keep-out"
R = sp.Rational
DT = R(1, 4)
PARAMS = drone.DroneParams(timestep=float(DT))
q1, q2, q3, v1, v2, v3 = drone.DRONE_STATE
U = drone.DRONE_CONTROLS


def box(x, v, lo, hi, speed):
    return sp.Max(lo - x, x - hi, sp.Abs(v) - speed) <= 0


def axis_loop(axis: int, wind: drone.DisturbanceSpec | None = None):
    plant = drone.vertical_axis_plant(PARAMS, wind) if axis == 3 else drone.horizontal_axis_plant(PARAMS, wind, axis=axis)
    (u,) = plant.controls
    bounds = () if wind is None else (Disturbance(plant.disturbances[0], -exact_rational(wind.bound), exact_rational(wind.bound)),)
    return sampled_loop(exact_zoh(plant, DT), {u: drone.guard_band_control_law(PARAMS)[u]}, bounds, name=f"axis-{axis}")


def plane_loop():
    return sampled_loop(exact_zoh(drone.horizontal_plane_plant(PARAMS), DT), drone.horizontal_plane_control_law(PARAMS))


SAFE = {1: sp.Max(-q1 - 1, q1 - 1) <= 0, 2: sp.Max(-q2 - 1, q2 - 1) <= 0, 3: sp.Max(-q3, q3 - 2) <= 0}
INITIAL = {1: box(q1, v1, -R(3, 4), R(3, 4), R(1, 4)), 2: box(q2, v2, -R(3, 4), R(3, 4), R(1, 4)),
           3: box(q3, v3, R(1, 4), R(7, 4), R(1, 4))}
ROBUST_INITIAL = {1: box(q1, v1, -R(3, 4), R(3, 4), R(1, 16)), 3: box(q3, v3, R(1, 4), R(7, 4), R(1, 16))}
RHO, STANDOFF = R(1, 4), R(1, 2)  # obstacle and standoff radii (drone.DEFAULT_OBSTACLE)
OUTSIDE = q1**2 + q2**2 >= RHO**2
STANDOFF_START = sp.And(q1**2 + q2**2 >= STANDOFF**2, *(sp.And(-R(3, 4) <= x, x <= R(3, 4)) for x in (q1, q2)),
                        sp.Abs(v1) <= R(1, 4), sp.Abs(v2) <= R(1, 4))


def claims(vertical_invariant=None):
    zoh = exact_zoh(drone.point_mass_plant(PARAMS), DT)
    groups = ((q1, v1), (q2, v2), (q3, v3))
    return {
        "vertical": SampledSafety("vertical-dt-1-4", axis_loop(3), INITIAL[3], SAFE[3]),
        "geofence": lambda K3: Composition(
            "geofence-3d", zoh, drone.guard_band_control_law(PARAMS), groups, tuple((u,) for u in U),
            tuple(SampledSafety(f"axis-{a}", axis_loop(a), INITIAL[a], SAFE[a], invariant=K3 if a == 3 else None)
                  for a in (1, 2, 3))),
        "wind-horizontal": SampledSafety("wind-horizontal", axis_loop(1, drone.DEFAULT_DISTURBANCE),
                                         ROBUST_INITIAL[1], SAFE[1], inference={"max_iterations": 40}),
        "wind-vertical": SampledSafety("wind-vertical", axis_loop(3, drone.DEFAULT_DISTURBANCE),
                                       ROBUST_INITIAL[3], SAFE[3], inference={"max_iterations": 40}),
        "keep-out": BoundedSafety("keep-out", plane_loop().closed_map(), STANDOFF_START, OUTSIDE, steps=6),
    }


def _axis_figure(result, axis, loop):
    x, v = loop.state
    view = Slice(((x, -1.25, 1.25), (v, -0.6, 0.6)) if axis != 3 else ((x, -0.25, 2.25), (v, -0.6, 0.6)))
    curves = [curve("initial", polygon(view, INITIAL[axis] if loop.disturbances == () else ROBUST_INITIAL[axis]), "polygon")]
    if result.invariant is not None:
        curves.append(curve("invariant", polygon(view, result.invariant), "polygon"))
    traces, ce = [], result.counterexample or {}
    if ce.get("kind", "").endswith("-trace"):
        samples = [[R(s) for s in st] for st in ce["states"]]
        w = [[R(s) for s in d] for d in ce["disturbances"]]
        tau = ce.get("tau")
        if tau is not None:
            w.append([R(s) for s in ce["exitDisturbance"]])
        traces.append(trace_curves(loop, samples, w, exit_tau=None if tau is None else R(tau), view=view))
    return figure(view, fields={"safe": SAFE[axis]}, curves=curves, traces=traces)


def _keepout_figure(result):
    loop = plane_loop()
    view = Slice(((q1, -1, 1), (q2, -1, 1)), embed={v1: 0, v2: 0})
    samples = [[R(s) for s in st] for st in result.counterexample["states"]]
    curves = [curve("obstacle", level_curves(view, q1**2 + q2**2, float(RHO**2))),
              curve("standoff", level_curves(view, q1**2 + q2**2, float(STANDOFF**2)))]
    return figure(view, fields={"outside": OUTSIDE}, curves=curves, traces=[trace_curves(loop, samples, view=view)])


def study(**_options) -> Study:
    built = claims()
    vertical = verify(built["vertical"])
    results = (vertical, verify(built["geofence"](vertical.invariant)),
               verify(built["wind-horizontal"]), verify(built["wind-vertical"]), verify(built["keep-out"]))
    figures = {vertical.id: _axis_figure(vertical, 3, axis_loop(3)),
               results[2].id: _axis_figure(results[2], 1, axis_loop(1, drone.DEFAULT_DISTURBANCE)),
               results[3].id: _axis_figure(results[3], 3, axis_loop(3, drone.DEFAULT_DISTURBANCE)),
               results[4].id: _keepout_figure(results[4])}
    system = describe_system(sampled_loop(exact_zoh(drone.point_mass_plant(PARAMS), DT), drone.guard_band_control_law(PARAMS)), kind="sampled-loop",
                             parameters={"dt": DT, "g": 1, "band": R(1, 4), "wind": R(1, 2)},
                             description="q'' = u - g e3, exact zero-order hold, guard-band law per axis")
    return Study(ID, TITLE, system, results, figures, summary=" ".join(__doc__.split("\n\n")[1].split()))
