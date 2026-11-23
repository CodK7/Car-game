# AI image prompts: lobby art (U10)

The lobby works without any images: every card has a CSS gradient, and the map card draws its own contour lines.
Generated images make it richer. For each image:

1. Generate it with the prompt below (Midjourney, DALL·E, Ideogram, Flux, Leonardo, etc.).
2. Save it as **`src/ui/lobby/<file name>`** using the exact name given. `.webp`, `.jpg` and `.png` all work; `.webp` around 200–400 KB is best.
3. Run `npm run dev`. The lobby picks the file up automatically through `import.meta.glob`. No code change is needed, and a missing file never causes a 404.

Rules for every image:
- No logos, brand names, licence plates or readable text.
- No real car models. Use generic, unbranded 4x4s.
- Keep the left and right edges calm. The UI text sits on the bottom-start side of the cards.
- Palette: the "Wahiba dusk" identity. Warm sand (#e9b872), ember orange (#ff7b35), deep night violet (#120f1a), soft dust haze.

---

## 1. `mode_free.webp` — Free roam card (wide, 3:1, e.g. 1536×512)

```
Cinematic wide panoramic photo of the Wahiba Sands (Sharqiya Sands) desert in Oman at golden hour, endless tall orange
linear dunes with sharp knife-edge crests and soft wind ripples, one small generic unbranded white 4x4 SUV far away
cresting a dune and throwing a long plume of sand dust lit by the low sun, long violet shadows in the dune valleys,
warm haze on the horizon, a few dark ghaf trees in an interdune corridor, vast sense of freedom and scale, shot on a
35mm lens, photorealistic, high dynamic range, no text, no logos, no license plates, calm empty space on the left
and right edges, 3:1 aspect ratio
```

## 2. `mode_missions.webp` — Missions / challenges card (wide, 3:1)

```
Dramatic low-angle action photo in the Omani sand desert at sunset, a generic unbranded off-road 4x4 with chunky
aired-down tyres climbing a very steep dune face, sand exploding from the rear wheels in a bright backlit spray,
a row of orange flag poles marking a course along the dune ridge, a recovery strap and a shovel lying in the sand in
the foreground, ember orange and deep violet colour grade, motion blur on the flying sand, competitive and intense
mood, photorealistic, no text, no logos, no license plates, no people faces, 3:1 aspect ratio
```

## 3. `mode_mp.webp` — Multiplayer card (wide, 3:1)

```
Twilight photo of a desert gathering in the Wahiba Sands, Oman: three different generic unbranded 4x4 vehicles parked
in a loose circle on a flat sand floor between dunes, headlights on, a small campfire in the middle with sparks rising,
a traditional Omani goat-hair tent and a red majlis carpet nearby, silhouettes of friends standing by the cars (no
visible faces), the last orange glow of sunset behind the dune crest and the first stars in a deep violet sky,
warm friendly mood, photorealistic, cinematic, no text, no logos, no license plates, 3:1 aspect ratio
```

## 4. `map.webp` — World map card (about 3:2, e.g. 1536×1060)

```
Top-down stylised game map of a 20 km by 20 km sand sea, the Wahiba Sands in Oman: long parallel north–south linear
dunes drawn as soft hand-painted orange and sand ridges with gentle shading, narrow pale interdune corridors between
them, a small village cluster at the bottom-left with a few tiny flat-roofed mud houses and one road leading to it,
thin dashed tracks crossing the dunes, a subtle topographic contour-line overlay, a faint compass rose in a corner
drawn only as lines (no letters), warm muted desert palette with deep violet vignette at the edges, clean modern
video-game map art, no text, no labels, no logos, 3:2 aspect ratio
```

The game draws the pin and the caption ("Al Mintarib", "20 km × 20 km") on top of the map, so the image must stay
free of text.

---

## Optional extra images (not wired yet, prompts kept for later)

### Loading screen background — `bg_loading.webp` (16:9, 1920×1080)

```
Ultra-wide cinematic dusk landscape of the Wahiba Sands, Oman: layered silhouettes of giant dunes fading into haze,
a huge low sun just above the horizon, fine sand blowing off the crests like smoke, deep violet sky gradient to ember
orange at the horizon, minimal and atmospheric, large calm empty area in the centre for a title, photorealistic,
no text, no logos, 16:9
```

### App icon — `icon_1024.png` (1:1)

```
Minimal flat app icon, rounded square, warm ember-orange to sand gradient background, a single bold stylised dune
curve in deep night violet across the lower half with a small white sun circle above it, one thin cream line echoing
the dune crest, clean geometric vector style, high contrast, no text, no letters, no logos, centred, 1:1
```
