import * as T from 'three';
import { assetUrl } from '../assets.ts';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { sizeChart } from '../model.ts';
import type { Garment, ModelState } from '../model.ts';

export type Style = Exclude<Garment, 'none'>;
export function parsePattern(source: string) {
  const object = new OBJLoader().parse(source);
  const mesh = object.children[0] as T.Mesh;
  const raw = mesh.geometry;
  raw.deleteAttribute('normal');
  const pattern = mergeVertices(raw, 1e-6);
  raw.dispose();
  (mesh.material as T.Material).dispose();
  pattern.computeVertexNormals();
  return pattern;
}

export async function loadStyle(id: Style) {
  const path = assetUrl('wardrobe/' + id);
  const textures = new T.TextureLoader();
  const [source, map, normalMap] = await Promise.all([
    new T.FileLoader().loadAsync(path + '.obj'),
    textures.loadAsync(path + '.png'),
    !['dress', 'camisole', 'slacks'].includes(id) ? textures.loadAsync(path + '-normal.png') : null,
  ]);
  const pattern = parsePattern(source as string);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return {
    pattern,
    id,
    map,
    normalMap,
    dispose() {
      pattern.dispose();
      map.dispose();
      normalMap?.dispose();
    },
  };
}

export type StyleAsset = Awaited<ReturnType<typeof loadStyle>>;

// Grade about the reference block, independent of the wearer's girths.
// Compensate for the viewer's height transform to retain the sewn length.
export function grade(pattern: T.BufferGeometry, model: ModelState) {
  const geo = pattern.clone();
  const pos = geo.getAttribute('position');
  const { chest, waist, hips } = sizeChart[model.size];
  const h = model.measurements.height / 175;
  const length = 1 + { XS: -2, S: -1, M: 0, L: 1, XL: 2 }[model.size] * 0.012;
  geo.computeBoundingBox();
  const top = geo.boundingBox!.max.y;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const girth =
      y < 1.06
        ? T.MathUtils.lerp(hips / 98, waist / 72, T.MathUtils.smoothstep(y, 0.92, 1.06))
        : T.MathUtils.lerp(waist / 72, chest / 92, T.MathUtils.smoothstep(y, 1.06, 1.25));
    const factor = 1 + (girth - 1) * (1 - 0.75 * T.MathUtils.smoothstep(y, 1.27, 1.45));
    const centre = ['mensjeans', 'trousers', 'shorts', 'slacks'].includes(model.garment)
      ? Math.sign(x) * 0.105 * (1 - T.MathUtils.smoothstep(y, 0.69, 0.84))
      : 0;
    const width = ['shirt', 'sweater', 'tee'].includes(model.garment)
      ? T.MathUtils.lerp(
          factor,
          1 + (factor - 1) * 0.18,
          T.MathUtils.smoothstep(Math.abs(x), 0.15, 0.25),
        )
      : factor;
    pos.setXYZ(i, centre + (x - centre) * width, top + ((y - top) * length) / h, z * factor);
  }
  // Put the feet through the cuffs before releasing excess trouser length.
  if (['trousers', 'mensjeans', 'slacks'].includes(model.garment) && h < 1) {
    const start = pos.clone(),
      original = pattern.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = original.getY(i);
      const cuff = 0.055 * (1 - T.MathUtils.smoothstep(y, 0.12, 0.72));
      const inset =
        model.bodyType === 'male' && model.garment === 'trousers'
          ? 0.05 * T.MathUtils.smoothstep(y, 0.6, 0.73) * (1 - T.MathUtils.smoothstep(y, 0.73, 0.9))
          : 0;
      start.setY(i, Math.max(pos.getY(i), y + cuff) - inset);
    }
    geo.setAttribute('arrangement', start);
  }
  // Start the sleeves in the neutral arm pose before the solver takes up ease.
  // This changes placement only. Rest distances and bending still use the graded mesh.
  if (['shirt', 'tee'].includes(model.garment)) {
    const original = pattern.getAttribute('position');
    const start = pos.clone();
    for (let i = 0; i < pos.count; i++) {
      const x = original.getX(i),
        y = original.getY(i);
      const w =
        T.MathUtils.smoothstep(Math.abs(x), 0.14, 0.215) *
        (model.garment === 'shirt' ? 1 : T.MathUtils.smoothstep(y, 1.15, 1.26));
      const shift =
        model.garment === 'shirt'
          ? model.bodyType === 'female'
            ? -0.026
            : -0.019
          : model.bodyType === 'female'
            ? -0.02
            : 0.004;
      start.setXYZ(
        i,
        T.MathUtils.lerp(pos.getX(i), x + Math.sign(x) * shift, w),
        T.MathUtils.lerp(pos.getY(i), y, w) +
          (model.garment === 'shirt' ? 0.038 * T.MathUtils.smoothstep(Math.abs(x), 0.33, 0.46) : 0),
        T.MathUtils.lerp(
          pos.getZ(i),
          original.getZ(i) +
            (model.garment === 'shirt' && model.bodyType === 'female'
              ? 0.036 * T.MathUtils.smoothstep(Math.abs(x), 0.32, 0.48)
              : 0),
          w,
        ),
      );
    }
    geo.setAttribute('arrangement', start);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}
export function makeStyle(asset: StyleAsset, model: ModelState, wireframe: boolean) {
  const knit = asset.id === 'sweater',
    wool = asset.id === 'slacks';
  const mesh = new T.Mesh(
    grade(asset.pattern, model),
    new T.MeshPhysicalMaterial({
      sheen: wool ? 0.065 : knit ? 0.15 : 0.34,
      sheenColor: new T.Color('#d3dbea'),
      sheenRoughness: 0.74,
      color:
        model.color === '#ffffff' && (knit || wool) ? (knit ? '#2f4889' : '#161619') : model.color,
      map: !knit && !wool && model.color === '#ffffff' ? asset.map : null,
      normalMap: asset.normalMap,
      bumpMap: wool ? asset.map : null,
      bumpScale: 0.00016,
      normalScale: knit ? new T.Vector2(0.24, 0.24) : new T.Vector2(0.55, 0.55),
      side: T.DoubleSide,
      roughness: 0.82,
      wireframe,
    }),
  );
  mesh.name = asset.id;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
