/**
 * Lesson 3 — the Fourier transform as a paired spatial/frequency stage.
 *
 * Two panels share one baseline with a transform arrow between them. The
 * translate / modulate / dilate examples play a backend-computed parameter
 * sweep, so the paired effect (peak slides ↔ phase stripes tighten; carrier
 * oscillates ↔ frequency bump slides; width narrows ↔ width spreads) is the
 * animation itself. Half-maximum width ticks on both envelopes make the
 * dilation tradeoff explicit. The static Gaussian / moderate-decrease pair
 * animates a linked pointwise scan instead. Curves come from exported
 * samples; only display interpolation between adjacent sweep frames and the
 * on-screen envelope |z| of exported complex samples happen here.
 */
import type { TransformData, TransformExample, TransformFrame } from "../data";
import {
  type Area,
  type Range,
  caption,
  chip,
  clampIndex,
  dot,
  drawStage,
  legend,
  mergedExtent,
  mixSeries,
  palette,
  sampleX,
  strokeSeries,
  valueY,
  verticalGuide,
  zeroLine,
} from "../plot";

/** Display envelope of exported complex samples (no math beyond |z|). */
function envelope(real: readonly number[], imag: readonly number[]): number[] {
  return real.map((value, index) => Math.hypot(value, imag[index]));
}

function argmax(values: readonly number[]): number {
  let best = 0;
  for (let index = 1; index < values.length; index += 1) {
    if (values[index] > values[best]) best = index;
  }
  return best;
}

/** Half-maximum crossing ticks on an envelope: the visual width of a bump. */
function halfMaxTicks(
  ctx: CanvasRenderingContext2D,
  area: Area,
  values: readonly number[],
  range: Range,
  color: string,
): void {
  const peak = argmax(values);
  const half = values[peak] / 2;
  if (!(half > 0)) return;
  let left = peak;
  while (left > 0 && values[left] > half) left -= 1;
  let right = peak;
  while (right < values.length - 1 && values[right] > half) right += 1;
  const y = valueY(area, range, half);
  const x0 = sampleX(area, left, values.length);
  const x1 = sampleX(area, right, values.length);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const x of [x0, x1]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y + 4);
    ctx.stroke();
  }
  ctx.restore();
}

function transformArrow(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.strokeStyle = palette.guide;
  ctx.fillStyle = palette.guide;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - 12, y);
  ctx.lineTo(x + 8, y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 12, y);
  ctx.lineTo(x + 5, y - 4);
  ctx.lineTo(x + 5, y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  caption(ctx, "F", x - 2, y - 8, "center", palette.guide);
}

type CurrentCurves = {
  parameter: number | null;
  spatialReal: number[];
  spatialImag: number[];
  frequencyReal: number[];
  frequencyImag: number[];
  frequencyMagnitude: number[];
};

function currentCurves(example: TransformExample, frameFloat: number): CurrentCurves {
  const frames = example.frames;
  if (!frames || frames.length === 0) {
    return {
      parameter: null,
      spatialReal: example.spatial.real,
      spatialImag: example.spatial.imag,
      frequencyReal: example.frequency.real,
      frequencyImag: example.frequency.imag,
      frequencyMagnitude: example.frequencyMagnitude,
    };
  }
  const lower = clampIndex(Math.floor(frameFloat), frames.length);
  const upper = clampIndex(lower + 1, frames.length);
  const t = Math.max(0, Math.min(1, frameFloat - lower));
  const a: TransformFrame = frames[lower];
  const b: TransformFrame = frames[upper];
  return {
    parameter: a.parameter + (b.parameter - a.parameter) * t,
    spatialReal: mixSeries(a.spatial.real, b.spatial.real, t),
    spatialImag: mixSeries(a.spatial.imag, b.spatial.imag, t),
    frequencyReal: mixSeries(a.frequency.real, b.frequency.real, t),
    frequencyImag: mixSeries(a.frequency.imag, b.frequency.imag, t),
    frequencyMagnitude: mixSeries(a.frequencyMagnitude, b.frequencyMagnitude, t),
  };
}

export function drawTransformScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  _data: TransformData,
  example: TransformExample,
  frameFloat: number,
  frameCount: number,
  mobile: boolean,
): void {
  drawStage(ctx, width, height);
  const curves = currentCurves(example, frameFloat);
  const spatialEnvelope = envelope(curves.spatialReal, curves.spatialImag);
  const hasSpatialImag = curves.spatialImag.some((value) => Math.abs(value) > 1e-6);
  const hasFrequencyImag = curves.frequencyImag.some((value) => Math.abs(value) > 1e-6);

  const margin = mobile ? 18 : 52;
  const gap = mobile ? 0 : 64;
  const spatial: Area = mobile
    ? { x: margin, y: 44, width: width - 2 * margin, height: height * 0.32 }
    : { x: margin, y: 56, width: (width - 2 * margin - gap) / 2, height: height * 0.72 };
  const frequency: Area = mobile
    ? { x: margin, y: height * 0.56, width: width - 2 * margin, height: height * 0.32 }
    : {
        x: margin + spatial.width + gap,
        y: 56,
        width: (width - 2 * margin - gap) / 2,
        height: height * 0.72,
      };

  legend(
    ctx,
    [
      { label: "Re f", color: palette.amber },
      ...(hasSpatialImag ? [{ label: "Im f", color: palette.rose }] : []),
      { label: "|f|", color: palette.targetFaint },
    ],
    spatial.x,
    mobile ? 20 : 24,
  );
  legend(
    ctx,
    [
      { label: "|f̂|", color: palette.cool },
      ...(hasFrequencyImag
        ? [
            { label: "Re f̂", color: palette.target },
            { label: "Im f̂", color: palette.rose },
          ]
        : []),
    ],
    frequency.x,
    mobile ? spatial.y + spatial.height + 34 : 24,
  );

  const spatialRange = mergedExtent([
    curves.spatialReal,
    curves.spatialImag,
    spatialEnvelope,
    example.spatial.real,
  ]);
  const frequencyRange = mergedExtent([
    curves.frequencyReal,
    curves.frequencyImag,
    curves.frequencyMagnitude,
    example.frequencyMagnitude,
  ]);

  // Spatial panel.
  zeroLine(ctx, spatial, spatialRange);
  if (hasSpatialImag) {
    strokeSeries(ctx, spatial, spatialEnvelope, spatialRange, {
      color: palette.targetFaint,
      width: 1.2,
    });
    strokeSeries(ctx, spatial, curves.spatialImag, spatialRange, {
      color: palette.rose,
      width: 1.4,
      alpha: 0.8,
    });
  }
  strokeSeries(ctx, spatial, curves.spatialReal, spatialRange, {
    color: palette.amber,
    width: 2.4,
    glow: true,
  });
  halfMaxTicks(ctx, spatial, spatialEnvelope, spatialRange, palette.amber);

  // Frequency panel.
  zeroLine(ctx, frequency, frequencyRange);
  if (hasFrequencyImag) {
    strokeSeries(ctx, frequency, curves.frequencyReal, frequencyRange, {
      color: palette.target,
      width: 1.1,
      alpha: 0.55,
    });
    strokeSeries(ctx, frequency, curves.frequencyImag, frequencyRange, {
      color: palette.rose,
      width: 1.1,
      alpha: 0.55,
    });
  }
  strokeSeries(ctx, frequency, curves.frequencyMagnitude, frequencyRange, {
    color: palette.cool,
    width: 2.4,
    glow: true,
  });
  halfMaxTicks(ctx, frequency, curves.frequencyMagnitude, frequencyRange, palette.cool);

  // Linked peak markers: where the mass sits in each domain right now.
  const spatialPeak = argmax(spatialEnvelope);
  const frequencyPeak = argmax(curves.frequencyMagnitude);
  const spatialPeakX = sampleX(spatial, spatialPeak, spatialEnvelope.length);
  const frequencyPeakX = sampleX(frequency, frequencyPeak, curves.frequencyMagnitude.length);
  verticalGuide(ctx, spatialPeakX, valueY(spatial, spatialRange, spatialEnvelope[spatialPeak]), valueY(spatial, spatialRange, 0), palette.amberDim);
  verticalGuide(ctx, frequencyPeakX, valueY(frequency, frequencyRange, curves.frequencyMagnitude[frequencyPeak]), valueY(frequency, frequencyRange, 0), palette.coolDim);
  dot(ctx, spatialPeakX, valueY(spatial, spatialRange, spatialEnvelope[spatialPeak]), palette.amberStrong, 3.5);
  dot(ctx, frequencyPeakX, valueY(frequency, frequencyRange, curves.frequencyMagnitude[frequencyPeak]), palette.coolStrong, 3.5);

  // Static examples: a linked pointwise scan gives motion without new math.
  if (curves.parameter === null && frameCount > 1) {
    const fraction = clampIndex(frameFloat, frameCount) / (frameCount - 1);
    const scanIndex = Math.round(fraction * (curves.spatialReal.length - 1));
    const scanSpatialX = sampleX(spatial, scanIndex, curves.spatialReal.length);
    const scanFrequencyX = sampleX(frequency, scanIndex, curves.frequencyMagnitude.length);
    verticalGuide(ctx, scanSpatialX, spatial.y, spatial.y + spatial.height, palette.guide);
    verticalGuide(ctx, scanFrequencyX, frequency.y, frequency.y + frequency.height, palette.guide);
    dot(ctx, scanSpatialX, valueY(spatial, spatialRange, curves.spatialReal[scanIndex]), palette.amberStrong, 3);
    dot(ctx, scanFrequencyX, valueY(frequency, frequencyRange, curves.frequencyMagnitude[scanIndex]), palette.coolStrong, 3);
  }

  if (curves.parameter !== null) {
    chip(
      ctx,
      `${example.parameterLabel ?? "a"} = ${curves.parameter.toFixed(2)}`,
      mobile ? width - margin : width / 2,
      mobile ? 20 : 30,
      width,
      { align: mobile ? "right" : "center", color: palette.amberStrong },
    );
  }
  if (!mobile) {
    transformArrow(ctx, margin + spatial.width + gap / 2, spatial.y + spatial.height * 0.5);
  }

  const spatialAxisY = spatial.y + spatial.height + 16;
  const frequencyAxisY = frequency.y + frequency.height + 16;
  caption(ctx, "space x", spatial.x + spatial.width / 2, spatialAxisY, "center");
  caption(ctx, "frequency ξ", frequency.x + frequency.width / 2, frequencyAxisY, "center");
}
