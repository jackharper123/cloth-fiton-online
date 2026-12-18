import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ClothBinding } from '../src/cloth/binding.ts';
import { bodyGap, FitAnalysis, fitLabel } from '../src/cloth/fit.ts';
import { ClothSolver, defaultSimulation } from '../src/cloth/solver.ts';
import { buildTopology } from '../src/cloth/topology.ts';
import { fitFor, defaults } from '../src/model.ts';
const torso = {
  kind: 'torso',
  origin: [0, 0, 0],
  yaw: 0,
  scaleY: 1,
  heights: [0.8, 1.4],
  rx: [0.2, 0.2],
  rz: [0.1, 0.1],
};
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' != ' + b);
test('fit measures signed gap beyond contact margin and responds to body changes', () => {
  const at = (x, y) => bodyGap(x, y, 0, [torso]);
  close(at(0.208, 1.22).gap, 0);
  assert.equal(at(0.208, 1.22).region, 'Chest');
  assert.equal(at(0.18, 1.1).region, 'Waist');
  assert.equal(at(0.22, 0.91).region, 'Hips');
  assert.equal(fitLabel(at(0.18, 0.91).gap), 'Inside');
  assert.equal(fitLabel(at(0.21, 1.1).gap), 'Touching');
  assert.equal(fitLabel(at(0.24, 0.91).gap), 'Roomy');
  close(bodyGap(0.24, 0.91, 0, [{ ...torso, rx: [0.23, 0.23] }]).gap, 2);
  assert.equal(at(1, 1.1).gap, null);
});
test('torso sampling follows translation, yaw, height and interpolated avatar sections', () => {
  const body = {
    ...torso,
    origin: [1, 1, 2],
    scaleY: 1.2,
    yaw: Math.PI / 2,
    radial: [
      [0.12, 0.1, 0.1, 0.1],
      [0.16, 0.1, 0.1, 0.1],
    ],
  };
  const hit = bodyGap(1.162, 2.32, 2, [body]);
  close(hit.gap, 10);
  assert.equal(hit.region, 'Waist');
});
test('nearest limb takes priority and follows the moving segment', () => {
  const arm = { kind: 'capsule', a: [0.3, 1.1, 0], b: [0.3, 1.4, 0], radius: 0.04, region: 'Arms' };
  const hit = bodyGap(0.25, 1.26, 0, [arm, torso]);
  close(hit.gap, 2);
  assert.equal(hit.region, 'Arms');
  assert.equal(
    bodyGap(0.25, 1.26, 0, [{ ...arm, a: [0.4, 1.1, 0], b: [0.4, 1.4, 0] }, torso]).region,
    'Chest',
  );
});
const triangle = () => buildTopology([0.208, 1.3, 0, 0.208, 1.3, 0.04, 0.208, 1.2, 0]);
test('tension follows tensile loading and stays fixed on pause then clears on reset', () => {
  const solver = new ClothSolver(triangle(), { ...defaultSimulation, gravity: 0 });
  solver.advance(1 / 60, []);
  assert.ok(solver.tension.every((f) => f < 1e-5));
  solver.configure(defaultSimulation);
  for (let i = 0; i < 75; i++) solver.advance(1 / 60, []);
  assert.ok(solver.tension.every(Number.isFinite));
  assert.ok(solver.tension.some((f) => f > 0));
  const tension = solver.tension.slice();
  solver.configure({ ...defaultSimulation, running: false });
  solver.advance(1 / 60, []);
  assert.deepEqual(solver.tension, tension);
  solver.reset();
  assert.ok(solver.tension.every((f) => f === 0));
});
test('region and point reports distinguish loose cloth, overlap, and contact', () => {
  const solver = new ClothSolver(triangle(), defaultSimulation);
  const analysis = new FitAnalysis(3);
  analysis.sample(new Float32Array([0.208, 1.25, 0, 0.13, 1.1, 0, 0.25, 0.91, 0]), [torso]);
  const result = analysis.report(solver, 2);
  close(result.contact, 1 / 3);
  close(result.overlap, 1 / 3);
  assert.equal(result.selected.region, 'Hips');
  close(result.selected.gap, 42);
  assert.deepEqual(
    result.zones.map((z) => z.region),
    ['Chest', 'Waist', 'Hips'],
  );
});
test('map changes preserve solver state, UVs, material and original vertex colors', () => {
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), vertexColors: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3, 5, 5), material);
  mesh.position.set(0, 1.2, 0.15);
  const uv = mesh.geometry.getAttribute('uv');
  const color = new THREE.Float32BufferAttribute(new Float32Array(36 * 3).fill(0.7), 3);
  mesh.geometry.setAttribute('color', color);
  const binding = new ClothBinding([mesh], defaultSimulation);
  binding.update(1 / 60, [torso], 'fabric');
  binding.configure({ ...defaultSimulation, running: false });
  const before = binding.solver.positions.slice();
  for (const mode of ['fit', 'tension', 'stretch']) {
    binding.update(1 / 60, [torso], mode);
    assert.notEqual(mesh.material, material);
    assert.ok(mesh.geometry.getAttribute('color').array.every(Number.isFinite));
  }
  binding.update(1 / 60, [torso], 'fabric');
  assert.deepEqual(binding.solver.positions, before);
  assert.equal(mesh.material, material);
  assert.equal(mesh.geometry.getAttribute('color'), color);
  assert.equal(mesh.geometry.getAttribute('uv'), uv);
  binding.dispose();
});
test('sample size suggestions flag measurements beyond the largest size', () => {
  assert.equal(fitFor(defaults).inRange, true);
  assert.equal(
    fitFor({ ...defaults, measurements: { ...defaults.measurements, chest: 130 } }).inRange,
    false,
  );
});

test('tension balances the hanging mass across all solver quality settings', () => {
  for (const substeps of [2, 4, 6]) {
    // The lower point hangs symmetrically from two fixed points 20 cm apart.
    const solver = new ClothSolver(buildTopology([-0.1, 1, 0, 0.1, 1, 0, 0, 0.8, 0]), {
      ...defaultSimulation,
      substeps,
    });
    for (let frame = 0; frame < 120; frame++) solver.advance(1 / 60, []);
    const weight = defaultSimulation.gravity / solver.inverseMass[2];
    const verticalFraction = 0.2 / Math.hypot(0.1, 0.2);
    const expected = weight / (2 * verticalFraction);
    assert.ok(Math.abs(solver.tension[2] / expected - 1) < 0.01);
  }
});
