import * as T from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

/** Keep original vertex attributes at retained points, including UV seams. */
export async function reduceDense(group: T.Group) {
  let count = 0;
  const meshes: T.Mesh[] = [];
  for (const mesh of group.children)
    if (mesh instanceof T.Mesh) {
      meshes.push(mesh);
      count += mesh.geometry.attributes.position.count;
    }
  if (count > 1000000)
    throw Error('Export a lighter garment with fewer than one million render vertices.');
  if (count <= 6000) return false;
  await MeshoptSimplifier.ready;
  let total = 0;
  for (const mesh of meshes) {
    const source = mesh.geometry as T.BufferGeometry;
    source.deleteAttribute('normal');
    source.deleteAttribute('tangent');
    const geo = mergeVertices(source, 1e-6);
    source.dispose();
    mesh.geometry = geo;
    total += geo.attributes.position.count;
  }
  if (total <= 6000) return false;
  const ratio = 4100 / total;
  for (const mesh of meshes) {
    const geo = mesh.geometry as T.BufferGeometry;
    const pos = geo.attributes.position,
      index = geo.index!;
    if (pos.count < 64) continue;
    const points = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      points[i * 3] = pos.getX(i);
      points[i * 3 + 1] = pos.getY(i);
      points[i * 3 + 2] = pos.getZ(i);
    }
    if (!points.every(Number.isFinite)) throw Error('Invalid mesh positions.');
    const next = new T.BufferGeometry(),
      faces: number[] = [];
    const groups = geo.groups.length
      ? geo.groups
      : [{ start: 0, count: index.count, materialIndex: 0 }];
    for (const g of groups) {
      const indices = Uint32Array.from(index.array.slice(g.start, g.start + g.count));
      if (indices.length % 3 || indices.some((v) => v >= pos.count))
        throw Error('Invalid mesh indices.');
      const target = Math.min(
        indices.length,
        Math.max(36, 3 * Math.floor((indices.length * ratio) / 3)),
      );
      const [reduced] = MeshoptSimplifier.simplify(indices, points, 3, target, 0.035);
      const keep = reduced.length ? reduced : indices;
      next.addGroup(faces.length, keep.length, g.materialIndex);
      for (const v of keep) faces.push(v);
    }
    const triangles = Uint32Array.from(faces);
    const [map, size] = MeshoptSimplifier.compactMesh(triangles);
    for (const [key, attr] of Object.entries(geo.attributes)) {
      const output = new T.Float32BufferAttribute(
        new Float32Array(size * attr.itemSize),
        attr.itemSize,
      );
      for (let i = 0; i < map.length; i++)
        if (map[i] < size)
          for (let k = 0; k < attr.itemSize; k++)
            output.setComponent(map[i], k, attr.getComponent(i, k));
      next.setAttribute(key, output);
    }
    next.setIndex(new T.BufferAttribute(triangles, 1));
    next.computeVertexNormals();
    mesh.geometry = next;
    geo.dispose();
  }
  return true;
}
