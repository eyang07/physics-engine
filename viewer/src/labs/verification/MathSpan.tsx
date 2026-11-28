import { useEffect, useRef } from "react";
import katex from "katex";

interface MathSpanProps {
  tex: string;
  display?: boolean;
  className?: string;
}

export function MathSpan({ tex, display = false, className }: MathSpanProps): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    katex.render(tex, ref.current, {
      displayMode: display,
      throwOnError: false,
    });
  }, [tex, display]);

  return <span ref={ref} className={className ?? "v-math"} />;
}
