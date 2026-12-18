import { Vector3, Triangle } from 'three';
import type { ClothTopology } from './topology.ts';

// Four moving vertices are coplanar at impact, for either a point/face
// crossing or an edge/edge crossing. Bisect sign changes in the moving frame.
export class SweptContact {
  private v = Array.from({ length: 4 }, () => new Vector3());
  private normal = new Vector3();
  private x = new Vector3();
  private y = new Vector3();
  private z = new Vector3();
  private bary = new Vector3();
  private mesh: ClothTopology;
  private excluded: Set<number>;
  constructor(mesh: ClothTopology, excluded: Set<number>) {
    this.mesh = mesh;
    this.excluded = excluded;
  }
  private crossing(
    ids: number[],
    edge: boolean,
    p: Float32Array,
    old: Float32Array,
    w: Float32Array,
    gap: number,
    friction: number,
  ) {
    const [a, b, c, d] = this.v,
      { normal, x, y, z, bary } = this;
    const volume = (t: number) => {
      for (let k = 0; k < 4; k++) {
        const j = 3 * ids[k];
        this.v[k].set(
          old[j] + t * (p[j] - old[j]),
          old[j + 1] + t * (p[j + 1] - old[j + 1]),
          old[j + 2] + t * (p[j + 2] - old[j + 2]),
        );
      }
      if (edge) {
        normal.crossVectors(x.subVectors(b, a), y.subVectors(d, c));
        z.subVectors(a, c);
      } else {
        normal.crossVectors(x.subVectors(c, b), y.subVectors(d, b));
        z.subVectors(a, b);
      }
      return normal.dot(z);
    };
    const before = volume(0),
      after = volume(1);
    if (before * after > 0 || Math.abs(before) < 1e-13) return false;
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) * 0.5;
      if (volume(mid) * before > 0) lo = mid;
      else hi = mid;
    }
    volume(hi);
    const den = normal.lengthSq();
    if (den < 1e-16) return false;
    let weights: number[];
    if (edge) {
      const s = bary.crossVectors(y, z).dot(normal) / den,
        t = bary.crossVectors(x, z).dot(normal) / den;
      if (s < 0 || s > 1 || t < 0 || t > 1) return false;
      weights = [1 - s, s, t - 1, -t];
    } else {
      if (!Triangle.getBarycoord(a, b, c, d, bary) || Math.min(bary.x, bary.y, bary.z) < -1e-4)
        return false;
      weights = [1, -bary.x, -bary.y, -bary.z];
    }
    normal.multiplyScalar(Math.sign(before) / Math.sqrt(den));
    x.setScalar(0);
    y.setScalar(0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const j = ids[k];
      total += w[j] * weights[k] ** 2;
      x.addScaledVector(z.fromArray(p, 3 * j), weights[k]);
      y.addScaledVector(z.fromArray(old, 3 * j), weights[k]);
    }
    const push = gap - normal.dot(x);
    if (push <= 0 || total < 1e-10) return false;
    y.sub(x);
    y.addScaledVector(normal, -normal.dot(y));
    y.multiplyScalar(Math.min(1, (friction * push) / (y.length() + 1e-10))).addScaledVector(
      normal,
      push,
    );
    for (let k = 0; k < 4; k++) {
      const j = ids[k],
        f = (weights[k] * w[j]) / total;
      for (let axis = 0; axis < 3; axis++) {
        const shift = f * y.getComponent(axis);
        p[3 * j + axis] += shift;
        old[3 * j + axis] += shift * 0.8;
      }
    }
    return true;
  }
  solve(p: Float32Array, old: Float32Array, w: Float32Array, gap: number, friction: number) {
    const n = w.length,
      { triangles, edges } = this.mesh;
    let max = 0;
    for (let i = 0; i < p.length; i++) max = Math.max(max, Math.abs(p[i] - old[i]));
    if (max < gap * 0.5) return 0;
    let hits = 0,
      checks = 0;
    const grid = new Map<number, number[]>();
    const cells = (indices: number[], fn: (key: number) => void) => {
      let x0 = Infinity,
        y0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity,
        z1 = -Infinity;
      for (const i of indices) {
        const k = i * 3;
        x0 = Math.min(x0, p[k], old[k]);
        x1 = Math.max(x1, p[k], old[k]);
        y0 = Math.min(y0, p[k + 1], old[k + 1]);
        y1 = Math.max(y1, p[k + 1], old[k + 1]);
        z0 = Math.min(z0, p[k + 2], old[k + 2]);
        z1 = Math.max(z1, p[k + 2], old[k + 2]);
      }
      const r = 32;
      if ((1 + r * (x1 - x0)) * (1 + r * (y1 - y0)) * (1 + r * (z1 - z0)) > 512) return;
      for (let i = Math.floor(x0 * r); i <= x1 * r; i++)
        for (let j = Math.floor(y0 * r); j <= y1 * r; j++)
          for (let k = Math.floor(z0 * r); k <= z1 * r; k++) fn((i * 2048 + j) * 2048 + k);
    };
    const insert = (key: number, i: number) => {
      const bucket = grid.get(key);
      if (bucket) bucket.push(i);
      else grid.set(key, [i]);
    };
    const adjacent = (i: number, j: number) =>
      i === j || this.excluded.has(Math.min(i, j) * n + Math.max(i, j));
    const stamp = new Int32Array(Math.max(edges.length, n)).fill(-1);
    for (let i = 0; i < n; i++) cells([i], (k) => insert(k, i));
    for (let f = 0; f < triangles.length && checks < 300000; f += 3) {
      const a = triangles[f],
        b = triangles[f + 1],
        c = triangles[f + 2];
      cells([a, b, c], (key) => {
        const bucket = grid.get(key);
        if (!bucket) return;
        for (const i of bucket) {
          if (stamp[i] === f) continue;
          stamp[i] = f;
          if (adjacent(i, a) || adjacent(i, b) || adjacent(i, c)) continue;
          checks++;
          if (this.crossing([i, a, b, c], false, p, old, w, gap, friction)) hits++;
        }
      });
    }
    stamp.fill(-1);
    grid.clear();
    for (let j = 0; j < edges.length && checks < 300000; j += 2) {
      const a = edges[j],
        b = edges[j + 1];
      cells([a, b], (key) => {
        const bucket = grid.get(key);
        if (bucket)
          for (const k of bucket) {
            if (stamp[k] === j) continue;
            stamp[k] = j;
            const c = edges[k],
              d = edges[k + 1];
            if (adjacent(a, c) || adjacent(a, d) || adjacent(b, c) || adjacent(b, d)) continue;
            checks++;
            if (this.crossing([a, b, c, d], true, p, old, w, gap, friction)) hits++;
          }
        insert(key, j);
      });
    }
    return hits;
  }
}
