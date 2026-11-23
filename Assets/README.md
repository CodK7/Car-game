# Assets (git-ignored, local only)

Source files the user added. They are third-party (user-owned) and must never be committed or shared. Only this README is tracked.

| Folder | What | Used? |
|---|---|---|
| `cars/jeep_wrangler_2025/` | Sketchfab GLB + textures | yes → `public/local/jeep_jl.glb` (`Tools/Models/recipes/jeep_jl.json`) |
| `cars/lc100_2006/` | FBX + textures | yes → `public/local/lc100.glb` (`recipes/lc100.json`) |
| `cars/lc76_2016/` | GLB "Toyota Land Cruiser 2016 (76)" (a 70-series single-cab pickup) | yes → `public/local/lc76.glb` (`recipes/lc76.json`) |
| `cars/lc200_2017/` | GLB "Toyota Land Cruiser J200 2017" | no: broken scale/layout (1694 meshes, mixed units) |
| `cars/gmc_typhoon_1992/` | game-rip model (99 materials, 508 meshes) | no: too heavy to clean up for now |
| `reference/` | screenshots of the map edge the user sent (U9 fence/edge work) | reference only |

Rebuild a car: `node Tools/Models/import_glb.mjs Tools/Models/recipes/<car>.json <source.glb> public/local/<car>.glb`
(see `public/local/README.md`).
