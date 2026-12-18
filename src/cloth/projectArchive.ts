import { inflateSync } from 'fflate';

// CLO prepends a preview to its ZIP. Locate the central directory from
// the end of the file so a large embedded avatar never enters JS memory.
export async function readProjectPack(file: Blob) {
  const read = async (start: number, size: number) => {
    if (start < 0 || start + size > file.size) throw Error('Invalid CLO archive offset.');
    const bytes = await file.slice(start, start + size).arrayBuffer();
    if (bytes.byteLength !== size) throw Error('Truncated CLO project.');
    return new DataView(bytes);
  };
  const tailStart = Math.max(0, file.size - 65557);
  const tail = await read(tailStart, file.size - tailStart);
  let end = tail.byteLength - 22;
  while (
    end >= 0 &&
    (tail.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)
  )
    end--;
  if (end < 0) throw Error('Missing CLO project directory.');
  const entries = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const directory = tailStart + end - length;
  const base = directory - tail.getUint32(end + 16, true);
  if (entries > 1000 || length > 2 * 1024 * 1024 || base < 0 || tail.getUint32(end + 4, true) !== 0)
    throw Error('Unsupported CLO archive directory.');
  const d = await read(directory, length);
  const decoder = new TextDecoder();
  let match:
    | { offset: number; packed: number; size: number; method: number; name: string; crc: number }
    | undefined;
  for (let i = 0, j = 0; i < entries; i++) {
    if (j + 46 > length || d.getUint32(j, true) !== 0x02014b50)
      throw Error('Invalid CLO archive entry.');
    const n = d.getUint16(j + 28, true);
    const next = j + 46 + n + d.getUint16(j + 30, true) + d.getUint16(j + 32, true);
    if (next > length) throw Error('Truncated CLO archive entry.');
    const name = decoder.decode(new Uint8Array(d.buffer, j + 46, n));
    if (/\.zpac$/i.test(name)) {
      if (match) throw Error('Expected one saved garment in the project.');
      const packed = d.getUint32(j + 20, true),
        size = d.getUint32(j + 24, true),
        method = d.getUint16(j + 10, true);
      if (!size || size > 64 * 1024 * 1024 || packed > 65 * 1024 * 1024)
        throw Error('The internal CLO garment pack exceeds 64 MB.');
      if (d.getUint16(j + 8, true) & 1 || (method !== 0 && method !== 8))
        throw Error('Unsupported garment pack compression or encryption.');
      match = {
        offset: base + d.getUint32(j + 42, true),
        packed,
        size,
        method,
        name,
        crc: d.getUint32(j + 16, true),
      };
    }
    j = next;
  }
  if (!match) throw Error('No embedded garment pack. Export the garment as a ZPAC or Thin mesh.');
  const { offset, packed, size, method, name, crc } = match;
  const local = await read(offset, 30);
  const n = local.getUint16(26, true);
  const start = offset + 30 + n + local.getUint16(28, true);
  if (
    local.getUint32(0, true) !== 0x04034b50 ||
    local.getUint16(8, true) !== method ||
    start + packed > directory ||
    decoder.decode(await read(offset + 30, n)) !== name
  )
    throw Error('Invalid CLO garment header.');
  const compressed = new Uint8Array((await read(start, packed)).buffer);
  const data =
    method === 0 ? compressed : inflateSync(compressed, { out: new Uint8Array(size + 1) });
  if (data.length !== size || checksum(data) !== crc) throw Error('Corrupt CLO garment pack.');
  return data;
}

const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
function checksum(data: Uint8Array) {
  let v = 0xffffffff;
  for (let i = 0; i < data.length; i++) v = table[(v ^ data[i]) & 255] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
