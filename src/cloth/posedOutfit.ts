import * as T from 'three';
import { buildTopology } from './topology.ts';
import { panelMesh, type Panel } from './clo.ts';
type Point = T.Vector3;
type Chain = [Point, Point, Point];
type Limb = { source: Chain; target: Chain };
export type ProjectPiece = {
  mesh: T.Mesh;
  slot: 'upper' | 'lower';
  panels: Panel[];
  warning: string;
};

// Some CLO projects store several poses in the PAC. Read only complete
// skeletons, preserving the last saved pose. Coordinates are in millimetres.
export function savedPose(text: string, view: DataView) {
  const local = new Map<string, T.Matrix4>();
  let saved: Map<string, T.Matrix4> | undefined;
  for (const m of text.matchAll(
    /qsName((?:Left_|Right_)(?:Shoulder|Arm|Arm_middle|ForeArm|ForeArm_middie|Hand|thigh|thigh1|shin|ankle)|Spine[123]?|Pelvis|Joint)qsTrimTypeUTF8/g,
  )) {
    const field = text.slice(m.index!, m.index! + 320).indexOf('m4Matrix');
    const start = m.index! + field + 8;
    if (field < 0 || start + 64 > view.byteLength) continue;
    const a = Array.from({ length: 16 }, (_, i) => view.getFloat32(start + 4 * i, true));
    if (!a.every((v) => Number.isFinite(v) && Math.abs(v) < 10000) || Math.abs(a[15] - 1) > 0.001)
      continue;
    local.set(m[1], new T.Matrix4().fromArray(a));
    if (m[1] === 'Joint') {
      if (local.size === 26) saved = new Map(local);
      local.clear();
    }
  }
  if (!saved) return;
  const path = (side: string, names: string[]) => {
    const matrix = new T.Matrix4();
    return names.map((name) => {
      matrix.multiply(saved!.get(name) ?? saved!.get(side + name)!);
      return new T.Vector3().setFromMatrixPosition(matrix).multiplyScalar(0.001);
    });
  };
  const limbs = [];
  for (const sign of [-1, 1]) {
    const side = sign < 0 ? 'Right_' : 'Left_';
    const arm = path(side, [
      'Joint',
      'Spine',
      'Spine1',
      'Spine2',
      'Spine3',
      'Shoulder',
      'Arm',
      'Arm_middle',
      'ForeArm',
      'ForeArm_middie',
      'Hand',
    ]);
    const leg = path(side, ['Joint', 'Pelvis', 'thigh', 'thigh1', 'shin', 'ankle']);
    const p = (x: number, y: number, z: number) => new T.Vector3(sign * x, y, z);
    // The reference form is 170 cm. Placement subsequently translates
    // the neckline and waistband for the user's measured height.
    const arms: Limb = {
      source: [arm[6], arm[8], arm[10]],
      target: [p(0.165, 1.369, -0.012), p(0.311, 1.17, -0.013), p(0.469, 0.983, 0.024)],
    };
    const legs: Limb = {
      source: [leg[2], leg[4], leg[5]],
      target: [p(0.096, 0.884, 0), p(0.109, 0.477, 0.014), p(0.135, 0.073, -0.032)],
    };
    for (const limb of [arms, legs]) {
      const [a, b, c] = limb.source;
      if (
        a.x * sign < 0.035 ||
        a.x * sign > 0.35 ||
        Math.abs(a.z) > 0.35 ||
        a.y < 0.65 ||
        a.y > 1.75 ||
        a.distanceTo(b) < 0.14 ||
        a.distanceTo(b) > 0.6 ||
        b.distanceTo(c) < 0.14 ||
        b.distanceTo(c) > 0.6
      )
        return;
    }
    limbs.push({ arms, legs });
  }
  return limbs;
}

function segment(limb: Limb, index: number) {
  const { source: s, target: t } = limb;
  const a = s[index],
    b = t[index],
    axis = s[index + 1].clone().sub(a),
    dest = t[index + 1].clone().sub(b);
  const delta = dest.length() - axis.length();
  const along = axis.clone().normalize(),
    out = dest.clone().normalize();
  const rotation = new T.Quaternion().setFromUnitVectors(along, out);
  return (point: Point) => {
    const offset = point.clone().sub(a);
    const progress = T.MathUtils.clamp(offset.dot(along) / axis.length(), 0, 1);
    return offset
      .applyQuaternion(rotation)
      .add(b)
      .addScaledVector(out, progress * delta);
  };
}
function limbTransform(limb: Limb) {
  const first = segment(limb, 0),
    second = segment(limb, 1);
  const [a, b, c] = limb.source;
  const direction = c.clone().sub(a).normalize();
  return (v: Point) =>
    first(v).lerp(
      second(v),
      T.MathUtils.smoothstep(v.clone().sub(b).dot(direction), -0.085, 0.085),
    );
}

// Require two independent meshes on opposite sides of the waist.
// A dress, a catsuit or a single garment with trim must remain one piece.
export async function posedOutfit(pac: Uint8Array, panels: Panel[], name: string) {
  const box = new T.Box3();
  for (const p of panels) box.union(new T.Box3().setFromArray(p.points));
  if (box.min.y > 0.5 || box.max.y < 1.25 || panels.length < 4) return;
  const text = new TextDecoder('latin1').decode(pac);
  const rig = savedPose(text, new DataView(pac.buffer, pac.byteOffset, pac.byteLength));
  if (!rig) return;
  const raw = await panelMesh(panels, undefined, undefined, true);
  // Compress short edges along doubled hems. Only collapse neighbours
  // along a real edge, keeping separate folds and panels independent.
  const collapse = new Set<number>();
  const edges: number[][] = [];
  for (let i = 0; i < raw.triangles.length; i++) {
    const a = raw.triangles[i],
      b = raw.triangles[i % 3 === 2 ? i - 2 : i + 1];
    if (a >= b) continue;
    const p = raw.points;
    const d = Math.hypot(
      p[3 * a] - p[3 * b],
      p[3 * a + 1] - p[3 * b + 1],
      p[3 * a + 2] - p[3 * b + 2],
    );
    if (d < 0.006) edges.push([d, a, b]);
  }
  for (const [, a, b] of edges.sort((a, b) => a[0] - b[0])) {
    if (collapse.has(a) || collapse.has(b)) continue;
    const [keep, lose] =
      raw.patternVertices[a].length >= raw.patternVertices[b].length ? [a, b] : [b, a];
    collapse.add(keep);
    collapse.add(lose);
    raw.points.copyWithin(3 * lose, 3 * keep, 3 * keep + 3);
    raw.patternVertices[lose] = raw.patternVertices[keep];
  }
  const t = buildTopology(raw.points, raw.triangles);
  const coordsByParticle: number[][] = [];
  t.renderMap.forEach((id, i) => {
    coordsByParticle[id] = raw.patternVertices[i];
  });
  const parts = t.components.map((ids) => {
    const bounds = new T.Box3(),
      pieces = new Set<number>();
    for (const i of ids) {
      bounds.expandByPoint(new T.Vector3().fromArray(t.positions, 3 * i));
      const data = coordsByParticle[i];
      for (let j = 0; j < data.length; j += 3) pieces.add(data[j]);
    }
    return { ids, bounds, pieces };
  });
  const main = parts.filter((c) => c.ids.length > (t.positions.length / 3) * 0.08);
  const top = main.find((c) => c.bounds.min.y > 0.65 && c.bounds.max.y > 1.25);
  const bottom = main.find(
    (c) => c.bounds.min.y < 0.5 && c.bounds.max.y > 0.8 && c.bounds.max.y < 1.2,
  );
  if (
    main.length !== 2 ||
    !top ||
    !bottom ||
    Math.abs(top.bounds.min.y - bottom.bounds.max.y) > 0.23
  )
    return;
  const kept = top.pieces.size + bottom.pieces.size;
  if ([...top.pieces].some((i) => bottom.pieces.has(i))) return;
  const detached = panels.length - kept;
  const view = new DataView(pac.buffer, pac.byteOffset, pac.byteLength);
  const fabricIDs = Array.from(text.matchAll(/iFabricIndex[\s\S]{4}listGrainLineInfo/g), (m) =>
    view.getInt32(m.index! + 12, true),
  );
  const colors = new Map<string, T.Color>();
  const names = Array.from(
    text.matchAll(/qsFabricNameUTF8([\w -]{1,96}?)fabricType/g),
    (m) => m[1],
  );
  for (const m of text
    .slice(0, text.indexOf('uiVertexCount2D'))
    .matchAll(/qsNameUTF8([\w -]+?)_FRONT_\d+/g)) {
    const d = text.indexOf('v4Diffuse', m.index!);
    if (d < 0 || d + 21 > pac.length || d - m.index! > 2048) break;
    const rgb = [9, 13, 17].map((n) => view.getFloat32(d + n, true));
    if (!rgb.every((n) => n >= 0 && n <= 1)) break;
    colors.set(m[1], new T.Color().setRGB(...(rgb as [number, number, number]), T.SRGBColorSpace));
  }

  const ordered = names.filter((n) => colors.has(n)).slice(-colors.size);
  function prepare(part: (typeof parts)[number], slot: ProjectPiece['slot']): ProjectPiece {
    const upper = slot === 'upper';
    const limbs = rig!.map((r) => (upper ? r.arms : r.legs));
    const warp = limbs.map((l) => (upper ? segment(l, 0) : limbTransform(l)));
    const lines = limbs.map(({ source: [a, b, c] }) => [new T.Line3(a, b), new T.Line3(b, c)]);
    const targetLines = limbs.map(({ target: [a, b, c] }) => [
      new T.Line3(a, b),
      new T.Line3(b, c),
    ]);
    const closest = new T.Vector3();
    const distance = (side: number, v: Point) =>
      Math.min(
        ...lines[side].map((line) =>
          line.closestPointToPoint(v, true, closest).distanceToSquared(v),
        ),
      );
    const center = (a: Point, b: Point) => a.clone().lerp(b, 0.5);
    const from = center(limbs[0].source[0], limbs[1].source[0]);
    const to = center(limbs[0].target[0], limbs[1].target[0]);
    const span = limbs[1].source[0].clone().sub(limbs[0].source[0]);
    const torso = new T.Quaternion().setFromUnitVectors(span.normalize(), new T.Vector3(1, 0, 0));
    const pieceIds = [...part.pieces].sort((a, b) => a - b);
    const pieces = pieceIds.map((i) => panels[i]);
    const sleeve = pieces.map((p) => {
      const b = new T.Box3().setFromArray(p.points);
      return b.min.x > from.x + 0.09 || b.max.x < from.x - 0.09;
    });
    // An animated pose can lag behind the underlying arm. Centre the
    // actual sleeve opening on its corresponding limb before expanding it.
    const cuff = limbs.map((limb, k) => {
      const vertices = [...t.boundaryVertices].filter((i) => {
        const v = new T.Vector3().fromArray(t.positions, 3 * i);
        return (
          (k ? 1 : -1) * (v.x - from.x) > 0.14 &&
          coordsByParticle[i].some((n, j) => j % 3 === 0 && sleeve[pieceIds.indexOf(n)])
        );
      });
      const axis = limb.source[1].clone().sub(limb.source[0]).normalize();
      const along = (v: Point) => v.clone().sub(limb.source[0]).dot(axis);
      const points = vertices.map((i) => new T.Vector3().fromArray(t.positions, 3 * i));
      const limit = Math.max(...points.map(along));
      const ring = points.filter((v) => along(v) > limit - 0.085);
      const mid = new T.Box3().setFromPoints(ring).getCenter(new T.Vector3());
      const length = along(mid);
      const offset = limb.source[0].clone().addScaledVector(axis, length).sub(mid);
      return (v: Point) =>
        ring.length > 5 && length > 0.13 && offset.length() < 0.16
          ? v
              .clone()
              .addScaledVector(offset, T.MathUtils.smoothstep(along(v), length - 0.12, length))
          : v;
    });
    // Reopen paired sleeve panels around the arm using their cutting
    // coordinates. Blend back to the saved folds toward the shoulder.
    const wraps = upper
      ? limbs.map(({ target: [start, elbow, hand] }, k) => {
          const sign = k ? 1 : -1;
          const bands = pieces
            .map(({ rest, points }, id) => {
              const box = new T.Box2();
              for (let j = 0; j < rest.length; j += 2)
                box.expandByPoint(new T.Vector2(rest[j], rest[j + 1]));
              return {
                rest,
                id,
                box,
                x: new T.Box3().setFromArray(points).getCenter(new T.Vector3()).x,
              };
            })
            .filter(
              ({ id, box, x }) =>
                sleeve[id] &&
                x * sign > 0 &&
                box.max.y - box.min.y > 0.14 &&
                box.max.x - box.min.x > 0.12,
            )
            .sort((a, b) => a.box.min.x - b.box.min.x);
          if (
            bands.length !== 2 ||
            Math.abs(bands[0].box.min.y - bands[1].box.min.y) > 0.025 ||
            Math.abs(bands[0].box.max.x - bands[1].box.min.x) > 0.035
          )
            return;
          const direction = elbow.clone().sub(start).normalize();
          const cross = new T.Vector3(-sign * direction.y, sign * direction.x, 0).normalize();
          const front = new T.Vector3().crossVectors(direction, cross).multiplyScalar(sign);
          return (v: Point, row: number[]) => {
            for (let j = 0; j < row.length; j += 3) {
              const idx = bands.findIndex((b) => b.id === row[j]);
              if (idx < 0) continue;
              const { box, rest } = bands[idx],
                u = row[j + 1],
                y = row[j + 2],
                hem = y - box.min.y;
              if (hem > 0.18) return;
              let left = Infinity,
                right = -Infinity;
              for (let h = 0; h < rest.length; h += 2)
                if (Math.abs(rest[h + 1] - y) < 0.009) {
                  left = Math.min(left, rest[h]);
                  right = Math.max(right, rest[h]);
                }
              if (right - left < 0.1) return;
              const f = (idx + (u - left) / (right - left)) * 0.5;
              const angle = Math.PI * 0.5 - sign * (f - 0.5) * 2 * Math.PI;
              const radius = T.MathUtils.clamp((right - left) / Math.PI, 0.078, 0.115);
              const along = box.max.y - y + 0.045;
              const mid =
                along <= start.distanceTo(elbow)
                  ? start.clone().addScaledVector(direction, along)
                  : elbow
                      .clone()
                      .addScaledVector(
                        hand.clone().sub(elbow).normalize(),
                        along - start.distanceTo(elbow),
                      );
              mid
                .addScaledVector(cross, radius * Math.cos(angle))
                .addScaledVector(front, radius * Math.sin(angle));
              v.lerp(mid, 1 - T.MathUtils.smoothstep(hem, 0.095, 0.18));
              return;
            }
          };
        })
      : [];
    const positions: number[] = [],
      indices: number[] = [],
      coords: number[][] = [];
    const remap = new Map<number, number>();
    const vote = new Map<number, number>();
    for (const i of part.ids) {
      const v = new T.Vector3().fromArray(t.positions, 3 * i);
      const row = coordsByParticle[i].map((x, k) => (k % 3 === 0 ? pieceIds.indexOf(x) : x));
      const id = fabricIDs[pieceIds[row[0]]];
      vote.set(id, (vote.get(id) ?? 0) + 1);
      const local = v.clone().sub(from).applyQuaternion(torso);
      const side = distance(1, v) < distance(0, v) ? 1 : 0;
      const weight = upper
        ? row.some((x, k) => k % 3 === 0 && sleeve[x])
          ? T.MathUtils.smoothstep(Math.abs(local.x), 0.08, 0.125)
          : 0
        : T.MathUtils.smoothstep(-local.y, 0.05, 0.21);
      const mapped = local.add(to).lerp(warp[side](upper ? cuff[side](v) : v), weight);
      // A wide sleeve can fold across the elbow when the pose changes.
      // Give the cuff clearance in the reference pose before contact projection.
      if (upper && weight > 0) {
        const centers = targetLines[side].map((line) =>
          line.closestPointToPoint(mapped, true, new T.Vector3()),
        );
        const axis =
          centers[0].distanceTo(mapped) < centers[1].distanceTo(mapped) ? centers[0] : centers[1];
        const radius = mapped.distanceTo(axis);
        if (radius < 0.082)
          mapped.addScaledVector(mapped.clone().sub(axis).normalize(), weight * (0.082 - radius));
      }
      if (upper && weight > 0) wraps[side]?.(mapped, row);
      remap.set(i, positions.length / 3);
      positions.push(...mapped.toArray());
      coords.push(row);
    }
    for (let i = 0; i < t.triangles.length; i += 3)
      if (remap.has(t.triangles[i]))
        for (let k = 0; k < 3; k++) indices.push(remap.get(t.triangles[i + k])!);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.userData.patternVertices = coords;
    const dominant = [...vote].sort((a, b) => b[1] - a[1])[0][0];
    const base =
      (fabricIDs.length === panels.length ? colors.get(ordered[dominant]) : undefined)?.clone() ??
      new T.Color('#727482');
    // Approximate diffuse-only materials under the studio lights.
    base
      .setRGB(Math.max(base.r, 0.011), Math.max(base.g, 0.011), Math.max(base.b, 0.011))
      .multiplyScalar(0.68);
    const mesh = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color: base, roughness: upper ? 0.52 : 0.85 }),
    );
    mesh.name = name;
    const warning =
      'Separated top and trousers using the saved pose. ' +
      pieces.length +
      ' panels in this piece. Estimated seams, solid fabric colours and preset physics.' +
      (detached ? ' Omitted ' + detached + ' detached details from the outfit.' : '');
    return { mesh, panels: pieces, slot, warning };
  }
  return { upper: prepare(top, 'upper'), lower: prepare(bottom, 'lower') };
}
