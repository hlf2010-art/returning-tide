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
const files = (ids) => Array.from(ids, (id) => manifest[id].file);
const size = (ids) => files(ids).reduce((n, file) => n + statSync('dist/' + file).size, 0);

assert.ok(manifest['index.html'].dynamicImports.includes('src/main.js'));
assert.ok(size(title) < 64 * 1024, 'Title JS including static dependencies should stay under 64 KiB');
assert.ok(!files(title).some((file) => /\/(three|engine|city)-/.test(file)), 'Heavy dependency in the title');
assert.ok(manifest['src/ui/profile.js']?.isDynamicEntry && !game.has('src/ui/profile.js'), 'Profile should load on demand');
assert.ok(!files(game).some((file) => /\/(lujiazuiBuild|metroFolk|lib)-/.test(file)), 'District or WebLLM loaded eagerly');
console.log(`Title JS: ${size(title)} bytes. With game: ${size(new Set([...title, ...game]))} bytes.`);
