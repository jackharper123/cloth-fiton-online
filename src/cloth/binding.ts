import { refineCloth } from './refine.ts';
import * as THREE from 'three';
import { buildTopology } from './topology.ts';
import { ClothSolver } from './solver.ts';
import type { Collider, SimulationSettings } from './solver.ts';
import { FitAnalysis, scales } from './fit.ts';
import type { ViewMode } from './fit.ts';
const gradients = {
  fit: scales.fit.colors.map((c) => new THREE.Color(c)),
  tension: scales.tension.colors.map((c) => new THREE.Color(c)),
  stretch: scales.stretch.colors.map((c) => new THREE.Color(c)),
};
/** One welded solver for every selected garment panel, with UV/material render meshes retained. */
export class ClothBinding {
  readonly solver: ClothSolver;
  readonly records: {
    mesh: THREE.Mesh;
    offset: number;
    base: Float32Array;
    material: THREE.Material | THREE.Material[];
    originalColor: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    overlay: THREE.Float32BufferAttribute;
  }[] = [];
  readonly anchors: Float32Array;
  readonly pinPoints: THREE.Points;
  private settings: SimulationSettings;
  private pending?: AbortController;
  private live?: Awaited<ReturnType<typeof import('./drapeGPU.ts').liveGPU>>;
  private liveController?: AbortController;
  private frame?: import('./drapeGPU.ts').LiveFrame;
  private busy = false;
  private usingGPU = false;
  private failed = false;
  private rejectedSteps = 0;
  gpuFrames = 0;
  gpuMs = 0;
  get gpuBytes() {
    return this.live?.bytes ?? 0;
  }
  get liveBackend() {
    return !this.settings.running
      ? 'Paused'
      : this.failed
        ? 'CPU fallback'
        : this.live && this.gpuFrames
          ? 'WebGPU XPBD + CPU contact'
          : this.busy
            ? 'Starting WebGPU'
            : 'CPU XPBD';
  }
  private cancelLive() {
    this.liveController?.abort();
    this.liveController = undefined;
    this.live = undefined;
    this.frame = undefined;
    this.usingGPU = false;
    this.busy = false;
    this.failed = false;
    this.rejectedSteps = 0;
    this.gpuMs = 0;
  }
  // Only submit accepted positions. Pending frames leave the displayed pose
  // and render mesh untouched, including in XR.
  async queueGPU() {
    if (
      !this.settings.running ||
      this.settings.gpu === false ||
      this.settings.editPins ||
      this.pending ||
      this.failed ||
      this.busy ||
      this.frame ||
      typeof navigator === 'undefined' ||
      !navigator.gpu
    )
      return;
    const controller = (this.liveController ??= new AbortController());
    const { signal } = controller;
    this.busy = true;
    const start = performance.now();
    const timer = setTimeout(() => {
      if (this.liveController === controller) {
        this.cancelLive();
        this.failed = true;
      }
    }, 4000);
    try {
      if (!this.live) {
        const { liveGPU } = await import('./drapeGPU.ts');
        signal.throwIfAborted();
        const live = await liveGPU(this.solver, signal);
        if (signal.aborted) {
          live.close();
          return;
        }
        this.live = live;
      }
      const next = await this.live.step();
      if (!signal.aborted) {
        this.rejectedSteps = 0;
        this.frame = next;
        this.gpuMs = performance.now() - start;
      }
    } catch (error) {
      // A single rejected displacement can be due to a fast body contact.
      // Leave the solver untouched so update() runs the reference step.
      // Its next accepted state will be uploaded to the existing stream.
      if (
        !signal.aborted &&
        error instanceof Error &&
        error.name === 'UnstableStepError' &&
        ++this.rejectedSteps <= 2
      )
        return;
      if (!signal.aborted) {
        this.cancelLive();
        this.failed = true;
      }
    } finally {
      clearTimeout(timer);
      if (!signal.aborted) this.busy = false;
    }
  }
  get waiting() {
    return this.busy;
  }
  get gpuReady() {
    return !!this.frame;
  }
  consumeGPU() {
    if (!this.frame) return;
    this.solver.acceptGPU(this.frame);
    this.frame = undefined;
    this.usingGPU = true;
  }
  get settling() {
    return !!this.pending;
  }
  initialization = 'CPU';
  errorMm?: number;
  async startDrape() {
    if (typeof navigator === 'undefined' || !navigator.gpu || this.pending) return;
    const controller = (this.pending = new AbortController()),
      s = this.solver;
    this.initialization = 'Checking GPU drape';
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const { drapeBatch, settleGPU } = await import('./drapeGPU.ts');
      controller.signal.throwIfAborted();
      const { positions, maxError } = await settleGPU(drapeBatch(s), controller.signal);
      controller.signal.throwIfAborted();
      const original = s.positions.slice(),
        previous = s.previous.slice();
      s.positions.set(positions);
      s.surface?.finish();
      for (let i = 0; i < s.pins.length; i++)
        if (s.pins[i]) s.positions.set(original.subarray(i * 3, i * 3 + 3), i * 3);
      s.surface?.inspect();
      if (s.surface?.intersections) {
        s.positions.set(original);
        s.previous.set(previous);
        s.surface.inspect();
        this.initialization = 'CPU · contact fallback';
      } else {
        s.previous.set(s.positions);
        this.errorMm = maxError * 1000;
        this.initialization = 'WebGPU + CPU';
      }
    } catch {
      this.initialization = 'CPU fallback';
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = undefined;
    }
  }
  private strainColor = new THREE.Color();
  readonly analysis: FitAnalysis;
  private overlayMaterial = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    toneMapped: false,
  });
  selected = -1;
  readonly marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.009, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  );
  constructor(
    meshes: THREE.Mesh[],
    settings: SimulationSettings,
    lowerIndex = meshes.length === 2 && meshes[0].name === 'sweater' && meshes[1].name === 'slacks'
      ? 1
      : -1,
  ) {
    this.settings = { ...settings };
    const paired = lowerIndex > 0 && lowerIndex < meshes.length;
    // Keep the existing refinement budget for typical outfits. Two imported
    // pieces can each use the full per-file particle allowance.
    const budget = paired ? 12000 : settings.fine ? 6400 : 6000;
    if (settings.fine && !meshes.some((m) => m.geometry.userData.construction))
      refineCloth(meshes, 0.015, 6400, lowerIndex);
    const vertices: number[] = [],
      indices: number[] = [];
    let offset = 0;
    const point = new THREE.Vector3();
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.getAttribute('position'),
        base = new Float32Array((mesh.geometry.getAttribute('arrangement') ?? pos).array);
      for (let i = 0; i < pos.count; i++) {
        point.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(mesh.matrixWorld);
        vertices.push(point.x, point.y, point.z);
      }
      const index = mesh.geometry.index;
      for (let i = 0; i < (index?.count || pos.count); i++)
        indices.push(offset + (index ? index.getX(i) : i));
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      this.records.push({
        mesh,
        offset,
        base,
        material: mesh.material,
        originalColor: mesh.geometry.getAttribute('color'),
        overlay: new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3),
      });
      this.overlayMaterial.wireframe = 'wireframe' in materials[0] && !!materials[0].wireframe;
      offset += pos.count;
    }
    const layerStart = paired ? this.records[lowerIndex].offset : Infinity;
    const topology = buildTopology(vertices, indices, 0.00001, budget, layerStart);
    const split = paired ? topology.renderMap[layerStart] : Infinity;
    this.solver = new ClothSolver(topology, settings, split);
    for (const { mesh, offset } of this.records) {
      const data = mesh.geometry.userData.construction;
      if (!data) continue;
      const map = Array.from(data.reverse as Uint32Array, (i) => topology.renderMap[offset + i]);
      if (new Set(map).size !== map.length)
        throw Error('Placement collapses distinct pattern vertices. Leave a small seam gap.');
      this.solver.applyConstruction(
        map,
        data,
        mesh.getWorldScale(new THREE.Vector3()).x / data.unit,
      );
    }
    this.arrange();
    this.analysis = new FitAnalysis(this.solver.pins.length);
    this.marker.visible = false;
    this.anchors = this.solver.rest.slice();
    this.pinPoints = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({
        color: '#87f5ce',
        size: 0.012,
        depthTest: false,
        sizeAttenuation: true,
      }),
    );
    this.pinPoints.renderOrder = 10;
    this.pinPoints.frustumCulled = false;
    this.pinPoints.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(new Float32Array(this.solver.positions.length), 3),
    );
    this.pinPoints.geometry.setDrawRange(0, 0);
  }

  private anchorsForBody?: {
    root: THREE.Object3D | null;
    limit: number;
    hips: THREE.Object3D;
    chest: THREE.Object3D;
    hipBind: THREE.Matrix4;
    chestBind: THREE.Matrix4;
  };
  // Keep upper-edge attachments relative to the animated torso or pelvis.
  // The free mesh continues to evolve in the floor coordinate system.
  attach(body: THREE.Object3D, height: number) {
    const hips = body.getObjectByName('mixamorigHips'),
      chest = body.getObjectByName('mixamorigSpine2');
    if (!hips || !chest) return;
    this.anchorsForBody = {
      root: body.parent,
      limit: height * 0.65,
      hips,
      chest,
      hipBind: hips.matrixWorld.clone().invert(),
      chestBind: chest.matrixWorld.clone().invert(),
    };
  }
  private attachmentFrames() {
    const rig = this.anchorsForBody;
    if (!rig) return null;
    return {
      hip: rig.hips.matrixWorld.clone().multiply(rig.hipBind),
      chest: rig.chest.matrixWorld.clone().multiply(rig.chestBind),
      limit: rig.limit,
    };
  }

  private arrange() {
    const p = new THREE.Vector3();
    for (const record of this.records) {
      const start = record.mesh.geometry.getAttribute('arrangement');
      if (!start) continue;
      for (let i = 0; i < start.count; i++) {
        const j = this.solver.topology.renderMap[record.offset + i];
        p.fromBufferAttribute(start, i)
          .applyMatrix4(record.mesh.matrixWorld)
          .toArray(this.solver.positions, j * 3);
      }
      this.solver.previous.set(this.solver.positions);
    }
  }
  configure(settings: SimulationSettings) {
    this.cancelLive();
    this.pending?.abort();
    if (settings.pinMode !== this.settings.pinMode) this.solver.setPinMode(settings.pinMode);
    if (settings.resetKey !== this.settings.resetKey) {
      this.solver.reset();
      this.arrange();
    }
    this.settings = { ...settings };
    this.solver.configure(settings);
  }
  update(dt: number, colliders: Collider[], mode: ViewMode, afterStep?: () => void) {
    const point = new THREE.Vector3();
    if (this.anchorsForBody?.root) this.solver.waistOffset = this.anchorsForBody.root.position.y;
    const frames = this.attachmentFrames();
    for (const r of this.records) {
      r.mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < r.base.length / 3; i++) {
        const particle = this.solver.topology.renderMap[r.offset + i];
        if (!this.solver.pins[particle]) continue;
        point.fromArray(r.base, i * 3);
        if (frames) {
          // The bone transform includes the height correction for the planted foot.
          point.applyMatrix4(r.mesh.matrixWorld);
          point.y -= this.solver.waistOffset;
          point.applyMatrix4(
            this.solver.rest[3 * particle + 1] > frames.limit ? frames.chest : frames.hip,
          );
        } else point.applyMatrix4(r.mesh.matrixWorld);
        point.toArray(this.anchors, particle * 3);
      }
    }
    const surface = this.solver.surface;
    if (surface && surface.intersections === undefined && !this.settings.running) surface.inspect();
    if (surface && this.settings.running && !this.solver.elapsed)
      for (let i = 0; i < 4; i++) this.solver.advance(1 / 60, colliders, this.anchors);
    if (this.usingGPU) {
      this.solver.finishGPU(this.anchors);
      this.usingGPU = false;
      this.gpuFrames++;
    } else this.solver.advance(dt, colliders, this.anchors);
    afterStep?.();
    const inspect = mode !== 'fabric';
    if (inspect && surface) surface.gaps(this.analysis.gap, this.analysis.zones);
    else if (inspect) this.analysis.sample(this.solver.positions, colliders);
    else this.selected = -1;
    this.marker.visible = this.selected >= 0 && inspect;
    if (this.marker.visible)
      this.marker.position.fromArray(this.solver.positions, this.selected * 3);
    for (const r of this.records) {
      const pos = r.mesh.geometry.getAttribute('position'),
        colors = r.overlay,
        inverse = r.mesh.matrixWorld.clone().invert();
      for (let i = 0; i < pos.count; i++) {
        const particle = this.solver.topology.renderMap[r.offset + i];
        point.fromArray(this.solver.positions, particle * 3).applyMatrix4(inverse);
        pos.setXYZ(i, point.x, point.y, point.z);
        if (mode !== 'fabric') {
          const value =
            mode === 'fit'
              ? this.analysis.gap[particle]
              : mode === 'stretch'
                ? this.solver.strain[particle]
                : this.solver.tension[particle];
          const stops = scales[mode].steps,
            colorsForMode = gradients[mode];
          const k = value <= stops[1] ? 0 : value <= stops[2] ? 1 : 2;
          if (!Number.isFinite(value)) this.strainColor.set('#778199');
          else
            this.strainColor
              .copy(colorsForMode[k])
              .lerp(
                colorsForMode[k + 1],
                THREE.MathUtils.clamp((value - stops[k]) / (stops[k + 1] - stops[k]), 0, 1),
              );
          colors.setXYZ(i, this.strainColor.r, this.strainColor.g, this.strainColor.b);
        }
      }
      pos.needsUpdate = true;
      if (inspect) {
        if (r.mesh.material !== this.overlayMaterial) {
          r.mesh.material = this.overlayMaterial;
          r.mesh.geometry.setAttribute('color', colors);
        }
        colors.needsUpdate = true;
      } else {
        if (r.mesh.material !== r.material) {
          r.mesh.material = r.material;
          if (r.originalColor) r.mesh.geometry.setAttribute('color', r.originalColor);
          else r.mesh.geometry.deleteAttribute('color');
        }
        r.mesh.geometry.computeVertexNormals();
      }
      r.mesh.geometry.boundingSphere = null;
      r.mesh.geometry.boundingBox = null;
      r.mesh.frustumCulled = false;
    }
    this.pinPoints.visible = this.settings.showPins || this.settings.editPins;
    if (this.pinPoints.visible) {
      const points = this.pinPoints.geometry.getAttribute('position');
      let count = 0;
      for (let i = 0; i < this.solver.pins.length; i++)
        if (this.solver.pins[i]) {
          points.setXYZ(
            count++,
            this.solver.positions[i * 3],
            this.solver.positions[i * 3 + 1],
            this.solver.positions[i * 3 + 2],
          );
        }
      points.needsUpdate = true;
      this.pinPoints.geometry.setDrawRange(0, count);
    }
  }
  pick(intersection: THREE.Intersection, editPins: boolean) {
    const record = this.records.find((r) => r.mesh === intersection.object);
    if (!record || !intersection.face) return;
    const point = intersection.point;
    let nearest = -1,
      dist = Infinity;
    for (const i of [intersection.face.a, intersection.face.b, intersection.face.c]) {
      const particle = this.solver.topology.renderMap[record.offset + i],
        p = new THREE.Vector3().fromArray(this.solver.positions, particle * 3),
        d = p.distanceToSquared(point);
      if (d < dist) {
        dist = d;
        nearest = particle;
      }
    }
    if (!editPins) {
      this.selected = nearest;
      return;
    }
    if (nearest >= 0) {
      if (!this.solver.pins[nearest])
        for (const r of this.records) {
          const inverse = r.mesh.matrixWorld.clone().invert();
          for (let i = 0; i < r.base.length / 3; i++)
            if (this.solver.topology.renderMap[r.offset + i] === nearest) {
              const p = new THREE.Vector3().fromArray(this.solver.positions, nearest * 3);
              const frames = this.attachmentFrames();
              if (frames) {
                p.applyMatrix4(
                  (this.solver.rest[3 * nearest + 1] > frames.limit
                    ? frames.chest
                    : frames.hip
                  ).invert(),
                );
                p.y += this.solver.waistOffset;
              }
              p.applyMatrix4(inverse);
              r.base.set([p.x, p.y, p.z], i * 3);
            }
        }
      this.solver.togglePin(nearest);
    }
  }
  dispose() {
    this.cancelLive();
    this.pending?.abort();
    this.solver.surface?.dispose();
    for (const r of this.records) r.mesh.material = r.material;
    this.marker.geometry.dispose();
    this.marker.material.dispose();
    this.overlayMaterial.dispose();
    this.pinPoints.geometry.dispose();
    (this.pinPoints.material as THREE.Material).dispose();
  }
}
