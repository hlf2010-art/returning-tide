import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Work on Vite's copied assets only. The dev server keeps serving the originals.
const packCast = {
  name: 'pack-cast', apply: 'build',
  async writeBundle(output) {
    if (!output.dir) return;
    const dir = resolve(output.dir, 'people');
    if (dir === resolve('public/people')) throw new Error('Refusing to pack source models');
    const { packPeople } = await import('./tools/pack-people.mjs');
    await packPeople(dir);
  },
};

// The bundled CJK webfonts ship as woff2 + woff. Every browser that can run this game
// (WebGL2) reads woff2, so drop the woff fallbacks and halve the size of dist/.
const woff2Only = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('@fontsource') || !id.endsWith('.css')) return null;
    return code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, '');
  },
};

// public/models/local/ holds private models for your own copy (world/huracan.js): never in a build
import { rmSync } from 'node:fs';
const noLocalModels = { name: 'no-local-models', apply: 'build', closeBundle() { rmSync('dist/models/local', { recursive: true, force: true }); } };

export default defineConfig({
  plugins: [woff2Only, noLocalModels, packCast],
  build: {
    chunkSizeWarningLimit: 1200, target: ['es2020', 'safari14'],   // older Safari (macOS Big Sur) too
    // Keep the title independent of the city, even where game modules
    // also import its language strings. Keep lazy districts out of city.
    rolldownOptions: { input: ['index.html', 'film.html'], output: {
      codeSplitting: { groups: [
        { name: 'three', test: /node_modules[\\/]three[\\/](build|src)[\\/]/, priority: 50 },
        { name: 'three-addons', test: /node_modules[\\/]three[\\/]examples[\\/]/, priority: 40 },
        { name: 'shell', test: /vite\/preload-helper|src[\\/]ui[\\/](i18n|icons)\.js$/, priority: 30 },
        { name: 'engine', test: /src[\\/]engine[\\/]/, priority: 20 },
        { name: 'city', test: /src[\\/]world[\\/](bund|interiors|hotelUpper|room612|skyline|street|nanjingRoad|promenade|metroBuild|destinations|cruise|cityBus|shopfronts|ebikeView|carModels|trees|vehicles|metro|tram)\.js$/ },
      ] },
    } },
  },
});
