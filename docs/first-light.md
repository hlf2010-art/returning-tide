# First Light · 外滩晨光

Choose **Film · First Light** from the title or open `/film.html`. The page runs three shots in WebGL2. Click the film to pause, use the slider to seek, or enable ambience. Reduced motion starts paused. Returning to the title reloads the game without touching the save slots.

## What the camera can show

The three views start from the Peace Hotel lobby, Hankou Road crossing and Huangpu promenade. The film is a synthetic reconstruction made for short camera moves. It uses a quiet morning setting and a flower arrangement in place of the lobby sculpture. A morning runner passes on the raised promenade and a loaded barge crosses behind the riverside railing. The foreground and lobby are empty. The film cannot show rooms behind the camera or accommodate free exploration.

The walking game keeps its NPCs, glass dove, traffic, time, weather, reflections and collisions. Its separate changes include marble light maps and local reflections, a continuous stair profile, road wear, new ferry detail, filtered river highlights and an optional daytime curtain-wall atlas. The main page loads no film textures. Daytime buildings can still use their procedural materials if the atlas fails to download.

## Rendering

- Each WebP is an original or adapted generated colour texture. Each paired binary is a row-major 385 × 217 relative disparity grid with one unsigned byte per vertex, starting at the top left. The offline estimator was [Depth Anything V2 Small](https://depth-anything-v2.github.io/) via [ONNX](https://huggingface.co/onnx-community/depth-anything-v2-small). Input RGB was scaled to 924 × 518 and normalized to ImageNet statistics. The 0.25 and 99.95 percentiles set the clipping range. No inference runs on the player’s device.
- The camera module unprojects the grid with an off-axis camera. Metric ranges and the layouts of columns, signals and the shoreline are hand calibrated. Homogeneous projection preserves texture alignment across large changes in depth. The motion envelope limits how much hidden background is needed. See [Shih et al., CVPR 2020](https://shihmengli.github.io/3D-Photo-Inpainting/) for the general problem of occlusion in novel views. The implementation here uses constrained travel rather than neural inpainting at runtime.
- Floor reflections use a virtual image plane. Branches respond to wind while the sky follows the view ray. The street mesh has 54 hand-placed leaf pivots. The leaves bend with their branches, then pitch and roll individually in the local wind. Signal lights and the wet street use the same timing. The river has its own displaced mesh with crossed gravity waves and a finer wind field. The colour plate supplies filtered incident light. These approximations depend on the specific shots. A replacement texture requires recalibrating the camera and masks.
- [Filament’s rendering notes](https://google.github.io/filament/main/filament.html) describe the differences between direct illumination, diffuse occlusion and specular visibility. The gameplay lobby reuses a local reflection probe and stores contact darkening, lamp bounce and daylight in separate channels. The fixed contact masks approximate shading under furniture.

## Sources

The starting compositions are screenshots from this game. The river view, the street skyline and the architectural atlas also use [Shanghai skyline from the bund](https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg), listed on Wikimedia Commons under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), as a reference for proportions and materials. The crossing shares the far-bank view with the river shot and additionally projects samples of the CC0 photograph onto the Oriental Pearl Tower supports and the upper facade of Aurora Plaza. The same photograph supplies the barge hull and wavelet detail for two currents behind the railing. The hull passes behind the posts at a simulated 4.5 m/s, with a reflected image and stern wash. The sign uses the project's Noto Sans SC font. The street uses the existing Poly Haven clean asphalt texture for road grain. The artwork was reinterpreted for morning light using image generation. All shots are synthetic. No live footage was substituted for gameplay.

The runner is the project’s Microsoft Rocketbox p3 avatar with the male jog clip. The offline camera renders 90 poses under directional and hemisphere lighting into a 10 × 9 WebP atlas. To rebuild it, run `node tools/film-runner.mjs` before building. See the [Rocketbox licence](../public/people/LICENSE-Rocketbox.md).

The optional soundtrack mixes the project’s `ambience/murmur.mp3`, `beds/traffic-2.mp3`, `beds/wind-2.mp3` and `beds/river-1.mp3`. See [sound credits](sound.md).

## Reproduce the export

Install Playwright with Chromium as for the other game capture tools, and make ffmpeg with libx264 available on PATH. Run from the project root.

```sh
npm run test:startup
npm run film -- /tmp/first-light
```

This exports three silent clips named A, B and C and the 11.25-second First-Light.mp4 with sound. It drives the built player’s seek control at 24 fps, independent of rendering speed. To rerender one clip set `SHOT=B`. Set `CHROMIUM` for a system executable. On a Linux machine with Mesa software GL use `MESA=1 EGL_PLATFORM=surfaceless LIBGL_ALWAYS_SOFTWARE=1`. `npm test` includes camera edge, waterline, lobby beam and stair geometry checks.
