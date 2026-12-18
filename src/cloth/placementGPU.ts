/// <reference types="@webgpu/types" />
import { width, height, depth } from './placementField.ts';
import type { PlacementJob } from './placementField.ts';

// One workgroup per translation. No floating point atomics or per-vertex
// round trips. Read back one integer cost per candidate.
const shader = `
@group(0) @binding(0) var<storage,read> cells: array<u32>;
@group(0) @binding(1) var<storage,read> points: array<vec4i>;
@group(0) @binding(2) var<storage,read> offsets: array<vec4i>;
@group(0) @binding(3) var<storage,read_write> scores: array<u32>;
var<workgroup> partial: array<u32,64>;
@compute @workgroup_size(64)
fn rank(@builtin(workgroup_id) group:vec3u, @builtin(local_invocation_index) lane:u32) {
  var sum=0u;
  let delta=offsets[group.x].xyz;
  for(var i=lane;i<arrayLength(&points);i+=64u) {
    let q=points[i].xyz+delta;
    if(all(q>=vec3i(0)) && all(q<vec3i(${width},${height},${depth}))) {
      let index=u32((q.y*${width}+q.x)*${depth}+q.z);
      let distanceCells=(cells[index>>2u]>>((index&3u)*8u))&255u;
      sum+=distanceCells*distanceCells;
    }
  }
  partial[lane]=sum;
  workgroupBarrier();
  for(var n=32u;n>0u;n=n>>1u) {
    if(lane<n){partial[lane]+=partial[lane+n];}
    workgroupBarrier();
  }
  if(lane==0u){scores[group.x]=partial[0];}
}`;

export async function scoreGPU(job: PlacementJob, signal: AbortSignal) {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter || signal.aborted) throw Error('No GPU adapter');
  const device = await adapter.requestDevice();
  const release = () => device.destroy();
  signal.addEventListener('abort', release, { once: true });
  try {
    signal.throwIfAborted();
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: shader }), entryPoint: 'rank' },
    });
    signal.throwIfAborted();
    const size = job.offsets.byteLength / 4;
    const results = device.createBuffer({
      size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const readback = device.createBuffer({
      size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const inputs = [job.field, job.points, job.offsets].map((data) => {
      const buffer = device.createBuffer({
        size: data.byteLength,
        usage: GPUBufferUsage.STORAGE,
        mappedAtCreation: true,
      });
      new Uint8Array(buffer.getMappedRange()).set(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      buffer.unmap();
      return buffer;
    });
    const bindings = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [...inputs, results].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindings);
    pass.dispatchWorkgroups(size / 4);
    pass.end();
    encoder.copyBufferToBuffer(results, 0, readback, 0, size);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const scores = new Uint32Array(readback.getMappedRange()).slice();
    readback.unmap();
    return scores;
  } finally {
    signal.removeEventListener('abort', release);
    release();
  }
}
