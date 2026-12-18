import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { defaults, wear } from '../src/model.ts';
import { changeSlot, outfitPieces, suggestSlot } from '../src/cloth/outfit.ts';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { arrangeGarment } from '../src/cloth/arrange.ts';
import { dressForm } from '../src/cloth/avatar.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';

async function read(name) {
  const garment = await importGarment([
    new File([fs.readFileSync('public/wardrobe/' + name + '.obj')], name + '.obj'),
  ]);
  return { garment, placement: garment.placement };
}

test('imported pieces replace just one selection and removal restores the wardrobe', async () => {
  const model = wear(wear(defaults, 'tee'), 'skirt');
  const top = await read('sweater'),
    bottom = await read('slacks'),
    dress = await read('dress');
  assert.equal(suggestSlot(top.garment), 'upper');
  assert.equal(suggestSlot(bottom.garment), 'lower');
  assert.equal(suggestSlot(dress.garment), 'full');
  const upper = changeSlot({}, 'upper', top);
  const both = changeSlot(upper, 'lower', bottom);
  const labels = (files) => outfitPieces(model, files).map((x) => x.file?.garment.name ?? x.style);
  assert.deepEqual(labels(upper), ['sweater.obj', 'skirt']);
  assert.deepEqual(labels(both), ['sweater.obj', 'slacks.obj']);
  assert.deepEqual(labels(changeSlot(both, 'upper')), ['tee', 'slacks.obj']);
  assert.deepEqual(labels(changeSlot(both, 'lower')), ['sweater.obj', 'skirt']);
  assert.deepEqual(labels(changeSlot(upper, 'upper')), ['tee', 'skirt']);
  assert.deepEqual(labels(changeSlot(both, 'full', dress)), ['dress.obj']);
  for (const f of [top, bottom, dress]) f.garment.dispose();
});
test('two separately imported OBJ garments share one simulation with layer contact', async () => {
  const { scene } = await new GLTFLoader().parseAsync(
    new Uint8Array(fs.readFileSync('public/models/female.glb')).buffer,
    '',
  );
  const root = new T.Group();
  root.rotation.y = -0.15;
  const person = dressForm(scene, defaults, root);
  const body = { points: person.points, faces: person.faces, height: 1.7, yaw: root.rotation.y };
  const files = { upper: await read('sweater'), lower: await read('slacks') };
  const meshes = [];
  for (const { slot, file } of outfitPieces(defaults, files)) {
    const { garment, placement } = file;
    const { placement: p } = await arrangeGarment(
      garment,
      placement,
      body,
      slot === 'upper' ? 'shoulders' : 'waist',
    );
    garment.group.position.set(p.x, (p.y * 175) / 170, p.z);
    garment.group.scale.y = 175 / 170;
    root.add(garment.group);
    meshes.push(...garment.group.children);
  }
  root.updateMatrixWorld(true);
  const binding = new ClothBinding(
    meshes,
    { ...defaultSimulation, fine: true, selfCollision: true },
    files.upper.garment.group.children.length,
  );
  binding.attach(person.body, 1.7);
  const s = binding.solver;
  s.surface = new SkinContact(s, person.points.slice(), person.faces);
  for (let i = 0; i < 4; i++) binding.update(1 / 60, [], 'fabric');
  assert.equal(s.surface.intersections, 0);
  assert.equal(s.layers.crossings(false), 0);
  binding.dispose();
  files.upper.garment.dispose();
  files.lower.garment.dispose();
});
