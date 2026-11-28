/**
 * Lesson 2 — convolution and good kernels.
 *
 * One vertical story: the shifted kernel slides over the signal, the lit
 * region is their weighted product, and a guide drops from that local
 * average onto the point of the output curve being drawn at the same
 * position. The output sweeps in behind the marker, so "the convolution is
 * the trail of local averages" is the picture itself. Signed (Dirichlet)
 * lobes fill rose below zero so the comparison kernel reads honestly.
 * Every frame (kernel, product, value, output) is backend-exported.
 */
import { theme } from "../../../design/theme";
import type { ConvolutionData, KernelVariant } from "../data";
import {
  type Area,
  caption,
  chip,
  clampIndex,
  dot,
  drawStage,
  fillToZero,
  legend,
  mergedExtent,
  palette,
  strokeSeries,
  valueY,
  verticalGuide,
  zeroLine,
} from "../plot";

const TWO_PI = Math.PI * 2;

export function drawConvolutionScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: ConvolutionData,
  variant: KernelVariant,
  frameFloat: number,
  mobile: boolean,
): void {
  drawStage(ctx, width, height);
  const frameIndex = clampIndex(Math.floor(frameFloat), variant.frames.length);
  const frame = variant.frames[frameIndex];

  const margin = mobile ? 18 : 56;
  const top: Area = {
    x: margin,
    y: 40,
    width: width - 2 * margin,
    height: height * (mobile ? 0.36 : 0.4),
  };
  const bottom: Area = {
    x: margin,
    y: height * (mobile ? 0.56 : 0.6),
    width: width - 2 * margin,
    height: height * (mobile ? 0.32 : 0.28),
  };

  legend(
    ctx,
    [
      { label: "f", color: palette.target },
      { label: "shifted kernel K", color: palette.cool },
      { label: "product f·K", color: palette.amber },
      { label: "output f∗K", color: palette.amberStrong },
    ],
    top.x,
    18,
  );

  // Upper stage: signal, sliding kernel, and the weighted product region.
  const topRange = mergedExtent([data.source, frame.kernel, frame.product]);
  zeroLine(ctx, top, topRange);
  fillToZero(ctx, top, frame.product, topRange, palette.amberFill, palette.roseFill);
  strokeSeries(ctx, top, data.source, topRange, { color: palette.target, width: 1.5 });
  strokeSeries(ctx, top, frame.kernel, topRange, { color: palette.cool, width: 2, glow: true });
  strokeSeries(ctx, top, frame.product, topRange, { color: palette.amber, width: 1.8 });
  if (!variant.isGoodKernel) {
    chip(ctx, "signed comparison kernel", width - margin, top.y + top.height - 8, width, {
      align: "right",
      color: palette.rose,
    });
  }

  // The current position, shared by both stages.
  const positionFraction = (frame.position + Math.PI) / TWO_PI;
  const markerX = bottom.x + positionFraction * bottom.width;
  const outputRange = mergedExtent([data.source, variant.output]);
  const outputY = valueY(bottom, outputRange, frame.value);
  verticalGuide(ctx, markerX, top.y, bottom.y + bottom.height, palette.guide);

  // Lower stage: the output curve sweeps in behind the marker.
  caption(ctx, "output so far", bottom.x, bottom.y - 8);
  zeroLine(ctx, bottom, outputRange);
  strokeSeries(ctx, bottom, data.source, outputRange, {
    color: palette.targetFaint,
    width: 1.2,
    alpha: 0.8,
  });
  strokeSeries(ctx, bottom, variant.output, outputRange, {
    color: palette.amber,
    width: 1.4,
    alpha: 0.28,
  });
  const sweepLimit = positionFraction * (variant.output.length - 1);
  strokeSeries(ctx, bottom, variant.output, outputRange, {
    color: palette.amberStrong,
    width: 2.4,
    glow: true,
    upTo: sweepLimit,
  });
  dot(ctx, markerX, outputY, palette.amberStrong, 4);
  chip(
    ctx,
    `(f∗K)(${frame.position.toFixed(2)}) = ${frame.value.toFixed(3)}`,
    markerX + 10,
    outputY - 16,
    width,
    { color: theme.textPrimary },
  );

  const axisY = bottom.y + bottom.height + 16;
  caption(ctx, "−π", bottom.x, axisY, "left");
  caption(ctx, "x", bottom.x + bottom.width / 2, axisY, "center");
  caption(ctx, "π", bottom.x + bottom.width, axisY, "right");
}
