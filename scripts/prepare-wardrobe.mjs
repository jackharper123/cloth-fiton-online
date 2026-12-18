// Run from the repository root with the two CC0 packs listed in docs/GARMENTS.md.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
const out = 'public/wardrobe/';
fs.mkdirSync(out, { recursive: true });
function readPack(file, hash, filter) {
  const bytes = fs.readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Unexpected asset pack version');
  return unzipSync(bytes, { filter: (e) => filter.test(e.name) });
}
const assets = {
  ...readPack(
    '.cache/dress.zip',
    'f49ba54a3c93acd3c3307cc5a96cfC65daf8abfed9212a7e580791d821c9e93a'.toLowerCase(),
    /\/toigo_(halter_dress_knee_length|camisole_dress_with_full_skirt)\//,
  ),
  ...readPack(
    '.cache/mh-cc0.zip',
    'b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107',
    /\/(male_casualsuit0[36]|female_casualsuit0[12]|female_elegantsuit01)\//,
  ),
};
const clamp = (x) => Math.min(1, Math.max(0, x));
function garment(id, folder, obj, texture, count) {
  const asset = (name) => assets['clothes/' + folder + '/' + name];
  const lines = new TextDecoder().decode(asset(obj + '.obj')).split(/\r?\n/);
  const vertices = [],
    uv = [],
    faces = [];
  for (const line of lines) {
    const [type, ...fields] = line.trim().split(/\s+/);
    if (type === 'v') vertices.push(fields.map((v) => Number(v) / 10));
    if (type === 'vt') uv.push(fields.slice(0, 2));
    if (type === 'f')
      faces.push(
        fields.map((p) =>
          p
            .split('/')
            .slice(0, 2)
            .map((v) => Number(v) - 1),
        ),
      );
  }
  // Split the original outfits along connectivity, retaining authored UV indices.
  const edges = vertices.map(() => []);
  for (const face of faces) for (const [a] of face) for (const [b] of face) edges[a].push(b);
  const seen = new Set(),
    selection = new Map();
  for (const start of vertices.keys()) {
    if (seen.has(start)) continue;
    const component = new Set([start]);
    for (const i of component) {
      seen.add(i);
      for (const n of edges[i]) component.add(n);
    }
    if (component.size === count) for (const i of component) selection.set(i, selection.size + 1);
  }
  if (selection.size !== count) throw Error('Unexpected component for ' + id);
  // Turned-back cuffs have a second fabric wall. Keep the exterior up
  // to the fold and arrange the authored quad rings around the forearm.
  const sleeve = new Map();
  if (id === 'shirt') {
    const links = vertices.map(() => new Map());
    for (const f of faces)
      for (let j = 0; j < f.length; j++) {
        const a = f[j][0],
          b = f[(j + 1) % f.length][0];
        for (const [x, y] of [
          [a, b],
          [b, a],
        ])
          links[x].set(y, (links[x].get(y) || 0) + 1);
      }
    for (const side of [-1, 1]) {
      let ring = new Set(
        [...selection.keys()].filter(
          (i) => vertices[i][0] * side > 0.3 && [...links[i].values()].includes(1),
        ),
      );
      const visited = new Set();
      for (let layer = 0; layer <= 18; layer++) {
        const next = new Set();
        const centre = [0, 1, 2].map(
          (j) => [...ring].reduce((s, i) => s + vertices[i][j], 0) / ring.size,
        );
        for (const i of ring) {
          visited.add(i);
          if (layer < 5) selection.delete(i);
          else {
            const [x, y, z] = vertices[i],
              u = side * centre[0];
            const r = clamp((u - 0.23) / 0.27);
            const cx = u + 0.003,
              cy = 1.552 - cx - 0.055 * r,
              cz = -0.034 + 0.028 * r * r;
            const delta = (side * (x - centre[0]) + y - centre[1]) * 0.56;
            const depth =
              (z - centre[2]) * 1.13 + (side * (x - centre[0]) - y + centre[1]) * 0.38 * r;
            sleeve.set(i, [side * (cx + delta), cy + delta, cz + depth]);
          }
        }
        for (const i of ring) for (const v of links[i].keys()) if (!visited.has(v)) next.add(v);
        ring = next;
      }
    }
    let index = 0;
    for (const i of selection.keys()) selection.set(i, ++index);
  }
  const result = ['# CC0, see docs/GARMENTS.md', 'o ' + id];
  for (const i of selection.keys()) {
    const [x, y, z] = vertices[i];
    // Align the source pelvis, shoulder, neck, wrists and ankle lines to a 1.75 m A-pose.
    // Grading is applied separately at runtime. No avatar morph enters the rest mesh.
    let p;
    if (id === 'shirt') {
      const u = Math.abs(x),
        w = clamp((u - 0.155) / 0.075) * clamp((y - 0.16) / 0.14);
      const reach = clamp(((u + 0.735 - y) / 2 - 0.3) / 0.245);
      const forearm = reach * reach * (3 - 2 * reach);
      const sleeveZ = (z - 0.022 - 0.17 * forearm) * 1.17 - 0.032 + 0.034 * forearm;
      p = [
        x * 1.035,
        0.83 + y * 0.982,
        w * sleeveZ + (1 - w) * ((z - 0.042) * 1.08 + 0.014 - 0.04 * clamp((y - 0.25) / 0.36)),
      ];
      if (sleeve.has(i)) p = sleeve.get(i);
    } else if (id === 'mensjeans') {
      const lower = clamp((-y + 0.01) / 0.58),
        cuff = clamp((-y - 0.4) / 0.33);
      const axis = 0.096 + 0.104 * lower;
      p = [
        Math.sign(x) * ((Math.abs(x) - axis) * 1.15 + 0.097 + 0.019 * lower + 0.02 * cuff),
        0.86 +
          y * 1.02 -
          0.062 * clamp(1 - Math.abs(y + 0.022) / 0.21) * clamp(1 - Math.abs(x) / 0.11),
        (z - 0.03 - 0.02 * Math.sin(Math.PI * clamp(-y / 0.7))) * 1.13 - 0.017 * lower,
      ];
    } else if (id === 'skirt') {
      p = [x * 1.105, 0.935 + y * 1.12, (z - 0.03) * 1.21];
    } else if (id === 'trousers' || id === 'shorts') {
      const lower = clamp((-y - 0.03) / 0.48),
        cuff = clamp((-y - 0.4) / 0.33);
      const legCenter = 0.097 + 0.07 * lower;
      const width = 1.13 + 0.2 * lower;
      p = [
        Math.sign(x) * ((Math.abs(x) - legCenter) * width + (0.095 + 0.02 * lower + 0.02 * cuff)),
        0.919 + y * 1.115,
        (z - 0.032 - 0.026 * Math.sin(Math.PI * clamp(-y / 0.7))) * 1.15 - 0.015 * lower,
      ];
    } else if (id === 'tee') {
      const u = Math.abs(x + 0.006),
        w = clamp((u - 0.143) / 0.074) * clamp((y - 0.29) / 0.12);
      const reach = u * 1.07 - 0.16,
        lift = 0.839 + y * 0.985 - 1.42;
      p = [
        Math.sign(x) * (u * 1.07 + w * (-0.014 * reach + 0.166 * lift)),
        1.42 + lift + w * (-0.166 * reach - 0.014 * lift),
        (z - 0.04) * (1.12 + w * 0.23) + 0.017 - 0.041 * clamp((y - 0.25) / 0.36),
      ];
    } else {
      const top = clamp((y - 0.13) / 0.37);
      const neck = clamp((y - 0.36) / 0.17);
      const flare = clamp((-y + 0.04) / 0.35);
      p = [
        x * (1.125 + 0.095 * flare - 0.075 * neck),
        0.917 + y * 1.1,
        (z - 0.032 - 0.023 * top + 0.035 * neck) * 1.14 +
          0.012 -
          0.04 * top -
          0.008 * neck -
          (id === 'dress' ? 0.026 * clamp((y - 0.49) / 0.05) : 0),
      ];
    }
    result.push('v ' + p.map((v) => v.toFixed(6)).join(' '));
  }
  for (const coords of uv) result.push('vt ' + coords.join(' '));
  for (const f of faces)
    if (f.every(([a]) => selection.has(a)))
      result.push('f ' + f.map(([a, b]) => selection.get(a) + '/' + (b + 1)).join(' '));
  fs.writeFileSync(out + id + '.obj', result.join('\n') + '\n');
  fs.writeFileSync(out + id + '.png', asset(texture));
  if (asset(obj + '_normal.png'))
    fs.writeFileSync(out + id + '-normal.png', asset(obj + '_normal.png'));
}
garment('dress', 'toigo_halter_dress_knee_length', 'dress_knee_halter', 'DressCloth3UV.png', 2031);
garment(
  'camisole',
  'toigo_camisole_dress_with_full_skirt',
  'dress_camisole_full_skirt',
  'CamisoleDressUV.png',
  5504,
);
garment('tee', 'male_casualsuit06', 'male_casualsuit06', 'male_casualsuit06_diffuse.png', 2822);
garment(
  'trousers',
  'female_casualsuit01',
  'female_casualsuit01',
  'female_casualsuit01_diffuse.png',
  886,
);

garment('shirt', 'male_casualsuit03', 'male_casualsuit03', 'male_casualsuit03_diffuse.png', 1613);
garment(
  'mensjeans',
  'male_casualsuit03',
  'male_casualsuit03',
  'male_casualsuit03_diffuse.png',
  886,
);
garment(
  'skirt',
  'female_elegantsuit01',
  'female_elegantsuit01',
  'female_elegantsuit01_diffuse.png',
  395,
);
garment(
  'shorts',
  'female_casualsuit02',
  'female_casualsuit02',
  'female_casualsuit02_diffuse.png',
  1320,
);
