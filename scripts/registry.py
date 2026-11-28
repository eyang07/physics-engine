"""The combined example registry: core systems plus lab systems.

``SPECS`` and ``LENSES`` keep the historical gallery order, so splitting the
registry into ``scripts/example_specs.py`` (core) and
``labs/scripts/example_specs.py`` (labs) leaves the generated manifest
unchanged. A new system is added to its own registry and listed here.
"""

from __future__ import annotations

from engine.export.manifest import Lens, SystemSpec
from labs.scripts.example_specs import (
    CROSSED_EB_DRIFT,
    ELECTROMAGNETIC_FIELD,
    LABS_LENSES,
    LABS_SPECS,
    RELATIVISTIC_CHARGED_PARTICLE,
    RELATIVISTIC_CYCLOTRON,
    RELATIVISTIC_FREE_PARTICLE,
    SCALAR_FIELD_DENSITY,
    SCHWARZSCHILD,
    SURFACE_GEODESIC,
    TWIN_PARADOX,
    UNIFORM_PROPER_ACCELERATION,
    VARIABLE_SPEED_WAVEFRONT,
    WORMHOLE,
)
from scripts.example_specs import (
    BEAD_ON_HOOP,
    CHARGED_PARTICLE,
    CORE_LENSES,
    CORE_SPECS,
    COUPLED_OSCILLATORS,
    DOUBLE_PENDULUM,
    DRONE,
    FREE_RIGID_BODY,
    HENON_HEILES,
    IDEAL_SPRING,
    KEPLER,
    LORENZ,
    MEMBRANE,
    N_BODY_GRAVITY,
    PENDULUM,
    RELATIVISTIC_PARTICLE_IN_POTENTIAL,
    SPHERE_GEODESIC,
    SYMMETRIC_TOP,
    UNIFORM_GRAVITY,
    VIBRATING_STRING,
    WAVE_PACKET,
)

SPECS: tuple[SystemSpec, ...] = (
    PENDULUM,
    SPHERE_GEODESIC,
    SURFACE_GEODESIC,
    CHARGED_PARTICLE,
    UNIFORM_GRAVITY,
    IDEAL_SPRING,
    COUPLED_OSCILLATORS,
    KEPLER,
    SCHWARZSCHILD,
    WORMHOLE,
    BEAD_ON_HOOP,
    DOUBLE_PENDULUM,
    DRONE,
    N_BODY_GRAVITY,
    FREE_RIGID_BODY,
    SYMMETRIC_TOP,
    LORENZ,
    HENON_HEILES,
    ELECTROMAGNETIC_FIELD,
    VIBRATING_STRING,
    MEMBRANE,
    WAVE_PACKET,
    SCALAR_FIELD_DENSITY,
    VARIABLE_SPEED_WAVEFRONT,
    RELATIVISTIC_FREE_PARTICLE,
    RELATIVISTIC_PARTICLE_IN_POTENTIAL,
    RELATIVISTIC_CYCLOTRON,
    CROSSED_EB_DRIFT,
    RELATIVISTIC_CHARGED_PARTICLE,
    TWIN_PARADOX,
    UNIFORM_PROPER_ACCELERATION,
)

_LENS_ORDER: tuple[str, ...] = (
    "pendulumMotionPhase",
    "pendulumHamiltonian",
    "pendulumPotential",
    "sphereGeodesic",
    "surfaceGeodesic",
    "chargedParticle",
    "uniformGravity",
    "uniformGravityVerticalPhase",
    "uniformGravityPotential",
    "idealSpring",
    "idealSpringPhase",
    "idealSpringPotential",
    "coupledOscillatorModes",
    "keplerOrbit",
    "effectivePotential",
    "keplerRadialPhase",
    "schwarzschildOrbit",
    "schwarzschildEffectivePotential",
    "wormholeGeodesic",
    "wormholeEffectivePotential",
    "beadHoop",
    "beadHoopPhase",
    "beadHoopPotential",
    "doublePendulumMotion",
    "doublePendulumPhase",
    "nBodyOrbits",
    "freeRigidBodyPolhode",
    "symmetricTopAxis",
    "symmetricTopNutationPhase",
    "symmetricTopPotential",
    "lorenzAttractor",
    "droneGeofence",
    "henonHeilesFlow",
    "henonHeilesPhase",
    "henonHeilesPotential",
    "henonHeilesPoincare",
    "variableSpeedWavefront",
    "electromagneticField",
    "vibratingString",
    "membraneModes",
    "wavePacket",
    "relativisticWorldline",
    "twinParadoxWorldlines",
    "relativisticCyclotron",
    "crossedEbDrift",
    "relativisticChargedParticle",
    "scalarFieldDensity",
)


def _ordered_lenses() -> tuple[Lens, ...]:
    by_id = {lens.id: lens for lens in CORE_LENSES + LABS_LENSES}
    if len(by_id) != len(CORE_LENSES) + len(LABS_LENSES) or set(by_id) != set(_LENS_ORDER):
        raise ValueError("lens order does not match the core and labs lens registries")
    return tuple(by_id[lens_id] for lens_id in _LENS_ORDER)


LENSES: tuple[Lens, ...] = _ordered_lenses()

if sorted(spec.id for spec in SPECS) != sorted(spec.id for spec in CORE_SPECS + LABS_SPECS):
    raise ValueError("SPECS must list every core and labs system exactly once")
