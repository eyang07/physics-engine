import * as THREE from "three";
import { AttitudeBody } from "../../attitudeBody";
import { theme } from "../../design/theme";
import {
  orientationChannel,
  rigidBodyGeometry,
  type Orientation,
  type RigidBodyGeometry,
  type Vector3Tuple,
} from "../../data/trajectory";
import { lineFromPoints, makeLabel } from "../primitives";
import type {
  AdapterContext,
  AdapterFrame,
  CameraDefaultSpec,
  SystemAdapter,
} from "../SystemAdapter";

/** The index of the intermediate principal moment — the unstable spin axis. */
function intermediateMomentAxis(moments: Vector3Tuple): number {
  const order = [0, 1, 2].sort((a, b) => moments[a] - moments[b]);
  return order[1];
}

/**
 * FE-041 — the Poinsot construction for the free asymmetric top: the
 * body-frame angular-momentum sphere, the kinetic-energy ellipsoid, and the
 * polhode where they intersect. The momentum curve is drawn straight from the
 * exported geometry (body-angular-momentum space), normalized so the sphere has
 * unit radius. The intermediate principal axis is highlighted so the wide swing
 * of near-separatrix motion — the intermediate-axis instability — reads clearly.
 * The tumbling body reuses `AttitudeBody` rather than re-rolling a shell.
 */
function makePolhodeGroup(
  geometry: RigidBodyGeometry,
  orientation: Orientation | null,
): { group: THREE.Group; body: AttitudeBody | null; curve: THREE.Vector3[] } {
  const group = new THREE.Group();
  const targetRadius = 1;
  const scale = geometry.sphereRadius > 1e-9 ? targetRadius / geometry.sphereRadius : 1;

  // Angular-momentum sphere |L| = const — the faint reference surface.
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(targetRadius, 40, 24),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.textFaint),
      wireframe: true,
      transparent: true,
      opacity: 0.12,
    }),
  );
  group.add(sphere);

  // Kinetic-energy ellipsoid L1^2/I1 + L2^2/I2 + L3^2/I3 = 2H.
  const [ea, eb, ec] = geometry.ellipsoidSemiAxes;
  const ellipsoid = new THREE.Mesh(
    new THREE.SphereGeometry(1, 40, 24),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(theme.cool),
      wireframe: true,
      transparent: true,
      opacity: 0.22,
    }),
  );
  ellipsoid.scale.set(ea * scale, eb * scale, ec * scale);
  group.add(ellipsoid);

  // Principal axes; highlight the intermediate-moment axis (the unstable one).
  const intermediate = intermediateMomentAxis(geometry.principalMoments);
  const axisExtent = targetRadius * 1.18;
  for (let axis = 0; axis < 3; axis += 1) {
    const dir = new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    const highlighted = axis === intermediate;
    group.add(
      lineFromPoints(
        [dir.clone().multiplyScalar(-axisExtent), dir.clone().multiplyScalar(axisExtent)],
        new THREE.Color(highlighted ? theme.accentStrong : theme.textFaint),
        highlighted ? 0.6 : 0.26,
      ),
    );
    const label = makeLabel(String(axis + 1));
    label.position.copy(dir.clone().multiplyScalar(axisExtent + 0.14));
    group.add(label);
  }

  // The polhode: the sphere ∩ energy-ellipsoid intersection, from exported data.
  const curve = geometry.angularMomentumCurve.map(
    (point) => new THREE.Vector3(point[0] * scale, point[1] * scale, point[2] * scale),
  );
  group.add(lineFromPoints(curve, new THREE.Color(theme.accent), 0.9));

  // The tumbling body at the centre, oriented from the exported quaternion.
  let body: AttitudeBody | null = null;
  if (orientation) {
    body = new AttitudeBody({ halfExtents: [0.14, 0.14, 0.26], triadLength: 0.4, opacity: 0.26 });
    group.add(body.object);
  }

  return { group, body, curve };
}

export class FreeRigidBodyAdapter implements SystemAdapter {
  private ctx: AdapterContext | null = null;
  private body: AttitudeBody | null = null;
  private orientation: Orientation | null = null;
  private curve: THREE.Vector3[] = [];

  build(ctx: AdapterContext): void {
    this.ctx = ctx;
    const geometry = rigidBodyGeometry(ctx.data);
    if (!geometry) {
      return;
    }
    const orientation = orientationChannel(ctx.data);
    const { group, body, curve } = makePolhodeGroup(geometry, orientation);
    ctx.root.add(group);
    this.curve = curve;
    this.body = body;
    this.orientation = orientation;
    if (orientation && body) {
      body.setQuaternion(orientation.quaternion[0]);
    }
    ctx.setMotionTrail(curve, 140);
    ctx.marker.scale.setScalar(0.34);
  }

  update(frame: AdapterFrame): void {
    if (!this.ctx) {
      return;
    }
    if (this.curve.length > 0) {
      const index = Math.min(Math.max(0, frame.index), this.curve.length - 1);
      this.ctx.marker.position.copy(this.curve[index]);
    }
    if (this.orientation && this.body) {
      const qIndex = Math.min(Math.max(0, frame.index), this.orientation.quaternion.length - 1);
      this.body.setQuaternion(this.orientation.quaternion[qIndex]);
    }
    this.ctx.root.rotation.y = Math.sin(frame.elapsed * 0.06) * 0.05;
  }

  cameraDefault(): CameraDefaultSpec {
    return { position: [2.5, 1.7, 2.9], target: [0, 0, 0] };
  }

  dispose(): void {
    this.body?.dispose();
    this.body = null;
    this.orientation = null;
    this.curve = [];
    this.ctx = null;
  }
}
