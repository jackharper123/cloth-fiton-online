/** Signed hinge angle across each shared edge. A flat sheet has zero rest angle.
 * Inverse angular stiffness is scaled by triangle height relative to the crease length.
 */
export class BendConstraints {
  private indices: Uint32Array;
  private rest: Float32Array;
  private shape: Float32Array;
  private lambda: Float32Array;
  constructor(indices: Uint32Array, positions: Float32Array) {
    this.indices = indices;
    const count = indices.length / 4;
    this.rest = new Float32Array(count);
    this.shape = new Float32Array(count);
    this.lambda = new Float32Array(count);
    this.solve(positions, null, 0);
  }
  clear() {
    this.lambda.fill(0);
  }
  solve(
    p: Float32Array,
    w: Float32Array | null,
    compliance: number,
    split = Infinity,
    inner = compliance,
  ) {
    const ids = this.indices;
    for (let i = 0; i < this.rest.length; i++) {
      const a = ids[4 * i] * 3,
        b = ids[4 * i + 1] * 3,
        c = ids[4 * i + 2] * 3,
        d = ids[4 * i + 3] * 3;
      const x = p[b] - p[a],
        y = p[b + 1] - p[a + 1],
        z = p[b + 2] - p[a + 2],
        e2 = x * x + y * y + z * z;
      const cx = p[c] - p[a],
        cy = p[c + 1] - p[a + 1],
        cz = p[c + 2] - p[a + 2];
      const dx = p[d] - p[a],
        dy = p[d + 1] - p[a + 1],
        dz = p[d + 2] - p[a + 2];
      const nx = y * cz - z * cy,
        ny = z * cx - x * cz,
        nz = x * cy - y * cx;
      const mx = dy * z - dz * y,
        my = dz * x - dx * z,
        mz = dx * y - dy * x;
      const n2 = nx * nx + ny * ny + nz * nz,
        m2 = mx * mx + my * my + mz * mz;
      if (e2 < 1e-12 || n2 < 1e-17 || m2 < 1e-17) continue;
      const length = Math.sqrt(e2);
      const angle = Math.atan2(
        (x * (ny * mz - nz * my) + y * (nz * mx - nx * mz) + z * (nx * my - ny * mx)) / length,
        nx * mx + ny * my + nz * mz,
      );
      if (!w) {
        this.rest[i] = angle;
        this.shape[i] = Math.max(0.1, (Math.sqrt(n2) + Math.sqrt(m2)) / (3 * e2));
        continue;
      }
      let error = angle - this.rest[i];
      if (error > Math.PI) error -= 2 * Math.PI;
      if (error < -Math.PI) error += 2 * Math.PI;
      const u = (x * cx + y * cy + z * cz) / e2,
        v = (x * dx + y * dy + z * dz) / e2;
      const gc = -length / n2,
        gd = -length / m2;
      const rx = gc * nx,
        ry = gc * ny,
        rz = gc * nz,
        sx = gd * mx,
        sy = gd * my,
        sz = gd * mz;
      const bx = -u * rx - v * sx,
        by = -u * ry - v * sy,
        bz = -u * rz - v * sz;
      const ax = -bx - rx - sx,
        ay = -by - ry - sy,
        az = -bz - rz - sz;
      const wa = w[a / 3],
        wb = w[b / 3],
        wc = w[c / 3],
        wd = w[d / 3];
      const alpha = (ids[4 * i] >= split ? inner : compliance) * this.shape[i];
      const denom =
        wa * (ax * ax + ay * ay + az * az) +
        wb * (bx * bx + by * by + bz * bz) +
        (wc * e2) / n2 +
        (wd * e2) / m2 +
        alpha;
      if (!denom) continue;
      const dl = (-error - alpha * this.lambda[i]) / denom;
      this.lambda[i] += dl;
      p[a] += wa * dl * ax;
      p[a + 1] += wa * dl * ay;
      p[a + 2] += wa * dl * az;
      p[b] += wb * dl * bx;
      p[b + 1] += wb * dl * by;
      p[b + 2] += wb * dl * bz;
      p[c] += wc * dl * rx;
      p[c + 1] += wc * dl * ry;
      p[c + 2] += wc * dl * rz;
      p[d] += wd * dl * sx;
      p[d + 1] += wd * dl * sy;
      p[d + 2] += wd * dl * sz;
    }
  }
}
