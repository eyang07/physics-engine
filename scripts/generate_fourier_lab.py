"""Generate the deterministic data bundle for the Fourier Learning Lab."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Callable, Sequence

import numpy as np

from engine.analysis import (
    dirichlet_kernel,
    fejer_kernel,
    l2_inner_product,
    l2_norm,
    periodic_convolution,
    periodic_fourier_coefficients,
    periodic_gaussian_kernel,
    poisson_kernel,
    weighted_decay_supremum,
)
from engine.export import FourierLesson, FourierLessonBundle


def _real(values: np.ndarray) -> list[float]:
    return np.real_if_close(values, tol=1000).real.astype(float).tolist()


def _complex(values: np.ndarray) -> dict[str, list[float]]:
    array = np.asarray(values, dtype=complex)
    return {"real": array.real.astype(float).tolist(), "imag": array.imag.astype(float).tolist()}


def _series_examples() -> dict[str, object]:
    x = np.linspace(-np.pi, np.pi, 384, endpoint=False)
    definitions: tuple[tuple[str, str, str, Callable[[np.ndarray], np.ndarray]], ...] = (
        (
            "smooth",
            "Smooth signal",
            r"0.80\cos x+0.35\sin 2x+0.18\cos 4x",
            lambda axis: 0.8 * np.cos(axis) + 0.35 * np.sin(2 * axis) + 0.18 * np.cos(4 * axis),
        ),
        (
            "triangle",
            "Triangle wave",
            r"1-2|x|/\pi",
            lambda axis: 1.0 - 2.0 * np.abs(axis) / np.pi,
        ),
        (
            "step",
            "Step wave",
            r"\operatorname{sgn}(\cos x)",
            lambda axis: np.where(np.cos(axis) >= 0.0, 1.0, -1.0),
        ),
    )
    orders = [0, 1, 2, 3, 4, 6, 8, 12, 18, 26, 36]
    examples: list[dict[str, object]] = []
    for id_, title, formula, function in definitions:
        target = function(x)
        coefficients = periodic_fourier_coefficients(target, max(orders))
        frames = []
        for order in orders:
            approximation = coefficients.partial_sum(x, order)
            residual = target - approximation
            frames.append(
                {
                    "order": order,
                    "approximation": _real(approximation),
                    "l2Error": l2_norm(residual),
                    "maxError": float(np.max(np.abs(residual))),
                }
            )
        values = coefficients.values
        examples.append(
            {
                "id": id_,
                "title": title,
                "formula": formula,
                "target": target.astype(float).tolist(),
                "coefficients": {
                    "modes": coefficients.modes.tolist(),
                    **_complex(values),
                    "magnitude": np.abs(values).astype(float).tolist(),
                    "phase": np.angle(values).astype(float).tolist(),
                },
                "frames": frames,
            }
        )
    return {"x": x.astype(float).tolist(), "orders": orders, "examples": examples}


def _centered(values: np.ndarray) -> list[float]:
    return np.fft.fftshift(np.asarray(values, dtype=float)).tolist()


def _convolution_examples() -> dict[str, object]:
    count = 320
    theta = np.linspace(0.0, 2.0 * np.pi, count, endpoint=False)
    centered_x = np.linspace(-np.pi, np.pi, count, endpoint=False)
    wrapped = (theta + np.pi) % (2.0 * np.pi) - np.pi
    source = np.where(np.abs(wrapped) <= np.pi / 3.0, 1.0, 0.0)
    kernels: tuple[tuple[str, str, str, np.ndarray, bool], ...] = (
        ("fejer-6", "Fejer N = 6", "positive / unit mass", fejer_kernel(theta, 6), True),
        ("fejer-18", "Fejer N = 18", "positive / concentrated", fejer_kernel(theta, 18), True),
        ("poisson-070", "Poisson r = 0.70", "positive / unit mass", poisson_kernel(theta, 0.70), True),
        ("poisson-092", "Poisson r = 0.92", "positive / concentrated", poisson_kernel(theta, 0.92), True),
        ("gaussian-065", "Gaussian sigma = 0.65", "positive / periodized", periodic_gaussian_kernel(wrapped, 0.65), True),
        ("gaussian-025", "Gaussian sigma = 0.25", "positive / concentrated", periodic_gaussian_kernel(wrapped, 0.25), True),
        ("dirichlet-12", "Dirichlet N = 12", "signed comparison kernel", dirichlet_kernel(theta, 12), False),
    )
    centered_indices = np.linspace(-count // 2, count // 2 - 1, 49, dtype=int)
    frame_indices = np.mod(centered_indices, count)
    variants: list[dict[str, object]] = []
    for id_, title, quality, kernel, good in kernels:
        output = periodic_convolution(source, kernel).real
        frames = []
        for index in frame_indices:
            translated = np.roll(kernel, int(index))
            product = source * translated
            frames.append(
                {
                    "position": float(wrapped[index]),
                    "kernel": _centered(translated),
                    "product": _centered(product),
                    "value": float(np.mean(product)),
                }
            )
        outside = np.abs(wrapped) > np.pi / 3.0
        variants.append(
            {
                "id": id_,
                "title": title,
                "quality": quality,
                "isGoodKernel": good,
                "kernel": _centered(kernel),
                "output": _centered(output),
                "mass": float(np.mean(kernel)),
                "minimum": float(np.min(kernel)),
                "outerMass": float(np.mean(np.abs(kernel[outside]))),
                "frames": frames,
            }
        )
    return {
        "x": centered_x.astype(float).tolist(),
        "source": _centered(source),
        "variants": variants,
    }


def _rounded(values: np.ndarray) -> list[float]:
    return np.round(np.asarray(values, dtype=float), 5).tolist()


def _rounded_complex(values: np.ndarray) -> dict[str, list[float]]:
    array = np.asarray(values, dtype=complex)
    return {"real": _rounded(array.real), "imag": _rounded(array.imag)}


def _transform_frames(
    x: np.ndarray,
    xi: np.ndarray,
    parameters: np.ndarray,
    spatial_of: Callable[[float], np.ndarray],
    frequency_of: Callable[[float], np.ndarray],
) -> list[dict[str, object]]:
    """Closed-form parameter sweep so the viewer can animate an operation."""

    frames: list[dict[str, object]] = []
    for parameter in parameters:
        spatial = spatial_of(float(parameter))
        frequency = frequency_of(float(parameter))
        frames.append(
            {
                "parameter": float(parameter),
                "spatial": _rounded_complex(spatial),
                "frequency": _rounded_complex(frequency),
                "frequencyMagnitude": _rounded(np.abs(frequency)),
            }
        )
    return frames


def _transform_examples() -> dict[str, object]:
    x = np.linspace(-8.0, 8.0, 401)
    xi = np.linspace(-8.0, 8.0, 401)
    root_two_pi = np.sqrt(2.0 * np.pi)

    gaussian = np.exp(-0.5 * x * x)
    gaussian_hat = root_two_pi * np.exp(-0.5 * xi * xi)
    shift = 2.0
    modulation = 3.0
    dilation = 1.7
    steps = np.linspace(0.0, 1.0, 21)
    frames_by_id: dict[str, tuple[str, list[dict[str, object]]]] = {
        "translated": (
            "a",
            _transform_frames(
                x,
                xi,
                shift * steps,
                lambda a: np.exp(-0.5 * (x - a) ** 2).astype(complex),
                lambda a: (np.exp(-1j * a * xi) * gaussian_hat).astype(complex),
            ),
        ),
        "modulated": (
            "b",
            _transform_frames(
                x,
                xi,
                modulation * steps,
                lambda b: (np.exp(1j * b * x) * gaussian).astype(complex),
                lambda b: (root_two_pi * np.exp(-0.5 * (xi - b) ** 2)).astype(complex),
            ),
        ),
        "dilated": (
            "a",
            _transform_frames(
                x,
                xi,
                1.0 + (dilation - 1.0) * steps,
                lambda a: np.exp(-0.5 * (a * x) ** 2).astype(complex),
                lambda a: ((root_two_pi / a) * np.exp(-0.5 * (xi / a) ** 2)).astype(complex),
            ),
        ),
    }
    definitions = (
        (
            "gaussian",
            "Gaussian / Schwartz",
            r"e^{-x^2/2}\ \longleftrightarrow\ \sqrt{2\pi}e^{-\xi^2/2}",
            gaussian.astype(complex),
            gaussian_hat.astype(complex),
            "rapid decrease with every derivative",
        ),
        (
            "translated",
            "Translate in space",
            r"f(x-a)\ \longleftrightarrow\ e^{-ia\xi}\widehat f(\xi)",
            np.exp(-0.5 * (x - shift) ** 2).astype(complex),
            (np.exp(-1j * shift * xi) * gaussian_hat).astype(complex),
            "translation becomes frequency-dependent phase",
        ),
        (
            "modulated",
            "Modulate in space",
            r"e^{ibx}f(x)\ \longleftrightarrow\ \widehat f(\xi-b)",
            (np.exp(1j * modulation * x) * gaussian).astype(complex),
            (root_two_pi * np.exp(-0.5 * (xi - modulation) ** 2)).astype(complex),
            "oscillation shifts the frequency profile",
        ),
        (
            "dilated",
            "Compress in space",
            r"f(ax)\ \longleftrightarrow\ a^{-1}\widehat f(\xi/a)",
            np.exp(-0.5 * (dilation * x) ** 2).astype(complex),
            ((root_two_pi / dilation) * np.exp(-0.5 * (xi / dilation) ** 2)).astype(complex),
            "narrower in space means wider in frequency",
        ),
        (
            "moderate",
            "Moderate decrease",
            r"(1+x^2)^{-1}\ \longleftrightarrow\ \pi e^{-|\xi|}",
            (1.0 / (1.0 + x * x)).astype(complex),
            (np.pi * np.exp(-np.abs(xi))).astype(complex),
            "integrable polynomial decay, but not Schwartz",
        ),
    )
    return {
        "x": x.astype(float).tolist(),
        "xi": xi.astype(float).tolist(),
        "examples": [
            {
                "id": id_,
                "title": title,
                "formula": formula,
                "note": note,
                "spatial": _complex(spatial),
                "frequency": _complex(frequency),
                "spatialMagnitude": np.abs(spatial).astype(float).tolist(),
                "frequencyMagnitude": np.abs(frequency).astype(float).tolist(),
                **(
                    {
                        "parameterLabel": frames_by_id[id_][0],
                        "frames": frames_by_id[id_][1],
                    }
                    if id_ in frames_by_id
                    else {}
                ),
            }
            for id_, title, formula, spatial, frequency, note in definitions
        ],
    }


def _hilbert_example() -> dict[str, object]:
    x = np.linspace(-np.pi, np.pi, 384, endpoint=False)
    target = np.where(np.cos(x) >= 0.0, 1.0, -1.0)
    orders = [0, 1, 2, 3, 5, 8, 12, 18, 26, 36]
    coefficients = periodic_fourier_coefficients(target, max(orders))
    target_energy = l2_norm(target) ** 2
    frames = []
    for order in orders:
        projection = coefficients.partial_sum(x, order)
        residual = target - projection
        projection_energy = l2_norm(projection) ** 2
        frames.append(
            {
                "order": order,
                "projection": _real(projection),
                "residual": _real(residual),
                "targetNorm": float(np.sqrt(target_energy)),
                "projectionNorm": float(np.sqrt(projection_energy)),
                "residualNorm": l2_norm(residual),
                "orthogonalityResidual": float(abs(l2_inner_product(residual, projection))),
                "capturedEnergy": float(projection_energy / target_energy),
            }
        )

    decay_x = np.linspace(-12.0, 12.0, 481)
    moderate = 1.0 / (1.0 + decay_x * decay_x)
    schwartz = np.exp(-0.5 * decay_x * decay_x)
    schwartz_derivative = -decay_x * schwartz
    powers = list(range(7))
    spaces = (
        (
            "moderate",
            "Moderate decrease",
            r"|f(x)|\leq A/(1+x^2)",
            moderate,
            "Enough decay for the elementary transform theory used here.",
        ),
        (
            "schwartz",
            "Schwartz space",
            r"\sup_x |x^m f^{(n)}(x)|<\infty\quad(m,n\geq0)",
            schwartz,
            "The function and every derivative decay faster than every power.",
        ),
    )
    return {
        "x": x.astype(float).tolist(),
        "target": target.astype(float).tolist(),
        "orders": orders,
        "frames": frames,
        "decay": {
            "x": decay_x.astype(float).tolist(),
            "powers": powers,
            "spaces": [
                {
                    "id": id_,
                    "title": title,
                    "formula": formula,
                    "note": note,
                    "values": values.astype(float).tolist(),
                    "weightedSuprema": [
                        weighted_decay_supremum(decay_x, values, power) for power in powers
                    ],
                    "firstDerivative": (
                        schwartz_derivative.astype(float).tolist() if id_ == "schwartz" else []
                    ),
                }
                for id_, title, formula, values, note in spaces
            ],
        },
    }


def generate_fourier_lab() -> FourierLessonBundle:
    """Return all backend-computed data and concise teaching copy for the lab."""

    return FourierLessonBundle(
        conventions={
            "fourierSeries": r"c_n=(2\pi)^{-1}\int_{-\pi}^{\pi}f(x)e^{-inx}\,dx",
            "periodicConvolution": r"(f*g)(x)=(2\pi)^{-1}\int_{-\pi}^{\pi}f(x-y)g(y)\,dy",
            "fourierTransform": r"\widehat f(\xi)=\int_{\mathbb R}f(x)e^{-ix\xi}\,dx",
            "evidence": "Analytic identities are labeled in copy; plotted quadrature and sampled errors are numerical evidence.",
        },
        lessons=(
            FourierLesson(
                id="series",
                title="Build a function from frequencies",
                kicker="Fourier coefficients and series",
                formula=r"S_Nf(x)=\sum_{|n|\leq N}c_ne^{inx}",
                explanation=(
                    "Each Fourier coefficient is a coordinate along one frequency. "
                    "Adding coordinates builds the partial sum: smooth signals settle quickly, "
                    "while a jump keeps a narrow overshoot even as its overall error shrinks."
                ),
                data=_series_examples(),
            ),
            FourierLesson(
                id="convolution",
                title="Slide, weight, and average",
                kicker="Convolution and good kernels",
                formula=r"(f*K)(x)=(2\pi)^{-1}\int f(y)K(x-y)\,dy",
                explanation=(
                    "Convolution places a shifted kernel over the signal and averages their product. "
                    "A good kernel has unit mass, stays nonnegative, and concentrates near zero, so "
                    "the average becomes increasingly local without inventing new total mass."
                ),
                data=_convolution_examples(),
            ),
            FourierLesson(
                id="transform",
                title="Read a function by frequency",
                kicker="Fourier transform and decrease",
                formula=r"\widehat f(\xi)=\int_{\mathbb R}f(x)e^{-ix\xi}\,dx",
                explanation=(
                    "The Fourier transform records how a function aligns with every real frequency. "
                    "Translation changes phase, modulation shifts frequency, and compression spreads "
                    "the transform; sufficient decrease makes each integral well behaved."
                ),
                data=_transform_examples(),
            ),
            FourierLesson(
                id="hilbert",
                title="Approximation as projection",
                kicker="Mean square, Schwartz, and Hilbert space",
                formula=r"\|f-S_Nf\|_2^2=\|f\|_2^2-\|S_Nf\|_2^2",
                explanation=(
                    "In the Hilbert space L2, functions have lengths, angles, and orthogonal "
                    "projections. Fourier partial sums are best approximations in nested frequency "
                    "spaces, so mean-square error falls even when pointwise behavior near a jump is rough."
                ),
                data=_hilbert_example(),
            ),
        ),
    )


def write_fourier_lab(output: Path, *, viewer_output: Path | None = None) -> FourierLessonBundle:
    bundle = generate_fourier_lab()
    bundle.write_json(output)
    if viewer_output is not None:
        bundle.write_json(viewer_output)
    return bundle


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate Fourier Learning Lab data.")
    parser.add_argument("--output", type=Path, default=Path("data/generated/fourier_lab.json"))
    parser.add_argument(
        "--viewer-output",
        type=Path,
        default=Path("viewer/public/data/fourier_lab.json"),
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    write_fourier_lab(args.output, viewer_output=args.viewer_output)
    print(f"Wrote Fourier lesson data to {args.output}")


if __name__ == "__main__":
    main()
