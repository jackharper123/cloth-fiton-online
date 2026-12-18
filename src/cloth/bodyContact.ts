/** Slice an avatar surface into radial cross-sections. First outward hits exclude detached arms. */
export function radialBodySections(
  positions: Float32Array,
  triangles: Uint32Array,
  heights: number[],
  sectors = 48,
): number[][] {
  const result = heights.map(() => new Array<number>(sectors).fill(Infinity));
  for (let i = 0; i < triangles.length; i += 3) {
    const ids = [triangles[i], triangles[i + 1], triangles[i + 2]],
      ys = ids.map((v) => positions[v * 3 + 1]),
      low = Math.min(...ys),
      high = Math.max(...ys);
    for (let row = 0; row < heights.length; row++) {
      const y = heights[row];
      if (y < low || y > high) continue;
      const hits: number[][] = [];
      for (let e = 0; e < 3; e++) {
        const a = ids[e],
          b = ids[(e + 1) % 3],
          ay = positions[a * 3 + 1],
          by = positions[b * 3 + 1];
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          const t = (y - ay) / (by - ay);
          hits.push([
            positions[a * 3] + (positions[b * 3] - positions[a * 3]) * t,
            positions[a * 3 + 2] + (positions[b * 3 + 2] - positions[a * 3 + 2]) * t,
          ]);
        }
      }
      if (hits.length !== 2) continue;
      const [a, b] = hits,
        ex = b[0] - a[0],
        ez = b[1] - a[1];
      for (let sector = 0; sector < sectors; sector++) {
        const angle = (sector / sectors) * Math.PI * 2,
          dx = Math.sin(angle),
          dz = Math.cos(angle),
          den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-10) continue;
        const t = (a[0] * ez - a[1] * ex) / den,
          s = (a[0] * dz - a[1] * dx) / den;
        if (t > 0.01 && s >= -1e-6 && s <= 1 + 1e-6)
          result[row][sector] = Math.min(result[row][sector], t);
      }
    }
  }
  for (let row = 0; row < result.length; row++)
    for (let sector = 0; sector < sectors; sector++)
      if (!Number.isFinite(result[row][sector])) {
        let radius = 0.1;
        for (let distance = 1; distance <= sectors / 2; distance++) {
          const left = result[row][(sector - distance + sectors) % sectors],
            right = result[row][(sector + distance) % sectors];
          if (Number.isFinite(left) || Number.isFinite(right)) {
            radius = Math.max(Number.isFinite(left) ? left : 0, Number.isFinite(right) ? right : 0);
            break;
          }
        }
        result[row][sector] = radius;
      }
  return result;
}
