import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, restoreModel, fitFor } from '../src/model.ts';
test('saved measurements survive a complete round trip', () => {
  const model = structuredClone(defaults);
  model.measurements.height = 183;
  model.measurements.chest = 101;
  model.name = 'My saved look';
  model.bodyType = 'male';
  model.size = 'L';
  model.color = '#518576';
  assert.deepEqual(restoreModel(JSON.stringify(model)), model);
});
test('corrupt and unsupported storage cannot break the model', () => {
  for (const raw of [
    'invalid',
    'null',
    '[]',
    '42',
    '{"garment":"unavailable","skin":"red","size":"XXL"}',
  ])
    assert.deepEqual(restoreModel(raw), defaults);
});
test('restoring a model clamps measurements to the supported body range', () => {
  const model = restoreModel(
    JSON.stringify({
      measurements: { height: 900, chest: -5, waist: '80', hips: null },
      name: 'x'.repeat(90),
    }),
  );
  assert.equal(model.measurements.height, 210);
  assert.equal(model.measurements.chest, 70);
  assert.equal(model.measurements.waist, 68);
  assert.equal(model.measurements.hips, 96);
  assert.equal(model.name.length, 40);
});
test('a tighter garment size changes the fit and recommends a size with ease', () => {
  const model = structuredClone(defaults);
  model.size = 'XS';
  assert.equal(fitFor(model).tone, 'tight');
  assert.equal(fitFor(model).recommended, 'M');
  model.size = 'M';
  assert.equal(fitFor(model).tone, 'good');
  model.size = 'XL';
  assert.equal(fitFor(model).tone, 'loose');
});
test('trouser sizing uses waist and hips rather than chest', () => {
  const model = structuredClone(defaults);
  model.garment = 'trousers';
  model.measurements.chest = 130;
  assert.equal(fitFor(model).recommended, 'M');
  model.garment = 'tee';
  assert.equal(fitFor(model).recommended, 'XL');
  assert.equal(fitFor(model).tone, 'tight');
});
