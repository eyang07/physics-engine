/**
 * The shell: one top-level navigation (Lab, Gallery, Labs), hash routing, the
 * theme toggle and the About dialog. Each view is loaded lazily on first visit.
 */
import "../styles.css";
import "./shell.css";
import { currentRoute, onRoute, type Route } from "./router";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
}

// ---- theme ------------------------------------------------------------------
const THEME_KEY = "physics-engine:theme";
const root = document.documentElement;
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const themeToggle = element<HTMLButtonElement>("themeToggle");

function storedTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function isDark(): boolean {
  const chosen = root.dataset.theme;
  return chosen ? chosen === "dark" : darkQuery.matches;
}

function syncThemeToggle() {
  const dark = isDark();
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.title = dark ? "Dark theme is on" : "Dark theme is off";
}

const initialTheme = storedTheme();
if (initialTheme === "light" || initialTheme === "dark") root.dataset.theme = initialTheme;
syncThemeToggle();
themeToggle.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  root.dataset.theme = next;
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // Private mode or blocked storage: the choice lasts for this page only.
  }
  syncThemeToggle();
  window.dispatchEvent(new Event("themechange"));
});
darkQuery.addEventListener("change", syncThemeToggle);

// ---- about --------------------------------------------------------------------
const aboutDialog = element<HTMLDialogElement>("aboutDialog");
element<HTMLButtonElement>("aboutButton").addEventListener("click", () => aboutDialog.showModal());
element<HTMLButtonElement>("aboutClose").addEventListener("click", () => aboutDialog.close());

// ---- views --------------------------------------------------------------------
const hosts = {
  lab: element<HTMLElement>("labDomain"),
  gallery: element<HTMLElement>("systemsDomain"),
  labs: element<HTMLElement>("labsDomain"),
  fourier: element<HTMLElement>("fourierDomain"),
  verification: element<HTMLElement>("verificationDomain"),
};
type Host = keyof typeof hosts;
const nav = {
  lab: element<HTMLAnchorElement>("navLab"),
  gallery: element<HTMLAnchorElement>("navGallery"),
  labs: element<HTMLAnchorElement>("navLabs"),
};

type GalleryModule = typeof import("../main");
let gallery: Promise<GalleryModule> | null = null;
let labMounted = false;
let unmountFourier: (() => void) | null = null;
let unmountVerification: (() => void) | null = null;

function hostFor(route: Route): Host {
  if (route.view === "labs") {
    if (route.path[0] === "fourier") return "fourier";
    if (route.path[0] === "verification") return "verification";
    return "labs";
  }
  return route.view;
}

function show(route: Route) {
  const active = hostFor(route);
  for (const [name, host] of Object.entries(hosts) as Array<[Host, HTMLElement]>) {
    const on = name === active;
    host.hidden = !on;
    // The Gallery toggles its own host (it also resizes its canvases).
    if (name !== "gallery") host.classList.toggle("domain--active", on);
  }
  for (const [view, link] of Object.entries(nav)) {
    const on = view === route.view;
    link.classList.toggle("domain-switch__button--active", on);
    if (on) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.body.dataset.view = active;

  if (active !== "fourier" && unmountFourier) {
    unmountFourier();
    unmountFourier = null;
  }
  if (active !== "verification" && unmountVerification) {
    unmountVerification();
    unmountVerification = null;
  }

  if (active === "gallery" || gallery) {
    gallery ??= import("../main");
    void gallery.then((module) => {
      const now = currentRoute();
      module.setGalleryActive(now.view === "gallery");
      if (now.view === "gallery") module.applyGalleryRoute(now);
    });
  }
  if (active === "lab" && !labMounted) {
    labMounted = true;
    void import("../lab/mount").then(({ mountLab }) => mountLab(hosts.lab));
  }
  if (active === "fourier" && !unmountFourier) {
    void import("../labs/fourier/mount").then(({ mountFourierApp, unmountFourierApp }) => {
      if (hostFor(currentRoute()) !== "fourier") return;
      mountFourierApp(hosts.fourier);
      unmountFourier = unmountFourierApp;
    });
  }
  if (active === "verification" && !unmountVerification) {
    void import("../labs/verification/mount").then(({ mountVerificationApp, unmountVerificationApp }) => {
      if (hostFor(currentRoute()) !== "verification") return;
      mountVerificationApp(hosts.verification);
      unmountVerification = unmountVerificationApp;
    });
  }
}

let lastHost: Host | null = null;
let lastGalleryPath = "";
function route(next: Route) {
  const host = hostFor(next);
  const galleryPath = next.view === "gallery" ? next.path.join("/") : "";
  // In-view state changes (a Lab selection, a Gallery lens) do not re-run the switch.
  if (host === lastHost && (host !== "gallery" || galleryPath === lastGalleryPath)) return;
  lastHost = host;
  lastGalleryPath = galleryPath;
  show(next);
}

onRoute(route);
route(currentRoute());
