# public/local (git-ignored)

Imported body models that you own a copy of but that are **not** original or CC0. They stay on this machine
only: everything in this folder except this README is ignored by git and must not be committed or published.

| File | Used by | Made with |
|---|---|---|
| `patrol_vtc.glb` | `bodies.json` → `patrol.model` | `Tools/Models/convert.py` from the BeamNG mod "Patrol Y61" by kn0z (config `4800VTC (A).pc`) |
| `jeep_jl.glb` | `bodies.json` → `jeep.model` | `Tools/Models/import_glb.mjs` + `recipes/jeep_jl.json` from the Sketchfab GLB "Jeep Wrangler Sport S 2025 (1941 edition)" (user-owned) |
| `lc100.glb` | `bodies.json` → `lc100.model` | `Tools/Models/fbx2glb.mjs` then `import_glb.mjs` + `recipes/lc100.json` from the FBX "Toyota Land Cruiser 2006" (user-owned) |
| `lc76.glb` | `bodies.json` → `lc76.model` | `import_glb.mjs` + `recipes/lc76.json` from the GLB "Toyota Land Cruiser 2016 (76)" in `Assets/cars/lc76_2016` (user-owned) |
| `lc200.glb` | `bodies.json` → `lc200.model` | `import_glb.mjs` + `recipes/lc200.json` from `Assets/cars/lc200_2017` (user-owned) |
| `gmc_typhoon.glb` | `bodies.json` → `gmc.model` | `import_glb.mjs` + `recipes/gmc_typhoon.json` from `Assets/cars/gmc_typhoon_1992/source` (user-owned) |

If a file is missing the game silently uses the procedural body.

Rebuild (needs Python via uv and Node):

```bash
uv run --no-project --with numpy --with pillow python Tools/Models/convert.py <mod>/vehicles/kn0z_y61 "<mod>/vehicles/kn0z_y61/4800VTC (A).pc" public/local/patrol_vtc.glb
```

Jeep and Land Cruiser (Node only; the FBX texture folder must sit next to the converted GLB):

```bash
node Tools/Models/import_glb.mjs Tools/Models/recipes/jeep_jl.json <jeep>/Jeep_Wrangler_SportS_2025_1941_Sketchfab.glb public/local/jeep_jl.glb
node Tools/Models/fbx2glb.mjs "<lc>/Toyota Land Cruiser  2006.fbx" <work>/lc_raw.glb
node Tools/Models/import_glb.mjs Tools/Models/recipes/lc100.json <work>/lc_raw.glb public/local/lc100.glb
node Tools/Models/import_glb.mjs Tools/Models/recipes/lc76.json Assets/cars/lc76_2016/toyota_land_cruiser_2016__76.glb public/local/lc76.glb
node Tools/Models/import_glb.mjs Tools/Models/recipes/lc200.json Assets/cars/lc200_2017/toyota_land_cruiser_j200_2017.glb public/local/lc200.glb
node Tools/Models/import_glb.mjs Tools/Models/recipes/gmc_typhoon.json Assets/cars/gmc_typhoon_1992/source/GMC_Typhoon_1992_FH6_Sketchfab.glb public/local/gmc_typhoon.glb
```

`node Tools/Models/inspect_glb.mjs <file.glb> [filter]` lists meshes and materials when writing a recipe.
