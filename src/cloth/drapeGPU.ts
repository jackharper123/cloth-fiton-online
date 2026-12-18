import { fabrics, type ClothSolver } from './solver.ts';

// Color by every touched particle, including the second endpoint of a stitch.
// Each draw of a color is a race-free parallel Gauss-Seidel pass.
export function drapeBatch(s: ClothSolver, live = false) {
  const { lengths, compliance, settings } = s.relaxationData();
  const { edges, bends } = s.topology,
    n = s.pins.length,
    dt = live ? 1 / (60 * settings.substeps) : 1 / 240;
  const state = new Float32Array(8 * n),
    planes = s.surface?.contactPlanes() ?? new Float32Array(n * 4);
  const used = Array.from({ length: n }, () => new Set<number>()),
    groups: number[][] = [];
  function add(i: number, a: number, b: number, target: number, alpha: number, edge = -1) {
    let k = 0;
    while (used[i].has(k) || used[a].has(k) || (b >= 0 && used[b].has(k))) k++;
    if (k > 96) throw Error('High valence mesh');
    used[i].add(k);
    used[a].add(k);
    if (b >= 0) used[b].add(k);
    (groups[k] ??= []).push(i, a, b, target, alpha, 0, edge, 0);
  }
  for (let i = 0; i < n; i++) {
    const fabric = fabrics[i >= s.split ? (settings.bottomFabric ?? 'wool') : settings.fabric];
    state.set(s.positions.subarray(3 * i, 3 * i + 3), 8 * i);
    state[8 * i + 3] = s.inverseMass[i];
    state.set(s.positions.subarray(3 * i, 3 * i + 3), 8 * i + 4);
    state[8 * i + 7] = Math.exp(-fabric.damping * dt);
  }
  for (let i = 0; i < lengths.length; i++)
    add(edges[i * 2], edges[i * 2 + 1], -1, lengths[i], compliance[i] / dt ** 2, i);
  // Opposing-vertex springs approximate bending in the GPU path.
  for (let j = 0; j < bends.length; j += 2) {
    const i = bends[j],
      a = bends[j + 1],
      p = s.rest;
    if (i === a) continue;
    const len = Math.hypot(
      p[i * 3] - p[a * 3],
      p[i * 3 + 1] - p[a * 3 + 1],
      p[i * 3 + 2] - p[a * 3 + 2],
    );
    const bend =
      s.materials[i]?.bend ??
      fabrics[i >= s.split ? (settings.bottomFabric ?? 'wool') : settings.fabric].bend;
    add(i, a, -1, len, 0.00003 / (bend * (live ? (settings.bendingScale ?? 1) : 1) * dt * dt));
  }
  for (const [i, a, b, t] of s.stitches) add(i, a, b, t, 0);
  const gravity = settings.gravity * dt * dt;
  const params = new Uint32Array((2 + groups.length) * 64);
  let start = 0;
  [[], [], ...groups].forEach((g, i) => {
    params.set([i, start, i < 2 ? n : g.length / 8], i * 64);
    new Float32Array(params.buffer)[i * 64 + 3] = gravity;
    start += g.length / 8;
  });
  return { state, planes, params, links: Float32Array.from(groups.flat()), gravity };
}
type Batch = ReturnType<typeof drapeBatch>;
const steps = 4,
  iterations = 3;
export function referenceDrape({ state, planes, links, gravity }: Batch) {
  const p = state.slice(),
    mult = new Float32Array(links.length / 8);
  for (let step = 0; step < steps; step++) {
    for (let i = 0; i < p.length; i += 8)
      if (p[i + 3]) {
        for (let k = i; k < i + 3; k++) {
          const v = p[k];
          p[k] += (v - p[k + 4]) * p[i + 7];
          p[k + 4] = v;
        }
        p[i + 1] -= gravity;
      }
    mult.fill(0);
    for (let iter = 0; iter < iterations; iter++) {
      for (let j = 0; j < links.length; j += 8) {
        const i = links[j] * 8,
          a = links[j + 1] * 8,
          b = links[j + 2] * 8,
          t = links[j + 3],
          alpha = links[j + 4];
        const u = b < 0 ? 1 : 1 - t,
          v = b < 0 ? 0 : t,
          wa = p[a + 3],
          wb = b < 0 ? 0 : p[b + 3];
        const denom = p[i + 3] + wa * u * u + wb * v * v + alpha;
        if (denom < 1e-9) continue;
        const diff = (k: number) => p[i + k] - p[a + k] * u - (b < 0 ? 0 : p[b + k] * v);
        const x = diff(0),
          y = diff(1),
          z = diff(2),
          len = Math.hypot(x, y, z);
        if (len < 1e-8) continue;
        const dl = ((b < 0 ? t : 0) - len - alpha * mult[j / 8]) / denom;
        mult[j / 8] += dl;
        for (let k = 0; k < 3; k++) {
          const d = ((k === 0 ? x : k === 1 ? y : z) * dl) / len;
          p[i + k] += d * p[i + 3];
          p[a + k] -= d * u * wa;
          if (b >= 0) p[b + k] -= d * v * wb;
        }
      }
      for (let i = 0; i < p.length; i += 8)
        if (p[i + 3]) {
          const j = i / 2;
          const depth = Math.max(
            0,
            planes[j + 3] - p[i] * planes[j] - p[i + 1] * planes[j + 1] - p[i + 2] * planes[j + 2],
          );
          for (let k = 0; k < 3; k++) p[i + k] += depth * planes[j + k];
          p[i + 1] = Math.max(0.008, p[i + 1]);
        }
    }
  }
  return p;
}
const code = `
struct Particle { p: vec4f, prev: vec4f }
struct Link { ids: vec4f, data: vec4f }
struct Phase { kind:u32, start:u32, count:u32, gravity:f32 }
@group(0) @binding(0) var<storage,read_write> state:array<Particle>;
@group(0) @binding(1) var<storage,read> planes:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> links:array<Link>;
@group(0) @binding(3) var<uniform> phase:Phase;
@group(0) @binding(4) var<storage,read> air:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> loads:array<f32>;
@compute @workgroup_size(64)
fn solve(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;
 if(i>=phase.count){return;}
 if(phase.kind==0u){
   let v=state[i];
   if(v.p.w>0.0){
     state[i].prev=vec4f(v.p.xyz,v.prev.w);
     state[i].p=vec4f(v.p.xyz+clamp((v.p.xyz-v.prev.xyz)*v.prev.w, vec3f(-0.04),vec3f(0.04))+air[i].xyz-vec3f(0,phase.gravity,0),v.p.w);
   }
 }else if(phase.kind==1u){
   let v=state[i].p;
   if(v.w>0.0){
     let pl=planes[i];
     let depth=max(0.0,pl.w-dot(v.xyz,pl.xyz));
     let velocity=v.xyz-state[i].prev.xyz;
     let tangent=velocity-dot(velocity,pl.xyz)*pl.xyz;
     let q=v.xyz+pl.xyz*depth-tangent*min(1.0,air[i].w*depth/(length(tangent)+1e-10));
     if(air[i].w>0.0){
       state[i].prev+=vec4f(pl.xyz*max(0.0,depth+min(0.0,dot(velocity,pl.xyz))),0);
     }
     state[i].p=vec4f(q.x,max(0.008,q.y),q.z,v.w);
   }
 }else{
   let j=i+phase.start;
   let l=links[j]; let id=u32(l.ids.x); let a=u32(l.ids.y); let b=u32(max(0.0,l.ids.z));
   let stitch=l.ids.z>=0.0;
   let x=state[id].p; let y=state[a].p;
   var z=vec4f(0);
   if(stitch){z=state[b].p;}
   let v=select(0.0,l.ids.w,stitch); let u=1.0-v;
   let diff=x.xyz-y.xyz*u-z.xyz*v;
   let len=length(diff);
   let den=x.w+y.w*u*u+z.w*v*v+l.data.x;
   if(den<1e-9 || len<1e-8){return;}
   let dl=(select(l.ids.w,0.0,stitch)-len-l.data.x*l.data.y)/den;
   links[j].data.y+=dl; if(l.data.z>=0.0){loads[u32(l.data.z)]=l.data.y+dl;}
   let d=vec4f(diff*(dl/len),0);
   state[id].p=x+d*x.w;
   state[a].p=y-d*(u*y.w);
   if(stitch){state[b].p=z-d*(v*z.w);}
 }
}`;
export function verifyDrape(batch: Batch, out: Float32Array) {
  if (out.length !== batch.state.length) throw Error('Invalid GPU result');
  const reference = referenceDrape(batch),
    positions = new Float32Array((out.length / 8) * 3);
  let maxError = 0;
  for (let i = 0; i < out.length; i += 8)
    for (let k = 0; k < 3; k++) {
      const v = out[i + k],
        delta = Math.abs(v - batch.state[i + k]);
      if (!Number.isFinite(v) || delta > (batch.state[i + 3] ? 0.035 : 0))
        throw Error('Unsafe displacement');
      maxError = Math.max(maxError, Math.abs(v - reference[i + k]));
      positions[(i / 8) * 3 + k] = v;
    }
  if (maxError > 0.0005) throw Error('GPU mismatch');
  return { positions, maxError };
}
async function createStream(batch: Batch, signal: AbortSignal, edgeCount: number) {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error('No GPU');
  signal.throwIfAborted();
  const device = await adapter.requestDevice();
  const release = () => device.destroy();
  signal.addEventListener('abort', release, { once: true });
  try {
    signal.throwIfAborted();
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint: 'solve' },
    });
    signal.throwIfAborted();
    const { state, planes, params, links } = batch;
    const make = (data: Float32Array | Uint32Array, usage: number) => {
      const buffer = device.createBuffer({ size: data.byteLength, usage, mappedAtCreation: true });
      new Uint8Array(buffer.getMappedRange()).set(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      buffer.unmap();
      return buffer;
    };
    const buffers = [
      make(state, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST),
      make(planes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      make(links, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
    ];
    const air = make(
      new Float32Array(planes.length),
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    const loads = make(
      new Float32Array(edgeCount),
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    );
    const uniform = make(params, GPUBufferUsage.UNIFORM);
    const groups = Array.from({ length: params.length / 64 }, (_, i) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          ...buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
          { binding: 4, resource: { buffer: air } },
          { binding: 5, resource: { buffer: loads } },
          { binding: 3, resource: { buffer: uniform, offset: i * 256, size: 16 } },
        ],
      }),
    );
    const read = device.createBuffer({
      size: state.byteLength + edgeCount * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const initial = make(links, GPUBufferUsage.COPY_SRC);
    const output = new Float32Array(state.length + edgeCount);
    let lost = false;
    void device.lost.then(() => {
      lost = true;
    });
    const bytes =
      2 * state.byteLength +
      2 * links.byteLength +
      2 * planes.byteLength +
      params.byteLength +
      edgeCount * 8;
    return {
      bytes,
      close: release,
      async dispatch(count: number, wind?: Float32Array) {
        if (lost || signal.aborted) throw Error('GPU unavailable');
        device.queue.writeBuffer(buffers[0], 0, state.buffer);
        device.queue.writeBuffer(buffers[1], 0, planes.buffer);
        if (wind) device.queue.writeBuffer(air, 0, wind.buffer as ArrayBuffer);
        const encoder = device.createCommandEncoder();
        encoder.clearBuffer(loads);
        for (let step = 0; step < count; step++) {
          encoder.copyBufferToBuffer(initial, 0, buffers[2], 0, links.byteLength);
          const pass = encoder.beginComputePass();
          pass.setPipeline(pipeline);
          const dispatch = (i: number) => {
            pass.setBindGroup(0, groups[i]);
            pass.dispatchWorkgroups(Math.ceil(params[64 * i + 2] / 64));
          };
          dispatch(0);
          for (let iter = 0; iter < iterations; iter++) {
            for (let k = 2; k < groups.length; k++) dispatch(k);
            dispatch(1);
          }
          pass.end();
        }
        encoder.copyBufferToBuffer(buffers[0], 0, read, 0, state.byteLength);
        encoder.copyBufferToBuffer(loads, 0, read, state.byteLength, edgeCount * 4);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        signal.throwIfAborted();
        output.set(new Float32Array(read.getMappedRange()));
        read.unmap();
        if (lost) throw Error('Device lost');
        return output;
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
export async function settleGPU(batch: Batch, signal: AbortSignal) {
  const stream = await createStream(batch, signal, batch.links.length / 8);
  try {
    return verifyDrape(batch, (await stream.dispatch(steps)).subarray(0, batch.state.length));
  } finally {
    stream.close();
  }
}

export function unpackFrame(
  batch: Batch,
  result: Float32Array,
  edgeCount: number,
  positions = new Float32Array((3 * batch.state.length) / 8),
  previous = new Float32Array((3 * batch.state.length) / 8),
) {
  const { state } = batch,
    n = state.length / 8;
  if (result.length !== state.length + edgeCount) throw Error('Invalid simulation state');
  for (let j = 0; j < result.length; j++)
    if (!Number.isFinite(result[j])) throw Error('Invalid simulation state');
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const j = 8 * i + k;
      if (
        Math.abs(result[j] - state[j]) > (state[8 * i + 3] ? 0.12 : 0) ||
        Math.abs(result[j + 4] - result[j]) > 0.09
      )
        throw new DOMException('Unstable GPU step', 'UnstableStepError');
      positions[3 * i + k] = result[j];
      previous[3 * i + k] = result[j + 4];
    }
  }
  return { positions, previous, loads: result.subarray(state.length) };
}
export type LiveFrame = ReturnType<typeof unpackFrame>;
export async function liveGPU(s: ClothSolver, signal: AbortSignal) {
  const batch = drapeBatch(s, true),
    { state, planes } = batch;
  const { settings, lengths } = s.relaxationData(),
    count = settings.substeps;
  const stream = await createStream(batch, signal, lengths.length);
  const forces = new Float32Array(planes.length);
  // Only one step can be in flight. The solver copies accepted values before reuse.
  const positions = new Float32Array(s.positions.length),
    previous = new Float32Array(positions.length),
    air = new Float32Array(positions.length);
  return {
    bytes: stream.bytes,
    close: stream.close,
    async step() {
      air.fill(0);
      s.airLoad(1 / (count * 60), air);
      for (let i = 0; i < s.pins.length; i++) {
        for (let k = 0; k < 3; k++) {
          state[8 * i + k] = s.positions[3 * i + k];
          state[8 * i + 4 + k] = s.previous[3 * i + k];
          forces[4 * i + k] = air[3 * i + k];
        }
        state[8 * i + 3] = s.inverseMass[i];
        forces[4 * i + 3] =
          s.materials[i]?.friction ??
          fabrics[i >= s.split ? (settings.bottomFabric ?? 'wool') : settings.fabric].friction;
      }
      s.surface?.contactPlanes(planes);
      return unpackFrame(
        batch,
        await stream.dispatch(count, forces),
        lengths.length,
        positions,
        previous,
      );
    },
  };
}
