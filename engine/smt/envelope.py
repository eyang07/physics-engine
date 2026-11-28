"""Safe-parameter envelope for one rational design parameter (e.g. ``dt``).

Each probe value ``p`` builds the sampled loop for ``p`` and returns one of:

- ``safe``: an invariant from :func:`engine.smt.infer.infer_invariant` whose
  continuous-time conditions are closed (by one or both solvers; the
  standing says which);
- ``unsafe``: a counterexample trace that replays exactly -- first a
  sample-time trace (:func:`engine.smt.bmc.bmc`, linear), else a
  between-samples one (:func:`engine.smt.bmc.bmc_between_samples`);
- ``open``: neither within the iteration cap and the search depth.

A probe's outcome is a fact about that value only. :func:`bisect` searches
between a known-safe and a known-unsafe value and **assumes the safe values
form one interval with a single boundary between them; that is not proved**,
so the bracket it returns locates the boundary only under that assumption.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Sequence

import sympy as sp

from engine.sampled.loop import SampledLoop
from engine.smt.bmc import bmc, bmc_between_samples
from engine.smt.infer import InferenceResult, infer_invariant
from engine.smt.standing import STANDING_CLOSED, STANDING_CLOSED_BY_BOTH
from engine.smt.transition import DecidedConditions

SAFE = "safe"
UNSAFE = "unsafe"
OPEN = "open"
BISECTION_CAVEAT = (
    "Bisection assumes the safe parameter values form a single interval with one "
    "boundary between the safe and unsafe endpoints. This is not proved; only the "
    "probed values themselves are established."
)


@dataclass(frozen=True)
class Probe:
    value: sp.Rational
    outcome: str
    standing: str
    detail: str
    inference: InferenceResult | None = field(default=None, compare=False, repr=False)
    trace: Mapping[str, Any] | None = None
    trace_kind: str | None = None
    decided: DecidedConditions | None = field(default=None, compare=False, repr=False)

    def __post_init__(self) -> None:
        if self.outcome not in (SAFE, UNSAFE, OPEN):
            raise ValueError("probe outcome must be safe, unsafe or open")
        if (self.outcome == UNSAFE) != (self.trace is not None):
            raise ValueError("a probe is unsafe exactly when it carries a trace")

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "value": str(self.value),
            "outcome": self.outcome,
            "standing": self.standing,
            "detail": self.detail,
        }
        if self.inference is not None:
            payload["invariant"] = self.inference.evidence()["invariant"]
            payload["inferenceIterations"] = len(self.inference.iterations)
        if self.trace is not None:
            payload["trace"] = dict(self.trace)
            payload["traceKind"] = self.trace_kind
        return payload


def decide_loop(
    loop: SampledLoop,
    value: sp.Rational,
    *,
    initial: sp.Basic,
    safe: sp.Basic,
    prefix: str,
    max_steps: int = 8,
    infer_options: Mapping[str, Any] | None = None,
    between_samples_search: bool = True,
    invariant_prefix: str | None = None,
) -> Probe:
    """Invariant, replayable trace, or open for one loop (the probe of ``value``)."""

    value = sp.Rational(value)
    inference = infer_invariant(
        loop, initial=initial, safe=safe, prefix=invariant_prefix or f"{prefix}:invariant",
        **dict(infer_options or {}),
    )
    if inference.standing in (STANDING_CLOSED, STANDING_CLOSED_BY_BOTH):
        return Probe(value, SAFE, inference.standing, inference.reason, inference, decided=inference.decided)
    sampled = bmc(
        loop.closed_map(),
        initial=initial,
        safe=safe,
        max_steps=max_steps,
        disturbances=loop.disturbances,
        prefix=f"{prefix}:bmc",
    )
    if sampled.trace is not None:
        detail = f"sample-time exit after {sampled.trace.length} steps (replayed exactly)"
        return Probe(value, UNSAFE, sampled.standing, detail, inference, sampled.trace.to_dict(), "sample-time", sampled.decided)
    decided = sampled.decided
    if between_samples_search:
        between = bmc_between_samples(
            loop, initial=initial, safe=safe, max_steps=max_steps, prefix=f"{prefix}:between"
        )
        decided = between.decided
        if between.trace is not None:
            detail = (
                f"exit between samples on interval {between.trace.samples.length} at "
                f"tau = {between.trace.tau} (replayed exactly)"
            )
            return Probe(value, UNSAFE, between.standing, detail, inference, between.trace.to_dict(), "between-samples", decided)
    detail = f"no invariant ({inference.reason}) and no trace within {max_steps} steps"
    return Probe(value, OPEN, "open", detail, inference, decided=decided)


def probe(
    factory: Callable[[sp.Rational], SampledLoop], value: sp.Rational, *, prefix: str, **options: Any
) -> Probe:
    """:func:`decide_loop` on ``factory(value)``."""

    return decide_loop(factory(sp.Rational(value)), value, prefix=prefix, **options)


@dataclass(frozen=True)
class Envelope:
    parameter: str
    probes: tuple[Probe, ...]
    bisection: Mapping[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "parameter": self.parameter,
            "probes": [p.to_dict() for p in self.probes],
        }
        if self.bisection is not None:
            payload["bisection"] = dict(self.bisection)
        return payload


def slug(value: sp.Rational) -> str:
    return ("m" if value < 0 else "") + str(abs(value)).replace("/", "-")


def bisect_values(
    run: Callable[[sp.Rational], Probe], *, safe_value: sp.Rational, unsafe_value: sp.Rational, steps: int
) -> tuple[tuple[Probe, ...], dict[str, str]]:
    """Bisect between a safe and an unsafe value; stops at an ``open`` probe.

    Returns the probes sorted by value and the bisection record (with
    :data:`BISECTION_CAVEAT`).
    """

    lo, hi = run(sp.Rational(safe_value)), run(sp.Rational(unsafe_value))
    if lo.outcome != SAFE or hi.outcome != UNSAFE:
        raise ValueError("bisection needs a safe and an unsafe endpoint")
    probes = [lo, hi]
    safe_end, unsafe_end, stopped = lo.value, hi.value, ""
    for _ in range(steps):
        middle = run((safe_end + unsafe_end) / 2)
        probes.append(middle)
        if middle.outcome == SAFE:
            safe_end = middle.value
        elif middle.outcome == UNSAFE:
            unsafe_end = middle.value
        else:
            stopped = f"stopped at an open probe ({middle.value})"
            break
    bisection = {
        "safeEnd": str(safe_end),
        "unsafeEnd": str(unsafe_end),
        "assumption": BISECTION_CAVEAT,
        "stopped": stopped,
    }
    return tuple(sorted(probes, key=lambda p: p.value)), bisection


def bisect(
    factory: Callable[[sp.Rational], SampledLoop],
    *,
    parameter: str,
    safe_value: sp.Rational,
    unsafe_value: sp.Rational,
    steps: int,
    prefix: str,
    **options: Any,
) -> Envelope:
    """:func:`bisect_values` over ``factory`` (probe prefixes ``prefix:<value>``)."""

    probes, bisection = bisect_values(
        lambda v: probe(factory, v, prefix=f"{prefix}:{slug(v)}", **options),
        safe_value=safe_value, unsafe_value=unsafe_value, steps=steps,
    )
    return Envelope(parameter, probes, bisection)


__all__ = [
    "BISECTION_CAVEAT",
    "Envelope",
    "OPEN",
    "Probe",
    "SAFE",
    "UNSAFE",
    "bisect",
    "bisect_values",
    "decide_loop",
    "probe",
    "slug",
]
