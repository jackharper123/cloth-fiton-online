import * as T from 'three';
import { buildTopology } from './topology.ts';

// Split edges in world space. Select once on the welded cloth, then repeat
// the split on every UV/material copy so panel boundaries cannot form cracks.
export function refineCloth(meshes: T.Mesh[], target = 0.015, budget = 6400, lowerIndex = -1) {
  for (let pass = 0; pass < 3; pass++) {
    const coords: number[] = [],
      faces: number[] = [],
      offsets: number[] = [];
    const v = new T.Vector3();
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.attributes.position,
        offset = coords.length / 3;
      offsets.push(offset);
      for (let i = 0; i < pos.count; i++)
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray(coords, coords.length);
      const index = mesh.geometry.index;
      for (let i = 0; i < (index?.count ?? pos.count); i++)
        faces.push(offset + (index ? index.getX(i) : i));
    }
    const {
      positions: p,
      edges,
      renderMap,
    } = buildTopology(coords, faces, 0.00001, lowerIndex > 0 ? 12000 : budget, offsets[lowerIndex]);
    const n = p.length / 3;
    if (n >= budget) break;
    const key = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b);
    const selected = new Map<number, number>();
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i] * 3,
        b = edges[i + 1] * 3;
      const d = (p[a] - p[b]) ** 2 + (p[a + 1] - p[b + 1]) ** 2 + (p[a + 2] - p[b + 2]) ** 2;
      if (d > target ** 2) selected.set(key(edges[i], edges[i + 1]), d);
    }
    if (!selected.size) break;
    const split = new Set(
      [...selected.keys()].sort((a, b) => selected.get(b)! - selected.get(a)!).slice(0, budget - n),
    );
    meshes.forEach((mesh, k) => {
      const source = mesh.geometry as T.BufferGeometry,
        geo = new T.BufferGeometry();
      const count = source.attributes.position.count;
      const map = new Map<number, number>(),
        pairs: number[] = [],
        tri: number[] = [];
      function midpoint(a: number, b: number) {
        if (!split.has(key(renderMap[offsets[k] + a], renderMap[offsets[k] + b]))) return -1;
        const id = Math.min(a, b) * count + Math.max(a, b);
        if (!map.has(id)) {
          map.set(id, count + pairs.length / 2);
          pairs.push(a, b);
        }
        return map.get(id)!;
      }
      const index = source.index;
      const idx = (i: number) => (index ? index.getX(i) : i);
      const groups = source.groups.length
        ? source.groups
        : [{ start: 0, count: index?.count ?? count, materialIndex: 0 }];
      for (const group of groups) {
        const start = tri.length;
        for (let i = group.start; i < group.start + group.count; i += 3) {
          const a = idx(i),
            b = idx(i + 1),
            c = idx(i + 2);
          const u = midpoint(a, b),
            v = midpoint(b, c),
            w = midpoint(c, a);
          if (u >= 0 && v >= 0 && w >= 0) tri.push(a, u, w, u, b, v, w, v, c, u, v, w);
          else if (u >= 0 && v >= 0) tri.push(u, b, v, a, u, c, u, v, c);
          else if (v >= 0 && w >= 0) tri.push(v, c, w, b, v, a, v, w, a);
          else if (w >= 0 && u >= 0) tri.push(w, a, u, c, w, b, w, u, b);
          else if (u >= 0) tri.push(a, u, c, u, b, c);
          else if (v >= 0) tri.push(b, v, a, v, c, a);
          else if (w >= 0) tri.push(c, w, b, w, a, b);
          else tri.push(a, b, c);
        }
        if (source.groups.length) geo.addGroup(start, tri.length - start, group.materialIndex);
      }
      for (const [name, attr] of Object.entries(source.attributes)) {
        if (name === 'normal' || name === 'tangent') continue;
        const data = new T.Float32BufferAttribute(
          new Float32Array((count + pairs.length / 2) * attr.itemSize),
          attr.itemSize,
        );
        for (let i = 0; i < count; i++)
          for (let j = 0; j < attr.itemSize; j++) data.setComponent(i, j, attr.getComponent(i, j));
        for (let i = 0; i < pairs.length; i += 2)
          for (let j = 0; j < attr.itemSize; j++)
            data.setComponent(
              count + i / 2,
              j,
              0.5 * (attr.getComponent(pairs[i], j) + attr.getComponent(pairs[i + 1], j)),
            );
        geo.setAttribute(name, data);
      }
      geo.setIndex(tri);
      geo.computeVertexNormals();
      mesh.geometry = geo;
      source.dispose();
    });
  }
}
