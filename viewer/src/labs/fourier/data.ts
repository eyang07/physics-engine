export type ComplexSeries = { real: number[]; imag: number[] };

export type FourierLesson = {
  id: "series" | "convolution" | "transform" | "hilbert";
  title: string;
  kicker: string;
  explanation: string;
  formula: string;
  data: Record<string, unknown>;
};

export type FourierBundle = {
  schemaVersion: "fourier-lessons/v1";
  conventions: Record<string, string>;
  lessons: FourierLesson[];
};

export type SeriesFrame = {
  order: number;
  approximation: number[];
  l2Error: number;
  maxError: number;
};

export type SeriesExample = {
  id: string;
  title: string;
  formula: string;
  target: number[];
  coefficients: ComplexSeries & { modes: number[]; magnitude: number[]; phase: number[] };
  frames: SeriesFrame[];
};

export type SeriesData = { x: number[]; orders: number[]; examples: SeriesExample[] };

export type ConvolutionFrame = {
  position: number;
  kernel: number[];
  product: number[];
  value: number;
};

export type KernelVariant = {
  id: string;
  title: string;
  quality: string;
  isGoodKernel: boolean;
  kernel: number[];
  output: number[];
  mass: number;
  minimum: number;
  outerMass: number;
  frames: ConvolutionFrame[];
};

export type ConvolutionData = { x: number[]; source: number[]; variants: KernelVariant[] };

export type TransformFrame = {
  parameter: number;
  spatial: ComplexSeries;
  frequency: ComplexSeries;
  frequencyMagnitude: number[];
};

export type TransformExample = {
  id: string;
  title: string;
  formula: string;
  note: string;
  spatial: ComplexSeries;
  frequency: ComplexSeries;
  spatialMagnitude: number[];
  frequencyMagnitude: number[];
  /** Backend-computed parameter sweep for animating the operation, if any. */
  parameterLabel?: string;
  frames?: TransformFrame[];
};

export type TransformData = { x: number[]; xi: number[]; examples: TransformExample[] };

export type HilbertFrame = {
  order: number;
  projection: number[];
  residual: number[];
  targetNorm: number;
  projectionNorm: number;
  residualNorm: number;
  orthogonalityResidual: number;
  capturedEnergy: number;
};

export type DecaySpace = {
  id: string;
  title: string;
  formula: string;
  note: string;
  values: number[];
  weightedSuprema: number[];
  firstDerivative: number[];
};

export type HilbertData = {
  x: number[];
  target: number[];
  orders: number[];
  frames: HilbertFrame[];
  decay: { x: number[]; powers: number[]; spaces: DecaySpace[] };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateBundle(value: unknown): FourierBundle {
  if (!isRecord(value) || value.schemaVersion !== "fourier-lessons/v1") {
    throw new Error("Unsupported Fourier lesson data.");
  }
  if (!Array.isArray(value.lessons) || value.lessons.length !== 4) {
    throw new Error("Fourier lesson data must contain four lessons.");
  }
  for (const lesson of value.lessons) {
    if (!isRecord(lesson) || typeof lesson.id !== "string" || !isRecord(lesson.data)) {
      throw new Error("Malformed Fourier lesson entry.");
    }
  }
  return value as FourierBundle;
}

let cached: Promise<FourierBundle> | null = null;

export function loadFourierBundle(): Promise<FourierBundle> {
  cached ??= fetch("/data/fourier_lab.json")
    .then((response) => {
      if (!response.ok) throw new Error(`Fourier lesson data request failed: ${response.status}`);
      return response.json() as Promise<unknown>;
    })
    .then(validateBundle);
  return cached;
}
