/**
 * Plot colours come from the design tokens (design/tokens.css), never from
 * literals: `readPalette` resolves the `--plot-*` custom properties on an
 * element at draw time, so a theme switch only needs a redraw.
 */

export interface PlotPalette {
  background: string;
  grid: string;
  axis: string;
  text: string;
  textMuted: string;
  ramp: string[];
  diverging: [string, string, string];
  setFill: string;
  setEdge: string;
  vector: string;
  categorical: string[];
  measured: string;
  simulated: string;
  trace: string;
  traceFaint: string;
  exit: string;
  highlight: string;
  fontMono: string;
  fontSans: string;
}

function read(style: CSSStyleDeclaration, name: string): string {
  return style.getPropertyValue(name).trim();
}

export function readPalette(element: Element): PlotPalette {
  const style = getComputedStyle(element);
  const list = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, k) => read(style, `${prefix}${k + 1}`)).filter(Boolean);
  return {
    background: read(style, "--plot-bg"),
    grid: read(style, "--plot-grid"),
    axis: read(style, "--plot-axis"),
    text: read(style, "--plot-text"),
    textMuted: read(style, "--plot-text-muted"),
    ramp: list("--plot-ramp-", 5),
    diverging: [read(style, "--plot-neg"), read(style, "--plot-mid"), read(style, "--plot-pos")],
    setFill: read(style, "--plot-set-fill"),
    setEdge: read(style, "--plot-set-edge"),
    vector: read(style, "--plot-vector"),
    categorical: list("--plot-cat-", 6),
    measured: read(style, "--plot-measured"),
    simulated: read(style, "--plot-simulated"),
    trace: read(style, "--plot-trace"),
    traceFaint: read(style, "--plot-trace-faint"),
    exit: read(style, "--plot-exit"),
    highlight: read(style, "--plot-highlight"),
    fontMono: read(style, "--font-mono"),
    fontSans: read(style, "--font-sans"),
  };
}

/** [r, g, b, a] (0-255, a 0-1) of a `#rgb`, `#rrggbb` or `rgb()/rgba()` token value. */
export function parseColor(value: string): [number, number, number, number] {
  const v = value.trim();
  if (v.startsWith("#")) {
    const hex = v.length === 4 ? v.slice(1).split("").map((c) => c + c).join("") : v.slice(1, 7);
    const n = Number.parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const match = /rgba?\(([^)]+)\)/.exec(v);
  if (match) {
    const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
  }
  return [0, 0, 0, 1];
}

/** Piecewise-linear interpolation through `stops` at t in [0, 1]. */
export function rampColor(stops: ReadonlyArray<[number, number, number, number]>, t: number): [number, number, number] {
  if (stops.length === 0) return [0, 0, 0];
  if (stops.length === 1) return [stops[0][0], stops[0][1], stops[0][2]];
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  const f = x - k;
  const a = stops[k];
  const b = stops[k + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
