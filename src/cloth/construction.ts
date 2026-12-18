import type { ClothTopology } from './topology.ts';

export type FabricData = {
  densityGsm?: number;
  warp?: number;
  weft?: number;
  shear?: number;
  bend?: number;
  friction?: number;
  thicknessMm?: number;
};
type ChainPair = [number[], number[]];
export type Pattern = {
  id: string;
  vertices: number[];
  restMm: number[][];
  placementM?: number[][];
  grainDegrees?: number;
  layer?: number;
};
export type Construction = {
  version: 1;
  nativePlacementM?: Record<string, number[][]>;
  unit?: 'mm' | 'cm' | 'm';
  up?: 'Y' | 'Z';
  facing?: 'front' | 'back';
  anchor?: 'shoulders' | 'waist' | 'bust';
  fabric?: FabricData;
  panels?: Pattern[];
  seams?: ChainPair[];
};
export type Stitch = [number, number, number, number];
export function parseConstruction(text: string): Construction {
  const c = JSON.parse(text) as Construction;
  const valid = (v: unknown, lo: number, hi: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (
    c?.version !== 1 ||
    !['Y', 'Z', undefined].includes(c.up) ||
    !['front', 'back', undefined].includes(c.facing) ||
    !['m', 'cm', 'mm', undefined].includes(c.unit) ||
    !['shoulders', 'waist', 'bust', undefined].includes(c.anchor)
  )
    throw Error('Invalid .fiton.json header or version.');
  if (c.nativePlacementM !== undefined) {
    if (
      !c.nativePlacementM ||
      typeof c.nativePlacementM !== 'object' ||
      Array.isArray(c.nativePlacementM)
    )
      throw Error('Invalid native panel placement.');
    for (const [id, points] of Object.entries(c.nativePlacementM)) {
      if (
        !/^pattern-[1-9][0-9]*$/.test(id) ||
        !Array.isArray(points) ||
        points.length < 3 ||
        points.some((p) => !Array.isArray(p) || p.length !== 3 || p.some((x) => !valid(x, -10, 10)))
      )
        throw Error('Invalid native panel placement for ' + id);
    }
  }
  const ranges: Record<string, number[]> = {
    densityGsm: [10, 2000],
    warp: [1e-7, 1],
    weft: [1e-7, 1],
    shear: [1e-7, 1],
    bend: [1e-9, 0.1],
    friction: [0, 1],
    thicknessMm: [0.1, 10],
  };
  if (c.fabric !== undefined) {
    if (!c.fabric || typeof c.fabric !== 'object' || Array.isArray(c.fabric))
      throw Error('Invalid fabric data.');
    for (const [k, v] of Object.entries(c.fabric)) {
      const range = ranges[k];
      if (!Array.isArray(range) || !valid(v, range[0], range[1]))
        throw Error('Invalid fabric value for ' + k);
    }
  }
  if (
    (c.panels !== undefined && (!Array.isArray(c.panels) || c.panels.length > 256)) ||
    (c.seams !== undefined && (!Array.isArray(c.seams) || c.seams.length > 1000))
  )
    throw Error('Invalid pattern or seam list.');
  return c;
}
export function construct(c: Construction, topology: ClothTopology) {
  const { positions: p, triangles: t } = topology,
    n = p.length / 3;
  const validIndex = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
  const edgeKey = (i: number, j: number) => Math.min(i, j) * n + Math.max(i, j);
  const edges = new Map<number, number>();
  for (let i = 0; i < t.length; i++) {
    const key = edgeKey(t[i], t[i % 3 === 2 ? i - 2 : i + 1]);
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  const ids = new Set<string>();
  const coords: number[][] = Array.from({ length: n }, () => []);
  const placed = p.slice(),
    seen = new Set<number>();
  const layers = new Int16Array(n);
  for (const [index, panel] of (c.panels ?? []).entries()) {
    const { id, vertices, restMm, placementM, grainDegrees = 0, layer = 0 } = panel;
    if (
      typeof id !== 'string' ||
      !id ||
      ids.has(id) ||
      !Array.isArray(vertices) ||
      vertices.length < 3 ||
      !Array.isArray(restMm) ||
      restMm.length !== vertices.length ||
      (placementM !== undefined &&
        (!Array.isArray(placementM) || placementM.length !== vertices.length)) ||
      !Number.isFinite(grainDegrees) ||
      Math.abs(grainDegrees) > 360 ||
      !Number.isInteger(layer) ||
      Math.abs(layer) > 100
    )
      throw Error('Invalid pattern ' + id);
    ids.add(id);
    const angle = (grainDegrees * Math.PI) / 180,
      co = Math.cos(angle),
      si = Math.sin(angle);
    for (const [k, i] of vertices.entries()) {
      const uv = restMm[k],
        xyz = placementM?.[k];
      if (
        !validIndex(i) ||
        !Array.isArray(uv) ||
        uv.length !== 2 ||
        !uv.every((v) => Number.isFinite(v) && Math.abs(v) < 100000)
      )
        throw Error('Invalid pattern vertex in ' + id);
      const [x, y] = uv;
      coords[i].push(index, (co * x - si * y) / 1000, (si * x + co * y) / 1000);
      layers[i] = layer;
      if (placementM) {
        if (
          !Array.isArray(xyz) ||
          xyz.length !== 3 ||
          !xyz.every(
            (v, a) =>
              Number.isFinite(v) &&
              Math.abs(v) < 10 &&
              (!seen.has(i) || Math.abs(placed[3 * i + a] - v) < 1e-6),
          )
        )
          throw Error('Invalid or conflicting 3D placement in ' + id);
        placed.set(xyz, i * 3);
        seen.add(i);
      }
    }
  }
  const sewn = new Set<number>(),
    stitches: Stitch[] = [];
  function curve(v: number[]) {
    if (
      !Array.isArray(v) ||
      v.length < 2 ||
      v.length > n ||
      !v.every(validIndex) ||
      new Set(v).size !== v.length
    )
      throw Error('Invalid sewing chain.');
    const arc = [0];
    for (let k = 1; k < v.length; k++) {
      const a = v[k - 1],
        b = v[k],
        key = edgeKey(a, b);
      if (edges.get(key) !== 1 || sewn.has(key))
        throw Error('Pair each boundary edge only once. Check the sewing chain.');
      sewn.add(key);
      const len =
        restEdge(coords[a], coords[b])?.length ??
        Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
      if (len < 1e-7) throw Error('Zero-length seam segment.');
      arc.push(arc[k - 1] + len);
    }
    return { v, arc: arc.map((x) => x / arc.at(-1)!) };
  }
  function match(a: ReturnType<typeof curve>, b: ReturnType<typeof curve>, interior: boolean) {
    let j = 1;
    for (let i = interior ? 1 : 0; i < a.v.length - (interior ? 1 : 0); i++) {
      const u = a.arc[i];
      while (j < b.v.length - 1 && b.arc[j] < u) j++;
      const f = (u - b.arc[j - 1]) / (b.arc[j] - b.arc[j - 1]);
      if (interior && (f < 1e-6 || f > 1 - 1e-6)) continue;
      stitches.push([a.v[i], b.v[j - 1], b.v[j], f]);
    }
  }
  for (const pair of c.seams ?? []) {
    if (!Array.isArray(pair) || pair.length !== 2) throw Error('Pair two sewing chains.');
    const a = curve(pair[0]),
      b = curve(pair[1]);
    match(a, b, false);
    match(b, a, true);
  }
  const openEdges = [...edges]
    .filter(([key, count]) => count === 1 && !sewn.has(key))
    .map(([key]) => [Math.floor(key / n), key % n]);
  return { coords, placed, stitches, layers, openEdges };
}

export function restEdge(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i += 3)
    for (let j = 0; j < b.length; j += 3)
      if (a[i] === b[j]) {
        const x = a[i + 1] - b[j + 1],
          y = a[i + 2] - b[j + 2],
          length = Math.hypot(x, y);
        if (length > 1e-7) return { length, warp: (y / length) ** 2 };
      }
}
export function sew(stitches: Stitch[], p: Float32Array, w: Float32Array) {
  for (const [i, a, b, t] of stitches) {
    const u = 1 - t,
      d = w[i] + w[a] * u * u + w[b] * t * t;
    if (!d) continue;
    for (let k = 0; k < 3; k++) {
      const delta = (p[i * 3 + k] - u * p[a * 3 + k] - t * p[b * 3 + k]) / d;
      p[i * 3 + k] -= delta * w[i];
      p[a * 3 + k] += delta * w[a] * u;
      p[b * 3 + k] += delta * w[b] * t;
    }
  }
}
