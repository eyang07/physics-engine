import { forwardRef } from "react";
import type { CertificateLaneDescriptor } from "./render/certificateLanes";
import type { ObligationWorst } from "./render/stateSpace";
import { MathSpan } from "./MathSpan";
import { formatSignedMeasured } from "../../util";

interface TraceLaneProps {
  descriptor: CertificateLaneDescriptor;
  selectedWorst: ObligationWorst | null;
}

export const TraceLane = forwardRef<HTMLCanvasElement, TraceLaneProps>(
  function TraceLane({ descriptor, selectedWorst }, ref) {
    return (
      <div className="diagnostic">
        <div className="diagnostic__head">
          <MathSpan tex={descriptor.symbolLatex} className="diagnostic__symbol" />
          {descriptor.captionLatex ? (
            <MathSpan tex={descriptor.captionLatex} className="diagnostic__caption" />
          ) : (
            <span className="diagnostic__caption">{descriptor.captionFallback}</span>
          )}
          {descriptor.barrierLabel && (
            <span className="diagnostic__barrier">{descriptor.barrierLabel}</span>
          )}
        </div>
        <canvas ref={ref} className="diagnostic__residual diagnostic__certificate" />
        {selectedWorst && (
          <div
            className="diagnostic__margin"
            title="signed worst sampled margin to the obligation boundary (BE-036) — measured evidence, consistent with the ledger, not a proof"
          >
            <span className="diagnostic__margin-label">worst margin</span>
            <span className="diagnostic__margin-value">
              {formatSignedMeasured(selectedWorst.margin)}
            </span>
          </div>
        )}
      </div>
    );
  },
);
