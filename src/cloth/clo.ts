import { unzipSync } from 'fflate';
import { MeshoptSimplifier } from 'meshoptimizer';

// Some CLO files have a preview before the ZIP. Locate its start using the
// directory size and offset, not the first "PK" in an embedded image.
function payload(data: Uint8Array, extension: RegExp, optional = false) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 65560 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end <= data.length - 65560) throw Error('Missing project directory.');
  const start = end - view.getUint32(end + 12, true) - view.getUint32(end + 16, true);
  if (start < 0 || view.getUint32(start, true) !== 0x04034b50)
    throw Error('Invalid project offset.');
  let bytes = 0,
    count = 0;
  const files = unzipSync(data.subarray(start), {
    filter: (e) => {
      if (++count > 1000) throw Error('Too many project entries.');
      if (!extension.test(e.name)) return false;
      bytes += e.originalSize;
      if (bytes > 64 * 1024 * 1024) throw Error('Pattern data exceeds 64 MB.');
      return true;
    },
  });
  const values = Object.values(files);
  if (!values.length && optional) return new Uint8Array();
  if (values.length !== 1) throw Error('Expected one saved garment in the project.');
  return values[0];
}

export function extractGarmentPack(input: Uint8Array) {
  return payload(input, /\.zpac$/i);
}
export function patternData(input: Uint8Array) {
  const tag = new TextDecoder().decode(input.subarray(0, 16)).trim();
  const pack = tag.startsWith('ZPRJ') ? payload(input, /\.zpac$/i, true) : input;
  return payload(pack.length ? pack : input, /\.pac$/i);
}
// Read a single shared, baked print only. Never resolve an asset outside
// the garment archive, or mistake a zipper/normal map for a base colour.
export function bakedPrint(input: Uint8Array, pac: Uint8Array) {
  const text = new TextDecoder('latin1').decode(pac);
  const names = new Set<string>();
  let width = 0,
    height = 0;
  const view = new DataView(pac.buffer, pac.byteOffset, pac.byteLength);
  for (const m of text.matchAll(/qsFileName(baked_texture_[\w-]{1,96}\.png)/gi)) {
    names.add(m[1]);
    if (names.size > 1) return;
    if (width) continue;
    const i = text.indexOf('v2PhysicalSize', m.index!);
    if (i < 0 || i - m.index! > 1200 || i + 22 > pac.length) continue;
    width = view.getFloat32(i + 14, true) / 1000;
    height = view.getFloat32(i + 18, true) / 1000;
  }
  if (names.size !== 1 || !(width > 0.001 && height > 0.001 && width < 20 && height < 20)) return;
  const name = Array.from(names)[0];
  const pack = new TextDecoder().decode(input.subarray(0, 16)).trim().startsWith('ZPRJ')
    ? payload(input, /\.zpac$/i, true)
    : input;
  const bytes = payload(
    pack.length ? pack : input,
    new RegExp('^' + name.slice(0, -4) + '\\.png$', 'i'),
    true,
  );
  if (bytes.length < 32 || bytes.length > 16 * 1024 * 1024) return;
  const png = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    png.getUint32(0) !== 0x89504e47 ||
    png.getUint32(12) !== 0x49484452 ||
    png.getUint32(16) * png.getUint32(20) > 16777216
  )
    return;
  return { bytes, width, height, woven: /qsName(?:UTF8)?(?:V[0-9]+_)?Woven_Jacquard/i.test(text) };
}
export type Panel = {
  texture?: Float32Array;
  flat?: boolean;
  active?: boolean;
  id: string;
  rest: Float32Array;
  layer?: number;
  thicknessMm?: number;
  points: Float32Array;
  indices: Uint32Array;
};
export function readPanels(input: Uint8Array) {
  return decodePatterns(patternData(input));
}
export function decodePatterns(data: Uint8Array, placement?: Record<string, number[][]>) {
  const text = new TextDecoder('latin1').decode(data);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const panels: Panel[] = [],
    flat: Panel[] = [];
  let total = 0,
    record = 0,
    overrides = 0;
  // Read only saved, uncompressed position/triangle fields. Validate lengths and
  // field boundaries before trusting any count. Keep 2D-only records separate from draped geometry.
  for (const m of text.matchAll(/uiVertexCount2D/g)) {
    const i = m.index!;
    if (i + 19 > data.length) continue;
    const count = view.getUint32(i + 15, true);
    if (!count || count > 200000) continue;
    const hasRest = text.startsWith('baRest', i + 19);
    const t = hasRest ? i + 25 + 8 * count : i + 19;
    if (t + 19 > data.length || !text.startsWith('uiTriangleCount', t)) continue;
    const faces = view.getUint32(t + 15, true);
    // Some CLO versions put the topology before the texture coordinates.
    // They may also store a second editing mesh without a 3D pose.
    const triFirst = text.startsWith('baTri', t + 19);
    if (!triFirst && (!hasRest || !text.startsWith('baTex', t + 19))) continue;
    const f = triFirst ? t + 19 : t + 24 + 8 * count;
    if (!faces || faces > 400000 || !text.startsWith('baTri', f)) continue;
    const end = f + 5 + faces * 12;
    if (end > data.length) throw Error('Truncated CLO triangle data.');
    const next = text.indexOf('uiVertexCount2D', end);
    const p = text.indexOf('baPosition3D', end);
    let tex = triFirst ? end : t + 19;
    if (triFirst && text.startsWith('uiBaseTriangleCount', tex)) tex += 23;
    if (triFirst && text.startsWith('uiBaseVertexCount', tex)) tex += 21;
    const texEnd = triFirst ? Math.min(next < 0 ? data.length : next, p < 0 ? data.length : p) : f;
    const hasTex = text.startsWith('baTex', tex) && tex + 5 + 8 * count <= texEnd;
    // Some zipper tapes have only local planar coordinates and a pose.
    if (!hasRest && (!hasTex || p < 0 || (next >= 0 && p > next))) continue;
    const id = 'pattern-' + ++record;
    const override = placement?.[id];
    if (override) {
      if (override.length !== count) throw Error('Wrong placement vertex count for ' + id);
      overrides++;
    }
    // Older saves can nest a smaller grading mesh just before the parent's
    // pose. A following pattern of the same size is *not* such a mesh.
    const nested =
      !triFirst &&
      next >= 0 &&
      p > next &&
      next + 19 <= data.length &&
      view.getUint32(next + 15, true) < count &&
      text.slice(Math.max(end, next - 64), next).includes('listMeshPointList');
    const missing =
      !override &&
      (p < 0 ||
        (next >= 0 && p > next && !nested) ||
        !text.startsWith('bNormalFlipp', p + 12 + 12 * count));
    if (missing && panels.length) continue;
    total += count;
    if (total > 250000 || panels.length + flat.length >= 256)
      throw Error('Too many saved CLO panel vertices.');
    const points = new Float32Array(count * 3),
      indices = new Uint32Array(faces * 3);
    let low = Infinity,
      high = -Infinity;
    for (let k = 0; !missing && k < points.length; k++) {
      const x = override
        ? override[Math.floor(k / 3)][k % 3]
        : view.getFloat32(p + 12 + k * 4, true) / 1000;
      if (!Number.isFinite(x) || Math.abs(x) > 20) throw Error('Invalid saved CLO positions.');
      points[k] = x;
      if (k % 3 === 2) {
        low = Math.min(x, low);
        high = Math.max(x, high);
      }
    }
    const planar = !!(missing || (!override && high - low < 1e-5));
    for (let k = 0; k < indices.length; k++) {
      const v = view.getUint32(f + 5 + k * 4, true);
      if (v >= count) throw Error('Invalid panel triangle.');
      indices[k] = v;
    }

    const texture = hasTex ? new Float32Array(2 * count) : undefined;
    const rest = new Float32Array(2 * count);
    for (let j = 0; j < rest.length; j++) {
      const value = view.getFloat32((hasRest ? i + 25 : tex + 5) + j * 4, true) / 1000;
      if (!Number.isFinite(value) || Math.abs(value) > 100)
        throw Error('Invalid 2D rest coordinates.');
      rest[j] = value;
      if (texture) texture[j] = view.getFloat32(tex + 5 + 4 * j, true) / 1000;
    }
    // Flat records may have no baPosition3D marker. Stop at the next
    // pattern so its activation state cannot leak into this one.
    const metadataEnd = missing ? (next < 0 ? data.length : next) : p;
    const field = (name: string, integer = false) => {
      const j = text.indexOf(name, end);
      if (j < 0 || j + name.length + 4 > metadataEnd) return;
      return integer
        ? view.getInt32(j + name.length, true)
        : view.getFloat32(j + name.length, true);
    };
    const layer = field('iLayer', true),
      thicknessMm = field('fThickness');
    const activeMarker = text.indexOf('bActive', end);
    const active =
      activeMarker >= 0 &&
      activeMarker + 19 <= metadataEnd &&
      text.startsWith('bSolidified', activeMarker + 8)
        ? data[activeMarker + 7] !== 0
        : undefined;
    (planar ? flat : panels).push({
      active,
      flat: planar,
      id,
      rest,
      texture: texture?.every((v) => Number.isFinite(v) && Math.abs(v) < 100) ? texture : undefined,
      points,
      indices,
      layer: layer !== undefined && Math.abs(layer) < 100 ? layer : undefined,
      thicknessMm:
        thicknessMm !== undefined && thicknessMm > 0 && thicknessMm < 20 ? thicknessMm : undefined,
    });
  }
  if (placement && overrides !== Object.keys(placement).length)
    throw Error('Unknown native placement record.');
  if (!panels.length && flat.length) {
    const active = flat.filter((panel) => panel.active !== false);
    if (!active.length || (active.length === 1 && active[0].rest.length < 8))
      throw Error('No supported draped or sewable flat panels.');
    return active;
  }
  if (!panels.length)
    throw Error(
      'No supported draped 3D panels. Arrange and simulate the pattern in CLO before saving.',
    );
  return panels;
}

// Only match boundary points across different panels. Source sewing records
// and fabric settings are not interpreted. Keep interior folds separate.
export async function panelMesh(
  panels: Panel[],
  arrange?: (index: number, x: number, y: number, z: number) => number[],
  print?: { width: number; height: number },
  regularize = false,
) {
  const vertices: number[] = [],
    faces: number[] = [];
  const grid = new Map<string, number[]>();

  let checks = 0;
  const placed: number[] = [];
  const restMap: number[][] = [];
  const uvMap: number[][] = [];
  for (const [index, { points, indices }] of panels.entries()) {
    const radius = arrange ? 0.006 : 0.003;
    const edges = new Set<number>();
    const n = points.length / 3;
    for (let j = 0; j < indices.length; j++) {
      const a = indices[j],
        b = indices[j % 3 === 2 ? j - 2 : j + 1];
      const edge = Math.min(a, b) * n + Math.max(a, b);
      if (!edges.delete(edge)) edges.add(edge);
    }
    const boundary = new Uint8Array(n);
    for (const e of edges) boundary[Math.floor(e / n)] = boundary[e % n] = 1;
    const map = new Uint32Array(n);
    const add: [string, number][] = [];
    for (let j = 0; j < n; j++) {
      const x = points[3 * j],
        y = points[3 * j + 1],
        z = points[3 * j + 2];
      const a = Math.floor(x / radius),
        b = Math.floor(y / radius),
        c = Math.floor(z / radius);
      let nearest = -1,
        best = radius ** 2;
      if (boundary[j])
        for (let u = a - 1; u <= a + 1; u++)
          for (let v = b - 1; v <= b + 1; v++)
            for (let w = c - 1; w <= c + 1; w++) {
              const cell = grid.get([u, v, w].join(','));
              if (!cell) continue;
              for (const k of cell) {
                if (++checks > 4000000) throw Error('Ambiguous panel boundaries.');
                const d =
                  (vertices[3 * k] - x) ** 2 +
                  (vertices[3 * k + 1] - y) ** 2 +
                  (vertices[3 * k + 2] - z) ** 2;
                if (d < best) {
                  nearest = k;
                  best = d;
                }
              }
            }
      if (nearest < 0) {
        nearest = vertices.length / 3;
        vertices.push(x, y, z);
        restMap.push([]);
        if (print) uvMap.push([]);
        if (arrange) placed.push(...arrange(index, x, y, z));
        if (boundary[j]) add.push([[a, b, c].join(','), nearest]);
      }
      map[j] = nearest;
      restMap[nearest].push(index, panels[index].rest[2 * j], panels[index].rest[2 * j + 1]);
      if (print) {
        const tex = panels[index].texture ?? panels[index].rest;
        uvMap[nearest].push(
          index,
          0.5 + tex[2 * j] / print.width,
          0.5 + tex[2 * j + 1] / print.height,
        );
      }
    }
    for (const [key, value] of add) {
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key)!.push(value);
    }
    for (let j = 0; j < indices.length; j += 3) {
      const a = map[indices[j]],
        b = map[indices[j + 1]],
        c = map[indices[j + 2]];
      if (a !== b && a !== c && b !== c) faces.push(a, b, c);
    }
  }
  const pos = Float32Array.from(arrange ? placed : vertices);
  await MeshoptSimplifier.ready;
  const source = Uint32Array.from(faces);
  // Preserve samples on the flat parts of long trousers. A shallow
  // periodic displacement in the simplification metric discourages long
  // skinny triangles. The retained vertices use unmodified coordinates.
  const metric = regularize ? pos.slice() : pos;
  if (regularize)
    for (let i = 0; i < metric.length; i += 3) {
      const d =
        0.0018 * (Math.sin(115 * pos[i]) + Math.sin(115 * pos[i + 1]) + Math.sin(115 * pos[i + 2]));
      for (let j = 0; j < 3; j++) metric[i + j] += d;
    }
  const triangles =
    pos.length > 3 * 4500 ? MeshoptSimplifier.simplify(source, metric, 3, 22500, 0.025)[0] : source;
  const [remap, count] = MeshoptSimplifier.compactMesh(triangles);
  const points = new Float32Array(3 * count);
  for (let k = 0; k < remap.length; k++)
    if (remap[k] < count) points.set(pos.subarray(3 * k, 3 * k + 3), 3 * remap[k]);
  const patternVertices: number[][] = Array.from({ length: count }, () => []);
  const printCoords: number[][] = [];

  for (let k = 0; k < remap.length; k++)
    if (remap[k] < count) {
      patternVertices[remap[k]] = restMap[k];
      if (print) printCoords[remap[k]] = uvMap[k];
    }
  if (print) {
    // Duplicate only render vertices at texture seams. The simulation
    // welds their identical positions back into a single particle.
    const out = Array.from(points),
      uv: number[] = [],
      copies = new Map<number, number>();
    const seen = new Uint8Array(count);
    for (let t = 0; t < triangles.length; t += 3) {
      const ids = [triangles[t], triangles[t + 1], triangles[t + 2]];
      const votes = new Map<number, number>();
      for (const id of ids) {
        const coords = printCoords[id];
        for (let i = 0; i < coords.length; i += 3)
          votes.set(coords[i], (votes.get(coords[i]) ?? 0) + 1);
      }
      let panel = -1,
        score = 0;
      for (const [index, n] of votes)
        if (n > score) {
          score = n;
          panel = index;
        }
      ids.forEach((id, k) => {
        const coords = printCoords[id];
        let j = 0;
        while (j < coords.length && coords[j] !== panel) j += 3;
        if (j === coords.length) j = 0;
        const key = id * panels.length + coords[j];
        let dest = copies.get(key);
        if (dest === undefined) {
          dest = id;
          if (seen[id]) {
            dest = out.length / 3;
            out.push(points[3 * id], points[3 * id + 1], points[3 * id + 2]);
            patternVertices.push(patternVertices[id]);
          }
          seen[id] = 1;
          copies.set(key, dest);
          uv[2 * dest] = coords[j + 1];
          uv[2 * dest + 1] = coords[j + 2];
        }
        triangles[t + k] = dest;
      });
    }
    return {
      points: Float32Array.from(out),
      triangles,
      patternVertices,
      uv: Float32Array.from(uv),
    };
  }
  return { points, triangles, patternVertices };
}
