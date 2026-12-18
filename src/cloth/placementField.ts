// A coarse horizontal distance field for ranking rigid garment placements.
// The final contact solver always uses the original avatar triangles.
export type PlacementBody = {
  points: Float32Array;
  faces: Uint32Array;
  yaw: number;
  height: number;
};
export const cell = 0.008;
export const width = 192,
  height = 288,
  depth = 96;

export function buildField(body: PlacementBody) {
  const { points, faces, yaw } = body;
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  const p = new Float32Array(points.length);
  // Undo the viewer rotation. The measured height is already in metres.
  for (let i = 0; i < p.length; i += 3) {
    p[i] = (c * points[i] - s * points[i + 2]) / cell + width / 2;
    p[i + 1] = points[i + 1] / cell;
    p[i + 2] = (s * points[i] + c * points[i + 2]) / cell + depth / 2;
  }
  // Rasterize the front and back surfaces down each depth column.
  const near = new Float32Array(width * height).fill(Infinity);
  const far = new Float32Array(width * height).fill(-Infinity);
  for (let i = 0; i < faces.length; i += 3) {
    const a = 3 * faces[i],
      b = 3 * faces[i + 1],
      d = 3 * faces[i + 2];
    const ax = p[a],
      ay = p[a + 1],
      bx = p[b],
      by = p[b + 1],
      cx = p[d],
      cy = p[d + 1];
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-8) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      x1 = Math.min(width - 1, Math.max(ax, bx, cx));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      y1 = Math.min(height - 1, Math.max(ay, by, cy));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const u = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det;
        const v = ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = (1 - u - v) * p[a + 2] + u * p[b + 2] + v * p[d + 2],
          j = y * width + x;
        near[j] = Math.min(near[j], z);
        far[j] = Math.max(far[j], z);
      }
  }
  // Depth to the nearest exterior along X or Z, in cells. Only the interior
  // contributes. A fitted sleeve can sit alongside a shoulder or the waist.
  const field = new Uint8Array(width * height * depth);
  for (let y = 0; y < height; y++) {
    let lo = width,
      hi = -1;
    for (let x = 0; x < width; x++) {
      const j = y * width + x;
      if (near[j] > far[j]) continue;
      lo = Math.min(lo, x);
      hi = x;
      const offset = j * depth;
      for (let z = Math.max(0, Math.ceil(near[j])); z <= Math.min(depth - 1, far[j]); z++)
        field[offset + z] = 1 + Math.floor(Math.min(z - near[j], far[j] - z));
    }
    for (let x = lo + 1; x <= hi; x++) {
      const off = (y * width + x) * depth;
      for (let k = off; k < off + depth; k++) field[k] = Math.min(field[k], field[k - depth] + 1);
    }
    for (let x = hi - 1; x >= lo; x--) {
      const off = (y * width + x) * depth;
      for (let k = off; k < off + depth; k++) field[k] = Math.min(field[k], field[k + depth] + 1);
    }
  }
  return field;
}

export type PlacementJob = { field: Uint8Array; points: Int32Array; offsets: Int32Array };
export function scoreOffset({ field, points, offsets }: PlacementJob, i: number) {
  let score = 0;
  const dx = offsets[i * 4],
    dy = offsets[i * 4 + 1],
    dz = offsets[i * 4 + 2];
  for (let j = 0; j < points.length; j += 4) {
    const x = points[j] + dx,
      y = points[j + 1] + dy,
      z = points[j + 2] + dz;
    if (x < 0 || x >= width || y < 0 || y >= height || z < 0 || z >= depth) continue;
    const penetration = field[(y * width + x) * depth + z];
    score += penetration * penetration;
  }
  return score;
}
export function scoreCPU(job: PlacementJob) {
  return Uint32Array.from({ length: job.offsets.length / 4 }, (_, i) => scoreOffset(job, i));
}
