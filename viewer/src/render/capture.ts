/**
 * FE-089 — stage capture: PNG screenshots and WebM clips of the live canvas.
 *
 * The WebGL stage is created with `preserveDrawingBuffer: true`, so
 * `canvas.toBlob` reads back exactly the frame on screen (both the composed
 * FE-082 pipeline and the plain path). Recording uses `captureStream` +
 * `MediaRecorder`, so a clip is whatever the render loop drew — no re-render,
 * no offscreen re-simulation. Captures show precisely what the viewer shows.
 */

export function captureScreenshot(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Canvas capture produced no image."));
      }
    }, "image/png");
  });
}

export interface Recording {
  /** Finish the clip and resolve the encoded WebM. */
  stop(): Promise<Blob>;
}

function recordingMimeType(): string {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("MediaRecorder is not supported in this browser.");
  }
  for (const candidate of ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  throw new Error("WebM recording is not supported in this browser.");
}

export function startRecording(canvas: HTMLCanvasElement, frameRate = 60): Recording {
  const mimeType = recordingMimeType();
  const stream = canvas.captureStream(frameRate);
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      chunks.push(event.data);
    }
  };
  recorder.start();
  return {
    stop() {
      return new Promise((resolve) => {
        recorder.onstop = () => {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          resolve(new Blob(chunks, { type: "video/webm" }));
        };
        recorder.stop();
      });
    },
  };
}

/** Trigger a browser download for a captured blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
