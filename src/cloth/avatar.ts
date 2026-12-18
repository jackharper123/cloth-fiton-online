import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import type { ModelState } from '../model.ts';
import type { Region } from './fit.ts';
// Apply circumferential changes in the rest pose before skinning. Keep
// limb centre lines independent of girth, and preserve the floor datum.
function shape(mesh: THREE.SkinnedMesh, m: ModelState['measurements']) {
  const g = mesh.geometry,
    p = g.attributes.position;
  const smooth = THREE.MathUtils.smoothstep;
  const blend = (a: number, b: number, w: number) => a + (b - a) * w;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      side = Math.sign(x);
    let arm = 0,
      leg = 0;
    for (let j = 0; j < 4; j++) {
      const name = mesh.skeleton.bones[g.attributes.skinIndex.getComponent(i, j)].name;
      const w = g.attributes.skinWeight.getComponent(i, j);
      if (/Arm|Hand/.test(name)) arm += w;
      else if (/Leg|Foot/.test(name)) leg += w;
    }
    const u = Math.abs(x);
    let girth = blend(m.hips / 96, m.waist / 68, smooth(y, 0.91, 1.075));
    girth = blend(girth, m.chest / 88, smooth(y, 1.075, 1.285));
    girth = blend(girth, m.neck / 34, smooth(y, 1.32, 1.475));
    girth = blend(girth, 1, smooth(y, 1.48, 1.57));
    const legScale = 1 + (m.thigh / 54 - 1) * smooth(y, 0.44, 0.7);
    const centre = side * (0.109 - 0.013 * smooth(y, 0.49, 0.91));
    const size = 1 + (m.arm / 27 - 1) * smooth(y, 1.02, 1.26);
    const extent = 1 + (m.sleeve / 72 - 1) * smooth(u, 0.16, 0.46);
    const d = (u - 0.172) * 0.8 + (1.405 - y) * 0.6;
    const ax = 0.172 + 0.8 * d,
      ay = 1.405 - 0.6 * d;
    const armX = side * (0.172 + (ax - 0.172) * extent + (u - ax) * size);
    const armY = 1.405 + (ay - 1.405) * extent + (y - ay) * size;
    p.setXYZ(
      i,
      blend(blend(x * girth, centre + (x - centre) * legScale, leg), armX, arm),
      blend(y, armY, arm),
      z * blend(blend(girth, legScale, leg), size, arm),
    );
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

export function dressForm(
  template: THREE.Group,
  model: ModelState,
  root: THREE.Group,
  neutral = false,
  wireframe = false,
) {
  const body = cloneSkeleton(template);
  const m = model.measurements;
  const skins: THREE.SkinnedMesh[] = [];
  const bones: { bone: THREE.Bone; rest: THREE.Quaternion; kind: string; side: number }[] = [];
  const regions: Region[] = [];
  const faces: number[] = [];
  const skin = new THREE.Color(neutral ? '#dadce2' : model.skin);

  const h = m.height / 175;
  root.scale.set(1, h, 1);
  root.position.y = 0;
  body.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) {
      skins.push(o);
      o.geometry = o.geometry.clone();
      // The fitted base shares the form's colour. Its matte finish and
      // coverage follow the bind pose, independently of the outer cloth.
      const material = new THREE.MeshStandardMaterial({
        color: skin,
        roughness: 0.73,
        wireframe: false,
      });
      material.onBeforeCompile = (shader) => {
        shader.uniforms.showLining = { value: wireframe ? 1 : 0 };
        shader.vertexShader =
          'attribute vec2 lining; varying vec2 vLining;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n vLining = lining;',
          );
        shader.fragmentShader =
          'varying vec2 vLining; uniform float showLining;\n' +
          shader.fragmentShader.replace(
            '#include <roughnessmap_fragment>',
            `
            #include <roughnessmap_fragment>
            float baseCover = smoothstep(0.63, 0.64, vLining.x)
              * (1.0 - smoothstep(1.39, 1.40, vLining.x))
              * smoothstep(0.25, 0.75, vLining.y);
            roughnessFactor = mix(roughnessFactor, 0.89, baseCover);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.48, 0.51, 0.56), showLining * baseCover);
          `,
          );
      };
      o.material = material;
      o.castShadow = o.receiveShadow = true;
      shape(o, m);
    }
    if (o instanceof THREE.Bone) {
      const name = o.name;
      const kind = name.endsWith('UpLeg')
        ? 'thigh'
        : name.endsWith('Leg')
          ? 'knee'
          : name.endsWith('ForeArm')
            ? 'elbow'
            : name.endsWith('Arm')
              ? 'arm'
              : name.endsWith('Foot')
                ? 'foot'
                : name.endsWith('Hips')
                  ? 'hips'
                  : name.endsWith('Spine')
                    ? 'spine'
                    : '';
      if (kind)
        bones.push({
          bone: o,
          rest: o.quaternion.clone(),
          kind,
          side: name.includes('Left') ? 1 : -1,
        });
    }
  });
  body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body, true);
  const height = box.max.y - box.min.y;
  const scale = 1.75 / height;
  const center = box.getCenter(new THREE.Vector3());
  body.scale.multiplyScalar(scale);
  body.position.set(-center.x * scale, -box.min.y * scale, 0);
  body.updateMatrixWorld(true);

  const p = new THREE.Vector3();
  for (const mesh of skins) {
    const geo = mesh.geometry,
      offset = regions.length;
    const count = geo.attributes.position.count;
    const lining = new THREE.BufferAttribute(new Float32Array(2 * count), 2);
    const indices = geo.attributes.skinIndex,
      weights = geo.attributes.skinWeight;
    mesh.skeleton.update();
    for (let i = 0; i < (geo.index?.count ?? count); i++)
      faces.push(offset + (geo.index ? geo.index.getX(i) : i));
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      let dominant = 0;
      for (let c = 1; c < 4; c++)
        if (weights.getComponent(i, c) > weights.getComponent(i, dominant)) dominant = c;
      const name = mesh.skeleton.bones[indices.getComponent(i, dominant)].name;
      const arm = /Arm|Hand/.test(name);
      regions.push(
        arm
          ? 'Arms'
          : p.y < 0.56
            ? 'Calves'
            : p.y < 0.82
              ? 'Thighs'
              : p.y < 1
                ? 'Hips'
                : p.y < 1.17
                  ? 'Waist'
                  : p.y < 1.5
                    ? 'Chest'
                    : 'Other',
      );
      // Interpolate height before evaluating the edge so it runs smoothly
      // across triangles, even on the low-resolution chest and thighs.
      lining.setXY(i, p.y, arm ? 0 : 1);
    }
    geo.setAttribute('lining', lining);
  }
  root.add(body);
  root.updateMatrixWorld(true);
  const points = new Float32Array(regions.length * 3);
  // Bind coordinates and skin weights stay fixed for this measured body.
  // Cache the sparse influences and compute each bone transform once per pose.
  const palettes = skins.map((mesh) => {
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
    const count = position.count;
    const base = new Float64Array(3 * count),
      start = new Uint32Array(count + 1);
    const weights: number[] = [],
      indices: number[] = [];
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(position, i)
        .applyMatrix4(mesh.bindMatrix)
        .toArray(base, 3 * i);
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j);
        if (w) {
          weights.push(w);
          indices.push(skinIndex.getComponent(i, j));
        }
      }
      start[i + 1] = weights.length;
    }
    return {
      mesh,
      base,
      start,
      weights,
      indices,
      matrices: mesh.skeleton.bones.map(() => new THREE.Matrix4()),
    };
  });
  const transformed = new THREE.Vector3();
  function sample() {
    let k = 0;
    for (const { mesh, base, start, weights, indices, matrices } of palettes) {
      const { bones, boneInverses } = mesh.skeleton;
      for (let j = 0; j < bones.length; j++)
        matrices[j].multiplyMatrices(bones[j].matrixWorld, boneInverses[j]);
      for (let i = 0; i < start.length - 1; i++) {
        p.set(0, 0, 0);
        for (let j = start[i]; j < start[i + 1]; j++) {
          transformed.fromArray(base, 3 * i).applyMatrix4(matrices[indices[j]]);
          p.addScaledVector(transformed, weights[j]);
        }
        p.applyMatrix4(mesh.bindMatrixInverse).applyMatrix4(mesh.matrixWorld).toArray(points, k);
        k += 3;
      }
    }
    return points;
  }
  function pose(frame: Float32Array) {
    for (const { bone, kind, side, rest } of bones) {
      const i = side === 1 ? 0 : 6;
      if (kind === 'hips') bone.rotation.set(0, frame[12], 0);
      else if (kind === 'spine') bone.rotation.set(frame[14], frame[13], frame[15]);
      else if (kind === 'arm') bone.rotation.set(frame[i + 3], 0, side * frame[i + 5]);
      else if (kind === 'elbow')
        bone.quaternion.setFromAxisAngle(
          new THREE.Vector3(-0.79, -side * 0.613, 0).normalize(),
          frame[i + 4],
        );
      else bone.rotation.set(frame[i + (kind === 'thigh' ? 0 : kind === 'knee' ? 1 : 2)], 0, 0);
      bone.quaternion.multiply(rest);
    }
    root.position.y = 0;
    root.updateMatrixWorld(true);
    sample();
    let min = Infinity;
    for (let k = 1; k < points.length; k += 3) min = Math.min(min, points[k]);
    root.position.y = -min;
    root.updateMatrixWorld(true);
    for (let k = 1; k < points.length; k += 3) points[k] -= min;
    return points;
  }
  const arms = bones
    .filter((b) => b.kind === 'elbow')
    .flatMap(({ bone }) => {
      const hand = bone.children.find((c) => c.name.endsWith('Hand'));
      return hand ? [{ elbow: bone, wrist: hand }] : [];
    });
  return { arms, body, points: sample(), pose, faces: new Uint32Array(faces), regions };
}
