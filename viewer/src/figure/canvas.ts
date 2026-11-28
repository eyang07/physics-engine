/**
 * Canvas plumbing for the plot kit: device-pixel-ratio sizing and resize.
 */

/** Size `canvas` to `width` x `height` CSS pixels at the device pixel ratio; returns a context in CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const ratio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

/** Call `onResize(width)` now and whenever `element`'s content width changes. Returns a disposer. */
export function observeWidth(element: HTMLElement, onResize: (width: number) => void): () => void {
  let last = -1;
  const fire = () => {
    const width = Math.floor(element.clientWidth);
    if (width !== last && width > 0) {
      last = width;
      onResize(width);
    }
  };
  fire();
  if (typeof ResizeObserver === "undefined") {
    window.addEventListener("resize", fire);
    return () => window.removeEventListener("resize", fire);
  }
  const observer = new ResizeObserver(fire);
  observer.observe(element);
  return () => observer.disconnect();
}
