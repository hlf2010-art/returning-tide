# Measuring scene startup

Run `npm ci`, `npm test` and `npm run test:startup`. The last command
builds the production bundle, checks the initial import graph and compares
every character GLB buffer view with its source after decoding. The build
packs the cast and animation files listed in `people.json` with Meshopt.
Keep `public/people` as the source of truth. Deploy the generated manifest,
models and JavaScript together. The development server uses the originals.

Use `npm run preview` to measure the production build. Keep the viewport,
graphics settings, language and crowd settings fixed between runs. Use a
fresh browser profile for cold loads. Record several runs and compare
medians separately for cold and warm caches.

The Performance panel shows the game's User Timing marks. In the console,
inspect them with

```js
console.table(performance.getEntriesByType('mark')
  .filter(m => m.name.startsWith('tide-'))
  .map(m => ({ mark: m.name, ms: Math.round(m.startTime) })))
```

- `tide-title` records title setup. Use the browser paint entries for paint timing.
- `tide-start` starts the world loader. The cast downloads while streets
  are built. The gap from `tide-streets` to `tide-people` measures the
  remaining wait for the cast.
- `tide-capture-start` and `tide-capture-end` bracket the environment probe.
  `tide-capture-warm` falls between them: everything before it builds the
  probe's shaders and uploads its textures (`warmShaders` in
  `src/engine/warmup.js`); after it, the probe draws.
- `tide-compile` starts shader preparation for the initial view: a rehearsal
  of the first frame that draws nothing, then the scene's shaders, the shadow
  maps', the mirrors' (the river, the people in the paving) and the
  post-processing passes'. `tide-ready` records when the entry controls
  become available. GPU work can still be pending. Check the first rendered
  frames separately.

The warm-up builds a few materials at a time and hands the main thread back
between steps, so the title keeps animating. Where the browser builds
shaders in the background (`KHR_parallel_shader_compile`: Chrome, not
headless SwiftShader), it waits for them without blocking, then finishes
each program, the part that otherwise runs on the main thread at a
program's first draw. Programs are built with a render target bound,
because the scene draws into the composer's target: a program built for
the canvas has tone mapping and sRGB output and is never used.

None of this may hold the boot. A program can stop answering the readiness
query: once deleted (its material disposed while it waited), it answers
null for good. Safari exposes the extension too. So after 1.5 s with no
program coming in, the warm-up finishes the rest as they are, and it skips
deleted ones. The boot also waits at most `WARM_BUDGET` (30 s) for each
warm-up and goes on if one fails. A late one keeps going in the background,
and the tide line ignores a step the boot has already passed. Without these
limits, a single program that never answered would hold the title in place.

The title's tide line follows the boot's steps (`BOOT_STEPS` in
`src/main.js`), and the warm-ups' own counts inside their steps.

Headless SwiftShader compiles at first draw, so its timings put the cost in
the wrong places. Measure shader work on a real GPU with a cold shader
cache: a browser profile or GPU driver cache that has not seen this build.

For a travel smoke test, take the Peace Hotel lift to the sixth floor and
travel to the Yangpu makerspace. Check the room, workbench and lighting on
first entry and on return. The two interiors are built on demand and retained
for later visits. Their JavaScript is still in the game bundle.
