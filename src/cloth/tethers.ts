/** Unilateral long-range strain limiters. Use shortest fabric paths so each panel
 * is supported only by pins connected to it through actual cloth edges. */
export class Tethers {
  private neighbors: number[][];
  private distance: Float32Array;
  private anchor: Int32Array;
  private rest: Float32Array;
  constructor(rest: Float32Array, edges: Uint32Array) {
    this.rest = rest;
    this.neighbors = Array.from({ length: rest.length / 3 }, () => []);
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i],
        b = edges[i + 1];
      this.neighbors[a].push(b);
      this.neighbors[b].push(a);
    }
    this.distance = new Float32Array(rest.length / 3);
    this.anchor = new Int32Array(rest.length / 3);
  }
  private length(i: number, j: number) {
    const p = this.rest;
    return Math.hypot(
      p[i * 3] - p[j * 3],
      p[i * 3 + 1] - p[j * 3 + 1],
      p[i * 3 + 2] - p[j * 3 + 2],
    );
  }
  attach(pins: Uint8Array) {
    const q: number[] = [];
    this.anchor.fill(-1);
    this.distance.fill(Infinity);
    for (let i = 0; i < pins.length; i++)
      if (pins[i]) {
        this.anchor[i] = i;
        this.distance[i] = 0;
        q.push(i);
      }
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      for (const j of this.neighbors[i]) {
        const d = this.distance[i] + this.length(i, j);
        if (d + 1e-6 >= this.distance[j]) continue;
        this.distance[j] = d;
        this.anchor[j] = this.anchor[i];
        q.push(j);
      }
    }
    for (let i = 0; i < pins.length; i++)
      if (this.anchor[i] >= 0) {
        const chord = this.length(i, this.anchor[i]);
        this.distance[i] = Math.min(this.distance[i], chord * 1.035 + 0.008);
      }
  }
  limit(p: Float32Array, stretch: number, split = Infinity, inner = stretch) {
    for (let i = 0; i < this.anchor.length; i++) {
      const a = this.anchor[i];
      if (a < 0 || a === i) continue;
      const k = i * 3,
        j = a * 3;
      const x = p[k] - p[j],
        y = p[k + 1] - p[j + 1],
        z = p[k + 2] - p[j + 2],
        d2 = x * x + y * y + z * z;
      const max = this.distance[i] * (1 + (i >= split ? inner : stretch)) + 0.001;
      if (d2 <= max * max) continue;
      const scale = max / Math.sqrt(d2);
      p[k] = p[j] + scale * x;
      p[k + 1] = p[j + 1] + scale * y;
      p[k + 2] = p[j + 2] + scale * z;
    }
  }
}
