import { Vector3 } from 'three';
import { ExtendedTriangle, type MeshBVH } from 'three-mesh-bvh';

type Hit = { point: Vector3; distance: number; faceIndex: number };
type Pair = (a: ExtendedTriangle, b: ExtendedTriangle, i: number, j: number) => void;

function apart(a: Float32Array, i: number, b: Float32Array, j: number) {
  return (
    a[i] > b[j + 3] ||
    a[i + 3] < b[j] ||
    a[i + 1] > b[j + 4] ||
    a[i + 4] < b[j + 1] ||
    a[i + 2] > b[j + 5] ||
    a[i + 5] < b[j + 2]
  );
}
function distanceSq(box: Float32Array, k: number, v: Vector3) {
  const x = Math.max(0, box[k] - v.x, v.x - box[k + 3]);
  const y = Math.max(0, box[k + 1] - v.y, v.y - box[k + 4]);
  const z = Math.max(0, box[k + 2] - v.z, v.z - box[k + 5]);
  return x * x + y * y + z * z;
}

// Cheap face-plane separation before the full edge intersection test.
// Leave near-coplanar and degenerate triangles to ExtendedTriangle.
function separated(a: ExtendedTriangle, b: ExtendedTriangle) {
  const x = a.b.x - a.a.x,
    y = a.b.y - a.a.y,
    z = a.b.z - a.a.z;
  const u = a.c.x - a.a.x,
    v = a.c.y - a.a.y,
    w = a.c.z - a.a.z;
  const nx = y * w - z * v,
    ny = z * u - x * w,
    nz = x * v - y * u;
  const d = nx * a.a.x + ny * a.a.y + nz * a.a.z;
  const da = nx * b.a.x + ny * b.a.y + nz * b.a.z - d;
  const db = nx * b.b.x + ny * b.b.y + nz * b.b.z - d;
  const dc = nx * b.c.x + ny * b.c.y + nz * b.c.z - d;
  const epsilon = 1e-9 * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz)) + 1e-18;
  return (
    (da > epsilon && db > epsilon && dc > epsilon) ||
    (da < -epsilon && db < -epsilon && dc < -epsilon)
  );
}

// All collision meshes already share world coordinates. Reuse MeshBVH's
// face partition, without transforming boxes or allocating query callbacks
// for each particle. Refit both levels from the same Float32 positions.
export class TriangleBounds {
  private readonly box: Float32Array;
  private readonly nodes: Float32Array;
  private readonly right: Int32Array;
  private readonly changed: Uint8Array;
  private readonly counts: Uint32Array;
  private readonly ids: ArrayLike<number>;
  private readonly p: ArrayLike<number>;
  private readonly triangle = new ExtendedTriangle();
  private readonly nearest = new Vector3();
  private readonly stack: Int32Array;
  private readonly distances: Float64Array;
  constructor(tree: MeshBVH) {
    this.ids = tree.geometry.index!.array;
    this.p = tree.geometry.getAttribute('position').array;
    this.box = new Float32Array(this.ids.length * 2);
    const parents: number[] = [],
      right: number[] = [],
      counts: number[] = [];
    // Single ungrouped collision geometry. Left child follows its parent
    // in preorder. A leaf stores its first triangle instead of a child.
    let maxDepth = 0;
    tree.traverse((depth, leaf, _data, start, count) => {
      const i = right.length;
      if (depth > 0) right[parents[depth - 1]] = i;
      parents[depth] = i;
      right.push(leaf ? start : 0);
      counts.push(leaf ? count : 0);
      maxDepth = Math.max(maxDepth, depth);
    });
    this.changed = new Uint8Array(right.length);
    this.right = Int32Array.from(right);
    this.counts = Uint32Array.from(counts);
    this.nodes = new Float32Array(6 * right.length);
    this.stack = new Int32Array(maxDepth + 2);
    this.distances = new Float64Array(maxDepth + 2);
    this.update();
  }
  get top() {
    return this.nodes[4];
  }
  update(dirty?: Uint8Array) {
    const { box, p, ids, nodes, right, counts } = this;
    for (let i = 0; i < ids.length; i += 3) {
      if (dirty && !dirty[ids[i]] && !dirty[ids[i + 1]] && !dirty[ids[i + 2]]) continue;
      const a = ids[i] * 3,
        b = ids[i + 1] * 3,
        c = ids[i + 2] * 3;
      for (let k = 0; k < 3; k++) {
        box[2 * i + k] = Math.min(p[a + k], p[b + k], p[c + k]);
        box[2 * i + k + 3] = Math.max(p[a + k], p[b + k], p[c + k]);
      }
    }
    for (let i = right.length - 1; i >= 0; i--) {
      const k = i * 6;
      if (dirty) {
        let moved = 0;
        if (!counts[i]) moved = this.changed[i + 1] | this.changed[right[i]];
        else
          for (let t = 3 * right[i], end = t + 3 * counts[i]; t < end; t++) moved |= dirty[ids[t]];
        this.changed[i] = moved;
        if (!moved) continue;
      }
      if (!counts[i]) {
        const b = right[i] * 6;
        for (let j = k; j < k + 3; j++) {
          nodes[j] = Math.min(nodes[j + 6], nodes[b + j - k]);
          nodes[j + 3] = Math.max(nodes[j + 9], nodes[b + j - k + 3]);
        }
      } else {
        const a = right[i] * 6,
          end = a + 6 * counts[i];
        for (let j = 0; j < 3; j++) {
          let lo = box[a + j],
            hi = box[a + j + 3];
          for (let t = a + 6; t < end; t += 6) {
            lo = Math.min(lo, box[t + j]);
            hi = Math.max(hi, box[t + j + 3]);
          }
          nodes[k + j] = lo;
          nodes[k + j + 3] = hi;
        }
      }
    }
  }
  private get(i: number) {
    const { p, ids, triangle: t } = this;
    t.a.fromArray(p, 3 * ids[3 * i]);
    t.b.fromArray(p, 3 * ids[3 * i + 1]);
    t.c.fromArray(p, 3 * ids[3 * i + 2]);
    t.needsUpdate = true;
    return t;
  }
  closest(point: Vector3, hit: Hit, limit: number) {
    const { nodes, right, counts, stack, distances, box, nearest } = this;
    let best = limit * limit,
      n = 1,
      face = -1;
    stack[0] = 0;
    distances[0] = 0;
    while (n) {
      const i = stack[--n];
      if (distances[n] >= best) continue;
      const b = right[i];
      if (counts[i]) {
        const end = b + counts[i];
        for (let j = b; j < end; j++) {
          if (distanceSq(box, 6 * j, point) >= best) continue;
          this.get(j).closestPointToPoint(point, nearest);
          const d = nearest.distanceToSquared(point);
          if (d < best) {
            hit.point.copy(nearest);
            face = j;
            best = d;
          }
        }
      } else {
        const a = i + 1,
          da = distanceSq(nodes, 6 * a, point),
          db = distanceSq(nodes, 6 * b, point);
        // Pop the nearer child first to tighten the pruning radius.
        if (da <= db) {
          if (db < best) {
            stack[n] = b;
            distances[n++] = db;
          }
          if (da < best) {
            stack[n] = a;
            distances[n++] = da;
          }
        } else {
          if (da < best) {
            stack[n] = a;
            distances[n++] = da;
          }
          if (db < best) {
            stack[n] = b;
            distances[n++] = db;
          }
        }
      }
    }
    if (face < 0) return false;
    hit.faceIndex = face;
    hit.distance = Math.sqrt(best);
    return true;
  }
  visit(other: TriangleBounds, callback: Pair, partial = false, both = false) {
    const { nodes: a, counts: ac, right: ar, box: x } = this;
    const { nodes: b, counts: bc, right: br, box: y } = other;
    const walk = (u: number, v: number) => {
      const k = 6 * u,
        l = 6 * v;
      if (partial && !other.changed[v] && !(both && this.changed[u])) return;
      if (apart(a, k, b, l)) return;
      if (
        !ac[u] &&
        (bc[v] ||
          a[k + 3] - a[k] + a[k + 4] - a[k + 1] + a[k + 5] - a[k + 2] >
            b[l + 3] - b[l] + b[l + 4] - b[l + 1] + b[l + 5] - b[l + 2])
      ) {
        walk(u + 1, v);
        walk(ar[u], v);
      } else if (!bc[v]) {
        walk(u, v + 1);
        walk(u, br[v]);
      } else {
        const first = ar[u],
          second = br[v];
        for (let i = first; i < first + ac[u]; i++) {
          if (apart(x, 6 * i, b, l)) continue;
          let face: ExtendedTriangle | undefined;
          for (let j = second; j < second + bc[v]; j++) {
            if (apart(x, 6 * i, y, 6 * j)) continue;
            face ??= this.get(i);
            const secondFace = other.get(j);
            if (!separated(face, secondFace) && !separated(secondFace, face))
              callback(face, secondFace, i, j);
          }
        }
      }
    };
    walk(0, 0);
  }
}
