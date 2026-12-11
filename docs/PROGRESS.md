# PROGRESS — Web version (Three.js)

Read with `DECISIONS.md`. Plan: `PROMPTS_Wahiba_WebGame.md` (Section A → B → W1…W6). Machine: i5-10400, Intel UHD 630 (integrated), 16 GB.

## Status

| Phase | Status | Evidence |
|---|---|---|
| A — cleanup | DONE | 970.6 MB freed; "maybe" list below |
| B — reuse GIS | DONE | `Tools/Web/export_web.py` → `public/terrain/*`; `CLAUDE.md` rewritten for web |
| W1 — world | DONE | tests green, screenshots `docs/evidence/w1_*.png`, FPS below |
| W2 — sand | DONE | tests green (29), `docs/evidence/w2_*.png`, benchmark in DECISIONS W2.1 |
| W3 — vehicle | DONE | tests green (43), `docs/evidence/w3_*.png`, metrics table below |
| W4 — audio | DONE | tests green (50), `tests/measure_audio.mjs`, demos `docs/evidence/w4_demo_*.wav` |
| W5 — graphics | DONE (High < 30 FPS here) | tests green (53), `docs/evidence/w5_*.png`, `tests/measure_flicker.mjs` |
| W6 — gameplay | DONE | tests green (77), full loop in Edge (`tests/measure_loop.mjs`), MP `tests/measure_net.mjs`, `docs/evidence/w6_*.png` |
| U1 — language + cars | DONE | 86 tests, smoke 5/5, `docs/evidence/cars_*.png`, Low FPS 72–74 |
| U2 — local Patrol VTC model | DONE (local only) | 89 tests, smoke with and without the GLB, Low FPS 64 with the model |
| U3 — shareable zip | DONE | `npm run share` → `release/WahibaSands.zip` (34.7 MB), tested from a clean extract, 0 console errors |
| U4 — settings + phone/tablet | DONE (no real phone tested) | 97 tests, smoke 5/5, `tests/measure_fpscap.mjs`, phone-size check in the Browser pane |
| U5 — Patrol only, drift setup, Ultra/Legendary | DONE (Ultra/Legendary FPS unverified) | 90 tests, smoke 7/7, `tests/drift.test.ts` → `tests/tmp/drift_metrics.json`, `docs/evidence/u5_drift_hud.jpg` |
| U6 — Android APK | DONE (not installed on a real phone) | 93 tests, `npm run apk` → `release/WahibaSands.apk` (38.0 MB), aapt badging OK, APK web build checked at 844×390 in the Browser pane |
| U7 — sound mix, tuned exhaust, arrows, gauge HUD, personal APK | DONE (sound not judged by ear) | 96 tests, smoke 7/7, `tests/revInPlace.test.ts`, `tests/audio.test.ts`, HUD + arrows checked at 844×390 in the Browser pane |
| U8 — Jeep Wrangler JL + Land Cruiser LC100 (local models) | DONE (local only) | 100 tests, smoke 7/7, Low FPS 34–54 (Edge), `docs/evidence/u8_*_front.jpg` |
| U9 — fence + map edge, lobby, suspension/damage, dust, RAGE 9, new village, LC76 pickup | DONE (RAGE 9 not usable on this GPU) | 113 tests, smoke 7/7, each feature checked in the Browser pane |
| U10 — stutter fix, LC200 + GMC Typhoon (local), new lobby, AI image prompts | DONE | Low frame 22 → 10 ms (`__app.measure`), tests + build + smoke green, lobby checked in the Browser pane |
| U11 — 3 hand-made maps, studied spawns, BMW M4 GT3 (local), race physics, per-car engine voices, cameras, Sketchfab downloads | DONE (sound not judged by ear; maps not FPS-measured on the UHD 630) | 137 tests, smoke 11/11 (4 map runs), maps + lobby + camera checked in the Browser pane |
| U12 — drift mode, distinct voices, back-to-lobby, close camera at speed, audio lifecycle, breakable lights, lobby garage | DONE (headphones / background audio not tested on a real phone; voices not judged by ear) | 145 tests, build + smoke green, each feature checked in the Browser pane |
| U14 — drift classes from the user's Forza sim-cade spec | DONE (not felt by hand in the browser) | 149 tests, build + smoke green, `tests/drift.test.ts` → `tests/tmp/drift_metrics.json` |

## U14 — drift classes (Forza sim-cade spec) (DONE, 2026-12-11)

The user supplied a spec ("دليل وزنيات وفيزياء الدريفت", 7 rules + a per-class table). Most rules were already in the game: the 120 Hz fixed step, real weight transfer through the suspension, counter-steer assist, welded rear diff, sand sinkage. Added in drift mode only:
- **4 classes** in `drift.json` (`classes`, `classOf`): sedan (GT3), full-size (Patrol, LC100, LC200), mid-size (Jeep, GMC), pickup (LC76). Each sets max steer, assist gain, peak slip angle, slide grip and yaw damping from the spec table. `garage.driftEffects(name)` = kit + class.
- **Soft-peak tyre** (`tyre.slideGrip`): past the peak the lateral force eases to 66–74 % of the peak. Only the sideways share of the slip uses it, so a spinning rear wheel keeps its drive force.
- **Yaw damping** (`spec.yawDamp`): a damping torque on the yaw rate, faded in between 25° and 45° of body slip.
- Result before merging master (7 cars, scripted handbrake drift on asphalt, assist on, 2H): every car held 4.5–4.7 s at 42–49° without spinning; kit alone was 3.5–4.8 s. After merging master (25 cars, with the U13 steer unwind): 4.28–4.87 s at 40–44°, none spun, line-up total equal to or above the kit alone.
- Not applied: the spec's mass / wheelbase / CG / torque / weight-bias rows (each car keeps its real figures) and the 80–95 % partial diff lock (the kit welds the rear).

## U13 — 18 more cars and the Drift Park map (DONE, 2026-12-11)

The user asked to add the 15 Sketchfab cars that were saved earlier (`Sketchfab_Cars/`), plus 3 new cars and a drift-track scene. All of them are local only: the models sit in the git-ignored `public/local`, every preset is `localOnly`, and share builds hide both the cars and the map.

1. **18 imported cars**: Countach LPI 800-4, Audi R8 V10, BMW M4 F82, Challenger Hellcat, Ferrari F40, F-150 Raptor, Mustang GT500, Porsche 930 Turbo, Lexus LX 600, McLaren F1, G 63 AMG, GT-R R35, Patrol Super Safari Y61, Rolls-Royce Ghost, GR Supra, Lexus LC 500 (Wald), Nissan S14 drift build (LS V8) and Porsche 911 GT3 RS.
   - Importer (`Tools/Models/import_glb.mjs`): `auto` centres a model on its tyres and scales it to the real wheelbase (Sketchfab files come in any unit and offset). `wheelAuto` adds every triangle inside a corner tyre box to the wheel (for merged meshes). `wheelFrom` cuts the wheel template from another corner (the Countach front wheels are modelled steered). `wheelLabel` matches material labels instead of node paths.
   - `Tools/Models/hubs.mjs` prints the hub data of the GLBs. The four heaviest models were cut to about 120 k triangles (GT3 RS 15.5 → 7.6 MB). The Ghost's magenta placeholder interior textures were replaced by plain leather.
   - Seen in the Browser pane: every car stands on its wheels, faces forward, and has wheels in the right place.
2. **Specs** (`vehicles.json`): maker figures for power, torque, mass, dimensions, gearbox, drive and top speed, listed per car in `sources`. Sports cars are cloned from the GT3 chassis model with road tyres; SUVs and the Raptor are cloned from the LC200 (4H/4L, the Raptor has longer travel). Wheelbase, tracks and tyre size follow the model.
3. **Voices** (`audio.json`): each car has its own voice. V12 (Countach, McLaren, Ghost), V10 (R8), flat-6 (930, GT3 RS) and flat-plane V8 (F40) override the family's cylinders and firing order. `tests/voices.test.ts` still passes with 25 cars (closest pair > 12 %).
4. **Drift assist unwind** (`drift.json` `assist.unwind`): past the maximum angle the player's steer into the slide fades out over the same ramp as the throttle. Without it, the drift kit over-rotated the strong rear-drive road cars: M4 F82 2.5 s with the kit vs 4.9 s stock. With it, every one of the 25 cars holds a 4.3–4.9 s drift with the kit (`tests/drift.test.ts`).
5. **Drift Park map** (`maps.json` `drift`, `src/world/maps/driftTrack.ts`): the third-party scene is baked by `Tools/Models/track_glb.mjs` (FBX → GLB, cm → m, textures resized, 3.8 MB) into `public/local/drift_tracks.glb`.
   - The physics comes from the mesh names: surfaces are rasterised on a 0.5 m grid (asphalt, kerb, paint, dirt infield, grass, concrete pond bench), and the bottom edges of the fences, tree wall, posts and checkpoints become circle-chain walls.
   - Two spawns: the start grid and the infield. `tests/driftTrack.test.ts` covers a synthetic scene, plus the real scene when the local file is present: grid on asphalt, more than 500 wall circles, and a car drives off the grid.
   - Seen in the Browser pane: the map loads with no console errors and the S14 drives off the grid.

**Open issues (U13):** the pond is a concrete basin with a water plane on top (no swimming or splash). The tree wall is drawn opaque; any alpha in its texture is ignored, which is unverified at distance. The personal APK grows by about 95 MB of models.

## U12 — 7 fixes from the user's list (DONE, 2026-12-10)

1. **Drift mode** (lobby → Mode → Drift). It fits the `drift.json` `kit` on top of the garage build: 50° lock with little speed reduction, a welded rear diff, no TC, a 1.5× rear anti-roll bar and a 6000 Nm hydraulic handbrake. 4x4s that lack a 2H mode get one. The car starts in 2H with the rear locked and TC off.
   - A big combo display sits at the top (`#drifthud`). When a combo ends cleanly it banks as credits (0.04 per point). A crash (severity > 0.04) loses the combo.
   - The best score per map is saved in `save.best['drift:<map>']`.
   - Test (`tests/drift.test.ts`): with the kit, every car holds a 3.5–4.8 s handbrake drift on asphalt without spinning. Stock, three cars cannot drift at all (lc100, lc200, gmc).
2. **Each car sounds like itself.** The DSP gained 4 per-voice parameters: muffler low-pass (`muffleHz`), tailpipe comb resonance (`pipeMs`/`pipeFb`), idle cam lope (`lope`) and turbo level (`turboGain`).
   - The 7 voices are spread wider: the LC200 is quiet and muffled, the GT3 has an open pipe, the LC100 has a lumpy V8 idle and the GMC a big turbo whine.
   - `tests/voices.test.ts` renders every car through the real DSP and compares 7 acoustic features. The closest pair (LC76 vs GMC) still differs by 22 % (the threshold is 12 %).
3. **Back to the lobby**: a house button next to the gear (top left) and a "Lobby" button in the B menu. The lobby is now kept hidden instead of removed. Going back locks the car, stops a running mission and restarts the showroom orbit, so you can switch car, mode, garage or world.
4. **Camera too far at speed.** Cause: the chase camera lagged in world space (≈ v / posRate metres, 6.5 m at 140 km/h), and the FOV opened by +14°. Fix: the offset from the car is smoothed instead of the world position, and the FOV gain is now 6° at 180 km/h. Test: at 216 km/h the distance stays within 10 % of the parked distance.
5. **Audio in the background and with headphones** (`audioSystem.ts`):
   - The context suspends on `visibilitychange`, `pagehide`, Capacitor `pause` and phone `blur`, and resumes on return.
   - On `devicechange` (headphones, Bluetooth), a stalled audio clock or a closed context, the whole graph is rebuilt on a fresh AudioContext. Any tap also resumes a stuck context.
   - Checked in the Browser pane: background suspend/resume, 4 rebuilds (3 direct plus 1 from `devicechange`) with no console errors. Not tested on a real phone with headphones (unverified).
6. **Street lights break.** City lamps and traffic lights, the circuit paddock lamps and the highway rest-area lamps are `Breakables`. A car closing faster than `breakAt` (lamp 4 m/s, light 3.5 m/s) knocks the piece over, loses a share of momentum (mass 180 / 110 kg) and keeps going.
   - The piece topples like a rod under gravity, bounces once and lies on the road. It stands back up on a new spawn.
   - Tests: at 54 km/h the lamp breaks and the car keeps more than 9 m/s; at 7 km/h the post stops it. Seen in the Browser pane: broken at 45 km/h, the car went on at 41 km/h. The city has 1590 pieces in 4 instanced draws (80 k triangles).
7. **Lobby garage tab**: paint (liveries plus a custom colour picker) and upgrade parts. It shares the logic with the B menu (`Game.garageAct` / `garageHtml`).
   - The custom paint also recolours the local models' baked skins: the texture is scaled from the baked paint colour to the chosen one (`repaintTint`). Seen: the Patrol model turned blue.

## U11 — maps, spawns, GT3, physics, sound, cameras (DONE, 2026-12-09)

One overnight request from the user (no questions allowed). All of it is in this phase.

**3 hand-made maps** (`src/world/maps/`, data in `src/config/maps.json`), picked in the lobby (world tab) or with `?map=circuit|highway|city`. They are procedural and original, built from a small kit (`mapKit.ts`: Catmull-Rom paths, a function ground with surface kinds, obstacle circle hash, batched meshes, LOD ground tiles).
- `circuit` (Sharqiya Circuit): a 4.3 km closed loop with min radius 38 m. It has kerbs with a bump profile, gravel traps on the outside of fast corners, a pit lane with wall, garages, control tower, grandstands, a start gantry, 20 grid boxes, Armco and palms.
- `highway` (Coastal Highway): a 9.3 km divided road with 3 lanes each way, shoulders, a median barrier and lamps, guardrails on curves, gantries, a rest area (fuel, shop, mosque, parking) and a wadi crossing.
- `city` (City Centre): a street grid with a boulevard, avenues, a roundabout with a monument, a corniche with promenade and sea wall, towers / mid-rise / low-rise blocks, a grand mosque, parks and parking.
- Physics heights equal the drawn heights. Each surface has its own grip and looseness (asphalt 1.0, kerb, grass, gravel, sand; `SimGround.gripAt`). Gravel is loose, so tyres sink in it through the sand model.
- On the hand-made maps:
  - Missions are off, with a note in the menu: they are laid out on the real desert.
  - Part-time 4x4s start in 2H with the lockers out.
  - The credits say "Procedural map (original)".
- Node build cost: circuit 0.1 + 0.9 s, highway 0.2 + 1.9 s, city 0.03 + 0.9 s (data + meshes). Triangles: 0.31 M / 0.61 M / 0.57 M.

**Studied spawns** (3 per map, `tests/maps.test.ts`):
- Every spawn is on paved ground (grip > 0.85) and flat under the whole footprint (normal.y > 0.99). Each is > 3.5 m from any obstacle and faces along the road.
- A car settles and drives 8 s from each spawn with no impact.
- Wahiba was measured on the real DEM:
  - The old U3 camp spawn sat on a 15° loose slope. The new one is (1930, −2300): firm, flat, with a 46 m dune ahead.
  - Al Mintarib road: the paved road 376 m from the town, in the right-hand lane.
  - High dunes (−720, −4980): a firm floor with 83 m of relief.
- The lobby lists the spawns of the loaded map and teleports the car (`App.teleport`).

**BMW M4 GT3 EVO** (the user's own exported model, local only like U8, `localOnly: true`, logos masked by `Tools/Models/mask_logo.py`).
- Physics added for it (all cars use the same code):
  - per-surface grip, ABS, tyre load sensitivity and aero downforce/drag
  - sequential gearbox and clutch-type LSD
  - traction control and an implicit viscous brake core
- Measured (`tests/gt3.test.ts`):
  - 0–100 km/h 3.85 s, 0–200 km/h 9.3 s, top speed 283 km/h
  - downforce 1.1 kN at 100 km/h, 4.4 kN at 200 km/h
  - 100–0 km/h 29.3 m with ABS (31.4 m locked)
  - skidpad 1.59 g at 118 km/h

**Engine voices:** every car has its own voice in `audio.json` (`vehicles.<car>.voice`, merged over the I6/V6/V8 family by `engineVoice`): bank formants, pulse width, cylinder variance, knock, valvetrain, intake and tune. Remote cars in multiplayer use the sender's voice. The voices are set by numbers from the engine type. They were not judged by ear (no one to listen overnight), so realism is **unverified**. No downloaded audio is used (CC0/legal rule).

**Cameras** (`src/vehicle/cameras.ts`, `src/config/camera.json`):
- Mode bugs fixed:
  - Switching mode now resets the orbit. Before, a chase orbit carried into the bonnet view.
  - The lobby orbit kept adding to `yawOff`, so after entering the game the camera spun through several turns while easing back. The angle is now wrapped.
- Smoothing is frame-rate independent (exp decay).
- The chase distance and height scale with the car's size.
- New `far` chase mode.
- The chase camera is pulled in front of terrain and obstacles (buildings, walls, barriers).
- The cockpit can look around with the right stick too.
- Body eye points are cached instead of rebuilt every frame.
- Covered by `tests/cameras.test.ts`.

**Sketchfab:** 15 free car models were downloaded with the user's account into `Car game/Sketchfab_Cars/` (git-ignored, local only). Their licenses (CC BY / CC BY-NC) and authors are in its README. As asked, none is in the game: each needs the user's approval first.

## U10 — smoothness, LC200 + GMC, lobby redesign (DONE, 2026-11-23)

**Stutter:** the user reported heavy stutter on every preset, even on a strong PC. Measured on Low in the Browser pane before the fix: rAF p50 40 ms, max 302 ms; `measure(20)` 22 ms/frame; 2.65 M triangles; 136 draw calls.
- **Cause 1, judder:** physics runs at a fixed 120 Hz, but the car and camera were drawn at the pose of the last step. Uneven 3/4/5 steps per frame showed as judder at any FPS. Fix: render interpolation in `DriveSession.update`. The view and camera use the pose lerped/slerped between the last two steps (alpha = leftover / SIM_DT), then the true pose is restored. It is skipped across teleports (> 5 m) and when paused. `drive.interpolate` toggles it.
- **Cause 2, load:** all ~6.4 k village mud houses (108 tris each, ~700 k tris) and the other village instances were drawn every frame. Their bounding sphere covered the whole map, so they were never culled. Fix: the village instances are split into 1.5 km cells (frustum-culled) and hidden beyond the new preset value `buildingRange` (Low 1200 m … RAGE 9 20 km). The telecom tower is always drawn.
- Low preset: treeRange 1600 → 1000, propDensity 0.6 → 0.5.
- `renderer.compile(scene, camera)` at start, so shaders do not compile mid-drive.
- After the fix: `measure(20)` **10.1 ms** (fpsBound 99, was 45); 1.1 M tris; 190 calls. A real rAF histogram was not re-measured because the Browser pane was hidden (rAF paused), so on-screen smoothness is **unverified** beyond the frame-time numbers.
- Pre-existing bug fixed: the lobby car had its wheels at the world origin, because physics never stepped while the lobby was open. A car that has never stepped now gets 1 s of braked physics once.

**Cars (local only, user-owned models, never shared):** `lc200` (Land Cruiser J200 2017, `recipes/lc200.json`, `translate` support added to `import_glb.mjs`) and `gmc` (GMC Typhoon 1992, `recipes/gmc_typhoon.json`). Specs and assumptions are in `vehicles.json`. Audio: V8 / turbo V6 with flutter.

**Lobby:** a new "Wahiba dusk" identity, inspired by the 3 reference shots from the user but not copied: dune contour pattern, ember/sand palette, the live 3D car in the centre, a side pane (car grid / tall mode cards / world with a map card), a floating stats card, bottom nav and a big angled play button. RTL aware, with phone layouts. Optional art goes in `src/ui/lobby/`, and its prompts are in `docs/AI_IMAGE_PROMPTS.md`.

**Cleanup:** removed the duplicate root `toyota_land_cruiser_j200_2017.glb` and the corrupt root `gmc-typhoon-1992.zip` (the extracted copy in Assets is identical). The lobby references moved to `Assets/reference/lobby/`. The logo work (`docs/logo`) was dropped at the request of the user.

## U9 — fence, lobby, suspension + damage, RAGE 9, village pack, LC76 (DONE, 2026-11-23)

- **Cleanup**: car sources moved from the project root into git-ignored `Assets/cars/<car>/` (zips extracted, duplicates removed), the edge screenshots into `Assets/reference/`, the village pack from `public/models/village` into `src/world/village/`. `Assets/README.md` lists what each folder is and whether it is used.
- **Map edge + fence** (`src/world/edge.ts`, `world.json` → `fence`): wire fence (posts every 6 m, 4 wires, red marker per 420 m chunk) 60 m inside the DEM edge; `VehicleSim.bounds` walls hold the car inside `|x|,|z| ≤ 10020` and count as a soft "fence" hit for damage. Outside the terrain quadtree a ring of synthetic linear dunes (N–S ridges, 900 m wavelength, 55 m) runs to 36 km, blended from the real edge height over 1.5 km, so the end of the map no longer shows a flat strip and a void. Browser: 79 km/h into the fence stops the car at x ≈ 10015, HUD 25–29 %, flash "حادث! الضرر 29%".
- **Suspension / body roll**: anti-roll bars cut (they were stiffer than the springs, so the body barely rolled), more travel and softer springs on the Patrol/LC70/Jeep, digressive dampers (`knee`, `highFrac`) and a damped bump stop (`bsDamp`) so landings stop bouncing.
- **Damage + collisions** (`src/vehicle/damage.ts`, `src/config/damage.json`): chassis footprint penalty contacts with buildings, trees and poles (cars used to drive through houses), obstacles lower than the belly are cleared; impact severity by closing speed and hardness; zones front/rear/left/right/roof/under; effects: engine power loss and radiator heat, steering pull, suspension sag + wheel camber, dents on the body meshes, cracked glass; ground slams bend suspension; repair costs credits (HUD button, Arabic/English strings); crash one-shot sounds. Lobby switch turns damage off.
- **Environment detail**: sand dust builds up on the body (lower panels and upward faces first, blotchy) while driving and wheelspinning, gloss drops with dust, a repair cleans it (`objMaterial` `uDirt`).
- **Lobby** (`index.html`, `src/main.ts`): tabs Car / Mode / World with stat bars (power, torque, power-to-weight, weight, travel, clearance), modes Free roam / Missions / Multiplayer (server field), time of day, damage on/off, Settings button; slowly orbiting camera behind the menu; choices saved in localStorage.
- **RAGE 9** quality preset (manual only): 2× render scale, 8192 shadows, 20 k particles, full-range trees, plus a cinematic pass (bloom, sun shafts, colour grade, vignette in `post.ts`). Measured 1.3 FPS on the UHD 630: for strong GPUs only (warning in Settings).
- **Village**: the old box houses and huts are replaced by the user's low-poly pack (`src/world/village.ts`, OBJ+MTL bundled with `?raw`, one instanced draw per model): mud houses (6 % watchtowers) on the OSM building spots, 2 mosques at the Al Mintarib centre, a gas station on the nearest main road, 2506 solar street lights along residential streets, a telecom tower on the highest dune, 2 izbah tents per camp. The pack is buildings only (no terrain), so the map itself is unchanged.
- **LC76 pickup** (local only, `recipes/lc76.json` → `public/local/lc76.glb`, 4.2 MB): Toyota 70-series single-cab 4.0 V6 manual; the GLB is a pickup, not the 76 wagon its name says, so the preset follows the model. GMC Typhoon and LC200 were not imported (see DECISIONS U9.6).
- **Tests**: `tests/damage.test.ts` (wall stop + front damage, parking bump = no damage, pole side hit + steering pull, fence bounds, low obstacle cleared, drop damage, zone mapping, severity, repair, power loss), `tests/village_edge.test.ts` (every village model parses with sane size, synthetic dune heights).

## U8 — Jeep Wrangler JL + Land Cruiser LC100 as local imported models (DONE, local only, 2026-11-22)

- **Importer pipeline** (`Tools/Models/`): `fbx2glb.mjs` (assimpjs WASM, fixes backslash/DDS texture URIs), `import_glb.mjs` + per-car JSON recipe (bakes transforms into the game frame, classifies meshes by regex into material kinds, drops logos/plates/decals, keeps only the front-right wheel and measures hubs, wheelbase, track and tyre size from it, welds + meshopt-simplifies, resizes textures via `tex_tool.py`), `inspect_glb.mjs` for writing recipes.
- **Model wheels**: `bodies.json` `model.wheels: true` makes `VehicleView` clone the model wheel onto the four simulated wheels (scaled to the sim tyre). `base` lets a body entry inherit another design.
- **Presets** (`vehicles.json`, `localOnly: true`): Jeep JL 2-door 3.6 V6 213 kW / 353 Nm, 8-speed, 2H/4H/4L; LC100 GXR 4.7 V8 175 kW / 434 Nm, 5-speed A750F, 4H/4L. `localOnly` cars are hidden in `share` mode (zip + normal APK) and included in `npm run apk:personal`.
- **Models**: Jeep 184k tris, 7.5 MB; LC100 219k tris, 8.5 MB (Patrol 256k). Both git-ignored in `public/local/` (see its README).

| Car (Edge, Low, w3 view) | Parked FPS | Driving FPS |
|---|---|---|
| Jeep | 36–41 | 52–54 |
| LC100 | 34–38 | 50–52 |

Open issues:
- The simplifier barely cuts triangles on these fragmented meshes (welding mostly shrank file size).
- LC100 V8 sound reuses the diesel-V8 engine config; not judged by ear.
- Jeep top speed 197 km/h in the sim (no speed governor modelled).
- Jeep steering wheel keeps a logo baked into the interior texture (local-only file).

## U7 — sound mix, tuned exhaust (طرب), arrow steering, gauge HUD, personal APK (DONE, 2026-11-21)

User requests: quieter sand and a slightly louder engine; a "tarab" exhaust (pops, crackle, limiter bouncing); arrows instead of the stick; the top-right panel as a car instrument cluster; the Nissan body in every case (the phone APK showed the blocky procedural body).

- **Mix** (`audio.json`): tyre scrub 0.35 → 0.16, sand spray 0.22 → 0.09, rolling 0.08 → 0.05; I6 engine gain 0.55 → 0.78.
- **Tuned exhaust** (`engineDsp.ts` TuneCfg, `audio.json → engines.I6.tune`, vehicle `tuned`): straight-pipe rasp (soft clip) + low boom; after a lift-off above 1900 rpm, a burble window (~0.6–1.2 s) with crackles and heavy bangs; bangs while the limiter cuts and when the cut ends. Settings → Exhaust sound: Tuned / Stock (default Tuned).
  - Test: lift-off burble RMS stock 0.018 → tuned 0.130 (peak 0.64); limiter bounce peak 0.77, finite, click ratio < 60.
- **Rev in place**: automatic + standstill + handbrake (or brake) + gas = neutral. The engine free-revs and bounces on the limiter; releasing the brake selects drive. `tests/revInPlace.test.ts`; in the browser (HB + gas buttons): 19 limiter events in 2.5 s.
- **Touch steering**: ◀ ▶ buttons (default) feed ArrowLeft/ArrowRight, so they use the rate-limited, speed-sensitive keyboard steering. The analog stick is still available in Settings → Touch steering. Checked: ▶ held 0.6 s → steer 1.0, released → 0.
- **Gauge HUD** (`src/game/dashHud.ts`): SVG tachometer (red zone from the redline, needle updated every frame), digital speed + gear in the centre (red shift light 250 rpm before the redline), side column 4×4 mode / lockers / psi / sink / coolant temp; drift, rope and mission lines below.
- **Nissan model on the phone**: quality never changed the body. The APK and the zip are built without `public/local`, so they fall back to the procedural body. New `npm run apk:personal` → `release/WahibaSands_personal.apk` with the model (Vite mode `personal`, the model loads without the HEAD probe). For the user's own phone only; `npm run apk` / `npm run share` stay without it.
- Open: the sound was tuned by numbers, not by ear. The personal APK was not installed on a real phone.

## U6 — Android APK (DONE, 2026-11-21)

User request: make the project a single APK file for the phone.

- **Capacitor 8.6.2** wraps the production build in an Android WebView app (`com.wahibasands.offroad`, "Wahiba Sands", minSdk 24, targetSdk 36). `android/` is committed; build outputs and the copied web assets are git-ignored.
- `npm run apk` (`Tools/Apk/make_apk.mjs`): tsc → Vite build (mode `share`, so `public/local` is never probed or shipped) into `release/apk-web` → `cap sync android` → `gradlew assembleDebug` → `release/WahibaSands.apk`. Finds the SDK via ANDROID_HOME or `%LOCALAPPDATA%\Android\Sdk`, and the JDK via JAVA_HOME or `java` on PATH.
- The activity is sensorLandscape, fullscreen (system bars hidden, swipe from the edge to show them), keeps the screen on, and allows cleartext so the LAN multiplayer server (`ws://`) can be reached.
- All terrain data is inside the APK, so it plays offline. First Gradle run ≈ 2.5 min (downloads Gradle + plugins); later runs ≈ 5 s.

**Evidence:** `aapt dump badging` shows the package, label and launch activity; `assets/public/index.html` and all 5 terrain files are in the APK, no `local/`. The same `release/apk-web` build served by `vite preview` at 844×390 (phone landscape): start screen → Start → driving on the dunes, 0 console errors.
**Unverified:** install and FPS on a real Android phone (no device connected over adb, no emulator system image installed). Touch controls inside the Android WebView.

## U5 — Patrol only, drift / hajwala setup, Ultra + Legendary quality (DONE, 2026-11-19)

User request: remove every car except the Nissan, give it the best drift / hajwala ("تطعيس / هجولة") setup instead of the old one, and add Ultra / Legendary quality presets that only strong GPUs can run.

- **Cars:** Camry, LC300 and LC70 removed (`vehicles.json`, `bodies.json`, `audio.json`, meshes, recovery partner → patrol). Old saves / `?veh=lc70` fall back to the Patrol.
- **Drift setup (Patrol VTC):** steering lock 33° → 48° (angle kit, speed reduction 0.55 → 0.2), anti-roll bars F 26000 → 18000 / R 12000 → 32000 N·m/rad, rear spring 50000 → 58000, rear tyre grip ×0.95, handbrake 2600 → 6500 N·m, starts in 4H with the rear locker in (welded-diff style). Press 1 for 2H on hard ground; a start hint says so.
- **Drift assist** (settings → مساعد الدرفت, default on, `src/config/drift.json`): counter-steer by the body slip angle + a d(slip)/dt damping term, and the throttle eases off past 35° so a keyboard W does not spin the car. Off = fully manual.
- **Drift HUD:** angle, combo score with multiplier (×1…×5), last / best score.
- **Quality:** Ultra (DPR up to 2, terrain detail 2.3, 3072 shadow cascades, 5000 particles, trees to 6.5 km) and Legendary (render scale 1.5 = supersampling, DPR up to 3, terrain detail 3.4, 4096 shadow map, 4096 deformation grid, 12000 particles, trees to 10 km). Auto never selects them. The settings panel shows a warning under them. Resolution slider max 150 % → 200 %.

**Drift metrics** (`tests/drift.test.ts`, 60 km/h, full lock + handbrake 0.4 s, then full throttle + light inward steer for 5 s, 2H + locker; drift = slip > 15° at > 18 km/h, spin = slip > 100°):

| Run | drift time (s) | max angle | spun | avg km/h |
|---|---|---|---|---|
| asphalt, drift setup + assist | 4.55 | 52° | no | 38 |
| asphalt, drift setup, no assist | 0.81 | 90° | yes | 25 |
| asphalt, old setup, no assist | 0.86 | 90° | yes | 26 |
| asphalt, old setup + assist | 3.62 | 58° | no | 49 |
| loose sand (2H), drift setup + assist | 1.72 | 48° | no | 26 |

Parameter sweep (same scenario, with assist): 33° lock spins (the 48° lock is what makes long drifts possible); rear grip ×0.9 bled speed (3.18 s) vs ×0.95 (4.55 s); the stiff rear bar adds about 0.4 s; handbrake torque made no difference once the rears lock.

**Smoke 7/7:** fly, drive, medium (ar), high (en), ultra (9.9 M triangles), legendary (11.5 M triangles), old `veh=lc70` parameter. One earlier smoke run timed out loading the page after Legendary (software GPU in headless Edge); the rerun passed.
**Browser pane:** start screen lists only the Patrol. Settings show Ultra / Legendary + warning. Legendary renders the canvas at 1536×1152 for a 1024×768 view (1.5×) with no console errors. On the dunes: 4H → 2H at 55 km/h, A + Space flick → slide up to 78° that recovered, drift score 45.

**Open issues (U5):**
- 2H from standstill on the soft dune spawn digs in (hence the 4H start). In 4H a handbrake entry barely rotates the car (the part-time transfer case ties the axles); drifting needs 2H.
- The stiff rear bar costs articulation: the old 1.2 m cross-axle pit test rolled the Patrol over; it now uses a 0.4 m pit.
- **Unverified:** Ultra / Legendary FPS on a strong GPU (only checked that they render here; the Browser pane was hidden, so no FPS number). Drift feel with a real keyboard / gamepad / touch by a human.

## U4 — settings button + phones and tablets (DONE, 2026-11-19)

User request: a settings button to control FPS and resolution, and the game should run on phone, iPad and PC.

- Gear button (⚙, top-left, also on the start screen) → `src/game/settingsUi.ts`. Saved in localStorage (`wahiba.settings.v1`, `src/core/settings.ts`).
  - Graphics quality: Auto / Low / Medium / High.
  - FPS limit: none / 30 / 45 / 60 / 90 / 120 (`FrameLimiter` in the rAF loop).
  - Resolution: Auto (preset) or 30–150 % render scale, with the real pixel size shown.
  - Also: FPS counter, touch controls Auto/On/Off, fullscreen (where the browser allows it), language, reset to defaults.
  - URL parameters `?quality` / `?scale` still win, so scripts and smoke tests are unchanged.
- Phones and tablets get lighter defaults (`src/config/settings.json`): Low, 30 FPS cap, DPR capped at 1.5 (desktop 1.25).
- Touch controls (`src/core/touch.ts`) are shown on touch devices, or after the first finger touch when set to Auto.
  - Left: floating steering stick (analog). Right: gas, brake/reverse, handbrake.
  - Top: menu, camera, reset, 4×4 mode cycle, tyre psi −/+. Bottom: winch, reel in (hold), recovery car, dig.
  - Dragging on empty screen orbits the camera.
  - The buttons feed `Input.virt` / `Input.hold(code)`, so the game logic did not change.
- Viewport meta for mobile: no pinch zoom, safe-area insets (notch), `touch-action: none` on the canvas. Smaller HUD on small screens.
- Phone on the same Wi-Fi: `npm run dev:lan`, then open `http://<PC IP>:5173` on the phone.
- Measured FPS limit (real Edge window, 60 Hz): cap 0/30/45/60 → 59.6 / 30.0 / 44.8 / 59.7 FPS (`tests/measure_fpscap.mjs`).
- Phone-size check (Browser pane, 740×360, Android UA): mobile defaults were applied and the touch controls showed. Synthetic touch input:
  - gas + stick → throttle 1, steer 0.72, the car moved; both returned to 0 on release.
  - the 4×4 button cycled 4H → 4L, and the camera button switched chase → bonnet.
- **Unverified:** no real phone or iPad was tested (FPS, memory for the 32 MB heightmap, iOS Safari WebGL2/half-float, audio). Fullscreen is not available on iPhone Safari.

## U3 — shareable zip for friends (DONE, 2026-11-18)

User request: share the game with friends to play on their own PCs (not online play), as a zip.

- `npm run share` (`Tools/Share/make_zip.mjs`): type-check → production build in Vite mode `share` → `release/WahibaSands/game/`.
  - It deletes `local/`, refuses to finish if any `.glb` is left, adds the launchers and zips with Windows' `tar.exe`.
  - `release/` is git-ignored.
- Friends: Extract All → double-click `Play.bat`. It runs `serve.ps1`, a ~70-line static server on 127.0.0.1 written in PowerShell (ships with Windows, nothing to install), and opens the default browser. A served page is needed because browsers block a site's module scripts and data fetches from `file://`.
- macOS/Linux: `sh play.sh` (python3 http.server). `README.txt` covers both in Arabic and English, plus the Copernicus/OSM credits.
- In mode `share`, `modelBody` skips the local-model probe (no 404s in the console).

**Evidence:** extracted the zip into an empty folder and ran `serve.ps1 -NoBrowser` there; headless Edge loaded patrol and camry with 0 console errors (59/72 FPS headless). `/local/patrol_vtc.glb` → 404, and the zip contains no `.glb`.
**Unverified:** Play.bat double-click on another PC (SmartScreen may show "Windows protected your PC" for a downloaded .bat; the README says how to continue). The start screen itself is skipped under automation, so it was not seen in this test.

## U2 — user's own Patrol VTC model, local only (DONE, 2026-11-18)

User request: add the car in `nissan_ftk.zip` (a BeamNG mod, "Patrol Y61" by kn0z). It is not CC0, so the user chose **local only**: the converted model lives in `public/local/` (git-ignored, never committed or published), and a clean checkout uses the procedural body.

- **Converter** `Tools/Models/` (Python via uv + Node): `dts.py` reads the Torque3D DTS v26 `*.cached.dts` (all three memory sections, node transforms, strips/fans, material list), `jbeam.py` resolves the parts tree from the `.pc` config, `mats.py` reads the material JSON, `simplify.mjs` decimates each material group with meshoptimizer, and `convert.py` writes a GLB in the game's body frame.
  - It bakes the config's paint design (skin + colour palette, paints 1/2/3) into one 2048² JPEG on UV1.
  - It drops engine-bay parts, emblems, lettering and stickers.
  - Result: 609 k → 256 k triangles, 10.7 MB.
- **Game side**: `src/vehicle/modelBody.ts` (new). `bodies.json` gives `patrol.model` = `{url, yOffset, pitchDeg, fitWheelbase, eye}`.
  - The model is placed so its axle line lands on the sim's rest wheel centres, scaled along z to the preset wheelbase.
  - The procedural children are hidden; the procedural wheels stay (they spin and steer).
  - Missing file → the procedural body, silently.
  - `objMaterial` gained an optional albedo `map` (on `uv`).
  - Cockpit eye comes from the model.
- **Bug found on the way**: the BeamNG→game x mirror flipped the triangle winding, so the double-sided shader flipped the normals inward (grey, dented-looking paint). The converter now reverses the index order.

**Evidence:** screenshots kept out of the repo (`tests/tmp/vtc_*.png`, third-party look).
- Low preset, real Edge window, UHD 630, with the model: 64.3 FPS (1 % low 37), 0 errors.
- `npm run smoke` passes with and without `public/local/patrol_vtc.glb`.
- `tests/modelBody.test.ts`: placement maths, Node fallback, URLs under `local/`.

**Open issues (U2):**
- The grille badge is part of the grille mesh in the mod (separate emblem meshes are removed). Fine for the user's local copy only.
- Parts the mod borrows from BeamNG base content (some door cards, sun visors, grille insert variants) are not in the DTS and are missing.
- Paint gloss is generic (the mod's PBR and clear coat are not ported); the body reads slightly bright at noon.
- High preset still < 30 FPS (as before).

## U1 — Arabic/English, high-detail bodies, three new cars (DONE, 2026-11-18)

User request: pick Arabic or English before the game starts; higher detail on the wagon and the pickup; add a 2020 GCC Camry V6, a 2026 Land Cruiser GXR (4.0 V6) and a Nissan Patrol VTC.

- **Language**: start screen (title, language, car picker, Start button) before the game; the choice is saved (`wahiba.lang`) and can also be changed in the B menu. All UI text is in `src/config/strings.json` (en/ar, same keys + placeholders, tested). Config entries carry `*_ar` fields. The UI is RTL in Arabic. Automation skips the screen (`navigator.webdriver` or `?play`); `?lang=ar|en`.
- **Cars** (`src/config/vehicles.json`): `patrol` is now labelled Patrol Super Safari VTC (Y61 4.8, same physics), plus `lc300` (GXR 4.0 V6, 6AT, full-time 4WD, 4H/4L only), `camry` (3.5 V6, 8AT, FWD, 2H only, traction control) and `lc70`. The menu and start screen list every preset.
- **Bodies** (`src/vehicle/vehicleMeshes.ts`, designs in `src/config/bodies.json`): lofted shells from smooth profiles, with exact wheel-arch cut-outs, glass and pillars, an interior (seats, dash, gauges, steering wheel), lamps, grilles, bumpers, mirrors, seams, handles, flares, roof rails, steps, snorkel and a pickup bed. About 37 k triangles per body. **Wheels** (`src/vehicle/wheelMesh.ts`): lathed tyre with AT blocks or highway grooves, multi-spoke / 6-spoke / steel faces, brake disc, lug nuts; about 6–8.5 k triangles each. Original shapes; no logos or badges.
- **Physics changes**: `driveline.fwd` (primary axle = front), `driveline.modes` (allowed transfer modes), `driveline.tc` (throttle-cut traction control). Lock-up clutch: held state (0.6 s) and stays open while TCS cuts; the slipping clutch locks implicitly whenever it can sync in one step. This fixed a lock-up chatter / wheel-hop limit cycle that the FWD Camry exposed.

**Evidence:** `docs/evidence/cars_{camry,lc300,patrol,lc70}_{front34,rear34,side,nose,cockpit}.png` (`node tests/shots.mjs cars_<veh> "mode=drive&quality=high&nosave&veh=<veh>&lang=ar&play" tests/views/cars.json`). Low preset, real Edge window, UHD 630 (`node tests/bench.mjs low 10 "mode=drive&autodrive&nosave&play&veh=<veh>"`): patrol 72.7, camry 73.6, lc300 71.9 FPS (1 % low 33–37). 0–100 km/h on flat hard ground (sim): Camry 7.1 s (real ~6 s), LC300 ~10 s.

**Open issues (U1):**
- Camry 0–100 is ~1 s slower than the real car (the final drive is uncertain: 2.56 vs 3.46, see DECISIONS U1.3).
- Bodies are good procedural approximations, not scans: no external 3D models were downloaded, because real-car models online are almost never CC0 and the project allows only original or CC0 assets.
- The High preset is still below 30 FPS on this GPU (unchanged from W5).

## Section A — cleanup (2026-11-16)

Deleted ("sure": installer leftovers of the 2026-11-15 Unreal/Visual Studio attempt, all in `%TEMP%`):

| Path | Size |
|---|---|
| `%TEMP%\iazwsong` (Windows 11 SDK installer payload) | 834 MB |
| `%TEMP%\dd_*.log` (630 Visual Studio setup logs, 2026-11-15/16) | 96 MB |
| `%TEMP%\windowssdk` (SDK setup logs) | 40.6 MB |
| `%TEMP%\VSLogs` | 0.1 MB |
| **Total freed** | **970.6 MB** (C: free space grew 972.4 MB) |

Not touched: Epic Games Launcher, its config/logins, Fortnite, Epic Online Services (all user-installed 2026-11-13).

**"Maybe" leftovers — NOT deleted, for you to review:**

| Path | Size | Why it is only "maybe" |
|---|---|---|
| Visual Studio Community 2022 (`C:\Program Files\Microsoft Visual Studio` 6.4 GB, `C:\ProgramData\Microsoft\VisualStudio\Packages` 3.4 GB, `C:\Program Files (x86)\Microsoft Visual Studio` 0.3 GB) | ~10.1 GB | Installed 2026-11-15 for Unreal. It is an installed program: remove it with the Visual Studio Installer (Uninstall), not by deleting folders. You may want to keep it. |
| `C:\Program Files (x86)\Windows Kits` (Windows SDK 10.0.26100) | 2.2 GB | Installed with VS on 2026-11-15. Remove via Apps & features if VS goes. |
| .NET 8/9 SDK/targeting packs installed 2026-11-15 by VS | (inside the above) | Other apps may use them. |
| `C:\Dev\WahibaOffroad` | 0.6 GB | Copy of this project + a Godot attempt from 2026-11-15 (Godot game code, docs, evidence). Obsolete, but it is prior work, not a cache. |
| Godot (winget package `GodotEngine.GodotEngine…` 173 MB, `%APPDATA%\Godot` + `%LOCALAPPDATA%\Godot` 6 MB) | 0.18 GB | Installed 2026-11-15 by the earlier attempt. Uninstall with `winget uninstall GodotEngine.GodotEngine` if unwanted. |
| `Data/GIS/work/height_final_m.npy` | 62 MB | Reproducible, but the GIS `osm` step and the web test fixture read it; deleting it forces the 5-minute rebuild. Kept. |

## Section B — reuse

- Consumed `Data/GIS/out` as-is (no GIS rerun). `Tools/Web/export_web.py` writes `public/terrain/`: `height_u16.bin` (32.5 MB, same 16-bit values as the PNG), `masks.png` (R loose sand, G crest, B slip face; 2017²), `ripple.png`, `osm.json` (1002 road pieces, 90 buildings, 23 POIs, 1 power line, in metres), `manifest.json`, and `tests/fixtures/height_samples.json`.
- Command: `uv run --directory Tools/GIS python ../Web/export_web.py` (or `npm run data`).

## W1 — world (DONE)

Run: `npm run dev` → http://localhost:5173/?mode=fly&debug

**Height accuracy (Vitest, `tests/terrain.test.ts`, vs the float source heightmap `height_final_m.npy`):**

| Check | Result |
|---|---|
| In-game height at 500 random texel centres | max error **1.68 mm** (16-bit quantisation) |
| Bicubic surface vs bilinear source between texels (1500 points) | max **0.085 m**, RMS 0.019 m |
| Source chain (from GIS phase) final vs Copernicus DEM | max 5.85 m, RMS 0.87 m (intentional smoothing + detail, see D4/D5) |

The GPU vertex shader uses the same Catmull-Rom formula on the same R16UI texture as `TerrainData.heightAt` (code-identical; visual check only, no GPU readback test).

**FPS — real Edge window, UHD 630, scripted fly-through (`node tests/bench.mjs low,medium,high 10`), 1920×1080 window (canvas = window × renderScale):**

| Preset | Canvas | Avg FPS | 1% low | Tris |
|---|---|---|---|---|
| Low | 1137×564 | **75** (vsync cap) | 74 | 0.34 M |
| Medium | 1516×752 | **75** (vsync cap) | 74 | 0.53 M |
| High | 1896×941 | **47** | 23 | 1.37 M |

Synchronous render timing in the browser pane (`__app.measure()`, medium): 7.5 ms/frame (≈133 FPS bound). Terrain shadow bake: 0.2–8 ms per sun move.

**Delivered:** CDLOD quadtree terrain (32×32 instanced nodes, geomorphing, min/max-pyramid frustum culling, height fog); sand shader (loose/compact colour from masks, crest tint, ripple normals rotated to wind, far mega-ripples, quartz sparkle with sub-pixel facets, wind streaks on crests); analytic sky + real sun position for 22.38 N (time of day, keyframed colours); GPU-baked soft terrain shadows; OSM roads/tracks as draped ribbons; instanced Ghaf trees / shrubs / grass streamed by rules (slope, loose sand, crest, road distance; seed + density per preset); 6764 houses (90 OSM + street-lined procedural), 12 camps (8 OSM + 4 generated), 211 shade shelters on tracks, 491 power poles on main roads.

**Open issues (W1):**
- Secondary dunes still read as fairly regular wrinkles from the air (GIS detail layer; needs `detail.*` re-tune + 7-min rebuild — not done).
- Opposition-effect hotspot shows faint radial ripple streaks from high altitude.
- Houses are plain boxes; power-line wires are not drawn.

## W6 — gameplay (DONE)

Run: `npm run dev` → http://localhost:5173. Multiplayer: `npm run server` in a second terminal, then open http://localhost:5173/?mp in two browser windows (`?server=ws://host:8787` for another machine). Keys are in the help line; **B** opens the menu (missions, vehicle, garage, livery), **P** is photo mode (Enter saves a PNG, `,` `.` change the time of day).

**Milestones (6 of the 8 allowed):** M1 rope/winch/anchor maths · M2 recovery in game (winch, strap partner car, dig, HUD tension bar, beached-only rules) · M3 garage (data-driven parts) · M4 missions + save · M5 photo mode + menu · M6 multiplayer server + client.

**Full loop in a real Edge window** (`node tests/measure_loop.mjs`, medium, results `tests/tmp/loop.json`, 0 console errors):

| Step | Result | Evidence |
|---|---|---|
| Drive up the east dune face in 2H at 40 psi | beached after 11 s (41 FPS) | `w6_stuck.png` |
| Press R while beached | refused ("air down, rock it, dig, winch or call the recovery car"), moved 0.1 m | — |
| Winch to a sand anchor (H, hold J) | car pulled 4.03 m, free (beached=false), peak 6.4 kN, 46 FPS | `w6_winch.png` |
| Garage: buy balloon tyres | credits 3000 → 2100, tyre width 0.275 → 0.358 m, mass +40 kg | `w6_garage.png` |
| Recovery mission (strap + snatch on the stranded red Patrol) | stranded car beached at start, won in 5 s, credits → 3300 | `w6_snatch.png`, `w6_rescued.png` |
| Photo mode | simulation frozen, HUD hidden | `w6_photo.png` |
| Reload page | save kept (credits 3300, mission done, balloon tyres) | — |

**Recovery numbers (`tests/recovery.test.ts`, Node):**
- Strap snatch at 3 m/s: 11.25 kJ stored, peak 27 kN.
- Strap snatch at 9 m/s: breaks (over the 78 kN MBS).
- Winch stall pull: 53 kN.
- Beached car alone: moves only 0.36 m.
- Winch alone: 4.05 m.
- Snatch: 5.52 m.
- Dig: rear dug 0.27 m → 0, belly load 10.5 kN → 0; then 15 psi + reverse drives out 33.7 m.

**Garage (`tests/garage.test.ts`):**
- The full parts × effects table is in [`docs/evidence/w6_parts_table.md`](evidence/w6_parts_table.md), generated by the test.
- Turbo kit adds more than 20 % peak power (188 → 245 kW).
- Paddles climb a 14° loose slope in 2H at 22 psi (29.7 m), where highway tyres roll back.
- Full load at 18° covers less than 0.85× the distance of an empty car.
- Turbo at 16° covers more than 1.15× the distance of stock.

**Missions (`tests/missions.test.ts`):** save round trip, part fitting with credits, all gates on real terrain, time attack timing, convoy checkpoints, free-roam km credits, rescue won in 5.5 s (31 kN strap).

**Multiplayer (`tests/net.test.ts` + `node tests/measure_net.mjs`):**
- Interpolation under 120 ± 40 ms lag and 10 % loss, vehicle circling at 10 m/s: mean error 0.00 m, max 0.039 m against the delayed truth. Dead-reckoning is capped at 0.5 s.
- Server run with 60 ± 30 ms lag and 10 % loss:
  - 8 players admitted, the 9th gets `full`.
  - Strap created by the server (rest 9 m).
  - Slow pull: 6.1 kN.
  - Fast yank: the server breaks the strap and the break reaches the client.
- Browser test: two Edge windows on a server with 80 ± 30 ms lag and 5 % loss.
  - Both players see each other ("online · 2 players").
  - Strap created; the LC70 pulls the Patrol 1.7 m.
  - Server peak 28 kN vs client peak 4.5 kN.
  - 0 console errors (`w6_mp.png`).

**Open issues (W6):**
- Convoy mission = timed checkpoints, not AI convoy cars (one AI partner is used only for recovery).
- Multiplayer tested only on this machine (localhost, simulated loss). Each client owns its own physics, so under lag the two clients feel different rope forces. In the browser test the server peak was 28 kN and the client peak 4.5 kN. The server's break decision is final.
- The partner car's pulling AI is simple (drives straight away, holds 2.5 m/s); it does not path-find around dunes.
- Livery is a flat paint colour (no decals).

## W5 — graphics (DONE, High preset below 30 FPS on the UHD 630)

Run: `npm run dev` → `?quality=low|medium|high|auto`, `?debug` for the Effects folder (object shadows, shimmer, haze, haze density, lens dust, contrast, sand wisps). `?noshadow` / `?nopost` switch the new passes off.

What was added:
- **Object shadows** (`src/gfx/shadows.ts`): cascaded shadow maps in one depth atlas (Low 1×512, Medium 2×1024, High 3×2048), stable bounding-sphere fit snapped to whole texels, cascade 0 every frame / 1 every 2nd / 2 every 4th, 15 % blend between cascades, 4×4 bilinear PCF. Vehicle, trees, shrubs and houses cast onto the terrain and each other (terrain self-shadow stays baked from W1).
- **Post pass** (`src/gfx/post.ts`, Medium/High): half-float HDR target + depth texture, then one full-screen pass: heat shimmer (distance-masked, grows with sun height, depth-checked so the car gets no halo; High only), dust haze (depth-based, forward-scattering towards the sun), lens dust (only when the sun is in/near the frame), gentle S-curve contrast, ACES, sRGB, dither.
- **Sand wisps** = the existing animated wind streaks on dune crests (terrain shader), now a toggle.
- Physics pause flag `drive.frozen` (used by the stability test, reused by photo mode in W6).

**Evidence (real Edge window 1600×900, patrol, `node tests/shots.mjs w5_<q> "quality=<q>&veh=patrol" tests/views/w5.json`):** `docs/evidence/w5_{low,medium,high}_{golden_chase,golden_sun,noon_chase,noon_far}.png`.

| Preset | golden_chase | golden_sun | noon_chase | noon_far |
|---|---|---|---|---|
| Low | 55.6 | 67.8 | 68.0 | 68.8 |
| Medium | 43.9 | 47.3 | 53.4 | 53.9 |
| High (renderScale 1.0, first run) | 21.3 | 23.3 | 24.4 | 25.0 |
| High (renderScale 0.85, finest cell 0.625 m — final) | 24.5 | 26.8 | 28.1 | 31.2 |

**Temporal stability** (`node tests/measure_flicker.mjs <q>`; parked car, physics frozen, static camera, shimmer off, 6 frames 250 ms apart, pixels changing by > 24/255): Medium max 0.008 %, High max 0.034 % (only animated crest wisps). No temporal accumulation is used, so ghosting cannot occur. With physics running, the idle body vibration moves all edges (~5 % of pixels) — that is the engine rock, not shadow flicker.

**Tests:** `tests/shadows.test.ts` — cascade centre snaps to whole texels while the camera slides, projection size constant while turning, every cascade contains its frustum slice. Total 53 tests green, build + smoke pass.

**Open issues (W5):**
- High stays at 25–31 FPS on the UHD 630 after two fixes (render scale, terrain cell); it is meant for discrete GPUs. Auto picks Medium/Low here.
- Shadow correctness while the camera moves is covered by the snapping test and by eye on stills only, not measured live.
- No SSAO/bloom (the budget went to shadows and haze).

## W4 — audio (DONE)

All sound is procedural Web Audio (no samples). Click or press a key once to start it (browser autoplay policy). `?debug` panel → **Audio** (master volume, mute, offline CPU benchmark), **Audio layers** (gain per layer), **Audio audition** (override rpm/load/throttle/boost/speed/slip/loose/psi/cut/4L, buttons: belly impact, bottom-out, blow-off flutter, V8 drive-by with HRTF + Doppler).

| Layer | How |
|---|---|
| Engine | AudioWorklet (`src/audio/engineDsp.ts`): crank angle from rpm, cylinders fire in firing order (I6 1-5-3-6-2-4, cross-plane V8 1-8-7-3-6-5-4-2), raised-cosine exhaust pulses into per-bank formant resonators, banks panned → V8 burble, I6 smooth. Diesel knock, mechanical whirr, intake roar ∝ throttle·rpm |
| Limiter / overrun | fuel cut skips combustion + random exhaust pops, pop when fuel returns; overrun crackle when lifting above 2200 rpm (petrol strong, diesel weak) |
| Turbo | whine 2.4–7.8 kHz with boost, hiss, blow-off flutter on a sharp lift (LC70 turbo; Patrol is NA until a turbo part in W6) |
| Tyres / sand | scrub (band noise ∝ slip, pitch from loose + pressure), rolling rumble ∝ speed, spray hiss ∝ loose-sand slip |
| Driveline / chassis | straight-cut gear whine in 4L and reverse from driveshaft speed; belly impact and bump-stop clunk one-shots (synthesised buffers, 8-voice pool) |
| Environment | wind with two-LFO gusts ∝ speed, cockpit view muffles outside (low-pass 2.6 kHz); sparse open-air reverb (7 early reflections + 0.55 s thin tail, generated IR) |
| Spatial | remote vehicles: HRTF PannerNode, inverse rolloff, distance HF damping (≈3 kHz at 100 m), Doppler on the engine pitch, nearest-4 voice limit |

**Measured** (`node tests/measure_audio.mjs`, real Edge window, UHD 630 PC):

| What | Result |
|---|---|
| AudioContext after one click | `running`, 48 kHz, base latency 10 ms, both vehicles, no console errors |
| Main-thread `audio.update()` | 0.1–0.2 ms / frame (with a remote voice) |
| Audio-thread CPU, full graph (player engine + remote V8 HRTF + 4 noise layers + whine + reverb), offline 10 s | **55 ms per second = 5.5 % of one core** |
| Click check (max sample jump / mean jump) on the scripted demo | 5.3–6.4 (no outliers); DSP unit test with step changes every 0.25 s: 14 (noise-limited), peak < 0.3 |
| Node DSP alone (V8 + turbo) | 10.9 ms per second of audio |

Listening demos (8 s: rev sweeps, lift-off flutter/crackle, limiter bounce, a remote V8, tyre/wind beds): `docs/evidence/w4_demo_I6.wav`, `w4_demo_V8.wav`.

**Open issues (W4):** the sound is tuned by numbers and spectra only — **not verified by ear** (no listener overnight); levels between layers may need a mix pass. Sample slots (`audio.json → samples`) are wired but untested with real files.

## W3 — vehicle (DONE)

Run: `npm run dev` → http://localhost:5173/ (`?veh=lc70` for the pickup, `?box` for the old placeholder body). Keys: W/S, A/D, Space handbrake, 1/2/3 = 2H/4H/4L, L/K rear/front locker, [ ] tyre psi (8–40), M auto/manual, Q/E shift (manual), C camera (chase/bonnet/cockpit), V camera shake on/off, R reset. Gamepad: RT/LT analog throttle/brake, left stick steer, right stick orbit.

**Metrics** (`npm test` → `tests/vehicle.test.ts`, written to `tests/tmp/w3_metrics.json`; pure-TS sim, 120 Hz):

| Metric | Patrol-class wagon (4.8 I6, auto) | LC70-class pickup (4.5 V8 TD, auto) | Real reference |
|---|---|---|---|
| 0–100 km/h | 12.1 s | 16.5 s | Y61 4.8 ≈ 11–12 s; LC79 V8 ≈ 14–17 s (press tests) |
| Top speed | 184 km/h | 152 km/h | ≈ 180 / 150–160 (speed limited) |
| Braking 100–0, hard ground | 45.1 m (3.76 s) | 43.7 m (3.80 s) | 40–48 m typical for ladder-frame 4×4 on A/T tyres |
| 30° compacted slope, 15 s from standstill | 4L: +56 m; 2H: rolls back 80 m | 4L: +19.6 m; 2H: rolls back 108 m | — |
| Rolling sinkage on loose sand 12 / 35 psi | 5.4 / 10.7 cm | 5.3 / 10.4 cm | airing down halves sinkage (field rule of thumb) |
| Contact patch length 12 / 35 psi | 25 / 12 cm | 19 / 10 cm | — |
| Tilt-table rollover | 42° (SSF → 44.6°) | 42° (SSF → 43.0°) | static stability factor angle, minus suspension roll |
| 20° side slope at 20 km/h, 8 s | drift 1.4 m, upright | drift 0.04 m, upright | — |
| Cross-axle pit (lc70, 2H) | — | open diff: stuck (−9.9 m, slides back); rear locker: +17.4 m | — |
| Heat soak: 150 s full load up 12° loose | coolant 112 °C, power ×0.89 | — | — |
| 60 s random inputs on dunes | min up.y 0.91, no NaN | — | — |

**Browser (real Edge window 1600×900, Low preset, real terrain at the spawn corridor):** `node tests/shots.mjs w3_patrol "quality=low&veh=patrol" tests/views/w3.json` (and `w3_lc70`).

| Shot | Patrol FPS | LC70 FPS |
|---|---|---|
| `*_body_front.png` (parked) | 60 | 54 |
| `*_body_rear.png` | 62 | 59 |
| `*_drive_chase.png` (auto-drive on the dunes, spray + ruts) | 68 | 68 |
| `*_drive_bonnet.png` | 69 | 68 |
| `*_drive_cockpit.png` | 68 | 68 |

(vsync cap 75 Hz.) `npm run smoke` passes (fly, drive, drive-medium; no console errors).

**Open issues (W3):**
- Full throttle in 2H on steep compacted slopes spins the open rear axle and rolls back (by design: no traction control); 4H/4L climb.
- Bodies are simple low-poly extrusions (original designs); no doors/interior detail beyond dash, wheel and cabin tub.
- LC70 at 35 psi, part throttle in deep loose sand shows a small periodic load oscillation (~0.6 s) — unverified in the browser at length.

## W2 — interactive sand (DONE)

Run: `npm run dev` → http://localhost:5173/?debug (drive mode is the default; `?veh=lc70`, `?deform=1024`). Keys in the on-screen help line.

**Evidence (real Edge window 1600×900, medium, `node tests/shots.mjs w2 "quality=medium&debug" tests/views/w2.json`):**

| Shot | What it shows | FPS |
|---|---|---|
| `w2_spray.png` | box vehicle driving in loose sand, spray from the rear wheels, ruts behind | 66 |
| `w2_tracks.png` | ruts with side berms, softened by slumping | 73 |
| `w2_bury.png` / `w2_bury_close.png` | 2H, 40 psi, full throttle up a 17–23° loose slope → `beached=true`, rear sink 0.28 / 0.56 m, belly on the sand (9 kN) | 73 |

Per-frame cost while driving (debug overlay): physics 0.1–0.5 ms, deformation upload 0.1–0.3 ms (~1.1 k texels), spray ≤ 2.5 k particles (medium).

**Tests (`tests/sand.test.ts`, `tests/sandVehicle.test.ts`):** airing down widens the patch and lowers sinkage; compact vs loose; low-speed wheelspin digs until stuck while rolling does not; groove + berm volume; slump softens walls; window recentre; 2H/40 psi on an 8° loose slope gets beached while 4H/15 psi climbs it; 20° compacted slope climbs in 4H; ruts left in the grid; grid CPU cost < 4 ms (measured 0.07–0.25 ms).

**Open issues (W2):**
- At idle on a slope the car creeps backwards slowly (~0.3 m/s braked on 20°) because the tyre model is regularised at low speed. Fix planned in W3 (static-friction anchor).
- Full throttle in 2H on a 20° *compacted* slope breaks traction and rolls back (open diff, tyre falloff past peak) — plausible but harsh; revisit with W3 tyre tuning.
- Placeholder box body only; real procedural bodies come in W3. → fixed in W3.
- Braked creep on slopes → fixed in W3 (static-friction anchor).

### U14b — drift tuned with a keyboard "player" (user: "جربها بيديك وعدل")
- New `tests/driftFeel.test.ts`: a scripted player pressing only W / A / D / Space with a 120 ms reaction, run through the real `Input.controls` keyboard ramp, `DriveController` assist and `VehicleSim` (60 fps frames, 120 Hz physics). Scenarios: handbrake entry + hold a 30° drift, side switch, feint (lift) entry, sand.
- Found: on light rear-drive cars (M4 F82, Supra, Mustang, S14) the player's counter-steer key ADDED to the assist counter-steer, stacked into full lock and snapped the car back past straight (pendulum, angle s.d. 9–10°, hold 4.0 s).
- Fix: `drift.json assist.counterMix = 1`: when player and assist counter-steer the same way, steer = the larger of the two, not their sum.
- Result (12 cars, asphalt): total hold 73.7 → 84.3 s, angle s.d. 6.4 → 5.7°, M4 4.05 → 7.47 s, Supra 4.0 → 6.32 s, 0 spins, 12/12 side switches; also better at 200/300 ms reaction. 4x4s unchanged.
- Tried and rejected: closing-angle yaw damping (killed the 4x4 switch), assist max angle / throttle fade / rate gain tweaks (≤2% change).
- Not fixed (reported only): 2H + welded rear from rest on loose sand digs in for sports cars and the GMC (0 s drift on sand); feint entry without handbrake works on 5/12 cars.
- Felt in the browser: NOT (the pane was backgrounded at ~12 fps); evidence is the Node keyboard-player test. 153 tests, build, smoke green.
