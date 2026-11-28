# Backend Status

The backend is the Python source of truth for mathematical structure,
simulation, diagnostics, generated data, safety metadata, and verification
artifacts.

## Core and Labs

The backend is split into a core verification path and labs:

- Core: `engine/` (mechanics, dynamics, numerics, export, and the
  verification core `smt`, `sampled`, `properties`, `stability` with the front
  door `engine/verify.py` and the package `engine/package.py`), `casestudies/`,
  `systems/`, `scripts/` and `tests/`. `engine/` is general code only:
  `tests/test_engine_names.py` fails if it names a case study or a system.
- Labs: `labs/` holds relativity, electrodynamics, fields, field theory,
  Fourier analysis, media/metric/ray-bundle geometry, Schwarzschild orbit
  classification, the relativity/EM obligation adapters and the field and
  Fourier export builders, plus `labs/systems/`, `labs/scripts/` and
  `labs/tests/`.
- Legacy: `labs/legacy/` holds the verification-problem v3/v4 IR, its
  package writer, stub adapters, reachability hand-off, the viewer
  verification contract, the drone systems export, the legacy exporters
  (`labs/legacy/scripts/`, including the Phase 1-2 drone SMT claims they embed)
  and their tests. The current viewer still reads its output.
- Rule: labs may import `engine`; nothing under `engine/` or `systems/`
  imports `labs`; `casestudies/` imports `engine` and `systems` but not `labs`
  (`tests/test_import_direction.py`).
- Registry: `scripts/example_specs.py` (core specs and lenses) and
  `labs/scripts/example_specs.py` (lab specs and lenses) are combined in
  gallery order by `scripts/registry.py`; `scripts/generate_all_examples.py`
  regenerates both.

Capabilities below are listed by topic; lab items say so.

## Current Capabilities

- Fourier analysis (labs):
  - Periodic complex coefficients and partial sums under normalized `dx/(2*pi)`,
    periodic convolution, Dirichlet/Fejer/Poisson/periodized-Gaussian kernels,
    real-line numerical transforms, sampled `L2` geometry, and decay measures.
  - A versioned `fourier-lessons/v1` bundle containing every coefficient,
    transform, convolution product, partial sum, error, and projection used by
    the Fourier Lab. TypeScript renders these samples without recomputation.

- Analytical mechanics:
  - Lagrangian and Hamiltonian systems.
  - Euler-Lagrange equations, Legendre transforms, energy, Noether charges,
    Poisson brackets, symplectic utilities, constraints, and coordinate
    transforms.
  - Rigid-body orientation helpers: SO(3) matrices, unit quaternions, ZYX Euler
    angles, and body-frame / space-frame angular-velocity conversions.
  - Inertia tensor value object with principal-axis decomposition and standard
    shape constructors.
  - Euler rigid-body equations in the body frame with constant/callable torque
    inputs and measured rotational-energy / angular-momentum diagnostics.
  - Free asymmetric-top example with measured intermediate-axis instability,
    angular-momentum sphere, kinetic-energy ellipsoid, and sampled polhode
    geometry exported from Python.
  - Heavy symmetric top (gyroscope) in Euler angles with cyclic precession and
    spin: conserved energy and two angular momenta (`p_phi`, `p_psi`), the
    nutation-angle effective potential, and measured precession/nutation motion.
- General dynamics:
  - First-order systems `dx/dt = f(t, x; params)`.
  - Symbolic Jacobians, divergence, fixed points, linearization, and numerical
    RHS generation.
  - Adaptive and fixed-step integration, plus symplectic integration
    (symplectic Euler, Störmer-Verlet) for separable Hamiltonians with a
    symbolic separability check (spec in `docs/symplectic-integrators.md`).
- Controlled dynamics:
  - Continuous controlled systems `dx/dt = f(t, x, u, d; params)`.
  - Discrete-time controlled systems `x_{k+1} = F(k, x_k, u_k, d_k; params)`
    (spec in `docs/discrete-dynamics.md`), including forward-Euler
    discretization of autonomous continuous systems.
  - Box-shaped admissible control/disturbance sets.
  - Closed-loop reduction to `FirstOrderSystem` / `DiscreteSystem`.
  - Deterministic rollouts with measured bound violations, never silent
    clipping.
- Geometry and rays:
  - Cotangent Hamiltonian systems (core).
  - Ray-bundle integration/export (labs, as is everything below in this group).
  - Parameterized scalar-speed, refractive-index, and inverse-metric media.
  - Metric geometry helpers for fixed-background geodesics, including symbolic
    Christoffel, Riemann, Ricci, and scalar-curvature calculations.
  - Surface-of-revolution geodesic systems (sphere, torus, paraboloid, cone,
    hyperboloid) generated from reusable metric geometry, with measured
    invariant residuals for rollout diagnostics.
  - Parallel transport on sampled metric curves, with 2D holonomy-angle support;
    surface-geodesic exports include a measured transported-frame payload along
    the generated curve.
  - Measured geodesic-deviation diagnostics compare nearby sampled geodesics
    with metric separation/focusing series; these are rollout diagnostics, not
    Jacobi-field proofs.
  - Curvature exports for geometry examples: surface-of-revolution payloads
    include deterministic Gaussian-curvature scalar fields and measured
    Gauss-Bonnet quadrature diagnostics; Schwarzschild payloads include
    deterministic Ricci and Kretschmann scalar fields, plus a Flamm-paraboloid
    embedding mesh for the exterior `r > r_s` (`z = 2 sqrt(r_s (r - r_s))`) and a
    Kretschmann scalar field aligned to that mesh for coloring the funnel.
  - `MetricGeometry.kretschmann_scalar()` returns the symbolic curvature
    invariant `R_abcd R^abcd`; with the full Schwarzschild metric
    (`schwarzschild_metric`, the Ricci-flat 3+1 background) it equals the vacuum
    value `12 r_s^2 / r^6` that the exported Schwarzschild curvature field is
    validated against.
  - Effective-potential orbit helpers for Kepler and fixed-background
    Schwarzschild regimes: Python computes potential samples, analytic turning
    points, and qualitative orbit classification for renderer consumption.
  - Schwarzschild geodesic generator for equatorial timelike and null geodesics,
    exporting measured conserved-energy/angular-momentum residuals, perihelion
    precession and a measured geodesic-deviation (tidal separation) diagnostic
    for the bound timelike preset, photon-sphere/light-bending diagnostics for
    the null preset, and the GR effective potential. The geodesic-deviation block
    integrates a nearby equatorial geodesic and records the metric separation
    along the orbit (`rigor="measured"`), reusing the same
    `MetricGeometry.geodesic_deviation_diagnostic` the wormhole preset uses.
  - Ellis wormhole geodesic generator for a fixed equatorial background,
    exporting an embedding mesh, embedded geodesic curve, a deterministic
    scalar-curvature field over the same throat grid (`R = -2a^2/(a^2+l^2)^2`,
    extremal at the throat `l = 0`), a radial effective potential
    (`V_eff^2 = epsilon + L^2/(l^2+a^2)`) with the throat barrier, analytic
    turning points, and a qualitative traversing/reflected classification,
    measured invariant residuals, and measured throat-traversal diagnostics; it
    does not solve dynamical gravity. Two presets ship as manifest variants: the
    default radial traversal (`L = 0`, clears the throat) and an angular preset
    (`phi_dot0 != 0`, `L != 0`) whose energy sits below the centrifugal barrier
    so it reflects at the analytic turning point and never crosses the throat —
    the measured throat-traversal diagnostic reports `crossesThroat=false`.
  - Coordinate-domain guards for fixed curved backgrounds: each system declares
    its chart's validity domain and the generators reject presets that leave it.
    The Schwarzschild generator rejects geodesics that touch or cross the event
    horizon `r = r_s` (where the exterior coordinates are singular); the wormhole
    generator rejects a non-positive throat radius. Both attach a
    `coordinate-domain` descriptor to the trajectory metadata.
- Diagnostics:
  - Invariant residuals.
  - Poincare sections.
  - Finite-time Lyapunov exponent estimates.
  - Ray travel time, caustic proximity, and wavefront envelope metadata.
- Export:
  - Deterministic trajectory JSON.
  - Manifest registry with parameters, state schema, projections, conserved
    quantities, effective potentials, renderer hints, diagnostics, lenses, and
    precomputed variants.
  - Optional backend-owned geometry metadata in manifest entries and trajectory
    metadata for renderer-specific structures such as rigid-body polhodes.
  - Surface-geodesic export schema: manifest entries can declare
    `geometry.kind="surface-geodesic"` with `rendererHint="surface-geodesic"`
    and sources for `surfaceMesh`, embedded `geodesic`, and `curvature`
    channels. The trajectory payload carries those under
    `metadata.surfaceGeometry`; mesh and curvature samples are deterministic
    symbolic evaluations, while rollout invariant residuals remain
    `rigor="measured"`.
    `geometry.parallelTransport.source` points to
    `metadata.parallelTransport`, a measured sampled frame transport along the
    exported curve.
    Closed surface payloads also carry `curvatureDiagnostics.gaussBonnet` with
    `rigor="measured"`; it is a quadrature diagnostic, not a proof.
  - Optional rigid-body orientation channel: a trajectory carries a per-sample
    unit-quaternion series (`(w, x, y, z)`, sign-aligned for continuity) and the
    body-frame triad in space coordinates under `trajectory.orientation`, and the
    manifest entry declares it with a `rigid-body` renderer hint. The free
    asymmetric top integrates attitude coupled to Euler's equations; the heavy
    symmetric top derives it from its Euler angles.
  - Field export schema (`labs/export/field_export.py`; the hint
    constants live in core `engine/export/render_hints.py`): deterministic
    `scalar-field` grids (axes + exact sampled values), `vector-field` grids
    (per-node components + magnitude), and `field-lines` polyline payloads, each
    carrying its renderer hint. Manifest entries can declare their `fields`
    channels (name/kind/rendererHint/source). Sampled values are exact
    evaluations of the symbolic field (`evaluation: symbolic-exact`), not measured
    evidence.
  - Derived-series and event metadata contract
    (`engine/export/derived_series.py`): measured overlay channels that ride
    alongside a trajectory so the viewer can label them without re-deriving
    physics. Each extra `trajectory.series[name]` numeric lane is described by a
    `metadata.seriesMetadata[]` record (schema `derived-series/v1`: `name`,
    `kind`, `label`, `description`, optional `units`, `rigor="measured"`, and
    `source="trajectory.series.{name}"`). Discrete happenings are declared as
    `metadata.events[]` markers (schema `event-markers/v1`: `id`, `kind`,
    `label`, `time`, `sampleIndex`, `description`, `rigor="measured"`, and
    optional linked `series` / `values`). The drone export
    (`scripts/generate_drone.py`) records `safety_margin` / `control_magnitude`
    series plus guard-band-firing events; the Kepler
    (`scripts/generate_kepler_problem.py`) and bead-on-rotating-hoop
    (`scripts/generate_bead_on_hoop.py`) exports record backend-sampled
    `kinetic_energy` / `potential_energy` energy-split series. These are
    backend-sampled evidence aligned to the trajectory samples; the
    `rigor="measured"` tag keeps them distinct from certified-numeric enclosures
    and proved results. They are never recomputed physics in the viewer and never
    a proof or certification.
  - Effective-potential manifest entries may declare `plotSource`,
    `turningPointsSource`, and `classificationSource` when a generator exports
    the corresponding backend-owned payload. The Kepler example uses this for
    radial turning points and bound/unbound/critical classification.
  - Wormhole manifest entries may declare `geometry.kind="wormhole-geodesic"`
    with sources for an embedding mesh, embedded geodesic, a `scalar-field`
    `curvature` channel, and measured throat-traversal / geodesic-deviation
    diagnostics under `metadata.wormholeGeometry` / `metadata.diagnostics`. The
    curvature samples are deterministic symbolic evaluations and the entry also
    exposes the field through a top-level `fields` declaration
    (`scalarCurvature`, sourced from `metadata.wormholeGeometry.curvature`). The
    same entry also carries an `effective-potential` lens whose `plotSource`
    (`metadata.potentialPlots[name=wormhole_radial]`) and `classificationSource`
    (`metadata.orbitClassification`) expose the radial throat barrier, turning
    points, and a qualitative traversing/reflected class.
  - Schwarzschild manifest entries may declare
    `geometry.kind="schwarzschild-geodesic"` with sources for a Flamm-paraboloid
    embedding mesh (`surface-mesh`), the geodesic lifted onto that funnel
    (`embedded-polyline`), and a `scalar-field` `curvature` channel under
    `metadata.schwarzschildGeometry`. The mesh and Kretschmann curvature samples
    are deterministic symbolic evaluations sharing one `(r, phi)` grid; the mesh
    stays strictly outside the horizon (`r > r_s`). The 1D radial Ricci /
    Kretschmann profiles under `metadata.curvatureScalars` remain available as
    top-level `fields`. The bound timelike entry also declares
    `geometry.diagnostics.geodesicDeviation`
    (`metadata.diagnostics.geodesicDeviation`): a measured tidal-separation series
    against a nearby equatorial geodesic.
  - Fixed-background manifest entries may declare a `domain` channel
    (`kind="coordinate-domain"`, `source="trajectory.metadata.domain"`). The
    trajectory payload carries the matching `metadata.domain` descriptor: the
    chart name, coordinate list, the validity constraints (e.g. Schwarzschild
    `r > r_s`, wormhole throat radius `> 0`), and the relevant reference radii.
    It documents the fixed-background assumptions; it is not a dynamical
    solution.
  - Static-field manifest entries (`systemKind: "static-field"`): systems whose
    payload is a time-independent field export, not a Lagrangian or first-order
    flow, intentionally omit `physics`, `derivation`, and `dynamics`. They expose
    backend-owned field channels through `fields` plus an optional `fieldModel`
    source summary. The electromagnetic field example uses this path for an
    electric-dipole scalar potential, electric/magnetic vector grids, and
    integrated field-line payloads.
  - Field-evolution manifest entries (`systemKind: "field-evolution"`): analytic
    continuum examples whose primary payload is a sampled field over space and
    time. They intentionally omit particle-dynamics derivations and instead
    declare renderer-owned channels such as `scalar-field-series` with
    `rendererHint: "scalar-field"`. The vibrating-string example exports fixed-end
    normal-mode displacement and a d'Alembert traveling Gaussian packet, plus
    measured energy residual metadata. The membrane example exports rectangular
    sine-mode surfaces, circular Bessel-mode drum surfaces, and animated modal
    superpositions with finite masks for points outside the circular domain. The
    dispersive wave-packet example exports analytic amplitude/intensity fields
    under a quadratic dispersion relation, with measured phase/group velocity and
    envelope-spreading diagnostics.
  - Relativistic-worldline manifest entries
    (`systemKind: "relativistic-worldline"`): proper-time worldlines whose
    trajectory payload carries backend-computed spacetime points, four-velocity
    samples, renderer hints for a Minkowski spacetime diagram, and measured
    invariant residuals such as `proper_interval_rate`. Comparison examples may
    carry multiple endpoint-sharing worldlines plus measured proper-time totals
    under `metadata.worldlines` / `metadata.properTimeComparison`. These are
    sampled diagnostics, not proof or certification.
  - Field-line / streamline integration (`labs/fields/field_lines.py`): integral
    curves of a vector field's direction (`dx/ds = V/|V|`, unit arc length) via the
    shared RK4 step, with deterministic segment seeding, optional forward+backward
    tracing, and clean termination on the domain box, stagnation points, or listed
    singularities. Produces the polylines the `field-lines` export carries.
  - Variable-speed wavefront exports now include backend-computed
    `wavefront-surface` samples carrying ray-bundle points with measured eikonal
    travel time, plus a `scalar-field-series` intensity proxy derived from
    adjacent-ray spreading. Intensity is measured ray-bundle evidence, not a
    solved wave equation.
- Safety and verification:
  - Safe/unsafe sublevel sets and measured trajectory safety reports.
  - Event-based unsafe-set entry detection
    (`SafetySpecification.event_entry_report`, spec in
    `docs/event-detection.md`): entry times located by integrator
    root-finding on the unsafe margin, sharp to integration tolerance rather
    than snapped to a sample grid, built on the reusable
    `integrate_with_events` primitive. Still measured, not validated numerics.
  - Candidate Lyapunov and barrier functions.
  - Continuous and discrete Lyapunov/barrier proof obligations:
    `dV/dt <= 0`, `dB/dt <= 0`, and one-step analogues
    `V(F(k, x)) - V(k, x) <= 0`, `B(F(k, x)) - B(k, x) <= 0`.
  - Candidate generation (`engine/dynamics/candidates.py`, spec in
    `docs/candidate-generation.md`): quadratic Lyapunov candidates from a
    Hurwitz linearization via the Lyapunov equation, sublevel barrier
    candidates from Lyapunov candidates, and measured grid-infimum level
    suggestions.
  - Proof-obligation records and deterministic sampled checks labeled
    `rigor="measured"`.
  - SMT core in `engine.smt`: `lowering` (fail-closed SymPy to SMT-LIB 2,
    exact rationals, first-match `Piecewise`, `sqrt` via a fresh variable plus
    a separate definedness query, automatic `QF_LRA`/`QF_NRA`), `query`
    (`Query`, `Verdict`, witnesses), `solvers` (Z3 and cvc5 on the same text,
    fixed seed, rlimits, every `sat` model re-validated by exact
    substitution), `standing` (condition and claim standing, `surveyed`/`open` for a compound survey,
    vacuity, disagreement flagged), `bmc` (bounded search at sample times and
    between samples, exact trace replay), `induction` (one invariant-condition
    builder for the sample-time and continuous-time lemmas; k-induction),
    `chc` (Z3 Spacer as an untrusted proposer, always re-checked), `infer`
    (template loop: `QF_LIA` learner, z3 verifier, both-solver acceptance,
    every iteration recorded), `envelope` (invariant-or-trace probes and
    bisection; bisection assumes a single boundary, which is not proved),
    `recast` (exact `sin`/`cos` to `s`, `c` on `s^2 + c^2 = 1`) and `records`
    (query and verdict records shared by the packages). Every claim carries
    witness queries; it is closed only when each has a validated model.
  - Sampled-data lane: `engine.sampled.exact_zoh` (exact sample map and flow
    with `tau` free for affine plants with nilpotent linear part; anything
    else is refused), `engine.sampled.loop` (piecewise law at the sample, held
    input encoded as `u = law(x)`, disturbance held per interval),
    `engine.sampled.compose` (structural decoupling into groups) and
    `engine.properties.sampled` (initiation, consecution and between-samples
    safety; lemma and side conditions in the module docstring).
  - Continuous-time lane: `LagrangianSystem.to_first_order(forces=,
    dissipation=)` (Rayleigh dissipation; records the positive-definite mass
    matrix as a `SideCondition`; refuses explicit time), `energy_balance`
    (`dE/dt = qdot . Q`, `holds` or `inconclusive`), and
    `HamiltonianSystem.to_first_order()`. `engine.properties.{lyapunov,
    barrier,conserved}` pose, each with its lemma in the module docstring:
    strict-form region of attraction on a compact box/circle domain, global
    stability for homogeneous quadratic `V`, LaSalle form (non-increase posed
    on all of `D`), strict and exponential barriers (both refute
    `B = x^2, x' = 1`), and `L_f I = 0`. `engine.stability` has the exact
    rational Lyapunov equation, energy candidates, level bisection with a
    measured comparison and counterexample-guided synthesis.
  - The front door, `engine/verify.py`: claim values `BoundedSafety`,
    `Invariance`, `SampledSafety`, `Envelope`, `Composition`,
    `RegionOfAttraction`, `GlobalStability`, `Barrier`, `Conserved` (with
    `LevelSearch` for bisected levels) and `verify(claim) -> Result`
    (statement, reduction, side conditions, standing, vacuity, queries,
    verdicts, counterexample, evidence, parts). Tested on systems that appear
    in no case study (`tests/test_verify_fresh_systems.py`).
  - The compact package, `engine/package.py`: `verification-result/v1`, one
    `result.json` plus `smt/*.smt2` per study (spec in
    `docs/verification-result.md`); the reader re-checks every hash and
    recomputes every standing and vacuity. `engine/figures.py` computes 2-D
    slice figure data (grids, vector field, level sets, polytopes, measured
    trajectories, counterexample arcs), floats for illustration only.
  - Case studies, `casestudies/` (`python -m casestudies`, `make
    casestudies`): `double_integrator`, `drone`, `controlled_spring`,
    `damped_pendulum`, `van_der_pol`, `lorenz`; each one small declarative
    file. Standings (pinned Z3 5.4.1, cvc5 1.4.2): double integrator safe at
    all times at `dt = 1/4` with an inferred invariant (closed by both), `dt`
    probes 1/8, 1/4, 3/8 safe and 1/2, 3/4 unsafe, the explicit set at
    `dt = 1/8` sample-inductive (closed by both) but refuted between samples;
    drone vertical axis and 3-D geofence by composition closed by both, wind
    `|w| <= 1/2` refuted on both axes, keep-out refuted; spring globally
    stable (closed by both); pendulum level 511/256 closed by both, the
    separatrix level 2 refuted, undamped energy conserved; Van der Pol level
    589/256 closed by both, level 3 refuted; Lorenz smallest certified level
    4281875/128 (closed by both).

  Legacy verification packaging (`labs/legacy/`, kept for the current viewer):

  - Backend-agnostic verification-problem IR v4 in `labs.legacy.verification`
    (spec in `docs/verification-ir.md`): continuous and discrete dynamics,
    control/disturbance channels, explicit assumptions, first-class candidate
    certificates locked to `status="candidate"`, and obligations labeled
    `rigor="external-required"`. Viewer-facing verification exports are
    self-contained and include measured `regionGeometry` scalar-field grids plus
    boundary polylines for safe/unsafe/initial/domain regions.
  - Certified-numeric enclosure statuses for selected Tier-1 geofence
    obligations, all still `externalStatus="external-required"`: exact-rational
    interval enclosures close initial containment, guard-partitioned
    forward-invariance / velocity-bound boxes, and a conservative coast-core box
    for the inner-set one-step obligation. Any box whose enclosure does not
    close remains measured-only / external-required, never promoted to a false
    safety verdict.
  - Certified-numeric set-valued enclosures for the horizontal and vertical
    Tier-3 disturbed geofence-axis packages: exact-rational boxes include the
    disturbance parameter (`w1` or `w3`) and close the robust forward-invariance
    and robust velocity-bound obligations over the recorded wind box. Sqrt-bearing
    obstacle/planar robust avoidance remains measured-only until the sqrt
    enclosure path handles it.
  - Certified-numeric sqrt enclosures for the nominal obstacle keep-out and
    geofence∩obstacle packages over a recorded guard-band-interior box
    intersected with the standoff `domainConstraints`. The unconstrained
    rectangle is too loose and includes points outside the standoff predicate;
    the certified-numeric claim is only over the constrained domain. The sqrt
    argument is enclosed exactly, sqrt endpoints use the verified
    outward-rounded mpmath path, and the distance-barrier upper endpoint is
    tightened by the recorded standoff lower bound. Points outside the
    constraint remain measured-only / external-required.
  - Enclosure statuses can record additional domain constraints alongside their
    rectangular box. Constrained certified-numeric producers state claims over
    `box ∩ constraints` explicitly and must still derive sound endpoints through
    the trusted fail-closed evaluator before any status is emitted.
  - The generated cross-package verification summary reports the evidence tier
    per obligation: `certified-numeric` (level 2 enclosure), `measured-only`
    (level 1 sampled evidence), or `external-required` only. It also reports
    reachability handoff artifact counts and worst measured margins separately
    from worst certified enclosure margins. These are catalog fields only;
    certified-numeric remains a sound enclosure under stated assumptions, and a
    reachability handoff is only a non-discharging external-backend input, not
    proof or safety certification.
  - Cross-package certified-status coverage validation audits published
    `certified-numeric` statuses against their referenced obligations, recorded
    verdict/enclosure margins, soundness assumptions, and (where directly
    re-derivable) the trusted fail-closed evaluator enclosure. Refined
    partitioned, constrained-domain, and set-valued disturbance statuses must
    record the assumptions that justify their tighter enclosure. The report
    catalogs which obligations close at level 2; it does not discharge them.
  - Verification packages can include a non-discharging reachability handoff
    component. The component writes a deterministic `reachability/` directory
    with one JSON artifact per exported one-step enclosure obligation plus an
    index. Each artifact carries the discrete dynamics, recorded exact-rational
    box/domain constraints, and obligation for an external validated-numerics
    backend, with `discharges=false` and `externalStatus="external-required"`.
    Package reads validate these handoff artifacts against the IR and their
    referenced enclosure statuses, rejecting drift or any artifact that claims
    discharge.
  - Viewer-renderable verification examples now include
    `upright-pendulum-safety` and `controlled-spring-regulator-safety`, each
    with its own controlled trajectory, region geometry, candidate-certificate
    series, and sampled `proofStatuses`.
  - Viewer verification generation validates each problem's internal
    region-geometry projection/state-axis mappings, embedded trajectory payload,
    internal problem-payload links, certificate comparison baselines, and
    index-to-problem-file summary counts before writing JSON. These are
    export-contract checks only: they keep renderer data coherent but do not
    prove, certify, or discharge any obligation.
  - Measured certificate diagnostics for the viewer
    (`labs/legacy/verification/measured.py`), all `rigor="measured"`: each exported
    controlled trajectory carries time-aligned candidate value (`B(x(t))`) and
    flow-derivative (`dB/dt` from the verification dynamics) `series`, joined
    back to the problem through `certificateSeries`
    (`problemId`, `candidateId`, `obligationIds`, comparison baselines). The
    verification problem exports sampled region-grid `proofStatuses`, one per
    obligation surface, each with a machine-readable status
    (`measured-holds` / `measured-violated` / `external-required`), evaluation
    source, sample count, and worst sampled value/point. These are sampled
    evidence only and keep `externalStatus="external-required"` distinct from
    the sampled status — never a proof or certificate.
  - Adapter capability declarations and target-specific obligation
    classification for future verification backends, including machine-readable
    support checks for target family, dynamics kind, candidate kind, and
    obligation shape features. The inspection stub advertises no discharge
    capability and records required external support in diagnostics.
  - SOS-polynomial structural requirement diagnostics for future certificate
    adapters. These check polynomial compatibility only; they do not attempt or
    record proof discharge.
  - Controlled-discrete Lyapunov/barrier verification exports that derive
    obligations on the closed-loop map while preserving the original
    open-loop controlled dynamics, admissible input bounds, and symbolic
    feedback law metadata. The backend inspection artifact script includes a
    controlled-discrete Lyapunov fixture so this path is covered outside
    unit-only IR tests.
  - Stub inspection adapter (`labs/legacy/verification/inspection_adapter.py`) that
    consumes the IR and writes canonical problem JSON, a human-readable
    inspection report, and a machine-readable inspection outcome JSON with
    typed diagnostics. The export script also writes a deterministic inspection
    artifact index for backend-only discovery. It records no proof results.

In-engine decisions are SMT results only: a `closed` claim means Z3 and/or
cvc5 returned `unsat` on every stated query, a `refuted` claim carries an
exactly re-validated, replayed model. They are solver results on the stated
queries, not kernel-checked proofs; legacy obligations keep
`external-required`. Broad validated numerics remain out of scope.

## Registered Viewer Examples

31 systems, in `scripts/registry.py` gallery order:

- Core (`systems/`): simple pendulum, geodesic on a sphere, electron in a
  magnetic field, uniform gravitational field, ideal spring, coupled
  oscillators, Kepler problem, bead on a rotating hoop, double pendulum,
  geofenced drone, N-body gravity, free asymmetric top, heavy symmetric top,
  Lorenz attractor, Hénon-Heiles, vibrating string, membrane modes, dispersive
  wave packet, relativistic particle in a potential.
- Labs (`labs/systems/`): geodesic on a surface of revolution, Schwarzschild
  geodesic, Ellis wormhole geodesic, electromagnetic field, scalar field
  density, variable-speed wavefront, relativistic free particle, relativistic
  cyclotron, crossed E x B drift, relativistic charged particle, twin paradox,
  uniform proper acceleration.

Backend-only examples include controlled pendulum and controlled spring
safety/certificate candidates and metric-geometry reference systems.

## Scope

- In: engine abstractions, symbolic system definitions, generator helpers,
  manifest/export contracts, diagnostics, safety metadata, verification IR,
  backend tests, and renderer-hint production.
- Out: TypeScript rendering behavior, UI controls, layout, and Playwright-only
  visual polish. Those belong in `docs/FRONTEND.md`.

## Fourier Lesson Export

`uv run python -m labs.scripts.generate_fourier_lab` writes `fourier_lab.json` to the normal
generated-data locations. `labs.export.fourier_lesson.FourierLessonBundle`
validates unique lessons and finite JSON data and carries the normalization
conventions in the payload. The transform lesson's translate/modulate/dilate
examples include an additive closed-form `frames` parameter sweep (still
`fourier-lessons/v1`) so the viewer can animate those operations without
re-deriving them. Sampled quadrature and errors are numerical evidence, not
proofs of convergence. See `docs/FOURIER_LAB.md`.

## Verification

Current backend baseline (Python 3.12 via `uv`, see `uv.lock`):

```sh
uv run pytest -q          # or: make test       (tests/, labs/tests/, labs/legacy/tests/)
uv run pytest -q tests    # or: make test-core
```

Latest known result: `1344 passed` (443 core, 609 labs, 292 legacy).

Use focused tests while iterating:

```sh
uv run pytest tests/test_controlled_dynamics.py tests/test_discrete_dynamics.py -q
uv run pytest tests/test_verify_fresh_systems.py tests/test_package.py -q
uv run pytest tests/test_event_detection.py -q
uv run pytest tests/test_casestudies.py -q
uv run pytest tests/test_symplectic_integrators.py -q
```

Regenerate data when backend output changes:

```sh
make data          # uv run python -m scripts.generate_all_examples
make casestudies   # uv run python -m casestudies (verification-result/v1)
make legacy-data   # uv run python -m labs.legacy.scripts.generate_verification_problems
uv run python -m labs.scripts.generate_blackhole_demo
```

Export verification-problem inspection artifacts (backend-only, ignored under
`data/generated/`). This writes per-problem JSON/Markdown/outcome artifacts and
`inspection-artifacts.index.json`:

```sh
uv run python -m labs.legacy.scripts.export_verification_problems
```

Generated outputs under `data/generated/` and `viewer/public/data/*.json` are
ignored and should not be committed.

## Next Work

The verification core, its front door and the six case studies have landed
(see `docs/VISION.md`). Next is the frontend (Phase 5, `task-queue.md`): the
viewer reads `verification-result/v1`, after which the legacy packaging in
`labs/legacy/` is no longer on any path.
