// Offline orthographic pass for the distant promenade. Sample the animated
// skeleton at the film frame times, avoiding two GLB downloads on the player.
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'skyline/shanghai.jpg');
  const image = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const [{ scene: actor }, motion] = await Promise.all([
      loader.loadAsync('/people/p3.glb'), loader.loadAsync('/people/anim-m.glb'),
    ]);
    actor.scale.setScalar(.01);
    const mixer = new T.AnimationMixer(actor);
    mixer.clipAction(motion.animations.find(a => a.name === 'jog')).play();
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    const w = 96, h = 128;
    renderer.setSize(3*w,3*h);
    const camera = new T.OrthographicCamera(-.9,.9,2.1,-.3,.1,40);
    camera.position.set(0,-.55,8);
    camera.lookAt(0,0,0);
    const scene = new T.Scene();
    const key = new T.DirectionalLight(0xffdda6,3.8);
    key.position.set(4,2.4,-4);
    scene.add(actor,key,new T.HemisphereLight(0xcddff7,0x908784,1.68));
    const canvas = document.createElement('canvas');
    canvas.width = 10*w;
    canvas.height = 9*h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    for (let i = 0; i < 90; ++i) {
      const t = i/24;
      // The viewer sees more of the runner's profile as he approaches.
      actor.rotation.y = -Math.PI/2 + Math.atan((652.-t*108.)/960.);
      mixer.setTime(t+.19);
      renderer.render(scene,camera);
      ctx.drawImage(renderer.domElement, i%10*w, Math.floor(i/10)*h,w,h);
    }
    return canvas.toDataURL('image/webp',.96);
  });
  await writeFile('public/film/run.webp',Buffer.from(image.split(',')[1],'base64'));
} finally {
  await browser?.close();
  await server.close();
}
