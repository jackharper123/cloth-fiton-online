import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readPanels } from '../src/cloth/clo.ts';
const panels = readPanels(readFileSync('public/clo/japanese_school_uniform.zprj'));
await MeshoptSimplifier.ready;
let obj =
  '# 2D panel subset from Japanese school uniform by tabjy, https://github.com/tabjy/clo3d-patterns\n# CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/ | Flattened, separated and simplified by Cloth Fiton Online. Metres.\n';
let offset = 1;
for (const i of [23, 24, 25, 26]) {
  const { indices, rest, id } = panels[i];
  const xy = new Float32Array((rest.length / 2) * 3);
  for (let k = 0; k < rest.length; k += 2) xy.set([rest[k], rest[k + 1], 0], (3 * k) / 2);
  const tri = MeshoptSimplifier.simplify(indices, xy, 3, 2100, 0.001)[0];
  const x0 = Math.min(...rest.filter((_, j) => j % 2 === 0)),
    y0 = Math.min(...rest.filter((_, j) => j % 2 === 1));
  const vertices = new Map();
  obj += 'o ' + id + '\n';
  for (const v of tri)
    if (!vertices.has(v)) {
      vertices.set(v, offset++);
      obj +=
        'v ' +
        (xy[3 * v] - x0 + (i > 24 ? 1.35 : 0)).toFixed(7) +
        ' ' +
        (xy[3 * v + 1] - y0 + (i % 2 ? 0.75 : 0)).toFixed(7) +
        ' 0\n';
    }
  for (let k = 0; k < tri.length; k += 3)
    obj += 'f ' + [0, 1, 2].map((a) => vertices.get(tri[k + a])).join(' ') + '\n';
}
writeFileSync('public/clo/flat-skirt.obj', obj);
