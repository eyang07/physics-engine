# EVENT HORIZON — cinematic black-hole exploration game

A browser-based exploration game: a small probe with a propellant budget and
a tidal-stressed hull flying a mission campaign through a star field around a
black hole — luminous accretion disk, relativistic polar jets, matter infall
streams, companion stars on precessing relativistic orbits, and a repeating
light pulse bending past the photon region. Around the survey core sits a
progression game with a home port: the flight starts (and respawns) docked
at HAVEN STATION, a ring habitat borrowed from the STARDRIFT prototype
(`labs/stardrift/stardrift.html`), staffed by its first two residents — KIP the dockmaster
drone and Capt. Okonkwo, whose outfitters store is the four-track upgrade
bay. Score banks credits, disk flares erupt as roaming hazards worth
scanning, and a gate time-trial pays medals. Procedural WebAudio sound, an
orbital radar, and a survey score round out the game layer; progress
persists in localStorage. It lives alongside the analytical-mechanics
workbench as a second Vite page (`viewer/blackhole.html`).

The demo has two regimes:

- **SPIN (default)** — the exterior of a rapidly rotating Kerr black hole
  (`a = 0.9 M`, Boyer–Lindquist equatorial chart): a translucent ergosphere
  threaded with frame-dragged filaments, an accretion disk hugging the
  prograde ISCO at `r ≈ 2.32 M`, prograde/retrograde companion rosettes, and
  a prograde photon flyby that wraps more than a full turn around the hole.
- **Schwarzschild** — the original non-rotating regime (`?mode=schw`, or
  press `G` in-scene to swap; the page reloads with the other regime).

## Run it

```sh
# 1. Generate the data bundle (from the repository root)
uv run python -m labs.scripts.generate_blackhole_demo

# 2. Start the viewer
cd viewer
npm install        # first time only
npm run dev
```

Open <http://127.0.0.1:5173/blackhole.html>. If the bundle has not been
generated the demo still boots with analytic fallback constants (the Kerr
numbers are backend-computed literals) and simply omits the geodesic set
pieces.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S`, `A` / `D`, `Q` / `E` | thrust in the camera frame (spends propellant) |
| `Space` | retro-brake; near Haven it matches the station's orbit (docking assist) |
| `X` | hail the nearest station NPC / close the dialogue |
| `F` | resonance scan |
| `G` | regime: SPIN (Kerr) / Schwarzschild |
| drag / wheel | orbit camera / zoom |
| `C` | camera mode: probe chase / observatory |
| `P` | toggle predicted ballistic path |
| `T` | toggle the survey target marker |
| `N` | toggle the orbital radar |
| `U` | Okonkwo's Outfitters (while docked at Haven) |
| `J` | start / abort the gate trial |
| `M` | toggle sound |
| `R` | return to the Haven dock (`Shift+R` wipes the saved archive) |
| `H` | help overlay |

Crossing the horizon ends the telemetry ("SIGNAL LOST") and auto-resets;
running the hull to zero ends the flight in a debris burst ("HULL BREACH")
and does the same. Every reset — manual or fatal — puts the probe back on
the Haven Station dock, refit and latched.

## The game layer

Everything here is game fiction tuned for pacing, layered on the labeled
probe approximation — it claims no physics:

- **Propellant.** Burns drain the tank (the brake drains faster); the solar
  wings trickle-charge while coasting far from the hole. An empty tank means
  drifting until it recharges.
- **Hull integrity.** Tidal stress inside the danger zone chews the hull —
  survivable for quick dives, fatal for loitering. The hull self-repairs
  slowly in calm space. At zero the probe breaks up: a debris burst, HULL
  BREACH, auto-reset. As damage accumulates the camera feed degrades
  (interference tears, rising sensor noise) via the grade pass.
- **Missions.** A short campaign per regime (five in SPIN, four in
  Schwarzschild): calibrate the scanner, skim the photon band, cross the
  static limit and climb back out (SPIN), swing a tight periapsis, finish the
  survey. Objectives quote backend-exact radii; completing one transfers
  propellant and score. The active briefing sits top-left.
- **Score & credits.** Scans (rarer phenomena pay more), mission rewards, and
  a close-pass periapsis bonus. Every point scored also banks a spendable
  credit; best score and the credit balance persist.
- **HAVEN STATION, home port.** A ring-habitat station rides a circular
  orbit in the calm mid-field (its orbit uses the probe model's own
  pseudo-potential circular speed, nothing more). The game opens docked
  here, black hole hanging in the background; any burn releases the clamps.
  Coming home, hold `Space` nearby — the docking assist brakes relative to
  the station — and pull alongside to latch: docking refits propellant and
  hull fast.
- **The residents (from STARDRIFT).** `X` hails the nearest NPC: KIP, the
  fast-talking dockmaster drone bobbing around the cradle (secretly a poet
  in his error logs), and Capt. Amara Okonkwo, retired freighter captain
  behind the outfitters counter. Dialogue is canned STARDRIFT material —
  rotating greetings, three question chips each, ambient barks as toasts.
  More of the STARDRIFT cast, quests, and the Pod Song storyline are future
  passes.
- **Okonkwo's Outfitters.** While docked, `U` opens the store — four tracks
  (thrusters, tank, plating, scanner), three marks each, paid in credits.
  Purchases persist per regime, visibly re-dress the probe (longer wings,
  armor plates, a bigger dish, a hotter engine), and feed the sim/survey
  multipliers.
- **Disk flares.** Every minute or so a flare charges on the disk's inner
  edge — klaxon, bearing callout, blinking radar triangle — then hurls a
  plasma bolus outward on a slow spiral. Proximity shreds the hull, but
  scanning the live bolus (`F`) pays the best transient-science bounty in
  the game, once per eruption. Game fiction with a real-astrophysics name.
- **The gate trial.** `J` lays a ring course along a conic that dives from
  the mid-field down past the photon band and back. Thread the gates in
  order against the clock: medals pay credits, the best time persists, and
  capture, breach, or reset forfeits the run.
- **Orbital radar.** A top-down, log-compressed minimap: horizon, static
  limit, photon orbit, and ISCO rings from the bundle radii, the disk band,
  probe trail and heading, the predicted path (with `P`), and unscanned
  target blips.
- **Sound.** Procedural WebAudio, no assets: deep-space ambience, thruster
  noise, a proximity drone with alarm pips, scan chimes, mission jingles,
  a capture rumble, and the breach crunch. `M` mutes; the setting persists.
- **Persistence.** Survey scans, completed missions, and best score are kept
  in localStorage per regime; `Shift+R` wipes the archive and reloads.

## The science survey and the Resonance Scan

The core loop, kept quiet and diegetic: survey targets — in SPIN mode
the prograde light ring, the ergosphere, both ISCOs, the disk, the three Kerr
companions, and four named celestial bodies (twelve in all; nine in
Schwarzschild). Drift within range and hold position to scan, or press `F` to
fire a **Resonance Scan** that locks the nearest in-range phenomenon
instantly — essential near the hole, where a periapsis pass lasts a fraction
of a second. A successful lock "rings" spacetime: expanding ripple rings burst
from the target, a glowing glyph traces the exact backend reference radius for
a few seconds, the lensing pass shimmers, and a toast quotes real numbers from
the bundle (measured periapsis advances, the exact ISCO/photon-ring radii,
`Ω_H`). Pressing `F` with nothing in range answers with a quiet ripple ping.
Progress survives resets and captures. In SPIN mode the inner targets are
dives: the probe's toy potential has no stable orbits there, so you sweep in,
lock, and climb out (or don't).

## What is honest physics and what is approximation

Following the repository's rigor discipline, the scene separates its claims:

- **Backend geodesics (exact equations, measured rollouts).**
  `labs/scripts/generate_blackhole_demo.py` integrates equatorial geodesics with
  the `labs/systems/schwarzschild.py` and `labs/systems/kerr.py` machinery (geometrized
  units, `M = 1`), both built on the same symbolic `MetricGeometry`
  Levi-Civita derivation — the Kerr system is the Boyer–Lindquist equatorial
  metric with its `g_tφ` frame-dragging coupling, and Schwarzschild is its
  `a = 0` special case. Exported per regime: bound orbits whose measured
  periapsis precession draws the companion rosettes (in SPIN mode the inner
  prograde rosette rides at `p = 5.4` — inside the Schwarzschild stability
  bound — advancing `≈ 4.0 rad/orbit`, and the retrograde star counter-
  rotates), a null flyby near the critical impact parameter, and
  symbolic-exact reference radii: horizon `r_+ = M + √(M² − a²)`, equatorial
  ergosphere `2M`, Bardeen–Press–Teukolsky ISCOs, photon orbit radii,
  critical impact parameters, `Ω_H`, and the ZAMO frame-dragging rate
  `ω(r) = −g_tφ/g_φφ` as a sampled table. Every rollout is horizon-guarded,
  and Kerr `(E, L)` for bound orbits is an fsolve root of the radial
  potential (labeled measured, not closed-form).
- **Client probe (labeled approximation).** The interactive probe cannot be a
  precomputed rollout, so it integrates the pseudo-Newtonian potential
  `Φ(r) = −M/(r − r_h)` (fixed-substep semi-implicit Euler) with `r_h` the
  active regime's horizon. In SPIN mode an azimuthal advection at the
  exported ZAMO rate, gated to the ergosphere neighborhood, makes hovering
  inside the static limit impossible. This is not general relativity — the
  toy potential's own marginal orbit sits at `3 r_h`, while the exact Kerr
  ISCOs are the exported radii — and the bundle records it under
  `probeModel` with `rigor: "approximation"`. The HUD readouts stay honest:
  `√(1 − 2M/r)` is the static-observer factor (0 at the static limit) and
  the `drag ω` figure is the exact ZAMO rate at the probe radius.
- **Pure cinematography (no physics claim).** The accretion-disk shader
  (Keplerian differential rotation, temperature ramp, Doppler-beaming
  asymmetry, frame-drag spiral twist), the fresnel photon-ring shell with its
  spin-asymmetric limb, the ergosphere membrane's flow filaments, the polar
  jets (SPIN mode; spin-powered launching is the visual excuse, the cones are
  shader art), the matter infall streams spiraling off the disk's inner edge,
  the breach debris burst, the resonance ripples/glyphs, and the screen-space
  lensing pass (point-mass deflection sized by the critical impact parameter,
  an azimuthal swirl near the silhouette, and a near-field relaxation of the
  shadow so the interior set pieces stay visible up close) are
  lensing-inspired visual effects, not ray-traced GR. Likewise the mid-field
  set dressing: the asteroid belt, shooting stars, the comet, HAVEN
  STATION, and the named celestial bodies are landmarks for
  exploration, not simulated systems. The game layer — propellant, hull
  integrity, missions, score, credits and upgrades, the station NPCs, disk
  flares, the gate trial — is fiction for pacing and stakes, and the help
  overlay says so.
  The speed-warp chromatic post effect and FOV kick are camera feel, not a
  relativistic aberration claim.

## Code layout

```
labs/scripts/generate_blackhole_demo.py   data bundle generator (both regimes)
labs/systems/kerr.py                 equatorial Kerr system + reference radii
labs/tests/test_blackhole_demo_export.py  Schwarzschild bundle regression tests
labs/tests/test_kerr_demo_export.py  Kerr system + bundle regression tests
viewer/blackhole.html                page shell + HUD DOM
viewer/src/labs/blackhole/
  main.ts                            bootstrap, regime plumbing, frame loop
  data.ts                            bundle contract + fallback (incl. kerr)
  sim.ts                             pseudo-potential probe + gated ZAMO drag
                                     + periapsis telemetry
  cameraRig.ts                       intro sweep / chase / observatory camera
  input.ts, hud.ts                   controls, telemetry, bars, score
  survey.ts                          science survey + resonance-scan locking
  resonance.ts                       ripple rings, orbit glyphs, shimmer
  gameState.ts                       propellant/hull/score/credits + progress
  missions.ts                        per-regime campaign + briefing panel
  upgrades.ts                        upgrade tracks + outfitters store panel
  npcs.ts                            Haven residents (KIP, Okonkwo) + dialogue
  flares.ts                          disk flare hazard director
  trials.ts                          gate time-trial course + timer
  radar.ts                           orbital radar minimap (canvas 2D)
  audio.ts                           procedural WebAudio sound design
  scene/                             sky, black hole, ergosphere, disk, jets,
                                     infall, companions, probe, debris,
                                     celestials, belt, meteors/comet, station
  post/                              lensing (swirl + shimmer) + grade passes
                                     (incl. hull-stress feed damage)
viewer/tests/blackhole.spec.ts       Playwright smoke tests (both regimes)
```

The demo deliberately does not touch the workbench viewer (`src/main.ts` and
`src/render/*`); it is a parallel page with its own renderer so the cinematic
post chain (lensing → bloom → grade) cannot regress the scientific views.

## QA

```sh
uv run pytest -q labs/tests/test_blackhole_demo_export.py labs/tests/test_kerr_demo_export.py
cd viewer && npm run build
cd viewer && npx playwright test tests/blackhole.spec.ts   # needs `npm run dev` running
```
