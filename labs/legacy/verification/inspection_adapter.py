"""Stub external-verification adapter that writes inspection artifacts.

The adapter consumes the verification-problem IR and writes the canonical
problem JSON plus a human-readable inspection report. It never attempts,
records, or claims proof discharge; every obligation it touches remains
``rigor="external-required"``.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from labs.legacy.verification.capabilities import (
    AdapterCapabilities,
    classifications_by_obligation,
)
from labs.legacy.verification.diagnostics import VerificationDiagnostic
from labs.legacy.verification.ir import (
    AssumptionSpec,
    CandidateSpec,
    DynamicsSpec,
    ObligationSpec,
    RegionSpec,
    VerificationProblem,
)

ADAPTER_NAME = "inspection-stub"
REPORT_STATUS = "exported-for-inspection"
ADAPTER_CAPABILITIES = AdapterCapabilities(adapter=ADAPTER_NAME)

ARTIFACT_PROBLEM_JSON = "verification-problem-json"
ARTIFACT_REPORT_MARKDOWN = "inspection-report-markdown"
ARTIFACT_INSPECTION_OUTCOME_JSON = "inspection-outcome-json"
INSPECTION_ARTIFACT_KINDS = (
    ARTIFACT_PROBLEM_JSON,
    ARTIFACT_REPORT_MARKDOWN,
    ARTIFACT_INSPECTION_OUTCOME_JSON,
)

_NOTE = (
    "Inspection artifacts only: no obligation has been attempted or "
    "discharged; external sound discharge is still required."
)
_DIAGNOSTIC_PROOF_NOT_ATTEMPTED = "inspection.proof_not_attempted"
_DIAGNOSTIC_CAPABILITY_CHECK = "inspection.capability_check"
_DIAGNOSTIC_DYNAMICS_MISSING = "inspection.dynamics_missing"
_DIAGNOSTIC_DYNAMICS_KIND_UNSUPPORTED = "inspection.dynamics_kind_unsupported"
_DIAGNOSTIC_CANDIDATE_KIND_UNSUPPORTED = "inspection.candidate_kind_unsupported"
_DIAGNOSTIC_OBLIGATION_SHAPE_UNSUPPORTED = "inspection.obligation_shape_unsupported"
_DIAGNOSTIC_TARGET_UNSUPPORTED = "inspection.target_unsupported"
_DIAGNOSTIC_TARGET_MALFORMED = "inspection.target_malformed"
_DIAGNOSTIC_EXTERNAL_DISCHARGE_REQUIRED = (
    "inspection.external_discharge_required"
)


@dataclass(frozen=True)
class InspectionArtifact:
    """One file written by the stub adapter."""

    kind: str
    path: Path

    def __post_init__(self) -> None:
        if self.kind not in INSPECTION_ARTIFACT_KINDS:
            raise ValueError(f"unknown inspection artifact kind: {self.kind!r}")

    def to_dict(self) -> dict[str, str]:
        return {"kind": self.kind, "path": str(self.path)}


def validate_inspection_artifact_index(
    payload: Mapping[str, Any],
    *,
    schema_version: str,
) -> None:
    """Validate the narrow discovery index for inspection artifacts."""

    if payload.get("schemaVersion") != schema_version:
        raise ValueError("inspection artifact index schemaVersion is invalid")
    problems = payload.get("problems")
    if not isinstance(problems, list):
        raise ValueError("inspection artifact index problems must be a list")

    seen_problem_ids: set[str] = set()
    for problem_index, problem in enumerate(problems):
        if not isinstance(problem, Mapping):
            raise ValueError(f"inspection artifact problem {problem_index} must be an object")
        problem_id = problem.get("id")
        if not isinstance(problem_id, str) or not problem_id:
            raise ValueError(f"inspection artifact problem {problem_index} id is invalid")
        if problem_id in seen_problem_ids:
            raise ValueError(f"duplicate inspection artifact problem id: {problem_id}")
        seen_problem_ids.add(problem_id)
        if not isinstance(problem.get("name"), str) or not problem["name"]:
            raise ValueError(f"inspection artifact problem {problem_id} name is invalid")
        if not isinstance(problem.get("schemaVersion"), str) or not problem["schemaVersion"]:
            raise ValueError(
                f"inspection artifact problem {problem_id} schemaVersion is invalid"
            )

        artifacts = problem.get("artifacts")
        if not isinstance(artifacts, list):
            raise ValueError(
                f"inspection artifact problem {problem_id} artifacts must be a list"
            )
        seen_kinds: set[str] = set()
        for artifact_index, artifact in enumerate(artifacts):
            if not isinstance(artifact, Mapping):
                raise ValueError(
                    f"inspection artifact {problem_id}[{artifact_index}] must be an object"
                )
            kind = artifact.get("kind")
            if kind not in INSPECTION_ARTIFACT_KINDS:
                raise ValueError(f"unknown inspection artifact kind: {kind!r}")
            if kind in seen_kinds:
                raise ValueError(
                    f"duplicate inspection artifact kind for {problem_id}: {kind}"
                )
            seen_kinds.add(kind)
            path = artifact.get("path")
            if not isinstance(path, str) or not path:
                raise ValueError(
                    f"inspection artifact path missing for {problem_id}: {kind}"
                )
        missing_kinds = set(INSPECTION_ARTIFACT_KINDS) - seen_kinds
        if missing_kinds:
            raise ValueError(
                f"inspection artifact problem {problem_id} missing artifact kinds: "
                f"{sorted(missing_kinds)}"
            )


@dataclass(frozen=True)
class InspectionAdapterReport:
    """Record of one stub adapter run; never a proof result."""

    adapter: str
    problem_id: str
    schema_version: str
    obligation_ids: tuple[str, ...]
    artifacts: tuple[InspectionArtifact, ...]
    diagnostics: tuple[VerificationDiagnostic, ...]
    status: str = REPORT_STATUS
    note: str = _NOTE

    def __post_init__(self) -> None:
        if self.adapter != ADAPTER_NAME:
            raise ValueError(f"adapter must be {ADAPTER_NAME!r}")
        if self.status != REPORT_STATUS:
            raise ValueError("the stub adapter can only export for inspection")
        if not self.obligation_ids:
            raise ValueError("adapter report must list obligation ids")
        if not self.artifacts:
            raise ValueError("adapter report must list written artifacts")
        if not self.diagnostics:
            raise ValueError("adapter report must list diagnostics")
        diagnostic_obligation_ids = {
            diagnostic.obligation_id
            for diagnostic in self.diagnostics
            if diagnostic.obligation_id is not None
        }
        unknown = diagnostic_obligation_ids - set(self.obligation_ids)
        if unknown:
            raise ValueError(f"unknown diagnostic obligation ids: {sorted(unknown)}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "adapter": self.adapter,
            "problemId": self.problem_id,
            "schemaVersion": self.schema_version,
            "status": self.status,
            "note": self.note,
            "obligationIds": list(self.obligation_ids),
            "artifacts": [artifact.to_dict() for artifact in self.artifacts],
            "diagnostics": [diagnostic.to_dict() for diagnostic in self.diagnostics],
        }


def inspection_diagnostics(
    problem: VerificationProblem,
    *,
    capabilities: AdapterCapabilities = ADAPTER_CAPABILITIES,
) -> tuple[VerificationDiagnostic, ...]:
    """Return deterministic diagnostics for the inspection-only adapter."""

    classifications = classifications_by_obligation(problem)
    diagnostics = [
        VerificationDiagnostic(
            code=_DIAGNOSTIC_PROOF_NOT_ATTEMPTED,
            severity="info",
            status="not-attempted",
            message=(
                "The inspection adapter exported artifacts only; no proof "
                "backend was invoked."
            ),
            location="problem",
            details={"adapter": capabilities.adapter},
        ),
        VerificationDiagnostic(
            code=_DIAGNOSTIC_CAPABILITY_CHECK,
            severity="info",
            status="not-attempted",
            message=(
                "Adapter capabilities were checked; this adapter can inspect "
                "artifacts but cannot discharge obligations."
            ),
            location="adapter",
            details={
                **capabilities.to_dict(),
                "classifiedTargets": sorted(
                    {
                        classification.target
                        for classification in classifications.values()
                    }
                ),
            },
        )
    ]
    if problem.dynamics is None:
        diagnostics.append(
            VerificationDiagnostic(
                code=_DIAGNOSTIC_DYNAMICS_MISSING,
                severity="warning",
                status="unsupported",
                message=(
                    "No dynamics model is encoded; backends that require a "
                    "model cannot discharge this problem directly."
                ),
                location="dynamics",
            )
        )
    for obligation in problem.obligations:
        classification = classifications[obligation.id]
        assessment = capabilities.assess(classification)
        classification_details = {
            "classification": classification.to_dict(),
            "capabilityAssessment": assessment.to_dict(),
            "adapterSupportsTarget": assessment.target_supported,
            "adapterSupportsObligation": assessment.supported,
        }
        if classification.malformed_reason is not None:
            diagnostics.append(
                VerificationDiagnostic(
                    code=_DIAGNOSTIC_TARGET_MALFORMED,
                    severity="error",
                    status="malformed",
                    message=classification.malformed_reason,
                    location=f"obligations.{obligation.id}",
                    obligation_id=obligation.id,
                    details=classification_details,
                )
            )
        else:
            if not assessment.target_supported:
                diagnostics.append(
                    VerificationDiagnostic(
                        code=_DIAGNOSTIC_TARGET_UNSUPPORTED,
                        severity="warning",
                        status="unsupported",
                        message=(
                            "The inspection adapter cannot discharge this "
                            "obligation target."
                        ),
                        location=f"obligations.{obligation.id}",
                        obligation_id=obligation.id,
                        details=classification_details,
                    )
                )
            if capabilities.supports_discharge and not assessment.dynamics_kind_supported:
                diagnostics.append(
                    VerificationDiagnostic(
                        code=_DIAGNOSTIC_DYNAMICS_KIND_UNSUPPORTED,
                        severity="warning",
                        status="unsupported",
                        message=(
                            "The adapter does not support this obligation's "
                            "dynamics kind."
                        ),
                        location=f"obligations.{obligation.id}",
                        obligation_id=obligation.id,
                        details=classification_details,
                    )
                )
            if capabilities.supports_discharge and not assessment.candidate_kind_supported:
                diagnostics.append(
                    VerificationDiagnostic(
                        code=_DIAGNOSTIC_CANDIDATE_KIND_UNSUPPORTED,
                        severity="warning",
                        status="unsupported",
                        message=(
                            "The adapter does not support this candidate kind."
                        ),
                        location=f"obligations.{obligation.id}",
                        obligation_id=obligation.id,
                        details=classification_details,
                    )
                )
            if capabilities.supports_discharge and assessment.unsupported_shape_features:
                diagnostics.append(
                    VerificationDiagnostic(
                        code=_DIAGNOSTIC_OBLIGATION_SHAPE_UNSUPPORTED,
                        severity="warning",
                        status="unsupported",
                        message=(
                            "The adapter does not support this obligation's "
                            "structural shape."
                        ),
                        location=f"obligations.{obligation.id}",
                        obligation_id=obligation.id,
                        details=classification_details,
                    )
                )
        diagnostics.append(
            VerificationDiagnostic(
                code=_DIAGNOSTIC_EXTERNAL_DISCHARGE_REQUIRED,
                severity="info",
                status="externally-required",
                message="Obligation still requires sound external discharge.",
                location=f"obligations.{obligation.id}",
                obligation_id=obligation.id,
                details={
                    "comparison": obligation.comparison,
                    "rigor": obligation.rigor,
                    "assumptionIds": list(obligation.assumption_ids),
                    **classification_details,
                },
            )
        )
    return tuple(diagnostics)


def _dynamics_lines(
    dynamics: DynamicsSpec | None,
    *,
    title: str = "Dynamics",
) -> list[str]:
    lines = [f"## {title}", ""]
    if dynamics is None:
        lines.extend(["- not encoded in this problem", ""])
        return lines
    if dynamics.kind == "continuous":
        lines.append(f"- kind: continuous (time variable `{dynamics.time_variable}`)")
        for name, rhs in zip(dynamics.state, dynamics.rhs, strict=True):
            lines.append(f"- `{name}' = {rhs.display}`")
    else:
        lines.append(f"- kind: discrete (step variable `{dynamics.time_variable}`)")
        for name, update in zip(dynamics.state, dynamics.rhs, strict=True):
            lines.append(f"- `{name}_next = {update.display}`")
    if dynamics.inputs:
        for input_spec in dynamics.inputs:
            lower = "-inf" if input_spec.lower is None else input_spec.lower
            upper = "inf" if input_spec.upper is None else input_spec.upper
            lines.append(
                f"- {input_spec.role} `{input_spec.name}` in [{lower}, {upper}]"
            )
    else:
        lines.append("- inputs: none (closed loop)")
    lines.append("")
    return lines


def _candidate_lines(candidate: CandidateSpec) -> list[str]:
    lines = [
        f"### `{candidate.id}` — kind: {candidate.kind}",
        "",
        f"- status: {candidate.status} (not accepted by any external sound method)",
        f"- function: `{candidate.expression.display}`",
    ]
    if candidate.equilibrium is not None:
        lines.append(f"- equilibrium: {list(candidate.equilibrium)}")
    if candidate.region_id is not None:
        lines.append(f"- candidate region: `{candidate.region_id}`")
    obligations = ", ".join(f"`{obligation_id}`" for obligation_id in candidate.obligation_ids)
    lines.append(f"- proof obligations: {obligations}")
    lines.append("")
    return lines


def _region_lines(region: RegionSpec) -> list[str]:
    variables = ", ".join(region.variables)
    return [
        f"### `{region.id}` — role: {region.role}",
        "",
        f"- name: {region.name}",
        f"- set: `{region.expression.display} <= {region.level}` over ({variables})",
        "",
    ]


def _assumption_lines(assumption: AssumptionSpec) -> list[str]:
    lines = [
        f"### `{assumption.id}` — role: {assumption.role}",
        "",
        f"- name: {assumption.name}",
        f"- claim: `{assumption.expression.display} {assumption.comparison} {assumption.rhs}`",
    ]
    if assumption.variables:
        variables = ", ".join(f"`{name}`" for name in assumption.variables)
        lines.append(f"- variables: {variables}")
    if assumption.description:
        lines.append(f"- description: {assumption.description}")
    lines.append("")
    return lines


def _obligation_lines(obligation: ObligationSpec) -> list[str]:
    lines = [
        f"### `{obligation.id}` — {obligation.name}",
        "",
        f"- claim: `{obligation.expression.display} {obligation.comparison} {obligation.rhs}`",
        f"- region: `{obligation.region_id}`"
        if obligation.region_id is not None
        else "- region: entire state space",
    ]
    if obligation.excluded_points:
        points = "; ".join(str(list(point)) for point in obligation.excluded_points)
        lines.append(f"- excluded points: {points}")
    if obligation.assumption_ids:
        assumptions = ", ".join(
            f"`{assumption_id}`" for assumption_id in obligation.assumption_ids
        )
        lines.append(f"- assumptions: {assumptions}")
    else:
        lines.append("- assumptions: none")
    if obligation.description:
        lines.append(f"- description: {obligation.description}")
    lines.append(f"- rigor: {obligation.rigor} (awaiting external discharge)")
    lines.append("")
    return lines


def render_inspection_markdown(problem: VerificationProblem) -> str:
    """Render a deterministic human-readable report for one problem."""

    lines = [
        f"# Verification problem: {problem.name}",
        "",
        f"- id: `{problem.id}`",
        f"- source: `{problem.source}`",
        f"- schema: `{problem.schema_version}`",
        f"- adapter: `{ADAPTER_NAME}`",
        "",
        "Status: every obligation below awaits external sound discharge. This",
        "report is for inspection only and records no proof results.",
        "",
        "## Variables",
        "",
    ]
    for variable in problem.variables:
        lines.append(f"- `{variable.name}` (latex: `{variable.latex}`)")
    lines.extend(["", "## Parameters", ""])
    if problem.parameters:
        for parameter in problem.parameters:
            value = "symbolic (no value bound)" if parameter.value is None else parameter.value
            lines.append(f"- `{parameter.name}` = {value}")
    else:
        lines.append("- none")
    lines.append("")
    lines.extend(_dynamics_lines(problem.dynamics))
    if problem.open_loop_dynamics is not None:
        lines.extend(
            _dynamics_lines(problem.open_loop_dynamics, title="Open-loop dynamics")
        )
    lines.extend(["## Regions", ""])
    if problem.regions:
        for region in problem.regions:
            lines.extend(_region_lines(region))
    else:
        lines.extend(["- none", ""])
    lines.extend(["## Assumptions", ""])
    if problem.assumptions:
        for assumption in problem.assumptions:
            lines.extend(_assumption_lines(assumption))
    else:
        lines.extend(["- none", ""])
    lines.extend(["## Candidate certificates", ""])
    if problem.candidates:
        for candidate in problem.candidates:
            lines.extend(_candidate_lines(candidate))
    else:
        lines.extend(["- none", ""])
    lines.extend(["## Obligations", ""])
    for obligation in problem.obligations:
        lines.extend(_obligation_lines(obligation))
    if problem.metadata is not None:
        lines.extend(["## Metadata", ""])
        for key in sorted(problem.metadata):
            lines.append(f"- {key}: {problem.metadata[key]}")
        lines.append("")
    return "\n".join(lines)


def write_inspection_artifacts(
    problem: VerificationProblem,
    directory: str | Path,
) -> InspectionAdapterReport:
    """Write the canonical problem JSON and inspection report for a problem."""

    output_dir = Path(directory)
    output_dir.mkdir(parents=True, exist_ok=True)

    problem_path = output_dir / f"{problem.id}.verification-problem.json"
    problem.write_json(problem_path)
    report_path = output_dir / f"{problem.id}.inspection.md"
    report_path.write_text(render_inspection_markdown(problem), encoding="utf-8")
    outcome_path = output_dir / f"{problem.id}.inspection-outcome.json"

    report = InspectionAdapterReport(
        adapter=ADAPTER_NAME,
        problem_id=problem.id,
        schema_version=problem.schema_version,
        obligation_ids=tuple(obligation.id for obligation in problem.obligations),
        artifacts=(
            InspectionArtifact(kind=ARTIFACT_PROBLEM_JSON, path=problem_path),
            InspectionArtifact(kind=ARTIFACT_REPORT_MARKDOWN, path=report_path),
            InspectionArtifact(
                kind=ARTIFACT_INSPECTION_OUTCOME_JSON,
                path=outcome_path,
            ),
        ),
        diagnostics=inspection_diagnostics(problem),
    )
    outcome_path.write_text(
        json.dumps(report.to_dict(), indent=2),
        encoding="utf-8",
    )
    return report
