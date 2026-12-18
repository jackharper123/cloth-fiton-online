import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { readProjectPack } from '../src/cloth/projectArchive.ts';
import { importGarment } from '../src/cloth/garmentImport.ts';
import { posedOutfit, savedPose } from '../src/cloth/posedOutfit.ts';
import { suggestSlot } from '../src/cloth/outfit.ts';
import { suggestAnchor } from '../src/cloth/arrange.ts';
import { extractGarmentPack } from '../src/cloth/clo.ts';

test('a large prefixed CLO archive only reads the directory and the garment pack', async () => {
  const src = readFileSync('public/clo/competition_swimsuit.zprj');
  const pack = extractGarmentPack(src);
  const zip = zipSync({
    'ignored.avt': [new Uint8Array(80000), { level: 0 }],
    'outfit.zpac': pack,
  });
  const prefix = 400 * 1024 * 1024;
  let total = 0;
  const project = {
    name: 'large.zprj',
    size: prefix + zip.length,
    slice(start, end) {
      total += end - start;
      if (start === 0 && end <= 16) return new Blob([' ZPRJ       CLO ']);
      assert.ok(start >= prefix);
      return new Blob([zip.subarray(start - prefix, end - prefix)]);
    },
    arrayBuffer() {
      throw Error('must not read the whole project');
    },
  };
  const g = await importGarment([project]);
  assert.ok(total < zip.length + 1000);
  assert.equal(g.patterns.length, 10);
  assert.equal(g.nativePanels, true);
  g.dispose();
});
test('rejects ambiguous, oversized, truncated and damaged archive entries', async () => {
  const b = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const make = () => Buffer.from(zipSync({ 'x.zpac': [b, { level: 0 }] }));
  const two = zipSync({ 'one.zpac': b, 'two.zpac': b });
  await assert.rejects(readProjectPack(new Blob([two])), /Expected one/);
  const big = make();
  big.writeUInt32LE(67108865, big.indexOf(Buffer.from([80, 75, 1, 2])) + 24);
  await assert.rejects(readProjectPack(new Blob([big])), /64 MB/);
  await assert.rejects(readProjectPack(new Blob([make().subarray(0, -5)])), /directory/);
  const bad = make();
  bad[36] ^= 1;
  await assert.rejects(readProjectPack(new Blob([bad])), /Corrupt/);
});

function rig() {
  const fields = [];
  function bone(name, x = 0, y = 0, z = 0) {
    fields.push(
      Buffer.from('qsName' + name + 'qsTrimTypeUTF8Nonem4Matrix'),
      Buffer.from(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]).buffer),
    );
  }
  for (const sign of [-1, 1]) {
    const s = sign < 0 ? 'Right_' : 'Left_';
    bone(s + 'thigh', sign * 100, -110);
    bone(s + 'thigh1', 0, -200);
    bone(s + 'shin', 0, -200);
    bone(s + 'ankle', 0, -390, sign * 70);
    bone(s + 'Shoulder', sign * 155);
    bone(s + 'Arm');
    bone(s + 'Arm_middle', sign * 50, -100);
    bone(s + 'ForeArm', sign * 60, -120);
    bone(s + 'ForeArm_middie', sign * 50, -100);
    bone(s + 'Hand', sign * 60, -120);
  }
  bone('Pelvis');
  bone('Spine');
  bone('Spine1', 0, 120);
  bone('Spine2', 0, 120);
  bone('Spine3', 0, 120);
  bone('Joint', 0, 1000);
  return Buffer.concat(fields);
}

test('separate upper and lower groups require a complete saved rig and stay independent of filenames', async () => {
  const bytes = rig();
  const pose = savedPose(
    bytes.toString('latin1'),
    new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
  );
  assert.ok(Math.abs(pose[1].legs.source[2].z - 0.07) < 1e-6);
  const panel = (...p) => ({
    points: Float32Array.from(p.flat()),
    indices: Uint32Array.of(0, 1, 2),
    rest: Float32Array.of(0, 0, 0.2, 0, 0.2, 0.4),
  });
  const pair = (lo, hi) => {
    const a = [-0.15, lo, -0.12],
      b = [0.15, lo, 0.12],
      c = [0.15, hi, 0.11],
      d = [-0.15, hi, -0.1];
    return [panel(a, b, c), panel(c, d, a)];
  };
  const panels = [...pair(1.01, 1.44), ...pair(0.15, 1.04)];
  const outfit = await posedOutfit(bytes, panels, 'sample.zprj');
  assert.equal(outfit.upper.panels.length, 2);
  assert.equal(outfit.lower.panels.length, 2);
  assert.equal(await posedOutfit(bytes.subarray(0, -60), panels, 'sample.zprj'), undefined);
  assert.equal(
    await posedOutfit(bytes, [...pair(0.15, 1.44), ...pair(0.15, 1.04)], 'sample.zprj'),
    undefined,
  );
  const lower = { name: 'hoodie.zprj', projectSlot: outfit.lower.slot };
  assert.equal(suggestSlot(lower), 'lower');
  assert.equal(suggestAnchor(lower), 'waist');
});

import { ClothBinding } from '../src/cloth/binding.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import * as T from 'three';
test('a rejected GPU displacement leaves the last pose intact and can resume after CPU recovery', async () => {
  const gpu = Object.getOwnPropertyDescriptor(navigator, 'gpu');
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: {} });
  const mesh = new T.Mesh(new T.PlaneGeometry(0.3, 0.35, 2, 2));
  const b = new ClothBinding([mesh], defaultSimulation);
  try {
    const before = b.solver.positions.slice();
    let reject = true;
    const stream = {
      async step() {
        if (reject) throw new DOMException('Unstable GPU step', 'UnstableStepError');
        return {
          positions: b.solver.positions.slice(),
          previous: b.solver.previous.slice(),
          loads: new Float32Array(b.solver.topology.edges.length / 2),
        };
      },
    };
    b.live = stream;
    await b.queueGPU();
    assert.ok(!b.gpuReady && !b.waiting);
    assert.deepEqual(b.solver.positions, before);
    b.update(1 / 60, [], 'fabric');
    assert.ok(b.solver.elapsed > 0);
    reject = false;
    await b.queueGPU();
    assert.ok(b.gpuReady);
    b.consumeGPU();
    b.update(1 / 60, [], 'fabric');
    assert.equal(b.gpuFrames, 1);
    reject = true;
    for (let i = 0; i < 3; i++) await b.queueGPU();
    assert.equal(b.liveBackend, 'CPU fallback');
  } finally {
    b.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
    if (gpu) Object.defineProperty(navigator, 'gpu', gpu);
    else delete navigator.gpu;
  }
});
