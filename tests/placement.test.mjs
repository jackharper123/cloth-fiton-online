import { drapeBatch, referenceDrape, verifyDrape } from '../src/cloth/drapeGPU.ts';
import { extractGarmentPack } from '../src/cloth/clo.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { arrangeGarment, suggestAnchor, importSize } from '../src/cloth/arrange.ts';
import { scoreCPU } from '../src/cloth/placementField.ts';
import { importGarment, unitScales } from '../src/cloth/garmentImport.ts';
import { dressForm } from '../src/cloth/avatar.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { defaults } from '../src/model.ts';
const templates = {};
for (const type of ['female', 'male']) {
  const bytes = fs.readFileSync('public/models/' + type + '.glb');
  templates[type] = (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene;
}
function avatar(type = 'female', height = 170) {
  const root = new T.Group();
  root.rotation.y = -0.15;
  const person = dressForm(
    templates[type],
    { ...defaults, bodyType: type, measurements: { ...defaults.measurements, height } },
    root,
  );
  return {
    root,
    person,
    body: {
      points: person.points.slice(),
      faces: person.faces,
      height: height / 100,
      yaw: root.rotation.y,
    },
  };
}
const read = async (name) =>
  name.endsWith('.zpac')
    ? importGarment([
        new File(
          [extractGarmentPack(fs.readFileSync(name.replace('.zpac', '.zprj')))],
          name.split('/').pop(),
        ),
      ])
    : importGarment([new File([fs.readFileSync(name)], name.split('/').pop())]);

test('placement preserves scale, facing and rest shape across displaced export units', async () => {
  const { body } = avatar();
  const obj = fs.readFileSync('public/wardrobe/dress.obj', 'utf8');
  let baseline;
  for (const unit of ['m', 'cm', 'mm']) {
    const source = obj.replace(/^v (.*)$/gm, (_, line) => {
      const [x, y, z] = line.trim().split(/\s+/).map(Number);
      return 'v ' + [z + 0.42, y - 0.9, -x + 0.55].map((v) => v / unitScales[unit]).join(' ');
    });
    const garment = await importGarment([new File([source], 'translated.obj')]);
    const original = garment.sourcePoints.slice();
    const placement = { ...garment.placement, yaw: -90, scale: 1.02 };
    assert.equal(placement.unit, unit);
    const result = await arrangeGarment(garment, placement, body, 'shoulders');
    assert.deepEqual(garment.sourcePoints, original);
    assert.equal(result.placement.yaw, -90);
    assert.equal(result.placement.scale, 1.02);
    assert.deepEqual(importSize(garment, result.placement), importSize(garment, placement));
    assert.ok(Math.abs(result.placement.x - 0.55 * 1.02) < 0.04);
    assert.ok(Math.abs(result.placement.z + 0.42 * 1.02) < 0.06);
    baseline ??= result.placement;
    for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(baseline[k] - result.placement[k]) < 0.01);
    garment.dispose();
  }
});
test('device errors and invalid readback fall back to reference placement', async () => {
  const garment = await read('public/wardrobe/dress.obj');
  const { body } = avatar();
  const run = (compute) => arrangeGarment(garment, garment.placement, body, 'shoulders', compute);
  const reference = await run(async (job) => scoreCPU(job));
  assert.equal(reference.candidates, 847);
  for (const compute of [
    () => Promise.reject(Error('device lost')),
    async () => new Uint32Array(847).fill(0xffffffff),
    async () => new Uint32Array(0),
  ]) {
    const result = await run(compute);
    assert.equal(result.backend, 'CPU');
    assert.ok(result.fallback);
    assert.deepEqual(result.placement, reference.placement);
  }
  const shorter = await arrangeGarment(
    garment,
    garment.placement,
    avatar('female', 155).body,
    'shoulders',
  );
  assert.ok(shorter.placement.y < reference.placement.y - 0.06);
  garment.dispose();
});
test('flat pattern pieces require manual handling', async () => {
  const g = await importGarment([new File(['v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'], 'flat.obj')]);
  await assert.rejects(
    arrangeGarment(g, g.placement, avatar().body, 'shoulders'),
    /upright, draped/,
  );
  g.dispose();
});
for (const [file, anchor] of [
  ['public/wardrobe/dress.obj', 'shoulders'],
  ['public/wardrobe/camisole.obj', 'shoulders'],
  ['tests/fixtures/cloth-test-dress.glb', 'bust'],
  ['public/wardrobe/skirt.obj', 'waist'],
  ['public/wardrobe/slacks.obj', 'waist'],
  ['public/clo/competition_swimsuit.zpac', 'shoulders'],
  ['public/clo/japanese_school_uniform.zpac', 'shoulders'],
  ['public/clo/competition_swimsuit.zprj', 'shoulders'],
  ['public/clo/japanese_school_uniform.zprj', 'shoulders'],
])
  for (const type of ['female', 'male']) {
    test(type + ' arranges and settles ' + file, async () => {
      const { root, person, body } = avatar(type);
      const garment = await read(file);
      assert.equal(suggestAnchor(garment), anchor);
      const { placement: p } = await arrangeGarment(garment, garment.placement, body, anchor);
      const group = garment.group;
      const factor = unitScales[p.unit] * p.scale;
      group.scale.set(factor, (factor * 175) / 170, factor);
      group.position.set(p.x, (p.y * 175) / 170, p.z);
      group.rotation.y = (p.yaw * Math.PI) / 180;
      root.add(group);
      root.updateMatrixWorld(true);
      const binding = new ClothBinding(group.children, {
        ...defaultSimulation,
        fine: file.endsWith('.zpac'),
        selfCollision: file.endsWith('.zpac'),
        fabric: garment.nativePanels ? 'knit' : 'cotton',
      });
      binding.attach(person.body, body.height);
      const s = binding.solver;
      if (file.endsWith('.zpac')) assert.ok(s.patterned.size > 500);
      s.surface = new SkinContact(s, person.points.slice(), person.faces);
      for (let j = 0; j < 5; j++) binding.update(1 / 60, [], 'fabric');
      if (file.endsWith('.zpac')) {
        const batch = drapeBatch(s),
          gpuRef = referenceDrape(batch);
        const { positions } = verifyDrape(batch, gpuRef);
        s.positions.set(positions);
        s.surface.finish();
        s.previous.set(s.positions);
        let retries = 0;
        for (let frame = 0; frame < 36; frame++) {
          const previous = s.positions.slice();
          binding.update(1 / 60, [], 'fabric', () => {
            if (s.surface.intersections) {
              retries++;
              s.surface.retry(previous);
            }
          });
          assert.equal(s.surface.intersections, 0, 'frame ' + frame);
          assert.ok(s.positions.every(Number.isFinite));
        }
        console.log(file, type, 'retries', retries, 'mean strain', s.stats().meanStrain.toFixed(4));
      }
      assert.equal(s.surface.intersections, 0);
      assert.ok(s.stats().meanStrain < 0.18);
      for (const mesh of group.children) {
        const displayed = mesh.geometry.clone();
        displayed.boundsTree = new MeshBVH(displayed);
        assert.equal(s.surface.skin.intersectsGeometry(displayed, mesh.matrixWorld), false);
        displayed.dispose();
      }
      binding.dispose();
      garment.dispose();
    });
  }
