// Time the CPU part of a live GPU step without driver or presentation time.
// Use the same settled mesh on every iteration to compare collision changes.
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { defaults, fabricFor } from '../src/model.ts';
import { grade, parsePattern } from '../src/cloth/wardrobe.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { motionAt } from '../src/cloth/motion.ts';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { arrangeGarment, suggestAnchor } from '../src/cloth/arrange.ts';
const { dressForm } = await import('../src/cloth/avatar.ts');
const { scene } = await new GLTFLoader().parseAsync(
  new Uint8Array(fs.readFileSync('public/models/male.glb')).buffer,
  '',
);
for (const name of ['dress', 'skirt', 'outfit', 'fine']) {
  const root = new T.Group();
  root.rotation.y = -0.15;
  const model = { ...defaults, bodyType: 'male' };
  const person = dressForm(scene, model, root);
  const meshes = [];
  for (const style of name === 'dress'
    ? []
    : name === 'skirt'
      ? ['sweater']
      : ['sweater', 'slacks']) {
    const geo = grade(parsePattern(fs.readFileSync('public/wardrobe/' + style + '.obj', 'utf8')), {
      ...model,
      garment: style,
    });
    const mesh = new T.Mesh(geo);
    mesh.name = style;
    root.add(mesh);
    meshes.push(mesh);
  }
  if (name === 'dress' || name === 'skirt') {
    const path = name === 'dress' ? 'public/wardrobe/flat-dress.obj' : 'public/clo/flat-skirt.obj';
    const g = await importGarment([new File([fs.readFileSync(path)], path.split('/').pop())]);
    const { placement: p } = await arrangeGarment(
      g,
      g.placement,
      { points: person.points, faces: person.faces, height: 1.7, yaw: root.rotation.y },
      suggestAnchor(g),
    );
    g.group.position.set(p.x, (p.y * 175) / 170, p.z);
    g.group.scale.y = 175 / 170;
    g.group.rotation.y = (p.yaw * Math.PI) / 180;
    root.add(g.group);
    meshes.push(...g.group.children);
  }
  root.updateMatrixWorld(true);
  const binding = new ClothBinding(
    meshes,
    {
      ...defaultSimulation,
      substeps: 2,
      selfCollision: true,
      fine: name === 'fine',
      fabric: fabricFor('sweater'),
      bottomFabric: 'wool',
    },
    name === 'dress' ? -1 : 1,
  );
  binding.attach(person.body, 1.7);
  const s = binding.solver;
  const skin = (s.surface = new SkinContact(s, person.points.slice(), person.faces));
  binding.update(1 / 60, [], 'fabric');
  const times = {};
  function time(o, method, label = method) {
    if (!o) return;
    const fn = o[method];
    o[method] = function (...args) {
      const t = performance.now();
      const result = fn.apply(this, args);
      times[label] = (times[label] ?? 0) + performance.now() - t;
      return result;
    };
  }
  for (const key of ['move', 'prepare', 'crossings', 'finish']) time(skin, key);
  time(s.layers, 'project', 'layerProject');
  time(s.layers, 'crossings', 'layerCross');
  time(s.folds, 'solve', 'folds');
  time(s.bending, 'solve', 'bend');
  time(person, 'pose');
  const base = s.positions.slice(),
    old = s.previous.slice();
  const count = 32;
  let total = 0;
  for (let i = -8; i < count; i++) {
    if (i === 0) for (const k of Object.keys(times)) times[k] = 0;
    s.positions.set(base);
    s.previous.set(old);
    const t = performance.now();
    const pose = motionAt('walk', (i + 8) / 60);
    skin.move(person.pose(pose.map((x) => x * 0.03)));
    s.finishGPU(binding.anchors);
    if (i >= 0) total += performance.now() - t;
  }
  console.log(
    name,
    s.pins.length,
    JSON.stringify(
      Object.fromEntries(
        Object.entries({ ...times, total }).map(([k, v]) => [k, +(v / count).toFixed(2)]),
      ),
    ),
  );
  binding.dispose();
}
