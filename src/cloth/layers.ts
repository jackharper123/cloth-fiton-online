import { TriangleBounds } from './overlap.ts';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { ClothSolver } from './solver.ts';

function surface(p: Float32Array, triangles: number[]) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setIndex(triangles);
  return new MeshBVH(g, { maxLeafTris: 5 });
}

// Ordered contact for an untucked top. The moving trousers act as the
// supporting surface. Keep outer particles clear of their open waistband
// even when an integration step crosses the full fabric thickness.
export class LayerContact {
  private inner: MeshBVH;
  private innerBox: TriangleBounds;
  private outerBox: TriangleBounds;
  private outer: MeshBVH;
  private s: ClothSolver;
  private hit = { point: new T.Vector3(), distance: 0, faceIndex: 0 };
  private v = new T.Vector3();
  private depth: Float32Array;
  constructor(s: ClothSolver) {
    this.s = s;
    const outer: number[] = [],
      inner: number[] = [];
    const t = s.topology.triangles;
    for (let j = 0; j < t.length; j += 3) {
      const list = t[j] < s.split ? outer : inner;
      list.push(t[j], t[j + 1], t[j + 2]);
    }
    this.inner = surface(s.positions, inner);
    this.outer = surface(s.positions, outer);
    this.innerBox = new TriangleBounds(this.inner);
    this.outerBox = new TriangleBounds(this.outer);
    this.depth = new Float32Array(s.split);
  }
  private separate(i: number, depth: number) {
    const { positions: p, previous: old, pins } = this.s;
    if (pins[i]) return;
    const j = 3 * i;
    const f = depth / Math.max(0.02, Math.hypot(p[j], p[j + 2]));
    for (const k of [j, j + 2]) {
      const d = p[k] * f;
      p[k] += d;
      old[k] += d * 0.94;
    }
  }
  project() {
    const { positions: p, split } = this.s;
    this.innerBox.update();
    const top = this.innerBox.top;
    for (let i = 0; i < split; i++) {
      const k = i * 3;
      if (p[k + 1] > top + 0.004) continue;
      const v = this.v.fromArray(p, k);
      if (!this.innerBox.closest(v, this.hit, 0.065)) continue;
      const q = this.hit.point;
      const dy = Math.abs(q.y - v.y);
      // Do not extend the upper edge into an invisible vertical barrier.
      if (dy > 0.02 || q.y < top - 0.27) continue;
      const gap = ((v.x - q.x) * v.x + (v.z - q.z) * v.z) / Math.max(0.02, Math.hypot(v.x, v.z));
      if (gap < 0.004) this.separate(i, Math.min(0.014, 0.004 - gap));
    }
  }
  crossings(correct: boolean, dirty?: Uint8Array, pass = 0, skinDirty?: Uint8Array) {
    const partial = pass > 0 && !!dirty;
    const idx = this.outer.geometry.index!.array;
    const { positions: p } = this.s;
    const depth = this.depth;
    depth.fill(0);
    let count = 0;
    this.innerBox.update(partial ? dirty : undefined);
    this.outerBox.update(partial ? dirty : undefined);
    dirty?.fill(0);
    this.innerBox.visit(
      this.outerBox,
      (a, b, _i, j) => {
        if (a.intersectsTriangle(b)) {
          count++;
          if (!correct) return;
          // A nearest point can lie in the valley of a pleat. For a real
          // crossing, project past the colliding triangle's outer support.
          // Keep the normal clearance for tiny hits and bound deep recovery.
          for (let k = 0; k < 3; k++) {
            const id = idx[j * 3 + k],
              x = p[3 * id],
              z = p[3 * id + 2];
            const r = Math.max(0.02, Math.sqrt(x * x + z * z));
            const support =
              Math.max(a.a.x * x + a.a.z * z, a.b.x * x + a.b.z * z, a.c.x * x + a.c.z * z) / r;
            depth[id] = Math.max(depth[id], Math.min(0.014, Math.max(0.003, support + 0.003 - r)));
          }
        }
        return false;
      },
      partial,
      true,
    );
    if (count && correct)
      for (let i = 0; i < depth.length; i++)
        if (depth[i]) {
          if (dirty) dirty[i] = 1;
          if (skinDirty) skinDirty[i] = 1;
          this.separate(i, depth[i]);
        }
    return count;
  }
  dispose() {
    this.inner.geometry.dispose();
    this.outer.geometry.dispose();
  }
}
