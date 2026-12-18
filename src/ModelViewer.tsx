import { SimulationRate } from './cloth/frameRate';
import { assetUrl } from './assets';
import { fitOpenings } from './cloth/poseFit';
import { createFloorAR, type ARControl, type ARState } from './floorAR';
import { approachMotion } from './cloth/motion';
import { WaistBand, Cuff } from './cloth/material';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { dressForm } from './cloth/avatar';
import { SkinContact } from './cloth/surface';
import { loadStyle, makeStyle, type StyleAsset, type Style } from './cloth/wardrobe';
import { defaultSimulation } from './cloth/solver';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { ClothBinding } from './cloth/binding';

import type { FitReport, ViewMode } from './cloth/fit';
import type { SimulationSettings, SimulationStats } from './cloth/solver';
import { outfitPieces, type Imports } from './cloth/outfit';
import { unitScales } from './cloth/garmentImport';
import type { ModelState, Pose } from './model';

export type Focus = 'full' | 'waist' | 'elbow' | 'skirt';
import type { PlacementBody } from './cloth/placementField';
type Props = {
  placementBody?: { current: PlacementBody | null };
  arRef?: { current: ARControl | null };
  onAR?: (state: ARState, message?: string) => void;
  focus?: Focus;
  thumbnails?: Record<string, HTMLCanvasElement | null>;
  model: ModelState;
  pose: Pose;
  mode?: ViewMode;
  onFit?: (report: FitReport | null) => void;
  wireframe: boolean;
  autoRotate: boolean;
  resetView: number;
  onReady: () => void;
  neutral?: boolean;
  suspended?: boolean;
  simulation?: SimulationSettings;
  imports?: Imports;
  paired?: boolean;
  exportKey?: number;
  onStats?: (stats: SimulationStats) => void;
  onSimulationError?: (message: string) => void;
};
export default function ModelViewer(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  current.current = props;
  const sceneRef = useRef<{
    rebuild: (model: ModelState, wireframe: boolean) => void;
    reset: () => void;
    exportCloth: () => void;
  } | null>(null);
  const [issue, setIssue] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    const container = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      setError(true);
      return;
    }
    const mobile = matchMedia('(pointer:coarse)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.35 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    renderer.domElement.setAttribute(
      'aria-label',
      'Interactive 3D body model. Drag to rotate and scroll to zoom.',
    );
    renderer.domElement.setAttribute('role', 'img');
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const xrCamera = new THREE.PerspectiveCamera(60, 1, 0.025, 30);
    const ar = createFloorAR(renderer, (state, message) => current.current.onAR?.(state, message));
    const arRef = current.current.arRef;
    if (arRef) arRef.current = ar.control;
    const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 100);
    camera.position.set(2.1, 1.45, 4.8);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.58;
    controls.maxDistance = 6.8;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI / 2 + 0.12;
    controls.enablePan = true;
    scene.add(new THREE.HemisphereLight(0xe0eaff, 0x615575, 1.35));
    const light = (color: number, intensity: number, x: number, y: number, z: number) => {
      const l = new THREE.DirectionalLight(color, intensity);
      l.position.set(x, y, z);
      scene.add(l);
      return l;
    };
    const key = light(0xfff2e2, 3.35, -3.6, 4.6, 2.5);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1024);
    key.shadow.normalBias = 0.0011;
    key.shadow.camera.far = 12;
    key.target.position.y = 0.95;
    scene.add(key.target);
    key.shadow.camera.left = -1.15;
    key.shadow.camera.right = 1.15;
    key.shadow.camera.top = 1.18;
    key.shadow.camera.bottom = -1.18;
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.000055;
    light(0xb1d7ff, 3.1, 2, 3, -3);
    light(0xffffff, 1, -2, 2, 3);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(3, 96),
      new THREE.ShadowMaterial({ opacity: 0.25 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.005;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(6, 40, 0x6a343a, 0x332629);
    grid.position.y = -0.002;
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.22;
    scene.add(grid);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.585, 96),
      new THREE.MeshBasicMaterial({
        color: 0xd14a56,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.4,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    scene.add(ring);
    const root = new THREE.Group();
    scene.add(root);

    let cloth: THREE.Mesh[] = [];
    let lastStats = -1;
    let previousMode: ViewMode = 'fabric';
    let binding: ClothBinding | null = null;
    let avatar: ReturnType<typeof dressForm> | undefined;
    let stepScale = 1,
      poseTime = 0;
    const motion = new Float32Array(16);
    let accepted:
      | {
          positions: Float32Array;
          strain: Float32Array;
          tension: Float32Array;
          motion: Float32Array;
        }
      | undefined;
    let previousConflict = false;
    let held = false;
    let configuredSettings: SimulationSettings | undefined;
    const templates = new Map<string, GLTF>();
    const assets = new Map<Style, StyleAsset>();
    const pending = new Set<Style>();
    let disposed = false;

    // Render the exact garment and its UV materials for each wardrobe card.
    function thumbnail(id: Style, asset: StyleAsset) {
      const canvas = current.current.thumbnails?.[id];
      if (!canvas || renderer.xr.isPresenting) return;
      const preview = new THREE.Scene();
      preview.add(new THREE.HemisphereLight(0xffffff, 0x908198, 2.1));
      const key = new THREE.DirectionalLight(0xfff5e9, 2.3);
      key.position.set(2, 3, 4);
      preview.add(key);
      const material = new THREE.MeshStandardMaterial({
        color: id === 'sweater' ? '#354e91' : id === 'slacks' ? '#202025' : '#ffffff',
        map: id === 'sweater' || id === 'slacks' ? null : asset.map,
        normalMap: id === 'sweater' ? null : asset.normalMap,
        side: THREE.DoubleSide,
      });
      const item = new THREE.Mesh(asset.pattern, material);
      item.rotation.y = -0.32;
      preview.add(item);
      const box = new THREE.Box3().setFromObject(item, true);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const extent = Math.max((size.x * 7) / 6, size.y) * 0.54;
      const cam = new THREE.OrthographicCamera(
        (-extent * 6) / 7,
        (extent * 6) / 7,
        extent,
        -extent,
        0.01,
        6,
      );
      cam.position.copy(center);
      cam.position.z += 2;
      const target = renderer.domElement;
      const scale = Math.min(1, target.width / canvas.width, target.height / canvas.height);
      const w = canvas.width * scale,
        h = canvas.height * scale;
      const ratio = renderer.getPixelRatio();
      const old = renderer.getViewport(new THREE.Vector4());
      renderer.setViewport(0, 0, w / ratio, h / ratio);
      renderer.render(preview, cam);
      canvas
        .getContext('2d')
        ?.drawImage(target, 0, target.height - h, w, h, 0, 0, canvas.width, canvas.height);
      renderer.setViewport(old);
      renderer.render(scene, camera);
      material.dispose();
    }
    function needed(id: Style) {
      const p = current.current;
      return outfitPieces(p.model, p.imports).some((item) => !item.file && item.style === id);
    }
    function requestStyle(id: Style) {
      if (pending.has(id) || assets.has(id)) return;
      pending.add(id);
      loadStyle(id)
        .then((asset) => {
          if (disposed) {
            asset.dispose();
            return;
          }
          assets.set(id, asset);
          thumbnail(id, asset);
          if (needed(id)) rebuild(current.current.model, current.current.wireframe);
        })
        .catch(() => {
          if (!disposed && needed(id))
            setIssue('Could not load this garment. Choose another style or reload.');
        })
        .finally(() => pending.delete(id));
    }
    const disposeRoot = () => {
      if (binding) {
        scene.remove(binding.pinPoints, binding.marker);
        binding.dispose();
        binding = null;
      }
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
      root.clear();
    };
    const rate = new SimulationRate();
    let benchmark = {
      times: [] as number[],
      frames: [] as number[],
      held: 0,
      retries: 0,
      conflicts: 0,
      count: 0,
      ar: false,
    };
    function rebuild(model: ModelState, wireframe: boolean) {
      const p = current.current;
      if (p.placementBody) p.placementBody.current = null;
      const pieces = outfitPieces(model, p.imports);
      const style = pieces[0].file ? undefined : pieces[0].style;
      const template = templates.get(model.bodyType);
      setIssue('');
      disposeRoot();
      root.visible = true;
      avatar = undefined;
      stepScale = 1;
      poseTime = 0;
      motion.fill(0);
      accepted = undefined;
      held = false;
      previousConflict = false;
      lastStats = -1;
      rate.reset();
      benchmark = { times: [], frames: [], held: 0, retries: 0, conflicts: 0, count: 0, ar: false };
      cloth = [];
      p.onFit?.(null);
      for (const item of pieces) if (!item.file) requestStyle(item.style);
      if (!template || pieces.some((item) => !item.file && !assets.has(item.style))) return;
      root.rotation.y = -0.15;
      const h = model.measurements.height / 175;
      avatar = dressForm(template.scene, model, root, p.neutral, wireframe);
      if (p.placementBody)
        p.placementBody.current = {
          points: avatar.points.slice(),
          faces: avatar.faces,
          yaw: root.rotation.y,
          height: model.measurements.height / 100,
        };
      let lowerIndex = -1;
      for (const piece of pieces) {
        if (piece.slot === 'lower') lowerIndex = cloth.length;
        if (!piece.file) {
          const mesh = makeStyle(
            assets.get(piece.style)!,
            { ...model, garment: piece.style, color: piece.color },
            wireframe,
          );
          root.add(mesh);
          cloth.push(mesh);
          continue;
        }
        const { garment: source, placement } = piece.file;
        const importedGroup = new THREE.Group();
        const factor = unitScales[placement.unit] * placement.scale;
        importedGroup.scale.set(factor, factor / h, factor);
        importedGroup.position.set(placement.x, placement.y / h, placement.z);
        importedGroup.rotation.y = (placement.yaw * Math.PI) / 180;
        const poseFit = fitOpenings(
          source,
          placement,
          piece.slot,
          avatar.body,
          root.rotation.y,
          avatar.points,
        );
        source.group.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const material = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
            const copy = m.clone();
            if (
              source.useColor &&
              !(source.projectSlot && piece.color === '#ffffff') &&
              'color' in copy &&
              copy.color instanceof THREE.Color
            )
              copy.color.set(
                piece.color === '#ffffff' &&
                  /\.z(pac|prj)$/i.test(source.name) &&
                  !('map' in copy && copy.map)
                  ? '#4f77b2'
                  : piece.color,
              );
            if ('wireframe' in copy) copy.wireframe = wireframe;
            return copy;
          });
          const mesh = new THREE.Mesh(
            o.geometry.clone(),
            Array.isArray(o.material) ? material : material[0],
          );
          poseFit?.(mesh.geometry);
          mesh.name = o.name;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          importedGroup.add(mesh);
          cloth.push(mesh);
        });
        root.add(importedGroup);
      }

      if (cloth.length) {
        root.visible = false;
        root.updateMatrixWorld(true);
        try {
          configuredSettings = p.simulation ?? defaultSimulation;
          binding = new ClothBinding(cloth, configuredSettings, lowerIndex);
          binding.attach(avatar.body, h * 1.75);
          const surface = new SkinContact(binding.solver, avatar.points.slice(), avatar.faces);
          surface.regions = avatar.regions;
          binding.solver.surface = surface;
          if (style === 'shirt' || style === 'sweater')
            binding.solver.cuffs = avatar.arms.map(
              (arm) => new Cuff(binding!.solver.positions, arm),
            );
          binding.solver.waist = new WaistBand(binding.solver.rest, h * 1.75);
          scene.add(binding.pinPoints, binding.marker);
        } catch (e) {
          binding?.dispose();
          binding = null;
          root.visible = false;
          cloth.forEach((mesh) => (mesh.visible = false));
          const message = e instanceof Error ? e.message : 'Could not simulate this garment.';
          setIssue(message);
          p.onSimulationError?.(message);
        }
      }
      p.onReady();
    }
    let currentFocus: Focus = 'full';
    function frameDetail(focus: Focus) {
      const h = current.current.model.measurements.height / 175;
      const aspect = Math.min(1, Math.max(camera.aspect, 0.52));
      if (focus === 'full') {
        reset();
        return;
      }
      if (focus === 'waist') {
        controls.target.set(0, 1.08 * h, 0);
        camera.position.set(0.47, 1.16 * h, 1.13 / aspect);
      } else if (focus === 'elbow') {
        controls.target.set(0.345, 1.19 * h, 0.055);
        camera.position.set(1.16, 1.27 * h, 0.76 / aspect);
      } else {
        controls.target.set(0, (current.current.paired ? 0.49 : 0.69) * h, 0);
        camera.position.set(0.5, 0.84 * h, 2.12 / aspect);
      }
      controls.update();
    }
    const reset = () => {
      const p = current.current;
      if (p.paired) {
        const height = p.model.measurements.height / 100;
        const distance = (height * 2.14) / Math.min(1, Math.max(0.52, camera.aspect * 1.28));
        camera.position.set(-Math.sin(0.15) * distance, height * 0.62, Math.cos(0.15) * distance);
        controls.target.set(0, height * 0.5, 0);
      } else {
        camera.position.set(1.2, 1.25, 4.6);
        controls.target.set(0, 0.9, 0);
      }
      controls.update();
    };
    const exportCloth = () => {
      if (held || binding?.solver.surface?.intersections !== 0) {
        current.current.onSimulationError?.('Resolve intersections before export.');
        return;
      }
      const group = new THREE.Group();
      root.updateMatrixWorld(true);
      for (const mesh of cloth) {
        const copy = new THREE.Mesh(mesh.geometry.clone(), mesh.material);
        copy.name = mesh.name;
        copy.geometry.applyMatrix4(mesh.matrixWorld);
        copy.geometry.deleteAttribute('color');
        copy.geometry.computeVertexNormals();
        group.add(copy);
      }
      const nativeCredit = Object.values(current.current.imports ?? {})
        .map((file) => file.garment.credit)
        .filter(Boolean)
        .join('\n# ');
      const output =
        (nativeCredit ? '# ' + nativeCredit + '\n' : '') + new OBJExporter().parse(group);
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      if (!output) return;
      const url = URL.createObjectURL(new Blob([output], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'simulated-garment-metres.obj';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    sceneRef.current = { rebuild, reset, exportCloth };
    rebuild(current.current.model, current.current.wireframe);
    const loader = new GLTFLoader();
    for (const type of ['female', 'male'])
      loader.load(
        assetUrl('models/' + type + '.glb'),
        (gltf) => {
          if (disposed) {
            gltf.scene.traverse((o) => {
              if (o instanceof THREE.Mesh) {
                o.geometry.dispose();
                (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
              }
            });
            return;
          }
          templates.set(type, gltf);
          if (current.current.model.bodyType === type)
            rebuild(current.current.model, current.current.wireframe);
        },
        undefined,
        () => {
          if (!disposed && current.current.model.bodyType === type)
            setIssue('Could not load the body mesh. Reload to retry.');
        },
      );
    const resizeView = () => {
      if (renderer.xr.isPresenting || disposed) return;
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      const frameOutfit = current.current.paired && Math.abs(w / h - camera.aspect) > 0.02;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (frameOutfit) frameDetail(currentFocus);
    };
    const resize = new ResizeObserver(resizeView);
    const afterAR = () => {
      if (!disposed) {
        resizeView();
        for (const [id, asset] of assets) thumbnail(id, asset);
      }
    };
    renderer.xr.addEventListener('sessionend', afterAR);
    resize.observe(container);
    if (current.current.thumbnails)
      for (const id of [
        'sweater',
        'slacks',
        'dress',
        'tee',
        'trousers',
        'camisole',
        'shirt',
        'mensjeans',
        'skirt',
        'shorts',
      ] as const)
        requestStyle(id);
    const timer = new THREE.Clock();

    let lastTime = 0;

    const animate = (_time: number, xrFrame?: XRFrame) => {
      const inAR = renderer.xr.isPresenting;
      if ((current.current.suspended || document.hidden) && !inAR) {
        rate.reset();
        return;
      }
      grid.visible = ring.visible = !inAR && !current.current.paired;
      if (inAR && ar.scan(xrFrame, xrCamera)) return;
      const t = timer.getElapsedTime();
      const frameMs = (t - lastTime) * 1000;
      const delta = Math.min(1 / 60, t - lastTime);

      const p = current.current;
      if (
        binding &&
        avatar &&
        p.simulation &&
        configuredSettings &&
        p.simulation.resetKey !== configuredSettings.resetKey
      ) {
        // Reset skin and garment together even when paused in a bent pose.
        poseTime = 0;
        motion.fill(0);
        stepScale = 1;
        binding.solver.surface?.reset();
        binding.solver.surface?.move(avatar.pose(motion));
        binding.configure(p.simulation);
        configuredSettings = p.simulation;
        accepted = undefined;
      }
      if (!inAR && (p.focus ?? 'full') !== currentFocus) {
        currentFocus = p.focus ?? 'full';
        frameDetail(currentFocus);
      }
      controls.autoRotate = !inAR && (p.autoRotate || p.pose === 'turn');
      controls.autoRotateSpeed = 1.5;
      controls.enabled = !inAR && !p.simulation?.editPins;
      const cameraMoved = !inAR && controls.update();
      if (
        (binding?.settling || binding?.waiting || (binding?.gpuReady && frameMs < 15.5)) &&
        (p.simulation ?? defaultSimulation) === configuredSettings
      ) {
        // Keep camera input and XR responsive during readback without resubmitting identical shadow passes.
        if (inAR || cameraMoved) renderer.render(scene, inAR ? xrCamera : camera);
        return;
      }
      lastTime = t;
      if ((p.simulation ?? defaultSimulation) === configuredSettings) binding?.consumeGPU();
      if (!p.simulation || p.simulation.running) poseTime += delta * stepScale;
      renderer.domElement.style.cursor = p.simulation?.editPins ? 'crosshair' : 'grab';

      const settings = p.simulation ?? defaultSimulation;
      if (avatar && (!binding || (settings.running && binding.solver.elapsed >= 0.1))) {
        const next = approachMotion(motion.slice(), p.pose, poseTime, delta * stepScale);
        if (next.some((v, i) => v !== motion[i])) {
          motion.set(next);
          const points = avatar.pose(motion);
          binding?.solver.surface?.move(points);
        }
      }
      if (binding) {
        if (configuredSettings !== settings) {
          if (settings.resetKey !== configuredSettings?.resetKey) accepted = undefined;
          binding.configure(settings);
          configuredSettings = settings;
        }
        const started = performance.now();
        const mode = p.mode ?? 'fabric';
        const solver = binding.solver;
        const surface = solver.surface!;
        const previousTime = solver.elapsed;
        held = false;
        solver.waistOffset = root.position.y;
        const startup =
          settings.running &&
          !solver.elapsed &&
          p.imports &&
          Object.values(p.imports).some((f) => f?.garment.automatic);
        const currentBinding = binding;
        binding.update(delta, [], mode, () => {
          if (surface.intersections && accepted && settings.running) {
            benchmark.retries++;
            surface.retry(accepted.positions);
          }
          if (surface.intersections === 0) {
            stepScale = Math.min(1, stepScale + 0.05);
            if (!accepted)
              accepted = {
                positions: solver.positions.slice(),
                strain: solver.strain.slice(),
                tension: solver.tension.slice(),
                motion: motion.slice(),
              };
            accepted.positions.set(solver.positions);
            accepted.strain.set(solver.strain);
            accepted.tension.set(solver.tension);
            accepted.motion.set(motion);
            // Start GPU work before updating normals and fit overlays. Only
            // the next tick consumes its output, after this pose is drawn.
            if (startup) void currentBinding.startDrape();
            else if (settings.running) void currentBinding.queueGPU();
          } else if (accepted && avatar) {
            // Reject an invalid step as a unit. Never combine a previous drape
            // with a new body pose. Cancel velocity to avoid repeat impacts.
            held = true;
            stepScale = Math.max(0.0625, stepScale * 0.5);
            motion.set(accepted.motion);
            surface.reset();
            surface.move(avatar.pose(motion));
            solver.positions.set(accepted.positions);
            solver.previous.set(accepted.positions);
            solver.strain.set(accepted.strain);
            solver.tension.set(accepted.tension);
            surface.inspect();
          }
        });
        root.visible = true;
        if (avatar) avatar.body.visible = surface.intersections === 0;
        const conflict = held || !!surface.intersections;
        const elapsed = performance.now() - started + binding.gpuMs;
        if (benchmark.ar !== inAR || !settings.running) rate.reset();
        if (benchmark.ar !== inAR)
          benchmark = {
            ar: inAR,
            times: [],
            frames: [],
            count: 0,
            held: 0,
            retries: 0,
            conflicts: 0,
          };
        if (settings.running) {
          rate.sample(performance.now(), !conflict && solver.elapsed > previousTime);
          benchmark.count++;
          benchmark.held += Number(held);
          benchmark.conflicts += Number(conflict);
          benchmark.times.push(elapsed);
          benchmark.frames.push(frameMs);
          if (benchmark.times.length > 240) {
            benchmark.times.shift();
            benchmark.frames.shift();
          }
        }
        if (t - lastStats > 0.32 || previousMode !== mode || conflict !== previousConflict) {
          previousConflict = conflict;
          const percentile = (values: number[], f: number) =>
            values.slice().sort((a, b) => a - b)[Math.ceil(values.length * f) - 1] ?? 0;
          let hemM = Infinity;
          for (let i = 1; i < solver.positions.length; i += 3)
            hemM = Math.min(hemM, solver.positions[i]);
          const typedArrayBytes = [
            ...new Set([...Object.values(solver), ...Object.values(solver.topology)]),
          ].reduce<number>((total, a) => total + (ArrayBuffer.isView(a) ? a.byteLength : 0), 0);
          p.onStats?.({
            ...solver.stats(elapsed),
            held,
            benchmark: {
              liveBackend: binding.liveBackend,
              gpuFrames: binding.gpuFrames,
              gpuBytes: binding.gpuBytes,
              initialization: binding.initialization,
              parityErrorMm: binding.errorMm,
              sampleCount: benchmark.count,
              heldFrames: benchmark.held,
              retries: benchmark.retries,
              conflictFrames: benchmark.conflicts,
              medianMs: percentile(benchmark.times, 0.5),
              p95Ms: percentile(benchmark.times, 0.95),
              simulationFps: rate.fps,
              gpuMs: binding.gpuMs,
              contactPasses: surface.passes,
              frameP95Ms: percentile(benchmark.frames, 0.95),
              typedArrayBytes,
              hemM,
              heightM: p.model.measurements.height / 100,
              ar: inAR,
              patternEdges: solver.patterned.size,
              stitches: solver.stitches.length,
              sweptHits: solver.sweptHits,
            },
          });
          if (mode !== 'fabric')
            p.onFit?.(binding.analysis.report(binding.solver, binding.selected));
          else if (mode !== previousMode) p.onFit?.(null);
          previousMode = mode;
          lastStats = t;
        }
      }
      renderer.render(scene, inAR ? xrCamera : camera);
    };
    let down: PointerEvent | null = null;
    const beginPick = (event: PointerEvent) => {
      down = event.isPrimary && event.button === 0 ? event : null;
    };
    const finishPick = (event: PointerEvent) => {
      const editing = !!current.current.simulation?.editPins;
      if (
        !binding ||
        !down ||
        down.pointerId !== event.pointerId ||
        Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 5
      )
        return;
      down = null;
      if (!editing && (!current.current.mode || current.current.mode === 'fabric')) return;
      const bounds = container.getBoundingClientRect(),
        mouse = new THREE.Vector2(
          ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
          (-(event.clientY - bounds.top) / bounds.height) * 2 + 1,
        ),
        ray = new THREE.Raycaster();
      ray.setFromCamera(mouse, renderer.xr.isPresenting ? xrCamera : camera);
      const hit = ray.intersectObjects(
        binding.records.map((r) => r.mesh),
        false,
      )[0];
      if (hit) {
        event.preventDefault();
        binding.pick(hit, editing);
      } else if (!editing) binding.selected = -1;
      lastStats = -1;
    };
    container.addEventListener('pointerdown', beginPick, true);
    container.addEventListener('pointerup', finishPick, true);
    renderer.setAnimationLoop(animate);

    return () => {
      disposed = true;
      container.removeEventListener('pointerdown', beginPick, true);
      container.removeEventListener('pointerup', finishPick, true);
      renderer.setAnimationLoop(null);
      renderer.xr.removeEventListener('sessionend', afterAR);
      if (arRef) arRef.current = null;
      ar.dispose();
      resize.disconnect();
      controls.dispose();
      disposeRoot();
      assets.forEach((asset) => asset.dispose());
      templates.forEach((g) =>
        g.scene.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
          }
        }),
      );
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);
  useEffect(() => {
    sceneRef.current?.rebuild(props.model, props.wireframe);
  }, [props.model, props.wireframe, props.neutral, props.imports, props.simulation?.fine]);
  useEffect(() => {
    sceneRef.current?.reset();
  }, [props.resetView, props.paired, props.model.measurements.height]);
  useEffect(() => {
    if (props.exportKey) sceneRef.current?.exportCloth();
  }, [props.exportKey]);
  return (
    <div className="model-renderer" ref={host}>
      {issue && (
        <div className="viewer-error" role="alert">
          {issue}
        </div>
      )}
      {error && (
        <div className="viewer-error">
          <h3>3D rendering is unavailable</h3>
          <p>
            Enable WebGL in your browser to display your model. You can still edit and save your
            measurements.
          </p>
        </div>
      )}
    </div>
  );
}
