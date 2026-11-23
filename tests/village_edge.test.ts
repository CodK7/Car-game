// U9: village pack parsing (src/world/village.ts) and the synthetic dunes of the map edge (src/world/edge.ts).
import { describe, expect, it } from 'vitest';
import { villageGeometry, villageSize, VillageModel } from '../src/world/village';
import { syntheticDune } from '../src/world/edge';
import world from '../src/config/world.json';

const MODELS: VillageModel[] = [
  'heritage_mud_house', 'heritage_mud_watchtower', 'arabian_desert_mosque', 'desert_gas_station',
  'desert_camp_izbah', 'desert_telecom_tower', 'desert_solar_streetlight',
];

describe('village pack', () => {
  it('every model parses into a coloured, finite, sensibly sized geometry', () => {
    for (const m of MODELS) {
      const g = villageGeometry(m);
      const p = g.getAttribute('position');
      expect(p.count).toBeGreaterThan(30);
      expect(g.getAttribute('color').count).toBe(p.count);
      for (let i = 0; i < p.array.length; i++) expect(Number.isFinite(p.array[i])).toBe(true);
      const s = villageSize(m);
      expect(s.h).toBeGreaterThan(1.5);
      expect(s.h).toBeLessThan(80);
      expect(Math.max(s.hx, s.hz)).toBeLessThan(40);
    }
  });

  it('the watchtower is taller than a house and the telecom tower is the tallest', () => {
    const h = (m: VillageModel) => villageSize(m).h;
    expect(h('heritage_mud_watchtower')).toBeGreaterThan(h('heritage_mud_house'));
    for (const m of MODELS) if (m !== 'desert_telecom_tower') expect(h('desert_telecom_tower')).toBeGreaterThanOrEqual(h(m));
  });
});

describe('map edge dunes', () => {
  it('stay within the configured height and vary across the ridges', () => {
    let lo = 1e9, hi = -1e9;
    for (let x = 12000; x < 30000; x += 37) {
      const h = syntheticDune(x, 5000 + x * 0.1);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(lo).toBeGreaterThan(-world.fence.duneHeight_m * 0.1);
    expect(hi).toBeLessThan(world.fence.duneHeight_m * 1.1);
    expect(hi - lo).toBeGreaterThan(world.fence.duneHeight_m * 0.4);
  });
});
