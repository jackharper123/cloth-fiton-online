import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { bakedPrint, decodePatterns, panelMesh } from '../src/cloth/clo.ts';
import { suggestAnchor } from '../src/cloth/arrange.ts';
import { suggestSlot } from '../src/cloth/outfit.ts';
import { buildTopology } from '../src/cloth/topology.ts';

const floats = (...numbers) => Buffer.from(new Float32Array(numbers).buffer);
const ints = (...numbers) => Buffer.from(new Uint32Array(numbers).buffer);
const bytes = (...fields) => Buffer.concat(fields.map((field) => Buffer.from(field)));

function record({ tape = false, posed = true } = {}) {
  return bytes(
    'uiVertexCount2D',
    ints(3),
    tape ? '' : bytes('baRest', floats(0, 0, 100, 0, 100, 100)),
    'uiTriangleCount',
    ints(1),
    'baTri',
    ints(0, 1, 2),
    'uiBaseTriangleCount',
    ints(1),
    'uiBaseVertexCount',
    ints(3),
    'baTex',
    tape ? floats(400, 200, 500, 300, 400, 300) : floats(0, 0, 100, 0, 100, 100),
    posed
      ? bytes(
          'baPosition3D',
          tape
            ? floats(0, 0, 0, 100, 100, 10, 0, 100, 10)
            : floats(0, 0, 0, 100, 0, 0, 100, 100, 10),
          'bNormalFlippedPattern',
        )
      : '',
  );
}
test('triangle-first panels keep their own pose and include tapes without a rest field', async () => {
  const pieces = decodePatterns(bytes(record({ posed: false }), record(), record({ tape: true })));
  assert.deepEqual(
    pieces.map((p) => p.id),
    ['pattern-2', 'pattern-3'],
  );
  assert.deepEqual(pieces[1].rest, pieces[1].texture);
  assert.ok(Math.abs(pieces[1].rest[0] - 0.4) < 1e-6);
  const mesh = await panelMesh(pieces, undefined, { width: 1, height: 1 });
  assert.equal(mesh.points.length / 3, 6);
  assert.equal(mesh.uv.length, 12);
  assert.equal(mesh.patternVertices.length, 6);
  const topology = buildTopology(mesh.points, mesh.triangles);
  assert.equal(topology.positions.length / 3, 4);
  assert.equal(topology.components.length, 1);
  assert.equal(topology.triangles.length, 6);
  const u = Array.from(mesh.triangles, (i) => mesh.uv[2 * i]);
  assert.ok(u.slice(0, 3).every((x) => x < 0.7));
  assert.ok(u.slice(3).every((x) => x > 0.8));
});
test('native shared print reads physical size in metres and refuses ambiguous textures', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const pack = zipSync({ 'baked_texture_a.png': png });
  const data = bytes(
    'qsNameV2_Woven_Jacquard',
    'qsFileNamebaked_texture_a.png',
    'v2PhysicalSize',
    floats(500, 750),
  );
  const print = bakedPrint(pack, data);
  assert.equal(print.width, 0.5);
  assert.equal(print.height, 0.75);
  assert.equal(print.woven, true);
  assert.deepEqual(Buffer.from(print.bytes), png);
  assert.equal(bakedPrint(pack, bytes(data, 'qsFileNamebaked_texture_b.png')), undefined);
});
test('an unnamed draped dress with a fitted bodice and flared hem is a full garment', () => {
  const g = {
    name: 'project.zprj',
    nativePanels: true,
    placement: { unit: 'm', scale: 1, yaw: 0 },
    sourcePoints: Float32Array.of(
      -0.15,
      1.44,
      0.1,
      0.15,
      1.38,
      -0.1,
      -0.27,
      0.82,
      0.22,
      0.27,
      0.82,
      -0.22,
    ),
  };
  assert.equal(suggestAnchor(g), 'bust');
  assert.equal(suggestSlot(g), 'full');
});
