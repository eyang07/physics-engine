import "katex/dist/katex.min.css";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LabApp } from "./LabApp";
import "./lab.css";

let root: Root | null = null;

export function mountLab(host: HTMLElement): void {
  if (root) return;
  root = createRoot(host);
  root.render(createElement(LabApp, null));
}
