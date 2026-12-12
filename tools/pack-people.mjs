// Repack only the production copies of embedded, single-buffer Rocketbox GLBs.
// No vertex reordering or quantization: skin weights, morphs and keyframes must
// survive byte-for-byte. Keep images and sparse or unsupported views untouched.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const EXT = 'EXT_meshopt_compression';
const align = (n) => Math.ceil(n / 4) * 4;
export function packGlb(input) {
  const end = 20 + input.readUInt32LE(12);
  const json = JSON.parse(input.subarray(20, end));
  if (json.buffers.length !== 1 || json.buffers[0].uri || json.extensionsUsed?.includes(EXT) ||
      end + 8 + input.readUInt32LE(end) !== input.length) return input;
  const bin = input.subarray(end + 8);
  const images = new Set((json.images || []).map((img) => img.bufferView));
  const strides = new Map();
  for (const a of json.accessors) {
    if (a.bufferView == null || a.sparse) continue;
    const v = json.bufferViews[a.bufferView];
    const stride = v.byteStride || v.byteLength / a.count;
    if (v.byteStride || (!a.byteOffset && a.componentType === 5126)) strides.set(a.bufferView, stride);
  }
  let size = 0, decoded = 0;
  const parts = [];
  for (const [index, v] of json.bufferViews.entries()) {
    const start = v.byteOffset || 0;
    const raw = bin.subarray(start, start + v.byteLength);
    const stride = strides.get(index);
    let part = raw;
    if (!images.has(index) && !v.extensions && raw.length >= 512 && stride > 0 &&
        stride <= 256 && stride % 4 === 0 && raw.length % stride === 0) {
      const count = raw.length / stride;
      const packed = MeshoptEncoder.encodeGltfBuffer(raw, count, stride, 'ATTRIBUTES');
      if (packed.length + 160 < raw.length) {
        const check = Buffer.alloc(raw.length);
        MeshoptDecoder.decodeGltfBuffer(check, count, stride, packed, 'ATTRIBUTES');
        if (!check.equals(raw)) throw new Error(`GLB validation failed on view ${index}`);
        part = packed;
        v.extensions = { [EXT]: { buffer: 0, byteOffset: size, byteLength: packed.length,
          byteStride: stride, count, mode: 'ATTRIBUTES' } };
        v.buffer = 1;
        v.byteOffset = decoded;
        decoded += raw.length;
      }
    }
    if (part === raw) v.byteOffset = size;
    parts.push(part, Buffer.alloc(align(part.length) - part.length));
    size += align(part.length);
  }
  if (!decoded) return input;
  json.buffers[0].byteLength = size;
  json.buffers.push({ byteLength: decoded, extensions: { [EXT]: { fallback: true } } });
  (json.extensionsUsed ||= []).push(EXT);
  (json.extensionsRequired ||= []).push(EXT);
  const metadata = Buffer.from(JSON.stringify(json));
  const header = Buffer.alloc(28 + align(metadata.length), 32);
  input.copy(header, 0, 0, 20);
  header.writeUInt32LE(header.length + size, 8);
  header.writeUInt32LE(align(metadata.length), 12);
  metadata.copy(header, 20);
  header.writeUInt32LE(size, header.length - 8);
  header.writeUInt32LE(0x004e4942, header.length - 4);
  return header.length + size < input.length ? Buffer.concat([header, ...parts]) : input;
}

export async function packPeople(dir) {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const manifest = join(dir, 'people.json');
  const data = JSON.parse(await readFile(manifest, 'utf8'));
  let before = 0, after = 0;
  const sizes = new Map();
  for (const entry of [...Object.values(data.cast), ...Object.values(data.clips)]) {
    for (const name of [entry.file, entry.head]) {
      if (!name || sizes.has(name)) continue;
      if (!/^(?:[\w-]+\/)?[\w-]+\.glb$/.test(name)) throw new Error('Unexpected people model path');
      const path = join(dir, name);
      const input = await readFile(path);
      const output = packGlb(input);
      if (output !== input) await writeFile(path, output);
      sizes.set(name, output.length);
      before += input.length;
      after += output.length;
    }
    entry.bytes = sizes.get(entry.file);
    if (entry.head) entry.headBytes = sizes.get(entry.head);
  }
  await writeFile(manifest, JSON.stringify(data));
  console.info(`People GLBs: ${before} -> ${after} bytes`);
}
