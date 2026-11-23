# برومت لوجو "تطعيس رمال الشرقية"

انسخ كل اللي تحت خط "PROMPT" وحطه في أي AI (Claude أو ChatGPT أو غيرهم). بيطلع لك ملف HTML واحد فيه نظام لوجو كامل.
البرومت بالإنجليزي لأن نتائجه أدق. النسخة اللي أنا طبقتها موجودة في `docs/logo/logo.html`.

---

## PROMPT

You are a senior brand designer and SVG artist. Build a **complete, award-level logo system** for a video game, delivered as **one self-contained HTML file** (inline SVG + CSS + a little vanilla JS, no images, no frameworks). The result must make someone say "wow" on first sight: cinematic, crafted, specific to this game, never generic clip-art.

### 1. The game (brand context)
- Name (Arabic, primary): **تطعيس** — Gulf Arabic for *dune bashing* (driving 4x4s up and over sand dunes).
- Full title: **تطعيس رمال الشرقية** / **WAHIBA SANDS OFF-ROAD**.
- Setting: Ramlat Al Wahiba (Sharqiya Sands), Sultanate of Oman, at real 1:1 scale. Long north–south linear dunes, red-gold sand, Bedouin camps, golden-hour sunsets.
- Feeling: freedom, power, heat, sand spray, a 4x4 cresting a dune with the sun behind it. Proud Gulf/Omani identity, premium rally spirit.

### 2. Style direction: "Desert Rally Emblem at Golden Hour"
- A **circular rally-badge emblem** with a polished gold metal rim, a dark band carrying curved text, and inside it a **backlit sunset scene**.
- Lighting is the hero: the sun sits low **behind** the scene, so dunes and car read as **dark silhouettes with glowing gold rim light** on every crest and on the car outline.
- Layered depth (far to near): deep indigo night sky with a few stars, a huge soft sun with a wide glow, three dune layers getting darker and redder toward the viewer (hazy rose, rust, almost-black maroon).
- Dunes must look like **Wahiba linear dunes**: long ridges with a sharp crest, a gentle windward slope and a steep slip face; add faint sand-ripple lines parallel to the front crest.
- On the front dune, a **generic boxy 4x4** climbs toward the crest at about 19°, front slightly light, rear wheel throwing a **fan-shaped sand spray** (many small particles plus a few soft blurred dust clouds) back and up. Headlights cast a faint beam.
- The car is **original**: boxy body, roof rack, light bar, snorkel, bull bar, rear spare wheel. No real brand logos, grilles or recognisable model shapes. Its windows are **cut out** so the sun shows through.
- Omani touch: an **8-point star (khatim)** as separators and ornaments. No national emblems or khanjar, so it never looks official.

### 3. Palette (use these hex values)
| Role | Hex |
|---|---|
| Night sky top | `#140a29` |
| Dusk violet | `#3b1844` |
| Ember red | `#9c3329` |
| Sunset orange | `#ee7a35` |
| Horizon gold | `#ffc76c` |
| Sun core | `#fffaf0` |
| Far dunes | `#d4724f` |
| Mid dunes | `#8a3628` → `#4a1719` |
| Front dune / silhouette | `#34121a` → `#0e050a`, car `#140810` |
| Rim light | `#ffd27a` → `#ff9a45` |
| Gold metal (rim + text) | `#fbe3a4`, `#c9893a`, `#f6d488`, `#9a5522` |
| Ink (light text) | `#f3e2c0` |

### 4. Typography (Google Fonts)
- Arabic wordmark **تطعيس**: *Reem Kufi* 700 (geometric Kufi). Very large, gold gradient (light gold top → orange → burnt orange), soft drop shadow. **Never letter-space Arabic** (it breaks the joins).
- Latin: *Big Shoulders Display* 800–900, wide tracking, uppercase: **WAHIBA SANDS**, sub-line **OFF-ROAD · DUNE BASHING**.
- Ring text: top arc **RAMLAT AL WAHIBA** (Latin), bottom arc **رمال آل وهيبة • سلطنة عُمان** (Arabic), with 8-point stars at 9 and 3 o'clock.
- Between the Arabic wordmark and the Latin name: a **tyre-tread divider** (two rows of chevrons pointing toward a central 8-point star).

### 5. Deliverables inside the HTML page
1. **Primary lockup**: emblem on top, wordmark block below. Large hero on the page.
2. **Horizontal lockup**: emblem on the left, wordmark on the right (for headers and banners).
3. **App icon**: rounded square (iOS/Android style) with only the scene (sky, sun, dunes, car, spray), shown at 192, 96 and 48 px to prove it reads when small.
4. **Light-background version**: wordmark recoloured dark so it works on sand-coloured paper.
5. **Duotone / one-colour version**: the same art through an SVG duotone filter (dark maroon + sand).
6. A **palette** row with swatches and hex values, and a **type specimen**.
7. A **Download SVG** button under every variant (serialise the inline SVG to a Blob).

### 6. Motion (subtle, premium, never cheesy)
- Sun glow breathes slowly (opacity, ~6 s).
- Stars twinkle.
- Sand-spray particles puff and drift gently; dust clouds float.
- Everything off under `prefers-reduced-motion`.

### 7. Technical rules
- One `.html` file, opens by double-click, works offline except the Google Fonts link.
- All art is **vector SVG** written by hand (paths, gradients, filters); build repeated parts (stars, particles, ripples, tread) with a seeded random generator in JS so the output is the same every load.
- Each variant SVG carries its own `<defs>` with unique id prefixes, so it is valid on its own when downloaded.
- Page: dark warm background (`#0f0a12`) with a faint grain (SVG `feTurbulence` as a data URI) and a soft orange glow behind the hero. Responsive: one column on phones, no horizontal scroll. Short Arabic labels on the page, direction-safe.

### 8. Quality bar (check before you finish)
- At 48 px the icon still reads as "car on a dune at sunset".
- Silhouettes are clean; rim light follows the car outline and the dune crests.
- No real brand logos, no stock clip-art shapes, no generic "swoosh" logos.
- Arabic renders joined and correct; Latin tracking is even and centred.
- The palette feels like a real Wahiba sunset: warm, deep, not neon.
