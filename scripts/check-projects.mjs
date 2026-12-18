import { openAsBlob } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { arrangeGarment, suggestAnchor } from '../src/cloth/arrange.ts';

import { importGarment, unitScales } from '../src/cloth/garmentImport.ts';
import { dressForm } from '../src/cloth/avatar.ts';
import { SkinContact } from '../src/cloth/surface.ts';
import { ClothBinding } from '../src/cloth/binding.ts';
import { defaultSimulation } from '../src/cloth/solver.ts';
import { defaults } from '../src/model.ts';
const templates = {};
for (const type of ['female', 'male']) {
  const bytes = fs.readFileSync('public/models/' + type + '.glb');
  templates[type] = (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene;
}
function avatar(type = 'female', height = 170) {
  const root = new T.Group();
  root.rotation.y = -0.15;
  const person = dressForm(
    templates[type],
    { ...defaults, bodyType: type, measurements: { ...defaults.measurements, height } },
    root,
  );
  return {
    root,
    person,
    body: {
      points: person.points.slice(),
      faces: person.faces,
      height: height / 100,
      yaw: root.rotation.y,
    },
  };
}

import { motionAt, approachMotion } from '../src/cloth/motion.ts';
import { fitOpenings } from '../src/cloth/poseFit.ts';
import { suggestSlot } from '../src/cloth/outfit.ts';
for (const file of process.argv.slice(2)) {
  for (const type of ['female', 'male']) {
    try {
      const { root, person, body } = avatar(type);
      const input = await openAsBlob(file);
      Object.defineProperty(input, 'name', { value: file.replaceAll('\\', '/').split('/').pop() });
      const g = await importGarment([input]);
      const meshes = [];
      let adapt;
      let split = -1;
      for (const item of [g, g.matchingLower].filter(Boolean)) {
        const { placement: p } = await arrangeGarment(
          item,
          item.placement,
          body,
          suggestAnchor(item),
        );
        if (process.env.PROGRESS) console.log(item.projectSlot, p);
        const factor = unitScales[p.unit] * p.scale;
        const group = item.group;
        group.scale.set(factor, (factor * 175) / 170, factor);
        group.position.set(p.x, (p.y * 175) / 170, p.z);
        group.rotation.y = (p.yaw * Math.PI) / 180;
        adapt = fitOpenings(
          item,
          p,
          suggestSlot(item),
          person.body,
          root.rotation.y,
          person.points,
        );
        if (adapt) for (const child of group.children) adapt(child.geometry);
        root.add(group);
        if (item === g.matchingLower) split = meshes.length;
        meshes.push(...group.children);
      }
      root.updateMatrixWorld(true);
      const b = new ClothBinding(
        meshes,
        {
          ...defaultSimulation,
          fabric: g.fabricHint ?? 'knit',
          bottomFabric: g.matchingLower?.fabricHint ?? 'cotton',
          selfCollision: true,
        },
        split,
      );
      b.attach(person.body, body.height);
      const s = b.solver,
        skin = (s.surface = new SkinContact(s, person.points.slice(), person.faces));
      let failures = 0,
        retries = 0,
        peak = 0;
      const walk = motionAt('walk', 0.22);
      const motion = motionAt('stand', 0);
      const frames = Number(process.env.MOTION_FRAMES) || 18;
      for (let j = 0; j < frames; j++) {
        if (process.env.PROGRESS) console.log(file, type, j, skin.intersections);
        const before = s.positions.slice();
        if (j >= 6)
          skin.move(
            person.pose(
              frames > 18
                ? approachMotion(motion, j < frames / 2 ? 'walk' : 'run', j / 60, 1 / 60)
                : walk.map((x) => (x * (j - 5)) / 12),
            ),
          );
        b.update(1 / 60, [], 'fabric', () => {
          if (j && skin.intersections) {
            retries++;
            skin.retry(before);
          }
        });
        assert.ok(s.positions.every(Number.isFinite));
        if (skin.intersections) failures++;
        peak = Math.max(peak, s.stats().meanStrain);
      }
      const visible = meshes.some((mesh) => {
        const copy = mesh.geometry.clone();
        copy.boundsTree = new MeshBVH(copy);
        const hit = skin.skin.intersectsGeometry(copy, mesh.matrixWorld);
        copy.dispose();
        return hit;
      });
      console.log(
        file,
        type,
        'panels',
        (g.patterns?.length ?? 0) + (g.matchingLower?.patterns?.length ?? 0),
        'pieces',
        meshes.length,
        'align',
        !!adapt,
        'failed frames',
        failures,
        'retries',
        retries,
        'final overlap',
        visible,
        'peak mean strain',
        peak.toFixed(4),
      );
      if (visible || failures) process.exitCode = 1;
      b.dispose();
      g.matchingLower?.dispose();
      g.dispose();
    } catch (error) {
      console.error(file, type, error.message);
      process.exitCode = 1;
    }
  }
}
