from __future__ import annotations

import json

import numpy as np
import pytest

from labs.scripts.generate_blackhole_demo import (
    COMPANIONS,
    ISCO_RADIUS,
    SCHWARZSCHILD_RADIUS,
    CompanionSpec,
    _companion_payload,
    _photon_payload,
    build_bundle,
    write_bundle,
)


@pytest.fixture(scope="module")
def bundle() -> dict:
    return build_bundle()


def test_bundle_reference_radii_are_ordered(bundle: dict) -> None:
    assert bundle["kind"] == "blackhole-demo-bundle"
    r_s = bundle["schwarzschildRadius"]
    assert r_s == SCHWARZSCHILD_RADIUS
    assert bundle["photonSphereRadius"] == pytest.approx(1.5 * r_s)
    assert bundle["iscoRadius"] == pytest.approx(ISCO_RADIUS)
    assert r_s < bundle["photonSphereRadius"] < bundle["iscoRadius"]


def test_companion_rosettes_stay_outside_horizon(bundle: dict) -> None:
    assert len(bundle["companions"]) == len(COMPANIONS)
    for companion in bundle["companions"]:
        xy = np.asarray(companion["xy"], dtype=float)
        assert xy.ndim == 2 and xy.shape[1] == 2
        radii = np.hypot(xy[:, 0], xy[:, 1])
        assert np.all(radii > SCHWARZSCHILD_RADIUS)
        time = np.asarray(companion["properTime"], dtype=float)
        assert len(time) == len(xy)
        assert np.all(np.diff(time) > 0.0)
        precession = companion["periapsisPrecession"]
        assert precession["rigor"] == "measured"
        assert precession["precessionPerOrbit"] > 0.0


def test_companion_precession_is_stronger_for_tighter_orbits(bundle: dict) -> None:
    by_p = sorted(
        bundle["companions"], key=lambda c: c["parameters"]["semi_latus_rectum"]
    )
    advances = [c["periapsisPrecession"]["precessionPerOrbit"] for c in by_p]
    assert advances == sorted(advances, reverse=True)


def test_photon_flyby_bends_beyond_weak_field(bundle: dict) -> None:
    photon = bundle["photonFlyby"]
    xy = np.asarray(photon["xy"], dtype=float)
    radii = np.hypot(xy[:, 0], xy[:, 1])
    assert np.all(radii > SCHWARZSCHILD_RADIUS)
    assert photon["closestApproach"] > bundle["photonSphereRadius"]
    bending = photon["lightBending"]
    assert bending["bendingAngle"] > bending["weakFieldPrediction"]


def test_companion_spec_rejects_unstable_orbits() -> None:
    with pytest.raises(ValueError):
        CompanionSpec("unstable", 6.2, 0.3, (0.0, 10.0))


def test_write_bundle_is_compact_json(tmp_path) -> None:
    output = tmp_path / "bundle.json"
    viewer_output = tmp_path / "viewer" / "bundle.json"
    write_bundle(output, viewer_output=viewer_output)
    payload = output.read_text(encoding="utf-8")
    assert viewer_output.read_text(encoding="utf-8") == payload
    parsed = json.loads(payload)
    assert parsed["probeModel"]["rigor"] == "approximation"
    assert "\n" not in payload


def test_payload_helpers_downsample(bundle: dict) -> None:
    small = _companion_payload(COMPANIONS[0], max_points=50)
    assert len(small["xy"]) <= 50
    photon = _photon_payload(max_points=64)
    assert len(photon["xy"]) <= 64
