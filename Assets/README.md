# Assets (git-ignored, local only)

Source files the user added. They are third-party (user-owned) and must never be committed or shared. Only this README is tracked.

| Folder | What | Used? |
|---|---|---|
| `cars/jeep_wrangler_2025/` | Sketchfab GLB + textures | yes → `public/local/jeep_jl.glb` (`Tools/Models/recipes/jeep_jl.json`) |
| `cars/lc100_2006/` | FBX + textures | yes → `public/local/lc100.glb` (`recipes/lc100.json`) |
| `cars/lc76_2016/` | GLB "Toyota Land Cruiser 2016 (76)" (a 70-series single-cab pickup) | yes → `public/local/lc76.glb` (`recipes/lc76.json`) |
| `cars/lc200_2017/` | GLB "Toyota Land Cruiser J200 2017" | yes → `public/local/lc200.glb` (`recipes/lc200.json`, needs `translate`) |
| `cars/gmc_typhoon_1992/` | Sketchfab GLB "GMC Typhoon 1992" (`source/`) | yes → `public/local/gmc_typhoon.glb` (`recipes/gmc_typhoon.json`). The zip copy was corrupt (bad CRC) and was deleted |
| `cars/bmw_m4_gt3_2025/` | FBX "BMW M4 GT3 EVO 2025" exported by the user (`fbx/` + original zip in `source/`) | yes → `public/local/bmw_m4_gt3.glb` (`recipes/bmw_m4_gt3.json`; roundel masked with `Tools/Models/mask_logo.py` on a work copy) |
| `reference/` | screenshots of the map edge the user sent (U9 fence/edge work) | reference only |. `reference/lobby/`: the 3 lobby mock-ups behind the U10 lobby

Rebuild a car: `node Tools/Models/import_glb.mjs Tools/Models/recipes/<car>.json <source.glb> public/local/<car>.glb`
(see `public/local/README.md`).
