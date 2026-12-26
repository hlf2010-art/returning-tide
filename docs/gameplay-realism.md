# Capturing the playable Bund

Use the production game at the site root. The scene, character controllers, collisions, camera, streaming, lighting and normal render passes must all run. The independent film entry is outside this test.

## Reproduce a run

Install the project dependencies with `npm ci`. The capture tool needs Python 3 with Playwright, a WebGL 2 Chromium build, FFmpeg with libx264 and ffprobe. The separate renderer fixture uses Node Playwright, as does the interaction suite. Install it with `npm install --no-save --package-lock=false playwright` if your environment does not supply it.

```sh
npm test
npm run test:startup
export CHROMIUM=/usr/bin/chromium
npm run test:renderer
OUT=$(mktemp -d)
UI=ABGCDFE PATHS=ABGCDFE FRAMES=42 LONG_FRAMES=250 SIZE=1024 \
  AO=1 MSAA=2 MIRROR=1024 GAME_QUERY='nolock&lang=zh&fresh&hour=14:16&weather=clear' \
  python3 -u tools/gameplay/record.py dist "$OUT" >"$OUT/log" 2>&1
python3 tools/gameplay/verify.py "$OUT"
```

For Mesa software rendering on a headless Linux host, also export `LIBGL_ALWAYS_SOFTWARE=1` and `EGL_PLATFORM=surfaceless` before launching either browser. The local server binds to loopback. Each run needs an empty output directory. The capture launches its own ephemeral browser profile and creates a fresh game. It never reads or changes the player's saves.

## Controls and scope

The test opens the normal game, calls its start handler and sets the initial player pose once per route through the game's test API. After a warmup the runner dispatches keyboard and mouse events to the normal input handlers. No test code sets the camera transform or player position during a take. The route uses scripted inputs. Other pedestrians and traffic can change the result.

| Route | Check |
|---|---|
| A | Walk into the Peace Hotel rotunda and turn towards the centre. Inspect floor reflections, lamps and upholstery. |
| B | Walk towards the Bund steps from the zebra crossing. Inspect cars, pedestrians, trees and the skyline. |
| C | Approach the river railing, pan across the boats, release W and jump with Space. |
| D | Approach Lin, release W and press E. Verify the transition from play to dialogue. |
| E | Sprint up the left side of the steps, steer towards the two speakers, slow to a walk, stop and press E. At 250 frames the runner also presses Escape, turns right and walks along the promenade. The earlier 165-frame test ends during dialogue. |
| G | Start on the promenade facing an existing passer-by wearing a mask. Walk forward, release W and pan. Check the mask, silhouette and hand motion. |
| F | Walk diagonally from the east curb and turn towards northbound traffic. Check the windscreen, cabin depth, lighting and tyres. |

Use `PATHS=E UI=E` to repeat only the continuous route. The scripts hold resolution and quality fixed for comparisons. The default test view uses a 68 degree vertical field of view. The run above uses a custom desktop profile with medium population detail, scale 1, one shadow slot, 2× requested MSAA, ambient occlusion, bloom, and a 1024 px river mirror. Adaptive scaling, wet paving SSR and the separate paving reflection of people are disabled. Hotel reflections and the river reflection remain live. Normal gameplay retains its own graphics presets and adaptive resolution.

## Check the evidence

- `setup.json` records the route settings. `trace.jsonl` contains a row for each presented game frame with delta time, player position, eye position, yaw, pitch, nominal field of view (fov), camera zoom (zoom), effective vertical field of view in degrees (effectiveFov), active Lin portrait (linClose), interaction mode and control changes. Renderer counters include every pass since the last frame reset, including reflections and shadow submissions. The verifier flags empty or incomplete draw counters when present. A count of submitted triangles is not a unique mesh count or a measure of frame rate. `screen.json` records browser screenshot receipt times. Only routes listed in `UI` have an exact screen readback per game frame.
- The lettered PNGs come directly from the WebGL canvas immediately after the real composer finishes. The browser captures prefixed with `hud-` also show the live HTML interface. They hold the next animation frame until Chrome completes the capture. Both use the same game instance.
- The ordinary MP4s play every frame in order at the average simulation rate. The game caps simulation deltas at 50 ms on a slow machine. The extra `hud-*-clock.mp4` files keep actual screenshot intervals, including time spent on readback. Neither measure normal hardware frame rate. Use `npm run test:city` separately for performance testing. Captures are silent.
- `verify.py` checks ordered input traces, movement, turns, height, interactions, H.264 frame counts and duration, near-black frames and screen timestamps. Review the log for asset and shader failures. A clean run does not establish visual realism. Keep unsuccessful routes, including blocked paths.
- Give each independent reviewer one randomly numbered copy of a complete canvas take. Keep the route, file metadata, previous opinions, HUD version and code out of the prompt. Record the judgement and visual evidence before mapping the number back to its route. Do not crop, replace backgrounds, interpolate frames, grade or add synthetic motion to the capture.

## Rendering notes

The extended route uses a single initial spawn and ordinary player movement throughout. To reproduce a dialogue-only ending set `LONG_FRAMES=165`. Inspect the actual input and mode transitions in the trace since other pedestrians can block the route.

The lobby reflection uses the reflected camera's depth map to keep nearby column bases sharper than distant ceilings on the same patch of rough stone. Local vertex occlusion on the character templates preserves some detail under the collar and around facial features. The fitted skirt has a separate damped twist during pivots. The test for that outfit checks the skinned knees against the animated skirt at two update rates.

The daytime sky uses the upper hemisphere of Poly Haven's [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) at 2048 × 512. The WebP stores log radiance, decoded as `(exp2(5 * texel) - 1) / 8`. The sun follows the game clock. The far bank uses separate UV islands cut from the CC0 photograph [Shanghai skyline from the bund](https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg). They are attached to individual tower meshes. Buildings occlude one another and are visible from the ferry and in the mirror. The near Pudong district has its own assets. See [surface scan credits](../public/paving/CREDITS.md) and the in-game credits.

On desktop settings with ambient occlusion the renderer reprojects linear HDR colour using the last camera and the visible depth buffer. History is clamped to a four-neighbour range, attenuated at depth changes and reset on large position changes and resizes. It uses one additional RGBA16F history target, about 16 MiB at 1920 × 1080. It has no per-object motion vectors. Independently moving subjects may show residual trails. The renderer fixture checks a slow moving fence and verifies that a transparent volume with depth writes disabled does not create a solid shadow.

The lobby uses a simplified reflection scene, a local probe and a restricted set of nearby skinned actors. Highly polished surfaces, car interiors, foliage, hair and cloth remain approximations. Conversation poses and relative blend shapes supplement the original recorded animations. They do not simulate individual hair fibres or solve full cloth collisions.

The stage 13 capture leaves full city drawing enabled. Every route uses the same production build and unmodified simulation. E is the uninterrupted walk and interaction. A–D and F are separate spawns. The population, idle phases and vehicle schedule can differ after a new start. Compare the same route and lighting conditions, allowing for those changes.

The camera integrates a short exposure in the daylight pass from current-frame colour, depth and camera motion. It clears on a cut and honours reduced motion and resolution scaling. The lobby's baked light visibility uses a cylindrical approximation for fixed furniture. The simulated vehicle variants reuse the same existing model and axles. Neither the cabin geometry nor the directional occlusion is a scan of the real location.

The baseline and first revision use ABCD at 42 frames per route. The second revision uses ABCDFE with 48 frames for the short routes and 250 for E. The next revision uses the same six routes, with the short routes back at 42 frames for a direct comparison with the baseline. The road paint wear pattern follows ground coordinates in metres. The nearby hub covers use the same angle stream as the tyres. The two sleeves of the male conversation actor have independent bend-dependent morphs.


The fourth revision adds route G to the preceding six takes. The camera starts on the promenade in front of an existing pedestrian wearing a face covering, walks with W, and pans. The person's role, position, accessories and animation are unchanged. The recorder logs the selection and the distance to the wearer. The verifier requires at least one frame with the actual close-range accessory mesh enabled. This condition alone cannot prove that it is in view or unoccluded. Inspect the captured frames. If nobody qualifies, the verifier flags G. The continuous E take still starts at the foot of the stairs.

The fourth revision uses an indexed cloth panel fitted to each face, layers finger articulation onto unoccupied hands at close range, and uses separate elbow measurements on the two speakers. Other changes include the reflection-only backing under lobby walls, darker trim on the rear pillars of traffic models, updated lamp fittings and diverging stern waves. The room backing ends below the polished floor. Ray tests check both the sealed lower edge and the clear space above it. These changes retain the original scene geometry for gameplay collisions.


## Fifth revision

The fifth attempt captured B and G. The recorder timed out while switching to A, before writing its final screenshot timestamps. G chooses a starting point with a clearer line of sight, leaving the simulated population untouched. The earlier ABCDFGE run failed its mask check and is preserved for comparison.

On builds with the crowd handoff counters, the recorder checks the full-body visibility flags, distinct instanced skinning streams, and enabled billboard slots after the renderer finishes. A partially faded figure counts once. The expected count comes from the number of near agents plus all non-near slots, including the slots retained for contact shadows. The audit catches missing representation when a pool or batch is full. It cannot detect occlusion, screen visibility, texture quality or clipping. The regression in tests/crowdGear.test.mjs fills both pools and separately checks foot placement on the actual cast in both directions.

The public collision ramp still drives movement on the Bund. Near pedestrians use the stone tread heights to plant one foot while the other clears the next riser. Skinned distant pedestrians continue to use baked clips. The lamp carrying the notice has been added at the existing quest position, including its collision bounds and lighting.

## Sixth revision

Record in ABGCDFE order. Read the HUD text before releasing each captured frame. G now follows the selected wearer with relative mouse inputs and logs their coordinates. A loaded accessory can still be out of frame or behind other people. Check the unedited frames separately. Pedestrians starting halfway along a route are now placed on the approach if the selected segment is a crossing. The same rule applies when the crowd density increases.

## Seventh revision

Repeat C, G and E with UI=CGE and PATHS=CGE. Keep all other options unchanged. These are the takes that follow pedestrians taking photographs at the railing. The full route set remains available using ABGCDFE. A delayed frame can take seconds of wall time on software rendering. The railing poses, idle clips, shopping bags and flags now share the same simulation delta as locomotion. The verifier checks the crowd animation clock against every game step, and the regression suite holds the simulation still while advancing the wall clock.

## Eighth revision

Repeat C, G, D and E with UI=CGDE and PATHS=CGDE. Lin's finger clearance uses a thigh capsule after the arm gestures. The skirt tests sample actual deformed panels from both sides of the legs at 20 and 60 Hz. Cross sections with less than 8 cm between the measured front and back are excluded, including rays which only hit one side. The pleat of the n1 costume still crosses the advancing leg on some long strides. The checks also cover the shared atlas and silhouette of the planted beds. The latest gameplay may show different pedestrians from earlier recordings.

## Ninth revision

For the isolated speech change, repeat D with UI=D and PATHS=D. This retest affects only the two leads. The camera, light, route, resolution and spoken interaction are unchanged. The longer walk is preserved with its own eighth-revision build identifier. The expression test holds the head still to isolate the skinning response to jaw, rounding and stress. It is neither a tracking result from the movie nor a visual pass criterion.

## Tenth revision

Repeat the entire 250-frame E route with UI=E and PATHS=E on the build that includes the dialogue face change. The support-foot test now covers all twenty stone treads in both directions. It previously stopped two steps short of each end, missing the blend into the ordinary walk on the upper landing. This test checks the support toe of ten close rigs. It does not cover every camera angle, diagonal crossing, swinging shoe or distant baked clip.
