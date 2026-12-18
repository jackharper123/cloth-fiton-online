import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';
import { importGarment, validateGLTFResources } from '../src/cloth/garmentImport.ts';
const obj = 'v -.1 1.2 0\nv .1 1.2 0\nv -.1 1 0\nv .1 1 0\nf 1 3 2\nf 2 3 4\n';
test('OBJ imports with correct welded topology and metre units', async () => {
  const garment = await importGarment([new File([obj], 'top.obj')]);
  assert.equal(garment.particles, 4);
  assert.equal(garment.faces, 2);
  assert.equal(garment.components, 1);
  assert.equal(garment.placement.unit, 'm');
  garment.dispose();
});
test('a ZIP garment export is read locally', async () => {
  const zipped = zipSync({ 'garment/top.obj': strToU8(obj) });
  const garment = await importGarment([new File([zipped], 'export.zip')]);
  assert.equal(garment.name, 'top.obj');
  assert.equal(garment.faces, 2);
  garment.dispose();
});
test('native CLO project data without a mesh gives actionable export instructions', async () => {
  const zipped = zipSync({ 'Project.json': strToU8('{"native":true}') });
  await assert.rejects(
    () => importGarment([new File([zipped], 'native.zprj')]),
    /licensed CLO installation/,
  );
});
test('external resource URLs and unsupported compression are explicitly rejected', () => {
  assert.throws(
    () => validateGLTFResources({ buffers: [{ uri: 'https://example.com/private.bin' }] }),
    /External resource URLs/,
  );
  assert.throws(
    () => validateGLTFResources({ extensionsRequired: ['KHR_draco_mesh_compression'] }),
    /uncompressed GLB/,
  );
});
test('authored garment sample is a valid import with a connected cloth surface', async () => {
  const source = await readFile(new URL('./fixtures/cloth-test-dress.obj', import.meta.url));
  const garment = await importGarment([new File([source], 'test-dress.obj')]);
  assert.equal(garment.particles, 1000);
  assert.equal(garment.faces, 1920);
  assert.equal(garment.components, 1);
  garment.dispose();
});
test('GLB imports its connected cloth mesh and original material', async () => {
  const source = await readFile(new URL('./fixtures/cloth-test-dress.glb', import.meta.url));
  const garment = await importGarment([new File([source], 'test-dress.glb')]);
  assert.equal(garment.particles, 1000);
  assert.equal(garment.faces, 1920);
  assert.equal(garment.useColor, false);
  assert.ok(garment.group.children[0].material.color.b > 0.5);
  garment.dispose();
});

test('dense OBJ surface is reduced to a connected simulation mesh', async () => {
  const lines = [];
  const n = 90;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      lines.push('v ' + x / 100 + ' ' + y / 100 + ' 0');
      const i = y * n + x + 1;
      if (x && y) lines.push('f ' + [i - n - 1, i - n, i, i - 1].join(' '));
    }
  const garment = await importGarment([new File([lines.join('\n')], 'dense.obj')]);
  assert.ok(garment.particles < 6000);
  assert.ok(garment.warnings.some((w) => w.includes('simplified')));
  assert.equal(garment.components, 1);
  garment.dispose();
});
test('damaged native archives fail without a partial fit', async () => {
  await assert.rejects(
    () => importGarment([new File([' ZPRJ       CLO  broken'], 'bad.zprj')]),
    /Export a Thin/,
  );
});
