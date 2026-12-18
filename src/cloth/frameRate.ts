// Count accepted cloth updates, including GPU readback wait in wall time.
// A redraw or rejected contact step consumes time but contributes no frame.
export class SimulationRate {
  private samples: { ms: number; accepted: boolean }[] = [];
  private last?: number;
  private count = 0;
  private duration = 0;
  reset() {
    this.last = undefined;
    this.samples.length = this.duration = this.count = 0;
  }
  sample(now: number, accepted: boolean) {
    const ms = this.last === undefined ? 0 : now - this.last;
    this.last = now;
    if (ms <= 0) return;
    this.samples.push({ ms, accepted });
    this.duration += ms;
    this.count += Number(accepted);
    while (this.duration - this.samples[0].ms >= 2000) {
      const old = this.samples.shift()!;
      this.count -= Number(old.accepted);
      this.duration -= old.ms;
    }
  }
  get fps() {
    return this.duration >= 250 ? (1000 * this.count) / this.duration : undefined;
  }
}
