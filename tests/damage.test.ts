// U9: chassis collisions (obstacles + map fence) and the damage model (src/vehicle/damage.ts).
import { describe, expect, it } from 'vitest';
import { getSpec, VehicleSim, Obstacle } from '../src/vehicle/vehicleSim';
import { Damage } from '../src/vehicle/damage';
import { PlaneGround } from '../src/world/terrainData';

const DT = 1 / 120;

function launch(obstacles: Obstacle[], kmh: number, bounds: number | null = null, veh = 'patrol', heading = 0): VehicleSim {
  const sim = new VehicleSim(getSpec(veh), new PlaneGround(0, 0, 0, 0));
  sim.reset(0, 0, heading);
  sim.obstacles = { near: (_x, _z, _r, out) => out.push(...obstacles) };
  sim.bounds = bounds;
  for (let i = 0; i < 120; i++) sim.step(DT);
  const v = kmh / 3.6;
  sim.vel.copy(sim.fwd).multiplyScalar(v);
  for (const w of sim.wheels) w.omega = v / w.radius;
  sim.gear = 0;
  return sim;
}

function run(sim: VehicleSim, s: number): void {
  for (let i = 0; i < s / DT; i++) {
    sim.step(DT);
    if (!Number.isFinite(sim.pos.x + sim.pos.z + sim.vel.x)) throw new Error('NaN');
  }
}

describe('collisions', () => {
  it('a building stops the car at 50 km/h instead of letting it drive through, and wrecks the front', () => {
    const wall: Obstacle = { x: 0, z: -20, r: 4 };
    const sim = launch([wall], 50);
    run(sim, 3);
    // footprint front must stay outside the 4 m circle (small penetration allowed)
    const front = sim.pos.z + sim.geo.zFront; // heading north: body -z = world -z
    expect(front).toBeGreaterThan(wall.z + wall.r - 0.6);
    expect(Math.abs(sim.speed)).toBeLessThan(4);
    expect(sim.damage.zones.front).toBeGreaterThan(0.5);
    expect(sim.damage.powerMult).toBeLessThan(0.85);
    expect(sim.damage.events.length).toBeGreaterThan(0);
    expect(sim.damage.hardest).toBeGreaterThan(10);
  });

  it('a 8 km/h parking bump leaves no damage', () => {
    const sim = launch([{ x: 0, z: -6, r: 0.3, hard: 'pole' }], 8);
    run(sim, 3);
    expect(sim.damage.total).toBe(0);
    expect(sim.damage.hits).toBe(0);
  });

  it('a side hit on a pole damages the right side and pulls the steering', () => {
    // pole ahead and slightly right: the front-right corner clips it
    const sim = launch([{ x: 0.95, z: -12, r: 0.3, hard: 'pole' }], 40);
    run(sim, 2);
    const z = sim.damage.zones;
    expect(z.front + z.right).toBeGreaterThan(0.1);
    expect(sim.damage.susp[1]).toBeGreaterThan(0);
    expect(sim.damage.steerPull).toBeGreaterThan(0); // pulls to the hit side (right)
  });

  it('the map fence keeps the car inside the bounds', () => {
    const sim = launch([], 70, 30, 'patrol', 90); // heading east toward x = +30
    run(sim, 4);
    expect(sim.pos.x).toBeLessThan(30);
    expect(sim.damage.zones.front).toBeGreaterThan(0);
    expect(sim.damage.zones.front).toBeLessThan(0.6); // the fence is soft (wire) compared with a wall
  });

  it('clears obstacles lower than its belly (top below the chassis)', () => {
    const sim = launch([{ x: 0, z: -10, r: 0.5, top: 0.1 }], 30);
    run(sim, 2);
    expect(sim.pos.z).toBeLessThan(-13);
    expect(sim.damage.hits).toBe(0);
  });
});

describe('ground impacts', () => {
  it('a 2.5 m drop bends the suspension, a 0.3 m drop does not', () => {
    for (const [h, hurt] of [[0.3, false], [2.5, true]] as const) {
      const sim = new VehicleSim(getSpec('patrol'), new PlaneGround(0, 0, 0, 0));
      sim.reset(0, 0, 0);
      sim.pos.y += h;
      run(sim, 3);
      const bent = sim.damage.susp.reduce((a, b) => a + b, 0) + sim.damage.zones.under;
      if (hurt) expect(bent).toBeGreaterThan(0);
      else expect(bent).toBe(0);
    }
  });
});

describe('damage model', () => {
  it('maps contact directions to zones in the body frame (front = -z)', () => {
    const geo = { halfW: 0.95, zFront: -2.4, zRear: 2.4, yTop: 1.1 };
    expect(Damage.zoneOf({ x: 0, y: 0, z: -2.4 }, { x: 0, y: 0, z: 1 }, geo)).toBe('front');
    expect(Damage.zoneOf({ x: 0, y: 0, z: 2.4 }, { x: 0, y: 0, z: -1 }, geo)).toBe('rear');
    expect(Damage.zoneOf({ x: -0.95, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, geo)).toBe('left');
    expect(Damage.zoneOf({ x: 0.95, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, geo)).toBe('right');
    expect(Damage.zoneOf({ x: 0, y: 1.1, z: 0 }, { x: 0, y: -1, z: 0 }, geo)).toBe('roof');
    expect(Damage.zoneOf({ x: 0, y: -0.5, z: 0 }, { x: 0, y: 1, z: 0 }, geo)).toBe('under');
  });

  it('severity grows with speed, is zero below the threshold and softer on fences', () => {
    expect(Damage.severity(2, 'solid')).toBe(0);
    expect(Damage.severity(8, 'solid')).toBeLessThan(Damage.severity(14, 'solid'));
    expect(Damage.severity(14, 'fence')).toBeLessThan(Damage.severity(14, 'solid'));
    expect(Damage.severity(40, 'solid')).toBe(1);
  });

  it('repair restores the car and costs money in proportion to the damage', () => {
    const sim = launch([{ x: 0, z: -20, r: 4 }], 50);
    run(sim, 3);
    const d = sim.damage;
    expect(d.repairCost).toBeGreaterThan(0);
    d.repair();
    expect(d.total).toBe(0);
    expect(d.powerMult).toBe(1);
    expect(d.steerPull).toBe(0);
    expect(d.repaired).toBe(1);
  });

  it('a wrecked engine makes the car slower on the flat', () => {
    const t100 = (wreck: boolean) => {
      const sim = new VehicleSim(getSpec('patrol'), new PlaneGround(0, 0, 0, 0));
      sim.reset(0, 0, 0);
      if (wreck) sim.damage.engine = 1;
      run(sim, 0.5);
      sim.input.throttle = 1;
      let t = 0;
      while (sim.speed < 80 / 3.6 && t < 40) { sim.step(DT); t += DT; }
      return t;
    };
    expect(t100(true)).toBeGreaterThan(t100(false) * 1.25);
  });
});

describe('breakable street furniture (U12)', () => {
  const lamp = (z: number): Obstacle => ({ x: 0, z, r: 0.18, top: 9, hard: 'pole', breakAt: 4, mass: 180 });

  it('a car at 54 km/h knocks a lamp post over and keeps going', () => {
    const o = lamp(-12);
    const sim = launch([o], 54);
    run(sim, 2);
    expect(o.broken).toBe(true);
    expect(sim.breaks.length).toBe(1);
    expect(sim.breaks[0].v).toBeGreaterThan(10);
    expect(sim.pos.z).toBeLessThan(-14); // drove past the post
    expect(Math.abs(sim.speed)).toBeGreaterThan(9); // lost some momentum, not stopped dead
  });

  it('a car creeping at 7 km/h is stopped by the post (it does not break)', () => {
    const o = lamp(-4.5);
    const sim = launch([o], 7);
    run(sim, 3);
    expect(o.broken).toBeFalsy();
    expect(sim.breaks.length).toBe(0);
    expect(sim.pos.z + sim.geo.zFront).toBeGreaterThan(o.z - 0.5);
  });

  it('the knocked-over mesh topples to the ground and the map can stand it back up', async () => {
    const { Breakables } = await import('../src/world/maps/breakables');
    const { CircleHash } = await import('../src/world/maps/mapKit');
    const hash = new CircleHash(12);
    const bk = new Breakables();
    const o = bk.add('pole', (b) => b.box(0, 0, 0, 0.2, 9, 0.2, 0, '#888'), 0, 0, -12, 0, hash, 0.18, 9, 'lamp');
    expect(bk.count).toBe(1);
    const sim = launch([o], 54);
    run(sim, 2);
    expect(bk.knock(sim.breaks[0])).toBe(true);
    const ang = () => (bk as unknown as { falls: { ang: number }[] }).falls[0]?.ang ?? -1;
    let t = 0;
    while (ang() >= 0 && t < 6) { bk.update(1 / 60); t += 1 / 60; }
    expect(t).toBeLessThan(4); // a 9 m post is down within a few seconds
    bk.reset();
    expect(o.broken).toBe(false);
  });
});
