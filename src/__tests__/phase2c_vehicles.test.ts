import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BICYCLE_MODEL_PATHS,
  EXTRA_PEDESTRIAN_MODEL_PATHS,
  MOTORBIKE_MODEL_PATHS,
  PEDESTRIAN_MODEL_PATHS,
  RECKLESS_MOTO_MODEL_PATHS
} from '../config/gameConfig.ts';
import type {
  AnimatedTrafficTemplate,
  PedestrianTemplate
} from '../world/taxiLoader.ts';
import {
  BICYCLE_RIDER_LIVERIES,
  RECKLESS_MOTO_LIVERIES,
  SCOOTER_LIVERIES,
  XEHOA_LIVERIES,
  recolorBlueLiveryRgba,
  recolorNeutralScooterRgba
} from '../core/liveryRecolor.ts';
import {
  SHOP_CATALOG,
  createDefaultProfile,
  loadProfile,
  purchaseBike,
  type StorageLike
} from '../core/profileStore.ts';
import { checkEntitiesOverlap2D } from '../core/trafficPhysics.ts';
import { TrafficSpawner } from '../gameplay/trafficSpawner.ts';
import {
  createFallbackBike,
  extractBikeRig,
  setBikeBrakeLight,
  setBikeStoppedPose
} from '../world/bikeLoader.ts';
import { TrafficVisualPool } from '../world/trafficModels.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    }
  };
}

describe('Phase 2.0C Vehicles — Suzuki GSX-S Shop, Rig & Multi-GLB Traffic Pool', () => {
  it('lists suzuki_gsxs as available for 950.000đ and handles purchaseBike persistence & guards', () => {
    const gsxs = SHOP_CATALOG.find((item) => item.id === 'suzuki_gsxs');
    expect(gsxs).toBeDefined();
    expect(gsxs?.status).toBe('available');
    expect(gsxs?.priceVnd).toBe(950_000);
    expect(gsxs?.engineType).toBe('gasoline');

    const storage = createMemoryStorage();

    // Insufficient careerWallet rejected cleanly
    const poor = { ...createDefaultProfile(), careerWallet: 800_000 };
    const failRes = purchaseBike(poor, 'suzuki_gsxs', 950_000, storage);
    expect(failRes.purchased).toBe(false);
    expect(failRes.reason).toBe('insufficient_funds');
    expect(failRes.profile.careerWallet).toBe(800_000);
    expect(failRes.profile.ownedBikes).not.toContain('suzuki_gsxs');

    // Sufficient funds deducts wallet, appends ownedBikes, selects suzuki_gsxs & persists
    const rich = { ...createDefaultProfile(), careerWallet: 1_200_000 };
    const okRes = purchaseBike(rich, 'suzuki_gsxs', 950_000, storage);
    expect(okRes.purchased).toBe(true);
    expect(okRes.profile.careerWallet).toBe(250_000);
    expect(okRes.profile.ownedBikes).toContain('suzuki_gsxs');
    expect(okRes.profile.selectedBikeId).toBe('suzuki_gsxs');

    const reloaded = loadProfile(storage);
    expect(reloaded.careerWallet).toBe(250_000);
    expect(reloaded.ownedBikes).toContain('suzuki_gsxs');
    expect(reloaded.selectedBikeId).toBe('suzuki_gsxs');

    // Duplicate purchase rejected
    const dupRes = purchaseBike(reloaded, 'suzuki_gsxs', 950_000, storage);
    expect(dupRes.purchased).toBe(false);
    expect(dupRes.reason).toBe('already_owned');
  });

  it('constructs full BikeRigHandles + BrakeLight & stopped pose for createFallbackBike(suzuki_gsxs)', () => {
    const bike = createFallbackBike('suzuki_gsxs');
    const handles = extractBikeRig(bike);

    expect(handles.bikeAssembly).toBeDefined();
    expect(handles.seatedRider).not.toBeNull();
    expect(handles.standingRider).not.toBeNull();
    expect(handles.deliveryBox).not.toBeNull();
    expect(handles.brakeLight).not.toBeNull();

    setBikeBrakeLight(handles, true);
    expect(handles.brakeLight?.glowMesh.visible).toBe(true);
    expect(handles.brakeLight?.lensMaterial.emissiveIntensity).toBeGreaterThanOrEqual(3);

    setBikeBrakeLight(handles, false);
    expect(handles.brakeLight?.glowMesh.visible).toBe(false);

    setBikeStoppedPose(handles, true);
    expect(handles.bikeAssembly.rotation.z).not.toBe(0);
    setBikeStoppedPose(handles, false);
    expect(handles.bikeAssembly.rotation.z).toBe(0);
  });

  it('rotates through GLB car & bus templates via setCarTemplates, setBusTemplates, and addBusTemplates', () => {
    const pool = new TrafficVisualPool();

    const makeCarTemplate = (variant: string): THREE.Group => {
      const g = new THREE.Group();
      g.userData.carVariant = variant;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };

    const makeBusTemplate = (variant: string): THREE.Group => {
      const g = new THREE.Group();
      g.userData.busVariant = variant;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };

    const t1 = makeCarTemplate('coupe_red');
    const t2 = makeCarTemplate('suv_blue');
    pool.setCarTemplates([t1, t2]);
    expect(pool.hasCarTemplates()).toBe(true);

    const seenCars = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const c = pool.acquire('car');
      expect(c.userData.isGltfCar).toBe(true);
      seenCars.add(String(c.userData.carVariant));
    }
    expect(seenCars).toEqual(new Set(['coupe_red', 'suv_blue']));

    const b1 = makeBusTemplate('vinbus');
    const b2 = makeBusTemplate('ecoline_green');
    const b3 = makeBusTemplate('irizar_i6');
    pool.setBusTemplates([b1, b2]);
    pool.addBusTemplates([b3]);
    expect(pool.hasBusTemplate()).toBe(true);

    const seenBuses = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const b = pool.acquire('bus');
      expect(b.userData.isGltfBus).toBe(true);
      seenBuses.add(String(b.userData.busVariant));
    }
    expect(seenBuses).toEqual(new Set(['vinbus', 'ecoline_green', 'irizar_i6']));

    pool.dispose();
  });

  it('rotates through GLB truck & heavy_truck templates and preserves per-vehicle hitboxes', () => {
    const pool = new TrafficVisualPool();

    const makeTruckTemplate = (
      variant: string,
      hitboxHalfW: number,
      hitboxHalfL: number,
      heavy = false
    ): THREE.Group => {
      const g = new THREE.Group();
      g.userData[heavy ? 'heavyTruckVariant' : 'truckVariant'] = variant;
      g.userData.hitboxHalfW = hitboxHalfW;
      g.userData.hitboxHalfL = hitboxHalfL;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };

    const t1 = makeTruckTemplate('canter', 1.1, 3.3);
    const t2 = makeTruckTemplate('pickup_blue', 1.0, 2.65);
    const t3 = makeTruckTemplate('van_teal', 1.04, 2.8);
    pool.setTruckTemplates([t1, t2]);
    pool.addTruckTemplates([t3]);
    expect(pool.hasTruckTemplate()).toBe(true);

    const seenTrucks = new Set<string>();
    for (let i = 0; i < 18; i++) {
      const tr = pool.acquire('truck');
      expect(tr.userData.isGltfTruck).toBe(true);
      expect(tr.userData.hitboxHalfW).toBeGreaterThan(0);
      expect(tr.userData.hitboxHalfL).toBeGreaterThan(0);
      seenTrucks.add(String(tr.userData.truckVariant));
    }
    expect(seenTrucks).toEqual(new Set(['canter', 'pickup_blue', 'van_teal']));

    const h1 = makeTruckTemplate('dump_truck', 1.24, 4.15, true);
    const h2 = makeTruckTemplate('semi_container45_blue', 1.32, 7.45, true);
    pool.setHeavyTruckTemplates([h1, h2]);
    expect(pool.hasHeavyTruckTemplate()).toBe(true);

    const seenHeavy = new Set<string>();
    for (let i = 0; i < 14; i++) {
      const h = pool.acquire('heavy_truck');
      expect(h.userData.isGltfHeavyTruck).toBe(true);
      if (h.userData.heavyTruckVariant === 'semi_container45_blue') {
        expect(h.userData.hitboxHalfL).toBeCloseTo(7.45, 5);
        expect(h.userData.hitboxHalfW).toBeCloseTo(1.32, 5);
      }
      seenHeavy.add(String(h.userData.heavyTruckVariant));
    }
    expect(seenHeavy).toEqual(new Set(['dump_truck', 'semi_container45_blue']));

    pool.dispose();
  });

  it('spawns heavy_truck GLBs with hitboxHalfL = 7.45 in TrafficSpawner without overlapping across 1500 frames', () => {
    const scene = new THREE.Scene();
    const pool = new TrafficVisualPool();

    const makeHeavy = (variant: string, halfW: number, halfL: number): THREE.Group => {
      const g = new THREE.Group();
      g.userData.heavyTruckVariant = variant;
      g.userData.hitboxHalfW = halfW;
      g.userData.hitboxHalfL = halfL;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };
    const makeLightTruck = (variant: string, halfW: number, halfL: number): THREE.Group => {
      const g = new THREE.Group();
      g.userData.truckVariant = variant;
      g.userData.hitboxHalfW = halfW;
      g.userData.hitboxHalfL = halfL;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };

    const spawner = new TrafficSpawner(scene, pool);
    spawner.setTruckTemplates([makeLightTruck('van_white', 1.04, 2.8)]);
    spawner.setHeavyTruckTemplates([makeHeavy('semi_container45_red', 1.32, 7.45)]);
    expect(spawner.getHeavyModelStats().hasHeavyTruckGltf).toBe(true);

    spawner.reset(1, 'hard');
    let sawHeavy745 = false;
    let dist = 0;
    let t = 0;
    const dt = 0.033;

    for (let frame = 0; frame < 1500; frame += 1) {
      spawner.update(dt, dist, t);
      const active = spawner.getActiveObstacles();
      for (let i = 0; i < active.length; i += 1) {
        const a = active[i];
        if (a.type === 'heavy_truck') {
          expect(a.halfL).toBeCloseTo(7.45, 5);
          expect(a.halfW).toBeCloseTo(1.32, 5);
          sawHeavy745 = true;
        }
        for (let j = i + 1; j < active.length; j += 1) {
          const b = active[j];
          const overlaps = checkEntitiesOverlap2D(
            { lateralOffset: a.lateralOffset, distance: a.distance, halfW: a.halfW, halfL: a.halfL },
            { lateralOffset: b.lateralOffset, distance: b.distance, halfW: b.halfW, halfL: b.halfL },
            -0.05,
            -0.05
          );
          expect(overlaps).toBe(false);
        }
      }
      dist += 22 * dt;
      t += dt;
    }

    expect(sawHeavy745).toBe(true);
    spawner.dispose();
  });

  it('ships optimized racing_boy_yamaha GLB and provides isolated warningBlinkers on GLB reckless_moto clones', () => {
    const rootDir = fileURLToPath(new URL('../../', import.meta.url));
    expect(RECKLESS_MOTO_MODEL_PATHS).toContain('/assets/traffic/bikes/racing_boy_yamaha.glb');

    const glbPath = path.join(rootDir, 'public', 'assets', 'traffic', 'bikes', 'racing_boy_yamaha.glb');
    expect(fs.existsSync(glbPath)).toBe(true);
    expect(fs.statSync(glbPath).size).toBeLessThan(2.5 * 1024 * 1024);

    const pool = new TrafficVisualPool();
    const tpl = new THREE.Group();
    tpl.userData.recklessMotoVariant = 'racing_boy_yamaha';
    tpl.add(new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.5, 2.2), new THREE.MeshStandardMaterial()));

    pool.setRecklessMotoTemplates([tpl]);
    expect(pool.hasRecklessMotoTemplate()).toBe(true);

    const cloneA = pool.acquire('reckless_moto');
    const cloneB = pool.acquire('reckless_moto');
    expect(cloneA.userData.isGltfRecklessMoto).toBe(true);
    expect(cloneB.userData.isGltfRecklessMoto).toBe(true);

    const blinkersA = cloneA.userData.warningBlinkers as THREE.Object3D[];
    const blinkersB = cloneB.userData.warningBlinkers as THREE.Object3D[];
    expect(Array.isArray(blinkersA)).toBe(true);
    expect(blinkersA.length).toBeGreaterThanOrEqual(4);
    expect(blinkersA).not.toBe(blinkersB);

    for (const b of blinkersA) b.visible = true;
    for (const b of blinkersB) expect(b.visible).toBe(false);

    const scene = new THREE.Scene();
    const spawner = new TrafficSpawner(scene, pool);
    spawner.setRecklessMotoTemplates([tpl]);
    expect(spawner.getHeavyModelStats().hasRecklessMotoGltf).toBe(true);

    spawner.dispose();
  });

  it('generates 6 distinct racing boy liveries via selective HSL recolor and cycles them FIFO in TrafficVisualPool', () => {
    expect(RECKLESS_MOTO_LIVERIES.map((l) => l.id)).toEqual([
      'yamaha_blue',
      'crimson_red',
      'kawasaki_lime',
      'sunset_orange',
      'petronas_cyan',
      'stealth_violet'
    ]);

    // 4 test pixels: Yamaha Blue, Gold hardware, Dark Neutral, Bright White Decal
    const src = new Uint8ClampedArray([
      20, 75, 220, 255,   // pixel 0: Yamaha Blue (hue ~222deg)
      225, 175, 35, 255,  // pixel 1: Gold caliper (hue ~44deg)
      28, 28, 30, 255,    // pixel 2: Black tire
      248, 248, 250, 255  // pixel 3: White decal
    ]);

    const crimsonBike = recolorBlueLiveryRgba(src, {
      hueShiftDeg: 140,
      satScale: 1.08,
      lightShift: 0.02,
      blueBandOnly: true
    });
    // Pixel 0 shifted from blue -> crimson red (R clearly dominant over B)
    expect(crimsonBike[0]).toBeGreaterThan(180);
    expect(crimsonBike[2]).toBeLessThan(80);
    // Pixels 1..3 preserved untouched when blueBandOnly = true
    expect(Array.from(crimsonBike.slice(4))).toEqual(Array.from(src.slice(4)));

    const limeBike = recolorBlueLiveryRgba(src, {
      hueShiftDeg: -112,
      satScale: 1.12,
      lightShift: 0.04,
      blueBandOnly: true
    });
    // Pixel 0 shifted from blue -> lime green (G dominant)
    expect(limeBike[1]).toBeGreaterThan(170);
    expect(limeBike[1]).toBeGreaterThan(limeBike[2]);

    // Pool prewarms & rotates FIFO cleanly across all 6 variants without immediate duplicate repeat
    const pool = new TrafficVisualPool();
    const variantTemplates = RECKLESS_MOTO_LIVERIES.map((livery) => {
      const g = new THREE.Group();
      g.userData.recklessMotoVariant = livery.id;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.5, 2.2), new THREE.MeshStandardMaterial()));
      return g;
    });

    pool.setRecklessMotoTemplates(variantTemplates);

    const firstSix: string[] = [];
    for (let i = 0; i < 6; i++) {
      const m = pool.acquire('reckless_moto');
      firstSix.push(String(m.userData.recklessMotoVariant));
    }
    expect(new Set(firstSix).size).toBe(6);

    // FIFO release pushes returned instance to the back so the next 5 acquires do not repeat it
    const freshPool = new TrafficVisualPool();
    freshPool.setRecklessMotoTemplates(variantTemplates);
    const first = freshPool.acquire('reckless_moto');
    const firstVariant = String(first.userData.recklessMotoVariant);
    freshPool.release('reckless_moto', first);
    const nextFive: string[] = [];
    for (let i = 0; i < 5; i++) {
      nextFive.push(String(freshPool.acquire('reckless_moto').userData.recklessMotoVariant));
    }
    expect(new Set(nextFive).size).toBe(5);
    expect(nextFive).not.toContain(firstVariant);

    freshPool.dispose();
    pool.dispose();
  });

  it('ships 5 optimized Walking pedestrian GLBs and drives independent Walk AnimationMixers for vendor, tourist & office_worker', () => {
    const rootDir = fileURLToPath(new URL('../../', import.meta.url));
    const allPaths = [...PEDESTRIAN_MODEL_PATHS, ...EXTRA_PEDESTRIAN_MODEL_PATHS];
    expect(allPaths).toEqual([
      '/assets/traffic/pedestrians/man1_walk.glb',
      '/assets/traffic/pedestrians/woman1_walk.glb',
      '/assets/traffic/pedestrians/woman2_walk.glb',
      '/assets/traffic/pedestrians/woman3_walk.glb',
      '/assets/traffic/pedestrians/woman4_walk.glb'
    ]);
    for (const relPath of allPaths) {
      const fullPath = path.join(rootDir, 'public', relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeLessThan(650 * 1024);
    }

    const makePedTemplate = (variant: string): PedestrianTemplate => {
      const root = new THREE.Group();
      const bone = new THREE.Bone();
      bone.name = 'hips';
      root.add(bone);
      const track = new THREE.VectorKeyframeTrack('hips.position', [0, 0.5, 1], [0, 0.9, 0, 0, 0.95, 0, 0, 0.9, 0]);
      const walkClip = new THREE.AnimationClip('Walk', 1.0, [track]);
      return { variant, scene: root, animations: [walkClip] };
    };

    const pool = new TrafficVisualPool();
    pool.setPedestrianTemplates([
      makePedTemplate('man1_walk'),
      makePedTemplate('woman1_walk')
    ]);
    pool.addPedestrianTemplates([makePedTemplate('woman2_walk')]);
    expect(pool.hasPedestrianTemplates()).toBe(true);

    const vendorMesh = pool.acquire('vendor');
    const touristMesh = pool.acquire('tourist');
    const workerMesh = pool.acquire('office_worker');
    expect(vendorMesh.userData.isGltfPedestrian).toBe(true);
    expect(String(vendorMesh.userData.pedestrianVariant)).toMatch(/^woman/);
    expect(touristMesh.userData.isGltfPedestrian).toBe(true);
    expect(workerMesh.userData.isGltfPedestrian).toBe(true);

    // Separate AnimationMixers must advance independently
    const mA = vendorMesh.userData.pedestrianMixer as THREE.AnimationMixer;
    const mB = touristMesh.userData.pedestrianMixer as THREE.AnimationMixer;
    expect(mA).toBeInstanceOf(THREE.AnimationMixer);
    expect(mB).toBeInstanceOf(THREE.AnimationMixer);
    expect(mA).not.toBe(mB);
    const beforeB = mB.time;
    mA.update(0.25);
    expect(mA.time).toBeGreaterThan(0);
    expect(mB.time).toBe(beforeB);

    // TrafficSpawner advances Walk mixer while moving & pauses while waiting at red light
    const scene = new THREE.Scene();
    const spawner = new TrafficSpawner(scene, pool);
    expect(spawner.getHeavyModelStats().hasPedestrianGltf).toBe(true);
    spawner.reset(4, 'medium');
    spawner.clearAll();
    const trySpawn = (
      spawner as unknown as {
        trySpawnAtDistance: (
          spawnDist: number,
          preferOncoming?: boolean,
          forcedType?: 'tourist'
        ) => boolean;
      }
    ).trySpawnAtDistance.bind(spawner);
    expect(trySpawn(420, false, 'tourist')).toBe(true);

    const pedObs = spawner.getActiveObstacles().find((o) => o.type === 'tourist');
    expect(pedObs).toBeDefined();
    const mixer = pedObs!.mesh.userData.pedestrianMixer as THREE.AnimationMixer;
    pedObs!.lateralOffset = 0; // mid-road so pedestrian is actively crossing
    pedObs!.intersectionId = null;
    const t0 = mixer.time;
    spawner.update(0.04, 300, 11.0);
    expect(pedObs!.currentSpeed).toBeGreaterThan(0);
    expect(mixer.time).toBeGreaterThan(t0);

    // Force pedestrian to wait at intersection green light on sidewalk -> currentSpeed === 0 -> mixer holds steady
    pedObs!.intersectionId = 1;
    pedObs!.lateralOffset = 7.4; // on sidewalk outside halfRoad (6.75)
    const tHoldStart = mixer.time;
    spawner.update(0.04, 300, 1.0); // light green at t = 1.0
    expect(pedObs!.currentSpeed).toBe(0);
    expect(mixer.time).toBe(tHoldStart);

    spawner.dispose();
  });

  it('ships optimized scooter & bicycle GLBs, builds multi-color/pattern liveries, and drives animated bicycle pools', () => {
    const rootDir = fileURLToPath(new URL('../../', import.meta.url));
    expect(MOTORBIKE_MODEL_PATHS).toEqual([
      '/assets/traffic/bikes/scooter_rider.glb'
    ]);
    expect(BICYCLE_MODEL_PATHS).toEqual([
      '/assets/traffic/bicycles/xehoa_dapxe.glb',
      '/assets/traffic/bicycles/rider_male_bike.glb'
    ]);
    for (const relPath of [...MOTORBIKE_MODEL_PATHS, ...BICYCLE_MODEL_PATHS]) {
      const fullPath = path.join(rootDir, 'public', relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeLessThan(1600 * 1024);
    }

    // Verify 8 distinct scooter liveries with multiple decal patterns preserve dark pixels & recolor neutral grey fairing pixels
    expect(SCOOTER_LIVERIES).toHaveLength(8);
    expect(new Set(SCOOTER_LIVERIES.map((l) => l.id)).size).toBe(8);
    expect(new Set(SCOOTER_LIVERIES.map((l) => l.pattern)).size).toBe(4);

    // 16x16 synthetic texture: dark rubber/plastics (18,18,18) + neutral fairing pixels (190,190,190)
    const width = 16;
    const height = 16;
    const sample = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const base = i * 4;
      const isDark = i === 0;
      sample[base] = isDark ? 18 : 190;
      sample[base + 1] = isDark ? 18 : 190;
      sample[base + 2] = isDark ? 18 : 190;
      sample[base + 3] = 255;
    }

    const liverySignatures = new Set<string>();
    for (const livery of SCOOTER_LIVERIES) {
      const recolored = recolorNeutralScooterRgba(sample, width, height, livery);
      // Dark tire/trim pixel untouched
      expect([recolored[0], recolored[1], recolored[2]]).toEqual([18, 18, 18]);
      // Fairing pixels receive distinct colorway + pattern signature
      const sigParts: number[] = [];
      for (let px = 1; px < width * height; px += 17) {
        sigParts.push(
          recolored[px * 4],
          recolored[px * 4 + 1],
          recolored[px * 4 + 2]
        );
      }
      liverySignatures.add(sigParts.join(','));
    }
    expect(liverySignatures.size).toBe(SCOOTER_LIVERIES.length);

    // Verify Xe Hoa (5 patterned/colored) + Rider Male Bike (4 sporty colored) liveries are distinct
    expect(XEHOA_LIVERIES).toHaveLength(5);
    expect(new Set(XEHOA_LIVERIES.map((l) => l.id)).size).toBe(5);
    expect(new Set(XEHOA_LIVERIES.map((l) => l.blousePattern)).size).toBe(5);
    expect(BICYCLE_RIDER_LIVERIES).toHaveLength(4);
    expect(new Set(BICYCLE_RIDER_LIVERIES.map((l) => l.id)).size).toBe(4);

    // TrafficVisualPool rotates scooter & animated bicycle templates with independent AnimationMixers
    const pool = new TrafficVisualPool();
    const makeScooterTemplate = (variant: string): THREE.Group => {
      const g = new THREE.Group();
      g.userData.motorbikeVariant = variant;
      g.userData.isGltfMotorbike = true;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return g;
    };
    const makeBikeTemplate = (variant: string, clipName: string): AnimatedTrafficTemplate => {
      const root = new THREE.Group();
      root.userData.bicycleVariant = variant;
      root.userData.isGltfBicycle = true;
      root.userData.vehicleAnimBaseSpeed = 10;
      const bone = new THREE.Bone();
      bone.name = 'crank';
      root.add(bone);
      const track = new THREE.NumberKeyframeTrack('crank.rotation[x]', [0, 1], [0, Math.PI * 2]);
      const clip = new THREE.AnimationClip(clipName, 1.0, [track]);
      return { variant, scene: root, animations: [clip] };
    };

    pool.setMotorbikeTemplates(SCOOTER_LIVERIES.map((l) => makeScooterTemplate(l.id)));
    pool.setBicycleTemplates([
      makeBikeTemplate('xehoa_hanoi_classic', 'Game_XeHoa'),
      makeBikeTemplate('bicycle_forest_green', 'Ride')
    ]);
    expect(pool.hasMotorbikeTemplates()).toBe(true);
    expect(pool.hasBicycleTemplates()).toBe(true);

    const seenScooters = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const m = pool.acquire('motorbike');
      expect(m.userData.isGltfMotorbike).toBe(true);
      seenScooters.add(String(m.userData.motorbikeVariant));
    }
    expect(seenScooters.size).toBe(8);

    const bikeA = pool.acquire('flower_bike');
    const bikeB = pool.acquire('flower_bike');
    expect(bikeA.userData.isGltfBicycle).toBe(true);
    expect(bikeB.userData.isGltfBicycle).toBe(true);
    const mixA = bikeA.userData.vehicleMixer as THREE.AnimationMixer;
    const mixB = bikeB.userData.vehicleMixer as THREE.AnimationMixer;
    expect(mixA).toBeInstanceOf(THREE.AnimationMixer);
    expect(mixB).toBeInstanceOf(THREE.AnimationMixer);
    expect(mixA).not.toBe(mixB);

    // TrafficSpawner updates vehicleMixer when flower_bike moves and pauses when stopped at red light
    const scene = new THREE.Scene();
    const spawner = new TrafficSpawner(scene, pool);
    const stats = spawner.getHeavyModelStats();
    expect(stats.hasMotorbikeGltf).toBe(true);
    expect(stats.hasBicycleGltf).toBe(true);

    spawner.reset(7, 'medium'); // 2-lane road with intersections (id=1 at dist ~350-450)
    spawner.clearAll();
    const trySpawn = (
      spawner as unknown as {
        trySpawnAtDistance: (
          spawnDist: number,
          preferOncoming?: boolean,
          forcedType?: 'flower_bike'
        ) => boolean;
      }
    ).trySpawnAtDistance.bind(spawner);
    expect(trySpawn(400, false, 'flower_bike')).toBe(true);
    const bikeObs = spawner.getActiveObstacles().find((o) => o.type === 'flower_bike');
    expect(bikeObs).toBeDefined();
    const bikeMixer = bikeObs!.mesh.userData.vehicleMixer as THREE.AnimationMixer;
    const prevTime = bikeMixer.time;
    bikeObs!.currentSpeed = 10;
    spawner.update(0.05, 100, 1.0); // green phase far from any red light -> moves & pedals
    expect(bikeObs!.currentSpeed).toBeGreaterThan(0.05);
    expect(bikeMixer.time).toBeGreaterThan(prevTime);

    spawner.dispose();
  });
});
