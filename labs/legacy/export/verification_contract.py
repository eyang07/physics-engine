"""Validation for the self-contained viewer verification contract.

The verification world is independent of the Systems manifest: a problem carries
its own variables, region geometry, and proof statuses on its own phase plane.
This module checks those internal cross-links before the viewer data is written;
it does not consult any manifest system.

The checks are export-contract guards, not mathematical proof checks:

- index validation checks the catalog shape and per-problem summaries.
- trajectory validation checks time/state/series alignment and certificate
  series references.
- problem-payload validation checks internal links among variables, regions,
  obligations, candidates, proof statuses, and certificate baselines.
- export validation checks that the index and referenced problem files agree.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
import math
from typing import Any

from labs.legacy.verification import (
    READABLE_SCHEMA_VERSIONS,
    VerificationProblem,
)

# The certificate-series semantics the viewer's certificate lanes know how to
# render. A series is either the candidate value sampled along the trajectory or
# its flow derivative; any other kind would have no defined lane.
_CERTIFICATE_SERIES_KINDS = frozenset({"candidate-value", "flow-derivative"})

# The viewer-served path of the BE-045 package discovery index, published beside
# the per-problem package manifests. The index catalog itself is optional in the
# viewer verification index; when present it must point here.
_PACKAGE_INDEX_PATH = "/data/verification/packages/packages.index.json"


def validate_viewer_verification_problems(
    problems: Sequence[VerificationProblem],
) -> None:
    """Validate each verification problem's internal viewer contract."""

    problems_by_id = {problem.id: problem for problem in problems}
    if len(problems_by_id) != len(problems):
        raise ValueError("verification problem ids must be unique")

    for problem in problems:
        _validate_region_geometry(problem)
        _validate_proof_statuses(problem)


def validate_viewer_verification_index(
    payload: Mapping[str, Any],
    *,
    version: int,
) -> None:
    """Validate the viewer Verification catalog index shape."""

    if payload.get("version") != version:
        raise ValueError("viewer verification index version is invalid")
    problems = payload.get("problems")
    if not isinstance(problems, list):
        raise ValueError("viewer verification index problems must be a list")

    # The BE-045 package discovery index, published so the Verification view can
    # fetch the package catalog directly. Optional for older data; when present it
    # must point at the index written beside the package manifests. Pure
    # cataloging — it claims nothing beyond the rigor of the packages it lists.
    package_index_path = payload.get("packageIndexPath")
    if package_index_path is not None and package_index_path != _PACKAGE_INDEX_PATH:
        raise ValueError("viewer verification index packageIndexPath is invalid")

    seen_ids: set[str] = set()
    for index, entry in enumerate(problems):
        if not isinstance(entry, Mapping):
            raise ValueError(f"viewer verification index problem {index} must be an object")
        problem_id = entry.get("id")
        if not isinstance(problem_id, str) or not problem_id:
            raise ValueError(f"viewer verification index problem {index} id is invalid")
        if problem_id in seen_ids:
            raise ValueError(f"duplicate viewer verification problem id: {problem_id}")
        seen_ids.add(problem_id)

        for key in ("name", "model", "status", "schemaVersion"):
            if not isinstance(entry.get(key), str) or not entry[key]:
                raise ValueError(
                    f"viewer verification index problem {problem_id} {key} is invalid"
                )

        data_path = entry.get("dataPath")
        if (
            not isinstance(data_path, str)
            or not data_path.startswith("/data/verification/")
            or not data_path.endswith(".json")
        ):
            raise ValueError(
                f"viewer verification index problem {problem_id} dataPath is invalid"
            )

        # The backend-agnostic IR artifact (problem IR without the viewer
        # trajectory), published so the viewer can offer it for external
        # discharge. Distinct from the viewer-shaped dataPath payload.
        ir_path = entry.get("irPath")
        if (
            not isinstance(ir_path, str)
            or not ir_path.startswith("/data/verification/")
            or not ir_path.endswith(".ir.json")
        ):
            raise ValueError(
                f"viewer verification index problem {problem_id} irPath is invalid"
            )

        # The self-contained BE-039 package bundle: a ``package.json`` manifest
        # indexing the IR, the viewer trajectory, and any inspection report, so
        # the viewer can present and export a problem as one bundle. Optional for
        # older data; when present it must point at this problem's package
        # manifest under the packages tree.
        package_path = entry.get("packagePath")
        if package_path is not None:
            expected_package_path = f"/data/verification/packages/{problem_id}/package.json"
            if not isinstance(package_path, str) or package_path != expected_package_path:
                raise ValueError(
                    f"viewer verification index problem {problem_id} packagePath is invalid"
                )

        counts = entry.get("counts")
        if not isinstance(counts, Mapping):
            raise ValueError(
                f"viewer verification index problem {problem_id} counts are invalid"
            )
        expected_count_keys = {"regions", "obligations", "candidates"}
        if set(counts) != expected_count_keys:
            raise ValueError(
                f"viewer verification index problem {problem_id} counts are malformed"
            )
        for key in expected_count_keys:
            value = counts[key]
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                raise ValueError(
                    f"viewer verification index problem {problem_id} count {key} is invalid"
                )


def validate_viewer_verification_export(
    index_payload: Mapping[str, Any],
    problem_payloads_by_data_path: Mapping[str, Mapping[str, Any]],
    *,
    version: int,
    ir_payloads_by_ir_path: Mapping[str, Mapping[str, Any]] | None = None,
) -> None:
    """Validate the viewer verification index against referenced problem files.

    When ``ir_payloads_by_ir_path`` is given, the published backend-agnostic IR
    artifacts are checked the same way as the viewer payloads: every referenced
    IR file must be present, carry no viewer trajectory, and none may be
    unreferenced.
    """

    validate_viewer_verification_index(index_payload, version=version)
    problems = index_payload["problems"]
    referenced_data_paths = {entry["dataPath"] for entry in problems}
    extra_data_paths = set(problem_payloads_by_data_path) - referenced_data_paths
    if extra_data_paths:
        raise ValueError(
            "viewer verification export includes unreferenced problem files: "
            f"{sorted(extra_data_paths)}"
        )

    if ir_payloads_by_ir_path is not None:
        referenced_ir_paths = {entry["irPath"] for entry in problems}
        extra_ir_paths = set(ir_payloads_by_ir_path) - referenced_ir_paths
        if extra_ir_paths:
            raise ValueError(
                "viewer verification export includes unreferenced IR files: "
                f"{sorted(extra_ir_paths)}"
            )

    for entry in problems:
        problem_id = entry["id"]
        data_path = entry["dataPath"]
        if data_path.rsplit("/", maxsplit=1)[-1] != f"{problem_id}.json":
            raise ValueError(
                f"viewer verification problem {problem_id} dataPath basename "
                "must match problem id"
            )
        problem_payload = problem_payloads_by_data_path.get(data_path)
        if not isinstance(problem_payload, Mapping):
            raise ValueError(
                f"viewer verification index problem {problem_id} references "
                f"missing problem file {data_path}"
            )

        ir_path = entry["irPath"]
        if ir_path.rsplit("/", maxsplit=1)[-1] != f"{problem_id}.ir.json":
            raise ValueError(
                f"viewer verification problem {problem_id} irPath basename "
                "must match problem id"
            )
        if ir_payloads_by_ir_path is not None:
            ir_payload = ir_payloads_by_ir_path.get(ir_path)
            if not isinstance(ir_payload, Mapping):
                raise ValueError(
                    f"viewer verification index problem {problem_id} references "
                    f"missing IR file {ir_path}"
                )
            if "trajectory" in ir_payload:
                raise ValueError(
                    f"viewer verification problem {problem_id} IR artifact must not "
                    "embed the viewer trajectory"
                )
            if ir_payload.get("id") != problem_id:
                raise ValueError(
                    f"viewer verification problem {problem_id} IR artifact id does "
                    "not match index"
                )

        if entry["schemaVersion"] not in READABLE_SCHEMA_VERSIONS:
            raise ValueError(
                f"viewer verification problem {problem_id} schemaVersion must be "
                f"one of {list(READABLE_SCHEMA_VERSIONS)}"
            )
        for key in ("id", "name", "schemaVersion"):
            if problem_payload.get(key) != entry[key]:
                raise ValueError(
                    f"viewer verification problem {problem_id} {key} does not "
                    "match index"
                )
        metadata = problem_payload.get("metadata")
        if not isinstance(metadata, Mapping):
            raise ValueError(
                f"viewer verification problem {problem_id} metadata is invalid"
            )
        model = metadata.get("verificationModel")
        if not isinstance(model, str) or not model:
            raise ValueError(
                f"viewer verification problem {problem_id} metadata "
                "verificationModel is invalid"
            )
        if entry["model"] != model:
            raise ValueError(
                f"viewer verification problem {problem_id} model does not match "
                "metadata.verificationModel"
            )
        status = metadata.get("status", "candidate")
        if not isinstance(status, str) or not status:
            raise ValueError(
                f"viewer verification problem {problem_id} metadata status is invalid"
            )
        if entry["status"] != status:
            raise ValueError(
                f"viewer verification problem {problem_id} status does not match "
                "metadata.status"
            )

        validate_viewer_verification_problem_payload(problem_payload)

        expected_counts = {
            "regions": _payload_list_count(problem_payload, "regions", problem_id),
            "obligations": _payload_list_count(
                problem_payload,
                "obligations",
                problem_id,
            ),
            "candidates": _payload_list_count(problem_payload, "candidates", problem_id),
        }
        if entry["counts"] != expected_counts:
            raise ValueError(
                f"viewer verification problem {problem_id} counts do not match payload"
            )


def validate_viewer_verification_problem_payload(payload: Mapping[str, Any]) -> None:
    """Validate internal links in one viewer verification problem payload."""

    problem_id = _required_string(payload, "id", "viewer verification problem")
    schema_version = payload.get("schemaVersion")
    if schema_version not in READABLE_SCHEMA_VERSIONS:
        raise ValueError(
            f"viewer verification problem {problem_id} schemaVersion must be "
            f"one of {list(READABLE_SCHEMA_VERSIONS)}"
        )
    variable_names = _payload_named_set(payload, "variables", "name", problem_id)
    region_ids = _payload_named_set(payload, "regions", "id", problem_id)
    obligation_ids = _payload_named_set(payload, "obligations", "id", problem_id)
    candidate_ids = _payload_named_set(payload, "candidates", "id", problem_id)

    trajectory = payload.get("trajectory")
    if not isinstance(trajectory, Mapping):
        raise ValueError(
            f"viewer verification problem {problem_id} trajectory is invalid"
        )
    validate_viewer_verification_trajectory(trajectory, problem_id=problem_id)
    trajectory_state_names = trajectory["stateNames"]
    unknown_trajectory_states = set(trajectory_state_names) - variable_names
    if unknown_trajectory_states:
        raise ValueError(
            f"viewer verification problem {problem_id} trajectory uses unknown "
            f"state names: {sorted(unknown_trajectory_states)}"
        )

    for candidate in _payload_mapping_list(payload, "candidates", problem_id):
        candidate_id = candidate["id"]
        candidate_obligations = _optional_string_list(
            candidate,
            "obligationIds",
            problem_id,
            f"candidate {candidate_id}",
        )
        unknown_obligations = set(candidate_obligations) - obligation_ids
        if unknown_obligations:
            raise ValueError(
                f"viewer verification problem {problem_id} candidate {candidate_id} "
                f"uses unknown obligations: {sorted(unknown_obligations)}"
            )

    for geometry in _payload_mapping_list(payload, "regionGeometry", problem_id):
        region_id = geometry.get("regionId")
        if not isinstance(region_id, str) or not region_id:
            raise ValueError(
                f"viewer verification problem {problem_id} regionGeometry regionId "
                "is invalid"
            )
        if region_id not in region_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} regionGeometry references "
                f"unknown region: {region_id}"
            )

    for status in _payload_mapping_list(payload, "proofStatuses", problem_id):
        status_id = _required_string(status, "id", f"proof status in {problem_id}")
        obligation_id = status.get("obligationId")
        if not isinstance(obligation_id, str) or obligation_id not in obligation_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} proof status {status_id} "
                f"references unknown obligation: {obligation_id}"
            )
        candidate_id = status.get("candidateId")
        if candidate_id is not None and candidate_id not in candidate_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} proof status {status_id} "
                f"references unknown candidate: {candidate_id}"
            )
        region_id = status.get("regionId")
        if region_id is not None and region_id not in region_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} proof status {status_id} "
                f"references unknown region: {region_id}"
            )
        _validate_proof_status_worst(status, problem_id=problem_id, status_id=status_id)

    for index, record in enumerate(trajectory["certificateSeries"]):
        kind = record.get("kind")
        if not isinstance(kind, str) or not kind:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                "kind is invalid"
            )
        if kind not in _CERTIFICATE_SERIES_KINDS:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                f"uses unknown kind: {kind}"
            )
        series_problem_id = record.get("problemId")
        if not isinstance(series_problem_id, str) or not series_problem_id:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                "problemId is invalid"
            )
        if series_problem_id != problem_id:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                f"problemId does not match containing problem: {series_problem_id}"
            )
        label = record.get("label")
        if not isinstance(label, str) or not label:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                "label is invalid"
            )
        candidate_id = record.get("candidateId")
        if candidate_id is not None and candidate_id not in candidate_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                f"references unknown candidate: {candidate_id}"
            )
        certificate_obligations = _optional_string_list(
            record,
            "obligationIds",
            problem_id,
            f"certificateSeries {index}",
        )
        unknown_obligations = set(certificate_obligations) - obligation_ids
        if unknown_obligations:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries {index} "
                f"uses unknown obligations: {sorted(unknown_obligations)}"
            )
        _validate_certificate_comparison_baselines(
            record,
            problem_id=problem_id,
            series_index=index,
            obligation_ids=obligation_ids,
            region_ids=region_ids,
        )


def validate_viewer_verification_trajectory(
    payload: Mapping[str, Any],
    *,
    problem_id: str = "verification problem",
) -> None:
    """Validate the embedded viewer trajectory and certificate-series links."""

    time = payload.get("time")
    if not isinstance(time, list) or not time:
        raise ValueError(f"{problem_id} trajectory time must be a non-empty list")
    if any(not _is_number(value) for value in time):
        raise ValueError(f"{problem_id} trajectory time values must be numeric")
    if any(current <= previous for previous, current in zip(time, time[1:])):
        raise ValueError(
            f"{problem_id} trajectory time values must be strictly increasing"
        )

    state_names = payload.get("stateNames")
    if (
        not isinstance(state_names, list)
        or not state_names
        or any(not isinstance(name, str) or not name for name in state_names)
    ):
        raise ValueError(f"{problem_id} trajectory stateNames are invalid")

    states = payload.get("states")
    if not isinstance(states, list) or len(states) != len(time):
        raise ValueError(
            f"{problem_id} trajectory time and states must have matching lengths"
        )
    for index, row in enumerate(states):
        if not isinstance(row, list) or len(row) != len(state_names):
            raise ValueError(
                f"{problem_id} trajectory state row {index} must match stateNames"
            )
        if any(not _is_number(value) for value in row):
            raise ValueError(
                f"{problem_id} trajectory state row {index} values must be numeric"
            )

    series = payload.get("series")
    if not isinstance(series, Mapping):
        raise ValueError(f"{problem_id} trajectory series must be an object")
    for series_name, values in series.items():
        if not isinstance(series_name, str) or not series_name:
            raise ValueError(f"{problem_id} trajectory series names are invalid")
        if not isinstance(values, list) or len(values) != len(time):
            raise ValueError(
                f"{problem_id} trajectory series {series_name!r} must match time length"
            )
        if any(not _is_number(value) for value in values):
            raise ValueError(
                f"{problem_id} trajectory series {series_name!r} values must be numeric"
            )

    certificate_series = payload.get("certificateSeries")
    if not isinstance(certificate_series, list):
        raise ValueError(f"{problem_id} trajectory certificateSeries must be a list")
    for index, record in enumerate(certificate_series):
        if not isinstance(record, Mapping):
            raise ValueError(
                f"{problem_id} trajectory certificateSeries {index} must be an object"
            )
        series_name = record.get("series")
        if not isinstance(series_name, str) or not series_name:
            raise ValueError(
                f"{problem_id} trajectory certificateSeries {index} series is invalid"
            )
        if series_name not in series:
            raise ValueError(
                f"{problem_id} trajectory certificateSeries {index} references "
                f"missing series {series_name!r}"
            )


def _is_number(value: Any) -> bool:
    return (
        isinstance(value, int | float)
        and not isinstance(value, bool)
        and math.isfinite(value)
    )


def _payload_list_count(
    payload: Mapping[str, Any],
    key: str,
    problem_id: str,
) -> int:
    values = payload.get(key)
    if not isinstance(values, list):
        raise ValueError(f"viewer verification problem {problem_id} {key} is invalid")
    return len(values)


def _payload_mapping_list(
    payload: Mapping[str, Any],
    key: str,
    problem_id: str,
) -> list[Mapping[str, Any]]:
    values = payload.get(key)
    if not isinstance(values, list):
        raise ValueError(f"viewer verification problem {problem_id} {key} is invalid")
    for index, value in enumerate(values):
        if not isinstance(value, Mapping):
            raise ValueError(
                f"viewer verification problem {problem_id} {key} {index} "
                "must be an object"
            )
    return values


def _payload_named_set(
    payload: Mapping[str, Any],
    key: str,
    name_key: str,
    problem_id: str,
) -> set[str]:
    seen: set[str] = set()
    for index, value in enumerate(_payload_mapping_list(payload, key, problem_id)):
        name = value.get(name_key)
        if not isinstance(name, str) or not name:
            raise ValueError(
                f"viewer verification problem {problem_id} {key} {index} "
                f"{name_key} is invalid"
            )
        if name in seen:
            raise ValueError(
                f"viewer verification problem {problem_id} {key} duplicate "
                f"{name_key}: {name}"
            )
        seen.add(name)
    return seen


def _required_string(
    payload: Mapping[str, Any],
    key: str,
    context: str,
) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value:
        raise ValueError(f"{context} {key} is invalid")
    return value


def _optional_string_list(
    payload: Mapping[str, Any],
    key: str,
    problem_id: str,
    context: str,
) -> list[str]:
    values = payload.get(key)
    if values is None:
        return []
    if not isinstance(values, list) or any(
        not isinstance(value, str) or not value for value in values
    ):
        raise ValueError(
            f"viewer verification problem {problem_id} {context} {key} is invalid"
        )
    return values


def _validate_certificate_comparison_baselines(
    record: Mapping[str, Any],
    *,
    problem_id: str,
    series_index: int,
    obligation_ids: set[str],
    region_ids: set[str],
) -> None:
    baselines = record.get("comparisonBaselines")
    if not isinstance(baselines, list):
        raise ValueError(
            f"viewer verification problem {problem_id} certificateSeries "
            f"{series_index} comparisonBaselines is invalid"
        )
    for baseline_index, baseline in enumerate(baselines):
        if not isinstance(baseline, Mapping):
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries "
                f"{series_index} comparisonBaseline {baseline_index} must be an object"
            )
        obligation_id = baseline.get("obligationId")
        if not isinstance(obligation_id, str) or obligation_id not in obligation_ids:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries "
                f"{series_index} comparisonBaseline {baseline_index} references "
                f"unknown obligation: {obligation_id}"
            )
        comparison = baseline.get("comparison")
        if not isinstance(comparison, str) or not comparison:
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries "
                f"{series_index} comparisonBaseline {baseline_index} comparison "
                "is invalid"
            )
        rhs = baseline.get("rhs")
        if not _is_number(rhs):
            raise ValueError(
                f"viewer verification problem {problem_id} certificateSeries "
                f"{series_index} comparisonBaseline {baseline_index} rhs is invalid"
            )
        region_id = baseline.get("regionId")
        if region_id is not None:
            if not isinstance(region_id, str) or region_id not in region_ids:
                raise ValueError(
                    f"viewer verification problem {problem_id} certificateSeries "
                    f"{series_index} comparisonBaseline {baseline_index} references "
                    f"unknown region: {region_id}"
                )


def _validate_proof_status_worst(
    status: Mapping[str, Any],
    *,
    problem_id: str,
    status_id: str,
) -> None:
    """Validate the optional measured ``worst`` record (value/point/time/margin)."""

    worst = status.get("worst")
    if worst is None:
        return
    context = f"viewer verification problem {problem_id} proof status {status_id} worst"
    if not isinstance(worst, Mapping):
        raise ValueError(f"{context} must be an object")
    for key in ("value", "margin", "time"):
        if key in worst and not _is_number(worst[key]):
            raise ValueError(f"{context} {key} must be a finite number")
    if "point" in worst:
        point = worst["point"]
        if (
            not isinstance(point, list)
            or not point
            or any(not _is_number(value) for value in point)
        ):
            raise ValueError(f"{context} point must be a non-empty list of finite numbers")


def _validate_region_geometry(problem: VerificationProblem) -> None:
    problem_variable_names = {variable.name for variable in problem.variables}
    region_ids = {region.id for region in problem.regions}
    geometry_region_ids = {geometry.region_id for geometry in problem.region_geometry}

    if problem.regions and geometry_region_ids != region_ids:
        raise ValueError(
            f"verification problem {problem.id!r} region geometry must cover every region"
        )

    for geometry in problem.region_geometry:
        unknown_variables = set(geometry.plane_variables) - problem_variable_names
        if unknown_variables:
            raise ValueError(
                f"region geometry {geometry.region_id!r} uses unknown problem variables: "
                f"{sorted(unknown_variables)}"
            )
        missing = set(geometry.plane_variables) - set(geometry.variable_to_state_axis)
        if missing:
            raise ValueError(
                f"region geometry {geometry.region_id!r} missing variable-to-state-axis "
                f"mappings: {sorted(missing)}"
            )
        expected_axes = tuple(
            geometry.variable_to_state_axis[name] for name in geometry.plane_variables
        )
        if tuple(geometry.state_axes) != expected_axes:
            raise ValueError(
                f"region geometry {geometry.region_id!r} state axes must match its "
                f"variable-to-state-axis mapping"
            )


def _validate_proof_statuses(problem: VerificationProblem) -> None:
    problem_variable_names = {variable.name for variable in problem.variables}

    for status in problem.proof_statuses:
        unknown_variables = set(status.variables) - problem_variable_names
        if unknown_variables:
            raise ValueError(
                f"proof status {status.id!r} uses unknown problem variables: "
                f"{sorted(unknown_variables)}"
            )
