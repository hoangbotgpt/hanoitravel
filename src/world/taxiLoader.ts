import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  BICYCLE_RIDER_LIVERIES,
  RECKLESS_MOTO_LIVERIES,
  SCOOTER_LIVERIES,
  XEHOA_LIVERIES,
  recolorBlueLiveryRgba,
  recolorNeutralScooterRgba,
  type BicycleRiderLiverySpec,
  type BlousePatternStyle,
  type RecolorLiveryOptions,
  type RecklessMotoLiverySpec,
  type ScooterLiverySpec,
  type XeHoaLiverySpec
} from '../core/liveryRecolor.ts';
import {
  BICYCLE_MODEL_PATHS,
  BUS_MODEL_PATH,
  BUS_MODEL_PATHS,
  CAR_MODEL_PATHS,
  DRACO_DECODER_PATH,
  EXTRA_BUS_MODEL_PATHS,
  EXTRA_CAR_MODEL_PATHS,
  EXTRA_HEAVY_TRUCK_MODEL_PATHS,
  EXTRA_PEDESTRIAN_MODEL_PATHS,
  EXTRA_TRUCK_MODEL_PATHS,
  HEAVY_TRUCK_MODEL_PATHS,
  MOTORBIKE_MODEL_PATHS,
  PEDESTRIAN_MODEL_PATHS,
  RECKLESS_MOTO_MODEL_PATHS,
  TAXI_MODEL_PATH,
  TRUCK_MODEL_PATH,
  TRUCK_MODEL_PATHS
} from '../config/gameConfig.ts';

/** Exact wheel radius measured from Wheel_FL..RR local geometry in VF_e34_Taxi.glb, scaled to 5-seat taxi. */
export const TAXI_MODEL_SCALE = 0.86;
export const TAXI_WHEEL_RADIUS = 0.33 * TAXI_MODEL_SCALE;
export const BUS_MODEL_SCALE = 1.06;
export const TRUCK_MODEL_SCALE = 0.88;

let sharedDracoLoader: DRACOLoader | null = null;
let sharedTrafficGltfLoader: GLTFLoader | null = null;

function getSharedTrafficGltfLoader(): GLTFLoader {
  if (!sharedTrafficGltfLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(DRACO_DECODER_PATH);
    sharedTrafficGltfLoader = new GLTFLoader();
    sharedTrafficGltfLoader.setDRACOLoader(sharedDracoLoader);
    sharedTrafficGltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedTrafficGltfLoader;
}

/** Disposes shared Draco web workers after startup GLB loading completes. */
export function disposeTrafficLoaderWorkers(): void {
  if (sharedDracoLoader) {
    sharedDracoLoader.dispose();
    sharedDracoLoader = null;
  }
  sharedTrafficGltfLoader = null;
}

/**
 * Loads the Draco-compressed VinFast VF e34 Xanh SM taxi GLB once as a reusable
 * template Group grounded at y = 0, centered in X/Z, and facing -Z.
 */
export async function loadTaxiTrafficTemplate(): Promise<THREE.Group | null> {
  const gltfLoader = getSharedTrafficGltfLoader();

  try {
    const gltf = await gltfLoader.loadAsync(TAXI_MODEL_PATH);
    const root = new THREE.Group();
    root.name = 'VF_e34_Taxi_Template';

    centerAndGroundScene(gltf.scene, 0, TAXI_MODEL_SCALE);

    gltf.scene.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
        (m): m is THREE.Material => Boolean(m)
      );

      const isDecalOrGlass = mats.some(
        (m) => m.name.startsWith('M_DC_') || m.transparent || m.name.includes('Glass')
      );
      mesh.castShadow = !isDecalOrGlass;
      mesh.receiveShadow = true;

      for (const mat of mats) {
        if (mat.name.startsWith('M_DC_')) {
          mat.depthWrite = false;
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -1;
          mat.polygonOffsetUnits = -1;
          mat.needsUpdate = true;
        }
        if (mat instanceof THREE.MeshStandardMaterial && !mat.name.includes('LED')) {
          mat.envMapIntensity = 1.25;
        }
      }
    });

    root.add(gltf.scene);
    return root;
  } catch (err) {
    console.warn('[taxiLoader] Failed to load VF_e34_Taxi.glb, using fallback:', err);
    return null;
  }
}

function centerAndGroundScene(
  gltfScene: THREE.Group,
  yaw: number,
  scale: number
): THREE.Vector3 {
  gltfScene.rotation.y = yaw;
  gltfScene.scale.setScalar(scale);
  gltfScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltfScene);
  const center = box.getCenter(new THREE.Vector3());
  gltfScene.position.set(-center.x, -box.min.y, -center.z);
  gltfScene.updateMatrixWorld(true);
  return box.getSize(new THREE.Vector3());
}

function normalizeByTargetLength(
  gltfScene: THREE.Group,
  yaw: number,
  targetLength: number
): THREE.Vector3 {
  gltfScene.rotation.y = yaw;
  gltfScene.scale.setScalar(1);
  gltfScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(gltfScene);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const scale = targetLength / Math.max(0.01, rawSize.z);
  gltfScene.scale.setScalar(scale);
  gltfScene.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(gltfScene);
  const center = scaledBox.getCenter(new THREE.Vector3());
  gltfScene.position.set(-center.x, -scaledBox.min.y, -center.z);
  gltfScene.updateMatrixWorld(true);
  return scaledBox.getSize(new THREE.Vector3());
}

function getVariantNameFromPath(modelPath: string): string {
  const file = modelPath.split('/').pop() ?? modelPath;
  return file.replace(/\.glb$/i, '');
}

function getCarTargetLength(variantName: string): number {
  const lower = variantName.toLowerCase();
  if (lower.includes('hatch')) return 4.08;
  if (lower.includes('suv')) return 4.38;
  return 4.42;
}

function buildCarTemplate(variantName: string, gltfScene: THREE.Group): THREE.Group {
  const root = new THREE.Group();
  root.name = `Car_${variantName}_Template`;

  normalizeByTargetLength(gltfScene, -Math.PI / 2, getCarTargetLength(variantName));

  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (m): m is THREE.Material => Boolean(m)
    );
    const isGlass = mats.some(
      (m) => m.transparent || /glass|window|windshield|windscreen/i.test(m.name)
    );
    mesh.castShadow = !isGlass;
    mesh.receiveShadow = true;

    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        const lowerMat = mat.name.toLowerCase();
        if (lowerMat.includes('light')) {
          if (mat.emissive.getHex() === 0) {
            const isRear =
              lowerMat.includes('tail') ||
              lowerMat.includes('rear') ||
              lowerMat.includes('brake');
            mat.emissive.setHex(isRear ? 0xd92626 : 0xfff4d6);
          }
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, 0.72);
        }
        mat.envMapIntensity = 1.35;
      }
    }
  });

  root.userData.isGltfCar = true;
  root.userData.carVariant = variantName;
  root.add(gltfScene);
  return root;
}

/**
 * Loads starter car GLB templates in parallel (-X -> -Z rotation, exact real-world length).
 */
export async function loadCarTrafficTemplates(): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    CAR_MODEL_PATHS.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      return buildCarTemplate(variantName, gltf.scene);
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(res.value);
    } else {
      console.warn(`[taxiLoader] Failed to load ${CAR_MODEL_PATHS[idx]}:`, res.reason);
    }
  });
  return loaded;
}

function setupBusTemplateMaterials(scene: THREE.Group, envMapIntensity: number): void {
  scene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (m): m is THREE.Material => Boolean(m)
    );
    const isGlass = mats.some(
      (m) => m.transparent || /glass|window|windshield|windscreen/i.test(m.name)
    );
    mesh.castShadow = !isGlass;
    mesh.receiveShadow = true;
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = envMapIntensity;
      }
    }
  });
}

function buildBusVariantTemplate(modelPath: string, gltfScene: THREE.Group): THREE.Group {
  const variantName = getVariantNameFromPath(modelPath);
  const root = new THREE.Group();
  if (modelPath === BUS_MODEL_PATH) {
    root.name = 'VinBus_Template';
    centerAndGroundScene(gltfScene, Math.PI, BUS_MODEL_SCALE);
    gltfScene.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.envMapIntensity = 1.1;
        }
      }
    });
    root.userData.busVariant = 'vinbus';
  } else {
    root.name = `Bus_${variantName}_Template`;
    const targetLen = variantName.includes('irizar') ? 12.0 : 11.8;
    normalizeByTargetLength(gltfScene, Math.PI, targetLen);
    setupBusTemplateMaterials(gltfScene, 1.15);
    root.userData.busVariant = variantName;
  }
  root.userData.isGltfBus = true;
  root.add(gltfScene);
  return root;
}

/**
 * Loads the primary bus fleet in parallel.
 */
export async function loadBusTrafficTemplates(): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    BUS_MODEL_PATHS.map(async (modelPath) => {
      const gltf = await gltfLoader.loadAsync(modelPath);
      return buildBusVariantTemplate(modelPath, gltf.scene);
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(res.value);
    } else {
      console.warn(`[taxiLoader] Failed to load ${BUS_MODEL_PATHS[idx]}:`, res.reason);
    }
  });
  return loaded;
}

/**
 * Background-loads extra coach templates without blocking startup.
 */
export async function loadExtraBusTrafficTemplates(): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    EXTRA_BUS_MODEL_PATHS.map(async (modelPath) => {
      const gltf = await gltfLoader.loadAsync(modelPath);
      return buildBusVariantTemplate(modelPath, gltf.scene);
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(res.value);
    } else {
      console.warn(`[taxiLoader] Failed to load ${EXTRA_BUS_MODEL_PATHS[idx]}:`, res.reason);
    }
  });
  return loaded;
}

/**
 * Loads the optimized VinBus electric bus GLB centered at X/Z=0, grounded at y=0,
 * rotated PI around Y so its raw +Z front faces game forward -Z.
 */
export async function loadBusTrafficTemplate(): Promise<THREE.Group | null> {
  const gltfLoader = getSharedTrafficGltfLoader();
  try {
    const gltf = await gltfLoader.loadAsync(BUS_MODEL_PATH);
    const root = new THREE.Group();
    root.name = 'VinBus_Template';

    centerAndGroundScene(gltf.scene, Math.PI, BUS_MODEL_SCALE);

    gltf.scene.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.envMapIntensity = 1.1;
        }
      }
    });

    root.add(gltf.scene);
    return root;
  } catch (err) {
    console.warn('[taxiLoader] Failed to load xe_buyt.glb, using fallback:', err);
    return null;
  }
}

function setupCanterMaterials(scene: THREE.Group): void {
  scene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (m): m is THREE.Material => Boolean(m)
    );

    const isDecalOrGlass = mats.some(
      (m) =>
        m.name.startsWith('stripe_') ||
        m.name === 'lettering' ||
        m.name === 'glass_tinted' ||
        m.transparent
    );
    mesh.castShadow = !isDecalOrGlass;
    mesh.receiveShadow = true;

    for (const mat of mats) {
      if (mat.name.startsWith('stripe_') || mat.name === 'lettering') {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -1;
        mat.needsUpdate = true;
      } else if (mat.name === 'glass_tinted' || mat.transparent) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.needsUpdate = true;
      }

      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.name === 'headlight') {
          mat.emissive.setHex(0xfff4d6);
          mat.emissiveIntensity = 0.75;
        } else if (mat.name === 'taillight_red') {
          mat.emissive.setHex(0xd91c1c);
          mat.emissiveIntensity = 0.85;
        }
        mat.envMapIntensity = 1.25;
      }
    }
  });
}

function setupTruckTemplateMaterials(scene: THREE.Group): void {
  scene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (m): m is THREE.Material => Boolean(m)
    );
    const isGlass = mats.some(
      (m) => m.transparent || /glass|gla|window|windshield|transparent/i.test(m.name)
    );
    mesh.castShadow = !isGlass;
    mesh.receiveShadow = true;

    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.envMapIntensity = 1.25;
      if (/tail_light|glass_red|glass red/i.test(mat.name)) {
        if (mat.emissive.getHex() === 0) {
          mat.emissive.setHex(0xd92626);
        }
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, 0.72);
      } else if (/front_lights|lights|emision/i.test(mat.name)) {
        if (mat.emissive.getHex() === 0) {
          mat.emissive.setHex(0xfff4d6);
        }
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, 0.72);
      }
    }
  });
}

function assignTruckHitbox(root: THREE.Group, size: THREE.Vector3): void {
  root.userData.hitboxHalfW = Math.max(0.85, Math.min(1.38, size.x * 0.48));
  root.userData.hitboxHalfL = Math.max(2.2, size.z * 0.48);
}

function getLightTruckTargetLength(variantName: string): number {
  const lower = variantName.toLowerCase();
  if (lower.startsWith('pickup_strada')) return 5.6;
  if (lower.startsWith('pickup_')) return 5.5;
  if (lower.startsWith('van_')) return 5.8;
  return 5.6;
}

function getHeavyTruckTargetLength(variantName: string): number {
  const lower = variantName.toLowerCase();
  if (lower === 'dump_truck') return 8.6;
  if (lower === 'semi_tractor') return 6.8;
  if (lower.startsWith('semi_container45')) return 15.5;
  return 8.6;
}

async function loadTruckTemplateGroup(
  paths: readonly string[],
  buildTemplate: (modelPath: string, variantName: string, gltfScene: THREE.Group) => THREE.Group
): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    paths.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      return buildTemplate(modelPath, variantName, gltf.scene);
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(res.value);
    } else {
      console.warn(`[taxiLoader] Failed to load ${paths[idx]}:`, res.reason);
    }
  });
  return loaded;
}

function buildLightTruckTemplate(
  modelPath: string,
  variantName: string,
  gltfScene: THREE.Group
): THREE.Group {
  const root = new THREE.Group();
  if (modelPath === TRUCK_MODEL_PATH) {
    root.name = 'Canter_Truck_Template';
    const size = centerAndGroundScene(gltfScene, Math.PI / 2, TRUCK_MODEL_SCALE);
    setupCanterMaterials(gltfScene);
    assignTruckHitbox(root, size);
    root.userData.truckVariant = 'canter';
  } else {
    root.name = `Truck_${variantName}_Template`;
    const size = normalizeByTargetLength(gltfScene, Math.PI, getLightTruckTargetLength(variantName));
    setupTruckTemplateMaterials(gltfScene);
    assignTruckHitbox(root, size);
    root.userData.truckVariant = variantName;
  }
  root.userData.isGltfTruck = true;
  root.add(gltfScene);
  return root;
}

/**
 * Loads primary light truck templates (Canter + key pickup/van variants) in parallel.
 */
export async function loadTruckTrafficTemplates(): Promise<THREE.Group[]> {
  return loadTruckTemplateGroup(TRUCK_MODEL_PATHS, buildLightTruckTemplate);
}

/**
 * Background-loads the remaining light truck (pickup/strada/van) GLB variants.
 */
export async function loadExtraTruckTrafficTemplates(): Promise<THREE.Group[]> {
  return loadTruckTemplateGroup(EXTRA_TRUCK_MODEL_PATHS, buildLightTruckTemplate);
}

function buildHeavyTruckTemplate(
  _modelPath: string,
  variantName: string,
  gltfScene: THREE.Group
): THREE.Group {
  const root = new THREE.Group();
  root.name = `HeavyTruck_${variantName}_Template`;
  const size = normalizeByTargetLength(gltfScene, Math.PI, getHeavyTruckTargetLength(variantName));
  setupTruckTemplateMaterials(gltfScene);
  assignTruckHitbox(root, size);
  root.userData.isGltfHeavyTruck = true;
  root.userData.heavyTruckVariant = variantName;
  root.add(gltfScene);
  return root;
}

/**
 * Loads heavy truck templates (dump truck, semi tractor, primary 45ft container) in parallel.
 */
export async function loadHeavyTruckTrafficTemplates(): Promise<THREE.Group[]> {
  return loadTruckTemplateGroup(HEAVY_TRUCK_MODEL_PATHS, buildHeavyTruckTemplate);
}

/**
 * Background-loads additional 45ft container color variants without delaying startup.
 */
export async function loadExtraHeavyTruckTrafficTemplates(): Promise<THREE.Group[]> {
  return loadTruckTemplateGroup(EXTRA_HEAVY_TRUCK_MODEL_PATHS, buildHeavyTruckTemplate);
}

export interface AnimatedTrafficTemplate {
  variant: string;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export type PedestrianTemplate = AnimatedTrafficTemplate;

export interface TrafficStreamCallbacks {
  onCar?: (template: THREE.Group) => void;
  onBus?: (template: THREE.Group) => void;
  onTruck?: (template: THREE.Group) => void;
  onHeavyTruck?: (template: THREE.Group) => void;
  onPedestrian?: (template: PedestrianTemplate) => void;
  shouldCancel?: () => boolean;
}

/**
 * Streams additional car, bus, light truck, heavy truck, and pedestrian variants
 * one by one with a 120ms pause between uploads so WebGL never hits a frame hitch.
 */
export async function streamExtraTrafficTemplates(
  callbacks: TrafficStreamCallbacks
): Promise<void> {
  const queue: Array<{
    kind: 'car' | 'bus' | 'truck' | 'heavy' | 'pedestrian';
    path: string;
  }> = [];
  const streams: Array<{
    kind: 'car' | 'bus' | 'truck' | 'heavy' | 'pedestrian';
    paths: readonly string[];
  }> = [
    { kind: 'pedestrian', paths: EXTRA_PEDESTRIAN_MODEL_PATHS },
    { kind: 'heavy', paths: EXTRA_HEAVY_TRUCK_MODEL_PATHS },
    { kind: 'car', paths: EXTRA_CAR_MODEL_PATHS },
    { kind: 'truck', paths: EXTRA_TRUCK_MODEL_PATHS },
    { kind: 'bus', paths: EXTRA_BUS_MODEL_PATHS }
  ];

  // Round-robin interleave so key archetypes (pedestrian, container, hatch, suv, pickup, van, ecoline)
  // land early, while irizar_i6 (last in EXTRA_BUS_MODEL_PATHS) finishes near the tail.
  const maxLen = Math.max(...streams.map((s) => s.paths.length));
  for (let i = 0; i < maxLen; i++) {
    for (const s of streams) {
      if (i < s.paths.length) {
        queue.push({ kind: s.kind, path: s.paths[i] });
      }
    }
  }

  const gltfLoader = getSharedTrafficGltfLoader();
  for (const item of queue) {
    if (callbacks.shouldCancel?.()) break;
    try {
      const gltf = await gltfLoader.loadAsync(item.path);
      if (callbacks.shouldCancel?.()) break;
      const variantName = getVariantNameFromPath(item.path);
      if (item.kind === 'car') {
        callbacks.onCar?.(buildCarTemplate(variantName, gltf.scene));
      } else if (item.kind === 'bus') {
        callbacks.onBus?.(buildBusVariantTemplate(item.path, gltf.scene));
      } else if (item.kind === 'truck') {
        callbacks.onTruck?.(buildLightTruckTemplate(item.path, variantName, gltf.scene));
      } else if (item.kind === 'heavy') {
        callbacks.onHeavyTruck?.(buildHeavyTruckTemplate(item.path, variantName, gltf.scene));
      } else {
        callbacks.onPedestrian?.(
          buildPedestrianTemplate(variantName, gltf.scene, gltf.animations)
        );
      }
    } catch (err) {
      console.warn(`[taxiLoader] Failed to stream ${item.path}:`, err);
    }
    if (callbacks.shouldCancel?.()) break;
    await new Promise<void>((resolve) => setTimeout(resolve, 120));
  }
}

/**
 * Loads the optimized Fuso Canter box truck GLB centered at X/Z=0, grounded at y=0,
 * rotated PI/2 around Y so its raw +X cab faces game forward -Z, and applies
 * polygonOffset + glass depthWrite fixes for distant visibility.
 */
export async function loadTruckTrafficTemplate(): Promise<THREE.Group | null> {
  const gltfLoader = getSharedTrafficGltfLoader();
  try {
    const gltf = await gltfLoader.loadAsync(TRUCK_MODEL_PATH);
    const root = new THREE.Group();
    root.name = 'Canter_Truck_Template';

    const size = centerAndGroundScene(gltf.scene, Math.PI / 2, TRUCK_MODEL_SCALE);
    setupCanterMaterials(gltf.scene);
    assignTruckHitbox(root, size);
    root.userData.isGltfTruck = true;
    root.userData.truckVariant = 'canter';

    root.add(gltf.scene);
    return root;
  } catch (err) {
    console.warn('[taxiLoader] Failed to load xe_tai_canter.glb, using fallback:', err);
    return null;
  }
}

function buildRecklessMotoTemplate(
  variantName: string,
  gltfScene: THREE.Group
): THREE.Group {
  const root = new THREE.Group();
  root.name = `RecklessMoto_${variantName}_Template`;

  normalizeByTargetLength(gltfScene, Math.PI, 2.22);

  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      (m): m is THREE.Material => Boolean(m)
    );
    const isGlassOrCornea = mats.some(
      (m) =>
        m.transparent ||
        /glass|window|windshield|windscreen|cornea|blinn8sg/i.test(m.name)
    );
    mesh.castShadow = !isGlassOrCornea;
    mesh.receiveShadow = true;

    for (const mat of mats) {
      if (isGlassOrCornea) {
        mat.depthWrite = false;
      }
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 1.25;
      }
    }
  });

  root.userData.isGltfRecklessMoto = true;
  root.userData.recklessMotoVariant = variantName;
  root.add(gltfScene);
  return root;
}

function createMappedCanvasTexture(
  sourceTex: THREE.Texture,
  maxDim: number,
  mapRgba: (
    rgba: Uint8ClampedArray,
    width: number,
    height: number
  ) => Uint8ClampedArray
): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const img = sourceTex.image as
    | (CanvasImageSource & { width?: number; height?: number })
    | undefined;
  if (!img || !img.width || !img.height) return null;

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const remapped = mapRgba(imgData.data, w, h);
    imgData.data.set(remapped);
    ctx.putImageData(imgData, 0, 0);
  } catch {
    return null;
  }

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.flipY = sourceTex.flipY;
  outTex.wrapS = sourceTex.wrapS;
  outTex.wrapT = sourceTex.wrapT;
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.needsUpdate = true;
  return outTex;
}

function createRecoloredCanvasTexture(
  sourceTex: THREE.Texture,
  livery: Pick<RecklessMotoLiverySpec, 'hueShiftDeg' | 'satScale' | 'lightShift'>,
  maxDim: number,
  blueBandOnly: boolean
): THREE.Texture | null {
  const opts: RecolorLiveryOptions = {
    hueShiftDeg: livery.hueShiftDeg,
    satScale: livery.satScale,
    lightShift: livery.lightShift,
    blueBandOnly
  };
  return createMappedCanvasTexture(sourceTex, maxDim, (rgba) =>
    recolorBlueLiveryRgba(rgba, opts)
  );
}

function createScooterRecoloredTexture(
  sourceTex: THREE.Texture,
  livery: ScooterLiverySpec,
  maxDim = 512
): THREE.Texture | null {
  return createMappedCanvasTexture(sourceTex, maxDim, (rgba, w, h) =>
    recolorNeutralScooterRgba(rgba, w, h, livery)
  );
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function createFabricPatternTexture(
  baseHex: number,
  accentHex: number,
  pattern: BlousePatternStyle
): THREE.Texture | null {
  if (pattern === 'solid' || typeof document === 'undefined') return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = hexToCss(baseHex);
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = hexToCss(accentHex);
  ctx.strokeStyle = hexToCss(accentHex);

  if (pattern === 'polka_dot') {
    for (let y = 16; y < size; y += 32) {
      const rowOffset = Math.floor(y / 32) % 2 === 1 ? 16 : 0;
      for (let x = 16 + rowOffset; x < size + 16; x += 32) {
        ctx.beginPath();
        ctx.arc(x % size, y, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'stripes') {
    ctx.globalAlpha = 0.78;
    for (let x = 0; x < size; x += 16) {
      ctx.fillRect(x, 0, 5, size);
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'plaid') {
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < size; i += 32) {
      ctx.fillRect(i, 0, 9, size);
      ctx.fillRect(0, i, size, 9);
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'brocade') {
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.72;
    for (let y = 16; y < size; y += 32) {
      for (let x = 16; x < size; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x + 9, y);
        ctx.lineTo(x, y + 9);
        ctx.lineTo(x - 9, y);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRecklessMotoLiveryVariant(
  baseTemplate: THREE.Group,
  livery: RecklessMotoLiverySpec
): THREE.Group {
  if (livery.hueShiftDeg === 0) {
    baseTemplate.name = `RecklessMoto_${livery.id}_Template`;
    baseTemplate.userData.recklessMotoVariant = livery.id;
    baseTemplate.userData.isGltfRecklessMoto = true;
    return baseTemplate;
  }

  const variantRoot = baseTemplate.clone(true);
  variantRoot.name = `RecklessMoto_${livery.id}_Template`;
  variantRoot.userData = {
    ...baseTemplate.userData,
    isGltfRecklessMoto: true,
    recklessMotoVariant: livery.id
  };

  const matCache = new Map<THREE.Material, THREE.Material>();
  const texCache = new Map<string, THREE.Texture | null>();

  const cloneForMat = (srcMat: THREE.Material): THREE.Material => {
    const existing = matCache.get(srcMat);
    if (existing) return existing;

    const lower = srcMat.name.toLowerCase();
    const isBikeAtlas = lower.includes('bike_atlas');
    const isSuit = lower.includes('suite');
    const isAccent = lower.includes('blinn19sg');
    const isShoe = lower.includes('shoe');
    const isHair = lower.includes('wolf3d_hair');

    if (!isBikeAtlas && !isSuit && !isAccent && !isShoe && !isHair) {
      return srcMat;
    }

    const cloned = srcMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (isBikeAtlas && cloned.map) {
        const key = `bike_${cloned.map.uuid}`;
        let tex = texCache.get(key);
        if (tex === undefined) {
          tex = createRecoloredCanvasTexture(cloned.map, livery, 512, true);
          texCache.set(key, tex);
        }
        if (tex) cloned.map = tex;
      } else if (isSuit && cloned.map) {
        const key = `suit_${cloned.map.uuid}`;
        let tex = texCache.get(key);
        if (tex === undefined) {
          tex = createRecoloredCanvasTexture(cloned.map, livery, 256, false);
          texCache.set(key, tex);
        }
        if (tex) cloned.map = tex;
      } else if (isAccent && livery.accentHex !== null) {
        cloned.color.setHex(livery.accentHex);
      } else if (isShoe && livery.shoeHex !== null) {
        cloned.color.setHex(livery.shoeHex);
      } else if (isHair && livery.hairHex !== null) {
        cloned.color.setHex(livery.hairHex);
      }
      cloned.needsUpdate = true;
    }

    matCache.set(srcMat, cloned);
    return cloned;
  };

  variantRoot.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => (m ? cloneForMat(m) : m));
    } else if (mesh.material) {
      mesh.material = cloneForMat(mesh.material);
    }
  });

  return variantRoot;
}

/**
 * Loads reckless sport-motorbike (racing_boy_yamaha) GLB templates normalized
 * to real-world length (2.22m), grounded at y = 0, facing game forward -Z,
 * expanded into 6 distinct street-racing color liveries.
 */
export async function loadRecklessMotoTrafficTemplates(): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    RECKLESS_MOTO_MODEL_PATHS.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      const baseTemplate = buildRecklessMotoTemplate(variantName, gltf.scene);
      return RECKLESS_MOTO_LIVERIES.map((livery) =>
        createRecklessMotoLiveryVariant(baseTemplate, livery)
      );
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(...res.value);
    } else {
      console.warn(
        `[taxiLoader] Failed to load ${RECKLESS_MOTO_MODEL_PATHS[idx]}:`,
        res.reason
      );
    }
  });
  return loaded;
}

function buildPedestrianTemplate(
  variantName: string,
  gltfScene: THREE.Group,
  animations: THREE.AnimationClip[]
): PedestrianTemplate {
  const root = new THREE.Group();
  root.name = `Pedestrian_${variantName}_Template`;

  gltfScene.rotation.y = Math.PI;
  gltfScene.scale.setScalar(1);
  gltfScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltfScene);
  const center = box.getCenter(new THREE.Vector3());
  gltfScene.position.set(-center.x, 0, -center.z);
  gltfScene.updateMatrixWorld(true);

  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 0.95;
      }
    }
  });

  root.userData.isGltfPedestrian = true;
  root.userData.pedestrianVariant = variantName;
  root.add(gltfScene);

  return {
    variant: variantName,
    scene: root,
    animations
  };
}

/**
 * Loads primary walking pedestrian GLB templates in parallel, oriented to face -Z
 * and keeping their skinned skeleton + "Walk" animation clip intact.
 */
export async function loadPedestrianTrafficTemplates(): Promise<PedestrianTemplate[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    PEDESTRIAN_MODEL_PATHS.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      return buildPedestrianTemplate(variantName, gltf.scene, gltf.animations);
    })
  );

  const loaded: PedestrianTemplate[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(res.value);
    } else {
      console.warn(
        `[taxiLoader] Failed to load ${PEDESTRIAN_MODEL_PATHS[idx]}:`,
        res.reason
      );
    }
  });
  return loaded;
}

export const SCOOTER_TARGET_LENGTH = 1.55;

function buildScooterBaseTemplate(
  variantName: string,
  gltfScene: THREE.Group
): THREE.Group {
  const root = new THREE.Group();
  root.name = `Motorbike_${variantName}_Template`;

  normalizeByTargetLength(gltfScene, Math.PI, SCOOTER_TARGET_LENGTH);

  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 1.2;
      }
    }
  });

  root.userData.isGltfMotorbike = true;
  root.userData.motorbikeVariant = variantName;
  root.add(gltfScene);
  return root;
}

function createScooterLiveryVariant(
  baseTemplate: THREE.Group,
  livery: ScooterLiverySpec
): THREE.Group {
  const variantRoot = baseTemplate.clone(true);
  variantRoot.name = `Motorbike_${livery.id}_Template`;
  variantRoot.userData = {
    ...baseTemplate.userData,
    isGltfMotorbike: true,
    motorbikeVariant: livery.id
  };

  const matCache = new Map<THREE.Material, THREE.Material>();
  const texCache = new Map<string, THREE.Texture | null>();

  const cloneForMat = (srcMat: THREE.Material): THREE.Material => {
    const existing = matCache.get(srcMat);
    if (existing) return existing;

    const lower = srcMat.name.toLowerCase();
    const isScooterBody = lower.includes('material_01');
    const isHelmet = lower.includes('helmet_mat');
    const isRider = lower.includes('man1_mat');

    if (!isScooterBody && !isHelmet && !isRider) {
      return srcMat;
    }

    const cloned = srcMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (isScooterBody && cloned.map) {
        const key = `scooter_${cloned.map.uuid}`;
        let tex = texCache.get(key);
        if (tex === undefined) {
          tex = createScooterRecoloredTexture(cloned.map, livery, 512);
          texCache.set(key, tex);
        }
        if (tex) {
          cloned.map = tex;
        } else {
          cloned.color.setHex(livery.bodyHex);
        }
      } else if (isHelmet) {
        cloned.color.setHex(livery.helmetHex);
        cloned.roughness = livery.helmetRoughness;
      } else if (
        isRider &&
        cloned.map &&
        livery.riderJacketHueShiftDeg !== 0
      ) {
        const key = `rider_${cloned.map.uuid}`;
        let tex = texCache.get(key);
        if (tex === undefined) {
          tex = createRecoloredCanvasTexture(
            cloned.map,
            {
              hueShiftDeg: livery.riderJacketHueShiftDeg,
              satScale: 1.05,
              lightShift: 0
            },
            256,
            true
          );
          texCache.set(key, tex);
        }
        if (tex) cloned.map = tex;
      }
      cloned.needsUpdate = true;
    }

    matCache.set(srcMat, cloned);
    return cloned;
  };

  variantRoot.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => (m ? cloneForMat(m) : m));
    } else if (mesh.material) {
      mesh.material = cloneForMat(mesh.material);
    }
  });

  return variantRoot;
}

/**
 * Loads scooter-with-rider (`scooter_rider.glb`) GLB templates normalized
 * to compact scooter length (1.55m, matching player bike height/width proportions),
 * grounded at y = 0, facing -Z, and expands into 8 Hanoi street colorways and decal patterns.
 */
export async function loadMotorbikeTrafficTemplates(): Promise<THREE.Group[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const results = await Promise.allSettled(
    MOTORBIKE_MODEL_PATHS.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      const baseTemplate = buildScooterBaseTemplate(variantName, gltf.scene);
      return SCOOTER_LIVERIES.map((livery) =>
        createScooterLiveryVariant(baseTemplate, livery)
      );
    })
  );

  const loaded: THREE.Group[] = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      loaded.push(...res.value);
    } else {
      console.warn(
        `[taxiLoader] Failed to load ${MOTORBIKE_MODEL_PATHS[idx]}:`,
        res.reason
      );
    }
  });
  return loaded;
}

function computeStaticMeshBox(gltfScene: THREE.Group): THREE.Box3 {
  const box = new THREE.Box3();
  const childBox = new THREE.Box3();
  let foundStatic = false;
  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) return;
    childBox.setFromObject(child);
    if (!childBox.isEmpty()) {
      box.union(childBox);
      foundStatic = true;
    }
  });
  if (!foundStatic) {
    box.setFromObject(gltfScene);
  }
  return box;
}

function normalizeAnimatedBicycle(
  gltfScene: THREE.Group,
  yaw: number,
  targetLength: number
): void {
  gltfScene.rotation.y = yaw;
  gltfScene.scale.setScalar(1);
  gltfScene.updateMatrixWorld(true);
  const rawBox = computeStaticMeshBox(gltfScene);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const scale = targetLength / Math.max(0.01, rawSize.z);
  gltfScene.scale.setScalar(scale);
  gltfScene.updateMatrixWorld(true);
  const scaledBox = computeStaticMeshBox(gltfScene);
  const center = scaledBox.getCenter(new THREE.Vector3());
  gltfScene.position.set(-center.x, -scaledBox.min.y, -center.z);
  gltfScene.updateMatrixWorld(true);

  gltfScene.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 1.05;
        if (/braid|eyebrow|eyelashes/i.test(mat.name)) {
          mat.alphaTest = 0.25;
          mat.transparent = false;
          mat.side = THREE.DoubleSide;
          mat.needsUpdate = true;
        }
      }
    }
  });
}

function cloneMaterialOverrides(
  root: THREE.Group,
  resolveMat: (srcMat: THREE.Material) => THREE.Material
): void {
  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => (m ? resolveMat(m) : m));
    } else if (mesh.material) {
      mesh.material = resolveMat(mesh.material);
    }
  });
}

function createXeHoaLiveryVariant(
  baseRoot: THREE.Group,
  animations: THREE.AnimationClip[],
  livery: XeHoaLiverySpec
): AnimatedTrafficTemplate {
  const variantRoot = SkeletonUtils.clone(baseRoot) as THREE.Group;
  variantRoot.name = `Bicycle_${livery.id}_Template`;
  variantRoot.userData = {
    ...baseRoot.userData,
    isGltfBicycle: true,
    bicycleVariant: livery.id,
    vehicleAnimBaseSpeed: 10
  };

  const matCache = new Map<THREE.Material, THREE.Material>();
  let blouseTex: THREE.Texture | null | undefined;

  cloneMaterialOverrides(variantRoot, (srcMat) => {
    const existing = matCache.get(srcMat);
    if (existing) return existing;

    const name = srcMat.name;
    const flowerHex = livery.flowerColors[name];
    const isBlouse = /female_elegantsuit01/i.test(name);
    const isPants = /female_casualsuit01/i.test(name);
    const isFrame = name === 'XD_Khung';
    const isRim = name === 'XD_Vanh_Vang';
    const isBasket = name === 'XD_Sot_Xanh';
    const isHatStrap = name === 'Quai_Non_Mat';
    const isKraft = name === 'XD_Giay_Kraft';

    if (
      flowerHex === undefined &&
      !isBlouse &&
      !isPants &&
      !isFrame &&
      !isRim &&
      !isBasket &&
      !isHatStrap &&
      !isKraft
    ) {
      return srcMat;
    }

    const cloned = srcMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (isBlouse) {
        if (blouseTex === undefined) {
          blouseTex = createFabricPatternTexture(
            livery.blouseHex,
            livery.blouseAccentHex,
            livery.blousePattern
          );
        }
        if (blouseTex) {
          cloned.map = blouseTex;
          cloned.color.setHex(0xffffff);
        } else {
          cloned.map = null;
          cloned.color.setHex(livery.blouseHex);
        }
      } else if (isPants) {
        cloned.color.setHex(livery.pantsHex);
      } else if (isFrame) {
        cloned.color.setHex(livery.frameHex);
      } else if (isRim) {
        cloned.color.setHex(livery.rimHex);
      } else if (isBasket) {
        cloned.color.setHex(livery.basketHex);
      } else if (isHatStrap) {
        cloned.color.setHex(livery.hatStrapHex);
      } else if (isKraft) {
        cloned.color.setHex(livery.kraftHex);
      } else if (flowerHex !== undefined) {
        cloned.color.setHex(flowerHex);
      }
      cloned.needsUpdate = true;
    }

    matCache.set(srcMat, cloned);
    return cloned;
  });

  return {
    variant: livery.id,
    scene: variantRoot,
    animations
  };
}

function createBicycleRiderLiveryVariant(
  baseRoot: THREE.Group,
  animations: THREE.AnimationClip[],
  livery: BicycleRiderLiverySpec
): AnimatedTrafficTemplate {
  const variantRoot = SkeletonUtils.clone(baseRoot) as THREE.Group;
  variantRoot.name = `Bicycle_${livery.id}_Template`;
  variantRoot.userData = {
    ...baseRoot.userData,
    isGltfBicycle: true,
    bicycleVariant: livery.id,
    vehicleAnimBaseSpeed: 10
  };

  const matCache = new Map<THREE.Material, THREE.Material>();
  let recoloredBodyTex: THREE.Texture | null | undefined;

  cloneMaterialOverrides(variantRoot, (srcMat) => {
    const existing = matCache.get(srcMat);
    if (existing) return existing;

    const name = srcMat.name;
    const isPaint1 = name === 'paint1';
    const isPaint2 = name === 'paint2';
    const isCable = name === 'kabel';
    const isSaddle = name === 'Leather';
    const isHair = name === 'Hair_Short';
    const isShoes = /Shoes05/i.test(name);
    const isBody = /Young_caucasian_female/i.test(name);

    if (
      !isPaint1 &&
      !isPaint2 &&
      !isCable &&
      !isSaddle &&
      !isHair &&
      !isShoes &&
      !isBody
    ) {
      return srcMat;
    }

    const cloned = srcMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (isPaint1) {
        cloned.color.setHex(livery.frameHex);
      } else if (isPaint2) {
        cloned.color.setHex(livery.frameAccentHex);
      } else if (isCable) {
        cloned.color.setHex(livery.cableHex);
      } else if (isSaddle) {
        cloned.color.setHex(livery.saddleHex);
      } else if (isHair) {
        cloned.color.setHex(livery.hairHex);
      } else if (isShoes) {
        cloned.color.setHex(livery.shoeTintHex);
      } else if (isBody && cloned.map && livery.jerseyHueShiftDeg !== 0) {
        if (recoloredBodyTex === undefined) {
          recoloredBodyTex = createRecoloredCanvasTexture(
            cloned.map,
            {
              hueShiftDeg: livery.jerseyHueShiftDeg,
              satScale: 1.06,
              lightShift: 0
            },
            512,
            true
          );
        }
        if (recoloredBodyTex) {
          cloned.map = recoloredBodyTex;
        }
      }
      cloned.needsUpdate = true;
    }

    matCache.set(srcMat, cloned);
    return cloned;
  });

  return {
    variant: livery.id,
    scene: variantRoot,
    animations
  };
}

/**
 * Loads animated bicycle traffic GLBs (`xehoa_dapxe.glb` & `rider_male_bike.glb`),
 * grounds their wheels at y = 0, faces -Z, preserves their skeletal pedaling clips,
 * and expands them into colorful Hanoi variants & patterned outfits interleaved together.
 */
export async function loadBicycleTrafficTemplates(): Promise<AnimatedTrafficTemplate[]> {
  const gltfLoader = getSharedTrafficGltfLoader();
  const perFileGroups: AnimatedTrafficTemplate[][] = [];

  const results = await Promise.allSettled(
    BICYCLE_MODEL_PATHS.map(async (modelPath) => {
      const variantName = getVariantNameFromPath(modelPath);
      const gltf = await gltfLoader.loadAsync(modelPath);
      const isXeHoa = variantName.toLowerCase().includes('xehoa');

      const baseRoot = new THREE.Group();
      baseRoot.name = `Bicycle_${variantName}_Base`;
      normalizeAnimatedBicycle(
        gltf.scene,
        isXeHoa ? 0 : Math.PI,
        isXeHoa ? 2.15 : 1.88
      );
      baseRoot.userData.isGltfBicycle = true;
      baseRoot.add(gltf.scene);

      if (isXeHoa) {
        return XEHOA_LIVERIES.map((livery) =>
          createXeHoaLiveryVariant(baseRoot, gltf.animations, livery)
        );
      }
      return BICYCLE_RIDER_LIVERIES.map((livery) =>
        createBicycleRiderLiveryVariant(baseRoot, gltf.animations, livery)
      );
    })
  );

  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      perFileGroups.push(res.value);
    } else {
      console.warn(
        `[taxiLoader] Failed to load ${BICYCLE_MODEL_PATHS[idx]}:`,
        res.reason
      );
    }
  });

  // Interleave Xe Hoa & Male Cyclist variants so traffic cycles naturally between both silhouettes
  const interleaved: AnimatedTrafficTemplate[] = [];
  const maxLen = perFileGroups.reduce((m, g) => Math.max(m, g.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const group of perFileGroups) {
      if (i < group.length) {
        interleaved.push(group[i]);
      }
    }
  }
  return interleaved;
}
