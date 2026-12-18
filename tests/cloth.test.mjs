import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTopology } from '../src/cloth/topology.ts';
import { ClothSolver, defaultSimulation } from '../src/cloth/solver.ts';
import { radialBodySections } from '../src/cloth/bodyContact.ts';
function sheet() {
  const p = [],
    t = [],
    size = 7;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) p.push(i * 0.035, 0.6 - j * 0.035, 0);
  for (let j = 0; j < size - 1; j++)
    for (let i = 0; i < size - 1; i++) {
      const a = j * size + i,
        b = a + 1,
        c = a + size,
        d = c + 1;
      t.push(a, c, b, b, c, d);
    }
  return buildTopology(p, t);
}
test('UV seam vertices weld into one connected cloth without changing render mapping', () => {
  const topology = buildTopology([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  assert.equal(topology.positions.length / 3, 4);
  assert.equal(topology.components.length, 1);
  assert.equal(topology.renderMap.length, 6);
  assert.equal(topology.renderMap[1], topology.renderMap[3]);
  assert.ok(topology.bends.length > 0);
});
test('malformed and oversized meshes are rejected before simulation', () => {
  assert.throws(() => buildTopology([0, 0, 0, 1, 0, 0, NaN, 1, 0]), /invalid vertex/);
  assert.throws(() => buildTopology([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 9]), /face indices/);
  assert.throws(() => buildTopology([0, 0, 0, 1, 0, 0, 2, 0, 0]), /non-degenerate/);
  const vertices = Array.from({ length: 6001 * 3 }, (_, i) => i * 0.003);
  assert.throws(() => buildTopology(vertices), /6,000/);
});
test('released cloth falls under gravity while paused cloth stays still', () => {
  const solver = new ClothSolver(sheet(), { ...defaultSimulation, pinMode: 'free' }),
    initial = solver.positions.slice();
  solver.advance(1 / 60, []);
  assert.ok(solver.positions[1] < initial[1]);
  solver.configure({ ...defaultSimulation, pinMode: 'free', running: false });
  const paused = solver.positions.slice();
  for (let i = 0; i < 30; i++) solver.advance(1 / 60, []);
  assert.deepEqual(solver.positions, paused);
});
test('pinned points remain fixed under gravity and wind; reset restores the rest shape', () => {
  const solver = new ClothSolver(sheet(), { ...defaultSimulation, wind: 3 }),
    initial = solver.positions.slice();
  for (let frame = 0; frame < 90; frame++) solver.advance(1 / 60, []);
  for (let i = 0; i < solver.pins.length; i++)
    if (solver.pins[i])
      assert.deepEqual(solver.positions.slice(i * 3, i * 3 + 3), initial.slice(i * 3, i * 3 + 3));
  assert.ok(solver.positions.some((v, i) => Math.abs(v - initial[i]) > 0.001));
  assert.ok(solver.positions.every(Number.isFinite));
  solver.reset();
  assert.deepEqual(solver.positions, initial);
  assert.equal(solver.stats().time, 0);
});
test('aerodynamic wind produces deformation without prescribed animation', () => {
  const calm = new ClothSolver(sheet(), { ...defaultSimulation, gravity: 0 }),
    wind = new ClothSolver(sheet(), { ...defaultSimulation, gravity: 0, wind: 5 });
  for (let frame = 0; frame < 90; frame++) {
    calm.advance(1 / 60, []);
    wind.advance(1 / 60, []);
  }
  let maxCalm = 0,
    maxWind = 0;
  for (let i = 2; i < wind.positions.length; i += 3) {
    maxCalm = Math.max(maxCalm, Math.abs(calm.positions[i]));
    maxWind = Math.max(maxWind, Math.abs(wind.positions[i]));
  }
  assert.ok(maxCalm < 1e-5);
  assert.ok(maxWind > 0.01);
  assert.ok(wind.stats().maxStrain > 0);
});
test('ground and capsule contact prevent particles remaining inside colliders', () => {
  const solver = new ClothSolver(sheet(), { ...defaultSimulation, pinMode: 'free', gravity: 0 });
  const capsule = { kind: 'capsule', a: [0.1, 0.25, 0], b: [0.1, 0.7, 0], radius: 0.09 };
  for (let i = 0; i < 5; i++) solver.advance(1 / 60, [capsule]);
  for (let i = 0; i < solver.positions.length; i += 3) {
    const x = solver.positions[i],
      y = solver.positions[i + 1],
      z = solver.positions[i + 2],
      cy = Math.max(0.25, Math.min(0.7, y));
    assert.ok(Math.hypot(x - 0.1, y - cy, z) >= 0.0939);
  }
  const falling = new ClothSolver(sheet(), { ...defaultSimulation, pinMode: 'free' });
  for (let i = 0; i < 120; i++) falling.advance(1 / 60, []);
  for (let i = 1; i < falling.positions.length; i += 3) assert.ok(falling.positions[i] >= 0.0039);
});
test('turning an anchor off gives it inverse mass again', () => {
  const solver = new ClothSolver(sheet(), defaultSimulation);
  const index = solver.pins.findIndex((v) => v === 1);
  assert.equal(solver.inverseMass[index], 0);
  solver.togglePin(index);
  assert.ok(solver.inverseMass[index] > 0);
  solver.togglePin(index);
  assert.equal(solver.inverseMass[index], 0);
});
test('avatar slices recover the first outward body surface', () => {
  const p = Float32Array.from([
    -0.2, 0, -0.2, 0.2, 0, -0.2, 0.2, 1, -0.2, -0.2, 1, -0.2, -0.2, 0, 0.2, 0.2, 0, 0.2, 0.2, 1,
    0.2, -0.2, 1, 0.2,
  ]);
  const faces = Uint32Array.from([
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5,
    6, 1, 6, 2,
  ]);
  const sections = radialBodySections(p, faces, [0.3, 0.7], 8);
  assert.ok(Math.abs(sections[0][0] - 0.2) < 1e-5);
  assert.ok(Math.abs(sections[0][1] - Math.hypot(0.2, 0.2)) < 1e-5);
  assert.ok(sections.flat().every(Number.isFinite));
  const solver = new ClothSolver(sheet(), { ...defaultSimulation, pinMode: 'free', gravity: 0 });
  solver.advance(1 / 60, [
    {
      kind: 'torso',
      origin: [0, 0, 0],
      yaw: 0,
      scaleY: 1,
      heights: [0.3, 0.7],
      rx: [0.2, 0.2],
      rz: [0.2, 0.2],
      radial: sections,
    },
  ]);
  for (let i = 0; i < solver.positions.length; i += 3) {
    const x = solver.positions[i],
      z = solver.positions[i + 2];
    assert.ok(Math.max(Math.abs(x), Math.abs(z)) >= 0.205);
  }
});
