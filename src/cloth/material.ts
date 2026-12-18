import { Vector3, type Object3D } from 'three';
import type { ClothTopology } from './topology.ts';
import type { Fabric } from './solver.ts';

// Effective in-plane compliance for a spring cut at an angle to the grain.
// Relative compliance of weft and shear versus warp. Estimated for preview.
const directional: Record<Fabric, [number, number]> = {
  cotton: [1.55, 8],
  silk: [1.25, 13],
  denim: [1.6, 6],
  knit: [2.4, 5],
  wool: [1.4, 7],
};
export function grainWeights(topology: ClothTopology) {
  const { positions: p, edges, triangles } = topology;
  const normals = new Float32Array(p.length);
  for (let j = 0; j < triangles.length; j += 3) {
    const a = triangles[j] * 3,
      b = triangles[j + 1] * 3,
      c = triangles[j + 2] * 3;
    const x = p[b] - p[a],
      y = p[b + 1] - p[a + 1],
      z = p[b + 2] - p[a + 2];
    const u = p[c] - p[a],
      v = p[c + 1] - p[a + 1],
      w = p[c + 2] - p[a + 2];
    for (const k of [a, b, c]) {
      normals[k] += y * w - z * v;
      normals[k + 1] += z * u - x * w;
      normals[k + 2] += x * v - y * u;
    }
  }
  const weights = new Float32Array(edges.length / 2);
  for (let i = 0; i < weights.length; i++) {
    const a = edges[2 * i] * 3,
      b = edges[2 * i + 1] * 3;
    const dx = p[b] - p[a],
      dy = p[b + 1] - p[a + 1],
      dz = p[b + 2] - p[a + 2];
    const nx = normals[a] + normals[b],
      ny = normals[a + 1] + normals[b + 1],
      nz = normals[a + 2] + normals[b + 2];
    const q = ny / (nx * nx + ny * ny + nz * nz + 1e-20);
    const x = -q * nx,
      y = 1 - q * ny,
      z = -q * nz;
    const len = x * x + y * y + z * z;
    weights[i] =
      len < 0.01
        ? 0.5
        : Math.min(1, (dx * x + dy * y + dz * z) ** 2 / (len * (dx * dx + dy * dy + dz * dz)));
  }
  return weights;
}
export function compliance(warp: number, fabric: Fabric, base: number) {
  const [cross, shear] = directional[fabric];
  const weft = 1 - warp;
  return base * (warp * warp + cross * weft * weft + shear * weft * warp);
}

// Constrain three rows of elastic stitching around the waist.
// The adjacent free panels must buckle to take up the shortening.
export class WaistBand {
  private ids: number[] = [];
  private lift = 0;
  private line: number;
  private rows: number[] = [];
  constructor(p: Float32Array, height: number) {
    this.line = height * 0.588;

    for (let k = 0; k < p.length; k += 3) {
      const row = Math.round((p[k + 1] - this.line) / 0.055);
      if (
        row >= 0 &&
        row <= 2 &&
        Math.abs(p[k + 1] - this.line - row * 0.055) < 0.009 &&
        Math.hypot(p[k], p[k + 2]) < 0.235
      ) {
        this.ids.push(k);
        this.rows.push(row);
      }
    }
  }
  reset() {
    this.lift = 0;
  }
  step(target: number, h: number) {
    this.lift += Math.max(-h * 2.6, Math.min(h * 2.6, target - this.lift));
  }
  solve(p: Float32Array, rest: Float32Array, w: Float32Array, dy: number, h: number) {
    if (this.lift <= 0) return;
    for (let i = 0; i < this.ids.length; i++) {
      const k = this.ids[i],
        row = this.rows[i];
      if (!w[k / 3]) continue;
      const amount = this.lift * Math.min(0.14, 1 - Math.exp(-22 * h));
      // Radial compression is unilateral. The contact surface stops the band.
      const r = Math.hypot(p[k], p[k + 2]);
      const targetRadius = Math.hypot(rest[k], rest[k + 2]) * (1 - 0.38 * this.lift);
      const scale = 1 - amount * Math.max(0, 1 - targetRadius / Math.max(r, 0.001));
      p[k] *= scale;
      p[k + 2] *= scale;
      const y =
        rest[k + 1] +
        dy +
        this.lift * (0.078 - 0.034 * row - 0.45 * (rest[k + 1] - this.line - 0.055 * row));
      p[k + 1] += amount * (y - p[k + 1]);
    }
  }
}

// The cuff may slide around the forearm. Only its distance along the moving
// arm is constrained, allowing compression to produce folds higher up.
export class Cuff {
  private elbow: Object3D;
  private wrist: Object3D;
  private origin = new Vector3();
  private axis = new Vector3();
  private ids: number[] = [];
  private offsets: number[] = [];
  private amount = 0;
  constructor(p: Float32Array, arm: { elbow: Object3D; wrist: Object3D }) {
    this.elbow = arm.elbow;
    this.wrist = arm.wrist;
    this.track();
    const point = new Vector3();
    let end = -Infinity;
    const candidates = [];
    for (let k = 0; k < p.length; k += 3) {
      point.fromArray(p, k).sub(this.origin);
      const d = point.dot(this.axis);
      if (d > -0.12 && point.lengthSq() - d * d < 0.11 * 0.11) {
        candidates.push({ k, d });
        end = Math.max(end, d);
      }
    }
    for (const { k, d } of candidates)
      if (d > end - 0.032) {
        this.ids.push(k);
        this.offsets.push(d - end + 0.013);
      }
  }
  private track() {
    this.wrist.getWorldPosition(this.origin);
    this.elbow.getWorldPosition(this.axis);
    this.axis.subVectors(this.origin, this.axis).normalize();
  }
  reset() {
    this.amount = 0;
  }
  step(target: number, h: number) {
    this.amount += Math.max(-h * 1.6, Math.min(h * 1.6, target - this.amount));
    if (this.amount > 0) this.track();
  }
  solve(p: Float32Array, w: Float32Array, h: number) {
    if (!this.amount) return;
    const n = this.axis,
      o = this.origin;
    const strength = Math.min(0.16, 1 - Math.exp(-32 * h)) * Math.min(1, 5 * this.amount);
    for (let i = 0; i < this.ids.length; i++) {
      const k = this.ids[i];
      if (!w[k / 3]) continue;
      const d = (p[k] - o.x) * n.x + (p[k + 1] - o.y) * n.y + (p[k + 2] - o.z) * n.z;
      const force = (this.offsets[i] - 0.105 * this.amount - d) * strength;
      p[k] += force * n.x;
      p[k + 1] += force * n.y;
      p[k + 2] += force * n.z;
    }
  }
}
