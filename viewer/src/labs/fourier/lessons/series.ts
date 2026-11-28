/**
 * Lesson 1 — Fourier coefficients and series.
 *
 * The reconstruction is the dominant animation: the target sits quiet, the
 * partial sum glows, the residual runs thin beneath them, and the harmonic
 * that was just added is drawn on its own so the lit spectrum bars and the
 * new wave read as the same event. A compact error staircase shows the
 * mean-square error falling without competing with the main figure. All
 * curves and numbers are backend-exported; the "added harmonic" is the
 * difference of two exported partial sums.
 */
import { theme } from "../../../design/theme";
import type { SeriesData, SeriesExample } from "../data";
import {
  type Area,
  caption,
  chip,
  clampIndex,
  dot,
  drawStage,
  extent,
  fonts,
  legend,
  mergedExtent,
  palette,
  ring,
  sampleX,
  strokeSeries,
  valueY,
  zeroLine,
} from "../plot";

export function drawSeriesScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: SeriesData,
  example: SeriesExample,
  frameFloat: number,
  mobile: boolean,
): void {
  drawStage(ctx, width, height);
  const frameIndex = clampIndex(Math.floor(frameFloat), example.frames.length);
  const frame = example.frames[frameIndex];
  const previous = frameIndex > 0 ? example.frames[frameIndex - 1] : null;

  const margin = mobile ? 18 : 56;
  const main: Area = {
    x: margin,
    y: 38,
    width: width - 2 * margin,
    height: height * (mobile ? 0.42 : 0.46),
  };
  const spectrum: Area = mobile
    ? { x: margin, y: height * 0.58, width: width - 2 * margin, height: height * 0.17 }
    : { x: margin, y: height * 0.62, width: (width - 2 * margin) * 0.6, height: height * 0.24 };
  const errorPlot: Area = mobile
    ? { x: margin, y: height * 0.83, width: width - 2 * margin, height: height * 0.12 }
    : {
        x: margin + (width - 2 * margin) * 0.7,
        y: height * 0.62,
        width: (width - 2 * margin) * 0.3,
        height: height * 0.24,
      };

  legend(
    ctx,
    [
      { label: "f", color: palette.target },
      { label: `S_${frame.order} f`, color: palette.amber },
      { label: "residual", color: palette.rose },
      { label: "added harmonic", color: palette.cool },
    ],
    main.x,
    18,
  );

  const range = mergedExtent([example.target, frame.approximation]);
  zeroLine(ctx, main, range);
  // The harmonic block added at this step: difference of two exported sums.
  if (previous && frame.order !== previous.order) {
    const added = frame.approximation.map((value, index) => value - previous.approximation[index]);
    strokeSeries(ctx, main, added, range, { color: palette.cool, width: 1.4, alpha: 0.75 });
  }
  strokeSeries(ctx, main, example.target, range, { color: palette.target, width: 1.5 });
  const residual = example.target.map((value, index) => value - frame.approximation[index]);
  strokeSeries(ctx, main, residual, range, { color: palette.rose, width: 1.2, alpha: 0.85 });
  strokeSeries(ctx, main, frame.approximation, range, {
    color: palette.amberStrong,
    width: 2.6,
    glow: true,
  });

  // Gibbs: ring the largest overshoot of the exported residual near the jump.
  if (example.id === "step" && frame.order >= 6) {
    let peakIndex = 0;
    for (let index = 1; index < residual.length; index += 1) {
      if (Math.abs(residual[index]) > Math.abs(residual[peakIndex])) peakIndex = index;
    }
    const gx = sampleX(main, peakIndex, residual.length);
    const gy = valueY(main, range, frame.approximation[peakIndex]);
    ring(ctx, gx, gy, palette.amberStrong);
    chip(ctx, "Gibbs overshoot", gx, gy - 20, width, { align: "center", color: palette.amberStrong });
  }
  if (!mobile) {
    caption(ctx, "x", main.x + main.width / 2, main.y + main.height + 16, "center");
  }

  // Spectrum: which frequencies the current sum has absorbed.
  caption(ctx, "coefficient magnitude |c_n|", spectrum.x, spectrum.y - 8);
  const magnitudes = example.coefficients.magnitude;
  const modes = example.coefficients.modes;
  const maxMagnitude = Math.max(...magnitudes, 1e-9);
  const barWidth = spectrum.width / magnitudes.length;
  magnitudes.forEach((magnitude, index) => {
    const mode = modes[index];
    const included = Math.abs(mode) <= frame.order;
    const justAdded =
      previous !== null && included && Math.abs(mode) > previous.order && frame.order !== previous.order;
    const barHeight = Math.max(1.5, (magnitude / maxMagnitude) * spectrum.height);
    ctx.save();
    if (justAdded) {
      ctx.fillStyle = palette.amberStrong;
      ctx.shadowColor = palette.amber;
      ctx.shadowBlur = 8;
    } else {
      ctx.fillStyle = included ? palette.cool : palette.faint;
      ctx.globalAlpha = included ? 0.92 : 1;
    }
    ctx.fillRect(
      spectrum.x + index * barWidth + 0.5,
      spectrum.y + spectrum.height - barHeight,
      Math.max(1, barWidth - 1),
      barHeight,
    );
    ctx.restore();
  });
  const modeCaptionY = spectrum.y + spectrum.height + 14;
  caption(ctx, String(modes[0]), spectrum.x, modeCaptionY, "left");
  caption(ctx, "n = 0", spectrum.x + spectrum.width / 2, modeCaptionY, "center");
  caption(ctx, String(modes[modes.length - 1]), spectrum.x + spectrum.width, modeCaptionY, "right");

  // Mean-square error staircase over the exported orders.
  caption(ctx, "error vs N", errorPlot.x, errorPlot.y - 8);
  const errors = example.frames.map((entry) => entry.l2Error);
  const errorRange = extent(errors);
  strokeSeries(ctx, errorPlot, errors, errorRange, { color: palette.cool, width: 1.4, alpha: 0.9 });
  errors.forEach((value, index) => {
    const x = sampleX(errorPlot, index, errors.length);
    const y = valueY(errorPlot, errorRange, value);
    if (index === frameIndex) {
      dot(ctx, x, y, palette.amberStrong, 3.5);
    } else {
      dot(ctx, x, y, palette.coolDim, 1.8, false);
    }
  });
  chip(
    ctx,
    `L2 ${frame.l2Error.toFixed(3)}`,
    sampleX(errorPlot, frameIndex, errors.length),
    valueY(errorPlot, errorRange, frame.l2Error) - 16,
    width,
    { align: "center", color: theme.textPrimary, font: fonts.monoSmall },
  );
}
