export type ClothTopology = {
  positions: Float32Array;
  triangles: Uint32Array;
  renderMap: Uint32Array;
  edges: Uint32Array;
  bends: Uint32Array;
  hinges: Uint32Array;
  components: number[][];
  boundaryVertices: Uint32Array;
};
export const MAX_CLOTH_PARTICLES = 6000;
/** Weld positional duplicates (including UV seams), keeping a render-to-particle map. */
export function buildTopology(
  vertices: ArrayLike<number>,
  indices?: ArrayLike<number>,
  tolerance = 0.00001,
  budget = MAX_CLOTH_PARTICLES,
  layerStart = Infinity,
): ClothTopology {
  if (vertices.length % 3 || vertices.length < 9)
    throw new Error('The garment must contain triangle geometry.');
  if (vertices.length / 3 > 150000)
    throw new Error('The render mesh is too large. Export a lower-resolution Thin garment.');
  const positions: number[] = [],
    map = new Map<string, number>(),
    renderMap = new Uint32Array(vertices.length / 3);
  for (let i = 0; i < vertices.length; i += 3) {
    if (i === 3 * layerStart) map.clear(); // Never weld the waistband to the shirt.
    const x = vertices[i],
      y = vertices[i + 1],
      z = vertices[i + 2];
    if (![x, y, z].every(Number.isFinite))
      throw new Error('The garment contains invalid vertex coordinates.');
    const key = `${Math.round(x / tolerance)},${Math.round(y / tolerance)},${Math.round(z / tolerance)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      map.set(key, id);
      positions.push(x, y, z);
    }
    renderMap[i / 3] = id;
  }
  const n = positions.length / 3;
  if (n > budget)
    throw new Error(
      `This garment has ${n.toLocaleString()} simulation vertices. Export a coarser Thin, welded mesh with at most ${budget.toLocaleString()} vertices.`,
    );
  const source = indices || Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
  if (source.length % 3 || source.length > 180000)
    throw new Error('Export a triangulated mesh with at most 60,000 faces.');
  const triangles: number[] = [],
    faceKeys = new Set<string>();
  for (let i = 0; i < source.length; i += 3) {
    const raw = [source[i], source[i + 1], source[i + 2]];
    if (raw.some((v) => !Number.isInteger(v) || v < 0 || v >= renderMap.length))
      throw new Error('The garment contains invalid face indices.');
    const [a, b, c] = raw.map((v) => renderMap[v]);
    if (a === b || a === c || b === c) continue;
    const ab = [
      positions[b * 3] - positions[a * 3],
      positions[b * 3 + 1] - positions[a * 3 + 1],
      positions[b * 3 + 2] - positions[a * 3 + 2],
    ];
    const ac = [
      positions[c * 3] - positions[a * 3],
      positions[c * 3 + 1] - positions[a * 3 + 1],
      positions[c * 3 + 2] - positions[a * 3 + 2],
    ];
    if (
      Math.hypot(
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ) < 1e-10
    )
      continue;
    const key = [a, b, c].sort((x, y) => x - y).join(',');
    if (faceKeys.has(key)) continue;
    faceKeys.add(key);
    triangles.push(a, b, c);
  }
  if (!triangles.length) throw new Error('The file contains no non-degenerate garment triangles.');
  const edgeMap = new Map<number, { a: number; b: number; opposite: number[] }>(),
    adj = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    for (const [x, y, o] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ]) {
      const lo = Math.min(x, y),
        hi = Math.max(x, y),
        key = lo * n + hi;
      const edge = edgeMap.get(key) || { a: lo, b: hi, opposite: [] };
      edge.opposite.push(o);
      edgeMap.set(key, edge);
      adj[x].add(y);
      adj[y].add(x);
    }
  }
  const edges: number[] = [],
    bends: number[] = [],
    hinges: number[] = [],
    boundary = new Set<number>();
  for (const e of edgeMap.values()) {
    edges.push(e.a, e.b);
    if (e.opposite.length === 2) {
      bends.push(...e.opposite);
      hinges.push(e.a, e.b, ...e.opposite);
    }
    if (e.opposite.length === 1) {
      boundary.add(e.a);
      boundary.add(e.b);
    }
  }
  const seen = new Uint8Array(n),
    components: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || !adj[i].size) continue;
    const component: number[] = [],
      stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const v = stack.pop()!;
      component.push(v);
      for (const neighbor of adj[v])
        if (!seen[neighbor]) {
          seen[neighbor] = 1;
          stack.push(neighbor);
        }
    }
    components.push(component);
  }
  return {
    positions: Float32Array.from(positions),
    triangles: Uint32Array.from(triangles),
    renderMap,
    edges: Uint32Array.from(edges),
    bends: Uint32Array.from(bends),
    hinges: Uint32Array.from(hinges),
    components,
    boundaryVertices: Uint32Array.from(boundary),
  };
}
