import * as T from 'three';
import type { ImportedGarment, GarmentPlacement } from './garmentImport.ts';
import { unitScales } from './garmentImport.ts';
import type { Slot } from '../model.ts';

type Point = T.Vector3;
function openings(garment: ImportedGarment, transform: (i: number) => Point) {
  const adj = new Map<number, number[]>();
  for (const [a, b] of garment.openEdges ?? []) {
    for (const [i, j] of [
      [a, b],
      [b, a],
    ]) {
      const list = adj.get(i);
      if (list) list.push(j);
      else adj.set(i, [j]);
    }
  }
  const seen = new Set<number>(),
    loops: Point[] = [];
  for (const id of adj.keys()) {
    if (seen.has(id)) continue;
    const center = new T.Vector3(),
      stack = [id],
      box = new T.Box3();
    let count = 0,
      simple = true;
    while (stack.length) {
      const i = stack.pop()!;
      if (seen.has(i)) continue;
      const point = transform(i);
      seen.add(i);
      center.add(point);
      box.expandByPoint(point);
      count++;
      if (adj.get(i)!.length !== 2) simple = false;
      else for (const j of adj.get(i)!) stack.push(j);
    }
    const diameter = box.getSize(new T.Vector3()).length();
    if (simple && count >= 4 && diameter > 0.045 && diameter < 0.44)
      loops.push(center.divideScalar(count));
  }
  return loops;
}

// Move paired sleeve or trouser openings onto the measured rig. A tapered
// rotation preserves length along the limb and leaves the torso unaltered.
export function fitOpenings(
  garment: ImportedGarment,
  placement: GarmentPlacement,
  slot: Slot,
  body: T.Object3D,
  yaw: number,
  skin?: Float32Array,
) {
  if (
    garment.projectSlot ||
    garment.flatAnchor ||
    (garment.credit && !garment.suit) ||
    garment.construction?.panels?.length
  )
    return;
  const up = new T.Vector3(0, 1, 0),
    angle = (placement.yaw * Math.PI) / 180;
  const translation = new T.Vector3(placement.x, placement.y, placement.z);
  const factor = unitScales[placement.unit] * placement.scale;
  const transform = (v: Point) =>
    v.multiplyScalar(factor).applyAxisAngle(up, angle).add(translation);
  if (
    skin &&
    (!garment.automatic || garment.automatic.placement === placement) &&
    slot === 'full' &&
    (garment.suit || /catsuit|jumpsuit|bodysuit|unitard/i.test(garment.name))
  ) {
    const fit = suitSections(garment, skin, yaw, angle, factor, translation);
    if (fit) return fit;
  }
  const loops = openings(garment, (i) =>
    transform(
      new T.Vector3()
        .fromArray(garment.sourcePoints, 3 * i)
        .divideScalar(unitScales[garment.placement.unit]),
    ),
  );
  const leg = slot === 'lower';
  if (loops.length < 3) return;
  const targets: { start: Point; axis: Point; rot: T.Quaternion }[] = [];
  for (const side of [-1, 1]) {
    const joint = (name: string) =>
      body
        .getObjectByName('mixamorig' + (side === 1 ? 'Left' : 'Right') + name)
        ?.getWorldPosition(new T.Vector3())
        .applyAxisAngle(up, -yaw);
    const start = joint(leg ? 'UpLeg' : 'Arm'),
      end = joint(leg ? 'Foot' : 'Hand');
    if (!start || !end) return;
    const cuff = loops
      .filter((p) =>
        leg
          ? p.x * side > 0.045 && p.y < start.y - 0.18
          : p.x * side > 0.235 && p.y > start.y - 0.69,
      )
      .sort((a, b) => (leg ? a.y - b.y : side * (b.x - a.x)))[0];
    if (!cuff) return;
    const axis = cuff.clone().sub(start),
      target = end.clone().sub(start);
    if (
      axis.length() < 0.105 ||
      axis.length() > target.length() * 1.35 ||
      axis.angleTo(target) > 1.1
    )
      return;
    targets.push({
      start,
      axis: axis.normalize(),
      rot: new T.Quaternion().setFromUnitVectors(axis, target.normalize()),
    });
  }
  const v = new T.Vector3(),
    temp = new T.Vector3(),
    q = new T.Quaternion();
  return (geometry: T.BufferGeometry) => {
    const pos = geometry.getAttribute('position'),
      arranged = new T.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let i = 0; i < pos.count; i++) {
      transform(v.fromBufferAttribute(pos, i));
      const { start, axis, rot } = targets[v.x > 0 ? 1 : 0];
      temp.subVectors(v, start);
      const along = temp.dot(axis);
      const weight =
        T.MathUtils.smoothstep(along, 0, leg ? 0.22 : 0.13) *
        (leg ? 1 : T.MathUtils.smoothstep(Math.abs(v.x), 0.14, 0.235));
      v.copy(temp.applyQuaternion(q.identity().slerp(rot, weight))).add(start);
      v.sub(translation).applyAxisAngle(up, -angle).divideScalar(factor);
      arranged.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.setAttribute('arrangement', arranged);
  };
}

// Register long fitted legs and sleeves independently. Map section centres
// in the neutral pose, retaining the garment's material rest lengths.
function suitSections(
  g: ImportedGarment,
  skin: Float32Array,
  yaw: number,
  angle: number,
  factor: number,
  translation: Point,
) {
  const up = new T.Vector3(0, 1, 0);
  const cloth: Point[] = [],
    body: Point[] = [];
  const srcScale = factor / unitScales[g.placement.unit];
  for (let j = 0; j < g.sourcePoints.length; j += 3)
    cloth.push(
      new T.Vector3()
        .fromArray(g.sourcePoints, j)
        .multiplyScalar(srcScale)
        .applyAxisAngle(up, angle),
    );
  for (let j = 0; j < skin.length; j += 3)
    body.push(new T.Vector3().fromArray(skin, j).applyAxisAngle(up, -yaw));
  const bb = new T.Box3().setFromPoints(cloth),
    height = bb.max.y - bb.min.y;
  const h = new T.Box3().setFromPoints(body).max.y / 1.7;
  if (height < 1.12 || bb.max.x - bb.min.x < 0.75) return;
  const centre = (bb.max.x + bb.min.x) / 2;
  const sleevePanels = new Set<number>();
  g.patterns?.forEach((p, i) => {
    const box = new T.Box3().setFromArray(p.points);
    if (
      (box.min.x > 0.11 || box.max.x < -0.11) &&
      box.min.y > 0.7 &&
      Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) > 0.37
    )
      sleevePanels.add(i);
  });
  const section = (x: number, y: number) =>
    y < 0.79 ? 'leg' : Math.abs(x) > 0.195 + 0.39 * (1.37 - y) && y < 1.415 ? 'arm' : 'torso';
  const cy = (y: number) => 1.46 + ((y - bb.max.y) * 1.44) / height;
  const sleeveBands = new Map<number, T.Box3>();
  for (const m of sleevePanels) {
    const p = g.patterns![m].points;
    for (let i = 0; i < p.length; i += 3) {
      const x = Math.abs(p[i] * srcScale - centre) - 0.175,
        dy = 1.37 - cy(p[i + 1] * srcScale);
      const band = Math.round((0.61 * x + 0.792 * dy) * 40);
      const sample = new T.Vector3(0.792 * x - 0.61 * dy, 0, p[i + 2] * srcScale);
      for (let j = band - 1; j <= band + 1; j++) {
        if (!sleeveBands.has(j)) sleeveBands.set(j, new T.Box3());
        sleeveBands.get(j)!.expandByPoint(sample);
      }
    }
  }
  const targets = new Map<string, T.Box3>(),
    sources = new Map<string, T.Box3>();
  const index = (v: Point, src: boolean) => {
    const x = src ? v.x - centre : v.x,
      y = src ? cy(v.y) : v.y / h;
    const kind = section(x, y),
      side = kind === 'torso' ? 0 : Math.sign(x);
    const mapped = src ? (kind === 'leg' ? 0.79 + (y - 0.79) * 0.88 : y) : y;
    return { id: kind + side + '/', row: Math.round(mapped * 40), y: mapped, kind };
  };
  for (const [points, map, src] of [
    [cloth, sources, true],
    [body, targets, false],
  ] as const) {
    for (const point of points) {
      const { id, row } = index(point, src);
      for (let j = row - 2; j <= row + 2; j++) {
        const key = id + j;
        if (!map.has(key)) map.set(key, new T.Box3());
        map.get(key)!.expandByPoint(point);
      }
    }
  }
  const a = new T.Vector3(),
    b = new T.Vector3(),
    v = new T.Vector3();
  return (geometry: T.BufferGeometry) => {
    const pos = geometry.getAttribute('position'),
      out = new T.Float32BufferAttribute(new Float32Array(3 * pos.count), 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).multiplyScalar(factor).applyAxisAngle(up, angle);
      const { id, row, y, kind: region } = index(v, true),
        from = sources.get(id + row),
        to = targets.get(id + row);
      const coords = geometry.userData.construction?.coords?.[i] as number[] | undefined;
      const sleeve = coords?.some((k, j) => j % 3 === 0 && sleevePanels.has(k));
      const kind =
        sleevePanels.size && coords
          ? sleeve
            ? 'arm'
            : region === 'arm'
              ? 'torso'
              : region
          : region;
      if (kind === 'arm') {
        const sign = Math.sign(v.x - centre);
        const x = Math.abs(v.x - centre) - 0.175,
          dy = 1.37 - y;
        const along = Math.max(0, 0.61 * x + 0.792 * dy);
        const mid = sleeveBands.get(Math.round(along * 40))?.getCenter(a);
        const r = 0.792 * x - 0.61 * dy - (mid?.x ?? 0);
        const depth = v.z - (mid?.z ?? 0);
        const direction = Math.atan2(0.304, 0.385);
        const axis = 0.49 * Math.min(1, along / 0.65);
        const z = -0.012 + 0.036 * Math.max(0, (axis - 0.24) / 0.25);
        const dist = Math.hypot(r, depth) || 0.001;
        const radius = Math.max(0.052, 0.072 - 0.037 * axis);
        const scale = Math.max(1, radius / dist);
        v.x = sign * (0.165 + Math.sin(direction) * axis + Math.cos(direction) * r * scale);
        v.y = (1.369 - Math.cos(direction) * axis + Math.sin(direction) * r * scale) * h;
        v.z = z + depth * scale;
      } else if (from && to) {
        from.getCenter(a);
        to.getCenter(b);
        const gain = kind === 'torso' ? 1.04 : 1.13;
        v.x = b.x + (v.x - a.x) * gain;
        v.z = b.z + (v.z - a.z) * gain;
      } else v.x -= centre;
      if (kind !== 'arm') v.y = y * h;
      v.sub(translation).applyAxisAngle(up, -angle).divideScalar(factor);
      out.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.setAttribute('arrangement', out);
  };
}
