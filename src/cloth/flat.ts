import type { Panel } from './clo.ts';
import type { ClothTopology } from './topology.ts';

// A developable panel is sampled across horizontal cuts of its real boundary.
// Only infer joins for simple panel sets. A hole, an ambiguous extra piece or
// a second waist should never silently become a solid tube.
function outline(panel: Panel) {
  const { rest: p, indices } = panel,
    n = p.length / 2,
    edges = new Set<number>();
  if (n < 4 || indices.length < 6) throw Error('No supported draped or sewable flat panels.');
  let bottom = Infinity,
    top = -Infinity;
  for (let j = 0; j < indices.length; j++) {
    const a = indices[j],
      b = indices[j % 3 === 2 ? j - 2 : j + 1],
      key = Math.min(a, b) * n + Math.max(a, b);
    if (!edges.delete(key)) edges.add(key);
    bottom = Math.min(bottom, p[a * 2 + 1]);
    top = Math.max(top, p[a * 2 + 1]);
  }
  if (edges.size > 12000 || top - bottom < 0.14 || top - bottom > 1.8)
    throw Error('Flat pattern height or edge count is unsupported.');
  const cut = (u: number) => {
    const y = bottom + (top - bottom) * Math.max(0.00001, Math.min(0.99999, u)),
      xs: number[] = [];
    for (const key of edges) {
      const a = Math.floor(key / n) * 2,
        b = (key % n) * 2,
        ay = p[a + 1],
        by = p[b + 1];
      if (ay > y === by > y) continue;
      xs.push(p[a] + ((p[b] - p[a]) * (y - ay)) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    if (xs.length !== 2 && !(u > 0.75 && xs.length === 4))
      throw Error(
        'Ambiguous flat panel. Supply explicit sewing and placement for holes or overlapping pieces.',
      );
    return { left: xs[0], width: xs.at(-1)! - xs[0], neck: xs.length === 4 ? xs[2] - xs[1] : 0, y };
  };
  const upper = cut(0.92),
    lower = cut(0.08);
  const flip = !upper.neck && upper.width > lower.width * 1.32;
  return { height: top - bottom, cut: (u: number) => cut(flip ? 1 - u : u) };
}

export function flatFromMesh(t: ClothTopology): Panel[] {
  if (t.components.length > 12) throw Error('Too many loose pieces to infer panel order.');
  const p = t.positions;
  return t.components.map((ids, i) => {
    const map = new Map(ids.map((v, k) => [v, k]));
    const rest = new Float32Array(ids.length * 2),
      indices: number[] = [];
    ids.forEach((v, k) => {
      rest[2 * k] = p[3 * v];
      rest[2 * k + 1] = p[3 * v + 1];
    });
    for (let j = 0; j < t.triangles.length; j += 3)
      if (map.has(t.triangles[j]))
        for (let k = 0; k < 3; k++) indices.push(map.get(t.triangles[j + k])!);
    return {
      id: 'pattern-' + (i + 1),
      points: new Float32Array(0),
      rest,
      indices: Uint32Array.from(indices),
      flat: true,
    };
  });
}

export function wrapPatterns(panels: Panel[], name: string) {
  if (
    !panels.length ||
    panels.length > 12 ||
    /gloves?|shoes?|pants|trousers|leggings|socks/i.test(name)
  )
    throw Error('These flat pieces need an explicit arrangement.');
  const circle = wrapCircleSkirt(panels);
  if (circle) return circle;
  const pieces = panels.map(outline);
  const height = Math.max(...pieces.map((p) => p.height));
  if (pieces.some((p) => p.height < height * 0.86))
    throw Error(
      'Panels have different lengths. Supply sewing and placement for separate sleeves, linings or tiers.',
    );
  const neck = pieces.length === 2 && pieces.some((p) => p.cut(0.97).neck > 0.04);
  const anchor = /skirt/i.test(name)
    ? 'waist'
    : neck
      ? 'shoulders'
      : height > 0.68 || /dress|gown|top/i.test(name)
        ? 'bust'
        : 'waist';
  const circumference = (u: number) => pieces.reduce((sum, p) => sum + p.cut(u).width, 0);
  const waist = circumference(0.75),
    hem = circumference(0.02);
  if (waist < 0.46 || waist > 2 || hem > 4 || hem < 0.38)
    throw Error(
      'Flat panel widths do not make a plausible closed garment. Verify units and panel pairs.',
    );
  const columns = pieces.map((p) => Math.max(4, Math.round(p.cut(0.48).width / 0.02)));
  if (neck) columns.fill(Math.max(...columns));
  const sides = columns.reduce((a, b) => a + b),
    rows = Math.min(Math.floor(4000 / (sides + 2)) - 1, Math.max(10, Math.ceil(height / 0.02)));
  const points: number[] = [],
    faces: number[] = [],
    patternVertices: number[][] = [],
    uv: number[] = [];
  let previous: number[][] = [];
  for (let j = 0; j <= rows; j++) {
    const u = j / rows,
      sections = pieces.map((p) => p.cut(u)),
      girth = sections.reduce((a, b) => a + b.width, 0);
    if (girth < 0.25 || girth > 4) throw Error('The outline narrows too far to infer this seam.');
    const y = height * (u - 1);
    const start = (-Math.PI * sections[0].width) / girth;
    let arc = 0;
    const current: number[][] = [];
    const arm = neck && y > -0.18;
    const r = girth / (2 * Math.PI);
    for (let m = 0; m < sections.length; m++) {
      const section = sections[m],
        line: number[] = [],
        count = columns[m];
      for (let k = 0; k <= count; k++) {
        const t = k / count;
        const angle = start + (2 * Math.PI * (arc + section.width * t)) / girth;
        const x = section.left + section.width * t;
        let id = points.length / 3;
        if (!arm && k === 0 && m > 0) id = current[m - 1].at(-1)!;
        else if (!arm && k === count && m === sections.length - 1) id = current[0]?.[0] ?? line[0];
        else if (arm && j === rows && m === 1) id = current[0][count - k];
        if (id === points.length / 3) {
          let px = 1.1 * r * Math.sin(angle),
            pz = 0.89 * r * Math.cos(angle);
          if (arm) {
            const w = Math.min(1, (y + 0.18) / 0.15),
              side = m === 0 ? 1 : -1;
            px = (1 - w) * px + w * side * (t - 0.5) * Math.min(0.39, section.width);
            pz = (1 - w) * pz + w * side * 0.116 * Math.sqrt(Math.min(1, -y / 0.065));
          }
          const shoulderDrop = arm
            ? 0.043 * Math.pow(2 * Math.abs(t - 0.5), 2) * Math.max(0, 1 + y / 0.13)
            : 0;
          points.push(px, y - shoulderDrop, pz);
          patternVertices.push([]);
          uv.push((arc + t * section.width) / girth, u);
        }
        patternVertices[id].push(m, x, section.y);
        line.push(id);
        if (j && k) {
          const mid = Math.abs((k - 0.5) / count - 0.5);
          if (arm && mid * section.width < section.neck / 2) continue;
          const a = previous[m][k - 1],
            b = previous[m][k],
            c = line[k - 1],
            d = id;
          faces.push(a, b, c, c, b, d);
        }
      }
      current.push(line);
      arc += section.width;
    }
    previous = current;
  }
  // Remove unused neck vertices before computing mass, pin bands or contact.
  const map = new Map<number, number>(),
    active: number[] = [],
    tex: number[] = [],
    coords: number[][] = [];
  const triangles = Uint32Array.from(faces, (id) => {
    if (!map.has(id)) {
      map.set(id, map.size);
      active.push(...points.slice(3 * id, 3 * id + 3));
      tex.push(uv[id * 2], uv[id * 2 + 1]);
      coords.push(patternVertices[id]);
    }
    return map.get(id)!;
  });
  return {
    points: Float32Array.from(active),
    triangles,
    uv: Float32Array.from(tex),
    patternVertices: coords,
    anchor,
  };
}

export function bounds(p: Float32Array) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const k = i % 3;
    min[k] = Math.min(min[k], p[i]);
    max[k] = Math.max(max[k], p[i]);
  }
  return { min, max, size: max.map((v, k) => v - min[k]) };
}
export function garmentPanels(panels: Panel[]) {
  if (panels.length < 2) return panels;
  const boxes = panels.map((p) => bounds(p.points));
  const retained = panels.filter((_, i) => {
    const { size, min, max } = boxes[i];
    // Large thin drafting boards and swatches set aside on the floor can
    // dominate placement. Only discard them alongside real dressed geometry.
    if (panels[i].active === false) return false;
    if (size[0] > 1.55 && size[1] > 1.55 && size[2] < 0.02) return false;
    if ((min[0] > 0.8 || max[0] < -0.8) && size[1] < 0.055 && max[1] < 0.1) return false;
    return true;
  });
  return retained.some((p) => bounds(p.points).size[1] > 0.24) ? retained : panels;
}

// Two half-annuli with rectangular waistbands. Recover the cutting radii
// and gather ratio from 2D coordinates alone. No saved XYZ values are used.
function wrapCircleSkirt(panels: Panel[]) {
  if (panels.length !== 4) return;
  const shapes = panels
    .map(({ rest }, index) => {
      let left = Infinity,
        right = -Infinity,
        low = Infinity,
        high = -Infinity;
      for (let j = 0; j < rest.length; j += 2) {
        left = Math.min(left, rest[j]);
        right = Math.max(right, rest[j]);
        low = Math.min(low, rest[j + 1]);
        high = Math.max(high, rest[j + 1]);
      }
      return { index, width: right - left, height: high - low, left, low, high, rest };
    })
    .sort((a, b) => a.height - b.height);
  const bands = shapes.slice(0, 2),
    skirts = shapes.slice(2);
  if (
    bands.some((b) => b.height < 0.01 || b.height > 0.1) ||
    skirts.some((s) => s.width < 0.45 || Math.abs(s.width / 2 - s.height) > 0.012)
  )
    return;
  const waist = bands[0].width + bands[1].width;
  if (waist < 0.48 || waist > 1.4) return;
  const arcs = skirts.map((s) => {
    const cx = s.left + 0.5 * s.width;
    function limits(cy: number) {
      let min = Infinity,
        max = 0;
      for (let i = 0; i < s.rest.length; i += 2) {
        const d = Math.hypot(s.rest[i] - cx, s.rest[i + 1] - cy);
        min = Math.min(min, d);
        max = Math.max(max, d);
      }
      return { cx, cy, min, max, sign: cy === s.low ? 1 : -1, index: s.index };
    }
    const lo = limits(s.low),
      hi = limits(s.high);
    return lo.max < hi.max ? lo : hi;
  });
  if (
    arcs.some(
      (a) => a.min < 0.06 || a.max - a.min < 0.13 || Math.abs(a.max - skirts[0].height) > 0.018,
    )
  )
    return;
  const inner = (arcs[0].min + arcs[1].min) / 2,
    outer = (arcs[0].max + arcs[1].max) / 2;
  const bandHeight = (bands[0].height + bands[1].height) / 2;
  const folds = 20,
    n = folds * 8,
    rows = Math.min(22, Math.ceil((outer - inner) / 0.019));
  const points: number[] = [],
    patternVertices: number[][] = [],
    uv: number[] = [],
    faces: number[] = [];
  for (let j = -2; j <= rows; j++) {
    const u = Math.max(0, j / rows),
      cutRadius = inner + (outer - inner) * u;
    const base = waist / (2 * Math.PI) + 0.016 + 0.116 * u;
    const excess = Math.sqrt(Math.max(0, cutRadius ** 2 - base ** 2));
    const amplitude = Math.min(0.046, (1.44 * excess) / folds) * Math.min(1, Math.max(0, j / 3));
    for (let i = 0; i < n; i++) {
      const theta = (i * 2 * Math.PI) / n,
        side = i < n / 2 ? 0 : 1,
        t = (i % (n / 2)) / (n / 2);
      const r = base + amplitude * Math.cos(folds * theta);
      points.push(
        1.1 * r * Math.cos(theta),
        j < 0 ? (-bandHeight * (j + 2)) / 2 : -bandHeight - (cutRadius - inner) * 0.89,
        -0.9 * r * Math.sin(theta),
      );
      uv.push(i / n, u);
      const coords: number[] = [];
      const record = (k: number, f: number) => {
        const arc = arcs[k],
          band = bands[k];
        if (j <= 0)
          coords.push(band.index, band.left + f * band.width, band.low - (j * band.height) / 2);
        if (j >= 0)
          coords.push(
            arc.index,
            arc.cx + cutRadius * Math.cos(Math.PI * f),
            arc.cy + arc.sign * cutRadius * Math.sin(Math.PI * f),
          );
      };
      record(side, t);
      if (t === 0) record(1 - side, 1);
      patternVertices.push(coords);
      if (j > -2) {
        const a = (j + 1) * n + i,
          b = (j + 1) * n + ((i + 1) % n);
        faces.push(a, a + n, b, b, a + n, b + n);
      }
    }
  }
  return {
    points: Float32Array.from(points),
    triangles: Uint32Array.from(faces),
    patternVertices,
    uv: Float32Array.from(uv),
    anchor: 'waist',
  };
}
