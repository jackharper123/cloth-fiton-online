import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFloorAR, floorHit } from '../src/floorAR.ts';
import { motionAt, approachMotion } from '../src/cloth/motion.ts';
import { dressForm } from '../src/cloth/avatar.ts';
import { defaults } from '../src/model.ts';
import { readFile } from 'node:fs/promises';
import { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const eye = { x: 0, y: 1.6, z: 0 },
  floor = { x: 0, y: 0, z: -2 },
  up = { x: 0, y: 0, z: 0, w: 1 };
test('AR accepts a reachable floor and rejects walls, furniture and extreme distances', () => {
  assert.deepEqual(floorHit(floor, up, eye), { ...floor, yaw: 0.15 });
  assert.equal(floorHit(floor, { ...up, x: 0.707, w: 0.707 }, eye), null);
  for (const p of [{ y: 0.75 }, { z: -9 }, { z: 0 }, { z: NaN }])
    assert.equal(floorHit({ ...floor, ...p }, up, eye), null);
});
test('WebXR session scans, places without scaling, rotates, reacquires and releases tracking', async (t) => {
  const events = [],
    overlay = new EventTarget();
  const base = Object.assign(new EventTarget(), {
    getOffsetReferenceSpace: (transform) => ({ transform }),
  });
  const spaces = [];
  const xr = {
    setSession: async () => {},
    setReferenceSpaceType: (type) => assert.equal(type, 'local-floor'),
    setFramebufferScaleFactor() {},
    getReferenceSpace: () => base,
    setReferenceSpace: (s) => spaces.push(s),
  };
  let cancelled = 0;
  const session = Object.assign(new EventTarget(), {
    requestReferenceSpace: async (n) => {
      assert.equal(n, 'viewer');
      return {};
    },
    requestHitTestSource: async () => ({ cancel: () => cancelled++ }),
    end: async () => session.dispatchEvent(new Event('end')),
  });
  const ar = createFloorAR({ xr, render() {} }, (...args) => events.push(args));
  const install = (name, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  };
  install('window', { isSecureContext: true });
  install(
    'XRRigidTransform',
    class {
      constructor(position, orientation) {
        this.position = position;
        this.orientation = orientation;
      }
    },
  );
  install('navigator', {
    xr: {
      requestSession: async (mode, opts) => {
        assert.equal(mode, 'immersive-ar');
        assert.deepEqual(opts.requiredFeatures, ['local-floor', 'hit-test', 'dom-overlay']);
        assert.equal(opts.domOverlay.root, overlay);
        return session;
      },
    },
  });
  await ar.control.start(overlay);
  const state = () => events.at(-1)[0];
  assert.equal(state(), 'scanning');
  const frame = {
    getViewerPose: () => ({ transform: { position: eye } }),
    getHitTestResults: () => [
      { getPose: () => ({ transform: { position: floor, orientation: up } }) },
    ],
  };
  assert.ok(ar.scan(frame, {}));
  assert.equal(state(), 'ready');
  ar.scan({ ...frame, getViewerPose: () => null }, {});
  ar.control.place();
  assert.equal(state(), 'scanning');
  ar.scan(frame, {});
  ar.control.place();
  assert.equal(state(), 'placed');
  assert.equal(ar.scan(frame, {}), false);
  ar.control.turn(0.4);
  const transform = spaces.at(-1).transform;
  assert.deepEqual(transform.position, floor);
  assert.ok(Math.abs(Math.hypot(...Object.values(transform.orientation)) - 1) < 1e-6);
  assert.ok(Math.abs(transform.orientation.y - Math.sin(0.275)) < 1e-6);
  base.dispatchEvent(new Event('reset'));
  assert.equal(state(), 'scanning');
  assert.equal(spaces.at(-1), base);
  ar.control.exit();
  assert.equal(cancelled, 1);
  assert.equal(state(), 'off');
  assert.equal(xr.enabled, false);
  navigator.xr.requestSession = async () => {
    throw new DOMException('Denied', 'NotAllowedError');
  };
  await ar.control.start(overlay);
  assert.match(events.at(-1)[1], /declined/);
  ar.dispose();
});
for (const bodyType of ['female', 'male']) {
  test(bodyType + ' scale and ground contact across measurements and motion clips', async () => {
    const src = await readFile('public/models/' + bodyType + '.glb');
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(src).buffer, '');
    for (const height of [140, 170, 210]) {
      const model = { ...defaults, bodyType, measurements: { ...defaults.measurements, height } };
      const form = dressForm(scene, model, new Group());
      const ys = () => form.points.filter((_, i) => i % 3 === 1);
      assert.ok(Math.abs(Math.max(...ys()) - height / 100) < 1e-5);
      for (const name of ['idle', 'walk', 'run']) {
        assert.notDeepEqual(motionAt(name, 0), motionAt(name, 0.24));
        const p = form.pose(motionAt(name, 0.24));
        assert.ok(p.every(Number.isFinite));
        assert.ok(Math.abs(Math.min(...ys())) < 1e-5);
      }
    }
  });
}
test('motion blending limits joint changes when switching directly to running', () => {
  const pose = new Float32Array(16);
  approachMotion(pose, 'run', 0, 1 / 60);
  assert.ok(pose.every((v) => Math.abs(v) < 0.071));
});
