"""The labs registry of example systems for the manifest.

Same contract as the core registry in ``scripts/example_specs.py``, for the
systems under ``labs/systems/``. ``scripts/registry.py`` combines both
registries in gallery order.
"""

from __future__ import annotations

import sympy as sp

from engine.export.manifest import (
    Conserved,
    EffectivePotential,
    Lens,
    Parameter,
    ParameterVariant,
    StateVar,
    SystemSpec,
)
from engine.export.render_hints import FIELD_LINES_HINT, SCALAR_FIELD_HINT, VECTOR_FIELD_HINT
from labs.systems.crossed_eb_drift import (
    build_system as build_crossed_eb_drift,
    drift_velocity_y_expression as crossed_eb_drift_velocity_y,
    electric_magnetic_invariant_expression as crossed_eb_e_dot_b,
    faraday_scalar_expression as crossed_eb_faraday_scalar,
    four_velocity_norm_expression as crossed_eb_four_velocity_norm,
    mass_shell_expression as crossed_eb_mass_shell,
    p_z_expression as crossed_eb_p_z,
)
from labs.systems.electromagnetic_field import build_system as build_electromagnetic_field
from labs.systems.relativistic_free_particle import (
    build_system as build_relativistic_free_particle,
    interval_rate_expression as relativistic_free_particle_interval_rate,
)
from labs.systems.relativistic_cyclotron import (
    build_system as build_relativistic_cyclotron,
    electric_magnetic_invariant_expression as relativistic_cyclotron_e_dot_b,
    faraday_scalar_expression as relativistic_cyclotron_faraday_scalar,
    four_velocity_norm_expression as relativistic_cyclotron_four_velocity_norm,
    gyrofrequency_expression as relativistic_cyclotron_gyrofrequency,
    mass_shell_expression as relativistic_cyclotron_mass_shell,
    p_z_expression as relativistic_cyclotron_p_z,
)
from labs.systems.relativistic_charged_particle import (
    build_system as build_relativistic_charged_particle,
    electric_magnetic_invariant_expression as relativistic_charged_particle_e_dot_b,
    faraday_scalar_expression as relativistic_charged_particle_faraday_scalar,
    four_velocity_norm_expression as relativistic_charged_particle_four_velocity_norm,
    mass_shell_expression as relativistic_charged_particle_mass_shell,
)
from labs.systems.scalar_field_density import build_system as build_scalar_field_density
from labs.systems.surface_geodesic import build_system as build_surface_geodesic
from labs.systems.schwarzschild import build_system as build_schwarzschild
from labs.systems.twin_paradox import build_system as build_twin_paradox
from labs.systems.uniform_proper_acceleration import (
    build_system as build_uniform_proper_acceleration,
    interval_rate_expression as uniform_proper_acceleration_interval_rate,
)
from labs.systems.variable_speed_wavefront import build_system as build_variable_speed_wavefront
from labs.systems.wormhole import build_system as build_wormhole


def _first_order_state(system, name: str):
    return next(symbol for symbol in system.state if symbol.name == name)


def _first_order_parameter(system, name: str):
    return next(symbol for symbol in system.parameters if symbol.name == name)


def _surface_geodesic_energy(system):
    u = _first_order_state(system, "u")
    u_dot = _first_order_state(system, "u_dot")
    phi_dot = _first_order_state(system, "phi_dot")
    major = _first_order_parameter(system, "R_major")
    minor = _first_order_parameter(system, "r_minor")
    rho = major + minor * sp.cos(u)
    return sp.simplify((minor**2 * u_dot**2 + rho**2 * phi_dot**2) / 2)


def _surface_geodesic_clairaut(system):
    u = _first_order_state(system, "u")
    phi_dot = _first_order_state(system, "phi_dot")
    major = _first_order_parameter(system, "R_major")
    minor = _first_order_parameter(system, "r_minor")
    return sp.simplify((major + minor * sp.cos(u)) ** 2 * phi_dot)


def _surface_geodesic_geometry(system):
    return {
        "kind": "surface-geodesic",
        "rendererHint": "surface-geodesic",
        "surfaceMesh": {
            "kind": "surface-mesh",
            "source": "trajectory.metadata.surfaceGeometry.surfaceMesh",
        },
        "geodesic": {
            "kind": "embedded-polyline",
            "source": "trajectory.metadata.surfaceGeometry.geodesic",
        },
        "curvature": {
            "kind": "scalar-field",
            "source": "trajectory.metadata.surfaceGeometry.curvature",
        },
        "parallelTransport": {
            "kind": "parallel-transport-frame",
            "source": "trajectory.metadata.parallelTransport",
        },
        "diagnostics": {
            "geodesicDeviation": "trajectory.metadata.diagnostics.geodesicDeviation",
        },
    }


def _schwarzschild_geometry(system):
    return {
        "kind": "schwarzschild-geodesic",
        "rendererHint": "schwarzschild-geodesic",
        "embeddingMesh": {
            "kind": "surface-mesh",
            "source": "trajectory.metadata.schwarzschildGeometry.embeddingMesh",
        },
        "geodesic": {
            "kind": "embedded-polyline",
            "source": "trajectory.metadata.schwarzschildGeometry.geodesic",
        },
        "curvature": {
            "kind": "scalar-field",
            "source": "trajectory.metadata.schwarzschildGeometry.curvature",
        },
        "diagnostics": {
            "geodesicDeviation": "trajectory.metadata.diagnostics.geodesicDeviation",
        },
    }


def _schwarzschild_state(system, name: str):
    return next(symbol for symbol in system.state if symbol.name == name)


def _schwarzschild_parameter(system, name: str):
    return next(symbol for symbol in system.parameters if symbol.name == name)


def _schwarzschild_energy(system):
    r = _schwarzschild_state(system, "r")
    t_dot = _schwarzschild_state(system, "t_dot")
    rs = _schwarzschild_parameter(system, "r_s")
    return sp.simplify((1 - rs / r) * t_dot)


def _schwarzschild_angular_momentum(system):
    r = _schwarzschild_state(system, "r")
    phi_dot = _schwarzschild_state(system, "phi_dot")
    return sp.simplify(r**2 * phi_dot)


def _schwarzschild_effective_potential(system):
    r = _schwarzschild_state(system, "r")
    rs = _schwarzschild_parameter(system, "r_s")
    ell = sp.Symbol("L")
    return sp.simplify((1 - rs / r) * (1 + ell**2 / r**2))


def _wormhole_energy(system):
    return _first_order_state(system, "t_dot")


def _wormhole_angular_momentum(system):
    ell = _first_order_state(system, "l")
    phi_dot = _first_order_state(system, "phi_dot")
    throat_radius = _first_order_parameter(system, "a")
    return sp.simplify((ell**2 + throat_radius**2) * phi_dot)


def _wormhole_effective_potential(system):
    ell = _first_order_state(system, "l")
    throat_radius = _first_order_parameter(system, "a")
    angular_momentum = sp.Symbol("L")
    return sp.simplify(1 + angular_momentum**2 / (ell**2 + throat_radius**2))


def _relativistic_cyclotron_geometry(system):
    return {
        "kind": "covariant-em",
        "gyrofrequency": str(relativistic_cyclotron_gyrofrequency(system)),
        "gyrofrequencySource": "trajectory.metadata.gyrofrequency",
    }


def _crossed_eb_drift_geometry(system):
    return {
        "kind": "covariant-em",
        "driftVelocityY": str(crossed_eb_drift_velocity_y(system)),
        "driftSource": "trajectory.metadata.drift",
    }


def _relativistic_charged_particle_geometry(system):
    return {
        "kind": "covariant-em",
        "fieldSource": "trajectory.metadata.fields",
        "worldlineSource": "trajectory.metadata.worldline",
    }


def _wormhole_geometry(system):
    return {
        "kind": "wormhole-geodesic",
        "rendererHint": "wormhole-geodesic",
        "embeddingMesh": {
            "kind": "surface-mesh",
            "source": "trajectory.metadata.wormholeGeometry.embeddingMesh",
        },
        "geodesic": {
            "kind": "embedded-polyline",
            "source": "trajectory.metadata.wormholeGeometry.geodesic",
        },
        "curvature": {
            "kind": "scalar-field",
            "source": "trajectory.metadata.wormholeGeometry.curvature",
        },
        "diagnostics": {
            "throatTraversal": "trajectory.metadata.diagnostics.throatTraversal",
            "geodesicDeviation": "trajectory.metadata.diagnostics.geodesicDeviation",
        },
    }


SURFACE_GEODESIC = SystemSpec(
    id="surface-geodesic",
    title="Geodesic on a Surface of Revolution",
    category="Differential Geometry",
    description="Free motion on a torus generated from a reusable surface-of-revolution metric.",
    build=build_surface_geodesic,
    parameters=(
        Parameter("R_major", "R", 2.0, 1.2, 3.0),
        Parameter("r_minor", "r", 0.7, 0.2, 1.0),
        Parameter("u0", "u_0", 0.72, -3.14, 3.14, role="initial"),
        Parameter("phi0", r"\phi_0", 0.0, -3.14, 3.14, role="initial"),
        Parameter("u_dot0", r"\dot{u}_0", 0.38, -2.0, 2.0, role="initial"),
        Parameter("phi_dot0", r"\dot{\phi}_0", 0.92, -2.0, 2.0, role="initial"),
    ),
    state=(
        StateVar("u", "u", "coordinate"),
        StateVar("phi", r"\phi", "coordinate"),
        StateVar("u_dot", r"\dot{u}", "velocity"),
        StateVar("phi_dot", r"\dot{\phi}", "velocity"),
        StateVar("x", "x", "embedding"),
        StateVar("y", "y", "embedding"),
        StateVar("z", "z", "embedding"),
    ),
    projections={"embedding3d": ("x", "y", "z")},
    conserved=(
        Conserved("H", "H", "geodesic kinetic energy", expression=_surface_geodesic_energy),
        Conserved(
            "clairaut",
            "C",
            "azimuthal rotation / Clairaut momentum",
            expression=_surface_geodesic_clairaut,
        ),
    ),
    lenses=("surfaceGeodesic",),
    data_path="/data/surface_geodesic.json",
    geometry=_surface_geodesic_geometry,
    fields=(
        {
            "name": "gaussianCurvature",
            "kind": "scalar-field",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.surfaceGeometry.curvature",
        },
    ),
    system_kind="surface-geodesic",
)


SCHWARZSCHILD = SystemSpec(
    id="schwarzschild",
    title="Schwarzschild Geodesic",
    category="Relativity",
    description="Timelike and null geodesics in a fixed Schwarzschild background.",
    build=build_schwarzschild,
    parameters=(
        Parameter("r_s", "r_s", 2.0, 0.5, 4.0),
        Parameter("semi_latus_rectum", "p", 40.0, 20.0, 120.0, role="initial"),
        Parameter("eccentricity", "e", 0.1, 0.0, 0.5, role="initial"),
        Parameter("impact_parameter", "b", 30.0, 8.0, 80.0, role="initial"),
    ),
    state=(
        StateVar("t", "t", "coordinate"),
        StateVar("r", "r", "coordinate"),
        StateVar("phi", r"\phi", "coordinate"),
        StateVar("t_dot", r"\dot{t}", "velocity"),
        StateVar("r_dot", r"\dot{r}", "velocity"),
        StateVar("phi_dot", r"\dot{\phi}", "velocity"),
        StateVar("x", "x", "embedding"),
        StateVar("y", "y", "embedding"),
    ),
    projections={"orbitPlane": ("x", "y"), "phase": ("r", "r_dot")},
    conserved=(
        Conserved("E", "E", "stationarity / time translation", expression=_schwarzschild_energy),
        Conserved(
            "L",
            "L",
            "axial rotation",
            expression=_schwarzschild_angular_momentum,
        ),
    ),
    lenses=("schwarzschildOrbit", "schwarzschildEffectivePotential"),
    data_path="/data/schwarzschild.json",
    geometry=_schwarzschild_geometry,
    effective_potentials=(
        EffectivePotential(
            name="schwarzschild_radial",
            coordinate="r",
            latex=r"V_{\mathrm{eff}}^2",
            conserved="L",
            conserved_latex="L",
            expression=_schwarzschild_effective_potential,
            plot_source="trajectory.metadata.potentialPlots[name=schwarzschild_radial]",
            turning_points_source=(
                "trajectory.metadata.potentialPlots[name=schwarzschild_radial].turningPoints"
            ),
            classification_source="trajectory.metadata.orbitClassification",
        ),
    ),
    fields=(
        {
            "name": "ricciScalar",
            "kind": "scalar-field",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.curvatureScalars.ricciScalar",
        },
        {
            "name": "kretschmannScalar",
            "kind": "scalar-field",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.curvatureScalars.kretschmannScalar",
        },
    ),
    domain={
        "kind": "coordinate-domain",
        "source": "trajectory.metadata.domain",
    },
    system_kind="schwarzschild-geodesic",
)


WORMHOLE = SystemSpec(
    id="wormhole",
    title="Ellis Wormhole Geodesic",
    category="Relativity",
    description=(
        "Timelike geodesic traversal in a fixed Ellis-wormhole background; "
        "the spacetime is prescribed, not dynamically solved."
    ),
    build=build_wormhole,
    parameters=(
        Parameter("a", "a", 1.0, 0.4, 3.0),
        Parameter("l0", "l_0", -6.0, -10.0, -0.5, role="initial"),
        Parameter("l_dot0", r"\dot{l}_0", 0.4, 0.1, 1.2, role="initial"),
        Parameter("phi_dot0", r"\dot{\phi}_0", 0.0, 0.0, 0.3, role="initial"),
    ),
    state=(
        StateVar("t", "t", "coordinate"),
        StateVar("l", "l", "coordinate"),
        StateVar("phi", r"\phi", "coordinate"),
        StateVar("t_dot", r"\dot{t}", "velocity"),
        StateVar("l_dot", r"\dot{l}", "velocity"),
        StateVar("phi_dot", r"\dot{\phi}", "velocity"),
        StateVar("x", "x", "embedding"),
        StateVar("y", "y", "embedding"),
        StateVar("z", "z", "embedding"),
    ),
    projections={"embedding3d": ("x", "y", "z"), "phase": ("l", "l_dot")},
    conserved=(
        Conserved("E", "E", "stationarity / time translation", expression=_wormhole_energy),
        Conserved("L", "L", "axial rotation", expression=_wormhole_angular_momentum),
    ),
    lenses=("wormholeGeodesic", "wormholeEffectivePotential"),
    data_path="/data/wormhole.json",
    variants=(
        ParameterVariant(
            id="radial-traversing",
            label="Radial traversal (L = 0)",
            parameters={
                "a": 1.0,
                "l0": -6.0,
                "l_dot0": 0.4,
                "phi_dot0": 0.0,
            },
            data_path="/data/wormhole.json",
        ),
        ParameterVariant(
            id="angular-reflected",
            label="Angular reflection (L != 0)",
            parameters={
                "a": 1.0,
                "l0": -6.0,
                "l_dot0": 0.4,
                "phi_dot0": 0.04,
            },
            data_path="/data/wormhole_angular_reflected.json",
        ),
    ),
    effective_potentials=(
        EffectivePotential(
            name="wormhole_radial",
            coordinate="l",
            latex=r"V_{\mathrm{eff}}^2",
            conserved="L",
            conserved_latex="L",
            expression=_wormhole_effective_potential,
            plot_source="trajectory.metadata.potentialPlots[name=wormhole_radial]",
            turning_points_source=(
                "trajectory.metadata.potentialPlots[name=wormhole_radial].turningPoints"
            ),
            classification_source="trajectory.metadata.orbitClassification",
        ),
    ),
    geometry=_wormhole_geometry,
    fields=(
        {
            "name": "scalarCurvature",
            "kind": "scalar-field",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.wormholeGeometry.curvature",
        },
    ),
    domain={
        "kind": "coordinate-domain",
        "source": "trajectory.metadata.domain",
    },
    system_kind="wormhole-geodesic",
)


ELECTROMAGNETIC_FIELD = SystemSpec(
    id="electromagnetic-field",
    title="Electromagnetic Field",
    category="Fields",
    description=(
        "A static field export with electric dipole equipotentials, Coulomb field "
        "lines, and a magnetic-dipole cross-section."
    ),
    build=build_electromagnetic_field,
    parameters=(
        Parameter("q", "q", 1.0, 0.2, 3.0),
        Parameter("d", "d", 1.4, 0.5, 2.2),
        Parameter("epsilon0", r"\epsilon_0", 1.0, 0.5, 2.0),
        Parameter("m_dipole", "m", 1.0, 0.2, 3.0),
        Parameter("mu0", r"\mu_0", 1.0, 0.5, 2.0),
        Parameter("I", "I", 1.0, 0.2, 3.0),
        Parameter("a", "a", 0.7, 0.2, 1.5),
    ),
    state=(),
    projections={},
    conserved=(),
    lenses=("electromagneticField",),
    data_path="/data/electromagnetic_field.json",
    fields=(
        {
            "name": "electricPotential",
            "kind": SCALAR_FIELD_HINT,
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.fields.electricPotential",
        },
        {
            "name": "electricField",
            "kind": VECTOR_FIELD_HINT,
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.electricField",
        },
        {
            "name": "electricFieldLines",
            "kind": FIELD_LINES_HINT,
            "rendererHint": FIELD_LINES_HINT,
            "source": "trajectory.metadata.fields.electricFieldLines",
        },
        {
            "name": "magneticField",
            "kind": VECTOR_FIELD_HINT,
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.magneticField",
        },
        {
            "name": "magneticFieldLines",
            "kind": FIELD_LINES_HINT,
            "rendererHint": FIELD_LINES_HINT,
            "source": "trajectory.metadata.fields.magneticFieldLines",
        },
    ),
    system_kind="static-field",
)


SCALAR_FIELD_DENSITY = SystemSpec(
    id="scalar-field-density",
    title="Scalar Field Density",
    category="Field Theory",
    description=(
        "A Klein-Gordon-style scalar field density exporting its symbolic "
        "Euler-Lagrange form and measured stress-energy conservation residual."
    ),
    build=build_scalar_field_density,
    parameters=(
        Parameter("A", "A", 0.35, 0.05, 1.0),
        Parameter("k", "k", 1.25, 0.2, 3.0),
        Parameter("m", "m", 1.0, 0.0, 3.0),
    ),
    state=(),
    projections={},
    conserved=(),
    lenses=("scalarFieldDensity",),
    data_path="/data/scalar_field_density.json",
    fields=(
        {
            "name": "fieldConfiguration",
            "kind": "scalar-field-series",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.fields.fieldConfiguration",
        },
        {
            "name": "stressEnergyConservation",
            "kind": "field-diagnostic-grid",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.diagnostics.stressEnergyConservation",
        },
    ),
    system_kind="field-density",
)


VARIABLE_SPEED_WAVEFRONT = SystemSpec(
    id="variable-speed-wavefront",
    title="Variable-Speed Wavefront",
    category="Wave Propagation",
    description="A ray bundle evolving through a Gaussian slow-speed lens in geometric optics.",
    build=build_variable_speed_wavefront,
    parameters=(
        Parameter("c0", "c_0", 1.0, 0.5, 2.0),
        Parameter("alpha", r"\alpha", 0.42, 0.0, 0.75),
        Parameter("sigma", r"\sigma", 0.85, 0.25, 1.75),
    ),
    state=(
        StateVar("x", "x", "coordinate"),
        StateVar("y", "y", "coordinate"),
        StateVar("xi", r"\xi", "momentum"),
        StateVar("eta", r"\eta", "momentum"),
    ),
    projections={"rayPlane": ("x", "y")},
    conserved=(),
    lenses=("variableSpeedWavefront",),
    data_path="/data/variable_speed_wavefront.json",
    fields=(
        {
            "name": "wavefrontSurface",
            "kind": "wavefront-surface",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.fields.wavefrontSurface",
        },
        {
            "name": "wavefrontIntensity",
            "kind": "scalar-field-series",
            "rendererHint": SCALAR_FIELD_HINT,
            "source": "trajectory.metadata.fields.wavefrontIntensity",
        },
    ),
    system_kind="ray-bundle",
)


RELATIVISTIC_FREE_PARTICLE = SystemSpec(
    id="relativistic-free-particle",
    title="Relativistic Free Particle",
    category="Relativity",
    description=(
        "A proper-time-parameterized free particle tracing a straight timelike "
        "worldline in flat Minkowski spacetime."
    ),
    build=build_relativistic_free_particle,
    parameters=(
        Parameter("beta_x", r"\beta_x", 0.55, -0.9, 0.9, role="initial"),
        Parameter("beta_y", r"\beta_y", 0.18, -0.9, 0.9, role="initial"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x2", "x^2", "coordinate"),
        StateVar("x0_dot", "u^0", "velocity"),
        StateVar("x1_dot", "u^1", "velocity"),
        StateVar("x2_dot", "u^2", "velocity"),
    ),
    projections={"spacetime": ("x0", "x1", "x2")},
    conserved=(
        Conserved(
            "proper_interval_rate",
            r"\eta_{\mu\nu}u^\mu u^\nu",
            "proper-time normalization",
            expression=relativistic_free_particle_interval_rate,
        ),
    ),
    lenses=("relativisticWorldline",),
    data_path="/data/relativistic_free_particle.json",
    system_kind="relativistic-worldline",
)


RELATIVISTIC_CYCLOTRON = SystemSpec(
    id="relativistic-cyclotron",
    title="Relativistic Cyclotron",
    category="Relativity",
    description=(
        "A proper-time charged-particle worldline in a uniform magnetic field, "
        "exporting measured mass-shell, longitudinal momentum, and EM invariants."
    ),
    build=build_relativistic_cyclotron,
    parameters=(
        Parameter("m", "m", 1.0, 0.2, 3.0),
        Parameter("q", "q", 1.0, -3.0, 3.0),
        Parameter("B_z", "B_z", 0.9, -3.0, 3.0),
        Parameter("x0_0", "x^0_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x1_0", "x^1_0", 0.85, -2.0, 2.0, role="initial"),
        Parameter("x2_0", "x^2_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x3_0", "x^3_0", -1.2, -2.0, 2.0, role="initial"),
        Parameter("beta_x0", r"\beta^1_0", 0.0, -0.9, 0.9, role="initial"),
        Parameter("beta_y0", r"\beta^2_0", 0.42, -0.9, 0.9, role="initial"),
        Parameter("beta_z0", r"\beta^3_0", 0.18, -0.9, 0.9, role="initial"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x2", "x^2", "coordinate"),
        StateVar("x3", "x^3", "coordinate"),
        StateVar("p_x0", "p^0", "momentum"),
        StateVar("p_x1", "p^1", "momentum"),
        StateVar("p_x2", "p^2", "momentum"),
        StateVar("p_x3", "p^3", "momentum"),
    ),
    projections={
        "spacetime": ("x0", "x1", "x2", "x3"),
        "embedding3d": ("x1", "x2", "x3"),
        "momentumPlane": ("p_x1", "p_x2"),
    },
    conserved=(
        Conserved(
            "mass_shell",
            r"p^\mu p_\mu + m^2",
            "mass-shell constraint",
            expression=relativistic_cyclotron_mass_shell,
        ),
        Conserved(
            "four_velocity_norm",
            r"u^\mu u_\mu",
            "proper-time normalization",
            expression=relativistic_cyclotron_four_velocity_norm,
        ),
        Conserved(
            "p_z",
            r"p^3",
            "translation along the uniform magnetic-field axis",
            expression=relativistic_cyclotron_p_z,
        ),
        Conserved(
            "faraday_scalar",
            r"F_{\mu\nu}F^{\mu\nu}",
            "uniform electromagnetic field invariant",
            expression=relativistic_cyclotron_faraday_scalar,
        ),
        Conserved(
            "electric_magnetic",
            r"E\cdot B",
            "uniform electromagnetic field invariant",
            expression=relativistic_cyclotron_e_dot_b,
        ),
    ),
    lenses=("relativisticCyclotron",),
    data_path="/data/relativistic_cyclotron.json",
    fields=(
        {
            "name": "uniformMagneticField",
            "kind": "vector-field",
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.magnetic",
        },
    ),
    geometry=_relativistic_cyclotron_geometry,
    system_kind="covariant-em",
)


CROSSED_EB_DRIFT = SystemSpec(
    id="crossed-eb-drift",
    title="Crossed E x B Drift",
    category="Relativity",
    description=(
        "A proper-time charged-particle worldline in crossed uniform electric "
        "and magnetic fields, exporting the analytic E x B drift as measured data."
    ),
    build=build_crossed_eb_drift,
    parameters=(
        Parameter("m", "m", 1.0, 0.2, 3.0),
        Parameter("q", "q", 1.0, -3.0, 3.0),
        Parameter("E_x", "E_x", 0.25, -0.8, 0.8),
        Parameter("B_z", "B_z", 1.0, 0.4, 3.0),
        Parameter("x0_0", "x^0_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x1_0", "x^1_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x2_0", "x^2_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x3_0", "x^3_0", -0.8, -2.0, 2.0, role="initial"),
        Parameter("beta_z0", r"\beta^3_0", 0.0, -0.9, 0.9, role="initial"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x2", "x^2", "coordinate"),
        StateVar("x3", "x^3", "coordinate"),
        StateVar("p_x0", "p^0", "momentum"),
        StateVar("p_x1", "p^1", "momentum"),
        StateVar("p_x2", "p^2", "momentum"),
        StateVar("p_x3", "p^3", "momentum"),
    ),
    projections={
        "spacetime": ("x0", "x1", "x2", "x3"),
        "embedding3d": ("x1", "x2", "x3"),
        "driftPlane": ("x1", "x2"),
    },
    conserved=(
        Conserved(
            "mass_shell",
            r"p^\mu p_\mu + m^2",
            "mass-shell constraint",
            expression=crossed_eb_mass_shell,
        ),
        Conserved(
            "four_velocity_norm",
            r"u^\mu u_\mu",
            "proper-time normalization",
            expression=crossed_eb_four_velocity_norm,
        ),
        Conserved(
            "p_z",
            r"p^3",
            "translation along the uniform magnetic-field axis",
            expression=crossed_eb_p_z,
        ),
        Conserved(
            "faraday_scalar",
            r"F_{\mu\nu}F^{\mu\nu}",
            "uniform electromagnetic field invariant",
            expression=crossed_eb_faraday_scalar,
        ),
        Conserved(
            "electric_magnetic",
            r"E\cdot B",
            "uniform electromagnetic field invariant",
            expression=crossed_eb_e_dot_b,
        ),
    ),
    lenses=("crossedEbDrift",),
    data_path="/data/crossed_eb_drift.json",
    fields=(
        {
            "name": "uniformElectricField",
            "kind": "vector-field",
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.electric",
        },
        {
            "name": "uniformMagneticField",
            "kind": "vector-field",
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.magnetic",
        },
    ),
    geometry=_crossed_eb_drift_geometry,
    system_kind="covariant-em",
)


RELATIVISTIC_CHARGED_PARTICLE = SystemSpec(
    id="relativistic-charged-particle",
    title="Relativistic Charged Particle",
    category="Relativity",
    description=(
        "A proper-time charged-particle worldline in a configurable static "
        "uniform electromagnetic field."
    ),
    build=build_relativistic_charged_particle,
    parameters=(
        Parameter("m", "m", 1.0, 0.2, 3.0),
        Parameter("q", "q", 1.0, -3.0, 3.0),
        Parameter("E_x", "E_x", 0.08, -1.0, 1.0),
        Parameter("E_y", "E_y", -0.03, -1.0, 1.0),
        Parameter("E_z", "E_z", 0.0, -1.0, 1.0),
        Parameter("B_x", "B_x", 0.0, -3.0, 3.0),
        Parameter("B_y", "B_y", 0.0, -3.0, 3.0),
        Parameter("B_z", "B_z", 0.9, -3.0, 3.0),
        Parameter("x0_0", "x^0_0", 0.0, -2.0, 2.0, role="initial"),
        Parameter("x1_0", "x^1_0", 0.35, -2.0, 2.0, role="initial"),
        Parameter("x2_0", "x^2_0", -0.2, -2.0, 2.0, role="initial"),
        Parameter("x3_0", "x^3_0", -0.9, -2.0, 2.0, role="initial"),
        Parameter("beta_x0", r"\beta^1_0", 0.08, -0.9, 0.9, role="initial"),
        Parameter("beta_y0", r"\beta^2_0", 0.32, -0.9, 0.9, role="initial"),
        Parameter("beta_z0", r"\beta^3_0", 0.16, -0.9, 0.9, role="initial"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x2", "x^2", "coordinate"),
        StateVar("x3", "x^3", "coordinate"),
        StateVar("p_x0", "p^0", "momentum"),
        StateVar("p_x1", "p^1", "momentum"),
        StateVar("p_x2", "p^2", "momentum"),
        StateVar("p_x3", "p^3", "momentum"),
    ),
    projections={
        "spacetime": ("x0", "x1", "x2", "x3"),
        "embedding3d": ("x1", "x2", "x3"),
        "momentumSpace": ("p_x1", "p_x2", "p_x3"),
    },
    conserved=(
        Conserved(
            "mass_shell",
            r"p^\mu p_\mu + m^2",
            "mass-shell constraint",
            expression=relativistic_charged_particle_mass_shell,
        ),
        Conserved(
            "four_velocity_norm",
            r"u^\mu u_\mu",
            "proper-time normalization",
            expression=relativistic_charged_particle_four_velocity_norm,
        ),
        Conserved(
            "faraday_scalar",
            r"F_{\mu\nu}F^{\mu\nu}",
            "static electromagnetic field invariant",
            expression=relativistic_charged_particle_faraday_scalar,
        ),
        Conserved(
            "electric_magnetic",
            r"E\cdot B",
            "static electromagnetic field invariant",
            expression=relativistic_charged_particle_e_dot_b,
        ),
    ),
    lenses=("relativisticChargedParticle",),
    data_path="/data/relativistic_charged_particle.json",
    fields=(
        {
            "name": "uniformElectricField",
            "kind": "vector-field",
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.electric",
        },
        {
            "name": "uniformMagneticField",
            "kind": "vector-field",
            "rendererHint": VECTOR_FIELD_HINT,
            "source": "trajectory.metadata.fields.magnetic",
        },
    ),
    geometry=_relativistic_charged_particle_geometry,
    system_kind="covariant-em",
)


TWIN_PARADOX = SystemSpec(
    id="twin-paradox",
    title="Twin Paradox",
    category="Relativity",
    description=(
        "Two endpoint-sharing flat-spacetime worldlines whose accumulated "
        "proper times differ."
    ),
    build=build_twin_paradox,
    parameters=(
        Parameter("coordinate_duration", r"\Delta t", 8.0, 2.0, 16.0, role="initial"),
        Parameter("travel_speed", r"\beta", 0.6, 0.1, 0.9, role="initial"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x0_dot", "u^0", "velocity"),
        StateVar("x1_dot", "u^1", "velocity"),
    ),
    projections={"spacetime": ("x0", "x1")},
    conserved=(),
    lenses=("twinParadoxWorldlines",),
    data_path="/data/twin_paradox.json",
    system_kind="relativistic-worldline",
)


UNIFORM_PROPER_ACCELERATION = SystemSpec(
    id="uniform-proper-acceleration",
    title="Uniform Proper Acceleration",
    category="Relativity",
    description=(
        "A constant-proper-acceleration particle tracing the classic hyperbolic "
        "worldline in flat Minkowski spacetime."
    ),
    build=build_uniform_proper_acceleration,
    parameters=(
        Parameter("a", "a", 0.35, 0.05, 1.0, role="physical"),
    ),
    state=(
        StateVar("x0", "x^0", "coordinate"),
        StateVar("x1", "x^1", "coordinate"),
        StateVar("x0_dot", "u^0", "velocity"),
        StateVar("x1_dot", "u^1", "velocity"),
    ),
    projections={"spacetime": ("x0", "x1")},
    conserved=(
        Conserved(
            "proper_interval_rate",
            r"\eta_{\mu\nu}u^\mu u^\nu",
            "proper-time normalization",
            expression=uniform_proper_acceleration_interval_rate,
        ),
    ),
    lenses=("relativisticWorldline",),
    data_path="/data/uniform_proper_acceleration.json",
    system_kind="relativistic-worldline",
)


LABS_LENSES: tuple[Lens, ...] = (
    Lens(
        id="surfaceGeodesic",
        title="Surface Geodesic",
        kind="configuration-space",
        description="Geodesic motion on an embedded surface of revolution.",
        projections=("embedding3d",),
        conserved=("H", "clairaut"),
    ),
    Lens(
        id="schwarzschildOrbit",
        title="Relativistic Orbit",
        kind="configuration-space",
        description="Timelike or null geodesic in the equatorial Schwarzschild plane.",
        projections=("orbitPlane",),
        conserved=("E", "L"),
    ),
    Lens(
        id="schwarzschildEffectivePotential",
        title="GR Effective Potential",
        kind="effective-potential",
        description="Schwarzschild radial reduction with turning points and orbit class.",
        projections=("phase",),
        conserved=("E", "L"),
        effective_potentials=("schwarzschild_radial",),
    ),
    Lens(
        id="wormholeGeodesic",
        title="Wormhole Throat",
        kind="configuration-space",
        description="Radial geodesic traversal through an embedded Ellis-wormhole throat.",
        projections=("embedding3d",),
        conserved=("E", "L"),
    ),
    Lens(
        id="wormholeEffectivePotential",
        title="Throat Effective Potential",
        kind="effective-potential",
        description="Ellis radial reduction with the throat barrier, turning points, and traversal class.",
        projections=("phase",),
        conserved=("E", "L"),
        effective_potentials=("wormhole_radial",),
    ),
    Lens(
        id="variableSpeedWavefront",
        title="Wavefront",
        kind="ray-bundle",
        description="Bicharacteristic rays bending through a variable-speed medium.",
        projections=("rayPlane",),
    ),
    Lens(
        id="electromagneticField",
        title="Electromagnetic Fields",
        kind="static-fields",
        description="Static electric and magnetic field grids plus integrated field lines.",
    ),
    Lens(
        id="twinParadoxWorldlines",
        title="Twin Worldlines",
        kind="spacetime-diagram-comparison",
        description="Two endpoint-sharing worldlines with backend-computed proper-time readouts.",
        projections=("spacetime",),
    ),
    Lens(
        id="relativisticCyclotron",
        title="Relativistic Cyclotron",
        kind="covariant-em-trajectory",
        description="Uniform-B charged-particle worldline with backend-computed EM invariants.",
        projections=("spacetime", "momentumPlane"),
        conserved=(
            "mass_shell",
            "four_velocity_norm",
            "p_z",
            "faraday_scalar",
            "electric_magnetic",
        ),
    ),
    Lens(
        id="crossedEbDrift",
        title="E x B Drift",
        kind="covariant-em-trajectory",
        description="Crossed uniform-field charged-particle drift with backend-measured velocity.",
        projections=("spacetime", "driftPlane"),
        conserved=(
            "mass_shell",
            "four_velocity_norm",
            "p_z",
            "faraday_scalar",
            "electric_magnetic",
        ),
    ),
    Lens(
        id="relativisticChargedParticle",
        title="Covariant EM Particle",
        kind="covariant-em-trajectory",
        description="Configurable static-field charged-particle worldline with measured invariants.",
        projections=("spacetime", "momentumSpace"),
        conserved=(
            "mass_shell",
            "four_velocity_norm",
            "faraday_scalar",
            "electric_magnetic",
        ),
    ),
    Lens(
        id="scalarFieldDensity",
        title="Scalar Field Density",
        kind="field-density",
        description="A Klein-Gordon field-density surface with measured stress-energy residual.",
    ),
)


LABS_SPECS: tuple[SystemSpec, ...] = (
    SURFACE_GEODESIC,
    SCHWARZSCHILD,
    WORMHOLE,
    ELECTROMAGNETIC_FIELD,
    SCALAR_FIELD_DENSITY,
    VARIABLE_SPEED_WAVEFRONT,
    RELATIVISTIC_FREE_PARTICLE,
    RELATIVISTIC_CYCLOTRON,
    CROSSED_EB_DRIFT,
    RELATIVISTIC_CHARGED_PARTICLE,
    TWIN_PARADOX,
    UNIFORM_PROPER_ACCELERATION,
)
