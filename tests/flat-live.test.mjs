import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { defaultSimulation, ClothSolver } from '../src/cloth/solver.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { suggestAnchor } from '../src/cloth/arrange.ts';
import { buildTopology } from '../src/cloth/topology.ts';
import { drapeBatch, unpackFrame, referenceDrape } from '../src/cloth/drapeGPU.ts';
function panel(x) {
  const tag = (s) => Buffer.from(s);
  const floats = (xs) => Buffer.from(new Float32Array(xs).buffer);
  const ints = (xs) => Buffer.from(new Uint32Array(xs).buffer);
  return Buffer.concat([
    tag('uiVertexCount2D'),
    ints([4]),
    tag('baRest'),
    floats([x, 0, x + 740, 0, x + 620, 880, x + 120, 880]),
    tag('uiTriangleCount'),
    ints([2]),
    tag('baTex'),
    floats([0, 0, 1, 0, 1, 1, 0, 1]),
    tag('baTri'),
    ints([0, 1, 2, 2, 3, 0]),
  ]);
}
test('a cloth-only PAC with two flat pattern records is assembled without a sidecar', async () => {
  const project = new File(
    [zipSync({ 'patterns.pac': Buffer.concat([panel(0), panel(1100)]) })],
    'dress.zpac',
  );
  const g = await importGarment([project]);
  assert.equal(g.components, 1);
  assert.equal(g.patterns.length, 2);
  assert.equal(g.flatAnchor, 'bust');
  assert.ok(g.particles > 1000);
  assert.ok(!g.closed);
  const b = new ClothBinding(g.group.children, defaultSimulation);
  assert.ok(b.solver.patterned.size > 1000);
  b.dispose();
  g.dispose();
});
test('inactive flat pieces are excluded without changing neighbouring patterns', async () => {
  const inactive = Buffer.from('bActive\x00bSolidified');
  const data = Buffer.concat([panel(0), panel(850), inactive, panel(1700)]);
  const project = new File([zipSync({ 'patterns.pac': data })], 'dress.zpac');
  const g = await importGarment([project]);
  assert.deepEqual(g.patterns.map((piece) => piece.id), ['pattern-1', 'pattern-3']);
  g.dispose();
});
test('neckline and shoulder openings survive assembly of a flat OBJ', async () => {
  const g = await importGarment([
    new File([readFileSync('public/wardrobe/flat-dress.obj')], 'dress.obj'),
  ]);
  assert.equal(suggestAnchor(g), 'shoulders');
  assert.equal(g.components, 1);
  const graph = new Map();
  for (const [a, b] of g.openEdges) {
    for (const [v, j] of [
      [a, b],
      [b, a],
    ]) {
      const row = graph.get(v) ?? [];
      row.push(j);
      graph.set(v, row);
    }
  }
  let holes = 0;
  while (graph.size) {
    holes++;
    const q = [graph.keys().next().value];
    while (q.length) {
      const i = q.pop();
      if (!graph.has(i)) continue;
      const row = graph.get(i);
      assert.equal(row.length, 2);
      q.push(...row);
      graph.delete(i);
    }
  }
  assert.equal(holes, 4);
  g.dispose();
});
test('live solver consumes velocity and edge multipliers, preserves pins and rejects invalid readback', () => {
  const s = new ClothSolver(
    buildTopology([0, 1, 0, 0.2, 1, 0, 0, 0.8, 0, 0.2, 0.8, 0], [0, 2, 1, 1, 2, 3]),
    defaultSimulation,
  );
  const batch = drapeBatch(s, true),
    n = s.topology.edges.length / 2;
  const out = new Float32Array(batch.state.length + n);
  out.set(referenceDrape(batch));
  out[21] = out[17] + 0.0001;
  out.fill(-0.000001, batch.state.length);
  const frame = unpackFrame(batch, out, n);
  assert.ok(frame.previous[7] > frame.positions[7]);
  s.acceptGPU(frame);
  s.finishGPU(s.rest);
  assert.ok(s.tension[2] > 0);
  assert.equal(s.elapsed, 1 / 60);
  assert.equal(s.positions[1], 1);
  out[1] = 0.99;
  assert.throws(() => unpackFrame(batch, out, n), /Unstable/);
  out[1] = 1;
  out[4] = NaN;
  assert.throws(() => unpackFrame(batch, out, n), /Invalid/);
});

import { readPanels } from '../src/cloth/clo.ts';
import { wrapPatterns } from '../src/cloth/flat.ts';
test('a real circular skirt can be assembled from the four 2D patterns alone', async () => {
  const source = readPanels(readFileSync('public/clo/japanese_school_uniform.zprj'));
  const subset = [23, 24, 25, 26].map((i) => ({
    ...source[i],
    points: new Float32Array(0),
    flat: true,
  }));
  const flat = wrapPatterns(subset, 'skirt');
  assert.equal(flat.anchor, 'waist');
  assert.equal(buildTopology(flat.points, flat.triangles).components.length, 1);
  const g = await importGarment([
    new File([readFileSync('public/clo/flat-skirt.obj')], 'skirt.obj'),
  ]);
  assert.equal(g.patterns.length, 4);
  assert.equal(g.flatAnchor, 'waist');
  assert.match(g.credit, /tabjy/);
  g.dispose();
});
test('catsuit excludes inactive CLO panels and retains producer credit when renamed', async () => {
  const g = await importGarment([
    new File([readFileSync('public/clo/catsuit.zpac')], 'new-name.zpac'),
  ]);
  assert.equal(g.patterns.length, 18);
  assert.ok(g.suit);
  assert.ok(g.patterns.every((p) => p.active !== false));
  assert.match(g.credit, /tabjy/);
  g.dispose();
});
