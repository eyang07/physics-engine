/**
 * Lesson 4 — mean-square convergence as orthogonal projection.
 *
 * One composition instead of three unrelated plots: the function stage
 * (target = projection + residual, in the palette every lesson uses), the
 * norm triangle whose legs are the exported ‖S_N f‖ and ‖f − S_N f‖ with an
 * energy bar underneath, and the residual-norm staircase — all driven by the
 * same projection order, so growing N visibly rotates energy from the
 * residual leg into the projection leg. A separate strip compares the
 * moderate-decrease and Schwartz decay classes through their exported
 * weighted suprema, presented as bounds on decay — not as an L2 statement.
 */
import { theme } from "../../../design/theme";
import type { HilbertData } from "../data";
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
  sampleX,
  strokeSeries,
  valueY,
  zeroLine,
} from "../plot";

function drawNormTriangle(
  ctx: CanvasRenderingContext2D,
  area: Area,
  projectionNorm: number,
  residualNorm: number,
  targetNorm: number,
  capturedEnergy: number,
  canvasWidth: number,
): void {
  const scale = Math.min(area.width * 0.82, area.height * 0.8);
  const originX = area.x + (area.width - scale) / 2;
  const originY = area.y + area.height * 0.86;
  const legX = scale * (projectionNorm / Math.max(targetNorm, 1e-9));
  const legY = scale * (residualNorm / Math.max(targetNorm, 1e-9));
  const tipX = originX + legX;
  const tipY = originY - legY;

  ctx.save();
  ctx.lineCap = "round";
  // Hypotenuse ‖f‖ — the fixed total length.
  ctx.strokeStyle = palette.target;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(originX, originY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  // Projection leg ‖S_N f‖.
  ctx.strokeStyle = palette.amberStrong;
  ctx.lineWidth = 3;
  ctx.shadowColor = palette.amber;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(originX, originY);
  ctx.lineTo(tipX, originY);
  ctx.stroke();
  // Residual leg ‖f − S_N f‖.
  ctx.strokeStyle = palette.cool;
  ctx.shadowColor = palette.cool;
  ctx.beginPath();
  ctx.moveTo(tipX, originY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.shadowBlur = 0;
  // The right angle where projection meets residual.
  const square = Math.min(9, legX * 0.5, legY * 0.5);
  if (square > 3) {
    ctx.strokeStyle = palette.guide;
    ctx.lineWidth = 1;
    ctx.strokeRect(tipX - square, originY - square, square, square);
  }
  ctx.restore();

  chip(ctx, "‖S_N f‖", originX + legX / 2, originY + 13, canvasWidth, {
    align: "center",
    color: palette.amberStrong,
    font: fonts.monoSmall,
  });
  chip(ctx, "‖f−S_N f‖", tipX + 8, originY - legY / 2, canvasWidth, {
    color: palette.cool,
    font: fonts.monoSmall,
  });
  chip(ctx, "‖f‖", originX + legX * 0.32, originY - legY * 0.55, canvasWidth, {
    align: "right",
    color: theme.textMuted,
    font: fonts.monoSmall,
  });

  // Captured-energy bar: the Pythagorean identity as a fill level.
  const barY = area.y + area.height + 12;
  ctx.save();
  ctx.fillStyle = palette.faint;
  ctx.beginPath();
  ctx.roundRect(area.x, barY, area.width, 6, 3);
  ctx.fill();
  ctx.fillStyle = palette.amber;
  ctx.shadowColor = palette.amber;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.roundRect(area.x, barY, area.width * Math.max(0.01, Math.min(1, capturedEnergy)), 6, 3);
  ctx.fill();
  ctx.restore();
  caption(
    ctx,
    `${(100 * capturedEnergy).toFixed(1)}% of ‖f‖² captured`,
    area.x,
    barY + 20,
    "left",
    theme.textMuted,
  );
}

export function drawHilbertScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: HilbertData,
  frameFloat: number,
  decayIndex: number,
  mobile: boolean,
): void {
  drawStage(ctx, width, height);
  const frameIndex = clampIndex(Math.floor(frameFloat), data.frames.length);
  const frame = data.frames[frameIndex];

  const margin = mobile ? 18 : 56;
  const inner = width - 2 * margin;
  const main: Area = mobile
    ? { x: margin, y: 36, width: inner, height: height * 0.26 }
    : { x: margin, y: 40, width: inner * 0.58, height: height * 0.42 };
  const triangle: Area = mobile
    ? { x: margin, y: height * 0.42, width: inner * 0.52, height: height * 0.2 }
    : { x: margin + inner * 0.68, y: 46, width: inner * 0.32, height: height * 0.34 };
  const staircase: Area = mobile
    ? { x: margin + inner * 0.62, y: height * 0.42, width: inner * 0.38, height: height * 0.2 }
    : { x: margin, y: height * 0.62, width: inner * 0.34, height: height * 0.22 };
  const decayArea: Area = mobile
    ? { x: margin, y: height * 0.74, width: inner * 0.55, height: height * 0.18 }
    : { x: margin + inner * 0.44, y: height * 0.62, width: inner * 0.3, height: height * 0.22 };
  const supremaArea: Area = mobile
    ? { x: margin + inner * 0.66, y: height * 0.74, width: inner * 0.34, height: height * 0.18 }
    : { x: margin + inner * 0.82, y: height * 0.62, width: inner * 0.18, height: height * 0.22 };

  legend(
    ctx,
    [
      { label: "f", color: palette.target },
      { label: `projection S_${frame.order} f`, color: palette.amber },
      { label: "residual", color: palette.cool },
    ],
    main.x,
    18,
  );

  // Function stage: target = projection + residual, shared palette.
  const range = mergedExtent([data.target, frame.projection, frame.residual]);
  zeroLine(ctx, main, range);
  strokeSeries(ctx, main, data.target, range, { color: palette.target, width: 1.5 });
  strokeSeries(ctx, main, frame.residual, range, { color: palette.cool, width: 1.3, alpha: 0.85 });
  strokeSeries(ctx, main, frame.projection, range, {
    color: palette.amberStrong,
    width: 2.6,
    glow: true,
  });
  caption(ctx, "x", main.x + main.width / 2, main.y + main.height + 14, "center");

  drawNormTriangle(
    ctx,
    triangle,
    frame.projectionNorm,
    frame.residualNorm,
    frame.targetNorm,
    frame.capturedEnergy,
    width,
  );

  // Residual staircase over the exported orders.
  caption(ctx, "L2 residual vs N", staircase.x, staircase.y - 8);
  const residualNorms = data.frames.map((entry) => entry.residualNorm);
  const staircaseRange = extent(residualNorms);
  strokeSeries(ctx, staircase, residualNorms, staircaseRange, {
    color: palette.cool,
    width: 1.4,
    alpha: 0.9,
  });
  residualNorms.forEach((value, index) => {
    const x = sampleX(staircase, index, residualNorms.length);
    const y = valueY(staircase, staircaseRange, value);
    if (index === frameIndex) dot(ctx, x, y, palette.amberStrong, 3.5);
    else dot(ctx, x, y, palette.coolDim, 1.8, false);
  });
  const staircaseAxisY = staircase.y + staircase.height + 14;
  caption(ctx, `N = ${data.orders[0]}`, staircase.x, staircaseAxisY, "left");
  caption(ctx, `N = ${data.orders[data.orders.length - 1]}`, staircase.x + staircase.width, staircaseAxisY, "right");

  // Decay classes: the exported example function for the selected class...
  const space = data.decay.spaces[clampIndex(decayIndex, data.decay.spaces.length)];
  caption(ctx, space.title, decayArea.x, decayArea.y - 8);
  const decayRange = mergedExtent([space.values]);
  zeroLine(ctx, decayArea, decayRange);
  const spaceColor = space.id === "schwartz" ? palette.cool : palette.rose;
  if (space.firstDerivative.length > 0) {
    strokeSeries(ctx, decayArea, space.firstDerivative, decayRange, {
      color: palette.targetFaint,
      width: 1.1,
    });
  }
  strokeSeries(ctx, decayArea, space.values, decayRange, {
    color: spaceColor,
    width: 2,
    glow: true,
  });
  caption(ctx, "x", decayArea.x + decayArea.width / 2, decayArea.y + decayArea.height + 14, "center");

  // ...and the exported weighted suprema sup (1+|x|)^m |f| for BOTH classes,
  // paired per power on a log scale: moderate decrease grows without bound in
  // m while the Schwartz example stays low — the visual difference between
  // the two decay conditions.
  caption(ctx, mobile ? "weighted sup (log)" : "sup (1+|x|)^m |f|  (log)", supremaArea.x, supremaArea.y - 8);
  const spaces = data.decay.spaces;
  const logOf = (value: number) => Math.log10(1 + Math.max(0, value));
  const logMax = Math.max(
    ...spaces.flatMap((entry) => entry.weightedSuprema.map(logOf)),
    1e-9,
  );
  const powers = spaces[0].weightedSuprema.length;
  const groupWidth = supremaArea.width / powers;
  const barWidth = Math.max(2, groupWidth / spaces.length - 2);
  spaces.forEach((entry, spaceIndex) => {
    const active = spaceIndex === clampIndex(decayIndex, spaces.length);
    const color = entry.id === "schwartz" ? palette.cool : palette.rose;
    entry.weightedSuprema.forEach((value, power) => {
      const barHeight = Math.max(2, (logOf(value) / logMax) * supremaArea.height);
      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = active ? 0.95 : 0.35;
      ctx.fillRect(
        supremaArea.x + power * groupWidth + spaceIndex * (barWidth + 2) + 1,
        supremaArea.y + supremaArea.height - barHeight,
        barWidth,
        barHeight,
      );
      ctx.restore();
    });
  });
  const supremaAxisY = supremaArea.y + supremaArea.height + 14;
  caption(ctx, "m = 0", supremaArea.x, supremaAxisY, "left");
  caption(ctx, String(powers - 1), supremaArea.x + supremaArea.width, supremaAxisY, "right");
}
