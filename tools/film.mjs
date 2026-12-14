// Run after the production build with Playwright and ffmpeg available.
// Each frame goes through the same scrubber as playback, even on software GL.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { preview } from 'vite';
import { DURATION, SHOTS } from '../src/film/camera.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const { CHROMIUM, MESA, SHOT } = process.env;
const out = process.argv[2] || 'dist/film/exports';
const fps = 24, width = 1280, height = 720;
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
let browser;
try {
  browser = await chromium.launch({ executablePath: CHROMIUM, args: MESA === '1'
    ? ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') { errors.push(msg.text()); console.error(msg.text()); } });
  page.on('pageerror', err => { errors.push(err.message); console.error(err); });
  await page.goto(server.resolvedUrls.local[0] + 'film.html');
  await page.waitForSelector('input:enabled');
  for (const [i, { id }] of SHOTS.entries()) {
    if (SHOT && !SHOT.includes(id)) continue;
    const encoder = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(fps),
      '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-crf', '15',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(out, id + '.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    const completed = once(encoder, 'close');
    try {
      for (let k = 0; k < DURATION * fps; ++k) {
        const data = await page.evaluate(t => {
          const input = document.querySelector('input');
          input.value = t;
          input.dispatchEvent(new Event('input'));
          return document.querySelector('canvas').toDataURL('image/jpeg', 0.98).split(',')[1];
        }, i * DURATION + k / fps);
        if (errors.length) throw new Error(errors[0]);
        if (!encoder.stdin.write(Buffer.from(data, 'base64'))) await once(encoder.stdin, 'drain');
      }
    } finally {
      encoder.stdin.end();
    }
    if ((await completed)[0] !== 0) throw new Error('ffmpeg failed');
    console.log('Rendered', id);
  }
  if (!SHOT) {
    const list = SHOTS.map(({ id }) => "file 'file:" + id + ".mp4'").join('\n') + '\n';
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0',
      '-protocol_whitelist', 'pipe,file', '-i', 'pipe:0', '-i', resolve('public/film/ambience.mp3'),
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', 'First-Light.mp4'],
    { cwd: out, input: list });
  }
} finally {
  await browser?.close();
  await server.close();
}
