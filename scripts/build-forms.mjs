// CC0 MakeHuman HM08, default weight map and adult macro targets.
// Bake an A pose in metres. Skeleton rest axes are aligned with the fitting room.
import fs from 'node:fs';
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const read = (name) => fs.readFileSync('.cache/' + name, 'utf8');
const obj = read('base.obj').split(/\r?\n/);
const { weights } = JSON.parse(read('weights.json'));
const rig = JSON.parse(read('rig.json'));
const faces = [];
let body = false;
for (const s of obj) {
  if (s.startsWith('g ')) body = s === 'g body';
  if (body && s.startsWith('f ')) {
    const a = s
      .trim()
      .split(/\s+/)
      .slice(1)
      .map((t) => parseInt(t) - 1);
    for (let j = 2; j < a.length; j++) faces.push(a[0], a[j - 1], a[j]);
  }
}
const count = Math.max(...faces) + 1;
const vector = (...a) => new T.Vector3(...a);
for (const type of ['female', 'male']) {
  const female = type === 'female';
  const points = obj
    .filter((x) => x.startsWith('v '))
    .map((x) => vector(...x.split(/\s+/).slice(1).map(Number)));
  for (const s of read(type + '.target').split(/\r?\n/)) {
    if (!/^\d/.test(s)) continue;
    const [i, x, y, z] = s.split(/\s+/).map(Number);
    points[i].add(vector(x, y, z));
  }
  const box = new T.Box3().setFromPoints(points.slice(0, count));
  for (const p of points) {
    p.y -= box.min.y;
    p.multiplyScalar(1.75 / (box.max.y - box.min.y));
  }
  const joint = (name) => {
    const ids = rig.joints[rig.bones[name].head];
    return ids.reduce((a, i) => a.add(points[i]), vector()).divideScalar(ids.length);
  };
  const pos = {
    Hips: vector(0, 0.91, 0),
    Spine: vector(0, 1, 0),
    Spine2: vector(0, 1.24, 0),
    Head: vector(0, 1.5, 0),
  };
  const parents = { Spine: 'Hips', Spine2: 'Spine', Head: 'Spine2' };
  const transforms = {};
  const smooth = T.MathUtils.smoothstep;
  const torso = (p) => {
    const y = p.y;
    const shift = female
      ? 0.024 + 0.036 * Math.exp(-(((y - 1.1) / 0.24) ** 2))
      : 0.014 + 0.028 * Math.exp(-(((y - 1.1) / 0.22) ** 2));
    const width =
      1 - (female ? 0.065 : 0.032) * smooth(y, 0.73, 0.86) * (1 - smooth(y, 1.32, 1.45));
    return vector(
      p.x * width,
      y,
      (p.z - shift) * (1 - 0.075 * smooth(y, 0.72, 0.93) * (1 - smooth(y, 1.32, 1.47))),
    );
  };
  const segment = (name, parent, from, to, start, end, width = 1) => {
    pos[name] = start;
    parents[name] = parent;
    const a = to.clone().sub(from),
      b = end.clone().sub(start);
    const q = new T.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
    transforms[name] = (p) => {
      const t = p.clone().sub(from).dot(a) / a.lengthSq();
      return p
        .clone()
        .sub(from)
        .addScaledVector(a, -t)
        .applyQuaternion(q)
        .multiplyScalar(width)
        .add(start)
        .addScaledVector(b, t);
    };
  };
  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1,
      suffix = sign === 1 ? '.L' : '.R';
    const ball = joint('upperleg01' + suffix),
      knee = joint('lowerleg01' + suffix),
      ankle = joint('foot' + suffix);
    const hip = vector(sign * 0.096, 0.91, 0),
      patella = vector(sign * 0.109, 0.491, 0.014),
      foot = vector(sign * 0.135, 0.075, -0.032);
    segment(side + 'UpLeg', 'Hips', ball, knee, hip, patella, 0.94);
    segment(side + 'Leg', side + 'UpLeg', knee, ankle, patella, foot, 0.94);
    pos[side + 'Foot'] = foot;
    parents[side + 'Foot'] = side + 'Leg';
    transforms[side + 'Foot'] = (p) =>
      vector((p.x - ankle.x) * 0.96 + foot.x, p.y, p.z - ankle.z + foot.z);
    const sh = joint('upperarm01' + suffix),
      el = joint('lowerarm01' + suffix),
      wr = joint('wrist' + suffix);
    const shoulder = vector(sign * (female ? 0.165 : 0.18), 1.409, -0.012),
      elbow = vector(sign * (female ? 0.311 : 0.326), 1.204, -0.013),
      wrist = vector(sign * (female ? 0.469 : 0.48), 1.012, female ? 0.024 : 0.003);
    segment(side + 'Arm', 'Spine2', sh, el, shoulder, elbow, 0.93);
    segment(side + 'ForeArm', side + 'Arm', el, wr, elbow, wrist, 0.92);
    pos[side + 'Hand'] = wrist;
    parents[side + 'Hand'] = side + 'ForeArm';
    transforms[side + 'Hand'] = transforms[side + 'ForeArm'];
  }
  const names = Object.keys(pos);
  const bones = names.map((name) => {
    const bone = new T.Bone();
    bone.name = 'mixamorig' + name;
    bone.position.copy(pos[name]);
    return bone;
  });
  for (const [i, name] of names.entries())
    if (parents[name]) {
      bones[i].position.sub(pos[parents[name]]);
      bones[names.indexOf(parents[name])].add(bones[i]);
    }
  const influences = Array.from({ length: count }, () => new Map());
  for (const [src, list] of Object.entries(weights)) {
    const side = src.endsWith('.L') ? 'Left' : 'Right';
    const target = /^upperarm/.test(src)
      ? side + 'Arm'
      : /^lowerarm/.test(src)
        ? side + 'ForeArm'
        : /^(wrist|finger|metacarpal)/.test(src)
          ? side + 'Hand'
          : /^upperleg/.test(src)
            ? side + 'UpLeg'
            : /^lowerleg/.test(src)
              ? side + 'Leg'
              : /^(toe|foot)/.test(src)
                ? side + 'Foot'
                : /^(pelvis|root|spine05)/.test(src)
                  ? 'Hips'
                  : /^spine0[34]/.test(src)
                    ? 'Spine'
                    : /^(clavicle|shoulder|spine|breast)/.test(src)
                      ? 'Spine2'
                      : 'Head';
    for (const [i, w] of list)
      if (i < count) influences[i].set(target, (influences[i].get(target) ?? 0) + w);
  }
  const coords = [],
    indices = [],
    values = [];
  for (let i = 0; i < count; i++) {
    const weights = [...influences[i]].sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (!weights.length) weights.push(['Hips', 1]);
    const sum = weights.reduce((a, b) => a + b[1], 0);
    const p = vector();
    for (let j = 0; j < 4; j++) {
      const [name, w] = weights[j] ?? ['Hips', 0];
      indices.push(names.indexOf(name));
      values.push(w / sum);
      if (w) p.addScaledVector((transforms[name] ?? torso)(points[i]), w / sum);
    }
    coords.push(...p.toArray());
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3));
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4));
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(values, 4));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  const mesh = new T.SkinnedMesh(geo, new T.MeshStandardMaterial({ color: 0x555555 }));
  mesh.name = type + 'Form';
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  const group = new T.Group();
  group.add(mesh);
  const data = await new GLTFExporter().parseAsync(group, { binary: true });
  fs.writeFileSync('public/models/' + type + '.glb', new Uint8Array(data));
  console.log(
    type,
    count,
    faces.length / 3,
    data.byteLength,
    new T.Box3().setFromObject(mesh, true),
  );
}
