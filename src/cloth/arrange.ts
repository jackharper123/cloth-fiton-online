import { unitScales } from './garmentImport.ts';
import type { GarmentPlacement, ImportedGarment } from './garmentImport.ts';
import { buildField, cell, width, depth, scoreCPU, scoreOffset } from './placementField.ts';
import type { PlacementBody, PlacementJob } from './placementField.ts';

export type Anchor = 'shoulders' | 'waist' | 'bust';
export type Compute = (job: PlacementJob, signal: AbortSignal) => Promise<Uint32Array>;
export type Arrangement = {
  placement: GarmentPlacement;
  backend: 'WebGPU' | 'CPU';
  fallback: boolean;
  candidates: number;
};

function dimensions(garment: ImportedGarment, placement: GarmentPlacement) {
  const factor =
    (placement.scale * unitScales[placement.unit]) / unitScales[garment.placement.unit];
  const yaw = (placement.yaw * Math.PI) / 180,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const p = garment.sourcePoints;
  const rotated = new Float64Array(p.length);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    rotated[i] = (c * p[i] + s * p[i + 2]) * factor;
    rotated[i + 1] = p[i + 1] * factor;
    rotated[i + 2] = (c * p[i + 2] - s * p[i]) * factor;
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], rotated[i + k]);
      max[k] = Math.max(max[k], rotated[i + k]);
    }
  }
  return { rotated, min, max, span: max.map((x, k) => x - min[k]) };
}
export function importSize(garment: ImportedGarment, placement: GarmentPlacement) {
  return dimensions(garment, placement).span;
}

// A suggested anchor is always editable. A centered export has no reliable
// floor datum, so default to the shoulder line unless it looks like a skirt.
export function suggestAnchor(garment: ImportedGarment): Anchor {
  if (garment.projectSlot) return garment.projectSlot === 'lower' ? 'waist' : 'shoulders';
  if (garment.construction?.anchor) return garment.construction.anchor;
  if (garment.flatAnchor) return garment.flatAnchor as Anchor;
  const { min, max, span } = dimensions(garment, garment.placement);
  if (/skirt|pants|trouser|jeans|shorts|leggings/i.test(garment.name)) return 'waist';
  if (/shirt|blouse|hoodie|sweater|jacket|coat/i.test(garment.name)) return 'shoulders';
  if (min[1] >= 0 && max[1] > 0.8 && max[1] < 1.18) return 'waist';
  // A strapless bodice can have a closed facing around its neckline and
  // open edges along a zipper. Detect the fitted top and flared hem from
  // the saved shape even if the file has no garment name or clean loops.
  if (garment.nativePanels && span[1] > 0.48 && span[0] > 0.4 && max[1] > 1.2 && min[1] < 1.02) {
    let left = Infinity,
      right = -Infinity,
      front = -Infinity,
      back = Infinity;
    const p = garment.sourcePoints;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] < max[1] - 0.18) continue;
      left = Math.min(left, p[i]);
      right = Math.max(right, p[i]);
      front = Math.max(front, p[i + 2]);
      back = Math.min(back, p[i + 2]);
    }
    const width = right - left;
    if (width > 0.19 && width < 0.39 && span[0] > width * 1.35 && span[2] > (front - back) * 1.25)
      return 'bust';
  }
  if (garment.tube && span[1] > 0.65 && max[1] > 1.2) return 'bust';
  if (max[1] > 1.2 || span[0] > 0.58) return 'shoulders';
  return span[1] < 0.52 ? 'waist' : 'shoulders';
}
export function placementSearch(
  garment: ImportedGarment,
  placement: GarmentPlacement,
  body: PlacementBody,
  anchor: Anchor,
) {
  const { rotated: p, span, max } = dimensions(garment, placement);
  if (garment.closed)
    throw Error(
      'A closed mesh cannot be arranged automatically. Export Thin from CLO or place it manually.',
    );
  if (span[1] < 0.14 || span[0] < 0.12 || span[2] < 0.05 || Math.max(...span) > 2.8)
    throw Error(
      'Check units and facing. Use an upright, draped garment or place this mesh manually.',
    );
  // Estimate the center from the top band so an asymmetric train cannot move
  // the neckline. Preserve the rest mesh, including the user-selected scale.
  let left = Infinity,
    right = -Infinity,
    front = -Infinity,
    back = Infinity;
  const band = Math.min(0.24, span[1] * 0.38);
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < max[1] - band) continue;
    left = Math.min(left, p[i]);
    right = Math.max(right, p[i]);
    back = Math.min(back, p[i + 2]);
    front = Math.max(front, p[i + 2]);
  }
  // The upper edge of a shaped strapless bodice sits above the bust line.
  // Flat wraps and unshaped tubes use the existing straight-band datum.
  const bust = garment.nativePanels && !garment.flatAnchor && !garment.tube ? 0.79 : 0.735;
  const target = body.height * (anchor === 'shoulders' ? 0.861 : anchor === 'bust' ? bust : 0.592);
  const base =
    garment.projectSlot && placement.yaw === 0 && placement.unit === 'm' && placement.scale === 1
      ? [0, (body.height - 1.7) * (garment.projectSlot === 'lower' ? 0.59 : 0.81), 0]
      : [-(left + right) / 2, target - max[1], -(front + back) / 2];
  // Preserve the known placement of the native projects at reference height.
  // Change height by translating the anchor only.
  if (
    garment.credit &&
    !garment.suit &&
    placement.unit === 'm' &&
    placement.scale === 1 &&
    placement.yaw === 0 &&
    anchor === 'shoulders' &&
    max[1] + garment.placement.y > 1.2
  ) {
    base[0] = garment.placement.x;
    base[1] = garment.placement.y + (body.height - 1.7) * 0.861;
    base[2] = garment.placement.z;
  }
  const points = new Int32Array((p.length / 3) * 4);
  for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
    points[j] = Math.round((p[i] + base[0]) / cell) + width / 2;
    points[j + 1] = Math.round((p[i + 1] + base[1]) / cell);
    points[j + 2] = Math.round((p[i + 2] + base[2]) / cell) + depth / 2;
  }
  const offsets: number[] = [];
  // A recovered pose already aligns the cuffs and the ankles. Large
  // whole-body shifts can place a narrow cuff through an elbow.
  const range = garment.projectSlot ? 1 : 5;
  const lateral = Math.min(range, 3);
  for (let x = -lateral; x <= lateral; x++)
    for (let y = -range; y <= range; y++)
      for (let z = -range; z <= range; z++) offsets.push(x, y, z, 0);
  return { job: { field: buildField(body), points, offsets: Int32Array.from(offsets) }, base };
}

function bestOffset(cost: Uint32Array, job: PlacementJob) {
  let best = Infinity,
    index = 0;
  const a = job.offsets;
  for (let i = 0; i < cost.length; i++) {
    const x = a[4 * i],
      y = a[4 * i + 1],
      z = a[4 * i + 2];
    // Regularize a rigid translation, particularly lateral drift or a
    // floating waistband, even when multiple candidates have zero overlap.
    const loss =
      cost[i] + (job.points.length / 4) * (0.035 * x * x + 0.016 * y * y + 0.009 * z * z);
    if (loss < best) {
      best = loss;
      index = i;
    }
  }
  return index;
}

export async function arrangeGarment(
  garment: ImportedGarment,
  placement: GarmentPlacement,
  body: PlacementBody,
  anchor: Anchor,
  compute?: Compute,
): Promise<Arrangement> {
  const { job, base } = placementSearch(garment, placement, body, anchor);
  const candidates = job.offsets.length / 4;
  let backend: Arrangement['backend'] = 'CPU';
  let index: number | undefined;
  let fallback = false;
  if (compute || (typeof navigator !== 'undefined' && navigator.gpu)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const score = compute ?? (await import('./placementGPU.ts')).scoreGPU;
      const stopped = new Promise<never>((_, reject) => {
        controller.signal.throwIfAborted();
        controller.signal.addEventListener('abort', () => reject(Error('GPU timeout')), {
          once: true,
        });
      });
      const costs = await Promise.race([score(job, controller.signal), stopped]);
      if (costs.length !== candidates) throw Error('Invalid score count');
      const winner = bestOffset(costs, job);
      for (const i of [0, candidates >> 1, candidates - 1, winner])
        if (costs[i] !== scoreOffset(job, i)) throw Error('Inconsistent placement score');
      backend = 'WebGPU';
      index = winner;
    } catch {
      fallback = true;
    } finally {
      clearTimeout(timer);
    }
  }
  index ??= bestOffset(scoreCPU(job), job);
  const [x, y, z] = base.map((v, k) => v + job.offsets[index * 4 + k] * cell);
  return { placement: { ...placement, x, y, z }, backend, candidates, fallback };
}
