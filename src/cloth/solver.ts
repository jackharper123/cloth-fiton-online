import { restEdge, sew, type Stitch, type FabricData } from './construction.ts';
import { SweptContact } from './swept.ts';
import { LayerContact } from './layers.ts';
import { FoldContact } from './folds.ts';
import { grainWeights, compliance as edgeCompliance, WaistBand, type Cuff } from './material.ts';
import { Tethers } from './tethers.ts';
import { BendConstraints } from './bending.ts';
import type { SkinContact } from './surface.ts';
import type { ClothTopology } from './topology.ts';
export type Fabric = 'cotton' | 'silk' | 'denim' | 'knit' | 'wool';
export const fabrics: Record<
  Fabric,
  {
    label: string;
    density: number;
    stretch: number;
    bend: number;
    friction: number;
    damping: number;
  }
> = {
  wool: {
    label: 'Woven wool · 280 g/m²',
    density: 0.28,
    stretch: 0.00055,
    bend: 0.000068,
    friction: 0.51,
    damping: 4.2,
  },
  cotton: {
    label: 'Cotton · 180 g/m²',
    density: 0.18,
    stretch: 0.001,
    bend: 0.000035,
    friction: 0.46,
    damping: 3,
  },
  silk: {
    label: 'Silk · 80 g/m²',
    density: 0.08,
    stretch: 0.0015,
    bend: 0.000008,
    friction: 0.23,
    damping: 2,
  },
  denim: {
    label: 'Denim · 400 g/m²',
    density: 0.4,
    stretch: 0.0002,
    bend: 0.00022,
    friction: 0.6,
    damping: 5,
  },
  knit: {
    label: 'Stretch knit · 220 g/m²',
    density: 0.22,
    stretch: 0.025,
    bend: 0.000016,
    friction: 0.5,
    damping: 4,
  },
};
export type SimulationSettings = {
  gpu?: boolean;
  continuous?: boolean;
  fine?: boolean;
  cuffs?: number;
  gather?: number;
  bendingScale?: number;
  running: boolean;
  fabric: Fabric;
  bottomFabric?: Fabric;
  wind: number;
  gravity: number;
  substeps: number;
  selfCollision: boolean;
  pinMode: 'top' | 'free';
  showPins: boolean;
  editPins: boolean;
  resetKey: number;
};
export const defaultSimulation: SimulationSettings = {
  running: true,
  fabric: 'cotton',
  wind: 0,
  gravity: 9.81,
  substeps: 4,
  selfCollision: false,
  pinMode: 'top',
  showPins: false,
  editPins: false,
  resetKey: 0,
};
export type Limb = 'Arms' | 'Thighs' | 'Calves';
export type Capsule = { region?: Limb; kind: 'capsule'; a: number[]; b: number[]; radius: number };
export type Torso = {
  kind: 'torso';
  origin: number[];
  yaw: number;
  scaleY: number;
  heights: number[];
  rx: number[];
  rz: number[];
  radial?: number[][];
};
export type Collider = Capsule | Torso;
export const clothMargin = 0.008;
export const torsoMargin = clothMargin + 0.004;
/** Interpolate adjacent height slices and wrap angular samples across the back seam. */
export function radialContact(radii: number[][], j: number, t: number, x: number, z: number) {
  const angle = (Math.atan2(x, z) + Math.PI * 2) % (Math.PI * 2);
  const sector = (angle / (Math.PI * 2)) * radii[0].length;
  const k = Math.floor(sector),
    next = (k + 1) % radii[0].length,
    f = sector - k;
  const r0 = radii[j][k] * (1 - f) + radii[j][next] * f;
  const r1 = radii[j + 1][k] * (1 - f) + radii[j + 1][next] * f;
  return r0 * (1 - t) + r1 * t + torsoMargin;
}
export type SimulationStats = {
  benchmark?: {
    liveBackend: string;
    gpuFrames: number;
    gpuBytes: number;
    initialization: string;
    parityErrorMm?: number;
    sampleCount: number;
    retries: number;
    heldFrames: number;
    conflictFrames: number;
    medianMs: number;
    p95Ms: number;
    frameP95Ms: number;
    gpuMs: number;
    contactPasses: number;
    simulationFps?: number;
    typedArrayBytes: number;
    hemM: number;
    heightM: number;
    ar: boolean;
    patternEdges: number;
    stitches: number;
    sweptHits: number;
  };
  intersections?: number;
  held?: boolean;
  particles: number;
  triangles: number;
  pins: number;
  meanStrain: number;
  maxStrain: number;
  milliseconds: number;
  time: number;
};
const distance = (p: Float32Array, a: number, b: number) =>
  Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
/** Fixed-step XPBD: edge stretch, dihedral bending, aerodynamic load and body contact. */
export class ClothSolver {
  readonly positions: Float32Array;
  readonly rest: Float32Array;
  private folds: FoldContact;
  private swept: SweptContact;
  sweptHits = 0;
  private grain: Float32Array;
  private compliance: Float32Array;
  cuffs: Cuff[] = [];
  waist?: WaistBand;
  waistOffset = 0;
  readonly previous: Float32Array;
  readonly pins: Uint8Array;
  readonly strain: Float32Array;
  readonly tension: Float32Array;
  private readonly degree: Uint32Array;
  readonly inverseMass: Float32Array;
  private readonly edges: Uint32Array;
  private readonly tethers: Tethers;
  private readonly bending: BendConstraints;
  layers?: LayerContact;
  surface?: SkinContact;
  private readonly restLengths: Float32Array;
  private readonly lambdas: Float32Array;
  readonly massArea: Float32Array;
  private readonly excluded: Set<number>;
  private settings: SimulationSettings;
  private time = 0;
  get elapsed() {
    return this.time;
  }
  private accumulator = 0;
  private previousStep = 0;
  readonly topology: ClothTopology;
  readonly split: number;
  constructor(topology: ClothTopology, settings: SimulationSettings, split = Infinity) {
    this.split = split;
    this.topology = topology;
    this.settings = { ...settings };
    this.positions = topology.positions.slice();
    this.rest = topology.positions.slice();
    this.previous = topology.positions.slice();
    const n = this.positions.length / 3;
    this.pins = new Uint8Array(n);
    this.layerOrder = new Int16Array(n);
    this.strain = new Float32Array(n);
    this.tension = new Float32Array(n);
    this.degree = new Uint32Array(n);
    this.inverseMass = new Float32Array(n);
    this.massArea = new Float32Array(n);
    this.edges = topology.edges;

    this.grain = grainWeights(topology);
    this.compliance = new Float32Array(this.edges.length / 2);
    this.tethers = new Tethers(this.rest, this.edges);
    this.bending = new BendConstraints(topology.hinges, this.rest);
    this.restLengths = new Float32Array(this.edges.length / 2);
    this.lambdas = new Float32Array(this.restLengths.length);
    this.excluded = new Set();
    for (let i = 0; i < this.edges.length; i += 2) {
      this.degree[this.edges[i]]++;
      this.degree[this.edges[i + 1]]++;
      this.restLengths[i / 2] = distance(this.rest, this.edges[i], this.edges[i + 1]);
      this.excluded.add(
        Math.min(this.edges[i], this.edges[i + 1]) * n + Math.max(this.edges[i], this.edges[i + 1]),
      );
    }
    for (let i = 0; i < topology.triangles.length; i += 3) {
      const [a, b, c] = topology.triangles.subarray(i, i + 3);
      const p = this.positions;
      const ux = p[b * 3] - p[a * 3],
        uy = p[b * 3 + 1] - p[a * 3 + 1],
        uz = p[b * 3 + 2] - p[a * 3 + 2],
        vx = p[c * 3] - p[a * 3],
        vy = p[c * 3 + 1] - p[a * 3 + 1],
        vz = p[c * 3 + 2] - p[a * 3 + 2];
      const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6;
      this.massArea[a] += area;
      this.massArea[b] += area;
      this.massArea[c] += area;
    }
    this.swept = new SweptContact(topology, this.excluded);
    this.folds = new FoldContact(topology, this.excluded);
    if (Number.isFinite(split)) this.layers = new LayerContact(this);
    this.configure(settings);
    this.setPinMode(settings.pinMode);
  }

  readonly stitches: Stitch[] = [];
  readonly materials: (FabricData | undefined)[] = [];
  readonly layerOrder: Int16Array;
  readonly patterned = new Set<number>();
  applyConstruction(
    map: number[],
    data: { coords: number[][]; layers: Int16Array; stitches: Stitch[]; fabric?: FabricData },
    scale: number,
  ) {
    const ids = new Map(map.map((v, i) => [v, i]));
    for (const [i, v] of map.entries()) {
      this.materials[v] = data.fabric;
      this.layerOrder[v] = data.layers[i];
    }
    for (const [i, a, b, t] of data.stitches) {
      this.stitches.push([map[i], map[a], map[b], t]);
      for (const j of [a, b])
        this.excluded.add(Math.min(map[i], map[j]) * this.pins.length + Math.max(map[i], map[j]));
    }
    for (let i = 0; i < this.restLengths.length; i++) {
      const a = ids.get(this.edges[i * 2]),
        b = ids.get(this.edges[i * 2 + 1]);
      if (a === undefined || b === undefined) continue;
      const edge = restEdge(data.coords[a], data.coords[b]);
      if (!edge) continue;
      // Decimation can introduce chords over folded or stitched sections.
      // Do not mistake them for measured fabric lengths.
      const length = edge.length * scale,
        ratio = length / this.restLengths[i];
      if (ratio < 0.7 || ratio > 1.35) continue;
      this.restLengths[i] = length;
      this.grain[i] = edge.warp;
      this.patterned.add(i);
    }
    this.configure(this.settings);
  }
  configure(settings: SimulationSettings) {
    this.settings = { ...settings };
    const inner = settings.bottomFabric ?? 'wool';
    for (let i = 0; i < this.grain.length; i++) {
      const mat = this.edges[2 * i] >= this.split ? inner : settings.fabric;
      const stretch = fabrics[mat].stretch;
      const override = this.materials[this.edges[2 * i]],
        warp = this.grain[i],
        weft = 1 - warp;
      if (override?.warp || override?.weft || override?.shear)
        this.compliance[i] =
          (override.warp ?? stretch) * warp ** 2 +
          (override.weft ?? stretch) * weft ** 2 +
          (override.shear ?? 2 * stretch) * warp * weft;
      else
        this.compliance[i] =
          settings.fine || this.patterned.has(i)
            ? edgeCompliance(this.grain[i], mat, stretch)
            : stretch;
    }
    for (let i = 0; i < this.inverseMass.length; i++) {
      const gsm = this.materials[i]?.densityGsm;
      const density = gsm ? gsm / 1000 : fabrics[i >= this.split ? inner : settings.fabric].density;
      this.inverseMass[i] = this.pins[i] ? 0 : 1 / Math.max(this.massArea[i] * density, 0.00001);
    }
  }
  setPinMode(mode: 'top' | 'free') {
    this.pins.fill(0);
    if (mode === 'top')
      for (const component of this.topology.components) {
        let high = -Infinity,
          low = Infinity;
        for (const i of component) {
          high = Math.max(high, this.rest[i * 3 + 1]);
          low = Math.min(low, this.rest[i * 3 + 1]);
        }
        const band = Math.max(0.006, (high - low) * 0.018);
        for (const i of component) if (this.rest[i * 3 + 1] >= high - band) this.pins[i] = 1;
      }
    this.tethers.attach(this.pins);
    this.configure(this.settings);
  }
  togglePin(index: number) {
    if (index < 0 || index >= this.pins.length) return;
    this.pins[index] = this.pins[index] ? 0 : 1;
    this.tethers.attach(this.pins);
    this.configure(this.settings);
    this.previous.set(this.positions);
  }
  reset() {
    this.surface?.reset();
    this.waist?.reset();
    for (const cuff of this.cuffs) cuff.reset();
    this.positions.set(this.rest);
    this.previous.set(this.rest);
    this.strain.fill(0);
    this.tension.fill(0);
    this.lambdas.fill(0);
    this.sweptHits = 0;
    this.time = 0;
    this.accumulator = 0;
    this.previousStep = 0;
  }
  movePins(targets: Float32Array) {
    for (let i = 0; i < this.pins.length; i++)
      if (this.pins[i])
        for (let k = 0; k < 3; k++) {
          this.positions[i * 3 + k] = targets[i * 3 + k];
          this.previous[i * 3 + k] = targets[i * 3 + k];
        }
  }
  advance(elapsed: number, colliders: Collider[], pinTargets?: Float32Array) {
    if (!this.settings.running) return;
    if (this.surface && pinTargets) this.surface.prepare(pinTargets);
    if (pinTargets) this.movePins(pinTargets);
    this.accumulator = Math.min(this.accumulator + Math.min(elapsed, 0.05), 0.05);
    const dt = 1 / 60;
    if (this.accumulator < dt) {
      this.surface?.finish();
      return;
    }
    let fast = false;
    if (this.settings.continuous)
      for (let i = 0; i < this.positions.length; i++)
        if (Math.abs(this.positions[i] - this.previous[i]) > 0.01) {
          fast = true;
          break;
        }
    const steps = fast ? Math.min(12, this.settings.substeps * 2) : this.settings.substeps,
      h = dt / steps;
    // Verlet stores displacement per substep. Preserve velocity if adaptive
    // contact or the quality selector changes the duration of that substep.
    if (this.previousStep && this.previousStep !== h) {
      const ratio = h / this.previousStep;
      for (let k = 0; k < this.positions.length; k++) {
        this.previous[k] = this.positions[k] + ratio * (this.previous[k] - this.positions[k]);
      }
    }
    this.previousStep = h;
    while (this.accumulator >= dt) {
      for (let s = 0; s < steps; s++) this.substep(h, colliders, pinTargets, s);
      this.accumulator -= dt;
      this.time += dt;
    }
    this.surface?.finish();
    this.measureLoads(h);
  }
  airLoad(h: number, out = new Float32Array(this.positions.length) as Float32Array) {
    const { positions: p, previous: old, inverseMass: inv } = this,
      wind = this.settings.wind;
    if (wind || this.settings.fine) {
      const speed = wind * (0.8 + 0.2 * Math.sin(this.time * 1.7));
      const tris = this.topology.triangles;
      for (let i = 0; i < tris.length; i += 3) {
        const a = tris[i] * 3,
          b = tris[i + 1] * 3,
          c = tris[i + 2] * 3;
        const ux = p[b] - p[a],
          uy = p[b + 1] - p[a + 1],
          uz = p[b + 2] - p[a + 2],
          vx = p[c] - p[a],
          vy = p[c + 1] - p[a + 1],
          vz = p[c + 2] - p[a + 2];
        let nx = uy * vz - uz * vy,
          ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx;
        const length = Math.hypot(nx, ny, nz);
        if (length < 1e-10) continue;
        nx /= length;
        ny /= length;
        nz /= length;
        // Normal drag uses face velocity relative to air, including in still air.
        const vxFace = p[a] - old[a] + p[b] - old[b] + p[c] - old[c];
        const vyFace = p[a + 1] - old[a + 1] + p[b + 1] - old[b + 1] + p[c + 1] - old[c + 1];
        const vzFace = p[a + 2] - old[a + 2] + p[b + 2] - old[b + 2] + p[c + 2] - old[c + 2];
        const relative =
          speed * (0.8 * nx + 0.6 * nz) - (nx * vxFace + ny * vyFace + nz * vzFace) / (3 * h);
        const velocity = Math.max(-8, Math.min(8, relative));
        const force = ((0.5 * 1.225 * velocity * Math.abs(velocity) * length) / 6) * h * h;
        for (const v of [a, b, c]) {
          const delta = Math.min(inv[v / 3] * Math.abs(force), 0.005) * Math.sign(force);
          out[v] += nx * delta;
          out[v + 1] += ny * delta;
          out[v + 2] += nz * delta;
        }
      }
    }

    return out;
  }
  // GPU integration is followed by moving-body contact and specialized
  // constraints that use the CPU skin BVH and the current skeleton.
  finishGPU(anchors: Float32Array) {
    const { positions: p, previous: old, inverseMass: inv, settings } = this;
    const h = 1 / (60 * settings.substeps),
      fabric = fabrics[settings.fabric],
      inner = fabrics[settings.bottomFabric ?? 'wool'];
    this.surface?.prepare(anchors);
    this.movePins(anchors);
    for (const cuff of this.cuffs) cuff.step(settings.cuffs ?? 0, 1 / 60);
    this.waist?.step(settings.gather ?? 0, 1 / 60);
    const gap =
      (this.materials[0]?.thicknessMm ??
        (settings.fabric === 'silk' ? 2 : settings.fabric === 'denim' ? 4.5 : 3)) / 1000;
    const mu = this.materials[0]?.friction ?? fabric.friction;
    if (settings.selfCollision) this.folds.solve(p, old, inv, gap, mu * 0.65, this.layerOrder);
    if (settings.continuous) this.sweptHits += this.swept.solve(p, old, inv, gap, mu);
    this.bending.clear();
    this.bending.solve(
      p,
      inv,
      1 / ((this.materials[0]?.bend ?? fabric.bend) * (settings.bendingScale ?? 1) * h * h),
      this.split,
      1 / ((this.materials[this.split]?.bend ?? inner.bend) * (settings.bendingScale ?? 1) * h * h),
    );
    // Bringing two patterned layers clear of each other can stretch
    // short edges at folded hems. Continue the GPU multipliers through
    // the contact passes before checking triangle intersections.
    const layeredPatterns = !!this.layers && this.patterned.size > 0;
    for (let k = 0; k < 2; k++) {
      if (layeredPatterns) this.solveDistances(this.edges, this.restLengths, this.lambdas, h);
      for (const cuff of this.cuffs) cuff.solve(p, inv, h);
      this.waist?.solve(p, this.rest, inv, this.waistOffset, h);
      if (this.stitches.length) sew(this.stitches, p, inv);
      this.tethers.limit(
        p,
        settings.fabric === 'knit' ? 0.13 : settings.fabric === 'denim' ? 0.012 : 0.025,
        this.split,
        settings.bottomFabric === 'knit' ? 0.13 : 0.025,
      );
      this.layers?.project();
      this.collide([]);
      this.movePins(anchors);
    }
    this.surface?.finish();
    // Depenetration is positional. Bound residual velocity per second so
    // a large contact correction cannot launch the next GPU integration.
    if (layeredPatterns)
      for (let j = 0; j < p.length; j += 3) {
        const dx = p[j] - old[j],
          dy = p[j + 1] - old[j + 1],
          dz = p[j + 2] - old[j + 2];
        const squared = dx * dx + dy * dy + dz * dz;
        const limit = 4 * h;
        if (squared > limit * limit) {
          const factor = limit / Math.sqrt(squared);
          old[j] = p[j] - dx * factor;
          old[j + 1] = p[j + 1] - dy * factor;
          old[j + 2] = p[j + 2] - dz * factor;
        }
      }
    this.time += 1 / 60;
    this.previousStep = h;
    this.accumulator = 0;
    this.measureLoads(h);
  }
  acceptGPU(frame: import('./drapeGPU.ts').LiveFrame) {
    this.positions.set(frame.positions);
    this.previous.set(frame.previous);
    this.lambdas.set(frame.loads);
  }
  private substep(
    h: number,
    colliders: Collider[],
    pinTargets: Float32Array | undefined,
    step: number,
  ) {
    const p = this.positions,
      old = this.previous,
      inv = this.inverseMass,
      fabric = fabrics[this.settings.fabric],
      inner = fabrics[this.settings.bottomFabric ?? 'wool'],
      innerDrag = Math.exp(-inner.damping * h),
      drag = Math.exp(-fabric.damping * h),
      wind = this.settings.wind;
    for (let i = 0; i < inv.length; i++) {
      if (!inv[i]) continue;
      const k = i * 3;
      for (let axis = 0; axis < 3; axis++) {
        const current = p[k + axis],
          velocity = Math.max(
            -0.04,
            Math.min(0.04, (current - old[k + axis]) * (i >= this.split ? innerDrag : drag)),
          );
        old[k + axis] = current;
        p[k + axis] = current + velocity;
      }
      p[k + 1] -= this.settings.gravity * h * h;
    }
    if (wind || this.settings.fine) this.airLoad(h, p);
    this.lambdas.fill(0);
    this.bending.clear();
    for (const cuff of this.cuffs) cuff.step(this.settings.cuffs ?? 0, h);
    this.waist?.step(this.settings.gather ?? 0, h);
    for (let iter = 0; iter < 5; iter++) {
      this.solveDistances(this.edges, this.restLengths, this.lambdas, h);
      if (this.stitches.length) sew(this.stitches, p, inv);
      if (
        iter === 2 &&
        this.settings.selfCollision &&
        (step % 2 === 1 || this.settings.substeps === 1)
      )
        this.folds.solve(
          p,
          old,
          inv,
          this.materials[0]?.thicknessMm
            ? this.materials[0].thicknessMm / 1000
            : this.settings.fabric === 'denim'
              ? 0.0045
              : this.settings.fabric === 'silk'
                ? 0.002
                : 0.003,
          (this.materials[0]?.friction ?? fabric.friction) * 0.65,
          this.layerOrder,
        );
      if (iter === 0 || iter === 3)
        this.bending.solve(
          p,
          inv,
          1 /
            ((this.materials[0]?.bend ?? fabric.bend) * (this.settings.bendingScale ?? 1) * h * h),
          this.split,
          1 /
            ((this.materials[this.split]?.bend ?? inner.bend) *
              (this.settings.bendingScale ?? 1) *
              h *
              h),
        );
      if (iter === 0 || iter === 4)
        this.tethers.limit(
          p,
          this.settings.fabric === 'knit' ? 0.13 : this.settings.fabric === 'denim' ? 0.012 : 0.025,
          this.split,
          this.settings.bottomFabric === 'knit' ? 0.13 : 0.025,
        );
      if (iter % 2 === 0) {
        for (const cuff of this.cuffs) cuff.solve(p, inv, h);
        this.waist?.solve(p, this.rest, inv, this.waistOffset, h);
        this.collide(colliders);
      }
      if (pinTargets) this.movePins(pinTargets);
    }

    if (this.settings.continuous) {
      this.sweptHits += this.swept.solve(
        p,
        old,
        inv,
        (this.materials[0]?.thicknessMm ?? 3) / 1000,
        this.materials[0]?.friction ?? fabric.friction,
      );
      if (this.stitches.length) sew(this.stitches, p, inv);
    }
    this.layers?.project();
    this.collide(colliders);
    if (pinTargets) this.movePins(pinTargets);
    for (let i = 0; i < p.length; i++)
      if (!Number.isFinite(p[i])) {
        this.reset();
        break;
      }
  }
  private solveDistances(
    pairs: Uint32Array,
    lengths: Float32Array,
    lambdas: Float32Array,

    h: number,
  ) {
    const p = this.positions,
      inv = this.inverseMass,
      scale = 1 / (h * h);
    for (let i = 0; i < lengths.length; i++) {
      const a = pairs[i * 2],
        b = pairs[i * 2 + 1],
        wa = inv[a],
        wb = inv[b];
      if (wa + wb === 0) continue;
      const x = p[a * 3] - p[b * 3],
        y = p[a * 3 + 1] - p[b * 3 + 1],
        z = p[a * 3 + 2] - p[b * 3 + 2],
        length = Math.sqrt(x * x + y * y + z * z);
      if (length < 1e-9) continue;
      const alpha = this.compliance[i] * scale;
      const dl = (-(length - lengths[i]) - alpha * lambdas[i]) / (wa + wb + alpha);
      lambdas[i] += dl;
      const f = dl / length;
      p[a * 3] += wa * f * x;
      p[a * 3 + 1] += wa * f * y;
      p[a * 3 + 2] += wa * f * z;
      p[b * 3] -= wb * f * x;
      p[b * 3 + 1] -= wb * f * y;
      p[b * 3 + 2] -= wb * f * z;
    }
  }
  private collide(colliders: Collider[]) {
    const p = this.positions,
      old = this.previous,
      thickness = clothMargin;
    if (this.surface) {
      this.surface.solve(
        this.materials[0]?.friction ?? fabrics[this.settings.fabric].friction,
        this.split,
        this.materials[this.split]?.friction ??
          fabrics[this.settings.bottomFabric ?? 'wool'].friction,
      );
      for (let k = 1; k < p.length; k += 3)
        if (p[k] < thickness && !this.pins[(k - 1) / 3]) {
          p[k] = old[k] = thickness;
          old[k - 1] += 0.4 * (p[k - 1] - old[k - 1]);
          old[k + 1] += 0.4 * (p[k + 1] - old[k + 1]);
        }
      return;
    }
    for (let i = 0; i < this.pins.length; i++) {
      if (this.pins[i]) continue;
      const k = i * 3;
      let x = p[k],
        y = p[k + 1],
        z = p[k + 2];
      if (y < thickness) {
        y = thickness;
        old[k] = x - (x - old[k]) * 0.6;
        old[k + 2] = z - (z - old[k + 2]) * 0.6;
        old[k + 1] = y;
      }
      for (const c of colliders) {
        if (c.kind === 'capsule') {
          const ux = c.b[0] - c.a[0],
            uy = c.b[1] - c.a[1],
            uz = c.b[2] - c.a[2];
          const t = Math.max(
            0,
            Math.min(
              1,
              ((x - c.a[0]) * ux + (y - c.a[1]) * uy + (z - c.a[2]) * uz) /
                (ux * ux + uy * uy + uz * uz || 1),
            ),
          );
          const cx = c.a[0] + ux * t,
            cy = c.a[1] + uy * t,
            cz = c.a[2] + uz * t;
          let dx = x - cx,
            dy = y - cy,
            dz = z - cz,
            d = Math.hypot(dx, dy, dz);
          const radius = c.radius + thickness;
          if (d < radius) {
            if (d < 1e-8) {
              dx = 1;
              dy = 0;
              dz = 0;
              d = 1;
            }
            const f = radius / d;
            x = cx + dx * f;
            y = cy + dy * f;
            z = cz + dz * f;
          }
        } else {
          const localY = (y - c.origin[1]) / c.scaleY;
          if (localY < c.heights[0] || localY > c.heights[c.heights.length - 1]) continue;
          let j = 0;
          while (j < c.heights.length - 2 && localY > c.heights[j + 1]) j++;
          const t = (localY - c.heights[j]) / (c.heights[j + 1] - c.heights[j]);
          const rx = c.rx[j] + (c.rx[j + 1] - c.rx[j]) * t + thickness,
            rz = c.rz[j] + (c.rz[j + 1] - c.rz[j]) * t + thickness;
          const cos = Math.cos(c.yaw),
            sin = Math.sin(c.yaw),
            dx = x - c.origin[0],
            dz = z - c.origin[2];
          let lx = cos * dx - sin * dz,
            lz = sin * dx + cos * dz;
          if (c.radial) {
            const target = radialContact(c.radial, j, t, lx, lz),
              distance = Math.hypot(lx, lz);
            if (distance < target) {
              if (distance < 1e-8) {
                lx = target;
                lz = 0;
              } else {
                lx *= target / distance;
                lz *= target / distance;
              }
              x = c.origin[0] + cos * lx + sin * lz;
              z = c.origin[2] - sin * lx + cos * lz;
            }
            continue;
          }
          const d = Math.hypot(lx / rx, lz / rz);
          if (d < 1) {
            if (d < 1e-8) {
              lx = rx;
              lz = 0;
            } else {
              lx /= d;
              lz /= d;
            }
            x = c.origin[0] + cos * lx + sin * lz;
            z = c.origin[2] - sin * lx + cos * lz;
          }
        }
      }
      if (x !== p[k] || y !== p[k + 1] || z !== p[k + 2]) {
        old[k] += (x - p[k]) * 0.85;
        old[k + 1] += (y - p[k + 1]) * 0.85;
        old[k + 2] += (z - p[k + 2]) * 0.85;
        p[k] = x;
        p[k + 1] = y;
        p[k + 2] = z;
      }
    }
  }
  private measureLoads(h: number) {
    this.strain.fill(0);
    this.tension.fill(0);
    for (let i = 0; i < this.restLengths.length; i++) {
      const a = this.edges[i * 2],
        b = this.edges[i * 2 + 1],
        strain = Math.max(0, distance(this.positions, a, b) / this.restLengths[i] - 1);
      this.strain[a] += strain;
      this.strain[b] += strain;
      // XPBD force = lambda / h². Only negative distance multipliers pull an edge.
      const pull = Math.max(0, -this.lambdas[i]) / (h * h);
      this.tension[a] += pull;
      this.tension[b] += pull;
    }
    for (let i = 0; i < this.strain.length; i++) {
      const degree = this.degree[i] || 1;
      this.strain[i] /= degree;
      this.tension[i] /= degree;
    }
  }
  relaxationData() {
    return { lengths: this.restLengths, compliance: this.compliance, settings: this.settings };
  }
  stats(milliseconds = 0): SimulationStats {
    let sum = 0,
      max = 0,
      pins = 0;
    for (let i = 0; i < this.strain.length; i++) {
      sum += this.strain[i];
      max = Math.max(max, this.strain[i]);
      pins += this.pins[i];
    }
    return {
      intersections: this.surface?.intersections,
      particles: this.pins.length,
      triangles: this.topology.triangles.length / 3,
      pins,
      meanStrain: sum / this.strain.length,
      maxStrain: max,
      milliseconds,
      time: this.time,
    };
  }
}
