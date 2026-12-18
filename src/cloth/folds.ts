import { Triangle, Vector3 } from 'three';
import type { ClothTopology } from './topology.ts';

// Discrete, two-sided point/face contact between nonadjacent cloth patches.
// Hash points rather than whole faces so very skinny triangles stay cheap.
export class FoldContact {
  private heads = new Int32Array(65536);
  private next: Int32Array;
  private cells: Int32Array;
  private rest: Float32Array;
  private ids: Uint32Array;
  private neighbors: Set<number>;
  constructor(topology: ClothTopology, neighbors: Set<number>) {
    this.rest = topology.positions;
    this.ids = topology.triangles;
    this.neighbors = neighbors;
    this.cells = new Int32Array(topology.positions.length);
    this.next = new Int32Array(topology.positions.length / 3);
  }
  solve(
    p: Float32Array,
    old: Float32Array,
    w: Float32Array,
    thickness: number,
    mu: number,
    layers?: Int16Array,
  ) {
    const { cells, heads, next, neighbors, ids } = this;
    const tri = new Triangle(),
      q = new Vector3(),
      closest = new Vector3(),
      bary = new Vector3(),
      normal = new Vector3();
    const scale = 50,
      n = w.length;
    const hash = (x: number, y: number, z: number) =>
      ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 65535;
    heads.fill(-1);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const slot = hash(
        (cells[k] = Math.floor(p[k] * scale)),
        (cells[k + 1] = Math.floor(p[k + 1] * scale)),
        (cells[k + 2] = Math.floor(p[k + 2] * scale)),
      );
      next[i] = heads[slot];
      heads[slot] = i;
    }
    let contacts = 0;
    for (let f = 0; f < ids.length; f += 3) {
      const a = ids[f],
        b = ids[f + 1],
        c = ids[f + 2];
      const A = tri.a.fromArray(p, a * 3),
        B = tri.b.fromArray(p, b * 3),
        C = tri.c.fromArray(p, c * 3);
      const x0 = Math.min(A.x, B.x, C.x) - thickness,
        x1 = Math.max(A.x, B.x, C.x) + thickness;
      const y0 = Math.min(A.y, B.y, C.y) - thickness,
        y1 = Math.max(A.y, B.y, C.y) + thickness;
      const z0 = Math.min(A.z, B.z, C.z) - thickness,
        z1 = Math.max(A.z, B.z, C.z) + thickness;
      if ((1 + (x1 - x0) * scale) * (1 + (y1 - y0) * scale) * (1 + (z1 - z0) * scale) > 1600)
        continue;
      for (let x = Math.floor(x0 * scale); x <= x1 * scale; x++)
        for (let y = Math.floor(y0 * scale); y <= y1 * scale; y++)
          for (let z = Math.floor(z0 * scale); z <= z1 * scale; z++)
            for (let i = heads[hash(x, y, z)]; i !== -1; i = next[i]) {
              if (i === a || i === b || i === c) continue;
              const k = i * 3;
              if (cells[k] !== x || cells[k + 1] !== y || cells[k + 2] !== z) continue;
              if (
                p[k] < x0 ||
                p[k] > x1 ||
                p[k + 1] < y0 ||
                p[k + 1] > y1 ||
                p[k + 2] < z0 ||
                p[k + 2] > z1
              )
                continue;
              if (
                neighbors.has(Math.min(i, a) * n + Math.max(i, a)) ||
                neighbors.has(Math.min(i, b) * n + Math.max(i, b)) ||
                neighbors.has(Math.min(i, c) * n + Math.max(i, c))
              )
                continue;
              q.fromArray(p, k);
              tri.closestPointToPoint(q, closest);
              const d2 = q.distanceToSquared(closest);
              if (d2 >= thickness * thickness || !tri.getBarycoord(closest, bary)) continue;
              const u = bary.x,
                v = bary.y,
                r = bary.z;
              // Close seams and authored hems may already be thinner than the
              // nominal contact gap. Never force those layers wider than at rest.
              const base = this.rest;
              const rx = base[k] - u * base[a * 3] - v * base[b * 3] - r * base[c * 3];
              const ry =
                base[k + 1] - u * base[a * 3 + 1] - v * base[b * 3 + 1] - r * base[c * 3 + 1];
              const rz =
                base[k + 2] - u * base[a * 3 + 2] - v * base[b * 3 + 2] - r * base[c * 3 + 2];
              if (rx * rx + ry * ry + rz * rz < 4 * thickness * thickness) continue;
              const den = w[i] + u * u * w[a] + v * v * w[b] + r * r * w[c];
              if (den < 1e-9) continue;
              const dist = Math.sqrt(d2);
              if (dist < 1e-8) tri.getNormal(normal);
              else normal.subVectors(q, closest).multiplyScalar(1 / dist);
              const dx = old[k] - u * old[a * 3] - v * old[b * 3] - r * old[c * 3];
              const dy = old[k + 1] - u * old[a * 3 + 1] - v * old[b * 3 + 1] - r * old[c * 3 + 1];
              const dz = old[k + 2] - u * old[a * 3 + 2] - v * old[b * 3 + 2] - r * old[c * 3 + 2];
              const order = layers ? layers[i] - layers[a] : 0;
              if (order && layers![a] === layers![b] && layers![a] === layers![c]) {
                tri.getNormal(normal);
                if (normal.dot(closest) * order < 0) normal.negate();
              }
              const dot = dx * normal.x + dy * normal.y + dz * normal.z;
              const reverse = !order && dot < 0;
              const depth =
                thickness - (order ? normal.dot(q.sub(closest)) : reverse ? -dist : dist);
              q.set(dx, dy, dz).addScaledVector(normal, -dot);
              q.multiplyScalar(Math.min(1, (mu * depth) / (q.length() + 1e-10)))
                .addScaledVector(normal, reverse ? -depth : depth)
                .multiplyScalar(1 / den);
              for (let t = 0; t < 4; t++) {
                const j = t === 0 ? i : t === 1 ? a : t === 2 ? b : c;
                const coef = w[j] * (t === 0 ? 1 : t === 1 ? -u : t === 2 ? -v : -r);
                p[j * 3] += q.x * coef;
                p[j * 3 + 1] += q.y * coef;
                p[j * 3 + 2] += q.z * coef;
                const damp = coef * 0.72;
                old[j * 3] += q.x * damp;
                old[j * 3 + 1] += q.y * damp;
                old[j * 3 + 2] += q.z * damp;
              }
              contacts++;
            }
    }
    return contacts;
  }
}
