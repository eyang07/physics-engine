"""Continuous-time worked systems: claims, level searches and v4 claim records.

Each builder returns the conditions of one claim (``ConditionSet``); the
``*_search`` functions bisect the level; :func:`continuous_claims` decides a
representative set on Z3 and cvc5 and returns v4 ``ClaimRecords`` for the
case-study packaging. Parameters are exact rationals throughout.

- Controlled spring (``m = k = 1``, ``c = 2/5``, ``u = -x - 13/5 v``): global
  asymptotic stability with ``V`` from the exact Lyapunov equation (``Q = I``).
- Damped pendulum from its Lagrangian (``m = ell = g = 1``, Rayleigh
  ``R = b theta_dot^2 / 2``, ``b = 1/2``): energy candidate, recast to
  ``(sin, cos, theta_dot)``, LaSalle form; the separatrix level is ``2``.
- Reversed Van der Pol: ``V = 3/2 x^2 - x y + y^2`` (Lyapunov equation,
  ``Q = I``), strict-form region of attraction on ``D = [-3, 3]^2``.
- Lorenz (``sigma = 10, rho = 28, beta = 8/3``): the ellipsoid
  ``rho x^2 + sigma y^2 + sigma (z - 2 rho)^2 <= C`` by the strict barrier.
- Conserved quantities: undamped pendulum energy on the recast circle, and the
  Noether charge of rotations for the isotropic oscillator.
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import sympy as sp

from engine.dynamics.first_order import FirstOrderSystem
from engine.mechanics.lagrangian import LagrangianSystem
from engine.mechanics.symmetries import InfinitesimalSymmetry, noether_charge
from engine.properties.barrier import exponential_barrier_conditions, strict_barrier_conditions
from engine.properties.conserved import conserved_conditions
from engine.properties.continuous import ConditionSet, StateDomain
from engine.properties.lyapunov import (
    global_stability_conditions,
    lasalle_conditions,
    region_of_attraction_conditions,
)
from engine.smt.recast import RecastSystem, recast_system
from engine.stability.energy import lagrangian_energy_candidate
from engine.stability.linear import quadratic_lyapunov
from engine.stability.roa import SMALLEST, LevelSearch, MeasuredLevel, bisect_level, measured_attraction_level
from engine.stability.synthesis import SynthesisResult, monomial_template, synthesize_region_lyapunov
from labs.legacy.verification.smt_obligations import ClaimRecords, claim_records
from systems.controlled_spring import build_system as build_spring
from systems.lorenz_attractor import build_system as build_lorenz
from systems.pendulum import build_system as build_pendulum
from systems.reversed_van_der_pol import build_system as build_van_der_pol

_R = sp.Rational
PENDULUM_DAMPING = _R(1, 2)
PENDULUM_SEPARATRIX = _R(2)  # 2 m g ell
PENDULUM_SPEED_BOUND = _R(3)  # |theta_dot| <= 3: V >= 9/2 on that boundary
VDP_BOX = _R(3)
LORENZ = {"sigma": _R(10), "rho": _R(28), "beta": _R(8, 3)}


def spring_closed_loop() -> FirstOrderSystem:
    spring = build_spring(mass=sp.Integer(1), stiffness=sp.Integer(1), damping=_R(2, 5))
    x, v = spring.state
    (u,) = spring.controls
    return spring.closed_loop({u: -x - _R(13, 5) * v})


def spring_global_stability() -> ConditionSet:
    system = spring_closed_loop()
    origin = {s: 0 for s in system.state}
    candidate = quadratic_lyapunov(system, origin)
    return global_stability_conditions(system, candidate.function, origin, prefix="spring-gas")


def damped_pendulum(damping: sp.Rational = PENDULUM_DAMPING):
    """``(recast system, recast V, recast x*, domain)`` for the damped pendulum."""

    lagrangian = build_pendulum(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))
    (theta,), (theta_dot,) = lagrangian.q, lagrangian.qdot
    candidate = lagrangian_energy_candidate(
        lagrangian, {theta: 0, theta_dot: 0}, dissipation=damping * theta_dot**2 / 2
    )
    recast = recast_system(candidate.system, [theta])
    point = recast.point({theta: 0, theta_dot: 0})
    domain = StateDomain.box(
        {theta_dot: (-PENDULUM_SPEED_BOUND, PENDULUM_SPEED_BOUND)}, circles=recast.circles
    )
    return recast, recast.expression(candidate.function), point, domain


def pendulum_lasalle(level: object, prefix: str = "pendulum-lasalle") -> ConditionSet:
    recast, V, point, domain = damped_pendulum()
    return lasalle_conditions(recast.system, V, point, domain, level, order=2, prefix=prefix)


def pendulum_search(iterations: int = 8) -> LevelSearch:
    return bisect_level(pendulum_lasalle, 1, 4, iterations=iterations)


def pendulum_measured(points_per_axis: int = 41) -> MeasuredLevel:
    """Measured: the grid includes the upright saddle ``theta = pi, theta_dot = 0``."""

    recast, V, point, _ = damped_pendulum()
    theta = np.linspace(-np.pi, np.pi, points_per_axis)
    speed = np.linspace(-3.0, 3.0, points_per_axis)
    samples = np.array([(np.sin(t), np.cos(t), w) for t in theta for w in speed])
    samples[np.isclose(np.abs(samples[:, 0]), 0, atol=1e-12) & (samples[:, 1] < 0), 0] = 0.0
    return measured_attraction_level(recast.system, V, point, samples, horizon=60.0, step=1e-2)


def van_der_pol():
    system = build_van_der_pol(1)
    x, y = system.state
    origin = {x: 0, y: 0}
    domain = StateDomain.box({x: (-VDP_BOX, VDP_BOX), y: (-VDP_BOX, VDP_BOX)})
    return system, quadratic_lyapunov(system, origin).function, origin, domain


def van_der_pol_roa(
    level: object, function: sp.Basic | None = None, prefix: str = "vdp-roa"
) -> ConditionSet:
    system, V, origin, domain = van_der_pol()
    return region_of_attraction_conditions(
        system, V if function is None else function, origin, domain, level, prefix=prefix
    )


def van_der_pol_search(iterations: int = 10) -> LevelSearch:
    return bisect_level(van_der_pol_roa, 1, 4, iterations=iterations)


def van_der_pol_measured(points_per_axis: int = 121) -> MeasuredLevel:
    system, V, origin, _ = van_der_pol()
    axis = np.linspace(-3.0, 3.0, points_per_axis)
    samples = np.array([(a, b) for a in axis for b in axis])
    return measured_attraction_level(system, V, origin, samples, horizon=30.0)


def van_der_pol_synthesis(
    *, degrees: tuple[int, ...] = (2, 4), goal: object = 3, max_iterations: int = 25
) -> SynthesisResult:
    """CEGIS for a larger region: certify ``{V <= 1}`` containing ``{V_quad <= goal}``.

    Targets are the half-integer grid points of ``{V_quad <= goal}`` (inside the
    measured region of attraction for ``goal < 3.85``); the even template suits
    the odd vector field. Whatever the learner proposes, only the ordinary
    strict-form conditions on Z3 and cvc5 can accept it.
    """

    system, V_quad, origin, domain = van_der_pol()
    x, y = system.state
    half = [_R(k, 2) for k in range(-6, 7)]
    grid = [(a, b) for a in half for b in half if (a, b) != (0, 0)]
    targets = [p for p in grid if V_quad.xreplace({x: p[0], y: p[1]}) <= sp.Rational(goal)]
    edge = [p for p in grid if VDP_BOX in (abs(p[0]), abs(p[1]))]
    return synthesize_region_lyapunov(
        system,
        monomial_template((x, y), degrees),
        origin,
        domain,
        targets=targets,
        positivity_samples=grid,
        boundary_samples=edge,
        grid=16,
        max_iterations=max_iterations,
        prefix="vdp-synthesis",
    )


def lorenz():
    system = build_lorenz(**LORENZ)
    x, y, z = system.state
    s, r = LORENZ["sigma"], LORENZ["rho"]
    shape = r * x**2 + s * y**2 + s * (z - 2 * r) ** 2
    return system, shape


def lorenz_barrier(level: object, prefix: str = "lorenz-ellipsoid") -> ConditionSet:
    system, shape = lorenz()
    return strict_barrier_conditions(system, shape - sp.Rational(level), prefix=prefix)


def lorenz_search(iterations: int = 10) -> LevelSearch:
    return bisect_level(lorenz_barrier, 30000, 35000, iterations=iterations, seek=SMALLEST)


def pendulum_energy_conserved() -> ConditionSet:
    lagrangian = build_pendulum(mass=sp.Integer(1), length=sp.Integer(1), gravity=sp.Integer(1))
    recast = recast_system(lagrangian.to_first_order(), list(lagrangian.q))
    energy = recast.expression(lagrangian.energy())
    return conserved_conditions(
        recast.system, energy, circles=recast.circles, prefix="pendulum-energy"
    )


def isotropic_oscillator() -> LagrangianSystem:
    x, y = sp.symbols("x y", real=True)
    xd, yd = sp.symbols("x_dot y_dot", real=True)
    lagrangian = (xd**2 + yd**2) / 2 - (x**2 + y**2) / 2
    return LagrangianSystem(coordinates=(x, y), velocities=(xd, yd), lagrangian=lagrangian)


def rotation_charge() -> tuple[ConditionSet, sp.Expr]:
    """The Noether charge of rotations (angular momentum) is conserved."""

    system = isotropic_oscillator()
    x, y = system.q
    charge = noether_charge(system, InfinitesimalSymmetry.vertical((x, y), (-y, x)))
    return (
        conserved_conditions(system.to_first_order(), charge, prefix="oscillator-rotation-charge"),
        charge,
    )


def linear_momentum_claim() -> ConditionSet:
    """Known false: ``x_dot`` is not conserved for the oscillator."""

    system = isotropic_oscillator()
    return conserved_conditions(
        system.to_first_order(), system.qdot[0], prefix="oscillator-linear-momentum"
    )


def unit_drift_barriers() -> tuple[ConditionSet, ConditionSet]:
    """``B = x^2`` with ``x' = 1``: both barrier forms must be refuted."""

    x = sp.Symbol("x", real=True)
    drift = FirstOrderSystem((x,), (sp.Integer(1),))
    return (
        strict_barrier_conditions(drift, x**2, prefix="drift-strict"),
        exponential_barrier_conditions(drift, x**2, rate=1, margin=_R(1, 4), prefix="drift-exponential"),
    )


def _records(claim_id: str, conditions: ConditionSet, evidence: dict | None = None) -> ClaimRecords:
    return claim_records(
        claim_id,
        statement=conditions.statement,
        reduction=conditions.reduction,
        decided=conditions.decide(),
        evidence={"kind": conditions.kind, "sideConditions": list(conditions.side_conditions), **(evidence or {})},
    )


@lru_cache(maxsize=1)
def continuous_claims() -> tuple[ClaimRecords, ...]:
    """Decide the worked continuous-time claims on Z3 and cvc5 (cached)."""

    pendulum = pendulum_search()
    vdp = van_der_pol_search()
    lorenz_levels = lorenz_search()
    strict, exponential = unit_drift_barriers()
    charge, _ = rotation_charge()
    records = [
        _records("spring-global-stability", spring_global_stability()),
        _records("pendulum-roa", pendulum_lasalle(pendulum.certified), {"search": pendulum.to_dict()}),
        _records("pendulum-roa-separatrix", pendulum_lasalle(PENDULUM_SEPARATRIX, "pendulum-separatrix")),
        _records("vdp-roa", van_der_pol_roa(vdp.certified), {"search": vdp.to_dict()}),
        _records("vdp-roa-level-3", van_der_pol_roa(3, prefix="vdp-roa-3")),
        _records("lorenz-ellipsoid", lorenz_barrier(lorenz_levels.certified), {"search": lorenz_levels.to_dict()}),
        _records("pendulum-energy-conserved", pendulum_energy_conserved()),
        _records("oscillator-rotation-charge", charge),
        _records("oscillator-linear-momentum", linear_momentum_claim()),
        _records("drift-barrier-strict", strict),
        _records("drift-barrier-exponential", exponential),
    ]
    return tuple(records)


__all__ = [
    "continuous_claims",
    "damped_pendulum",
    "linear_momentum_claim",
    "lorenz_barrier",
    "lorenz_search",
    "pendulum_energy_conserved",
    "pendulum_lasalle",
    "pendulum_measured",
    "pendulum_search",
    "rotation_charge",
    "spring_global_stability",
    "unit_drift_barriers",
    "van_der_pol_measured",
    "van_der_pol_roa",
    "van_der_pol_search",
    "van_der_pol_synthesis",
]
