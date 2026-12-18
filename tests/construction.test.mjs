import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTopology } from '../src/cloth/topology.ts';
import { construct, parseConstruction, sew } from '../src/cloth/construction.ts';
import { SweptContact } from '../src/cloth/swept.ts';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { extractGarmentPack } from '../src/cloth/clo.ts';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
test('avatar-free project wrapper retains the same native pattern and credit', async () => {
  const pack = extractGarmentPack(readFileSync('public/clo/competition_swimsuit.zprj'));
  const project = zipSync({ 'cloth.zpac': pack }, { level: 0 });
  const garment = await importGarment([new File([project], 'standalone.zprj')]);
  assert.match(garment.credit, /tabjy/);
  assert.equal(garment.patterns.length, 10);
  assert.equal(garment.patterns[0].layer, 0);
  assert.equal(garment.patterns[0].thicknessMm, 0.5);
  garment.dispose();
});
test('sidecar places flat panels and maps material, grain and stitches into solver', async () => {
  const obj =
    'o Avatar\nv 10 0 0\nv 20 0 0\nv 20 1 0\nf 1 2 3\no Panels\nv 0 0 0\nv .4 0 0\nv 0 .6 0\nv 1 0 0\nv 1.4 0 0\nv 1 .6 0\nf 4 5 6\nf 7 8 9\n';
  const config = {
    version: 1,
    unit: 'm',
    up: 'Y',
    fabric: { densityGsm: 350, warp: 0.02, weft: 0.03 },
    panels: [0, 1].map((i) => ({
      id: 'p' + i,
      vertices: [3 * i, 3 * i + 1, 3 * i + 2],
      restMm: [
        [0, 0],
        [395, 0],
        [0, 600],
      ],
      placementM: [
        [-0.2, 0, 0.06 - i * 0.12],
        [0.2, 0, 0.06 - i * 0.12],
        [-0.2, 0.6, 0.06 - i * 0.12],
      ],
    })),
    seams: [
      [
        [0, 1],
        [3, 4],
      ],
    ],
  };
  const g = await importGarment([
    new File([obj], 'top.obj'),
    new File([JSON.stringify(config)], 'top.fiton.json'),
  ]);
  assert.equal(g.particles, 6);
  assert.equal(g.openEdges.length, 4);
  assert.ok(g.warnings.some((w) => w.includes('Excluded avatar')));
  const binding = new ClothBinding(g.group.children, { ...defaultSimulation, pinMode: 'free' });
  const solver = binding.solver;
  assert.equal(solver.stitches.length, 2);
  assert.equal(solver.patterned.size, 6);
  assert.ok(Math.abs(solver.massArea[0] * solver.inverseMass[0] - 0.35 ** -1) < 1e-5);
  binding.update(1 / 60, [], 'fabric');
  assert.ok(Math.abs(solver.positions[2] - solver.positions[11]) < 0.001);
  binding.dispose();
  g.dispose();
});
test('seam pairing by distance supports different sampling and rejects repeated boundaries', () => {
  const top = buildTopology(
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0.1, 0.3, 0, 0.1, 1, 0, 0.1, 0, 1, 0.1],
    [0, 1, 2, 3, 4, 6, 4, 5, 6],
  );
  const pair = [
      [0, 1],
      [3, 4, 5],
    ],
    c = construct({ version: 1, seams: [pair] }, top);
  assert.equal(c.stitches.length, 3);
  assert.ok(Math.abs(c.stitches[2][3] - 0.3) < 1e-6);
  const p = top.positions.slice();
  sew(c.stitches, p, Float32Array.from([0, 0, 0, 1, 1, 1, 1]));
  assert.ok(Math.abs(p[14]) < 1e-6);
  assert.throws(() => construct({ version: 1, seams: [pair, pair] }, top), /boundary/);
  assert.throws(() => parseConstruction('{"version":1,"fabric":{"densityGsm":-1}}'), /fabric/);
});
for (const edge of [false, true])
  test('swept ' + (edge ? 'edge-edge' : 'point-face') + ' contact catches pass-through', () => {
    const old = new Float32Array(
      edge
        ? [-0.04, 0, 0.02, 0.04, 0, 0.02, 0, -0.05, 0, 0, 0.05, 0]
        : [0, 0, 0.02, -0.06, -0.05, 0, 0.06, -0.05, 0, 0, 0.05, 0],
    );
    const p = old.slice();
    p[2] = -0.02;
    if (edge) p[5] = -0.02;
    const sweep = new SweptContact(
      { edges: edge ? [0, 1, 2, 3] : [], triangles: edge ? [] : [1, 2, 3] },
      new Set(),
    );
    assert.equal(sweep.solve(p, old, new Float32Array([1, edge ? 1 : 0, 0, 0]), 0.003, 0.4), 1);
    assert.ok(p[2] > 0.0029);
    assert.equal(p[8], 0);
  });

import { drapeBatch, referenceDrape, verifyDrape } from '../src/cloth/drapeGPU.ts';
import { ClothSolver } from '../src/cloth/solver.ts';
test('colored drape batches have unique writers and reject corrupt or shifted pins', () => {
  const s = new ClothSolver(
    buildTopology([0, 1, 0, 1, 1, 0, 0, 0.5, 0, 1, 0.5, 0], [0, 2, 1, 1, 2, 3]),
    defaultSimulation,
  );
  const batch = drapeBatch(s);
  const { links, params } = batch;
  for (let j = 128; j < params.length; j += 64) {
    const seen = new Set();
    for (let k = params[j + 1]; k < params[j + 1] + params[j + 2]; k++)
      for (const i of links.slice(k * 8, k * 8 + 3)) {
        if (i < 0) continue;
        assert.ok(!seen.has(i));
        seen.add(i);
      }
  }
  const result = referenceDrape(batch);
  assert.ok(result[17] < 0.5);
  assert.equal(result[1], 1);
  assert.equal(verifyDrape(batch, result).maxError, 0);
  result[1] += 0.001;
  assert.throws(() => verifyDrape(batch, result), /displacement/);
  result[1] = 1;
  result[17] = NaN;
  assert.throws(() => verifyDrape(batch, result), /displacement/);
});
test('a native archive without saved 3D positions accepts explicit panel placement without a body', async () => {
  const tag = (s) => Buffer.from(s);
  const floats = (xs) => Buffer.from(new Float32Array(xs).buffer);
  const ints = (xs) => Buffer.from(new Uint32Array(xs).buffer);
  const data = Buffer.concat([
    tag('uiVertexCount2D'),
    ints([3]),
    tag('baRest'),
    floats([0, 0, 300, 0, 0, 400]),
    tag('uiTriangleCount'),
    ints([1]),
    tag('baTex'),
    floats([0, 0, 1, 0, 0, 1]),
    tag('baTri'),
    ints([0, 1, 2]),
  ]);
  const project = new File([zipSync({ 'panels.pac': data })], 'flat.zpac');
  await assert.rejects(importGarment([project]), /No supported draped/);
  const mapping = {
    version: 1,
    nativePlacementM: {
      'pattern-1': [
        [0, 1, 0],
        [0.3, 1, 0],
        [0, 1.4, 0.1],
      ],
    },
  };
  const garment = await importGarment([
    project,
    new File([JSON.stringify(mapping)], 'flat.fiton.json'),
  ]);
  assert.equal(garment.patterns.length, 1);
  assert.equal(garment.particles, 3);
  garment.dispose();
});

test('changing the substep duration preserves free-flight velocity', () => {
  const mesh = buildTopology([0, 1, 0, 0.05, 1, 0, 0, 0.95, 0], [0, 1, 2]);
  const settings = { ...defaultSimulation, pinMode: 'free', gravity: 0, substeps: 2 };
  const s = new ClothSolver(mesh, settings);
  for (let k = 0; k < s.previous.length; k += 3) s.previous[k] -= 0.005;
  s.advance(1 / 60, []);
  const first = s.positions[0];
  s.configure({ ...settings, substeps: 6 });
  s.advance(1 / 60, []);
  assert.ok(s.positions[0] / first > 1.9 && s.positions[0] / first < 2.01);
});
