import type { Pose } from '../model.ts';

// Original procedural motion. Each side contains thigh, knee, ankle,
// shoulder swing, elbow bend and shoulder spread, followed by four torso angles.
// These curves contain no sampled or retargeted third-party animation data.
export function motionAt(pose: Pose, t: number) {
  const out = new Float32Array(16);
  if (pose === 'flex') {
    out[4] = out[10] = 1.45;
    return out;
  }
  if (pose === 'stand' || pose === 'turn') return out;
  if (pose === 'idle') {
    const breath = Math.sin((2 * Math.PI * t) / 4);
    out[3] = breath * 0.008;
    out[9] = -breath * 0.008;
    out[4] = out[10] = 0.035 + breath * 0.008;
    out[14] = breath * 0.006;
    out[15] = breath * 0.004;
    return out;
  }
  const running = pose === 'run';
  const phase = (2 * Math.PI * t) / (running ? 0.72 : 1.1);
  for (const k of [0, 6]) {
    const stride = Math.sin(phase + (k === 0 ? 0 : Math.PI));
    const lift = Math.max(0, -stride);
    out[k] = stride * (running ? 0.38 : 0.24);
    out[k + 1] = 0.025 + lift * lift * (running ? 0.6 : 0.34);
    out[k + 2] = -out[k] * 0.65 - out[k + 1] * 0.7;
    out[k + 3] = -stride * (running ? 0.2 : 0.12);
    out[k + 4] = (running ? 0.55 : 0.15) + stride * 0.045;
    out[k + 5] = -0.015;
  }
  out[12] = Math.sin(phase) * (running ? 0.035 : 0.02);
  out[13] = -out[12] * 0.55;
  out[14] = (running ? 0.035 : 0.008) + Math.cos(2 * phase) * 0.006;
  out[15] = Math.sin(phase) * 0.008;
  return out;
}
export function approachMotion(current: Float32Array, pose: Pose, time: number, dt: number) {
  const target = motionAt(pose, time);
  for (let i = 0; i < target.length; i++) {
    const max = dt * (pose === 'run' ? 4.2 : pose === 'walk' ? 3.6 : 2.4);
    current[i] += Math.max(-max, Math.min(max, target[i] - current[i]));
  }
  return current;
}
