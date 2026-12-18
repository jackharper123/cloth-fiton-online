import { clothMargin, radialContact } from './solver.ts';
import type { ClothSolver, Collider } from './solver.ts';

export type ViewMode = 'fabric' | 'fit' | 'tension' | 'stretch';
export const regions = ['Chest', 'Waist', 'Hips', 'Arms', 'Thighs', 'Calves', 'Other'] as const;
export type Region = (typeof regions)[number];
export type Reading = { region: Region; gap: number | null; stretch: number; pull: number };
export type FitReport = {
  zones: Reading[];
  selected: Reading | null;
  overlap: number;
  contact: number;
  peakPull: number;
};
export const scales = {
  fit: {
    title: 'Body clearance',
    labels: ['Inside', 'Touch', '20 mm', '50+'],
    steps: [-5, 0, 20, 50],
    colors: ['#fa425e', '#ffb64d', '#35d7a8', '#3986ff'],
  },
  tension: {
    title: 'Edge tension',
    labels: ['0', '0.01', '0.04', '0.12 N+'],
    steps: [0, 0.01, 0.04, 0.12],
    colors: ['#3579fa', '#30d6c1', '#ffcb4d', '#ff3856'],
  },
  stretch: {
    title: 'Edge stretch',
    labels: ['0', '5', '10', '15%+'],
    steps: [0, 0.05, 0.1, 0.15],
    colors: ['#3579fa', '#30d6c1', '#ffcb4d', '#ff3856'],
  },
};
export function fitLabel(gap: number | null) {
  return gap === null
    ? 'Outside'
    : gap < -1
      ? 'Inside'
      : gap <= 2
        ? 'Touching'
        : gap < 20
          ? 'Close'
          : 'Roomy';
}

/** Signed clearance to the same padded surfaces that stop the cloth, measured in mm. */
export function bodyGap(x: number, y: number, z: number, colliders: Collider[]) {
  let nearest = Infinity,
    region: Region = 'Other';
  for (const c of colliders) {
    if (c.kind === 'capsule') {
      const u = c.b[0] - c.a[0],
        v = c.b[1] - c.a[1],
        w = c.b[2] - c.a[2];
      const dx = x - c.a[0],
        dy = y - c.a[1],
        dz = z - c.a[2];
      const k = Math.min(1, Math.max(0, (dx * u + dy * v + dz * w) / (u * u + v * v + w * w || 1)));
      const gap = Math.hypot(dx - u * k, dy - v * k, dz - w * k) - c.radius - clothMargin;
      if (gap < nearest) {
        nearest = gap;
        region = c.region ?? 'Other';
      }
    } else {
      const h = (y - c.origin[1]) / c.scaleY;
      if (h < c.heights[0] || h > c.heights[c.heights.length - 1]) continue;
      let j = 0;
      while (j < c.heights.length - 2 && h > c.heights[j + 1]) j++;
      const t = (h - c.heights[j]) / (c.heights[j + 1] - c.heights[j]);
      const dx = x - c.origin[0],
        dz = z - c.origin[2],
        cos = Math.cos(c.yaw),
        sin = Math.sin(c.yaw);
      const lx = cos * dx - sin * dz,
        lz = sin * dx + cos * dz,
        d = Math.hypot(lx, lz);
      let r;
      if (c.radial) r = radialContact(c.radial, j, t, lx, lz);
      else {
        const rx = c.rx[j] * (1 - t) + c.rx[j + 1] * t + clothMargin,
          rz = c.rz[j] * (1 - t) + c.rz[j + 1] * t + clothMargin;
        r = d > 0 ? d / Math.hypot(lx / rx, lz / rz) : rx;
      }
      if (d - r < nearest) {
        nearest = d - r;
        region = h >= 1.17 ? 'Chest' : h >= 1 ? 'Waist' : 'Hips';
      }
    }
  }
  if (nearest > 0.25) return { gap: null, region: 'Other' as const };
  // Round to micrometres before classifying points on a contact boundary.
  return { gap: Math.round(nearest * 1e6) / 1000, region };
}

export class FitAnalysis {
  readonly gap: Float32Array;
  readonly zones: Region[];
  constructor(count: number) {
    this.gap = new Float32Array(count).fill(NaN);
    this.zones = new Array(count).fill('Other');
  }
  sample(positions: Float32Array, colliders: Collider[]) {
    for (let i = 0; i < this.gap.length; i++) {
      const k = i * 3;
      const { gap, region } = bodyGap(positions[k], positions[k + 1], positions[k + 2], colliders);
      this.gap[i] = gap ?? NaN;
      this.zones[i] = region;
    }
  }
  report(solver: ClothSolver, selected: number): FitReport {
    const summary = new Map<
      Region,
      { area: number; gapArea: number; gap: number; pull: number; stretch: number }
    >();
    let overlap = 0,
      contact = 0,
      total = 0,
      peakPull = 0;
    for (let i = 0; i < this.gap.length; i++) {
      const region = this.zones[i],
        gap = this.gap[i],
        area = solver.massArea[i];
      if (!area) continue;
      total += area;
      const zone = summary.get(region) ?? { area: 0, gapArea: 0, gap: 0, pull: 0, stretch: 0 };
      if (Number.isFinite(gap)) {
        if (gap < -1) overlap += area;
        else if (gap <= 2) contact += area;
        zone.gap += gap * area;
        zone.gapArea += area;
      }
      zone.area += area;
      zone.pull += solver.tension[i] * area;
      zone.stretch += solver.strain[i] * area;
      peakPull = Math.max(peakPull, solver.tension[i]);
      summary.set(region, zone);
    }
    const zones: Reading[] = [];
    for (const region of regions) {
      const z = summary.get(region);
      if (z)
        zones.push({
          region,
          gap: z.gapArea ? z.gap / z.gapArea : null,
          pull: z.pull / z.area,
          stretch: z.stretch / z.area,
        });
    }
    return {
      zones,
      selected:
        selected >= 0 && selected < this.gap.length
          ? {
              region: this.zones[selected],
              gap: Number.isFinite(this.gap[selected]) ? this.gap[selected] : null,
              stretch: solver.strain[selected],
              pull: solver.tension[selected],
            }
          : null,
      contact: contact / (total || 1),
      overlap: overlap / (total || 1),
      peakPull,
    };
  }
}
