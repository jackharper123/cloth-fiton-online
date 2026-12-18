// Build size M from HM08 fitting weights once. Runtime measurements must not
// stretch the rest pattern to match the wearer.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as T from 'three';
const forms = [];
for (const name of ['female', 'male']) {
  const glb = fs.readFileSync('public/models/' + name + '.glb');
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '');
  scene.traverse((m) => {
    if (m.isSkinnedMesh) forms.push(m.geometry.attributes.position);
  });
}
const sm = T.MathUtils.smoothstep;
function create(id, pack, dir, digest, texture) {
  const data = fs.readFileSync('.cache/' + pack + '01.zip');
  if (createHash('sha256').update(data).digest('hex') !== digest)
    throw Error('Unexpected asset version');
  const files = unzipSync(data, { filter: (e) => e.name.startsWith('clothes/toigo_' + dir + '/') });
  const get = (ext) => files[Object.keys(files).find((k) => k.endsWith(ext))];
  const read = (ext) => new TextDecoder().decode(get(ext));
  const lines = read('.obj').split(/\r?\n/);
  // Restore the single missing chest quad. The trousers have a folded fly
  // tab sharing an edge with two other faces and a small opening behind it.
  // Remove the extra tab and sew the opening before building the rest mesh.
  if (id === 'sweater') {
    lines.push('f 936/94 935/1528 1011/478 40/473');
  } else {
    const tab = lines.findIndex((l) => l.trim() === 'f 497/572 483/573 533/574 538/575');
    if (tab < 0) throw Error('Missing fly tab');
    lines[tab] = 'f 483/507 533/1581 625/508';
  }
  const input = lines
    .filter((l) => l.startsWith('v '))
    .map((l) =>
      l
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((a) => Number(a) / 10),
    );
  const weights = read('.mhclo').split('verts 0')[1].trim().split(/\r?\n/);
  const neighbors = input.map(() => new Set());
  for (const line of lines.filter((l) => l.startsWith('f '))) {
    const f = line
      .trim()
      .split(/\s+/)
      .slice(1)
      .map((v) => parseInt(v) - 1);
    f.forEach((i, j) => {
      let k = f[(j + 1) % f.length];
      neighbors[i].add(k);
      neighbors[k].add(i);
    });
  }
  const points = input.map(([x, y, z], i) => {
    const w = weights[i].trim().split(/\s+/).map(Number);
    const p = new T.Vector3();
    for (const form of forms)
      for (let j = 0; j < 3; j++)
        p.addScaledVector(new T.Vector3().fromBufferAttribute(form, w[j]), w[j + 3] / 2);
    let offset = new T.Vector3(...w.slice(6, 9)).multiplyScalar(0.105);
    const side = Math.sign(x),
      u = Math.abs(x);
    if (id === 'sweater') {
      // Rotate sleeve offsets into the straightened forearm frame.
      const t = sm(u, 0.29, 0.445);
      const q = new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0.12 * side, -0.12, 0.17).normalize(),
        new T.Vector3(0.16 * side, -0.192, 0.027).normalize(),
      );
      offset.lerp(offset.clone().applyQuaternion(q), t);
      p.add(offset);
      const torso = 1 - sm(u, 0.145, 0.205);
      const hem = 1 - sm(y, 0.155, 0.325);
      p.x *= 1 + torso * (0.04 + 0.12 * hem);
      p.z *= 1 + torso * (0.06 + 0.125 * hem);
      p.y -= 0.043 * hem * torso;
    } else {
      p.add(offset);
      // The source trousers have a tall waistband. Lower it beneath the knit.
      p.y -= 0.075 * sm(y, 0.005, 0.25);
      p.y += 0.018 * (1 - sm(y, -0.73, -0.49));
    }
    return p;
  });
  // Remove high frequency mapping errors while retaining the source seam loops.
  for (let n = 0; n < 3; n++) {
    const prev = points.map((p) => p.clone());
    points.forEach((p, i) => {
      const s = new T.Vector3();
      for (const j of neighbors[i]) s.add(prev[j]);
      if (neighbors[i].size) p.lerp(s.divideScalar(neighbors[i].size), 0.28);
    });
  }
  const out = [
    '# MargaretToigo CC0, reblocked for Cloth Fiton Online. See docs/GARMENTS.md',
    'o ' + id,
  ];
  for (const p of points)
    out.push(
      'v ' +
        p
          .toArray()
          .map((n) => n.toFixed(6))
          .join(' '),
    );
  out.push(...lines.filter((l) => /^(vt |f )/.test(l)));
  fs.writeFileSync('public/wardrobe/' + id + '.obj', out.join('\n') + '\n');
  fs.writeFileSync('public/wardrobe/' + id + '.png', get(texture));
  if (id === 'sweater')
    fs.writeFileSync('public/wardrobe/sweater-normal.png', get('shirt-knit-NORM.png'));
  console.log(id, new T.Box3().setFromPoints(points));
}
create(
  'sweater',
  'shirts',
  'fisherman_sweater',
  'a5a723b0e84a109bb190fcfeac7f1de4138d875da3e30fe5b3340eac9f38bcd3',
  'shirt-knit.png',
);
create(
  'slacks',
  'pants',
  'wool_pants',
  'e4e0ec60db34f279be291a83cfd7b342a7c5cf09bb7676682a5f39f4f6ac4ad9',
  'Pants_wool.png',
);
