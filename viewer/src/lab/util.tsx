import katex from "katex";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Load } from "./data";

/** Run a loader once per key and track its state. */
export function useLoad<T>(load: () => Promise<Load<T>>, key: string): Load<T> {
  const [state, setState] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    let live = true;
    setState({ state: "loading" });
    void load().then((result) => {
      if (live) setState(result);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Exported prose with ``literal`` spans (docstring style) rendered as code. */
export function Prose({ text }: { text: string }): JSX.Element {
  const parts = text.trim().split(/``([^`]+)``/g);
  return (
    <>
      {parts.map((part, k) => (k % 2 === 1 ? <code key={k}>{part}</code> : <span key={k}>{part}</span>))}
    </>
  );
}

export function TeX({ tex, display = false }: { tex: string; display?: boolean }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current) katex.render(tex, ref.current, { displayMode: display, throwOnError: false });
  }, [tex, display]);
  return <span ref={ref} className="lab-tex" />;
}

/** Re-render when the theme changes (toggle or system preference). */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    window.addEventListener("themechange", bump);
    media.addEventListener("change", bump);
    return () => {
      window.removeEventListener("themechange", bump);
      media.removeEventListener("change", bump);
    };
  }, []);
  return version;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`lab-section ${className ?? ""}`}>
      <h4 className="lab-section__title">{title}</h4>
      {children}
    </section>
  );
}
