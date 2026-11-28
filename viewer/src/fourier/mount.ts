import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FourierApp } from "./FourierApp";
import "./fourier.css";

let root: Root | null = null;

export function mountFourierApp(host: HTMLElement): void {
  if (root) return;
  root = createRoot(host);
  root.render(createElement(FourierApp));
}

export function unmountFourierApp(): void {
  root?.unmount();
  root = null;
}
