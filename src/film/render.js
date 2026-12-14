import * as THREE from 'three';
import '@fontsource/noto-sans-sc/700.css';
import { makeCamera, meshFromDepth, pose, SHOTS, DURATION } from './camera.js';
import { fragment, vertex } from './light.js';

// Rasterize the actual characters above the gold curtain wall. Let the
// sampler filter complete strokes as the camera crosses subpixel positions.
async function auroraSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.font = '700 88px "Noto Sans SC", sans-serif';
  await document.fonts.load(ctx.font, '震旦').catch(() => {});
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  for (const [i, ch] of [...'震旦'].entries()) {
    const box = ctx.measureText(ch);
    ctx.fillText(ch, 48 + i * 96, 48 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) * .5);
  }
  return new THREE.CanvasTexture(canvas);
}

async function loadShot(shot, riverView) {
  const base = '/film/' + shot.id;
  const loader = new THREE.TextureLoader();
  const street = shot.id === 'B';
  const [map, data, pearl, asphalt, sign, runner] = await Promise.all([
    shot.id === 'C' ? riverView : loader.loadAsync(base + '.webp'),
    fetch(base + '.bin').then(response => {
      if (!response.ok) throw new Error('Missing camera depth ' + shot.id);
      return response.arrayBuffer();
    }),
    street && loader.loadAsync('/skyline/shanghai.jpg'),
    street && loader.loadAsync('/textures/clean_asphalt_diff_1k.jpg'),
    street && auroraSign(),
    street && loader.loadAsync('/film/run.webp'),
  ]);
  if (street) {
    asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
    asphalt.anisotropy = 4;
    runner.premultiplyAlpha = true;
  }
  const skyline = street && await riverView;
  const scene = new THREE.Scene(), camera = makeCamera(shot);
  const seconds = { value: 0 };
  const add = (mode) => {
    const material = new THREE.ShaderMaterial({
      defines: { [mode]: 1 }, uniforms: { plate: { value: map }, seconds },
      vertexShader: vertex, fragmentShader: fragment,
    });
    if (street) {
      material.uniforms.pearl = { value: pearl };
      material.uniforms.asphalt = { value: asphalt };
      material.uniforms.letters = { value: sign };
      material.uniforms.skyline = { value: skyline };
      material.uniforms.runner = { value: runner };
    }
    const mesh = new THREE.Mesh(meshFromDepth(shot, new Uint8Array(data), mode === 'WATER'), material);
    scene.add(mesh);
  };
  add({ A: 'LOBBY', B: 'STREET', C: 'BANK' }[shot.id]);
  if (shot.id === 'C') add('WATER');
  return { scene, camera, shot, seconds };
}

export async function createFilm(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: false });
  const riverView = new THREE.TextureLoader().loadAsync('/film/C.webp');
  const shots = await Promise.all(SHOTS.map(shot => loadShot(shot, riverView)));
  // Precompile the screen-space and water variants before starting playback.
  await Promise.all(shots.map(({ scene, camera }) => renderer.compileAsync(scene, camera)));
  function draw(time) {
    const index = Math.min(SHOTS.length - 1, Math.floor(time / DURATION));
    const { scene, camera, shot, seconds } = shots[index];
    seconds.value = time - index * DURATION;
    pose(camera, shot, seconds.value);
    renderer.render(scene, camera);
  }
  return {
    draw, duration: DURATION * shots.length,
    resize(width) { renderer.setSize(width, Math.round(width * 9 / 16), false); },
  };
}
