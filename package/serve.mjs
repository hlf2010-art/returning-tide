// Serve the game on http://localhost:8000 (Node 18+, no packages needed): node serve.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'game'), PORT = Number(process.env.PORT || 8000);
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    // caching: the build's hashed files (assets/) never change, so the browser keeps them; everything else
    // (people, voices, textures) is checked with one quick request and reused when unchanged
    const tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, modified = st.mtime.toUTCString();
    const head = { 'Content-Type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', ETag: tag, 'Last-Modified': modified,
      'Cache-Control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    res.writeHead(200, { ...head, 'Content-Length': st.size });
    fs.createReadStream(f).pipe(res);
  });
}).listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}/`; console.log(`Returning Tide is running at ${url}  (Ctrl+C to stop)`);
  exec(process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`);
});
