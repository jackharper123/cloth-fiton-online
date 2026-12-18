import { flatFromMesh, wrapPatterns, garmentPanels } from './flat.ts';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unzipSync } from 'fflate';
import { construct, parseConstruction, type Construction } from './construction.ts';
import { buildTopology } from './topology.ts';
export type GarmentPlacement = {
  unit: 'm' | 'cm' | 'mm';
  scale: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
};
export type ImportedGarment = {
  id: string;
  name: string;
  group: THREE.Group;
  // Unique particles in the detected units converted to metres, before placement.
  sourcePoints: Float32Array;
  flatAnchor?: string;
  suit?: boolean;
  nativePanels: boolean;
  projectSlot?: 'upper' | 'lower';
  matchingLower?: ImportedGarment;
  fabricHint?: import('./solver.ts').Fabric;
  construction?: Construction;
  openEdges?: number[][];
  sourceTriangles: Uint32Array;
  patterns?: import('./clo.ts').Panel[];
  automatic?: import('./arrange.ts').Arrangement;
  closed: boolean;
  tube: boolean;
  particles: number;
  faces: number;
  components: number;
  useColor: boolean;
  credit?: string;
  warnings: string[];
  placement: GarmentPlacement;
  dispose: () => void;
};
export const unitScales = { m: 1, cm: 0.01, mm: 0.001 };
const MAX_BYTES = 50 * 1024 * 1024;
const basename = (s: string) =>
  decodeURIComponent(s.replaceAll('\\', '/').split('/').pop() || '').toLowerCase();
export function validateGLTFResources(json: Record<string, unknown>) {
  const extensions = (json.extensionsRequired || []) as string[];
  if (extensions.some((x) => ['KHR_draco_mesh_compression', 'EXT_meshopt_compression'].includes(x)))
    throw new Error(
      'Export an uncompressed GLB garment. Draco/Meshopt compressed imports are not supported by this cloth importer.',
    );
  for (const item of [
    ...((json.buffers || []) as { uri?: string }[]),
    ...((json.images || []) as { uri?: string }[]),
  ])
    if (item.uri && /^(https?:|file:|\/\/)/i.test(item.uri))
      throw new Error(
        'External resource URLs are blocked. Embed textures in GLB or select the local texture files together with the garment.',
      );
}
/** Parse selected files locally. The loading manager only resolves the chosen local resources. */
export async function importGarment(selected: File[]): Promise<ImportedGarment> {
  return readGarment(selected);
}
async function readGarment(
  selected: File[],
  directPac?: Uint8Array,
  prepared?: import('./posedOutfit.ts').ProjectPiece,
): Promise<ImportedGarment> {
  if (!selected.length) throw new Error('Choose a garment mesh.');
  const archive = selected.find((f) => /\.(zip|zprj|zpac)$/i.test(f.name));
  const project = archive && /\.zprj$/i.test(archive.name) ? archive : undefined;
  const large =
    project && project.size > MAX_BYTES && /^\s*ZPRJ/.test(await project.slice(0, 16).text())
      ? project
      : undefined;
  if (selected.reduce((sum, f) => sum + (f === large ? 0 : f.size), 0) > MAX_BYTES)
    throw new Error('Choose a garment and textures totaling at most 50 MB.');
  let files = selected;
  const warnings: string[] = [];

  const companion = selected.find((f) => /\.fiton\.json$/i.test(f.name));
  if (companion && companion.size > 4 * 1024 * 1024) throw Error('Companion file exceeds 4 MB.');
  const supplied = companion ? parseConstruction(await companion.text()) : undefined;
  let credit: string | undefined;
  let flatAnchor: string | undefined;
  let patterns: ImportedGarment['patterns'];
  let fabricHint: ImportedGarment['fabricHint'];
  let suit = false;
  let native: THREE.Mesh | undefined;
  if (prepared && archive) {
    native = prepared.mesh;
    patterns = prepared.panels;
    files = [archive];
    warnings.push(prepared.warning);
    fabricHint = 'cotton';
  } else if (
    archive &&
    (directPac ||
      (/\.(zprj|zpac)$/i.test(archive.name) &&
        /^\s*Z(PRJ|PAC)/.test(await archive.slice(0, 16).text())))
  ) {
    try {
      const { patternData, decodePatterns, panelMesh, bakedPrint } = await import('./clo.ts');
      const input = directPac
        ? undefined
        : archive === large
          ? await (await import('./projectArchive.ts')).readProjectPack(archive)
          : new Uint8Array(await archive.arrayBuffer());
      const pac = directPac ?? patternData(input!);
      const decoded = decodePatterns(pac, supplied?.nativePlacementM);
      const panels =
        decoded[0].flat || supplied?.nativePlacementM ? decoded : garmentPanels(decoded);
      if (panels.length !== decoded.length)
        warnings.push(
          'Excluded ' + (decoded.length - panels.length) + ' inactive or detached staging pieces.',
        );
      patterns = panels;
      const bundled = crypto.subtle
        ? Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(pac))),
            (b) => b.toString(16).padStart(2, '0'),
          ).join('')
        : '';
      const uniform =
        bundled === '0cc1b9d3aced65d75faa2af0e235fd97a669a9a38d032bf6df5ec31356708846';
      suit = bundled === '20720b83bead7774c8add6fd79d7897e0384904126ab3ae1084d095f67398ac6';
      if (
        suit ||
        uniform ||
        bundled === '0a61ba05889f66406f1b878a2a889db1213a698c8b9415bf57fd947c3e573f5c'
      )
        credit =
          'Adapted from ' +
          (suit ? 'Catsuit' : uniform ? 'Japanese school uniform' : 'Competition swimsuit') +
          ' by tabjy, https://github.com/tabjy/clo3d-patterns | CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/ | Simplified, arranged and simulated by Cloth Fiton Online';
      if (!credit && !supplied && !panels[0].flat) {
        const pair = await (
          await import('./posedOutfit.ts')
        ).posedOutfit(pac, panels, archive.name);
        if (pair) {
          const upper = await readGarment(selected, undefined, pair.upper);
          try {
            upper.matchingLower = await readGarment(selected, undefined, pair.lower);
            return upper;
          } catch (error) {
            upper.dispose();
            throw error;
          }
        }
      }
      const savedCount = panels.length;
      // Match the supplied uniform's hanging sleeves to the studio A-pose.
      if (
        uniform &&
        !supplied?.nativePlacementM &&
        panels.length === 31 &&
        panels[0].points.length === 6573 &&
        panels[24].points.length === 92733
      ) {
        // Detached ornamental strips have no saved stitch constraints.
        panels.splice(27, 4);
        panels.splice(14, 4);
        warnings.push('Sleeves arranged for the A-pose. Eight decorative strips omitted.');
      }
      // Find sewing contacts in the source pose, before rotating sleeve interiors.
      const flat = panels[0].flat ? wrapPatterns(panels, archive.name) : undefined;
      flatAnchor = flat?.anchor;
      let print: ReturnType<typeof bakedPrint>;
      if (input && !flat && panels.some((p) => p.texture)) {
        try {
          print = bakedPrint(input, pac);
          if (print?.woven) {
            fabricHint = 'cotton';
            warnings.push(
              'Woven jacquard detected. Cotton approximates its low stretch. Adjust the fabric if needed.',
            );
          }
        } catch {
          warnings.push('Could not read the baked fabric print. Using a solid fabric.');
        }
      }
      const { points, triangles, patternVertices, uv } =
        flat ??
        (await panelMesh(
          panels,
          uniform && !supplied?.nativePlacementM
            ? (j, px, py, pz) => {
                if (![8, 9, 12, 13].includes(j)) return [px, py, pz];
                const side = Math.sign(px + 0.061),
                  x = Math.abs(px + 0.061) - 0.165,
                  y = py - 1.35;
                const t = 0.48 * THREE.MathUtils.smoothstep(1.33 - py, 0, 0.085);
                return [
                  side * (0.165 + Math.cos(t) * x - Math.sin(t) * y) - 0.061,
                  1.35 + Math.sin(t) * x + Math.cos(t) * y,
                  pz,
                ];
              }
            : undefined,
          print,
        ));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
      geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
      if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      let map: THREE.Texture | null = null;
      if (print && uv && typeof document !== 'undefined') {
        const url = URL.createObjectURL(
          new Blob([new Uint8Array(print.bytes)], { type: 'image/png' }),
        );
        try {
          map = await new THREE.TextureLoader().loadAsync(url);
          map.wrapS = map.wrapT = THREE.RepeatWrapping;
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = 4;
        } catch {
          warnings.push('Could not display the baked fabric print. Using a solid fabric.');
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      native = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: map ? '#ffffff' : '#4778ac',
          roughness: 0.78,
          map,
        }),
      );
      native.name = archive.name;
      geometry.userData.patternVertices = patternVertices;
      files = [archive];
      if (!flat)
        warnings.push(
          savedCount +
            ' saved 3D panels. Reduced mesh with estimated seams. Check placement and fabric before simulating.',
        );
    } catch (error) {
      throw Error(
        (error instanceof Error ? error.message : 'Unsupported native data.') +
          ' Export a Thin, welded OBJ or GLB from CLO for this project.',
      );
    }
  } else if (archive) {
    let uncompressed = 0,
      count = 0;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(await archive.arrayBuffer()), {
        filter: (entry) => {
          if (++count > 1000) throw new Error('Too many archive entries.');
          const supported =
            /\.(obj|glb|gltf|bin|mtl|png|jpe?g|webp|fiton\.json|zpac|zprj|pac)$/i.test(entry.name);
          if (supported) {
            uncompressed += entry.originalSize;
            if (uncompressed > MAX_BYTES) throw new Error('Expanded assets exceed 50 MB.');
          }
          return supported;
        },
      });
    } catch (e) {
      throw new Error(
        'Could not read this archive safely. Export the garment from CLO as a Thin, welded OBJ or GLB. ' +
          (e instanceof Error ? e.message : ''),
      );
    }
    const packs = Object.keys(entries).filter((n) => /\.(zpac|pac|zprj)$/i.test(n));
    if (packs.length > 1) throw Error('Choose one garment pack at a time.');
    if (packs.length && !/\.pac$/i.test(packs[0])) {
      const pack = entries[packs[0]];
      if (!/^\s*Z(PRJ|PAC)/.test(new TextDecoder().decode(pack.subarray(0, 16))))
        throw Error('Unrecognized embedded CLO garment pack.');
      return importGarment([
        new File([new Uint8Array(pack)], packs[0]),
        ...selected.filter((f) => /\.fiton\.json$/i.test(f.name)),
        ...Object.keys(entries)
          .filter((n) => /\.fiton\.json$/i.test(n))
          .map((n) => new File([new Uint8Array(entries[n])], n)),
      ]);
    }
    if (packs.length === 1) {
      return readGarment(
        [
          ...selected,
          ...Object.keys(entries)
            .filter((n) => /\.fiton\.json$/i.test(n))
            .map((n) => new File([new Uint8Array(entries[n])], n)),
        ],
        entries[packs[0]],
      );
    }
    if (!Object.keys(entries).some((n) => /\.(obj|glb|gltf)$/i.test(n)))
      throw new Error(
        'This native CLO project does not contain a directly usable OBJ/GLB export. Open it in a licensed CLO installation and export Selected Patterns → Thin mesh → Weld → metres. Native pattern/project data is not decoded by this browser app.',
      );
    files = Object.entries(entries).map(([name, data]) => new File([new Uint8Array(data)], name));
    if (/\.(zprj|zpac)$/i.test(archive.name))
      warnings.push(
        'Using an embedded exported mesh from the native archive; CLO pattern, sewing and material settings are not converted.',
      );
  }
  const sidecars = [...new Set([...selected, ...files])].filter((f) =>
    /\.fiton\.json$/i.test(f.name),
  );
  if (sidecars.length > 1 || sidecars[0]?.size > 4 * 1024 * 1024)
    throw Error('Choose a single .fiton.json of at most 4 MB.');
  const construction =
    supplied ?? (sidecars.length ? parseConstruction(await sidecars[0].text()) : undefined);
  const meshFiles = native ? files : files.filter((f) => /\.(obj|glb|gltf)$/i.test(f.name));
  if (meshFiles.length !== 1)
    throw new Error(
      meshFiles.length
        ? 'Select one garment export at a time, plus its textures and material files.'
        : 'Choose an OBJ, GLB, glTF or ZIP containing one garment export.',
    );
  const meshFile = meshFiles[0],
    resources = new Map(files.map((f) => [basename(f.name), f])),
    urls: string[] = [];
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith('data:')) return url;
    if (urls.includes(url)) return url;
    const local = resources.get(basename(url));
    if (!local)
      throw new Error(
        `Missing local resource: ${basename(url)}. Select all export files together, or use embedded GLB.`,
      );
    const objectURL = URL.createObjectURL(local);
    urls.push(objectURL);
    return objectURL;
  });
  let original: THREE.Object3D | undefined;
  const revoke = () => urls.forEach((url) => URL.revokeObjectURL(url));
  try {
    if (native) original = native;
    else if (/\.obj$/i.test(meshFile.name)) {
      const loader = new OBJLoader(manager);
      const mtlFile = files.find((f) => /\.mtl$/i.test(f.name));
      if (mtlFile) {
        const materials = new MTLLoader(manager).parse(await mtlFile.text(), '');
        materials.preload();
        loader.setMaterials(materials);
      }
      const obj = await meshFile.text();
      if (
        obj.startsWith(
          '# 2D panel subset from Japanese school uniform by tabjy, https://github.com/tabjy/clo3d-patterns',
        )
      )
        credit =
          'Uniform skirt by tabjy https://github.com/tabjy/clo3d-patterns | CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/ | Flattened, simplified and simulated by Cloth Fiton Online';
      original = loader.parse(obj);
      if (!mtlFile)
        warnings.push('OBJ imported without MTL: use the wardrobe color controls for its surface.');
    } else {
      const buffer = await meshFile.arrayBuffer();
      let json: Record<string, unknown>;
      if (/\.glb$/i.test(meshFile.name)) {
        const view = new DataView(buffer);
        if (
          buffer.byteLength < 20 ||
          view.getUint32(0, true) !== 0x46546c67 ||
          view.getUint32(4, true) !== 2
        )
          throw new Error('This is not a valid glTF 2.0 GLB.');
        const length = view.getUint32(12, true);
        if (length > buffer.byteLength - 20) throw new Error('Invalid GLB JSON chunk.');
        json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
      } else json = JSON.parse(new TextDecoder().decode(buffer));
      validateGLTFResources(json);
      const gltf = await new GLTFLoader(manager).parseAsync(
        /\.glb$/i.test(meshFile.name) ? buffer : JSON.stringify(json),
        '',
      );
      original = gltf.scene;
      if (gltf.animations.length)
        warnings.push(
          'Baked garment animations are ignored; simulation starts from the exported rest geometry.',
        );
    }
    original.updateMatrixWorld(true);
    const group = new THREE.Group();
    original.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!native) {
        for (let node: THREE.Object3D | null = o; node && node !== original; node = node.parent) {
          if (/^(avatar|mannequin|body|avatar_body)([._ -]?[0-9]+)?$/i.test(node.name)) {
            warnings.push('Excluded avatar mesh ' + node.name + '. Using your measured model.');
            return;
          }
        }
      }
      const geometry = o.geometry.clone(),
        positions = geometry.getAttribute('position'),
        point = new THREE.Vector3();
      if (!positions) return;
      if (o instanceof THREE.SkinnedMesh) o.skeleton.update();
      for (let i = 0; i < positions.count; i++) {
        o.getVertexPosition(i, point);
        point.applyMatrix4(o.matrixWorld);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
      if (construction?.up === 'Z') geometry.rotateX(-Math.PI / 2);
      geometry.deleteAttribute('skinIndex');
      geometry.deleteAttribute('skinWeight');
      geometry.morphAttributes = {};
      geometry.computeVertexNormals();
      const materials = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
        const material = m.clone();
        material.side = THREE.DoubleSide;
        return material;
      });
      const mesh = new THREE.Mesh(geometry, Array.isArray(o.material) ? materials : materials[0]);
      mesh.name = o.name || 'Imported garment';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    if (!group.children.length) throw new Error('The file contains no garment mesh.');
    if (!native) {
      const { reduceDense } = await import('./reduce.ts');
      if (!construction?.panels && !construction?.seams && (await reduceDense(group)))
        warnings.push(
          'Dense export simplified for simulation. Inspect seams, hems and fine details.',
        );
      for (const mesh of group.children)
        if (mesh instanceof THREE.Mesh) mesh.geometry.computeVertexNormals();
    }
    const box = new THREE.Box3().setFromObject(group),
      size = box.getSize(new THREE.Vector3()),
      dimension = Math.max(size.x, size.y, size.z);
    const unit: GarmentPlacement['unit'] =
        construction?.unit ?? (native ? 'm' : dimension > 300 ? 'mm' : dimension > 8 ? 'cm' : 'm'),
      factor = unitScales[unit];
    if (dimension * factor < 0.03 || dimension * factor > 4)
      throw new Error(
        'The garment scale is outside the supported range. Re-export in metres with the avatar excluded.',
      );
    const vertices: number[] = [],
      indices: number[] = [];
    let offset = 0;
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const p = o.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i++)
          vertices.push(p.getX(i) * factor, p.getY(i) * factor, p.getZ(i) * factor);
        const index = o.geometry.index;
        for (let i = 0; i < (index?.count || p.count); i++)
          indices.push(offset + (index ? index.getX(i) : i));
        offset += p.count;
      }
    });
    let topology = buildTopology(vertices, indices);
    if (
      !native &&
      !construction?.panels &&
      !construction?.seams &&
      size.z * factor < 0.0001 &&
      topology.positions.length >= 12 &&
      topology.components.length <= 12 &&
      size.x * factor > 0.37 &&
      size.y * factor > 0.22
    ) {
      const flatPanels = flatFromMesh(topology);
      let wrapped;
      try {
        wrapped = wrapPatterns(flatPanels, meshFile.name);
      } catch (e) {
        warnings.push(e instanceof Error ? e.message : 'Unsupported flat layout.');
      }
      if (wrapped) {
        const mesh = group.children[0] as THREE.Mesh;
        for (const child of group.children.slice(1)) {
          group.remove(child);
          (child as THREE.Mesh).geometry.dispose();
        }
        const points = wrapped.points;
        topology = buildTopology(points, wrapped.triangles);
        if (factor !== 1) for (let k = 0; k < points.length; k++) points[k] /= factor;
        mesh.geometry.dispose();
        mesh.geometry = new THREE.BufferGeometry();
        mesh.geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
        mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(wrapped.uv, 2));
        mesh.geometry.setIndex(new THREE.BufferAttribute(wrapped.triangles, 1));
        if (Array.isArray(mesh.material)) mesh.material = mesh.material[0];
        mesh.geometry.userData.patternVertices = wrapped.patternVertices;
        mesh.geometry.computeVertexNormals();
        box.setFromObject(group);
        box.getSize(size);
        flatAnchor = wrapped.anchor;
        patterns = flatPanels;
      }
    }
    if (flatAnchor)
      warnings.push(
        'Flat pattern preview · Inferred side joins and ' +
          flatAnchor +
          ' placement. Check openings, fit and fabric before use.',
      );
    const info = construct(construction ?? { version: 1 }, topology);
    const first = (group.children[0] as THREE.Mesh).geometry;
    if (construction || native || flatAnchor) {
      const reverse = new Uint32Array(info.placed.length / 3);
      topology.renderMap.forEach((v, i) => {
        reverse[v] = i;
      });
      const original = first.userData.patternVertices;
      if (original && !construction?.panels)
        original.forEach((data: number[], i: number) => {
          const v = topology.renderMap[i];
          info.coords[v] = data;
          info.layers[v] = patterns?.[data[0]]?.layer ?? 0;
        });
      delete first.userData.patternVertices;
      first.userData.construction = {
        coords: info.coords,
        layers: info.layers,
        reverse,
        stitches: info.stitches,
        fabric: construction?.fabric,
        unit: factor,
      };
      if (construction?.panels?.some((d) => d.placementM)) {
        let j = 0;
        for (const o of group.children) {
          const g = (o as THREE.Mesh).geometry,
            attr = g.getAttribute('position');
          for (let i = 0; i < attr.count; i++) {
            const k = topology.renderMap[j++] * 3;
            attr.setXYZ(
              i,
              info.placed[k] / factor,
              info.placed[k + 1] / factor,
              info.placed[k + 2] / factor,
            );
          }
          g.computeBoundingBox();
          g.computeBoundingSphere();
          g.computeVertexNormals();
        }
        box.setFromObject(group);
        box.getSize(size);
      }
    }
    if (topology.components.length > 1 && !info.stitches.length)
      warnings.push(
        `${topology.components.length} disconnected panels. Use CLO’s Weld export; unsewn panels are not automatically stitched.`,
      );
    if (topology.boundaryVertices.length === 0)
      warnings.push(
        'The mesh is closed. A Thin garment export is recommended for surface cloth simulation.',
      );
    if (unit !== 'm')
      warnings.push(`Detected ${unit} coordinates. Verify the import units before simulating.`);
    const center = box.getCenter(new THREE.Vector3());
    const recenter = box.min.y * factor < -0.05;
    const shift = native ? new THREE.Vector3(-center.x, 0, -center.z - 0.025) : new THREE.Vector3();
    if (prepared) shift.set(0, 0, 0);
    else if (native && box.max.y > 1.1) shift.y = 1.455 - box.max.y;
    const dispose = () => {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
            for (const value of Object.values(m))
              if (value instanceof THREE.Texture) value.dispose();
            m.dispose();
          });
        }
      });
      revoke();
    };
    return {
      id: crypto.randomUUID(),
      credit,
      name: meshFile.name.split('/').pop()!,
      group,
      sourcePoints: info.placed,
      sourceTriangles: topology.triangles,
      construction,
      openEdges: info.openEdges,
      flatAnchor,
      suit,
      nativePanels: !!native,
      projectSlot: prepared?.slot,
      fabricHint,
      patterns,
      closed: topology.boundaryVertices.length === 0,
      // Wide tube garments without armholes should start below the arms.
      tube:
        topology.components.length === 1 &&
        topology.boundaryVertices.length > 0 &&
        topology.boundaryVertices.every((i) => {
          const y = info.placed[3 * i + 1] / factor;
          return y < box.min.y + size.y * 0.12 || y > box.max.y - size.y * 0.12;
        }) &&
        topology.boundaryVertices.some(
          (i) => info.placed[3 * i + 1] / factor < box.min.y + size.y * 0.12,
        ) &&
        topology.boundaryVertices.some(
          (i) => info.placed[3 * i + 1] / factor > box.max.y - size.y * 0.12,
        ),
      particles: topology.positions.length / 3,
      faces: topology.triangles.length / 3,
      components: topology.components.length,
      useColor:
        !!native || (/\.obj$/i.test(meshFile.name) && !files.some((f) => /\.mtl$/i.test(f.name))),
      warnings,
      placement: {
        unit,
        scale: 1,
        x: recenter ? -center.x * factor : shift.x,
        y: recenter ? 1.42 - box.max.y * factor : shift.y,
        z: recenter ? -center.z * factor : shift.z,
        yaw: construction?.facing === 'back' ? 180 : 0,
      },
      dispose,
    };
  } catch (e) {
    revoke();
    throw e;
  }
}
