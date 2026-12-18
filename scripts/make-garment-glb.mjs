import { readFile, writeFile } from 'node:fs/promises';
const obj = await readFile('tests/fixtures/cloth-test-dress.obj', 'utf8');
const positions = [],
  faces = [];
for (const line of obj.split('\n')) {
  const parts = line.split(' ');
  if (parts[0] === 'v') positions.push(...parts.slice(1).map(Number));
  if (parts[0] === 'f') faces.push(...parts.slice(1).map((n) => Number(n) - 1));
}
const p = Float32Array.from(positions),
  indices = Uint32Array.from(faces),
  bin = Buffer.concat([Buffer.from(p.buffer), Buffer.from(indices.buffer)]);
const json = {
  asset: { version: '2.0', generator: 'Authored cloth test fixture' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [
    {
      name: 'Sample garment',
      primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }],
    },
  ],
  materials: [
    {
      name: 'Sample blue',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [0.15, 0.35, 0.8, 1],
        metallicFactor: 0,
        roughnessFactor: 0.75,
      },
    },
  ],
  buffers: [{ byteLength: bin.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: p.byteLength, target: 34962 },
    { buffer: 0, byteOffset: p.byteLength, byteLength: indices.byteLength, target: 34963 },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: p.length / 3,
      type: 'VEC3',
      min: [-0.31, 0.48, -0.23],
      max: [0.31, 1.39, 0.23],
    },
    { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
  ],
};
let text = JSON.stringify(json);
while (Buffer.byteLength(text) % 4) text += ' ';
const jsonBuffer = Buffer.from(text),
  result = Buffer.alloc(12 + 8 + jsonBuffer.length + 8 + bin.length);
result.writeUInt32LE(0x46546c67, 0);
result.writeUInt32LE(2, 4);
result.writeUInt32LE(result.length, 8);
result.writeUInt32LE(jsonBuffer.length, 12);
result.writeUInt32LE(0x4e4f534a, 16);
jsonBuffer.copy(result, 20);
const offset = 20 + jsonBuffer.length;
result.writeUInt32LE(bin.length, offset);
result.writeUInt32LE(0x004e4942, offset + 4);
bin.copy(result, offset + 8);
await writeFile('tests/fixtures/cloth-test-dress.glb', result);
