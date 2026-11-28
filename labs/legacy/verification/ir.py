"""Serializable verification-problem intermediate representation.

The IR describes obligations that an external sound method may try to
discharge. It never marks a claim certified. Since v4 it may also carry SMT
queries, the Z3/cvc5 verdicts on them and the claim standing recomputed from
those verdicts (:mod:`engine.smt.records`); obligations
themselves stay ``external-required``.
"""

from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
import json
from pathlib import Path
from typing import Any, Mapping, Sequence

from engine.smt.records import QuerySpec, VerdictSpec
from labs.legacy.verification.smt_records import ClaimSpec, validate_smt_records

SCHEMA_VERSION = "verification-problem/v4"
SCHEMA_VERSION_V3 = "verification-problem/v3"
# Readers accept both; v3 payloads are read as v4 with no SMT records.
READABLE_SCHEMA_VERSIONS = (SCHEMA_VERSION_V3, SCHEMA_VERSION)

_ORDER_COMPARISONS = ("<=", "<", ">=", ">")
_ASSUMPTION_COMPARISONS = (*_ORDER_COMPARISONS, "=", "!=")
_PROOF_STATUSES = ("external-required", "measured-holds", "measured-violated")

# Rigor level 2: a sound interval enclosure over a stated box under recorded
# soundness assumptions. Strictly distinct from "measured" (level 1, sampling)
# and from any external "proved" / "certified" result (level 3).
RIGOR_CERTIFIED_NUMERIC = "certified-numeric"
_ENCLOSURE_VERDICTS = ("certified-holds", "certified-violated")
_DEFAULT_ENCLOSURE_NOTE = (
    "Sound interval enclosure over the stated box under the recorded soundness "
    "assumptions (rigor level 2). Not a proof and not an external certificate; "
    "the obligation still requires external discharge to be proved."
)


def _require(data: Mapping[str, Any], key: str, owner: str) -> Any:
    """Fetch a required key, raising a clear ``ValueError`` if it is absent."""

    if not isinstance(data, Mapping):
        raise ValueError(f"{owner} payload must be a mapping")
    if key not in data:
        raise ValueError(f"{owner} payload missing required key {key!r}")
    return data[key]


def _floats(values: Any) -> tuple[float, ...]:
    return tuple(float(value) for value in values)


# Largest denominator a float threshold may have to be read as exact when no
# exact-rational string accompanies it (see ``exact_threshold``).
MAX_DYADIC_DENOMINATOR = 2**20


def exact_rational_text(value: Any) -> str | None:
    """Exact ``p`` or ``p/q`` text for an exact rational value, else ``None``.

    Accepts SymPy numbers, ``Fraction`` and ``int``; a ``float`` only when its
    exact binary value is a dyadic rational with denominator at most
    :data:`MAX_DYADIC_DENOMINATOR` (``0.25`` is ``1/4``; ``0.1`` is refused).
    Irrational SymPy numbers such as ``sqrt(2)/4`` give ``None``.
    """

    import sympy as sp

    if isinstance(value, bool):
        raise ValueError("a boolean is not a threshold")
    if isinstance(value, sp.Float):
        value = float(value)
    if isinstance(value, float):
        exact = Fraction(value)
        if exact.denominator > MAX_DYADIC_DENOMINATOR:
            return None
    elif isinstance(value, (int, Fraction)):
        exact = Fraction(value)
    else:
        number = sp.sympify(value)
        if not isinstance(number, sp.Rational):
            return None
        exact = Fraction(int(number.p), int(number.q))
    return str(exact.numerator) if exact.denominator == 1 else f"{exact.numerator}/{exact.denominator}"


def _check_exact(owner: str, value: float, exact: str | None) -> None:
    if exact is None:
        return
    try:
        parsed = Fraction(exact)
    except (ValueError, ZeroDivisionError) as error:
        raise ValueError(f"{owner} exact value {exact!r} is not rational text") from error
    if exact != (str(parsed.numerator) if parsed.denominator == 1 else f"{parsed.numerator}/{parsed.denominator}"):
        raise ValueError(f"{owner} exact value {exact!r} must be in lowest terms 'p' or 'p/q'")
    if float(parsed) != float(value):
        raise ValueError(f"{owner} exact value {exact!r} disagrees with its float {value!r}")


def exact_threshold(value: float, exact: str | None, owner: str) -> Fraction:
    """The exact value of a stored threshold.

    The exact-rational string wins when present. Without it, a float is used
    only if its exact binary value is a dyadic rational with a small
    denominator; any other float (``0.1``, ``sqrt(2)/4`` rounded) is refused
    rather than silently read as its binary approximation.
    """

    if exact is not None:
        _check_exact(owner, value, exact)
        return Fraction(exact)
    text = exact_rational_text(float(value))
    if text is None:
        raise ValueError(
            f"{owner} threshold {value!r} has no exact-rational field and is not a "
            f"dyadic rational with denominator <= {MAX_DYADIC_DENOMINATOR}; refusing "
            "to read its binary approximation as exact"
        )
    return Fraction(text)


@dataclass(frozen=True)
class ExpressionSpec:
    """A symbolic expression encoded for transport, not execution."""

    format: str
    source: str
    display: str
    latex: str

    def to_dict(self) -> dict[str, str]:
        return {
            "format": self.format,
            "source": self.source,
            "display": self.display,
            "latex": self.latex,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ExpressionSpec":
        return cls(
            format=_require(data, "format", "expression"),
            source=_require(data, "source", "expression"),
            display=_require(data, "display", "expression"),
            latex=_require(data, "latex", "expression"),
        )


@dataclass(frozen=True)
class EnclosureDomainConstraintSpec:
    """A recorded constraint restricting an enclosure status' certified domain.

    A certified enclosure may be over a rectangular ``box`` alone, or over that
    box intersected with additional constraints such as an annular standoff
    predicate. Recording the constraint is part of the claim: downstream
    validators and tests must sample/evaluate inside the constrained domain, not
    silently treat the entire box as certified.
    """

    id: str
    expression: ExpressionSpec
    comparison: str
    rhs: float = 0.0
    variables: tuple[str, ...] = ()
    description: str = ""

    def __post_init__(self) -> None:
        if not self.id:
            raise ValueError("enclosure domain constraint id must be non-empty")
        if self.comparison not in _ASSUMPTION_COMPARISONS:
            raise ValueError(
                "enclosure domain constraint comparison must be one of "
                "<=, <, >=, >, =, !="
            )
        if not self.variables:
            raise ValueError(
                "enclosure domain constraint must record the variables it depends on"
            )
        if len(set(self.variables)) != len(self.variables):
            raise ValueError(
                "enclosure domain constraint variables must be unique"
            )

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "expression": self.expression.to_dict(),
            "comparison": self.comparison,
            "rhs": self.rhs,
            "variables": list(self.variables),
        }
        if self.description:
            payload["description"] = self.description
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "EnclosureDomainConstraintSpec":
        return cls(
            id=_require(data, "id", "enclosure domain constraint"),
            expression=ExpressionSpec.from_dict(
                _require(data, "expression", "enclosure domain constraint")
            ),
            comparison=_require(data, "comparison", "enclosure domain constraint"),
            rhs=float(data.get("rhs", 0.0)),
            variables=tuple(data.get("variables", ())),
            description=data.get("description", ""),
        )


@dataclass(frozen=True)
class VariableSpec:
    name: str
    latex: str

    def to_dict(self) -> dict[str, str]:
        return {"name": self.name, "latex": self.latex}

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "VariableSpec":
        return cls(name=_require(data, "name", "variable"), latex=_require(data, "latex", "variable"))


@dataclass(frozen=True)
class ParameterSpec:
    name: str
    latex: str
    value: float | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"name": self.name, "latex": self.latex}
        if self.value is not None:
            payload["value"] = self.value
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ParameterSpec":
        value = data.get("value")
        return cls(
            name=_require(data, "name", "parameter"),
            latex=_require(data, "latex", "parameter"),
            value=None if value is None else float(value),
        )


@dataclass(frozen=True)
class InputSpec:
    """A control or disturbance channel, optionally interval-bounded."""

    name: str
    latex: str
    role: str
    lower: float | None = None
    upper: float | None = None

    def __post_init__(self) -> None:
        if self.role not in ("control", "disturbance"):
            raise ValueError("input role must be 'control' or 'disturbance'")
        if self.lower is not None and self.upper is not None and self.lower > self.upper:
            raise ValueError("input lower bound must not exceed the upper bound")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "name": self.name,
            "latex": self.latex,
            "role": self.role,
        }
        if self.lower is not None:
            payload["lower"] = self.lower
        if self.upper is not None:
            payload["upper"] = self.upper
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "InputSpec":
        lower = data.get("lower")
        upper = data.get("upper")
        return cls(
            name=_require(data, "name", "input"),
            latex=_require(data, "latex", "input"),
            role=_require(data, "role", "input"),
            lower=None if lower is None else float(lower),
            upper=None if upper is None else float(upper),
        )


@dataclass(frozen=True)
class DynamicsSpec:
    """The model the obligations were derived along.

    ``state`` lists variable names in order. For ``kind="continuous"``,
    ``rhs[i]`` is the time derivative of ``state[i]`` and ``time_variable``
    is the time symbol. For ``kind="discrete"``, ``rhs[i]`` is the update
    expression for ``state[i]`` and ``time_variable`` is the step symbol.
    Inputs are open control/disturbance channels; a closed-loop system has
    none.
    """

    kind: str
    time_variable: str
    state: tuple[str, ...]
    rhs: tuple[ExpressionSpec, ...]
    inputs: tuple[InputSpec, ...] = ()

    def __post_init__(self) -> None:
        if self.kind not in ("continuous", "discrete"):
            raise ValueError("v2 dynamics must have kind 'continuous' or 'discrete'")
        if not self.state:
            raise ValueError("dynamics state must be non-empty")
        if len(self.state) != len(self.rhs):
            raise ValueError("dynamics state and expressions must have the same length")
        names = [self.time_variable, *self.state, *(spec.name for spec in self.inputs)]
        if len(names) != len(set(names)):
            raise ValueError(
                "dynamics independent variable, state, and input names must be disjoint"
            )

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "kind": self.kind,
            "state": list(self.state),
            "inputs": [input_spec.to_dict() for input_spec in self.inputs],
        }
        if self.kind == "continuous":
            payload["timeVariable"] = self.time_variable
            payload["rhs"] = [expression.to_dict() for expression in self.rhs]
        else:
            payload["stepVariable"] = self.time_variable
            payload["update"] = [expression.to_dict() for expression in self.rhs]
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "DynamicsSpec":
        kind = _require(data, "kind", "dynamics")
        if kind == "continuous":
            time_variable = _require(data, "timeVariable", "continuous dynamics")
            rhs_key = "rhs"
        elif kind == "discrete":
            time_variable = _require(data, "stepVariable", "discrete dynamics")
            rhs_key = "update"
        else:
            raise ValueError("dynamics kind must be 'continuous' or 'discrete'")
        return cls(
            kind=kind,
            time_variable=time_variable,
            state=tuple(_require(data, "state", "dynamics")),
            rhs=tuple(ExpressionSpec.from_dict(item) for item in _require(data, rhs_key, "dynamics")),
            inputs=tuple(InputSpec.from_dict(item) for item in data.get("inputs", ())),
        )


@dataclass(frozen=True)
class CandidateSpec:
    """A candidate certificate; a proposal until externally accepted."""

    id: str
    name: str
    kind: str
    expression: ExpressionSpec
    obligation_ids: tuple[str, ...]
    equilibrium: tuple[float, ...] | None = None
    region_id: str | None = None
    status: str = "candidate"

    def __post_init__(self) -> None:
        if self.kind not in ("lyapunov", "barrier"):
            raise ValueError("candidate kind must be 'lyapunov' or 'barrier'")
        if self.status != "candidate":
            raise ValueError("candidates must keep status='candidate'")
        if not self.obligation_ids:
            raise ValueError("candidate must reference its proof obligations")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "status": self.status,
            "expression": self.expression.to_dict(),
            "obligationIds": list(self.obligation_ids),
        }
        if self.equilibrium is not None:
            payload["equilibrium"] = list(self.equilibrium)
        if self.region_id is not None:
            payload["regionId"] = self.region_id
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "CandidateSpec":
        equilibrium = data.get("equilibrium")
        return cls(
            id=_require(data, "id", "candidate"),
            name=_require(data, "name", "candidate"),
            kind=_require(data, "kind", "candidate"),
            expression=ExpressionSpec.from_dict(_require(data, "expression", "candidate")),
            obligation_ids=tuple(_require(data, "obligationIds", "candidate")),
            equilibrium=None if equilibrium is None else _floats(equilibrium),
            region_id=data.get("regionId"),
            status=data.get("status", "candidate"),
        )


@dataclass(frozen=True)
class RegionSpec:
    """A named region in the verification problem."""

    id: str
    name: str
    kind: str
    role: str
    variables: tuple[str, ...]
    expression: ExpressionSpec
    level: float
    convention: str = "expression <= level"
    # Exact rational text of ``level`` (``levelExact``); optional, v4.
    level_exact: str | None = None

    def __post_init__(self) -> None:
        _check_exact(f"region {self.id}", self.level, self.level_exact)
        if self.kind != "sublevel":
            raise ValueError("v0 regions must have kind='sublevel'")
        if self.convention != "expression <= level":
            raise ValueError("v0 regions must use the sublevel convention")
        if not self.variables:
            raise ValueError("region variables must be non-empty")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "role": self.role,
            "variables": list(self.variables),
            "expression": self.expression.to_dict(),
            "level": self.level,
            "convention": self.convention,
        }
        if self.level_exact is not None:
            payload["levelExact"] = self.level_exact
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "RegionSpec":
        return cls(
            id=_require(data, "id", "region"),
            name=_require(data, "name", "region"),
            kind=_require(data, "kind", "region"),
            role=_require(data, "role", "region"),
            variables=tuple(_require(data, "variables", "region")),
            expression=ExpressionSpec.from_dict(_require(data, "expression", "region")),
            level=float(_require(data, "level", "region")),
            convention=data.get("convention", "expression <= level"),
            level_exact=data.get("levelExact"),
        )


@dataclass(frozen=True)
class RegionGeometrySpec:
    """A sampled 2-D rendering aid for one symbolic region.

    The scalar field is measured geometry for visualization only. It does not
    prove containment, exclusion, or invariance.
    """

    region_id: str
    role: str
    projection: str
    plane_variables: tuple[str, str]
    state_axes: tuple[str, str]
    variable_to_state_axis: Mapping[str, str]
    x_values: tuple[float, ...]
    y_values: tuple[float, ...]
    values: tuple[tuple[float, ...], ...]
    level: float
    convention: str
    boundary_polylines: tuple[tuple[tuple[float, float], ...], ...] = ()
    kind: str = "scalar-field-grid"
    rigor: str = "measured"
    note: str = (
        "Sampled scalar field of the symbolic region definition for rendering; "
        "not a proof or certificate."
    )

    def __post_init__(self) -> None:
        if self.kind != "scalar-field-grid":
            raise ValueError("region geometry kind must be 'scalar-field-grid'")
        if self.rigor != "measured":
            raise ValueError("region geometry must keep rigor='measured'")
        if len(self.plane_variables) != 2:
            raise ValueError("region geometry must name exactly two plane variables")
        if self.plane_variables[0] == self.plane_variables[1]:
            raise ValueError("region geometry plane variables must be distinct")
        if len(self.state_axes) != 2:
            raise ValueError("region geometry must name exactly two state axes")
        missing = set(self.plane_variables) - set(self.variable_to_state_axis)
        if missing:
            raise ValueError(
                f"region geometry missing variable-to-state-axis mappings: {sorted(missing)}"
            )
        expected_axes = tuple(self.variable_to_state_axis[name] for name in self.plane_variables)
        if expected_axes != self.state_axes:
            raise ValueError("region geometry state axes must match the variable mapping")
        if not self.x_values or not self.y_values:
            raise ValueError("region geometry grid axes must be non-empty")
        if len(self.values) != len(self.y_values):
            raise ValueError("region geometry row count must match y_values")
        row_widths = {len(row) for row in self.values}
        if row_widths != {len(self.x_values)}:
            raise ValueError("region geometry column count must match x_values")
        for polyline in self.boundary_polylines:
            if len(polyline) < 2:
                raise ValueError("region geometry boundary polylines need at least two points")
            for point in polyline:
                if len(point) != 2:
                    raise ValueError("region geometry boundary points must be 2-D")

    def to_dict(self) -> dict[str, Any]:
        return {
            "regionId": self.region_id,
            "role": self.role,
            "kind": self.kind,
            "projection": self.projection,
            "plane": {
                "variables": list(self.plane_variables),
                "stateAxes": list(self.state_axes),
                "variableToStateAxis": dict(self.variable_to_state_axis),
            },
            "grid": {
                "x": list(self.x_values),
                "y": list(self.y_values),
                "values": [list(row) for row in self.values],
            },
            "boundaryPolylines": [
                [list(point) for point in polyline]
                for polyline in self.boundary_polylines
            ],
            "level": self.level,
            "convention": self.convention,
            "rigor": self.rigor,
            "note": self.note,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "RegionGeometrySpec":
        plane = _require(data, "plane", "region geometry")
        grid = _require(data, "grid", "region geometry")
        plane_variables = tuple(_require(plane, "variables", "region geometry plane"))
        state_axes = tuple(_require(plane, "stateAxes", "region geometry plane"))
        return cls(
            region_id=_require(data, "regionId", "region geometry"),
            role=_require(data, "role", "region geometry"),
            projection=_require(data, "projection", "region geometry"),
            plane_variables=plane_variables,  # type: ignore[arg-type]
            state_axes=state_axes,  # type: ignore[arg-type]
            variable_to_state_axis=dict(_require(plane, "variableToStateAxis", "region geometry plane")),
            x_values=_floats(_require(grid, "x", "region geometry grid")),
            y_values=_floats(_require(grid, "y", "region geometry grid")),
            values=tuple(_floats(row) for row in _require(grid, "values", "region geometry grid")),
            level=float(_require(data, "level", "region geometry")),
            convention=_require(data, "convention", "region geometry"),
            boundary_polylines=tuple(
                tuple((float(point[0]), float(point[1])) for point in polyline)
                for polyline in data.get("boundaryPolylines", ())
            ),
            kind=data.get("kind", "scalar-field-grid"),
            rigor=data.get("rigor", "measured"),
            note=data.get("note", ""),
        )


@dataclass(frozen=True)
class AssumptionSpec:
    """A precondition an external verifier may assume while discharging claims."""

    id: str
    name: str
    expression: ExpressionSpec
    comparison: str
    rhs: float = 0.0
    variables: tuple[str, ...] = ()
    role: str = "domain"
    description: str = ""
    # Exact rational text of ``rhs`` (``rhsExact``); optional, v4.
    rhs_exact: str | None = None

    def __post_init__(self) -> None:
        _check_exact(f"assumption {self.id}", self.rhs, self.rhs_exact)
        if self.comparison not in _ASSUMPTION_COMPARISONS:
            raise ValueError(
                "assumption comparison must be one of "
                + ", ".join(_ASSUMPTION_COMPARISONS)
            )
        if self.role not in ("domain", "parameter-domain", "regularity", "model"):
            raise ValueError(
                "assumption role must be one of domain, parameter-domain, "
                "regularity, or model"
            )

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "role": self.role,
            "expression": self.expression.to_dict(),
            "comparison": self.comparison,
            "rhs": self.rhs,
            "variables": list(self.variables),
            "description": self.description,
        }
        if self.rhs_exact is not None:
            payload["rhsExact"] = self.rhs_exact
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "AssumptionSpec":
        return cls(
            id=_require(data, "id", "assumption"),
            name=_require(data, "name", "assumption"),
            expression=ExpressionSpec.from_dict(_require(data, "expression", "assumption")),
            comparison=_require(data, "comparison", "assumption"),
            rhs=float(data.get("rhs", 0.0)),
            variables=tuple(data.get("variables", ())),
            role=data.get("role", "domain"),
            description=data.get("description", ""),
            rhs_exact=data.get("rhsExact"),
        )


@dataclass(frozen=True)
class ObligationSpec:
    """A single claim, in canonical form ``expression comparison rhs``."""

    id: str
    name: str
    expression: ExpressionSpec
    comparison: str
    rhs: float = 0.0
    region_id: str | None = None
    excluded_points: tuple[tuple[float, ...], ...] = ()
    assumption_ids: tuple[str, ...] = ()
    description: str = ""
    rigor: str = "external-required"
    # Exact rational text of ``rhs`` (``rhsExact``); optional, v4.
    rhs_exact: str | None = None

    def __post_init__(self) -> None:
        _check_exact(f"obligation {self.id}", self.rhs, self.rhs_exact)
        if self.comparison not in _ORDER_COMPARISONS:
            raise ValueError("comparison must be one of <=, <, >=, >")
        if self.rigor != "external-required":
            raise ValueError("verification obligations must require external discharge")
        lengths = {len(point) for point in self.excluded_points}
        if len(lengths) > 1:
            raise ValueError("excluded points must share the same dimension")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "expression": self.expression.to_dict(),
            "comparison": self.comparison,
            "rhs": self.rhs,
            "excludedPoints": [list(point) for point in self.excluded_points],
            "assumptionIds": list(self.assumption_ids),
            "description": self.description,
            "rigor": self.rigor,
        }
        if self.region_id is not None:
            payload["regionId"] = self.region_id
        if self.rhs_exact is not None:
            payload["rhsExact"] = self.rhs_exact
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ObligationSpec":
        return cls(
            id=_require(data, "id", "obligation"),
            name=_require(data, "name", "obligation"),
            expression=ExpressionSpec.from_dict(_require(data, "expression", "obligation")),
            comparison=_require(data, "comparison", "obligation"),
            rhs=float(data.get("rhs", 0.0)),
            region_id=data.get("regionId"),
            excluded_points=tuple(_floats(point) for point in data.get("excludedPoints", ())),
            assumption_ids=tuple(data.get("assumptionIds", ())),
            description=data.get("description", ""),
            rigor=data.get("rigor", "external-required"),
            rhs_exact=data.get("rhsExact"),
        )


@dataclass(frozen=True)
class ProofStatusSpec:
    """A measured status record for one obligation evaluation surface.

    This is sampled evidence only. It records where a backend evaluation was
    performed and whether the sampled values satisfied the obligation
    comparison there; it never certifies or proves the obligation.
    """

    id: str
    obligation_id: str
    status: str
    evaluation_kind: str
    sample_count: int
    comparison: str
    rhs: float = 0.0
    candidate_id: str | None = None
    region_id: str | None = None
    system: str | None = None
    variables: tuple[str, ...] = ()
    state_axes: tuple[str, ...] = ()
    variable_to_state_axis: Mapping[str, str] | None = None
    source: str = ""
    worst_value: float | None = None
    worst_point: tuple[float, ...] | None = None
    worst_time: float | None = None
    # Signed distance to the obligation boundary at the worst sample: nonnegative
    # when the sampled check holds (the closest a run got), negative when violated
    # (how far past the boundary). Measured evidence, never a certified bound.
    worst_margin: float | None = None
    rigor: str = "measured"
    external_status: str = "external-required"
    note: str = (
        "Measured sampled check only; a clean sample is evidence, not a proof "
        "or certificate."
    )

    def __post_init__(self) -> None:
        if self.status not in _PROOF_STATUSES:
            raise ValueError("proof status must be external-required or measured")
        if self.external_status != "external-required":
            raise ValueError("proof status external_status must stay external-required")
        if self.comparison not in _ORDER_COMPARISONS:
            raise ValueError("proof status comparison must be one of <=, <, >=, >")
        if self.status == "external-required":
            if self.rigor != "external-required":
                raise ValueError("external-required proof status must use matching rigor")
        elif self.rigor != "measured":
            raise ValueError("measured proof status must use rigor='measured'")
        if self.sample_count < 0:
            raise ValueError("proof status sample count must be nonnegative")
        if self.status != "external-required" and self.sample_count == 0:
            raise ValueError("measured proof status needs at least one sample")
        if self.worst_point is not None and self.variables:
            if len(self.worst_point) != len(self.variables):
                raise ValueError("proof status worst point must match variables")
        if self.variable_to_state_axis is not None:
            missing = set(self.variables) - set(self.variable_to_state_axis)
            if missing:
                raise ValueError(
                    "proof status missing variable-to-state-axis mappings: "
                    f"{sorted(missing)}"
                )
            expected_axes = tuple(self.variable_to_state_axis[name] for name in self.variables)
            if self.state_axes and expected_axes != self.state_axes:
                raise ValueError("proof status state axes must match variable mapping")

    def to_dict(self) -> dict[str, Any]:
        evaluation: dict[str, Any] = {
            "kind": self.evaluation_kind,
            "sampleCount": self.sample_count,
        }
        if self.system is not None:
            evaluation["system"] = self.system
        if self.source:
            evaluation["source"] = self.source
        if self.variables:
            evaluation["variables"] = list(self.variables)
        if self.state_axes:
            evaluation["stateAxes"] = list(self.state_axes)
        if self.variable_to_state_axis is not None:
            evaluation["variableToStateAxis"] = dict(self.variable_to_state_axis)

        payload: dict[str, Any] = {
            "id": self.id,
            "obligationId": self.obligation_id,
            "status": self.status,
            "rigor": self.rigor,
            "externalStatus": self.external_status,
            "evaluation": evaluation,
            "comparison": self.comparison,
            "rhs": self.rhs,
            "note": self.note,
        }
        if self.candidate_id is not None:
            payload["candidateId"] = self.candidate_id
        if self.region_id is not None:
            payload["regionId"] = self.region_id
        if (
            self.worst_value is not None
            or self.worst_point is not None
            or self.worst_margin is not None
        ):
            worst: dict[str, Any] = {}
            if self.worst_value is not None:
                worst["value"] = self.worst_value
            if self.worst_point is not None:
                worst["point"] = list(self.worst_point)
            if self.worst_time is not None:
                worst["time"] = self.worst_time
            if self.worst_margin is not None:
                worst["margin"] = self.worst_margin
            payload["worst"] = worst
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ProofStatusSpec":
        evaluation = _require(data, "evaluation", "proof status")
        worst = data.get("worst") or {}
        variable_to_state_axis = evaluation.get("variableToStateAxis")
        worst_value = worst.get("value")
        worst_point = worst.get("point")
        worst_time = worst.get("time")
        worst_margin = worst.get("margin")
        return cls(
            id=_require(data, "id", "proof status"),
            obligation_id=_require(data, "obligationId", "proof status"),
            status=_require(data, "status", "proof status"),
            evaluation_kind=_require(evaluation, "kind", "proof status evaluation"),
            sample_count=int(_require(evaluation, "sampleCount", "proof status evaluation")),
            comparison=_require(data, "comparison", "proof status"),
            rhs=float(data.get("rhs", 0.0)),
            candidate_id=data.get("candidateId"),
            region_id=data.get("regionId"),
            system=evaluation.get("system"),
            variables=tuple(evaluation.get("variables", ())),
            state_axes=tuple(evaluation.get("stateAxes", ())),
            variable_to_state_axis=None if variable_to_state_axis is None else dict(variable_to_state_axis),
            source=evaluation.get("source", ""),
            worst_value=None if worst_value is None else float(worst_value),
            worst_point=None if worst_point is None else _floats(worst_point),
            worst_time=None if worst_time is None else float(worst_time),
            worst_margin=None if worst_margin is None else float(worst_margin),
            rigor=data.get("rigor", "measured"),
            external_status=data.get("externalStatus", "external-required"),
            note=data.get("note", ""),
        )


def _rational(text: str) -> Fraction:
    """Parse an exact-rational endpoint string (e.g. ``"-3/2"``, ``"0"``)."""

    return Fraction(text)


@dataclass(frozen=True)
class EnclosureStatusSpec:
    """A level-2 certified-numeric status for one obligation.

    Records a *sound interval enclosure* of the obligation expression over a
    stated box of exact-rational variable/parameter intervals, the verdict that
    enclosure supports, and the explicit soundness assumptions under which the
    enclosure holds. Endpoints are stored as exact-rational strings so the claim
    round-trips without rounding.

    This is rigor level 2: strictly stronger than ``measured`` sampling and
    strictly weaker than an external ``proved`` result. The status is locked to
    ``rigor="certified-numeric"`` and ``external_status="external-required"`` — a
    certified enclosure never reads as a proof or certificate, and the verdict
    must be supported by the recorded enclosure or construction fails. It is
    produced only by the trusted enclosure evaluator
    (:mod:`labs.legacy.verification.certified`).
    """

    id: str
    obligation_id: str
    comparison: str
    verdict: str
    # (name, lower, upper) exact-rational endpoint strings, sorted by name.
    box: tuple[tuple[str, str, str], ...]
    enclosure_lower: str
    enclosure_upper: str
    rhs: float = 0.0
    region_id: str | None = None
    soundness_assumptions: tuple[str, ...] = ()
    rigor: str = RIGOR_CERTIFIED_NUMERIC
    external_status: str = "external-required"
    note: str = _DEFAULT_ENCLOSURE_NOTE
    domain_constraints: tuple[EnclosureDomainConstraintSpec, ...] = ()

    def __post_init__(self) -> None:
        if self.rigor != RIGOR_CERTIFIED_NUMERIC:
            raise ValueError(
                f"enclosure status rigor must be {RIGOR_CERTIFIED_NUMERIC!r}; a "
                "sound enclosure is not a proof or external certificate"
            )
        if self.external_status != "external-required":
            raise ValueError(
                "enclosure status external_status must stay external-required"
            )
        if self.comparison not in _ORDER_COMPARISONS:
            raise ValueError("enclosure status comparison must be one of <=, <, >=, >")
        if self.verdict not in _ENCLOSURE_VERDICTS:
            raise ValueError(
                "enclosure status verdict must be certified-holds or certified-violated"
            )
        try:
            lower = _rational(self.enclosure_lower)
            upper = _rational(self.enclosure_upper)
        except (ValueError, ZeroDivisionError) as error:
            raise ValueError("enclosure endpoints must be exact rationals") from error
        if lower > upper:
            raise ValueError("enclosure lower endpoint exceeds the upper endpoint")
        for name, box_lower, box_upper in self.box:
            try:
                box_lo = _rational(box_lower)
                box_hi = _rational(box_upper)
            except (ValueError, ZeroDivisionError) as error:
                raise ValueError(
                    f"box endpoints for {name!r} must be exact rationals"
                ) from error
            if box_lo > box_hi:
                raise ValueError(f"box interval for {name!r} is inverted")
        constraint_ids = [constraint.id for constraint in self.domain_constraints]
        if len(set(constraint_ids)) != len(constraint_ids):
            raise ValueError("enclosure domain constraint ids must be unique")

        # The recorded enclosure must actually support the recorded verdict; a
        # fabricated verdict whose enclosure does not close the obligation is
        # rejected. (BE-075 additionally re-derives the enclosure from scratch.)
        rhs = Fraction(str(self.rhs))
        if self.verdict == "certified-holds":
            if not _enclosure_holds(self.comparison, lower, upper, rhs):
                raise ValueError(
                    "certified-holds verdict not supported by the recorded enclosure"
                )
        else:  # certified-violated
            if not _enclosure_violated(self.comparison, lower, upper, rhs):
                raise ValueError(
                    "certified-violated verdict not supported by the recorded enclosure"
                )

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "obligationId": self.obligation_id,
            "comparison": self.comparison,
            "rhs": self.rhs,
            "verdict": self.verdict,
            "rigor": self.rigor,
            "externalStatus": self.external_status,
            "box": {name: [lower, upper] for name, lower, upper in self.box},
            "enclosure": {"lower": self.enclosure_lower, "upper": self.enclosure_upper},
            "soundnessAssumptions": list(self.soundness_assumptions),
            "note": self.note,
        }
        if self.domain_constraints:
            payload["domainConstraints"] = [
                constraint.to_dict() for constraint in self.domain_constraints
            ]
        if self.region_id is not None:
            payload["regionId"] = self.region_id
        return payload

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "EnclosureStatusSpec":
        box_data = data.get("box", {})
        box = tuple(
            sorted(
                (name, str(bounds[0]), str(bounds[1]))
                for name, bounds in box_data.items()
            )
        )
        enclosure = _require(data, "enclosure", "enclosure status")
        return cls(
            id=_require(data, "id", "enclosure status"),
            obligation_id=_require(data, "obligationId", "enclosure status"),
            comparison=_require(data, "comparison", "enclosure status"),
            verdict=_require(data, "verdict", "enclosure status"),
            box=box,
            enclosure_lower=str(_require(enclosure, "lower", "enclosure status enclosure")),
            enclosure_upper=str(_require(enclosure, "upper", "enclosure status enclosure")),
            rhs=float(data.get("rhs", 0.0)),
            region_id=data.get("regionId"),
            soundness_assumptions=tuple(data.get("soundnessAssumptions", ())),
            rigor=data.get("rigor", RIGOR_CERTIFIED_NUMERIC),
            external_status=data.get("externalStatus", "external-required"),
            note=data.get("note", _DEFAULT_ENCLOSURE_NOTE),
            domain_constraints=tuple(
                EnclosureDomainConstraintSpec.from_dict(item)
                for item in data.get("domainConstraints", ())
            ),
        )


def _enclosure_holds(
    comparison: str, lower: Fraction, upper: Fraction, rhs: Fraction
) -> bool:
    """Whether the whole enclosure satisfies ``value comparison rhs``."""

    if comparison == "<=":
        return upper <= rhs
    if comparison == "<":
        return upper < rhs
    if comparison == ">=":
        return lower >= rhs
    return lower > rhs  # ">"


def _enclosure_violated(
    comparison: str, lower: Fraction, upper: Fraction, rhs: Fraction
) -> bool:
    """Whether no point in the enclosure satisfies ``value comparison rhs``."""

    if comparison == "<=":
        return lower > rhs
    if comparison == "<":
        return lower >= rhs
    if comparison == ">=":
        return upper < rhs
    return upper <= rhs  # ">"


@dataclass(frozen=True)
class VerificationProblem:
    """A portable verification problem for inspection or external adapters."""

    id: str
    name: str
    source: str
    variables: tuple[VariableSpec, ...]
    parameters: tuple[ParameterSpec, ...]
    regions: tuple[RegionSpec, ...]
    obligations: tuple[ObligationSpec, ...]
    assumptions: tuple[AssumptionSpec, ...] = ()
    dynamics: DynamicsSpec | None = None
    open_loop_dynamics: DynamicsSpec | None = None
    candidates: tuple[CandidateSpec, ...] = ()
    system: str | None = None
    region_geometry: tuple[RegionGeometrySpec, ...] = ()
    proof_statuses: tuple[ProofStatusSpec, ...] = ()
    enclosure_statuses: tuple[EnclosureStatusSpec, ...] = ()
    metadata: Mapping[str, Any] | None = None
    queries: tuple[QuerySpec, ...] = ()
    verdicts: tuple[VerdictSpec, ...] = ()
    claims: tuple[ClaimSpec, ...] = ()
    schema_version: str = SCHEMA_VERSION

    def __post_init__(self) -> None:
        if self.schema_version != SCHEMA_VERSION:
            raise ValueError(f"schema_version must be {SCHEMA_VERSION!r}")
        validate_smt_records(
            self.queries,
            self.verdicts,
            self.claims,
            {obligation.id for obligation in self.obligations},
        )
        if not self.variables:
            raise ValueError("verification problem must have variables")
        if not self.obligations:
            raise ValueError("verification problem must have obligations")
        if self.system is not None and not self.system:
            raise ValueError("verification problem system id must be non-empty")
        if self.metadata is not None:
            metadata_system = self.metadata.get("system")
            if (
                self.system is not None
                and metadata_system is not None
                and metadata_system != self.system
            ):
                raise ValueError("metadata system must match the verification system")

        variable_names = tuple(variable.name for variable in self.variables)
        if len(set(variable_names)) != len(variable_names):
            raise ValueError("variable names must be unique")
        parameter_names = tuple(parameter.name for parameter in self.parameters)
        if len(set(parameter_names)) != len(parameter_names):
            raise ValueError("parameter names must be unique")
        duplicate_names = set(variable_names) & set(parameter_names)
        if duplicate_names:
            raise ValueError(
                f"parameters must not shadow variables: {sorted(duplicate_names)}"
            )

        region_ids = [region.id for region in self.regions]
        if len(set(region_ids)) != len(region_ids):
            raise ValueError("region ids must be unique")
        obligation_ids = [obligation.id for obligation in self.obligations]
        if len(set(obligation_ids)) != len(obligation_ids):
            raise ValueError("obligation ids must be unique")
        assumption_ids = [assumption.id for assumption in self.assumptions]
        if len(set(assumption_ids)) != len(assumption_ids):
            raise ValueError("assumption ids must be unique")

        known_regions = set(region_ids)
        known_assumptions = set(assumption_ids)
        known_variables = set(variable_names)
        for region in self.regions:
            unknown_region_variables = set(region.variables) - known_variables
            if unknown_region_variables:
                raise ValueError(
                    f"unknown region variables: {sorted(unknown_region_variables)}"
                )
        for obligation in self.obligations:
            if obligation.region_id is not None and obligation.region_id not in known_regions:
                raise ValueError(f"unknown obligation region id: {obligation.region_id}")
            unknown_assumptions = set(obligation.assumption_ids) - known_assumptions
            if unknown_assumptions:
                raise ValueError(
                    f"unknown obligation assumption ids: {sorted(unknown_assumptions)}"
                )
            for point in obligation.excluded_points:
                if len(point) != len(self.variables):
                    raise ValueError("excluded points must match the variable dimension")

        if self.dynamics is not None and self.dynamics.state != variable_names:
            raise ValueError("dynamics state must match the problem variables in order")
        if (
            self.open_loop_dynamics is not None
            and self.open_loop_dynamics.state != variable_names
        ):
            raise ValueError(
                "open-loop dynamics state must match the problem variables in order"
            )
        dynamics_specs = tuple(
            spec for spec in (self.dynamics, self.open_loop_dynamics) if spec is not None
        )
        input_names = tuple(
            input_spec.name for spec in dynamics_specs for input_spec in spec.inputs
        )
        time_names = tuple(spec.time_variable for spec in dynamics_specs)
        known_names = {*variable_names, *parameter_names, *input_names, *time_names}
        for assumption in self.assumptions:
            unknown_variables = set(assumption.variables) - known_names
            if unknown_variables:
                raise ValueError(
                    f"unknown assumption variables: {sorted(unknown_variables)}"
                )

        known_obligations = set(obligation_ids)
        candidate_ids = [candidate.id for candidate in self.candidates]
        if len(set(candidate_ids)) != len(candidate_ids):
            raise ValueError("candidate ids must be unique")
        for candidate in self.candidates:
            if candidate.region_id is not None and candidate.region_id not in known_regions:
                raise ValueError(f"unknown candidate region id: {candidate.region_id}")
            unknown = set(candidate.obligation_ids) - known_obligations
            if unknown:
                raise ValueError(f"unknown candidate obligation ids: {sorted(unknown)}")
            if candidate.equilibrium is not None and len(candidate.equilibrium) != len(
                self.variables
            ):
                raise ValueError("candidate equilibrium must match the variable dimension")
        known_candidates = set(candidate_ids)
        region_roles = {region.id: region.role for region in self.regions}
        for geometry in self.region_geometry:
            if geometry.region_id not in known_regions:
                raise ValueError(f"unknown region geometry id: {geometry.region_id}")
            if geometry.role != region_roles[geometry.region_id]:
                raise ValueError("region geometry role must match the referenced region")
            unknown_variables = set(geometry.plane_variables) - known_variables
            if unknown_variables:
                raise ValueError(
                    f"unknown region geometry variables: {sorted(unknown_variables)}"
                )
        proof_status_ids = [status.id for status in self.proof_statuses]
        if len(set(proof_status_ids)) != len(proof_status_ids):
            raise ValueError("proof status ids must be unique")
        for status in self.proof_statuses:
            if status.obligation_id not in known_obligations:
                raise ValueError(f"unknown proof status obligation id: {status.obligation_id}")
            if status.candidate_id is not None and status.candidate_id not in known_candidates:
                raise ValueError(f"unknown proof status candidate id: {status.candidate_id}")
            if status.region_id is not None and status.region_id not in known_regions:
                raise ValueError(f"unknown proof status region id: {status.region_id}")
            unknown_variables = set(status.variables) - known_variables
            if unknown_variables:
                raise ValueError(
                    f"unknown proof status variables: {sorted(unknown_variables)}"
                )
        enclosure_status_ids = [status.id for status in self.enclosure_statuses]
        if len(set(enclosure_status_ids)) != len(enclosure_status_ids):
            raise ValueError("enclosure status ids must be unique")
        for status in self.enclosure_statuses:
            if status.obligation_id not in known_obligations:
                raise ValueError(
                    f"unknown enclosure status obligation id: {status.obligation_id}"
                )
            if status.region_id is not None and status.region_id not in known_regions:
                raise ValueError(
                    f"unknown enclosure status region id: {status.region_id}"
                )
            unknown_box_variables = {name for name, _, _ in status.box} - {
                *known_variables,
                *parameter_names,
            }
            if unknown_box_variables:
                raise ValueError(
                    "unknown enclosure status box symbols: "
                    f"{sorted(unknown_box_variables)}"
                )
            box_symbols = {name for name, _, _ in status.box}
            for constraint in status.domain_constraints:
                unknown_constraint_variables = set(constraint.variables) - {
                    *known_variables,
                    *parameter_names,
                }
                if unknown_constraint_variables:
                    raise ValueError(
                        "unknown enclosure status domain constraint variables: "
                        f"{sorted(unknown_constraint_variables)}"
                    )
                outside_box = set(constraint.variables) - box_symbols
                if outside_box:
                    raise ValueError(
                        "enclosure status domain constraint variables must be "
                        f"inside the recorded box: {sorted(outside_box)}"
                    )

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "schemaVersion": self.schema_version,
            "id": self.id,
            "name": self.name,
            "source": self.source,
            "system": self.system,
            "variables": [variable.to_dict() for variable in self.variables],
            "parameters": [parameter.to_dict() for parameter in self.parameters],
            "regions": [region.to_dict() for region in self.regions],
            "assumptions": [assumption.to_dict() for assumption in self.assumptions],
            "obligations": [obligation.to_dict() for obligation in self.obligations],
            "candidates": [candidate.to_dict() for candidate in self.candidates],
            "regionGeometry": [geometry.to_dict() for geometry in self.region_geometry],
            "proofStatuses": [status.to_dict() for status in self.proof_statuses],
            "enclosureStatuses": [status.to_dict() for status in self.enclosure_statuses],
            "queries": [query.to_dict() for query in self.queries],
            "verdicts": [verdict.to_dict() for verdict in self.verdicts],
            "claims": [claim.to_dict() for claim in self.claims],
        }
        if self.dynamics is not None:
            payload["dynamics"] = self.dynamics.to_dict()
        if self.open_loop_dynamics is not None:
            payload["openLoopDynamics"] = self.open_loop_dynamics.to_dict()
        if self.metadata is not None:
            payload["metadata"] = dict(self.metadata)
        return payload

    def write_json(self, path: str | Path) -> None:
        output_path = Path(path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "VerificationProblem":
        """Reconstruct a problem from its ``to_dict`` payload.

        The inverse of :meth:`to_dict`: ``from_dict(to_dict(problem))`` returns an
        equal problem. Invariants are re-checked by each spec's ``__post_init__``,
        so a malformed payload raises ``ValueError``.
        """

        if not isinstance(data, Mapping):
            raise ValueError("verification problem payload must be a mapping")
        schema_version = data.get("schemaVersion", SCHEMA_VERSION)
        if schema_version not in READABLE_SCHEMA_VERSIONS:
            raise ValueError(
                f"schemaVersion must be one of {list(READABLE_SCHEMA_VERSIONS)}, "
                f"got {schema_version!r}"
            )
        smt_keys = ("queries", "verdicts", "claims")
        if schema_version == SCHEMA_VERSION_V3 and any(data.get(key) for key in smt_keys):
            raise ValueError(f"{SCHEMA_VERSION_V3} payloads cannot carry SMT records")
        dynamics = data.get("dynamics")
        open_loop = data.get("openLoopDynamics")
        metadata = data.get("metadata")
        return cls(
            id=_require(data, "id", "verification problem"),
            name=_require(data, "name", "verification problem"),
            source=_require(data, "source", "verification problem"),
            variables=tuple(VariableSpec.from_dict(item) for item in data.get("variables", ())),
            parameters=tuple(ParameterSpec.from_dict(item) for item in data.get("parameters", ())),
            regions=tuple(RegionSpec.from_dict(item) for item in data.get("regions", ())),
            obligations=tuple(ObligationSpec.from_dict(item) for item in data.get("obligations", ())),
            assumptions=tuple(AssumptionSpec.from_dict(item) for item in data.get("assumptions", ())),
            dynamics=None if dynamics is None else DynamicsSpec.from_dict(dynamics),
            open_loop_dynamics=None if open_loop is None else DynamicsSpec.from_dict(open_loop),
            candidates=tuple(CandidateSpec.from_dict(item) for item in data.get("candidates", ())),
            system=data.get("system"),
            region_geometry=tuple(
                RegionGeometrySpec.from_dict(item) for item in data.get("regionGeometry", ())
            ),
            proof_statuses=tuple(
                ProofStatusSpec.from_dict(item) for item in data.get("proofStatuses", ())
            ),
            enclosure_statuses=tuple(
                EnclosureStatusSpec.from_dict(item)
                for item in data.get("enclosureStatuses", ())
            ),
            metadata=None if metadata is None else dict(metadata),
            queries=tuple(QuerySpec.from_dict(item) for item in data.get("queries", ())),
            verdicts=tuple(VerdictSpec.from_dict(item) for item in data.get("verdicts", ())),
            claims=tuple(ClaimSpec.from_dict(item) for item in data.get("claims", ())),
        )


def problem_from_parts(
    *,
    id: str,
    name: str,
    source: str,
    system: str | None = None,
    variables: Sequence[VariableSpec],
    parameters: Sequence[ParameterSpec],
    regions: Sequence[RegionSpec],
    obligations: Sequence[ObligationSpec],
    assumptions: Sequence[AssumptionSpec] = (),
    dynamics: DynamicsSpec | None = None,
    open_loop_dynamics: DynamicsSpec | None = None,
    candidates: Sequence[CandidateSpec] = (),
    region_geometry: Sequence[RegionGeometrySpec] = (),
    proof_statuses: Sequence[ProofStatusSpec] = (),
    enclosure_statuses: Sequence[EnclosureStatusSpec] = (),
    metadata: Mapping[str, Any] | None = None,
) -> VerificationProblem:
    return VerificationProblem(
        id=id,
        name=name,
        source=source,
        system=system,
        variables=tuple(variables),
        parameters=tuple(parameters),
        regions=tuple(regions),
        obligations=tuple(obligations),
        assumptions=tuple(assumptions),
        dynamics=dynamics,
        open_loop_dynamics=open_loop_dynamics,
        candidates=tuple(candidates),
        region_geometry=tuple(region_geometry),
        proof_statuses=tuple(proof_statuses),
        enclosure_statuses=tuple(enclosure_statuses),
        metadata=metadata,
    )
