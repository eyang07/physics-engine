/**
 * Lab-specific additions to the Gallery, registered through the core's generic
 * tables (lens id -> adapter, lens id -> panel, lens id -> Three.js stage).
 * The core viewer names no system; everything system-specific lives here.
 */
import { registerSystemAdapter } from "../render/adapters";
import { registerLensPanel } from "../render/lensPanels";
import { registerThreeLens } from "../rendererRegistry";
import { DroneGeofenceAdapter } from "./drone/adapter";
import { createDroneConstraintDock } from "./drone/ConstraintDock";

// The point-mass drone's geofence lens and its constraint dock (FE-090/FE-092).
registerThreeLens("droneGeofence");
registerSystemAdapter("droneGeofence", () => new DroneGeofenceAdapter());
registerLensPanel("droneGeofence", () => createDroneConstraintDock());
