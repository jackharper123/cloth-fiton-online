import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { SkinContact } from '../src/cloth/surface.ts';
import { BendConstraints } from '../src/cloth/bending.ts';
import { Tethers } from '../src/cloth/tethers.ts';
import { buildTopology } from '../src/cloth/topology.ts';
import { ClothSolver, defaultSimulation } from '../src/cloth/solver.ts';
import { unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { importGarment } from '../src/cloth/garmentImport.ts';

function patch(points) {
  const body = new T.BoxGeometry(0.2, 0.2, 0.2);
  const solver = new ClothSolver(buildTopology(points), defaultSimulation);
  const skin = (solver.surface = new SkinContact(
    solver,
    body.attributes.position.array,
    new Uint32Array(body.index.array),
  ));
  return { skin, solver };
}
test('skin detects a face passing through a body with all corners outside', () => {
  const { skin } = patch([-0.3, -0.3, 0, 0.3, -0.3, 0, 0, 0.3, 0]);
  skin.inspect();
  assert.ok(skin.intersections > 0);
});
test('enclosed patch is rejected even when there are no crossing edges', () => {
  const { skin } = patch([-0.02, -0.02, 0.04, 0.02, -0.02, 0.04, 0, 0.02, 0.04]);
  skin.inspect();
  assert.ok(skin.intersections > 0);
});
test('attachment points project outside skin without modifying rest dimensions', () => {
  const { solver, skin } = patch([-0.02, 0, 0.098, 0.02, 0, 0.098, 0, 0.04, 0.098]);
  const rest = solver.rest.slice(),
    targets = rest.slice();
  skin.prepare(targets);
  assert.ok(solver.pins[2] && targets[8] > 0.104);
  assert.deepEqual(solver.rest, rest);
});
test('bending pulls a folded corner back toward its rest angle', () => {
  const p = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0]);
  const hinge = new BendConstraints(new Uint32Array([0, 1, 2, 3]), p);
  p[11] = 0.35;
  hinge.solve(p, new Float32Array([0, 0, 0, 1]), 0.001);
  assert.ok(Math.abs(p[11]) < 0.1);
});
test('releasing pins also releases the long range length constraint', () => {
  const rest = new Float32Array([0, 0, 0, 0, 1, 0]);
  const t = new Tethers(rest, Uint32Array.from([0, 1]));
  const p = rest.slice();
  t.attach(Uint8Array.from([1, 0]));
  p[4] = 2;
  t.limit(p, 0.02);
  assert.ok(p[4] < 1.03);
  t.attach(new Uint8Array(2));
  p[4] = 2;
  t.limit(p, 0.02);
  assert.equal(p[4], 2);
});
test('a standalone ZPAC extracted from the free CLO project imports directly', async () => {
  const project = readFileSync('public/clo/competition_swimsuit.zprj');
  const pack = Object.values(
    unzipSync(project.subarray(project.indexOf('PK\x03\x04')), {
      filter: (e) => e.name.endsWith('.zpac'),
    }),
  )[0];
  const garment = await importGarment([new File([pack], 'swimsuit.zpac')]);
  assert.ok(garment.particles > 3000);
  assert.equal(garment.components, 1);
  garment.dispose();
});
