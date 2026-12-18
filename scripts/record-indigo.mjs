// Export real solver samples for the 30 fps video, independent of browser speed.
import { approachMotion } from '../src/cloth/motion.ts';
import { WaistBand, Cuff } from '../src/cloth/material.ts';
import * as T from 'three';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressForm } from '../src/cloth/avatar.ts';
import { grade, parsePattern } from '../src/cloth/wardrobe.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { defaults } from '../src/model.ts';
const dir = '.cache/indigo/';
fs.mkdirSync(dir, { recursive: true });
const data = fs.readFileSync('public/models/female.glb');
const template = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '');
const root = new T.Group();
root.rotation.y = -0.15;
const model = { ...defaults, garment: 'sweater', outfit: true };
const person = dressForm(template.scene, model, root, true);
const clothes = ['sweater', 'slacks'].map((garment) => {
  const pattern = parsePattern(fs.readFileSync('public/wardrobe/' + garment + '.obj', 'utf8'));
  const mesh = new T.Mesh(grade(pattern, { ...model, garment }));
  mesh.name = garment;
  root.add(mesh);
  return mesh;
});
const binding = new ClothBinding(clothes, {
  ...defaultSimulation,
  fabric: 'knit',
  bottomFabric: 'wool',
  fine: true,
  selfCollision: true,
});
binding.attach(person.body, model.measurements.height / 100);
const s = binding.solver;
const skin = (s.surface = new SkinContact(s, person.points.slice(), person.faces));
skin.regions = person.regions;
s.waist = new WaistBand(s.rest, model.measurements.height / 100);
s.cuffs = person.arms.map((arm) => new Cuff(s.positions, arm));
const frame = new Float32Array(16);
const triangles = [[], []];
for (let i = 0; i < s.topology.triangles.length; i += 3) {
  const tri = s.topology.triangles.slice(i, i + 3);
  const bottom = tri[0] >= s.split;
  triangles[+bottom].push(...Array.from(tri, (v) => (bottom ? v - s.split : v)));
}
fs.writeFileSync(
  dir + 'topology.json',
  JSON.stringify({
    faces: [Array.from(person.faces), ...triangles],
    counts: [person.points.length / 3, s.split, s.positions.length / 3 - s.split],
  }),
);
for (let i = -14; i < 360; i++) {
  const pose = i < 42 ? 'stand' : i < 157 ? 'walk' : i < 244 ? 'run' : i < 302 ? 'flex' : 'stand';
  skin.move(person.pose(approachMotion(frame, pose, i / 60, 1 / 60)));
  binding.update(1 / 60, [], 'fabric');
  if (skin.intersections) throw Error('Collision at frame ' + i);
  if (i >= 0 && i % 2 === 0) {
    fs.writeFileSync(
      dir + i / 2 + '.bin',
      Buffer.concat([Buffer.from(person.points.buffer), Buffer.from(s.positions.buffer)]),
    );
    if (i % 30 === 0) console.log('Verified step', i, pose);
  }
}
binding.dispose();
