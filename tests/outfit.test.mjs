import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressForm } from '../src/cloth/avatar.ts';
import { grade, parsePattern } from '../src/cloth/wardrobe.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import {
  defaults,
  wear,
  slotFor,
  restoreModel,
  tops,
  bottoms,
  dresses,
  fabricFor,
} from '../src/model.ts';
import { buildTopology } from '../src/cloth/topology.ts';
test('outfit changes, one-piece coverage and saved looks', () => {
  const a = wear(defaults, 'skirt');
  assert.equal(a.upper, 'sweater');
  const b = wear(a, 'tee');
  assert.equal(b.lower, 'skirt');
  assert.equal(b.garment, 'tee');
  assert.deepEqual(restoreModel(JSON.stringify(b)), b);
  for (const item of dresses) {
    const full = wear(b, item);
    assert.equal(slotFor(full.garment), 'full');
    assert.equal(restoreModel(JSON.stringify(full)).garment, item);
    assert.deepEqual(wear(full, 'tee'), b);
  }
  for (const id of ['none', 'shirt', 'shorts', 'invalid']) {
    const fixed = restoreModel(JSON.stringify({ garment: id, upper: 'skirt', lower: 'tee' }));
    assert.ok(tops.includes(fixed.garment));
    assert.ok(bottoms.includes(fixed.lower));
    if (id === 'shorts') assert.equal(fixed.lower, id);
    if (id === 'shirt') assert.equal(fixed.upper, id);
  }
});
test('a shared seam coordinate cannot weld the top and bottom together', () => {
  const t = buildTopology(
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1, 0],
    undefined,
    0.00001,
    6000,
    3,
  );
  assert.equal(t.components.length, 2);
  assert.equal(t.positions.length, 18);
});
const patterns = new Map(
  [...tops, ...bottoms].map((id) => [
    id,
    parsePattern(fs.readFileSync('public/wardrobe/' + id + '.obj', 'utf8')),
  ]),
);
for (const bodyType of ['female', 'male']) {
  const template = (
    await new GLTFLoader().parseAsync(
      new Uint8Array(fs.readFileSync('public/models/' + bodyType + '.glb')).buffer,
      '',
    )
  ).scene;
  test(bodyType + ' opaque base top and shorts stay on in wireframe', () => {
    const root = new T.Group();
    const { body, points, regions } = dressForm(
      template,
      { ...defaults, bodyType },
      root,
      true,
      true,
    );
    let offset = 0;
    const counts = [0, 0];
    body.traverse((m) => {
      if (!m.isSkinnedMesh) return;
      assert.equal(m.material.wireframe, false);
      assert.equal(m.material.transparent, false);
      assert.equal(m.material.opacity, 1);
      assert.equal(m.material.color.getHexString(), 'dadce2');
      assert.equal(m.material.vertexColors, false);
      const lining = m.geometry.attributes.lining;
      for (let i = 0; i < lining.count; i++) {
        const j = i + offset,
          y = points[3 * j + 1] / root.scale.y;
        if (regions[j] !== 'Arms' && y > 0.67 && y < 1.38) {
          assert.ok(Math.abs(lining.getX(i) - y) < 0.00001);
          assert.equal(lining.getY(i), 1);
          counts[+(y > 1)]++;
        }
      }
      offset += lining.count;
    });
    assert.ok(counts.every((x) => x > 100));
  });
  test(bodyType + ' uses the selected form colour without a painted neckline', () => {
    const skin = '#986c50';
    const { body } = dressForm(template, { ...defaults, bodyType, skin }, new T.Group());
    body.traverse((m) => {
      if (!m.isSkinnedMesh) return;
      assert.equal(m.material.color.getHexString(), skin.slice(1));
      assert.equal(m.material.vertexColors, false);
      assert.equal(m.material.transparent, false);
      assert.equal(m.material.opacity, 1);
      assert.equal(m.geometry.attributes.lining.count, m.geometry.attributes.position.count);
    });
  });
  for (const top of tops)
    for (const lower of bottoms) {
      test(bodyType + ' ' + top + ' with ' + lower, () => {
        const model = wear(wear({ ...defaults, bodyType }, top), lower);
        const root = new T.Group();
        root.rotation.y = -0.15;
        const avatar = dressForm(template, model, root);
        const pieces = [top, lower].map((garment) => {
          const mesh = new T.Mesh(grade(patterns.get(garment), { ...model, garment }));
          mesh.name = garment;
          root.add(mesh);
          return mesh;
        });
        root.updateMatrixWorld(true);
        const binding = new ClothBinding(
          pieces,
          {
            ...defaultSimulation,
            fabric: fabricFor(top),
            bottomFabric: fabricFor(lower),
            substeps: 2,
          },
          1,
        );
        binding.attach(avatar.body, 1.7);
        const s = binding.solver;
        assert.ok(s.layers);
        s.surface = new SkinContact(s, avatar.points.slice(), avatar.faces);
        for (let i = 0; i < 3; i++) binding.update(1 / 60, [], 'fabric');
        assert.equal(s.surface.intersections, 0);
        assert.equal(s.layers.crossings(false), 0);
        assert.ok(s.positions.every(Number.isFinite));
        binding.dispose();
      });
    }
}
