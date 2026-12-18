import { approachMotion, motionAt } from '../src/cloth/motion.ts';
import { WaistBand, Cuff } from '../src/cloth/material.ts';
import { MeshBVH } from 'three-mesh-bvh';
import * as T from 'three';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressForm } from '../src/cloth/avatar.ts';
import { grade, parsePattern } from '../src/cloth/wardrobe.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { defaults, garments, fabricFor } from '../src/model.ts';
async function avatar(type) {
  const data = fs.readFileSync('public/models/' + type + '.glb');
  return (await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')).scene;
}
function setup(template, model, settings = {}) {
  const root = new T.Group();
  root.rotation.y = -0.15;
  const person = dressForm(template, model, root);
  const id = model.garment;
  const pattern = parsePattern(fs.readFileSync('public/wardrobe/' + id + '.obj', 'utf8'));
  const mesh = new T.Mesh(grade(pattern, model), new T.MeshStandardMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.name = id;
  const pieces = [mesh];
  if (model.outfit) {
    const lower = parsePattern(fs.readFileSync('public/wardrobe/slacks.obj', 'utf8'));
    const trousers = new T.Mesh(
      grade(lower, { ...model, garment: 'slacks' }),
      new T.MeshStandardMaterial(),
    );
    trousers.name = 'slacks';
    pieces.push(trousers);
    root.add(trousers);
    root.updateMatrixWorld(true);
  }
  const binding = new ClothBinding(pieces, {
    ...defaultSimulation,
    fabric: fabricFor(id),
    ...settings,
  });
  binding.attach(person.body, model.measurements.height / 100);
  const s = binding.solver;
  const surface = (s.surface = new SkinContact(s, person.points.slice(), person.faces));
  surface.regions = person.regions;
  s.waist = new WaistBand(s.rest, model.measurements.height / 100);
  if (id === 'shirt' || id === 'sweater')
    s.cuffs = person.arms.map((arm) => new Cuff(s.positions, arm));
  binding.update(1 / 60, [], 'fit');
  return { binding, s, surface, mesh, person };
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { readPanels } from '../src/cloth/clo.ts';

function verify(binding, mesh, stage) {
  const { solver: s } = binding;
  assert.equal(s.surface.intersections, 0, stage);
  // Test the displayed geometry after the world -> local -> world conversion.
  const render = mesh.geometry.clone();
  render.boundsTree = new MeshBVH(render);
  assert.equal(
    s.surface.skin.intersectsGeometry(render, mesh.matrixWorld),
    false,
    stage + ' intersects the actual skinned body',
  );
  const gaps = new Float32Array(s.pins.length);
  s.surface.gaps(gaps);
  assert.ok(
    gaps.every((g) => Number.isNaN(g) || g >= -5),
    stage + ' has vertices inside the body',
  );
  assert.ok(s.positions.every(Number.isFinite));
  assert.ok(s.stats().meanStrain < 0.18, stage + ' excessive stretch');
}
for (const bodyType of ['female', 'male']) {
  const template = await avatar(bodyType);
  for (const { id: garment } of garments) {
    test(bodyType + ' ' + garment + ' clears the skin during idle, walk and run', () => {
      const { binding, s, surface, mesh, person } = setup(template, {
        ...defaults,
        bodyType,
        garment,
      });
      verify(binding, mesh, 'stand');
      assert.ok(binding.analysis.report(s, -1).zones.length > 0);
      const frame = new Float32Array(16);
      for (const pose of ['idle', 'walk', 'run']) {
        for (let i = 1; i <= (pose === 'idle' ? 8 : 24); i++) {
          surface.move(person.pose(approachMotion(frame, pose, i / 60, 1 / 60)));
          binding.update(1 / 60, [], 'fabric');
          assert.equal(surface.intersections, 0, pose + ' frame ' + i);
        }
        verify(binding, mesh, pose);
      }
      binding.dispose();
    });
  }
}
for (let name of ['competition_swimsuit', 'japanese_school_uniform']) {
  test(name + ' native project loads saved panel geometry and simulates', async () => {
    const file = name + '.zprj';
    const bytes = fs.readFileSync('public/clo/' + file);
    assert.equal(readPanels(bytes).length, name === 'competition_swimsuit' ? 10 : 31);
    const imported = await importGarment([new File([bytes], file)]);
    assert.match(imported.credit, /CC BY-SA/);
    assert.equal(imported.components, name === 'competition_swimsuit' ? 1 : 2);
    assert.ok(imported.particles > 3000 && imported.particles < 6000);
    const root = new T.Group();
    root.rotation.y = -0.15;
    const person = dressForm(await avatar('female'), defaults, root);
    const { group, placement: p } = imported;
    group.scale.y = 175 / 170;
    group.position.set(p.x, (p.y * 175) / 170, p.z);
    root.add(group);
    root.updateMatrixWorld(true);
    const binding = new ClothBinding(group.children, { ...defaultSimulation, fabric: 'knit' });
    binding.attach(person.body, defaults.measurements.height / 100);
    const s = binding.solver;
    s.surface = new SkinContact(s, person.points.slice(), person.faces);
    for (let j = 0; j < 8; j++) {
      binding.update(1 / 60, [], 'fit');
      assert.equal(s.surface.intersections, 0);
    }
    verify(binding, group.children[0], 'native ' + name);
    for (let i = 1; i <= 12; i++) {
      s.surface.move(person.pose(motionAt('walk', 0.22).map((x) => (x * i) / 12)));
      binding.update(1 / 60, [], 'fabric');
      assert.equal(s.surface.intersections, 0, 'native walk frame ' + i);
    }
    verify(binding, group.children[0], 'native walk ' + name);
    binding.dispose();
    imported.dispose();
  });
}

for (const bodyType of ['female', 'male']) {
  test(bodyType + ' trouser cuffs clear the feet on shorter bodies', async () => {
    const template = await avatar(bodyType);
    for (const garment of ['mensjeans', 'trousers']) {
      const { binding, mesh, person, surface } = setup(template, {
        ...defaults,
        bodyType,
        garment,
        size: 'XS',
        measurements: { ...defaults.measurements, height: 155 },
      });
      verify(binding, mesh, 'short stand');
      for (let i = 1; i <= 12; i++) {
        surface.move(person.pose(motionAt('walk', 0.22).map((x) => (x * i) / 12)));
        binding.update(1 / 60, [], 'fabric');
        assert.equal(surface.intersections, 0);
      }
      verify(binding, mesh, 'short walk');
      binding.dispose();
    }
  });
}

for (const bodyType of ['female', 'male']) {
  const template = await avatar(bodyType);
  for (const garment of ['shirt', 'dress', 'camisole']) {
    test(bodyType + ' fine drape study ' + garment, () => {
      const { binding, s, surface, mesh, person } = setup(
        template,
        { ...defaults, bodyType, garment, size: garment === 'dress' ? 'L' : 'M' },
        {
          fine: true,
          selfCollision: true,
          fabric: garment === 'camisole' ? 'silk' : 'cotton',
          wind: garment === 'camisole' ? 1.65 : 0,
          cuffs: garment === 'shirt' ? 0.8 : 0,
          gather: garment === 'dress' ? 1 : 0,
        },
      );
      verify(binding, mesh, 'initial drape');
      assert.ok(s.positions.length / 3 <= 6400);
      for (let i = 0; i < 40; i++) {
        const t = (Math.max(0, i - 2) * 2.2) / 60;
        if (garment === 'shirt')
          surface.move(person.pose(motionAt('flex', 0).map((x) => x * Math.min(1, t))));
        if (garment === 'camisole')
          surface.move(person.pose(motionAt('walk', t / 2.2).map((x) => x * Math.min(1, t * 2))));
        binding.update(1 / 60, [], 'fabric');
        assert.equal(surface.intersections, 0, 'fine study step ' + i);
      }
      verify(binding, mesh, 'after motion');
      if (garment === 'shirt') {
        assert.equal(person.arms.length, 2);
        for (const { wrist, elbow } of person.arms) {
          const o = wrist.getWorldPosition(new T.Vector3()),
            dir = o.clone().sub(elbow.getWorldPosition(new T.Vector3())).normalize();
          let max = -Infinity;
          for (let i = 0; i < s.positions.length; i += 3) {
            const v = new T.Vector3().fromArray(s.positions, i).sub(o);
            const axial = v.dot(dir);
            if (v.lengthSq() - axial * axial < 0.09 ** 2) max = Math.max(max, axial);
          }
          assert.ok(max > -0.13 && max < -0.02, 'cuff distance ' + max);
        }
      }
      if (garment === 'dress') {
        const height = (line) => {
          const samples = [];
          for (let i = 1; i < s.rest.length; i += 3)
            if (Math.abs(s.rest[i] - line) < 0.009) samples.push(s.positions[i]);
          return samples.reduce((a, b) => a + b, 0) / samples.length;
        };
        const y = defaults.measurements.height * 0.00588;
        const span = height(y + 0.11) - height(y);
        assert.ok(span > 0 && span < 0.085, 'gathered height ' + span);
      }
      binding.dispose();
    });
  }
}

for (const bodyType of ['female', 'male']) {
  const template = await avatar(bodyType);
  for (const fine of [false, true])
    test('indigo outfit · ' + bodyType + ' · ' + (fine ? 'fine' : 'live'), () => {
      const model = { ...defaults, bodyType, garment: 'sweater', outfit: true };
      const { binding, s, surface, person, mesh } = setup(template, model, {
        fine,
        selfCollision: fine,
        substeps: fine ? 4 : 2,
      });
      const lower = binding.records[1].mesh;
      assert.ok(s.layers);
      assert.equal(s.topology.components.length, 2);
      const check = (stage) => {
        verify(binding, mesh, stage + ' knit');
        verify(binding, lower, stage + ' trousers');
        const render = mesh.geometry.clone();
        const tree = new MeshBVH(render);
        assert.equal(
          tree.intersectsGeometry(lower.geometry, new T.Matrix4()),
          false,
          stage + ' pieces intersect',
        );
        render.dispose();
      };
      check('stand');
      const frame = new Float32Array(16);
      for (const pose of ['idle', 'walk', 'run', 'flex']) {
        const n = pose === 'idle' ? 6 : pose === 'walk' ? 64 : 43;
        for (let i = 0; i < n; i++) {
          surface.move(person.pose(approachMotion(frame, pose, i / 60, 1 / 60)));
          binding.update(1 / 60, [], 'fabric');
          assert.equal(surface.intersections, 0, pose + ' step ' + i);
        }
        check(pose);
      }
      binding.dispose();
    });
}

for (const [name, expected] of [
  ['sweater', [14, 14, 26, 36]],
  ['slacks', [18, 18, 37]],
]) {
  test(name + ' has only the intended garment openings', () => {
    const source = fs.readFileSync('public/wardrobe/' + name + '.obj', 'utf8');
    const edges = new Map();
    for (const line of source.split('\n').filter((l) => l.startsWith('f '))) {
      const face = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((x) => parseInt(x, 10));
      face.forEach((a, i) => {
        const b = face[(i + 1) % face.length],
          key = [Math.min(a, b), Math.max(a, b)].join(',');
        if (!edges.has(key)) edges.set(key, []);
        edges.get(key).push([a, b]);
      });
    }
    const boundary = new Map();
    for (const contacts of edges.values()) {
      const [a, b] = contacts[0];
      if (contacts.length === 1) {
        assert.ok(!boundary.has(a));
        boundary.set(a, b);
      } else {
        assert.equal(contacts.length, 2);
        assert.deepEqual(contacts[1], [b, a]);
      }
    }
    const lengths = [];
    while (boundary.size) {
      const start = boundary.keys().next().value;
      let p = start,
        n = 0;
      do {
        const next = boundary.get(p);
        assert.ok(next);
        boundary.delete(p);
        p = next;
        n++;
      } while (p !== start);
      lengths.push(n);
    }
    assert.deepEqual(
      lengths.sort((a, b) => a - b),
      expected,
    );
  });
}
