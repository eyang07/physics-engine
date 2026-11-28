"""Numerical Fourier-analysis primitives with explicit normalizations.

Periodic operations use the normalized measure ``dx / (2*pi)`` on a uniform
grid over one period. The real-line transform uses
``F(xi) = integral f(x) exp(-i*x*xi) dx``. These routines compute lesson data;
the browser only renders their exported samples.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np


def _real_vector(values: Sequence[float], *, name: str) -> np.ndarray:
    array = np.asarray(values, dtype=float)
    if array.ndim != 1 or array.size < 2:
        raise ValueError(f"{name} must be a one-dimensional array with at least two values")
    if not np.all(np.isfinite(array)):
        raise ValueError(f"{name} must contain only finite values")
    return array


@dataclass(frozen=True)
class FourierCoefficients:
    """Complex Fourier coordinates indexed by the integer entries in ``modes``."""

    modes: np.ndarray
    values: np.ndarray

    def __post_init__(self) -> None:
        modes = np.asarray(self.modes, dtype=int)
        values = np.asarray(self.values, dtype=complex)
        if modes.ndim != 1 or values.ndim != 1 or modes.shape != values.shape:
            raise ValueError("modes and values must be one-dimensional arrays of equal length")
        if modes.size == 0 or len(set(modes.tolist())) != modes.size:
            raise ValueError("modes must be nonempty and unique")
        if not np.all(np.isfinite(values.real)) or not np.all(np.isfinite(values.imag)):
            raise ValueError("coefficient values must be finite")
        object.__setattr__(self, "modes", modes)
        object.__setattr__(self, "values", values)

    def partial_sum(self, x: Sequence[float], order: int) -> np.ndarray:
        """Evaluate the orthogonal projection onto modes ``|n| <= order``."""

        if order < 0:
            raise ValueError("order must be nonnegative")
        axis = _real_vector(x, name="x")
        selected = np.abs(self.modes) <= order
        phases = np.exp(1j * np.outer(axis, self.modes[selected]))
        return phases @ self.values[selected]


def periodic_fourier_coefficients(
    values: Sequence[complex],
    max_mode: int,
) -> FourierCoefficients:
    """Compute ``c_n = mean_j f(x_j) exp(-i*n*x_j)`` on ``[-pi, pi)``."""

    samples = np.asarray(values, dtype=complex)
    if samples.ndim != 1 or samples.size < 3:
        raise ValueError("values must be a one-dimensional periodic sample array")
    if max_mode < 0 or 2 * max_mode + 1 > samples.size:
        raise ValueError("max_mode must be nonnegative and below the grid Nyquist limit")
    if not np.all(np.isfinite(samples.real)) or not np.all(np.isfinite(samples.imag)):
        raise ValueError("values must be finite")
    x = np.linspace(-np.pi, np.pi, samples.size, endpoint=False)
    modes = np.arange(-max_mode, max_mode + 1, dtype=int)
    coefficients = np.mean(samples[:, None] * np.exp(-1j * np.outer(x, modes)), axis=0)
    return FourierCoefficients(modes=modes, values=coefficients)


def l2_inner_product(left: Sequence[complex], right: Sequence[complex]) -> complex:
    """Return the periodic ``L2`` inner product using normalized grid measure."""

    a = np.asarray(left, dtype=complex)
    b = np.asarray(right, dtype=complex)
    if a.ndim != 1 or a.shape != b.shape or a.size < 2:
        raise ValueError("left and right must be equal-length one-dimensional arrays")
    return complex(np.mean(a * np.conjugate(b)))


def l2_norm(values: Sequence[complex]) -> float:
    """Return the norm induced by :func:`l2_inner_product`."""

    energy = l2_inner_product(values, values).real
    return float(np.sqrt(max(0.0, energy)))


def periodic_convolution(left: Sequence[complex], right: Sequence[complex]) -> np.ndarray:
    """Circular convolution approximating ``(2*pi)^-1 integral f(x-y)g(y)dy``."""

    a = np.asarray(left, dtype=complex)
    b = np.asarray(right, dtype=complex)
    if a.ndim != 1 or a.shape != b.shape or a.size < 3:
        raise ValueError("left and right must be equal-length one-dimensional arrays")
    return np.fft.ifft(np.fft.fft(a) * np.fft.fft(b)) / a.size


def dirichlet_kernel(x: Sequence[float], order: int) -> np.ndarray:
    """Return ``D_N(x) = sum_{|n|<=N} exp(i*n*x)`` as real samples."""

    axis = _real_vector(x, name="x")
    if order < 0:
        raise ValueError("order must be nonnegative")
    denominator = np.sin(axis / 2.0)
    numerator = np.sin((order + 0.5) * axis)
    result = np.full_like(axis, float(2 * order + 1))
    np.divide(numerator, denominator, out=result, where=np.abs(denominator) >= 1e-12)
    return result


def fejer_kernel(x: Sequence[float], order: int) -> np.ndarray:
    """Return the positive unit-mass Fejer kernel ``K_N`` for ``N >= 1``."""

    axis = _real_vector(x, name="x")
    if order < 1:
        raise ValueError("order must be at least one")
    denominator = np.sin(axis / 2.0)
    numerator = np.sin(order * axis / 2.0)
    result = np.full_like(axis, float(order))
    np.divide(
        numerator * numerator,
        order * denominator * denominator,
        out=result,
        where=np.abs(denominator) >= 1e-12,
    )
    return result


def poisson_kernel(x: Sequence[float], radius: float) -> np.ndarray:
    """Return the positive unit-mass Poisson kernel for ``0 <= radius < 1``."""

    axis = _real_vector(x, name="x")
    if not 0.0 <= radius < 1.0:
        raise ValueError("radius must satisfy 0 <= radius < 1")
    return (1.0 - radius * radius) / (1.0 - 2.0 * radius * np.cos(axis) + radius * radius)


def periodic_gaussian_kernel(x: Sequence[float], sigma: float, *, images: int = 4) -> np.ndarray:
    """Return a numerically normalized periodization of a Gaussian."""

    axis = _real_vector(x, name="x")
    if sigma <= 0.0 or images < 1:
        raise ValueError("sigma and images must be positive")
    kernel = np.zeros_like(axis)
    for image in range(-images, images + 1):
        kernel += np.exp(-0.5 * ((axis + 2.0 * np.pi * image) / sigma) ** 2)
    return kernel / np.mean(kernel)


def fourier_transform(
    x: Sequence[float],
    values: Sequence[complex],
    frequencies: Sequence[float],
) -> np.ndarray:
    """Numerically evaluate the real-line Fourier transform by trapezoidal quadrature."""

    axis = _real_vector(x, name="x")
    samples = np.asarray(values, dtype=complex)
    frequency_axis = _real_vector(frequencies, name="frequencies")
    if samples.ndim != 1 or samples.shape != axis.shape:
        raise ValueError("values must be one-dimensional and aligned with x")
    if np.any(np.diff(axis) <= 0.0):
        raise ValueError("x must be strictly increasing")
    integrand = samples[:, None] * np.exp(-1j * np.outer(axis, frequency_axis))
    return np.trapz(integrand, axis, axis=0)


def weighted_decay_supremum(
    x: Sequence[float], values: Sequence[complex], power: int
) -> float:
    """Return ``sup_x (1 + |x|)^power |f(x)|`` on the supplied grid."""

    axis = _real_vector(x, name="x")
    samples = np.asarray(values, dtype=complex)
    if samples.ndim != 1 or samples.shape != axis.shape:
        raise ValueError("values must be one-dimensional and aligned with x")
    if power < 0:
        raise ValueError("power must be nonnegative")
    return float(np.max((1.0 + np.abs(axis)) ** power * np.abs(samples)))
