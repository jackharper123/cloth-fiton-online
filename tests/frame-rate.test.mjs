import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { MeshBVH, ExtendedTriangle } from 'three-mesh-bvh';
import { SimulationRate } from '../src/cloth/frameRate.ts';
import { TriangleBounds } from '../src/cloth/overlap.ts';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressForm } from '../src/cloth/avatar.ts';
import { motionAt } from '../src/cloth/motion.ts';
import { defaults } from '../src/model.ts';

test('cached skin transforms follow the visible walking mannequin at measured scale', async () => {
  for (const bodyType of ['male', 'female']) {
    const data = readFileSync('public/models/' + bodyType + '.glb');
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '');
    const root = new T.Group();
    root.rotation.y = -0.15;
    const model = {
      ...defaults,
      bodyType,
      measurements: { ...defaults.measurements, height: 163 },
    };
    const person = dressForm(scene, model, root);
    for (const clip of ['walk', 'run']) {
      const points = person.pose(motionAt(clip, 0.23));
      let offset = 0;
      const p = new T.Vector3(),
        q = new T.Vector3();
      person.body.traverse((mesh) => {
        if (!mesh.isSkinnedMesh) return;
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
          q.fromArray(points, offset);
          assert.ok(p.distanceTo(q) < 0.000001);
          offset += 3;
        }
      });
      assert.equal(offset, points.length);
    }
  }
});

test('simulation fps counts accepted steps and charges contact holds and GPU wait time', () => {
  const r = new SimulationRate();
  for (let i = 0; i <= 80; i++) r.sample(i * 25, i % 2 === 0);
  assert.equal(r.fps, 20);
  r.sample(2200, true);
  assert.equal(r.fps, 18.5);
  r.reset();
  assert.equal(r.fps, undefined);
  r.sample(9000, true);
  r.sample(10000, false);
  assert.equal(r.fps, 0);
});

function mesh(shift) {
  const g = new T.PlaneGeometry(2, 2, 10, 9);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 4 + shift) * 0.23 + shift * 0.1);
  const tree = new MeshBVH(g, { maxLeafTris: 4 });
  const b = new TriangleBounds(tree);
  const triangles = () => {
    const result = [];
    for (let i = 0; i < g.index.count; i += 3) {
      const t = new ExtendedTriangle();
      t.a.fromBufferAttribute(p, g.index.getX(i));
      t.b.fromBufferAttribute(p, g.index.getX(i + 1));
      t.c.fromBufferAttribute(p, g.index.getX(i + 2));
      result.push(t);
    }
    return result;
  };
  return { b, p, triangles };
}
test('refitted contact queries agree with exhaustive closest triangles and distance limits', () => {
  const { b, p, triangles } = mesh(0);
  p.setZ(44, 0.62);
  b.update();
  const faces = triangles(),
    q = new T.Vector3();
  const hit = { point: new T.Vector3(), distance: 0, faceIndex: -1 };
  for (let i = 0; i < 130; i++) {
    const v = new T.Vector3(Math.sin(i * 13), Math.cos(i * 7), Math.sin(i * 3));
    const distance = Math.min(...faces.map((t) => v.distanceTo(t.closestPointToPoint(v, q))));
    assert.ok(b.closest(v, hit, 2));
    assert.ok(Math.abs(hit.distance - distance) < 1e-8);
    assert.equal(b.closest(v, hit, distance * 0.99), false);
  }
});
test('layer repair checks every changed crossing, including movement on both surfaces', () => {
  const a = mesh(0),
    b = mesh(1);
  const pairs = (partial) => {
    const actual = [];
    a.b.visit(
      b.b,
      (x, y, i, j) => {
        if (x.intersectsTriangle(y)) actual.push(i + ':' + j);
      },
      partial,
      true,
    );
    return actual;
  };
  const key = (i, j) => i + ':' + j;
  function expected() {
    const all = [],
      second = b.triangles();
    a.triangles().forEach((x, i) =>
      second.forEach((y, j) => {
        if (x.intersectsTriangle(y)) all.push(key(i, j));
      }),
    );
    return all;
  }
  const prior = pairs(false);
  assert.ok(prior.length);
  assert.deepEqual(prior.sort(), expected().sort());
  const dirty = new Uint8Array(a.p.count);
  a.p.setZ(17, 0.9);
  dirty[17] = 1;
  b.p.setZ(105, -0.9);
  dirty[105] = 1;
  a.b.update(dirty);
  b.b.update(dirty);
  const candidates = pairs(true);
  const all = expected();
  assert.deepEqual(pairs(false).sort(), all.sort());
  const added = all.filter((pair) => !prior.includes(pair));
  assert.ok(added.length);
  for (const pair of added) assert.ok(candidates.includes(pair));
});
