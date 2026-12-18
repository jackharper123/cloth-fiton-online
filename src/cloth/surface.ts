import { TriangleBounds } from './overlap.ts';
import type { Region } from './fit.ts';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { ClothSolver } from './solver.ts';

const point = new T.Vector3(),
  delta = new T.Vector3(),
  normal = new T.Vector3(),
  tri = new T.Triangle();
const hit = { point: new T.Vector3(), distance: 0, faceIndex: 0 };

const margin = 0.005;
function tree(positions: Float32Array, indices: Uint32Array) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(positions, 3));
  // BVH construction reorders faces. Never change solver or avatar render indices.
  g.setIndex(new T.BufferAttribute(indices.slice(), 1));
  return new MeshBVH(g, { maxLeafTris: 4 });
}

/** Posed skin collision, in metres. All data is separate from the visible avatar. */
export class SkinContact {
  private readonly bodyTree: MeshBVH;
  get skin() {
    this.bodyTree.refit();
    return this.bodyTree;
  }
  private cloth: MeshBVH;
  private skinBox: TriangleBounds;
  private clothBox: TriangleBounds;
  private planes: Float32Array;
  private offsets: Float32Array;
  private nearest: Int32Array;
  private lastSkin: Float32Array;
  private correction: Float32Array;
  private weights: Uint16Array;
  private dirty: Uint8Array;
  private layerDirty: Uint8Array;
  passes = 0;
  private solver: ClothSolver;
  private body: Float32Array;
  private indices: ArrayLike<number>;
  private initialized = false;
  regions?: Region[];
  intersections?: number;
  inspect() {
    this.intersections =
      this.crossings(false) || this.contained() || this.solver.layers?.crossings(false) || 0;
  }
  // A disconnected patch may be entirely inside a body without crossing a face.
  private contained() {
    const p = this.solver.positions;
    let count = 0;
    for (const component of this.solver.topology.components) {
      const k = 3 * component[0];
      if (this.sample(p[k], p[k + 1], p[k + 2], 0.25) < -margin - 0.0001) count++;
    }
    return count;
  }
  constructor(solver: ClothSolver, body: Float32Array, faces: Uint32Array) {
    this.solver = solver;
    this.body = body;
    this.lastSkin = body.slice();
    this.bodyTree = tree(body, faces);
    this.indices = this.bodyTree.geometry.index!.array;
    this.cloth = tree(solver.positions, solver.topology.triangles);
    this.skinBox = new TriangleBounds(this.bodyTree);
    this.clothBox = new TriangleBounds(this.cloth);
    const n = solver.pins.length;
    this.planes = new Float32Array(3 * n);
    this.offsets = new Float32Array(n);
    this.nearest = new Int32Array(n).fill(-1);
    this.correction = new Float32Array(3 * n);
    this.weights = new Uint16Array(n);
    this.dirty = new Uint8Array(n);
    this.layerDirty = new Uint8Array(n);
  }
  // Carry nearby fabric through skeletal motion before solving relative slip.
  move(next: Float32Array) {
    const { positions: p, previous: old } = this.solver;
    if (this.initialized)
      for (let i = 0; i < this.nearest.length; i++) {
        const face = this.nearest[i];
        if (face < 0) continue;
        const k = i * 3;
        const d =
          p[k] * this.planes[k] +
          p[k + 1] * this.planes[k + 1] +
          p[k + 2] * this.planes[k + 2] -
          this.offsets[i];
        const influence = Math.max(0, Math.min(1, 1 - d / 0.065));
        for (let axis = 0; axis < 3; axis++) {
          let sum = 0;
          for (let a = 0; a < 3; a++) {
            const v = this.indices[face * 3 + a] * 3 + axis;
            sum += next[v] - this.lastSkin[v];
          }
          const shift = (sum * influence) / 3;
          p[k + axis] += shift;
          old[k + axis] += shift;
        }
      }
    this.body.set(next);
    this.lastSkin.set(next);
    this.skinBox.update();
  }
  // Return a local separating plane at the closest triangle, with outward orientation.
  private sample(x: number, y: number, z: number, limit: number) {
    point.set(x, y, z);
    const found = this.skinBox.closest(point, hit, limit);
    if (!found) return Infinity;
    const f = hit.faceIndex * 3;
    tri.a.fromArray(this.body, this.indices[f] * 3);
    tri.b.fromArray(this.body, this.indices[f + 1] * 3);
    tri.c.fromArray(this.body, this.indices[f + 2] * 3);
    tri.getNormal(normal);
    delta.subVectors(point, hit.point);
    const sign = delta.dot(normal) < 0 ? -1 : 1;
    if (hit.distance > 1e-7) normal.copy(delta).multiplyScalar(sign / hit.distance);
    return sign * hit.distance - margin;
  }
  // Cached planes keep the nonlinear triangle queries out of the inner XPBD iterations.
  prepare(targets: Float32Array) {
    const { positions: p, previous: old, pins } = this.solver;
    for (let i = 0; i < pins.length; i++) {
      const k = i * 3;
      if (pins[i]) {
        for (let a = 0; a < 3; a++) p[k + a] = old[k + a] = targets[k + a];
      }
      const gap = this.sample(p[k], p[k + 1], p[k + 2], this.initialized ? 0.09 : 0.24);
      if (!Number.isFinite(gap)) {
        this.nearest[i] = -1;
        continue;
      }
      this.nearest[i] = hit.faceIndex;
      normal.toArray(this.planes, k);
      this.offsets[i] = normal.dot(hit.point) + margin;
      if (gap < 0) {
        for (let a = 0; a < 3; a++) {
          const push = -gap * this.planes[k + a];
          p[k + a] += push;
          old[k + a] += push;
          if (pins[i]) targets[k + a] = p[k + a];
        }
      }
    }
    this.initialized = true;
  }
  contactPlanes(result: Float32Array = new Float32Array(4 * this.nearest.length)) {
    result.fill(0);
    for (let i = 0; i < this.nearest.length; i++)
      if (this.nearest[i] >= 0) {
        result[4 * i] = this.planes[3 * i];
        result[4 * i + 1] = this.planes[3 * i + 1];
        result[4 * i + 2] = this.planes[3 * i + 2];
        result[4 * i + 3] = this.offsets[i];
      }
    return result;
  }
  solve(friction: number, split = Infinity, inner = friction) {
    const { positions: p, previous: old } = this.solver;
    for (let i = 0; i < this.nearest.length; i++) {
      if (this.nearest[i] < 0) continue;
      const k = 3 * i,
        nx = this.planes[k],
        ny = this.planes[k + 1],
        nz = this.planes[k + 2];
      const depth = this.offsets[i] - nx * p[k] - ny * p[k + 1] - nz * p[k + 2];
      if (depth <= 0) continue;
      const vx = p[k] - old[k],
        vy = p[k + 1] - old[k + 1],
        vz = p[k + 2] - old[k + 2];
      const dot = vx * nx + vy * ny + vz * nz;
      const tx = vx - dot * nx,
        ty = vy - dot * ny,
        tz = vz - dot * nz;
      const slip = Math.min(
        1,
        ((i >= split ? inner : friction) * depth) /
          (Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-10),
      );
      p[k] += depth * nx - slip * tx;
      p[k + 1] += depth * ny - slip * ty;
      p[k + 2] += depth * nz - slip * tz;
      // Suppress launch velocities from depenetration while retaining tangential motion.
      const undo = Math.max(0, depth + Math.min(0, dot));
      old[k] += undo * nx;
      old[k + 1] += undo * ny;
      old[k + 2] += undo * nz;
    }
  }
  // Particle projection alone misses long triangles straddling a knee or a shoulder.
  private crossings(repair: boolean, partial = false) {
    const index = this.cloth.geometry.index!.array;
    const correction = this.correction,
      weights = this.weights;
    const { positions: p, previous: old } = this.solver;
    let count = 0;
    weights.fill(0);
    correction.fill(0);
    this.clothBox.update(partial ? this.dirty : undefined);
    this.dirty.fill(0);
    this.skinBox.visit(
      this.clothBox,
      (skin, cloth, _i, j) => {
        skin.getNormal(normal);
        const offset = normal.dot(skin.a);
        if (
          normal.dot(cloth.a) > offset &&
          normal.dot(cloth.b) > offset &&
          normal.dot(cloth.c) > offset
        )
          return false;
        if (!skin.intersectsTriangle(cloth)) return false;
        count++;
        if (repair) {
          for (let k = 0; k < 3; k++) {
            const id = index[3 * j + k],
              v = id * 3;
            const amount = Math.min(
              0.015,
              Math.max(0.001, offset + margin - normal.dot(point.fromArray(p, v))),
            );
            correction[v] += amount * normal.x;
            correction[v + 1] += amount * normal.y;
            correction[v + 2] += amount * normal.z;
            weights[id]++;
            this.dirty[id] = this.layerDirty[id] = 1;
          }
        }
        return false;
      },
      partial,
    );
    if (repair && count)
      for (let i = 0; i < weights.length; i++)
        if (weights[i]) {
          for (let a = 0; a < 3; a++) {
            const k = 3 * i + a,
              push = correction[k] / weights[i];
            p[k] += push;
            old[k] += push;
          }
        }
    return count;
  }

  // Backtrack a rejected update against the current body. Recheck all
  // triangle pairs after each retry, including any inter-garment layers.
  retry(last: Float32Array) {
    const { positions: p, previous, pins } = this.solver;
    const failed = p.slice(),
      old = previous.slice();
    for (const amount of [0.5, 0.25, 0.125, 0.0625]) {
      for (let i = 0; i < p.length; i++) {
        p[i] = pins[Math.floor(i / 3)] ? failed[i] : last[i] + (failed[i] - last[i]) * amount;
        previous[i] = p[i];
      }
      this.finish();
      if (!this.intersections) return true;
    }
    p.set(failed);
    previous.set(old);
    this.inspect();
    return false;
  }
  finish() {
    // Most frames exit on the first pass. Allow more passes on thin cuffs and fast joints.
    // Every first pass covers all faces. Within this call the avatar
    // stays fixed and only vertices touched by a repair can create new
    // crossings. Each traversal consumes its own mask. Either type of
    // correction invalidates both masks until the next respective check.
    this.layerDirty.fill(0);
    const passes = 28;
    for (let i = 0; i <= passes; i++) {
      this.passes = i + 1;
      this.intersections =
        this.crossings(i < passes, i > 0) +
        (this.solver.layers?.crossings(i < passes, this.layerDirty, i, this.dirty) ?? 0);
      if (!this.intersections) {
        this.intersections = this.contained();
        break;
      }
    }
  }
  gaps(out: Float32Array, zones?: Region[]) {
    const p = this.solver.positions;
    for (let i = 0; i < out.length; i++) {
      const gap = this.sample(p[3 * i], p[3 * i + 1], p[3 * i + 2], 0.25);
      if (zones)
        zones[i] = Number.isFinite(gap)
          ? (this.regions?.[this.indices[hit.faceIndex * 3]] ?? 'Other')
          : 'Other';
      out[i] = Number.isFinite(gap) ? Math.round(gap * 1e6) / 1000 : NaN;
    }
  }
  reset() {
    this.initialized = false;
    this.intersections = undefined;
  }
  dispose() {
    this.solver.layers?.dispose();
    this.bodyTree.geometry.dispose();
    this.cloth.geometry.dispose();
  }
}
