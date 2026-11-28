from __future__ import annotations

import numpy as np

from labs.analysis import (
    fejer_kernel,
    fourier_transform,
    l2_inner_product,
    l2_norm,
    periodic_convolution,
    periodic_fourier_coefficients,
    poisson_kernel,
    weighted_decay_supremum,
)
from labs.export import FOURIER_LESSON_SCHEMA_VERSION
from labs.scripts.generate_fourier_lab import generate_fourier_lab


def test_trigonometric_signal_has_expected_complex_coefficients() -> None:
    x = np.linspace(-np.pi, np.pi, 512, endpoint=False)
    values = 0.8 * np.cos(x) + 0.35 * np.sin(2.0 * x)
    coefficients = periodic_fourier_coefficients(values, 5)
    by_mode = dict(zip(coefficients.modes.tolist(), coefficients.values.tolist(), strict=True))

    assert np.isclose(by_mode[1], 0.4)
    assert np.isclose(by_mode[-1], 0.4)
    assert np.isclose(by_mode[2], -0.175j)
    assert np.isclose(by_mode[-2], 0.175j)
    assert np.allclose(coefficients.partial_sum(x, 2).real, values, atol=1e-12)


def test_real_signal_coefficients_have_conjugate_symmetry() -> None:
    x = np.linspace(-np.pi, np.pi, 256, endpoint=False)
    coefficients = periodic_fourier_coefficients(np.exp(np.cos(x)), 12)
    by_mode = dict(zip(coefficients.modes.tolist(), coefficients.values.tolist(), strict=True))
    for mode in range(1, 13):
        assert np.isclose(by_mode[-mode], np.conjugate(by_mode[mode]))


def test_periodic_convolution_preserves_constants_and_kernel_mass() -> None:
    x = np.linspace(0.0, 2.0 * np.pi, 320, endpoint=False)
    kernel = poisson_kernel(x, 0.82)
    output = periodic_convolution(np.ones_like(x), kernel)
    assert np.isclose(np.mean(kernel), 1.0, atol=1e-12)
    assert np.allclose(output.real, 1.0, atol=1e-12)
    assert np.max(np.abs(output.imag)) < 1e-12


def test_fejer_kernels_are_positive_unit_mass_and_concentrate() -> None:
    x = np.linspace(-np.pi, np.pi, 2048, endpoint=False)
    broad = fejer_kernel(x, 6)
    narrow = fejer_kernel(x, 30)
    outside = np.abs(x) > 0.7

    assert np.min(broad) >= -1e-12
    assert np.min(narrow) >= -1e-12
    assert np.isclose(np.mean(broad), 1.0, atol=1e-12)
    assert np.isclose(np.mean(narrow), 1.0, atol=1e-12)
    assert np.mean(narrow[outside]) < np.mean(broad[outside])


def test_numerical_gaussian_transform_matches_closed_form() -> None:
    x = np.linspace(-9.0, 9.0, 4001)
    xi = np.linspace(-4.0, 4.0, 81)
    transform = fourier_transform(x, np.exp(-0.5 * x * x), xi)
    expected = np.sqrt(2.0 * np.pi) * np.exp(-0.5 * xi * xi)
    assert np.allclose(transform.real, expected, atol=2e-6)
    assert np.max(np.abs(transform.imag)) < 1e-12


def test_fourier_projection_residual_is_orthogonal_and_error_decreases() -> None:
    x = np.linspace(-np.pi, np.pi, 512, endpoint=False)
    target = np.where(np.cos(x) >= 0.0, 1.0, -1.0)
    coefficients = periodic_fourier_coefficients(target, 40)
    errors = []
    for order in [1, 3, 7, 15, 31]:
        projection = coefficients.partial_sum(x, order)
        residual = target - projection
        errors.append(l2_norm(residual))
        assert abs(l2_inner_product(residual, projection)) < 1e-12
        assert np.isclose(
            l2_norm(target) ** 2,
            l2_norm(projection) ** 2 + l2_norm(residual) ** 2,
            atol=1e-12,
        )
    assert np.all(np.diff(errors) <= 1e-12)


def test_weighted_decay_separates_polynomial_and_schwartz_examples() -> None:
    x = np.linspace(-40.0, 40.0, 4001)
    moderate = 1.0 / (1.0 + x * x)
    schwartz = np.exp(-0.5 * x * x)
    assert weighted_decay_supremum(x, moderate, 4) > 100.0
    assert weighted_decay_supremum(x, schwartz, 4) < 20.0


def test_generated_fourier_bundle_is_complete_and_finite() -> None:
    bundle = generate_fourier_lab()
    payload = bundle.to_dict()
    assert payload["schemaVersion"] == FOURIER_LESSON_SCHEMA_VERSION
    assert [lesson["id"] for lesson in payload["lessons"]] == [
        "series",
        "convolution",
        "transform",
        "hilbert",
    ]
    assert len(payload["lessons"][0]["data"]["examples"]) == 3
    assert len(payload["lessons"][1]["data"]["variants"]) == 7
    assert payload["lessons"][3]["data"]["frames"][-1]["residualNorm"] < 0.12

    transform_examples = {
        example["id"]: example for example in payload["lessons"][2]["data"]["examples"]
    }
    for animated_id in ("translated", "modulated", "dilated"):
        frames = transform_examples[animated_id]["frames"]
        assert len(frames) == 21
        # The sweep ends at the static example's parameter value.
        assert np.allclose(
            frames[-1]["spatial"]["real"],
            transform_examples[animated_id]["spatial"]["real"],
            atol=1e-4,
        )
        assert np.allclose(
            frames[-1]["frequencyMagnitude"],
            transform_examples[animated_id]["frequencyMagnitude"],
            atol=1e-4,
        )
    # The sweep starts at the base Gaussian pair.
    assert np.allclose(
        transform_examples["translated"]["frames"][0]["spatial"]["real"],
        transform_examples["gaussian"]["spatial"]["real"],
        atol=1e-4,
    )
