import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { VerificationApp } from "./VerificationApp";
import "./verification.css";

let root: Root | null = null;

export function mountVerificationApp(host: HTMLElement): void {
  if (root) return;
  root = createRoot(host);
  root.render(createElement(VerificationApp, null));
}

export function unmountVerificationApp(): void {
  if (root) {
    root.unmount();
    root = null;
  }
}
