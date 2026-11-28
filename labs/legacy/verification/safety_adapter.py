"""Adapter from safety certificate candidates to verification-problem IR."""

from __future__ import annotations

import re
from typing import Any, Mapping, Sequence

import sympy as sp

from engine.dynamics.controlled import ControlledFirstOrderSystem
from engine.dynamics.discrete import ControlledDiscreteSystem, DiscreteSystem
from engine.dynamics.first_order import FirstOrderSystem
from engine.dynamics.safety import (
    BarrierCandidate,
    LyapunovCandidate,
    ProofObligation,
    SafetySpecification,
    SublevelSet,
)
from labs.legacy.verification.ir import (
    AssumptionSpec,
    CandidateSpec,
    ObligationSpec,
    ParameterSpec,
    RegionSpec,
    VariableSpec,
    VerificationProblem,
    exact_rational_text,
    problem_from_parts,
)
from labs.legacy.verification.sympy_codec import expression_spec
from labs.legacy.verification.system_codec import (
    dynamics_spec_from_controlled,
    dynamics_spec_from_controlled_discrete,
    dynamics_spec_from_discrete,
    dynamics_spec_from_system,
)

_SOURCE = "engine.dynamics.safety"
_DEFAULT_NOTE = (
    "Verification-problem IR only: obligations require external sound discharge; "
    "sampled checks are measured evidence, not certification."
)


def _slug(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return slug or "item"


def _unique_slug(text: str, used: set[str]) -> str:
    base = _slug(text)
    candidate = base
    index = 2
    while candidate in used:
        candidate = f"{base}-{index}"
        index += 1
    used.add(candidate)
    return candidate


def _region_key(region: SublevelSet) -> tuple[str, str, float]:
    return (region.name, sp.srepr(sp.sympify(region.expression)), float(region.level))


def _metadata(metadata: Mapping[str, Any] | None) -> dict[str, Any]:
    payload = {
        "status": "candidate",
        "note": _DEFAULT_NOTE,
    }
    if metadata is not None:
        payload.update(dict(metadata))
    return payload


def _state_from_obligations(obligations: Sequence[ProofObligation]) -> tuple[sp.Symbol, ...]:
    if not obligations:
        raise ValueError("at least one proof obligation is required")
    state = obligations[0].state
    for obligation in obligations:
        if obligation.state != state:
            raise ValueError("all obligations must share the same state")
    return state


def _assumption_from_parameter(symbol: sp.Symbol) -> AssumptionSpec | None:
    comparison: str | None = None
    label: str | None = None
    if symbol.is_positive:
        comparison = ">"
        label = "positive"
    elif symbol.is_nonnegative:
        comparison = ">="
        label = "nonnegative"
    elif symbol.is_negative:
        comparison = "<"
        label = "negative"
    elif symbol.is_nonpositive:
        comparison = "<="
        label = "nonpositive"
    elif symbol.is_nonzero:
        comparison = "!="
        label = "nonzero"

    if comparison is None or label is None:
        return None
    return AssumptionSpec(
        id=_slug(f"parameter-{symbol.name}-{label}"),
        name=f"{symbol.name} is {label}",
        role="parameter-domain",
        expression=expression_spec(symbol),
        comparison=comparison,
        rhs=0.0,
        variables=(symbol.name,),
        description="Parameter-domain assumption made explicit for external discharge.",
    )


def _parameter_assumptions(
    symbols: Sequence[sp.Symbol],
    explicit: Sequence[AssumptionSpec],
) -> tuple[AssumptionSpec, ...]:
    assumptions = list(explicit)
    used = {assumption.id for assumption in assumptions}
    for symbol in symbols:
        assumption = _assumption_from_parameter(symbol)
        if assumption is not None and assumption.id not in used:
            assumptions.append(assumption)
            used.add(assumption.id)
    return tuple(assumptions)


ClosedSystem = FirstOrderSystem | DiscreteSystem
OpenLoopSystem = ControlledFirstOrderSystem | ControlledDiscreteSystem


def _dynamics_spec(system: ClosedSystem):
    if isinstance(system, DiscreteSystem):
        return dynamics_spec_from_discrete(system)
    return dynamics_spec_from_system(system)


def _open_loop_dynamics_spec(system: OpenLoopSystem):
    if isinstance(system, ControlledDiscreteSystem):
        return dynamics_spec_from_controlled_discrete(system)
    return dynamics_spec_from_controlled(system)


def _system_free_symbols(system: ClosedSystem | OpenLoopSystem) -> set[sp.Symbol]:
    if isinstance(system, DiscreteSystem):
        free: set[sp.Symbol] = set()
        for expression in system.update:
            free.update(sp.sympify(expression).free_symbols)
        free.discard(system.step)
        return free
    if isinstance(system, ControlledDiscreteSystem):
        free = set()
        for expression in system.update:
            free.update(sp.sympify(expression).free_symbols)
        free -= set(system.state)
        free -= set(system.controls)
        free -= set(system.disturbances)
        free.discard(system.step)
        return free
    if isinstance(system, ControlledFirstOrderSystem):
        free = set()
        for expression in system.rhs:
            free.update(sp.sympify(expression).free_symbols)
        free -= set(system.state)
        free -= set(system.controls)
        free -= set(system.disturbances)
        free.discard(system.time)
        return free

    free = set()
    for expression in system.rhs:
        free.update(sp.sympify(expression).free_symbols)
    free.discard(system.time)
    return free


def _law_metadata(
    control_law: Mapping[sp.Symbol, sp.Expr | float],
    disturbance_law: Mapping[sp.Symbol, sp.Expr | float] | None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "control": {
            symbol.name: expression_spec(sp.sympify(expression)).to_dict()
            for symbol, expression in sorted(
                control_law.items(),
                key=lambda item: item[0].name,
            )
        }
    }
    if disturbance_law:
        payload["disturbance"] = {
            symbol.name: expression_spec(sp.sympify(expression)).to_dict()
            for symbol, expression in sorted(
                disturbance_law.items(), key=lambda item: item[0].name
            )
        }
    return payload


def _with_feedback_metadata(
    metadata: Mapping[str, Any] | None,
    control_law: Mapping[sp.Symbol, sp.Expr | float],
    disturbance_law: Mapping[sp.Symbol, sp.Expr | float] | None,
) -> dict[str, Any]:
    payload = dict(metadata or {})
    payload["feedbackLaw"] = _law_metadata(control_law, disturbance_law)
    return payload


def verification_problem_from_obligations(
    name: str,
    obligations: Sequence[ProofObligation],
    *,
    system: ClosedSystem | None = None,
    open_loop_system: OpenLoopSystem | None = None,
    candidate: LyapunovCandidate | BarrierCandidate | None = None,
    specification: SafetySpecification | None = None,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    obligation_assumptions: Mapping[str, Sequence[str]] | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    """Package proof obligations as a backend-agnostic verification problem.

    ``system`` is the (closed-loop) model the obligations were derived along
    and is encoded as the problem dynamics; ``candidate`` is the certificate
    candidate that generated the obligations and is linked to all of them.
    The resulting problem records claims for external discharge; it does not
    include proof results and does not mark any obligation certified.

    ``obligation_assumptions`` optionally states which assumptions each
    obligation depends on, keyed by the obligation's name. When omitted, every
    assumption links to every obligation (the historical behavior). When given,
    an obligation references the explicit assumptions named for it, and any
    parameter-domain assumptions (which are global facts about the parameters)
    still attach to every obligation.
    """

    obligation_tuple = tuple(obligations)
    state = _state_from_obligations(obligation_tuple)
    if specification is not None and specification.state != state:
        raise ValueError("specification state must match the obligation state")
    if system is not None and system.state != state:
        raise ValueError("system state must match the obligation state")
    if open_loop_system is not None and open_loop_system.state != state:
        raise ValueError("open-loop system state must match the obligation state")
    if candidate is not None and candidate.state != state:
        raise ValueError("candidate state must match the obligation state")

    variables = tuple(
        VariableSpec(name=symbol.name, latex=sp.latex(symbol))
        for symbol in state
    )

    used_region_ids: set[str] = set()
    region_ids_by_key: dict[tuple[str, str, float], str] = {}
    regions: list[RegionSpec] = []

    def register_region(region: SublevelSet, role: str) -> str:
        if region.state != state:
            raise ValueError("all regions must share the obligation state")
        key = _region_key(region)
        if key in region_ids_by_key:
            return region_ids_by_key[key]
        region_id = _unique_slug(f"{role}-{region.name}", used_region_ids)
        region_ids_by_key[key] = region_id
        regions.append(
            RegionSpec(
                id=region_id,
                name=region.name,
                kind="sublevel",
                role=role,
                variables=tuple(symbol.name for symbol in state),
                expression=expression_spec(region.expression),
                level=float(region.level),
                level_exact=exact_rational_text(region.level),
            )
        )
        return region_id

    if specification is not None:
        register_region(specification.safe_set, "safe")
        if specification.initial_set is not None:
            register_region(specification.initial_set, "initial")
        for unsafe in specification.unsafe_sets:
            register_region(unsafe, "unsafe")

    for obligation in obligation_tuple:
        if obligation.region is not None:
            register_region(obligation.region, "domain")

    free_symbols: set[sp.Symbol] = set()
    for obligation in obligation_tuple:
        free_symbols.update(sp.sympify(obligation.expression).free_symbols)
        if obligation.region is not None:
            free_symbols.update(sp.sympify(obligation.region.expression).free_symbols)
    if system is not None:
        free_symbols.update(_system_free_symbols(system))
    if open_loop_system is not None:
        free_symbols.update(_system_free_symbols(open_loop_system))
    if candidate is not None:
        free_symbols.update(sp.sympify(candidate.function).free_symbols)
    if specification is not None:
        safety_regions = [specification.safe_set, *specification.unsafe_sets]
        if specification.initial_set is not None:
            safety_regions.append(specification.initial_set)
        for region in safety_regions:
            free_symbols.update(sp.sympify(region.expression).free_symbols)

    state_symbols = set(state)
    substitution_values = substitutions or {}
    parameter_symbols = sorted(
        (free_symbols | set(substitution_values)) - state_symbols,
        key=lambda symbol: symbol.name,
    )
    parameters = tuple(
        ParameterSpec(
            name=symbol.name,
            latex=sp.latex(symbol),
            value=(
                float(substitution_values[symbol])
                if symbol in substitution_values
                else None
            ),
        )
        for symbol in parameter_symbols
    )
    assumption_specs = _parameter_assumptions(parameter_symbols, assumptions)
    all_assumption_ids = tuple(assumption.id for assumption in assumption_specs)
    explicit_assumption_ids = {assumption.id for assumption in assumptions}
    # Parameter-domain assumptions are global facts about the parameters, so they
    # attach to every obligation even when per-obligation linking is requested.
    global_assumption_ids = tuple(
        assumption_id
        for assumption_id in all_assumption_ids
        if assumption_id not in explicit_assumption_ids
    )

    obligation_names = {obligation.name for obligation in obligation_tuple}
    if obligation_assumptions is not None:
        known_assumption_ids = set(all_assumption_ids)
        for obligation_name, assumption_ids in obligation_assumptions.items():
            if obligation_name not in obligation_names:
                raise ValueError(
                    "obligation assumption map references unknown obligation: "
                    f"{obligation_name!r}"
                )
            unknown = set(assumption_ids) - known_assumption_ids
            if unknown:
                raise ValueError(
                    f"obligation {obligation_name!r} references unknown assumption "
                    f"ids: {sorted(unknown)}"
                )

    def _assumption_ids_for(obligation: ProofObligation) -> tuple[str, ...]:
        if obligation_assumptions is None:
            return all_assumption_ids
        linked = list(global_assumption_ids)
        for assumption_id in obligation_assumptions.get(obligation.name, ()):
            if assumption_id not in linked:
                linked.append(assumption_id)
        return tuple(linked)

    used_obligation_ids: set[str] = set()
    obligation_specs = []
    for obligation in obligation_tuple:
        region_id = None
        if obligation.region is not None:
            region_id = region_ids_by_key[_region_key(obligation.region)]
        obligation_specs.append(
            ObligationSpec(
                id=_unique_slug(obligation.name, used_obligation_ids),
                name=obligation.name,
                expression=expression_spec(obligation.expression),
                comparison=obligation.comparison,
                rhs=0.0,
                rhs_exact="0",
                region_id=region_id,
                excluded_points=(
                    (tuple(float(value) for value in obligation.excluded_point),)
                    if obligation.excluded_point is not None
                    else ()
                ),
                assumption_ids=_assumption_ids_for(obligation),
                description=obligation.description,
            )
        )

    candidates: tuple[CandidateSpec, ...] = ()
    if candidate is not None:
        if isinstance(candidate, LyapunovCandidate):
            kind = "lyapunov"
            equilibrium = tuple(float(value) for value in candidate.equilibrium)
            candidate_region = candidate.domain
        else:
            kind = "barrier"
            equilibrium = None
            candidate_region = candidate.candidate_region()
        region_id = None
        if candidate_region is not None:
            region_id = region_ids_by_key.get(_region_key(candidate_region))
        candidates = (
            CandidateSpec(
                id=_slug(candidate.name),
                name=candidate.name,
                kind=kind,
                expression=expression_spec(candidate.function),
                obligation_ids=tuple(spec.id for spec in obligation_specs),
                equilibrium=equilibrium,
                region_id=region_id,
            ),
        )

    metadata_payload = _metadata(metadata)
    system_id = metadata_payload.get("system")
    if system_id is not None and not isinstance(system_id, str):
        raise ValueError("verification metadata system must be a string")

    return problem_from_parts(
        id=_slug(name),
        name=name,
        source=_SOURCE,
        system=system_id,
        variables=variables,
        parameters=parameters,
        regions=regions,
        obligations=obligation_specs,
        assumptions=assumption_specs,
        dynamics=None if system is None else _dynamics_spec(system),
        open_loop_dynamics=(
            None if open_loop_system is None else _open_loop_dynamics_spec(open_loop_system)
        ),
        candidates=candidates,
        metadata=metadata_payload,
    )


def verification_problem_from_barrier(
    name: str,
    system: FirstOrderSystem,
    candidate: BarrierCandidate,
    *,
    specification: SafetySpecification | None = None,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    obligation_assumptions: Mapping[str, Sequence[str]] | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    return verification_problem_from_obligations(
        name,
        candidate.proof_obligations(system, specification),
        system=system,
        candidate=candidate,
        specification=specification,
        substitutions=substitutions,
        assumptions=assumptions,
        obligation_assumptions=obligation_assumptions,
        metadata=metadata,
    )


def verification_problem_from_discrete_barrier(
    name: str,
    system: DiscreteSystem,
    candidate: BarrierCandidate,
    *,
    specification: SafetySpecification | None = None,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    return verification_problem_from_obligations(
        name,
        candidate.discrete_proof_obligations(system, specification),
        system=system,
        candidate=candidate,
        specification=specification,
        substitutions=substitutions,
        assumptions=assumptions,
        metadata=metadata,
    )


def verification_problem_from_controlled_discrete_barrier(
    name: str,
    system: ControlledDiscreteSystem,
    control_law: Mapping[sp.Symbol, sp.Expr | float],
    candidate: BarrierCandidate,
    *,
    disturbance_law: Mapping[sp.Symbol, sp.Expr | float] | None = None,
    specification: SafetySpecification | None = None,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    closed = system.closed_loop(control_law, disturbance_law)
    return verification_problem_from_obligations(
        name,
        candidate.discrete_proof_obligations(closed, specification),
        system=closed,
        open_loop_system=system,
        candidate=candidate,
        specification=specification,
        substitutions=substitutions,
        assumptions=assumptions,
        metadata=_with_feedback_metadata(metadata, control_law, disturbance_law),
    )


def verification_problem_from_lyapunov(
    name: str,
    system: FirstOrderSystem,
    candidate: LyapunovCandidate,
    *,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    return verification_problem_from_obligations(
        name,
        candidate.proof_obligations(system),
        system=system,
        candidate=candidate,
        substitutions=substitutions,
        assumptions=assumptions,
        metadata=metadata,
    )


def verification_problem_from_discrete_lyapunov(
    name: str,
    system: DiscreteSystem,
    candidate: LyapunovCandidate,
    *,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    return verification_problem_from_obligations(
        name,
        candidate.discrete_proof_obligations(system),
        system=system,
        candidate=candidate,
        substitutions=substitutions,
        assumptions=assumptions,
        metadata=metadata,
    )


def verification_problem_from_controlled_discrete_lyapunov(
    name: str,
    system: ControlledDiscreteSystem,
    control_law: Mapping[sp.Symbol, sp.Expr | float],
    candidate: LyapunovCandidate,
    *,
    disturbance_law: Mapping[sp.Symbol, sp.Expr | float] | None = None,
    substitutions: Mapping[sp.Symbol, float] | None = None,
    assumptions: Sequence[AssumptionSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    closed = system.closed_loop(control_law, disturbance_law)
    return verification_problem_from_obligations(
        name,
        candidate.discrete_proof_obligations(closed),
        system=closed,
        open_loop_system=system,
        candidate=candidate,
        substitutions=substitutions,
        assumptions=assumptions,
        metadata=_with_feedback_metadata(metadata, control_law, disturbance_law),
    )
