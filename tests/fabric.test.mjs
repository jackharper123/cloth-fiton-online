import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { FoldContact } from '../src/cloth/folds.ts';
import { grainWeights, compliance } from '../src/cloth/material.ts';
import { refineCloth } from '../src/cloth/refine.ts';
import { buildTopology } from '../src/cloth/topology.ts';

test('a free particle cannot pass through the middle of a pinned triangle in a small step', () => {
  const positions = new Float32Array([0, 0, 0, 0.08, 0, 0, 0, 0.08, 0, 0.02, 0.02, 0.03]);
  const contact = new FoldContact({ positions, triangles: new Uint32Array([0, 1, 2]) }, new Set());
  const p = positions.slice(),
    old = positions.slice();
  old[11] = 0.001;
  p[11] = -0.001;
  assert.equal(contact.solve(p, old, new Float32Array([0, 0, 0, 1]), 0.003, 0.4), 1);
  assert.ok(Math.abs(p[11] - 0.003) < 1e-6);
  assert.deepEqual(p.slice(0, 9), positions.slice(0, 9));
});

test('warp, weft and bias have different effective stiffness on vertical cloth', () => {
  const topology = buildTopology([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const weights = grainWeights(topology);
  assert.deepEqual(Array.from(weights).sort(), [0, 0.5, 1]);
  assert.ok(compliance(1, 'silk', 1) < compliance(0, 'silk', 1));
  assert.ok(compliance(0.5, 'silk', 1) > compliance(0, 'silk', 1));
});

test('refining a shared diagonal keeps material groups, oriented area and distinct UVs', () => {
  const geo = new T.PlaneGeometry(0.04, 0.04).toNonIndexed();
  geo.addGroup(0, 3, 0);
  geo.addGroup(3, 3, 1);
  const uv = geo.getAttribute('uv');
  for (let i = 3; i < 6; i++) uv.setX(i, uv.getX(i) + 1);
  const mesh = new T.Mesh(geo);
  refineCloth([mesh], 0.05, 5);
  const {
    index,
    attributes: { position, uv: result },
    groups,
  } = mesh.geometry;
  assert.deepEqual(
    groups.map((g) => [g.materialIndex, g.count]),
    [
      [0, 6],
      [1, 6],
    ],
  );
  const seam = [];
  for (let i = 0; i < position.count; i++)
    if (Math.hypot(position.getX(i), position.getY(i)) < 1e-6) seam.push(result.getX(i));
  assert.deepEqual(seam, [0.5, 1.5]);
  let area = 0;
  for (let j = 0; j < index.count; j += 3) {
    const [a, b, c] = [0, 1, 2].map((i) =>
      new T.Vector3().fromBufferAttribute(position, index.getX(i + j)),
    );
    const signed = b.sub(a).cross(c.sub(a)).z / 2;
    assert.ok(signed > 0);
    area += signed;
  }
  assert.ok(Math.abs(area - 0.0016) < 1e-8);
});
