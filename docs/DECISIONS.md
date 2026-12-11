# DECISIONS

Why each choice was made. `ASSUMPTION` = picked without a hard source; revisit with better evidence.
GIS decisions D1–D7 come from the earlier (Unreal-plan) session and still hold; Unreal-only numbers are dropped.

## GIS (kept from the earlier attempt)

- **D1 DEM = Copernicus GLO-30** (newest epoch, best documented accuracy, open licence with attribution). SRTM/NASADEM (2000, login), ALOS (weak on sand), FABDEM (non-commercial) rejected.
- **D2 Area** 4033² at 5 m = 20.16 km, centred 22.38 N 58.78 E (verified from the DEM: N–S megadunes, 8° azimuth, 2.23 km spacing, relief up to 108 m). UTM 40N.
- **D4 Denoise σ = 10 m** (ASSUMPTION: 30 m bumps are radar speckle). **D5 Detail layer**: crest sharpening, secondary dunes (1 m σ, 60–160 m, 70° to the axis), 33° repose clamp — all ASSUMPTION. **D6 Masks** (loose/compact, crest, slip face) thresholds ASSUMPTION. **D7 OSM** via Overpass, ODbL credit in game.

## Section A / B

- **A1** Only `%TEMP%` installer payloads/logs of the 2026-11-15 attempt were "sure". Installed programs (Visual Studio, Windows SDK, Godot) need their uninstallers and might be wanted → "maybe", listed in PROGRESS. `C:\Dev\WahibaOffroad` holds prior work (a Godot attempt) → "maybe".
- **B1** Web terrain format: raw little-endian `uint16` (`height_u16.bin`) instead of a 16-bit PNG, because browsers decode PNGs to 8 bits per channel. Same values as the GIS PNG; uploaded as an `R16UI` texture and also used on the CPU. Masks packed into one RGB PNG at half resolution (10 m texels; they are smooth fields).
- **B2** `public/terrain/` is committed so the game runs with only `npm install && npm run dev` (no Python needed).

## W1 — world

- **W1.1 Terrain technique = CDLOD quadtree** with instanced 32×32 grid nodes (one draw call per node size), heights fetched in the vertex shader, morphing between levels, min/max pyramid (160 m blocks) for frustum culling. Chosen over a clipmap because the quadtree culls hidden dunes and the far terrain costs very little; over pre-built mesh chunks because a 20 km × 5 m mesh is 16 M vertices. Measured: Low 0.34 M tris at 75 FPS (vsync cap) on UHD 630.
- **W1.2 Bicubic (Catmull-Rom) height interpolation** on CPU and GPU (same code). Exact at texels (tested 1.68 mm), smooth slopes for the vehicle (bilinear creases at every 5 m texel would be felt by the suspension).
- **W1.3 Camera-relative rendering**: vertices are built relative to a snapped origin so float32 precision holds across 20 km (no shimmer at the map edges).
- **W1.4 Lighting model** is a small custom shader set (not three's PBR): sun Lambert + hemisphere ambient + height fog + baked terrain shadow, shared by every material. Keeps the per-pixel cost predictable on an integrated GPU.
- **W1.5 Terrain shadows** baked on the GPU by ray-marching the heightfield towards the sun (56 steps, ×1.11 growth), soft penumbra = 1.2° (sun disc + haze, ASSUMPTION). Re-baked only when the sun moves. Object shadows come later (W5).
- **W1.6 Sun position** from latitude 22.38 N and solar declination −18.5° (mid-November) — real geometry, not a hand-placed light. Sky colours are keyframes by sun elevation in `src/config/tod.json` (ASSUMPTION: artistic, matched to photos of Wahiba at noon/golden hour by eye).
- **W1.7 Placement rules** (`src/config/world.json`): Ghaf trees only on interdune floors (slope ≤ 6°, loose ≤ 0.35, no crest, ≥ 12 m from roads); shrubs ≤ 12°; grass ≤ 16°. ASSUMPTION: spacing/probabilities set for a sparse look. Deterministic per grid cell (same props when the window moves; tested).
- **W1.8 Houses**: OSM has only 90 buildings and no footprints for Al Mintarib, so residential streets get procedural houses (one per 30 m per side, 35 % skipped). ASSUMPTION; easy to turn off (`props.building.street.max = 0`).
- **W1.9 Quality presets** (`src/config/quality.json`): Low = render scale 0.6, coarser LOD, no post; Auto starts at Low and climbs only after two 4-s windows above 55 FPS (integrated GPU is the floor).

## W2 — sand

- **W2.1 Deformation technique = CPU-authoritative toroidal grid + dirty-rect upload** (not a GPU render target). The physics must read the ruts every 120 Hz step, so a GPU RT would need a readback. Measured on UHD 630 (`node tests/measure_deform_gpu.mjs`, `tests/sandVehicle.test.ts`):

  | Size (cell) | CPU grid: 8 stamps + slump + half-float pack / frame | GPU RT: 4 stamp passes | GPU RT: 64×64 sync readback |
  |---|---|---|---|
  | 512 (15.6 cm, 80 m) | **0.07 ms** | 0.34 ms | 0.91 ms (pipeline stall) |
  | 1024 (10.9 cm, 112 m) | **0.10 ms** | 0.11 ms | 1.61 ms |
  | 2048 (8.6 cm, 176 m) | **0.25 ms** | 0.12 ms | 6.40 ms |

  The GPU stamps are cheap but the readback stalls the pipeline (1–6 ms) and async PBO readback lags 1–3 frames (the wheel would sit in last frame's rut). The CPU grid is the single source of truth for physics and rendering; only changed texels are uploaded (`texSubImage2D`, RG16F; measured 0.1–0.3 ms, ~1 k texels/frame). Final cost while driving: ≈0.2–0.5 ms CPU, 1–16 MB GPU depending on preset (Low 512, Medium 1024, High 2048 via `quality.json`). The grid scrolls toroidally with the car (no copy when it recentres).
- **W2.2 Terrain shader** displaces vertices by the grid height and takes the normal from 4 texture taps; the second channel ("disturbed") darkens and kills ripples in the ruts. Edge of the window fades to 0 so there is no seam.
- **W2.3 Sink model = Bekker pressure–sinkage** z = (p/k)^(1/n), ground pressure from tyre pressure + carcass stiffness, k blended loose↔compact from the mask. Digging rate ∝ loose² × slip × low-speed term × pressure term; rolling out lifts the wheel. Rolling resistance = hard term + bulldozing √(z/D). Beached = dug > 0.28 m at low speed. All constants in `src/config/sand.json`, ASSUMPTION (tuned to plausible Wahiba behaviour: 40 psi spins and digs on a moderate loose slope, 15 psi climbs it).
- **W2.4 Grooves** are stamped per physics step as a capsule from the previous to the current contact (±0.62 r along the tyre), profile −d(1−u⁴), sand pushed into side berms (45 % of the volume, ASSUMPTION); slumping limits walls to the 33° angle of repose; slow wind fill erases old tracks.
- **W2.5 Spray** = instanced quads with analytic ballistic motion in the vertex shader (CPU only writes spawn records in a ring buffer) → cost is O(spawns). Budget per preset, emission fades out between 25–160 m from the camera.
- **W2.6 Spawn on slopes**: `VehicleSim.reset` aligns the body to the fitted ground plane (was: flat, dropped from above, which pivoted the car on steep dunes).

## W3 — vehicle

- **W3.1 Presets & sources** (also in `src/config/vehicles.json` → `sources`). Patrol-class: TB48DE 185 kW @ 4800 / 420 Nm @ 3600 (auto-data.net Y61 4.8, 245/251 hp), wheelbase 2970 mm (carexpert). Kerb mass set to **2500 kg** — the prompt says "~2.2 t" but published Y61 4.8 wagons weigh 2410–2640 kg, so the source wins (deviation logged). LC70-class: 1VD-FTV 151 kW @ 3400 / 430 Nm, manual ratios 4.529/2.464/1.490/1.000/0.881, kerb ~2200 kg (Toyota LC79 spec sheet). ASSUMPTION: Patrol 5AT ratios (RE5R05A family) and final drives, LC70 transfer 2.488 / final 4.3 / reverse 4.22.
- **W3.2 Auto by default on both** (the real LC79 is manual-only): easier for keyboard players; `M` switches to manual with clutch/limiter/engine braking.
- **W3.3 Driveline = implicit solve** of engine + driveshaft + wheels per 120 Hz step (A·Δω = b with the torque-converter and tyre Jacobians). The explicit converter was unstable at high ratios (wheelspin ran away to NaN). Converter: K-factor from the full-load curve at the stall rpm, torque ratio 1.9 at stall (ASSUMPTION), lock-up above 1.25× stall in 2nd+.
- **W3.4 Tyre pressure model** (ASSUMPTION): vertical stiffness ∝ psi + carcass term; patch length = area / (0.6 × width); sidewall bulge drawn from the static deflection. 8–40 psi.
- **W3.5 Turbo** = torque limit peak·(NA fraction + (1−NA)·boost), boost follows a first-order lag (ASSUMPTION time constants). Idle governor holds 1.05× idle.
- **W3.6 Thermal derate** (ASSUMPTION): coolant heats ∝ power fraction, cools ∝ airflow; power falls up to 35 % between 105–125 °C. Long full-load climbs in 38 °C air lose ~10 % after 2.5 min.
- **W3.7 Braked static anchor**: below 0.4 m/s a braked wheel is held by a spring-damper to its contact point (capped by μ·load), removing the regularised-tyre creep on slopes.
- **W3.8 TCU shift logic** uses the ground-speed-clamped turbine rpm and a 1.2 s minimum time in gear (wheelspin used to cause 1↔2 hunting).
- **W3.9 Bodies** are original procedural low-poly shapes (extruded side profile with arch cut-outs + boxes), not copies of any real model; no logos. ~2–4 k triangles each, 8 draw calls. LHD cockpit (Oman drives on the right).
- **W3.10 Cameras**: chase (mouse / right-stick orbit, eases back), bonnet and cockpit from the body layout; FOV widens with speed; impact shake toggle (V, or debug panel).

## W4 — audio

- **W4.1 Engine = firing-order pulse synthesis in an AudioWorklet**, not granular samples: the brief forbids copyrighted samples and wants firing-order awareness; pulses through bank formants give the I6/V8 character with ~5 % CPU. The DSP is pure TS so Vitest checks firing rate, bank unevenness, clicks and cost in Node.
- **W4.2 Firing orders** (ASSUMPTION): I6 1-5-3-6-2-4 (the common inline-6 order, Nissan TB48 included); V8 1-8-7-3-6-5-4-2 with odd/even banks (Toyota UR/VD family). Formant frequencies are by ear-free estimate (pipe lengths 1.5–2.5 m) — ASSUMPTION.
- **W4.3 Doppler is done in the synth** (pitch factor from radial velocities), because PannerNode no longer applies Doppler in current browsers. HF damping by a distance-driven low-pass (ASSUMPTION ≈3 kHz at 100 m).
- **W4.4 Reverb**: a generated sparse impulse (7 early reflections, short thin tail, send 0.12). Open desert has almost no reverberation; a long hall IR would sound like a cave.
- **W4.5 Autoplay**: AudioContext is created on the first pointer/key/touch; `?mute` keeps master at 0 (used by automated screenshots).
- **W4.6 CPU measurement** = OfflineAudioContext render of the full graph timed on the main thread (Chrome/Edge have no stable live audio-thread load API).

## W5 — graphics
- **W5.1 Own cascaded shadow maps** instead of three.js shadow maps: all terrain/props use custom ShaderMaterials, so the shadow lookup lives in the shared ATMO_GLSL; one depth atlas, bounding-sphere fit with texel snapping (stable edges), cascades updated every 1/2/4 frames to fit the UHD 630 budget.
- **W5.2 Terrain self-shadow stays baked** (W1 shadowBake); only objects use shadow maps. Casters are limited to ~160 m above a cascade slice.
- **W5.3 One post pass, no TAA**: shimmer + haze + lens dust + contrast + ACES in a single full-screen shader over a half-float target. No temporal accumulation, so no ghosting and nothing to tune for motion.
- **W5.4 Heat shimmer model**: strength = clamp((sun elevation − 8°)/30°), only beyond ~80 m; offset rejected if it would sample a nearer surface (no halo around the car). ASSUMPTION: visual estimate, not physical refraction.
- **W5.5 Haze** = exponential extinction (density 1.1e-4 /m, thicker near the horizon) towards a dust colour derived from the sky horizon, brighter towards the sun. ASSUMPTION: visual estimate of Sharqiya dust.
- **W5.6 Sand wisps** reuse the W1 crest wind-streak shader instead of a particle system (zero extra draw calls).
- **W5.7 High preset** = renderScale 0.85, finest terrain cell 0.625 m, 3 cascades at 2048: 25–31 FPS on the UHD 630 after two attempts; documented as a discrete-GPU preset instead of cutting its features further.

## W6 — gameplay

- **W6.1 Rope model**: one linear spring-damper per rope.
  - Stiffness: EA = MBS / elongation-at-MBS; k = EA / rest length.
  - Damping ζ is based on the effective two-body mass m_eff = mA·mB/(mA+mB). The rope is mass-aware: a heavy pair stretches it more, and stores more energy at the same closing speed.
  - The rope only pulls, never pushes. It breaks above MBS.
  - The force is applied at the hook points, so pulling off-centre yaws the car.
  - The maths lives in the import-free `ropeCore.ts`, shared by the game and the server.
- **W6.2 Rope catalogue** (ASSUMPTION, typical market figures):

  | Rope | Length | MBS | Elongation at MBS | ζ |
  |---|---|---|---|---|
  | Kinetic strap | 9 m | 78 kN | 20 % | 0.12 |
  | Tow rope | 6 m | 60 kN | 8 % | 0.35 |
  | Winch synthetic line | 28 m | 95 kN | 3.5 % | 0.4 |

  - Winch (≈5.4 t class): line speed 0.15 m/s with no load, falling linearly to 0 at a 53 kN stall.
  - Sand anchor: holds 70 kN, then drags at 45 kN.
- **W6.3 "Recoverable only by…" rule**: while `beached`, R (reset) is refused outside `?debug`. The only ways out are the five that have a mechanism in the simulation:
  - Lower the pressure (`[`).
  - Rock the car (throttle and reverse).
  - Dig: G, 4 s, lowers `dug` and removes sand under the belly in the deformation grid.
  - Strap tow from the partner car (T).
  - Winch to an anchor (H, then J/U).
  - Tests prove the car stays stuck without these and gets out with each one.
- **W6.4 Partner car**: an AI LC70 spawned 4 m behind, facing away, in 4L at 18 psi.
  - It drives straight away at a held 2.5 m/s (P-controller on throttle). A snatch therefore comes from slack plus speed.
  - It is a gameplay helper, not a path-finding AI.
- **W6.5 Parts are data**: `parts.json` ops (mul / add / set / setIfNull / mulCurve) applied to a deep-cloned vehicle spec. The presets are never touched.
  - Every number is an ASSUMPTION, sized to the published difference of each kind of part. Examples: balloon tyre width +30 %, turbo +30 % torque above 2000 rpm, crawler low range ×1.4.
  - The test writes the full effect table, and proves the effects with driving tests instead of only checking the numbers.
- **W6.6 Missions**: one JSON file. Gates and spawn points sit on real terrain near the spawn: the west and east dune faces from W2/W3, plus an interdune loop.
  - The convoy mission is timed checkpoints, a simplification: no AI convoy cars.
  - Rewards in credits; a gold time pays ×1.5.
- **W6.7 Multiplayer authority** (also written at the top of `server/server.mjs`):
  - **Server-authoritative**:
    - Room membership (max 8) and player ids.
    - Rope connections: who is tied to whom, which hooks, kind, rest length.
    - Rope tension and breaking, computed at every 20 Hz tick from the latest states, extrapolated by velocity.
    - The clock.
  - **Client-authoritative**: each player's own vehicle physics at 120 Hz (this is the client-side prediction), sent 20×/s.
  - Remote cars are shown 150 ms in the past using Hermite interpolation, with up to 0.5 s of dead-reckoning when packets are lost.
  - Each client applies the rope force to its own car with the shared rope maths and the server's rest length, and obeys the server's `broken` flag.
  - Chosen over a fully server-simulated physics model: the server would need the terrain, the sand grid and two physics simulations per player, and 2–8 players over a hobby link do not justify it.
  - Cost: under lag the two ends feel slightly different forces.
  - Every snapshot carries the full state, so packet loss only delays facts and never loses them.
- **W6.8 Save game**: localStorage key `wahiba.save.v1` holds credits, owned parts, builds per vehicle, livery, best times, finished missions and odometer.
  - Saved every 20 s, on a win, and on page close.
  - `?nosave` disables saving (automated tests).
  - Start credits: 3000.
- **W6.9 Photo mode** freezes the simulation, hides the HUD and keeps the orbit camera. Enter saves a PNG of the canvas, read back after the render so the WebGL buffer is valid.

## U1 — language and new cars (2026-11-18)

- **U1.1 Real model names, no logos.** The user asked for named real cars, so the menu uses their real names as descriptions (Toyota Camry, Land Cruiser, Nissan Patrol). The meshes are original approximations from public dimensions. There are no logos, badges or copied designs.
- **U1.2 No downloaded 3D models.** "Even from outside" was offered by the user. Not taken: free real-car models are almost never CC0 (the project rule), and downloads need approval. Detail comes from the procedural loft generator instead (bodies.json).
- **U1.3 Camry 2020 GCC V6** (sources: autodata1.com XV70 3.5 V6; motormatchup.com 2020 XLE V6; auto123.com 2020 XLE V6):
  - 3.5 2GR-FKS: 301 hp, 362 Nm @ 4700.
  - 8AT ratios 5.519 / 3.184 / 2.05 / 1.492 / 1.235 / 1.0 / 0.801 / 0.673.
  - Mass 1610 kg; wheelbase 2.825 m; 4885 × 1840 × 1445 mm.
  - ASSUMPTION: final drive 2.56 (sources disagree: 2.56 vs 3.46).
  - ASSUMPTION: front weight 61 %, cg 0.54 m.
  - ASSUMPTION: TCS slip 12 %, gain 4.
- **U1.4 Land Cruiser 300 GXR 2026 = 4.0 V6.** The user wrote "GXR4", read as the GCC 4.0 V6 (sources: toyota.iq 24MY LC300 spec sheet; drivearabia.com 2026 prices; one dubicars.com listing disagrees).
  - 1GR-FE: 271 hp (202 kW @ 5200), 385 Nm @ 4400.
  - 6AT ratios 3.333 / 1.96 / 1.353 / 1.0 / 0.728 / 0.588; final 3.909; low 2.618.
  - Mass 2480 kg; wheelbase 2.85 m.
  - Full-time 4WD (modes 4H/4L).
  - ASSUMPTION: no lockers on GXR.
- **U1.5 Patrol VTC** ("فتك") = Y61 Super Safari 4.8 (TB48DE): the existing `patrol` preset, relabelled; its physics are unchanged.
- **U1.6 FWD / modes / TCS are data**: `driveline.fwd`, `driveline.modes`, `driveline.tc` in vehicles.json. The controller refuses unavailable modes (message `ctl.noMode`), and the sim setter clamps them.
- **U1.7 Lock-up clutch fix**:
  - The lock-up state is held for 0.6 s and stays open while TCS cuts.
  - The slipping clutch switches to the implicit locked model when Irel·|Δω|/dt < capacity.
  - Before this, the explicit ±capacity torque flipped sign each step on light FWD wheels (wheel hop, 0–100 in 14 s). The 4x4 presets keep their results; all tests pass.
- **U1.8 Start screen is skipped for automation** (`navigator.webdriver` or `?play`) so smoke and measure scripts are unchanged. The browser default language is Arabic and Node defaults to English, so tests run in English.
- **U1.9 Digits**: Arabic strings use Western digits (0-9). Arabic-Indic digits mixed with Latin model codes (V6, GXR) rendered out of order in RTL.

## U2 — local Patrol VTC model (2026-11-18)

- **U2.1 Local-only exception to "original or CC0".** The user supplied a third-party BeamNG mod and chose "local only". The GLB and the mod never enter git (`public/local/*` ignored, README kept). Only the converter code (ours) is committed. Shots of it go to `tests/tmp`, not `docs/evidence`.
- **U2.2 Emblems/lettering dropped** by part name; the `NISSAN_LOG` material is dropped. The grille badge that is modelled into the grille itself stays (local copy only).
- **U2.3 DTS v26 notes**:
  - Details are 13 ints.
  - Quaternions are Quat16 (x, y, z, w)/32767 in the standard (non-conjugated) convention, checked on the tilted steering-wheel node.
  - Prim flags: 0x40000000 strip, 0x80000000 fan, 0x10000000 no material.
  - Skins use the second UV set.
- **U2.4 Axes**: game = (−bx, bz − oz, by − oy), with the origin at the hub midpoint (fw1l/rw1l). The mirror needs reversed winding (U2 bug).
- **U2.5 Skin bake** = lerp(baseColorMap, R·p1 + G·p2 + B·p3 (normalised), clamp(R+G+B)), BeamNG's palette rule as understood. ASSUMPTION: exact BeamNG blend.
- **U2.6 Decimation**:
  - Paint 0.55, chrome/black 0.4, interior 0.22, gauges 1.0; meshoptimizer error 1 %.
  - The model adds ~256 k triangles. Low stays at 64 FPS on the UHD 630, so there is no LOD yet.
- **U2.7 Procedural wheels kept** under the model: they carry the sim's spin, steer and suspension travel.

## U3 — shareable zip (2026-11-18)

- **U3.1 Zip + PowerShell server**, chosen by the user over a hosted link. A raw `index.html` cannot run from `file://` (ES modules, `fetch` of terrain, AudioWorklet need http). PowerShell `TcpListener` needs no admin rights (an `HttpListener` URL reservation might).
- **U3.2 Bound to 127.0.0.1 only**, with no LAN exposure. The port starts at 8080 and the next free one is taken.
- **U3.3 The shared build never contains `public/local`.** It is deleted after the build, a `.glb` check stops the script, and Vite mode `share` disables the model probe.

## U4 — settings + phones/tablets (2026-11-19)

- Settings are per browser (localStorage), separate from the save game. URL parameters override them for automation.
- FPS limit skips rAF callbacks with a phase-keeping limiter (1 ms tolerance), instead of setTimeout pacing. It stays smooth on 60/120/144 Hz displays.
- Resolution = render scale × min(devicePixelRatio, maxDpr). maxDpr is 1.5 on mobile, which keeps phones from rendering at 3× DPR.
- Mobile defaults are Low + 30 FPS cap. ASSUMPTION: phone GPUs are around or below the UHD 630 floor, and 30 FPS saves battery and heat.
- Touch controls are DOM buttons over the canvas, using pointer events (multi-touch). They feed the same Input class as the keyboard. Auto shows them on a coarse pointer / iPadOS, or after the first touch.
- No new "phone" quality preset yet: we wait for a real-device measurement before adding one.
- `npm run dev` still listens on 127.0.0.1 only. `npm run dev:lan` opens the dev server to the local network for phone testing.

## U5 — Patrol only, drift setup, Ultra / Legendary (2026-11-19)

- **U5.1 Only the Patrol VTC remains** (user request). `VEHICLES` is built from `vehicles.json`, so a removed key in an old save or URL falls back to the first car instead of crashing.
- **U5.2 Drift setup = the common game-tuning recipe** (CarX / Forza / GTPlanet guides): locked rear diff, large steering angle, rear roll stiffness above the front so the rear lets go first, less rear grip than front, strong handbrake. Values were chosen by a scripted sweep (PROGRESS U5), not by real Y61 drift-build data, which we did not find. ASSUMPTION: steer 48° / speedReduce 0.2, anti-roll F 18000 / R 32000, rear spring 58000, rearGrip 0.95, handbrake 6500 N·m.
- **U5.3 Start in 4H + rear locker, not 2H.** 2H from standstill at the soft dune spawn dug in to 60 cm in the browser; 4H reached 45 km/h. The start hint tells the player to press 1 (2H) for drifting on hard ground.
- **U5.4 Drift assist on by default**, with an Off switch. Keyboard players cannot feather a binary W key or counter-steer fast enough. Without assist, every scripted handbrake entry spun with both setups. The assist adds counter-steer (slip angle + 0.2 s × slip rate, scaled by the steering lock) and cuts throttle linearly from 35° to 50° slip (min 25 %).
- **U5.5 Rear tyre grip is a separate multiplier (`tyre.rearGrip`)** applied to the rear friction coefficient, so the sand and tyre model stay unchanged.
- **U5.6 Ultra / Legendary are manual-only.** Auto stays on Low ↔ Medium ↔ High, because Auto must never pick a preset that drops this machine below 30 FPS. Legendary supersamples (render scale 1.5 × DPR up to 3).
- **U5.7 Shadow map size is clamped** so cascades × size fit `MAX_TEXTURE_SIZE` (it halves down to 256). Legendary 4096 × 3 cascades would exceed 8192-limit GPUs.
- **U5.8 Cross-axle test pit 1.2 m → 0.4 m.** It was sized for the leaf-sprung LC70. The taller Patrol with a stiff rear bar rolls into a 1.2 m hole, so the test now checks the locker, not a rollover.

## U6 — Android APK (2026-11-21)

- **U6.1 Capacitor, not a TWA / Bubblewrap.** A TWA needs the game hosted on a public HTTPS site; Capacitor packs the files inside the APK, so it is one offline file and free. The game code is unchanged (the WebView serves it from `https://localhost/`).
- **U6.2 The Android SDK + JDK are build-time tools only**, like Node. Players install nothing but the APK, so the "no native installs" rule for running the game still holds.
- **U6.3 Debug-signed APK.** Enough for sideloading to our own and friends' phones. A Play Store release would need a release keystore (not set up).
- **U6.4 Landscape only (sensorLandscape)**, fullscreen, screen kept on: it is a driving game and the touch layout (U4) is designed for landscape.
- **U6.5 Cleartext allowed** so the APK can reach `npm run server` on the LAN (`ws://<PC IP>:8787`) from the `https://localhost` WebView origin.

## U7 — sound, controls, HUD, personal APK (2026-11-21)

- **U7.1 "Tarab" exhaust = tuned-exhaust behaviour** of Gulf hajwala cars: burble with crackles and bangs on lift-off, bangs on the rev limiter, raspier straight-pipe tone. Default on, with a Stock switch. ASSUMPTION: all values (burble 1.2 s, crackle 0.32 / bang 0.07 per firing, limiter bang 0.4, rasp 0.6, boom 0.45) are set by numbers, not by ear.
- **U7.2 Rev in place = handbrake (or brake) + gas at a standstill → neutral.** Otherwise the automatic holds the engine near the converter stall speed (2300 rpm), so the limiter can never be reached while parked.
- **U7.3 "Arrows instead of gear" read as arrow steering buttons replacing the round stick** (the stick looks like a gear knob). The stick stays as a setting.
- **U7.4 Personal APK with the third-party model.** U2.1 kept the model local only. The user asked for the Nissan body in every case, so an opt-in build (`npm run apk:personal`) packs it for the user's own phone. The default APK and the zip still never contain it, and the personal APK must not be shared.

## U8 — Jeep + Land Cruiser local models (2026-11-22)

- **U8.1 Local only, like the Patrol model.** Both models are third-party (user-owned), so they live in git-ignored `public/local/` and their presets carry `localOnly: true`: hidden in the share zip and the normal APK, packed only by `npm run apk:personal`.
- **U8.2 Generic importer instead of per-car code.** One Node importer + JSON recipe per car, so more cars need only a recipe.
- **U8.3 ASSUMPTIONs:** Jeep mass 1950 kg and final drive 3.45; LC100 track 1.74 m and tyre radius 0.44 m follow the model rather than a spec sheet; LC100 engine uses the GCC 4.7 non-VVT-i figures (175 kW / 434 Nm).
- **U8.4 Evidence kept as small JPGs** (`docs/evidence/u8_*_front.jpg`) so the public repo carries little of the third-party look.
- **U8.5 New devDeps**: `@gltf-transform/core|functions|extensions@4`, `assimpjs` (build tools only, not shipped).

## U11 — maps, spawns, GT3, physics, sound, cameras (2026-12-09)

1. **Hand-made maps are procedural code, not imported scenes.** They stay original (legal rule), are tiny on disk, and give exact physics = visuals. The real Wahiba desert stays the default map; a map change reloads the page (the world is built at boot), keeping the car and the lobby tab.
2. **Surface grip and looseness per kind** (`maps.json` `surfaces`). ASSUMPTION: grip asphalt 1.0, shoulder 0.97, concrete 0.95, pavers 0.93, paint 0.9, kerb 0.88, grass 0.55; loose surfaces keep high grip but sink through the sand model: dirt 0.9 (loose 0.22), gravel 0.85 (loose 0.62), sand 0.9 (loose 0.7). Grip multiplies the tyre's own μ; values from typical published friction ratios, not measured.
3. **No sand deformation on the hand-made maps**: the deformation uniforms go to a stub. Ruts in gravel still affect the physics but are not drawn (acceptable: gravel traps are short).
4. **Missions are Wahiba-only**: their gates and targets are real-desert coordinates. Off-Wahiba the menu shows a note instead of starting a broken mission.
5. **Spawns are measured, not guessed** (`tests/maps.test.ts`). The Wahiba camp spawn moved from (1650, −2350, 200°) to (1930, −2300, 150°), because the old one was on a 15° loose slope; `world.json` follows.
6. **Circuit/highway/city dimensions** (lane 3.65 m, shoulder 3 m, track 14 m wide, kerb 1.3 m, gravel 26 m, city lane 3.5 m, kerb height 0.15 m) are typical published road/track standards. ASSUMPTION, not taken from a specific real place.
7. **BMW M4 GT3 figures** (590 hp, 700 Nm, 7500 rpm limiter, 1300 kg, sequential 6-speed, LSD preload/ramps, aero coefficients, ABS/TC thresholds) are public-source estimates for the GT3 class. ASSUMPTION (BoP changes them race to race). Model logos masked; local only, never shared.
8. **Brake implicit viscous core**: below the lock-up speed the brake torque is solved implicitly (no chatter at 120 Hz) instead of explicit Coulomb friction. A numerical choice, not a real-world figure.
9. **Engine voices are synthesised, not sampled.** The user asked for real sounds and free sound sites, but downloaded recordings would break the CC0/legal rule unless each is CC0. They also could not be judged by ear overnight. Each car instead gets voice parameters from its real engine layout (cylinders, firing order, bore/stroke feel). If the user later supplies CC0 recordings, the sample path in `audio.json` can take them.
10. **Chase camera collision** uses the physics obstacle circles and the ground height. It is cheap: one spatial query and 12 probes per frame. The camera pulls in at once and eases back out (1.5/s), so it does not pump. ASSUMPTION: `camera.json` values are tuned by feel.
11. **Sketchfab models are downloaded only**, as the user asked, and stay outside git. Several are CC BY-NC (no commercial use). All are fan models of real cars, so logos must be masked before any import.

## U14 — drift classes from the user's Forza sim-cade spec (2026-12-11)

1. **Spec values applied per class, drift mode only.** Normal driving, missions and the W3 metrics are unchanged. Class mapping (`drift.json` `classOf`): GT3 and the 14 imported road/sports cars = sedan; Patrol, Patrol Y61, LC100, LC200, LX 600, G 63 = full-size; Jeep, GMC = mid-size; LC76, F-150 Raptor = pickup.
2. **Spec counter-steer factor mapped to the assist gain as factor / 0.45** (ASSUMPTION: the spec gives no units; 0.45 is its mid value, so the U5 gain 1.0 stays the centre).
3. **Slide grip acts on the lateral share of the slip only** (`sy²/s²`). A full combined-slip tail also cut the drive force of the spinning welded rear, and every 4x4 stalled sideways (hold time halved).
4. **Yaw damping = spec value × 6, gated by body slip 25–45°** (ASSUMPTION, calibrated by a sweep in `tests/drift.test.ts`). The spec number as-is (0.32–0.48) could not stop over-rotation once slide grip was on (angle 70°, car slowed). An ungated damper ×3 or more killed the entry (0 s drift).
5. **Not applied:** the spec's mass, wheelbase, track, CG height, weight bias and torque rows (the cars keep their real or measured figures). The partial 80–95 % diff lock is also left out: the drift kit keeps the welded rear that U12 tested.

## U13 — 18 imported cars, Drift Park (2026-12-11)

1. **Third-party models stay local.** The 15 Sketchfab cars carry CC BY, CC BY-NC or CC BY-NC-SA licences (author and licence per car in `Sketchfab_Cars/README.md`). The Lexus LC 500 and S14 look like game-ripped assets (CSR2 / Forza material names). The drift-track scene has no licence file. So: git-ignored `public/local`, `localOnly` presets and a `localOnly` map, which share builds and the normal APK never include. Only the personal APK (own phone) bundles them.
2. **Spec sources**: maker figures as quoted in each preset's `sources`. ASSUMPTION per car: suspension rates (scaled by mass from the GT3/LC200 bases), tyre friction (road 0.98–1.3), inertias, brakes, aero, the torque-curve shape (a turbo plateau or an NA rise to the peak, falling to rated power at the redline), and gear spacing (geometric, with top gear sized so the quoted top speed lands at about the redline). Road cars run a softer rear bar (0.55× front). The S14 build (LS V8 about 500 hp, sequential, welded diff, 58° lock, 1250 kg) is a guess from the model, not a known car.
3. **Engine layouts not in the families** (V12, V10, flat-6, flat-plane V8) override `cylinders` / `firingOrder` / `bankOf` in the car's voice, with banks alternating. ASSUMPTION: these are the textbook firing orders, not judged by ear.
4. **Drift assist unwind = 1.0**: the player's inward steer fades out over the same angle ramp as the throttle (35° to 50°). This is how a drifter unwinds. It fixed the kit over-rotating high-torque RWD road cars without touching the kit or the existing cars' results (the kit/stock drift-time ratio over all cars went from 1.43 to 1.80). Tried and rejected: a lower throttle floor (0 to 0.25) and a stronger stock TC, which did not help.
5. **Drift Park physics from mesh names**: the scene has no collision data. Rasterising the named surface meshes (priority order in `maps.json`), and using the bottom edges of wall meshes as circle chains, needs no hand-made collision. It is pure TypeScript, so Node can test it. The square `bounds` (200 m) is only a backstop: the tree-wall circles are the real edge.

## U12 — drift mode, voices, lobby, camera, audio lifecycle, breakables (2026-12-10)

1. **Drift kit values** (`drift.json` `kit`): steering lock at least 50°, speed reduction at most 0.18, welded rear diff, TC off, rear anti-roll ×1.5, handbrake at least 6000 Nm. ASSUMPTION: a typical street drift build, not a measured car. Harder (lower-grip) rear tyres were tried and removed: they cut the held drift time on every 4x4 in `tests/drift.test.ts`.
2. **Drift economy**: 0.04 credits per point; a combo is lost on an impact above severity 0.04. ASSUMPTION, set by feel. Drift points pay only in drift mode, so the mission economy is unchanged.
3. **Voice parameters** (`muffleHz`, `pipeMs`/`pipeFb`, `lope`, `turboGain` per car in `audio.json`) are chosen to separate the cars by character (quiet luxury V8, open race pipe, lumpy old V8, big single turbo). ASSUMPTION: not measured from real recordings and not judged by ear. The proof is a feature-distance test, not listening.
4. **Audio lifecycle**: suspend in the background (page hidden, Capacitor pause, phone blur). Rebuild the AudioContext on `devicechange`, on a clock stalled over 1.2 s, or on a closed context. Some Android WebViews stop Web Audio when the output route changes, and a fresh context is the only reliable fix there. Not tested on a real phone (unverified).
5. **Breakable thresholds**: lamp 4 m/s (14 km/h), traffic light 3.5 m/s closing speed. Masses 180 / 110 kg take their share of momentum (inelastic). ASSUMPTION: set for play; real breakaway posts shear at about 30–40 km/h. The highway median lamps stay solid (behind the median barrier) and the circuit has breakables only in the paddock.
6. **Breakables are instanced per shape** (4 draws in the city, about 80 k triangles), with no per-chunk culling. That is cheaper in draw calls than splitting them, and small next to the frame (about 1 M triangles).
7. **Custom paint on baked-skin models**: the texture is multiplied per channel by new paint / baked paint (linear space, capped at 4×). This keeps the shading and detail. It runs only when the player picked a paint, so default looks are unchanged.
8. **The lobby is hidden, not removed**, after Start, so the back button can show it again without a reload. A map change still reloads.

## U10 — smoothness, LC200 + GMC, lobby (2026-11-23)

1. Interpolation instead of a variable physics step: physics stays deterministic at 120 Hz, and only the drawn pose is blended. The audio and HUD still read the true state.
2. Static village cells are 1.5 km. 600 m cells cut more triangles, but the draw calls rose to 310; 1.5 km gave 10 ms vs 14.6 ms on Low.
3. `buildingRange` per preset (Low 1200, Medium 2000, High 3200, Ultra 5000, Legendary 12000, RAGE 9 20000 m). ASSUMPTION: villages beyond 1.2 km are hidden by haze/terrain on Low anyway.
4. LC200 specs (4.6 V8 petrol: 227 kW, 439 Nm, 6AT, 2650 kg) and GMC Typhoon specs (4.3 turbo V6: 280 hp, 474 Nm, 4-speed, 1730 kg) are public-source estimates. The turbo lag/spool values are ASSUMPTIONs. Wheelbase, track and tyre radius are measured from the models.
5. Lobby images are optional files under `src/ui/lobby`, read through `import.meta.glob`. A missing file means a CSS fallback, with no network request and no 404 (the smoke test fails on console errors).

## U9 — fence, lobby, suspension + damage, RAGE 9, village, LC76 (2026-11-23)

- **U9.1 Fence 60 m inside the DEM edge** with invisible `bounds` walls in the physics; the visible map beyond it is synthetic dunes (not real data), only scenery.
- **U9.2 Damage is arcade-realistic, not crash-sim**: penalty contacts + zone damage + vertex dents, no soft-body. ASSUMPTION: all `damage.json` values are tuned by feel against three anchors (10 km/h bump = 0, 50 km/h wall ≈ 70 % front and −40 % power, 1.5 m belly drop = small underbody damage).
- **U9.3 Suspension retune**: ASSUMPTION: anti-roll, spring and damper values (and the digressive knee 0.35 m/s, high-speed fraction 0.45) are chosen for visible body roll and calm landings, not taken from spec sheets.
- **U9.4 Dust build-up rate** `dt·(min(1,v/20)·0.004 + spin·0.006)`: ASSUMPTION, set so a few minutes of dune driving gives a clearly dusty car.
- **U9.5 "Replace the village"**: the user's pack has buildings only (no terrain/map), so only the buildings changed; placement still follows the OSM buildings, roads and camps. Asset provenance: the user's own pack (README_AR.txt in `src/world/village/`), committed with the game.
- **U9.6 Cars**: the LC76 GLB is used (local only, like U8). Its wheelbase/track/length come from the model, which is shorter than the real 3180 mm pickup (ASSUMPTION in the preset). Not imported: LC200 (broken scale and layout) and GMC Typhoon (heavy game rip, 99 materials). Both stay in `Assets/cars` for later.
- **U9.7 RAGE 9** is manual-only and never chosen by Auto: 1.3 FPS on the UHD 630 (floor GPU), so it only makes sense on a strong discrete GPU (unverified there).
- **U9.8 Lobby "Multiplayer"** reloads with `?mp&server=…` instead of connecting live, so the existing MP start path stays the single code path.

## Autonomous decisions (overnight run, no user available)

1. Tool versions: Three.js 0.170, Vite 8, TypeScript 7, Vitest 5 (installed today's stable versions).
2. Browser tests drive the installed **Edge** through `puppeteer-core` (no browser download). FPS numbers come from a real (non-headless) Edge window on the UHD 630.
3. Spawn point: interdune corridor at x 1650, z −2350 (south of Al Mintarib, near a track).
4. Default time of day 16:24 (golden-hour-ish, Nov sun); change with `?tod=12.3`.
5. Patrol mass 2500 kg instead of the prompt's ~2.2 t (sources say 2410–2640 kg).
6. Both vehicles default to automatic (the real LC79 is manual-only).
7. Audio is judged by tests/spectra only (no one to listen overnight); demo WAVs saved for the morning.
8. High preset left below 30 FPS on this GPU (W5.7) instead of removing its effects; Low/Medium carry the 30+ FPS target.
9. Multiplayer authority split (W6.7): clients own their own physics, the server owns ropes, membership and the clock.
10. Convoy mission done as timed checkpoints instead of AI convoy cars (W6.6).
11. Part prices, rope ratings and part effects are estimates (W6.2, W6.5), marked ASSUMPTION.
12. The R reset is disabled while beached (debug excepted), so recovery is required, as the W6 brief says.

### U14b — counterMix (drift assist)
- Player + assist counter-steer are no longer summed when they agree: `steer = sum + (sign·max(|player|,|assist|) − sum)·counterMix`, counterMix = 1. Chosen from the keyboard-player test (hold +14%, fewer pendulum snaps on light RWD cars). Opposite-sign inputs (player steering into the slide) still add, with master's `unwind` fade past the max angle.
