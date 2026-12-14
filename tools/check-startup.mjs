// npm run test:startup builds with --manifest. Follow static imports, not
// dynamic imports: a small entry file alone does not mean a small startup.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
function dependencies(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  const chunk = manifest[entry];
  assert.ok(chunk, `Missing chunk: ${entry}`);
  seen.add(entry);
  for (const id of chunk.imports || []) dependencies(id, seen);
  return seen;
}
const title = dependencies('index.html');
const game = dependencies('src/main.js');
const film = dependencies('film.html');
const files = (ids) => Array.from(ids, (id) => manifest[id].file);
const size = (ids) => files(ids).reduce((n, file) => n + statSync('dist/' + file).size, 0);

assert.ok(manifest['index.html'].dynamicImports.includes('src/main.js'));
assert.ok(manifest['film.html'].isEntry && !title.has('film.html') && !game.has('film.html'));
assert.ok(!film.has('src/main.js') && !files(film).some(file => /\/(engine|city)-/.test(file)), 'The film should play without building the city');
for (const id of ['A', 'B', 'C']) {
  assert.equal(statSync('dist/film/' + id + '.bin').size, 385 * 217);
  assert.ok(statSync('dist/film/' + id + '.webp').size > 0);
}
for (const asset of ['skyline/shanghai.jpg', 'film/run.webp', 'film/ambience.mp3', 'skyline/panels.webp', 'skyline/day.webp', 'textures/clean_asphalt_diff_1k.jpg']) {
  assert.ok(statSync('dist/' + asset).size > 0);
}
assert.ok(size(title) < 64 * 1024, 'Title JS including static dependencies should stay under 64 KiB');
assert.ok(!files(title).some((file) => /\/(three|engine|city)-/.test(file)), 'Heavy dependency in the title');
assert.ok(manifest['src/ui/profile.js']?.isDynamicEntry && !game.has('src/ui/profile.js'), 'Profile should load on demand');
assert.ok(!files(game).some((file) => /\/(lujiazuiBuild|metroFolk|lib)-/.test(file)), 'District or WebLLM loaded eagerly');
console.log(`Title JS: ${size(title)} bytes. With game: ${size(new Set([...title, ...game]))} bytes.`);

// Check final offsets and payloads in the files actually shipped, including
// uncompressed views (images, index buffers) moved by the packer.
const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
await MeshoptDecoder.ready;
function readGlb(path) {
  const data = readFileSync(path);
  const end = 20 + data.readUInt32LE(12);
  assert.equal(data.readUInt32LE(8), data.length);
  const { bufferViews } = JSON.parse(data.subarray(20, end));
  const bin = data.subarray(end + 8);
  return bufferViews.map(view => {
    const ext = view.extensions?.EXT_meshopt_compression;
    const { byteOffset = 0, byteLength } = ext || view;
    const bytes = bin.subarray(byteOffset, byteOffset + byteLength);
    if (!ext) return bytes;
    const decoded = Buffer.alloc(view.byteLength);
    MeshoptDecoder.decodeGltfBuffer(decoded, ext.count, ext.byteStride, bytes, ext.mode, ext.filter);
    return decoded;
  });
}
const people = JSON.parse(readFileSync('dist/people/people.json'));
const models = new Map();
for (const role of [...Object.values(people.cast), ...Object.values(people.clips)]) {
  models.set(role.file, role.bytes);
  if (role.head) models.set(role.head, role.headBytes);
}
let original = 0, shipped = 0;
for (const [file, bytes] of models) {
  const source = 'public/people/' + file, output = 'dist/people/' + file;
  const before = readGlb(source), after = readGlb(output);
  assert.equal(statSync(output).size, bytes, file);
  assert.equal(before.length, after.length, file);
  before.forEach((view, i) => assert.ok(view.equals(after[i]), file + ' view ' + i));
  original += statSync(source).size;
  shipped += bytes;
}
assert.ok(shipped > 0 && shipped <= original);
console.log('Verified ' + models.size + ' character and animation GLBs, ' + shipped + ' bytes.');
