import { readFileSync } from 'node:fs';
import { BufferGeometry, Float32BufferAttribute, Vector3, Box3 } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MeshBVH } from 'three-mesh-bvh';

const [, , candidate, baseline, report, reference] = process.argv;
if (!candidate || !baseline)
  throw Error('Expected candidate.obj reference.obj [report.json reference.json]');
function surface(file) {
  const data = [],
    group = new OBJLoader().parse(readFileSync(file, 'utf8'));
  group.traverse((o) => {
    if (!o.isMesh) return;
    const attr = o.geometry.getAttribute('position');
    for (let i = 0; i < attr.count; i++) data.push(attr.getX(i), attr.getY(i), attr.getZ(i));
  });
  if (!data.length || !data.every(Number.isFinite))
    throw Error('Missing triangle surface in ' + file);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(data, 3));
  const tree = new MeshBVH(geometry);
  const bounds = tree.getBoundingBox(new Box3());
  if (bounds.getSize(new Vector3()).length() > 6)
    throw Error('Use metres and common floor coordinates.');
  return { tree, bounds, points: geometry.getAttribute('position') };
}
const observed = surface(candidate),
  expected = surface(baseline);
function distances(a, b) {
  const point = new Vector3(),
    samples = [];
  for (let i = 0; i < a.points.count; i += Math.ceil(a.points.count / 30000)) {
    point.fromBufferAttribute(a.points, i);
    samples.push(b.tree.closestPointToPoint(point).distance * 1000);
  }
  samples.sort((x, y) => x - y);
  return {
    samples: samples.length,
    medianMm: samples[Math.floor(samples.length / 2)],
    p95Mm: samples[Math.floor(samples.length * 0.95)],
    maxMm: samples.at(-1),
  };
}
function sections(surface) {
  const p = surface.points,
    extent = new Map();
  for (let i = 0; i < p.count; i++) {
    const row = Math.floor(20 * p.getY(i));
    const bounds = extent.get(row) ?? new Box3();
    bounds.expandByPoint(new Vector3().fromBufferAttribute(p, i));
    extent.set(row, bounds);
  }
  return extent;
}
const sectionsA = sections(observed),
  sectionsB = sections(expected);
const silhouette = [];
for (const [row, b] of sectionsB) {
  const a = sectionsA.get(row);
  if (!a) continue;
  const delta = a.getSize(new Vector3()).sub(b.getSize(new Vector3())).multiplyScalar(1000);
  silhouette.push({ floorBandCm: 5 * row, widthDeltaMm: delta.x, depthDeltaMm: delta.z });
}
const results = {
  candidate,
  baseline,
  lowestPointDeltaMm: 1000 * (observed.bounds.min.y - expected.bounds.min.y),
  candidateToReference: distances(observed, expected),
  referenceToCandidate: distances(expected, observed),
  silhouette,
};
if (report && reference) {
  const { stats } = JSON.parse(readFileSync(report, 'utf8')),
    target = JSON.parse(readFileSync(reference, 'utf8'));
  if (stats.held || stats.intersections !== 0 || !stats.time)
    throw Error('Resolve contact and resume the simulation before comparison.');
  if (Number.isFinite(target.hemM))
    results.measuredHemDeltaMm = 1000 * (stats.benchmark.hemM - target.hemM);
  if (Number.isFinite(target.meanStrain))
    results.meanStrainDeltaPoints = 100 * (stats.meanStrain - target.meanStrain);
}
console.log(JSON.stringify(results, null, 2));
