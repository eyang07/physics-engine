# Fourier Learning Lab

The Fourier Learning Lab is an early-study companion for the first Fourier
analysis concepts in Stein and Shakarchi. It is a third viewer domain mounted by
TypeScript at `#/labs/fourier` (the old `#fourier` still works); it does not add or modify an HTML entry point.

The lab shares the Systems visual language: a dark ink stage where the animated
figure dominates, luminous amber/cool data accents, a compact lesson rail, one
contextual inspector, and a play/scrub transport under the stage. Each lesson
has its own composition rather than a shared chart template; KaTeX formulas sit
beneath the animation as secondary captions.

## Lesson Sequence

1. **Fourier coefficients and series** treats coefficients as coordinates in a
   frequency basis. The reconstruction is the main animation: target, glowing
   partial sum, residual, and the harmonic just added (the difference of two
   exported partial sums) share one stage with the lit spectrum bars; a small
   staircase shows the mean-square error falling, and the step example rings
   its Gibbs overshoot.
2. **Convolution and good kernels** synchronizes a translated kernel, its product
   with a signal, the averaged value, and the convolution output sweeping in
   behind a shared position guide. Fejer, Poisson, and periodized Gaussian
   kernels exhibit positivity, unit mass, and concentration (inspector
   checklist); the signed Dirichlet kernel is an explicit comparison whose
   negative lobes fill rose below zero.
3. **Fourier transforms and decrease** places spatial and frequency panels side
   by side with linked peak markers and half-maximum width ticks. Translation,
   modulation, and dilation play backend-computed parameter sweeps so each
   spatial motion and its paired frequency effect animate together;
   `(1+x^2)^-1` introduces moderate decrease beside a Schwartz example via a
   linked pointwise scan.
4. **Mean square and Hilbert space** presents partial sums as orthogonal
   projections: the function stage, a norm triangle with captured-energy bar,
   and the residual staircase all follow one projection order. A decay strip
   compares the moderate-decrease and Schwartz examples through their exported
   weighted suprema (log scale), stated as pointwise decay bounds distinct
   from the L2 geometry.

## Conventions

- Fourier series: `c_n = (2*pi)^-1 integral f(x) exp(-i*n*x) dx` on `[-pi, pi]`.
- Periodic convolution uses normalized measure `dx/(2*pi)`.
- Real-line transform: `f_hat(xi) = integral f(x) exp(-i*x*xi) dx`.
- Analytic formulas remain identities; sampled errors and quadrature values are
  deterministic numerical evidence.

## Data Boundary

`labs/analysis/fourier.py` owns the reusable mathematics.
`labs/export/fourier_lesson.py` owns the `fourier-lessons/v1` contract, and
`labs/scripts/generate_fourier_lab.py` creates the bundle. `viewer/src/labs/fourier/`
parses and renders it without calculating coefficients, transforms,
convolutions, norms, or convergence diagnostics. The transform lesson's
translate/modulate/dilate examples additionally export a closed-form
`frames` parameter sweep (still `fourier-lessons/v1`; additive field) so the
viewer can animate those operations without re-deriving them. The viewer's
only client-side arithmetic on exported samples is presentational: differences
of exported curves (residual, added harmonic), the modulus of exported complex
samples, and linear display interpolation between adjacent sweep frames.

Generated JSON under `data/generated/` and `viewer/public/data/` is regenerable
and must not be committed.

## Checks

```sh
uv run pytest -q labs/tests/test_fourier_analysis.py
uv run python -m labs.scripts.generate_fourier_lab
cd viewer && npm run build
cd viewer && npx playwright test tests/fourier.spec.ts
```
