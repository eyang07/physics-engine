/**
 * Hash routing for the whole viewer: one parsed route, one formatter, one
 * subscription. Routes:
 *
 *   #/lab                                   study list (the default)
 *   #/lab/<study>[/<claim>][?probe=&field=&trace=&step=]
 *   #/gallery[/<system>[/<lens>]]
 *   #/labs[/fourier|/verification]           (#fourier still works)
 */

export type View = "lab" | "gallery" | "labs";

export interface Route {
  view: View;
  /** Path segments after the view, decoded. */
  path: string[];
  /** Query parameters after "?", decoded. */
  params: Record<string, string>;
}

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "");
  if (raw === "fourier") return { view: "labs", path: ["fourier"], params: {} };
  const [pathPart, queryPart = ""] = raw.replace(/^\//, "").split("?");
  const segments = pathPart.split("/").filter(Boolean).map(decodeURIComponent);
  const params: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(queryPart)) params[key] = value;
  const head = segments[0];
  if (head === "gallery" || head === "labs" || head === "lab") {
    return { view: head, path: segments.slice(1), params };
  }
  return { view: "lab", path: [], params: {} };
}

export function formatRoute(route: Route): string {
  const path = [route.view, ...route.path].map(encodeURIComponent).join("/");
  const query = new URLSearchParams(
    Object.entries(route.params).filter(([, v]) => v !== undefined && v !== ""),
  ).toString();
  return `#/${path}${query ? `?${query}` : ""}`;
}

export function currentRoute(): Route {
  return parseRoute(window.location.hash);
}

/** Navigate (a new history entry), or replace the current entry for in-page state changes. */
export function navigate(route: Route, replace = false): void {
  const hash = formatRoute(route);
  if (hash === window.location.hash) return;
  if (replace) {
    history.replaceState(history.state, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = hash;
  }
}

export function onRoute(listener: (route: Route) => void): () => void {
  const handler = () => listener(currentRoute());
  window.addEventListener("hashchange", handler);
  return () => window.removeEventListener("hashchange", handler);
}
