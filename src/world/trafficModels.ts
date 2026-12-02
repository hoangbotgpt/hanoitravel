import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HANOI_PALETTE } from '../config/artPalette.ts';
import { OBSTACLE_TYPES, type ObstacleTypeId } from '../config/gameConfig.ts';
import type { AnimatedTrafficTemplate, PedestrianTemplate } from './taxiLoader.ts';

function createHeadlessTexture(r: number, g: number, b: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBusSignTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return createHeadlessTexture(24, 26, 29);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#181a1d';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#f59f00';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 56);
    ctx.fillStyle = '#ff3b30';
    ctx.font = 'bold 42px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('14', 64, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTaxiRoofTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return createHeadlessTexture(255, 243, 191);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff3bf';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#22272a';
    ctx.font = 'bold 34px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAXI', 64, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Shared geometry/material pool for all Hanoi traffic & obstacle types:
 * motorbike, reckless_moto, flower_bike, vendor, tourist, office_worker,
 * car, taxi (VF e34 Xanh SM), bus, truck (1.9T Canter), and heavy_truck.
 * Every mesh is grounded at y = 0, centered in X/Z, facing -Z.
 */
export class TrafficVisualPool {
  private readonly pools: Record<ObstacleTypeId, THREE.Group[]> = {
    motorbike: [],
    reckless_moto: [],
    flower_bike: [],
    vendor: [],
    tourist: [],
    office_worker: [],
    car: [],
    taxi: [],
    bus: [],
    truck: [],
    heavy_truck: []
  };

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly mats: Record<string, THREE.Material>;
  private readonly geos: Record<string, THREE.BufferGeometry>;
  private taxiTemplate: THREE.Group | null = null;
  private busTemplates: THREE.Group[] = [];
  private busTemplateCursor = 0;
  private carTemplates: THREE.Group[] = [];
  private carTemplateCursor = 0;
  private truckTemplates: THREE.Group[] = [];
  private truckTemplateCursor = 0;
  private heavyTruckTemplates: THREE.Group[] = [];
  private heavyTruckTemplateCursor = 0;
  private recklessMotoTemplates: THREE.Group[] = [];
  private recklessMotoTemplateCursor = 0;
  private motorbikeTemplates: THREE.Group[] = [];
  private motorbikeTemplateCursor = 0;
  private bicycleTemplates: AnimatedTrafficTemplate[] = [];
  private bicycleTemplateCursor = 0;
  private pedestrianTemplates: PedestrianTemplate[] = [];
  private pedestrianTemplateCursor = 0;
  private readonly pedestrianMixers: THREE.AnimationMixer[] = [];
  private readonly vehicleMixers: THREE.AnimationMixer[] = [];
  private motorbikeColorVariant = 0;
  private carColorVariant = 0;
  private truckVariant = 0;
  private pedestrianVariant = 0;
  private heavyTruckVariant = 0;

  constructor() {
    const track = <T extends { dispose: () => void }>(res: T): T => {
      this.disposables.push(res);
      return res;
    };

    const busLedTex = track(createBusSignTexture());
    const taxiSignTex = track(createTaxiRoofTexture());

    this.mats = {
      tire: track(new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.85 })),
      chrome: track(
        new THREE.MeshStandardMaterial({
          color: 0xd8dce0,
          roughness: 0.2,
          metalness: 0.88,
          envMapIntensity: 1.4
        })
      ),
      glass: track(
        new THREE.MeshStandardMaterial({
          color: 0x243442,
          roughness: 0.14,
          metalness: 0.55,
          envMapIntensity: 1.5
        })
      ),
      tailRed: track(new THREE.MeshBasicMaterial({ color: HANOI_PALETTE.busLedRed })),
      headLight: track(new THREE.MeshBasicMaterial({ color: HANOI_PALETTE.taxiRoofLight })),
      skin: track(new THREE.MeshStandardMaterial({ color: 0xe3b18a, roughness: 0.78 })),
      pants: track(new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.85 })),
      // Motorbike variants
      motoRed: track(
        new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.34, metalness: 0.28, envMapIntensity: 1.2 })
      ),
      motoCream: track(
        new THREE.MeshStandardMaterial({
          color: HANOI_PALETTE.oldQuarterCream,
          roughness: 0.38,
          metalness: 0.2,
          envMapIntensity: 1.2
        })
      ),
      motoTeal: track(
        new THREE.MeshStandardMaterial({
          color: HANOI_PALETTE.shutterTeal,
          roughness: 0.36,
          metalness: 0.26,
          envMapIntensity: 1.2
        })
      ),
      helmetWhite: track(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.35 })),
      helmetBlue: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.busBlue, roughness: 0.35 })),
      shirtNavy: track(new THREE.MeshStandardMaterial({ color: 0x2d4868, roughness: 0.8 })),
      shirtCream: track(new THREE.MeshStandardMaterial({ color: 0xe8d9be, roughness: 0.8 })),
      // Flower bike
      bikeFrame: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.shutterTealDark, roughness: 0.5 })),
      newspaper: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.oldQuarterCream, roughness: 0.88 })),
      lotusPink: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.flowerLotusPink, roughness: 0.75 })),
      sunYellow: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.flowerSunYellow, roughness: 0.72 })),
      flowerWhite: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.flowerWhite, roughness: 0.72 })),
      foliage: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.foliageGreen, roughness: 0.85 })),
      // Vendor
      conicalHat: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.conicalHatStraw, roughness: 0.82 })),
      bamboo: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.basketBamboo, roughness: 0.85 })),
      vendorTunic: track(new THREE.MeshStandardMaterial({ color: 0x9e3e2d, roughness: 0.82 })),
      // Car / Taxi
      taxiYellow: track(
        new THREE.MeshStandardMaterial({
          color: HANOI_PALETTE.taxiYellow,
          roughness: 0.32,
          metalness: 0.3,
          envMapIntensity: 1.3
        })
      ),
      taxiSilver: track(
        new THREE.MeshStandardMaterial({
          color: HANOI_PALETTE.taxiSilver,
          roughness: 0.28,
          metalness: 0.45,
          envMapIntensity: 1.35
        })
      ),
      carNavy: track(
        new THREE.MeshStandardMaterial({
          color: 0x2b3e56,
          roughness: 0.3,
          metalness: 0.42,
          envMapIntensity: 1.35
        })
      ),
      carPearl: track(
        new THREE.MeshStandardMaterial({
          color: 0xeae7de,
          roughness: 0.28,
          metalness: 0.32,
          envMapIntensity: 1.35
        })
      ),
      taxiRoofSign: track(new THREE.MeshBasicMaterial({ map: taxiSignTex })),
      xanhSmCyan: track(
        new THREE.MeshStandardMaterial({
          color: 0x008076,
          roughness: 0.22,
          metalness: 0.24,
          envMapIntensity: 1.3
        })
      ),
      // Bus #14 & Cargo Truck
      busBlue: track(
        new THREE.MeshStandardMaterial({
          color: HANOI_PALETTE.busBlue,
          roughness: 0.38,
          metalness: 0.22,
          envMapIntensity: 1.1
        })
      ),
      busWhite: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.busWhite, roughness: 0.42 })),
      busStripe: track(new THREE.MeshStandardMaterial({ color: HANOI_PALETTE.busStripeYellow, roughness: 0.42 })),
      busLed: track(new THREE.MeshBasicMaterial({ map: busLedTex })),
      truckCabBlue: track(
        new THREE.MeshStandardMaterial({
          color: 0x1e5c94,
          roughness: 0.34,
          metalness: 0.32,
          envMapIntensity: 1.25
        })
      ),
      truckCabWhite: track(
        new THREE.MeshStandardMaterial({
          color: 0xece9e0,
          roughness: 0.36,
          metalness: 0.2,
          envMapIntensity: 1.2
        })
      ),
      truckCargoSilver: track(
        new THREE.MeshStandardMaterial({
          color: 0xd4d9de,
          roughness: 0.42,
          metalness: 0.48,
          envMapIntensity: 1.25
        })
      ),
      truckCargoCanvas: track(
        new THREE.MeshStandardMaterial({
          color: 0x2f6b55,
          roughness: 0.78,
          metalness: 0.08
        })
      ),
      truckStripeAmber: track(
        new THREE.MeshStandardMaterial({
          color: 0xe8ad28,
          roughness: 0.45
        })
      ),
      truckRib: track(
        new THREE.MeshStandardMaterial({
          color: 0x5c646d,
          roughness: 0.55,
          metalness: 0.35
        })
      ),
      // Reckless sport motorbike
      sportBlack: track(
        new THREE.MeshStandardMaterial({
          color: 0x181b20,
          roughness: 0.28,
          metalness: 0.48,
          envMapIntensity: 1.35
        })
      ),
      sportCrimson: track(
        new THREE.MeshStandardMaterial({
          color: 0xd92626,
          roughness: 0.26,
          metalness: 0.35,
          envMapIntensity: 1.4
        })
      ),
      warningBlinker: track(
        new THREE.MeshStandardMaterial({
          color: 0xffaa00,
          emissive: new THREE.Color(0xff9500),
          emissiveIntensity: 0.6,
          roughness: 0.25
        })
      ),
      // Tourist & Office Worker pedestrians
      touristCoral: track(
        new THREE.MeshStandardMaterial({ color: 0xe66a4c, roughness: 0.78 })
      ),
      touristSky: track(
        new THREE.MeshStandardMaterial({ color: 0x3b8ec2, roughness: 0.78 })
      ),
      touristShorts: track(
        new THREE.MeshStandardMaterial({ color: 0xc8b288, roughness: 0.85 })
      ),
      backpackOlive: track(
        new THREE.MeshStandardMaterial({ color: 0x4b5d3b, roughness: 0.84 })
      ),
      officeShirtWhite: track(
        new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.72 })
      ),
      officeShirtBlue: track(
        new THREE.MeshStandardMaterial({ color: 0xc2d8eb, roughness: 0.72 })
      ),
      briefcaseLeather: track(
        new THREE.MeshStandardMaterial({ color: 0x4e3222, roughness: 0.62, metalness: 0.12 })
      ),
      hairDark: track(
        new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.88 })
      ),
      // Heavy multi-axle container truck (6-lane only)
      containerBlue: track(
        new THREE.MeshStandardMaterial({
          color: 0x1e4d7a,
          roughness: 0.52,
          metalness: 0.38,
          envMapIntensity: 1.15
        })
      ),
      containerRust: track(
        new THREE.MeshStandardMaterial({
          color: 0x993e2b,
          roughness: 0.56,
          metalness: 0.34,
          envMapIntensity: 1.1
        })
      ),
      heavyCabRed: track(
        new THREE.MeshStandardMaterial({
          color: 0xb83328,
          roughness: 0.32,
          metalness: 0.34,
          envMapIntensity: 1.3
        })
      ),
      heavyCabWhite: track(
        new THREE.MeshStandardMaterial({
          color: 0xedeae2,
          roughness: 0.34,
          metalness: 0.25,
          envMapIntensity: 1.25
        })
      )
    };

    const motoWheel = track(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 12));
    motoWheel.rotateZ(Math.PI / 2);

    const bikeWheel = track(new THREE.TorusGeometry(0.32, 0.032, 6, 14));
    bikeWheel.rotateY(Math.PI / 2);

    const carWheel = track(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 14));
    carWheel.rotateZ(Math.PI / 2);

    const busWheel = track(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14));
    busWheel.rotateZ(Math.PI / 2);

    this.geos = {
      box: track(new THREE.BoxGeometry(1, 1, 1)),
      sphere: track(new THREE.SphereGeometry(1, 10, 8)),
      cyl: track(new THREE.CylinderGeometry(1, 1, 1, 10)),
      cone: track(new THREE.ConeGeometry(1, 1, 12)),
      motoWheel,
      bikeWheel,
      carWheel,
      busWheel,
      plane: track(new THREE.PlaneGeometry(1, 1))
    };

    this.prewarm();
  }

  private prewarm(): void {
    const counts: Record<ObstacleTypeId, number> = {
      motorbike: 10,
      reckless_moto: 4,
      flower_bike: 5,
      vendor: 4,
      tourist: 4,
      office_worker: 4,
      car: 12,
      taxi: 3,
      bus: 8,
      truck: 8,
      heavy_truck: 5
    };
    (Object.keys(counts) as ObstacleTypeId[]).forEach((type) => {
      for (let i = 0; i < counts[type]; i++) {
        this.pools[type].push(this.createVisual(type));
      }
    });
  }

  public hasTaxiTemplate(): boolean {
    return this.taxiTemplate !== null;
  }

  public hasCarTemplates(): boolean {
    return this.carTemplates.length > 0;
  }

  public hasBusTemplate(): boolean {
    return this.busTemplates.length > 0;
  }

  public hasTruckTemplate(): boolean {
    return this.truckTemplates.length > 0;
  }

  public hasHeavyTruckTemplate(): boolean {
    return this.heavyTruckTemplates.length > 0;
  }

  public hasRecklessMotoTemplate(): boolean {
    return this.recklessMotoTemplates.length > 0;
  }

  public hasMotorbikeTemplates(): boolean {
    return this.motorbikeTemplates.length > 0;
  }

  public hasBicycleTemplates(): boolean {
    return this.bicycleTemplates.length > 0;
  }

  public hasPedestrianTemplates(): boolean {
    return this.pedestrianTemplates.length > 0;
  }

  public setTaxiTemplate(template: THREE.Group): void {
    this.taxiTemplate = template;
    this.pools.taxi = [];
    for (let i = 0; i < 3; i++) {
      this.pools.taxi.push(this.cloneTaxiFromTemplate(template));
    }
  }

  public setCarTemplates(templates: THREE.Group[]): void {
    this.carTemplates = [...templates];
    this.carTemplateCursor = 0;
    this.pools.car = [];
    if (this.carTemplates.length === 0) return;
    for (let i = 0; i < 16; i++) {
      const tpl = this.carTemplates[i % this.carTemplates.length];
      const clone = tpl.clone(true);
      clone.userData = { ...tpl.userData, isGltfCar: true };
      this.pools.car.push(clone);
    }
  }

  public addCarTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.carTemplates.push(...templates);
    for (const tpl of templates) {
      const clone = tpl.clone(true);
      clone.userData = { ...tpl.userData, isGltfCar: true };
      const insertIdx = Math.floor(this.pools.car.length * 0.75);
      this.pools.car.splice(insertIdx, 0, clone);
    }
  }

  public setBusTemplates(templates: THREE.Group[]): void {
    this.busTemplates = [...templates];
    this.busTemplateCursor = 0;
    this.pools.bus = [];
    if (this.busTemplates.length === 0) return;
    for (let i = 0; i < 10; i++) {
      const tpl = this.busTemplates[i % this.busTemplates.length];
      const clone = tpl.clone(true);
      clone.userData.isGltfBus = true;
      this.pools.bus.push(clone);
    }
  }

  public setBusTemplate(template: THREE.Group): void {
    this.setBusTemplates([template]);
  }

  public addBusTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.busTemplates.push(...templates);
    for (const tpl of templates) {
      const frontClone = tpl.clone(true);
      frontClone.userData.isGltfBus = true;
      this.pools.bus.unshift(frontClone);

      const midClone = tpl.clone(true);
      midClone.userData.isGltfBus = true;
      const midIdx = Math.floor(this.pools.bus.length * 0.5);
      this.pools.bus.splice(midIdx, 0, midClone);
    }
  }

  private cloneTruckTemplate(
    template: THREE.Group,
    flagKey: 'isGltfTruck' | 'isGltfHeavyTruck'
  ): THREE.Group {
    const clone = template.clone(true);
    clone.userData = { ...template.userData, [flagKey]: true };
    return clone;
  }

  public setTruckTemplates(templates: THREE.Group[]): void {
    this.truckTemplates = [...templates];
    this.truckTemplateCursor = 0;
    this.pools.truck = [];
    if (this.truckTemplates.length === 0) return;
    for (let i = 0; i < 12; i++) {
      const tpl = this.truckTemplates[i % this.truckTemplates.length];
      this.pools.truck.push(this.cloneTruckTemplate(tpl, 'isGltfTruck'));
    }
  }

  public addTruckTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.truckTemplates.push(...templates);
    for (const tpl of templates) {
      const clone = this.cloneTruckTemplate(tpl, 'isGltfTruck');
      const insertIdx = Math.floor(this.pools.truck.length * 0.75);
      this.pools.truck.splice(insertIdx, 0, clone);
    }
  }

  public setTruckTemplate(template: THREE.Group): void {
    this.setTruckTemplates([template]);
  }

  public setHeavyTruckTemplates(templates: THREE.Group[]): void {
    this.heavyTruckTemplates = [...templates];
    this.heavyTruckTemplateCursor = 0;
    this.pools.heavy_truck = [];
    if (this.heavyTruckTemplates.length === 0) return;
    for (let i = 0; i < 10; i++) {
      const tpl = this.heavyTruckTemplates[i % this.heavyTruckTemplates.length];
      this.pools.heavy_truck.push(this.cloneTruckTemplate(tpl, 'isGltfHeavyTruck'));
    }
  }

  public addHeavyTruckTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.heavyTruckTemplates.push(...templates);
    for (const tpl of templates) {
      const clone = this.cloneTruckTemplate(tpl, 'isGltfHeavyTruck');
      const insertIdx = Math.floor(this.pools.heavy_truck.length * 0.65);
      this.pools.heavy_truck.splice(insertIdx, 0, clone);
    }
  }

  private cloneRecklessMotoTemplate(template: THREE.Group): THREE.Group {
    const clone = template.clone(true);
    const warningBlinkers: THREE.Mesh[] = [];
    for (const sx of [-0.24, 0.24]) {
      const rearPod = new THREE.Mesh(this.geos.box, this.mats.warningBlinker);
      rearPod.scale.set(0.08, 0.055, 0.055);
      rearPod.position.set(sx, 0.84, 0.94);
      rearPod.visible = false;
      clone.add(rearPod);
      warningBlinkers.push(rearPod);
    }
    for (const sx of [-0.26, 0.26]) {
      const frontPod = new THREE.Mesh(this.geos.box, this.mats.warningBlinker);
      frontPod.scale.set(0.08, 0.055, 0.055);
      frontPod.position.set(sx, 0.86, -0.62);
      frontPod.visible = false;
      clone.add(frontPod);
      warningBlinkers.push(frontPod);
    }
    clone.userData = {
      ...template.userData,
      isGltfRecklessMoto: true,
      warningBlinkers
    };
    return clone;
  }

  public setRecklessMotoTemplates(templates: THREE.Group[]): void {
    this.recklessMotoTemplates = [...templates];
    this.recklessMotoTemplateCursor = 0;
    this.pools.reckless_moto = [];
    if (this.recklessMotoTemplates.length === 0) return;
    const count = Math.max(12, this.recklessMotoTemplates.length * 2);
    for (let i = 0; i < count; i++) {
      const tpl = this.recklessMotoTemplates[i % this.recklessMotoTemplates.length];
      this.pools.reckless_moto.push(this.cloneRecklessMotoTemplate(tpl));
    }
  }

  public addRecklessMotoTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.recklessMotoTemplates.push(...templates);
    for (const tpl of templates) {
      this.pools.reckless_moto.push(this.cloneRecklessMotoTemplate(tpl));
    }
  }

  private cloneMotorbikeTemplate(template: THREE.Group): THREE.Group {
    const clone = template.clone(true);
    clone.userData = { ...template.userData, isGltfMotorbike: true };
    return clone;
  }

  public setMotorbikeTemplates(templates: THREE.Group[]): void {
    this.motorbikeTemplates = [...templates];
    this.motorbikeTemplateCursor = 0;
    this.pools.motorbike = [];
    if (this.motorbikeTemplates.length === 0) return;
    const count = Math.max(16, this.motorbikeTemplates.length * 2);
    for (let i = 0; i < count; i++) {
      const tpl = this.motorbikeTemplates[i % this.motorbikeTemplates.length];
      this.pools.motorbike.push(this.cloneMotorbikeTemplate(tpl));
    }
  }

  public addMotorbikeTemplates(templates: THREE.Group[]): void {
    if (templates.length === 0) return;
    this.motorbikeTemplates.push(...templates);
    for (const tpl of templates) {
      const clone = this.cloneMotorbikeTemplate(tpl);
      const insertIdx = Math.floor(this.pools.motorbike.length * 0.75);
      this.pools.motorbike.splice(insertIdx, 0, clone);
    }
  }

  private cloneBicycleTemplate(template: AnimatedTrafficTemplate): THREE.Group {
    const clone = SkeletonUtils.clone(template.scene) as THREE.Group;
    const mixer = new THREE.AnimationMixer(clone);
    const clip =
      THREE.AnimationClip.findByName(template.animations, 'Game_XeHoa') ??
      THREE.AnimationClip.findByName(template.animations, 'Ride') ??
      template.animations[0] ??
      null;
    let action: THREE.AnimationAction | null = null;
    if (clip) {
      action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
      mixer.update(0);
    }
    this.vehicleMixers.push(mixer);
    clone.userData = {
      ...template.scene.userData,
      isGltfBicycle: true,
      bicycleVariant: template.variant,
      vehicleMixer: mixer,
      vehicleAction: action,
      vehicleClipDuration: clip?.duration ?? 2,
      vehicleAnimBaseSpeed:
        typeof template.scene.userData.vehicleAnimBaseSpeed === 'number'
          ? template.scene.userData.vehicleAnimBaseSpeed
          : 10
    };
    return clone;
  }

  public setBicycleTemplates(templates: AnimatedTrafficTemplate[]): void {
    this.bicycleTemplates = [...templates];
    this.bicycleTemplateCursor = 0;
    this.pools.flower_bike = [];
    if (this.bicycleTemplates.length === 0) return;
    const count = Math.max(10, this.bicycleTemplates.length);
    for (let i = 0; i < count; i++) {
      const tpl = this.bicycleTemplates[i % this.bicycleTemplates.length];
      this.pools.flower_bike.push(this.cloneBicycleTemplate(tpl));
    }
  }

  public addBicycleTemplates(templates: AnimatedTrafficTemplate[]): void {
    if (templates.length === 0) return;
    this.bicycleTemplates.push(...templates);
    for (const tpl of templates) {
      const clone = this.cloneBicycleTemplate(tpl);
      const insertIdx = Math.floor(this.pools.flower_bike.length * 0.75);
      this.pools.flower_bike.splice(insertIdx, 0, clone);
    }
  }

  private clonePedestrianTemplate(template: PedestrianTemplate): THREE.Group {
    const clone = SkeletonUtils.clone(template.scene) as THREE.Group;
    const mixer = new THREE.AnimationMixer(clone);
    const clip =
      THREE.AnimationClip.findByName(template.animations, 'Walk') ??
      template.animations[0] ??
      null;
    let walkAction: THREE.AnimationAction | null = null;
    if (clip) {
      walkAction = mixer.clipAction(clip);
      walkAction.setLoop(THREE.LoopRepeat, Infinity);
      walkAction.play();
      mixer.update(0);
    }
    this.pedestrianMixers.push(mixer);
    clone.userData = {
      ...template.scene.userData,
      isGltfPedestrian: true,
      pedestrianVariant: template.variant,
      pedestrianMixer: mixer,
      pedestrianWalkAction: walkAction,
      pedestrianClipDuration: clip?.duration ?? 1
    };
    return clone;
  }

  private getPedestrianPoolTemplates(type: 'vendor' | 'tourist' | 'office_worker'): PedestrianTemplate[] {
    if (type === 'vendor') {
      const women = this.pedestrianTemplates.filter((t) =>
        t.variant.toLowerCase().startsWith('woman')
      );
      if (women.length > 0) return women;
    }
    return this.pedestrianTemplates;
  }

  public setPedestrianTemplates(templates: PedestrianTemplate[]): void {
    this.pedestrianTemplates = [...templates];
    this.pedestrianTemplateCursor = 0;
    const pedTypes: ReadonlyArray<{ type: 'tourist' | 'office_worker' | 'vendor'; offset: number }> = [
      { type: 'tourist', offset: 0 },
      { type: 'office_worker', offset: 1 },
      { type: 'vendor', offset: 2 }
    ];
    for (const entry of pedTypes) {
      this.pools[entry.type] = [];
      const candidates = this.getPedestrianPoolTemplates(entry.type);
      if (candidates.length === 0) continue;
      for (let i = 0; i < 6; i++) {
        const tpl = candidates[(i + entry.offset) % candidates.length];
        this.pools[entry.type].push(this.clonePedestrianTemplate(tpl));
      }
    }
  }

  public addPedestrianTemplates(templates: PedestrianTemplate[]): void {
    if (templates.length === 0) return;
    this.pedestrianTemplates.push(...templates);
    const pedTypes: ReadonlyArray<'tourist' | 'office_worker' | 'vendor'> = [
      'tourist',
      'office_worker',
      'vendor'
    ];
    for (const pedType of pedTypes) {
      for (const tpl of templates) {
        if (
          pedType === 'vendor' &&
          !tpl.variant.toLowerCase().startsWith('woman')
        ) {
          continue;
        }
        const clone = this.clonePedestrianTemplate(tpl);
        const insertIdx = Math.floor(this.pools[pedType].length * 0.6);
        this.pools[pedType].splice(insertIdx, 0, clone);
      }
    }
  }

  private cloneTaxiFromTemplate(template: THREE.Group): THREE.Group {
    const clone = template.clone(true);
    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
    const wheels: THREE.Object3D[] = [];
    for (const name of wheelNames) {
      const wheel = clone.getObjectByName(name);
      if (wheel) {
        wheel.rotation.x = 0;
        wheels.push(wheel);
      }
    }
    clone.userData.taxiWheels = wheels;
    clone.userData.isGltfTaxi = true;
    return clone;
  }

  public acquire(type: ObstacleTypeId): THREE.Group {
    const pool = this.pools[type];
    const obj = pool.pop() ?? this.createVisual(type);
    obj.visible = true;
    obj.rotation.set(0, 0, 0);
    const action = obj.userData.pedestrianWalkAction as
      | THREE.AnimationAction
      | undefined;
    const mixer = obj.userData.pedestrianMixer as THREE.AnimationMixer | undefined;
    const duration =
      typeof obj.userData.pedestrianClipDuration === 'number'
        ? obj.userData.pedestrianClipDuration
        : 1;
    if (action && mixer) {
      action.time = Math.random() * duration;
      mixer.update(0);
    }
    const vehAction = obj.userData.vehicleAction as
      | THREE.AnimationAction
      | undefined;
    const vehMixer = obj.userData.vehicleMixer as THREE.AnimationMixer | undefined;
    const vehDuration =
      typeof obj.userData.vehicleClipDuration === 'number'
        ? obj.userData.vehicleClipDuration
        : 2;
    if (vehAction && vehMixer) {
      vehAction.time = Math.random() * vehDuration;
      vehMixer.update(0);
    }
    return obj;
  }

  public release(type: ObstacleTypeId, obj: THREE.Group): void {
    obj.visible = false;
    this.pools[type].unshift(obj);
  }

  private createVisual(type: ObstacleTypeId): THREE.Group {
    switch (type) {
      case 'motorbike':
        if (this.motorbikeTemplates.length > 0) {
          const tpl =
            this.motorbikeTemplates[
              this.motorbikeTemplateCursor++ % this.motorbikeTemplates.length
            ];
          return this.cloneMotorbikeTemplate(tpl);
        }
        return this.buildMotorbike();
      case 'reckless_moto':
        if (this.recklessMotoTemplates.length > 0) {
          const tpl =
            this.recklessMotoTemplates[
              this.recklessMotoTemplateCursor++ % this.recklessMotoTemplates.length
            ];
          return this.cloneRecklessMotoTemplate(tpl);
        }
        return this.buildRecklessMoto();
      case 'flower_bike':
        if (this.bicycleTemplates.length > 0) {
          const tpl =
            this.bicycleTemplates[
              this.bicycleTemplateCursor++ % this.bicycleTemplates.length
            ];
          return this.cloneBicycleTemplate(tpl);
        }
        return this.buildFlowerBike();
      case 'vendor':
        if (this.pedestrianTemplates.length > 0) {
          const cands = this.getPedestrianPoolTemplates('vendor');
          const tpl = cands[this.pedestrianTemplateCursor++ % cands.length];
          return this.clonePedestrianTemplate(tpl);
        }
        return this.buildVendor();
      case 'tourist':
        if (this.pedestrianTemplates.length > 0) {
          const tpl =
            this.pedestrianTemplates[
              this.pedestrianTemplateCursor++ % this.pedestrianTemplates.length
            ];
          return this.clonePedestrianTemplate(tpl);
        }
        return this.buildTourist();
      case 'office_worker':
        if (this.pedestrianTemplates.length > 0) {
          const tpl =
            this.pedestrianTemplates[
              this.pedestrianTemplateCursor++ % this.pedestrianTemplates.length
            ];
          return this.clonePedestrianTemplate(tpl);
        }
        return this.buildOfficeWorker();
      case 'car':
        if (this.carTemplates.length > 0) {
          const tpl = this.carTemplates[this.carTemplateCursor++ % this.carTemplates.length];
          const clone = tpl.clone(true);
          clone.userData.isGltfCar = true;
          return clone;
        }
        return this.buildCar();
      case 'taxi':
        return this.taxiTemplate
          ? this.cloneTaxiFromTemplate(this.taxiTemplate)
          : this.buildTaxiFallback();
      case 'bus':
        if (this.busTemplates.length > 0) {
          const tpl = this.busTemplates[this.busTemplateCursor++ % this.busTemplates.length];
          const clone = tpl.clone(true);
          clone.userData.isGltfBus = true;
          return clone;
        }
        return this.buildBus();
      case 'truck':
        if (this.truckTemplates.length > 0) {
          const tpl = this.truckTemplates[this.truckTemplateCursor++ % this.truckTemplates.length];
          return this.cloneTruckTemplate(tpl, 'isGltfTruck');
        }
        return this.buildTruck();
      case 'heavy_truck':
        if (this.heavyTruckTemplates.length > 0) {
          const tpl =
            this.heavyTruckTemplates[
              this.heavyTruckTemplateCursor++ % this.heavyTruckTemplates.length
            ];
          return this.cloneTruckTemplate(tpl, 'isGltfHeavyTruck');
        }
        return this.buildHeavyTruck();
    }
  }

  private finalizeGroup(group: THREE.Group): THREE.Group {
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return group;
  }

  private buildMotorbike(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.motorbike; // halfW: 0.55, halfL: 1.15
    const bodyMats = [this.mats.motoRed, this.mats.motoCream, this.mats.motoTeal];
    const bodyMat = bodyMats[this.motorbikeColorVariant++ % bodyMats.length];
    const shirtMat = this.motorbikeColorVariant % 2 === 0 ? this.mats.shirtNavy : this.mats.shirtCream;
    const helmetMat = this.motorbikeColorVariant % 2 === 0 ? this.mats.helmetWhite : this.mats.helmetBlue;

    // Wheels
    for (const z of [-0.74, 0.74]) {
      const w = new THREE.Mesh(this.geos.motoWheel, this.mats.tire);
      w.position.set(0, 0.27, z);
      g.add(w);
    }

    // Chassis + front fairing + seat
    const body = new THREE.Mesh(this.geos.box, bodyMat);
    body.scale.set(0.36, 0.4, 1.38);
    body.position.set(0, 0.56, 0.04);
    g.add(body);

    const frontShield = new THREE.Mesh(this.geos.box, bodyMat);
    frontShield.scale.set(0.4, 0.64, 0.24);
    frontShield.position.set(0, 0.72, -0.56);
    frontShield.rotation.x = 0.2;
    g.add(frontShield);

    const bar = new THREE.Mesh(this.geos.box, this.mats.chrome);
    bar.scale.set(Math.min(0.76, spec.halfW * 1.4), 0.05, 0.06);
    bar.position.set(0, 1.05, -0.48);
    g.add(bar);

    const seat = new THREE.Mesh(this.geos.box, this.mats.tire);
    seat.scale.set(0.32, 0.12, 0.68);
    seat.position.set(0, 0.78, 0.22);
    g.add(seat);

    const taillight = new THREE.Mesh(this.geos.box, this.mats.tailRed);
    taillight.scale.set(0.16, 0.07, 0.05);
    taillight.position.set(0, 0.72, spec.halfL * 0.85);
    g.add(taillight);

    // Bright front headlight so oncoming motorbikes stand out sharply
    const headlight = new THREE.Mesh(this.geos.sphere, this.mats.headLight);
    headlight.scale.set(0.11, 0.09, 0.06);
    headlight.position.set(0, 0.88, -0.68);
    g.add(headlight);

    // Commuter Rider
    const torso = new THREE.Mesh(this.geos.box, shirtMat);
    torso.scale.set(0.38, 0.5, 0.24);
    torso.position.set(0, 1.08, 0.12);
    torso.rotation.x = -0.18;
    g.add(torso);

    const head = new THREE.Mesh(this.geos.sphere, this.mats.skin);
    head.scale.setScalar(0.12);
    head.position.set(0, 1.42, 0.04);
    g.add(head);

    const helmet = new THREE.Mesh(this.geos.sphere, helmetMat);
    helmet.scale.set(0.14, 0.12, 0.14);
    helmet.position.set(0, 1.46, 0.04);
    g.add(helmet);

    return this.finalizeGroup(g);
  }

  private buildRecklessMoto(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.reckless_moto; // halfW: 0.55, halfL: 1.18

    for (const z of [-0.76, 0.76]) {
      const w = new THREE.Mesh(this.geos.motoWheel, this.mats.tire);
      w.position.set(0, 0.28, z);
      g.add(w);
    }

    // Sporty red & black street fairing
    const chassis = new THREE.Mesh(this.geos.box, this.mats.sportBlack);
    chassis.scale.set(0.36, 0.36, 1.44);
    chassis.position.set(0, 0.56, 0.04);
    g.add(chassis);

    const tank = new THREE.Mesh(this.geos.box, this.mats.sportCrimson);
    tank.scale.set(0.38, 0.24, 0.54);
    tank.position.set(0, 0.82, -0.18);
    g.add(tank);

    const cowl = new THREE.Mesh(this.geos.box, this.mats.sportCrimson);
    cowl.scale.set(0.42, 0.44, 0.48);
    cowl.position.set(0, 0.78, -0.58);
    cowl.rotation.x = 0.35;
    g.add(cowl);

    const windscreen = new THREE.Mesh(this.geos.box, this.mats.glass);
    windscreen.scale.set(0.34, 0.26, 0.16);
    windscreen.position.set(0, 1.02, -0.56);
    windscreen.rotation.x = 0.55;
    g.add(windscreen);

    const exhaust = new THREE.Mesh(this.geos.cyl, this.mats.chrome);
    exhaust.scale.set(0.055, 0.68, 0.055);
    exhaust.rotation.x = Math.PI / 2 - 0.18;
    exhaust.position.set(0.22, 0.42, 0.56);
    g.add(exhaust);

    const seat = new THREE.Mesh(this.geos.box, this.mats.tire);
    seat.scale.set(0.3, 0.1, 0.56);
    seat.position.set(0, 0.8, 0.24);
    g.add(seat);

    const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
    tail.scale.set(0.18, 0.08, 0.06);
    tail.position.set(0, 0.84, spec.halfL * 0.86);
    g.add(tail);

    const headlight = new THREE.Mesh(this.geos.sphere, this.mats.headLight);
    headlight.scale.set(0.14, 0.09, 0.07);
    headlight.position.set(0, 0.82, -0.78);
    g.add(headlight);

    // Per-instance amber warning blinker meshes for TrafficSpawner 0.55s pre-weave pulse
    const blinkerMat = new THREE.MeshStandardMaterial({
      color: 0xffaa00,
      emissive: new THREE.Color(0xff9500),
      emissiveIntensity: 0.4,
      roughness: 0.25
    });
    this.disposables.push(blinkerMat);

    const warningBlinkers: THREE.Mesh[] = [];
    for (const sx of [-0.26, 0.26]) {
      const rearPod = new THREE.Mesh(this.geos.box, blinkerMat);
      rearPod.scale.set(0.1, 0.06, 0.06);
      rearPod.position.set(sx, 0.86, spec.halfL * 0.82);
      g.add(rearPod);
      warningBlinkers.push(rearPod);

      const frontPod = new THREE.Mesh(this.geos.box, blinkerMat);
      frontPod.scale.set(0.1, 0.06, 0.06);
      frontPod.position.set(sx, 0.84, -0.58);
      g.add(frontPod);
      warningBlinkers.push(frontPod);
    }
    g.userData.warningBlinkers = warningBlinkers;
    g.userData.blinkerMaterial = blinkerMat;

    // Crouched racing rider in black/red jacket + full-face helmet
    const torso = new THREE.Mesh(this.geos.box, this.mats.sportBlack);
    torso.scale.set(0.38, 0.5, 0.25);
    torso.position.set(0, 1.04, 0.04);
    torso.rotation.x = -0.48;
    g.add(torso);

    const stripe = new THREE.Mesh(this.geos.box, this.mats.sportCrimson);
    stripe.scale.set(0.4, 0.12, 0.26);
    stripe.position.set(0, 1.08, 0.02);
    stripe.rotation.x = -0.48;
    g.add(stripe);

    const helmet = new THREE.Mesh(this.geos.sphere, this.mats.sportCrimson);
    helmet.scale.set(0.145, 0.135, 0.17);
    helmet.position.set(0, 1.28, -0.16);
    g.add(helmet);

    const visor = new THREE.Mesh(this.geos.box, this.mats.glass);
    visor.scale.set(0.22, 0.08, 0.14);
    visor.position.set(0, 1.28, -0.26);
    g.add(visor);

    return this.finalizeGroup(g);
  }

  private buildFlowerBike(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.flower_bike; // halfW: 0.65, halfL: 1.05

    // Thin vintage bicycle wheels
    for (const z of [-0.66, 0.66]) {
      const w = new THREE.Mesh(this.geos.bikeWheel, this.mats.tire);
      w.position.set(0, 0.35, z);
      g.add(w);
    }

    // Frame & handlebars
    const frame = new THREE.Mesh(this.geos.box, this.mats.bikeFrame);
    frame.scale.set(0.08, 0.42, 1.18);
    frame.position.set(0, 0.58, 0);
    g.add(frame);

    const bar = new THREE.Mesh(this.geos.box, this.mats.chrome);
    bar.scale.set(0.58, 0.04, 0.05);
    bar.position.set(0, 1.04, -0.5);
    g.add(bar);

    // Rider with straw hat
    const legs = new THREE.Mesh(this.geos.box, this.mats.pants);
    legs.scale.set(0.28, 0.48, 0.22);
    legs.position.set(0, 0.66, -0.05);
    g.add(legs);

    const torso = new THREE.Mesh(this.geos.box, this.mats.shirtCream);
    torso.scale.set(0.36, 0.48, 0.22);
    torso.position.set(0, 1.1, -0.14);
    torso.rotation.x = -0.22;
    g.add(torso);

    const head = new THREE.Mesh(this.geos.sphere, this.mats.skin);
    head.scale.setScalar(0.115);
    head.position.set(0, 1.44, -0.2);
    g.add(head);

    const hat = new THREE.Mesh(this.geos.cone, this.mats.conicalHat);
    hat.scale.set(0.24, 0.14, 0.24);
    hat.position.set(0, 1.54, -0.2);
    g.add(hat);

    // Huge overflowing Hanoi flower basket on the rear rack (matching Scenes/1731379013)
    const basketWrap = new THREE.Mesh(this.geos.cyl, this.mats.newspaper);
    basketWrap.scale.set(spec.halfW * 0.85, 0.44, 0.42);
    basketWrap.position.set(0, 0.92, 0.56);
    g.add(basketWrap);

    const greenery = new THREE.Mesh(this.geos.sphere, this.mats.foliage);
    greenery.scale.set(spec.halfW * 0.92, 0.28, 0.48);
    greenery.position.set(0, 1.12, 0.56);
    g.add(greenery);

    const flowerClusters: Array<{ pos: [number, number, number]; r: number; mat: THREE.Material }> = [
      { pos: [-0.26, 1.24, 0.48], r: 0.22, mat: this.mats.lotusPink },
      { pos: [0.24, 1.26, 0.5], r: 0.22, mat: this.mats.sunYellow },
      { pos: [0, 1.32, 0.62], r: 0.24, mat: this.mats.flowerWhite },
      { pos: [-0.15, 1.18, 0.74], r: 0.18, mat: this.mats.sunYellow },
      { pos: [0.18, 1.18, 0.74], r: 0.18, mat: this.mats.lotusPink }
    ];
    for (const fl of flowerClusters) {
      const m = new THREE.Mesh(this.geos.sphere, fl.mat);
      m.scale.setScalar(fl.r);
      m.position.set(...fl.pos);
      g.add(m);
    }

    return this.finalizeGroup(g);
  }

  private buildVendor(): THREE.Group {
    const g = new THREE.Group();
    // trafficSpawner rotates vendor by ±90 deg so local -Z faces crossing direction (±X).
    // Shoulder pole runs front-to-back along Z within [-0.75, +0.75].

    // Legs & torso
    for (const sx of [-0.09, 0.09]) {
      const leg = new THREE.Mesh(this.geos.box, this.mats.pants);
      leg.scale.set(0.12, 0.76, 0.14);
      leg.position.set(sx, 0.38, 0);
      g.add(leg);
    }

    const tunic = new THREE.Mesh(this.geos.box, this.mats.vendorTunic);
    tunic.scale.set(0.34, 0.56, 0.22);
    tunic.position.set(0, 1.0, 0);
    g.add(tunic);

    const head = new THREE.Mesh(this.geos.sphere, this.mats.skin);
    head.scale.setScalar(0.115);
    head.position.set(0, 1.38, 0);
    g.add(head);

    // Iconic Vietnamese Nón Lá (conical hat)
    const nonLa = new THREE.Mesh(this.geos.cone, this.mats.conicalHat);
    nonLa.scale.set(0.28, 0.2, 0.28);
    nonLa.position.set(0, 1.5, 0);
    g.add(nonLa);

    // Shoulder pole (Đòn gánh) along Z + two suspended woven bamboo baskets (Thúng)
    const pole = new THREE.Mesh(this.geos.box, this.mats.bamboo);
    pole.scale.set(0.06, 0.05, 1.42);
    pole.position.set(0.14, 1.24, 0);
    g.add(pole);

    for (const bz of [-0.56, 0.56]) {
      const rope = new THREE.Mesh(this.geos.cyl, this.mats.bamboo);
      rope.scale.set(0.015, 0.62, 0.015);
      rope.position.set(0.14, 0.9, bz);
      g.add(rope);

      const basket = new THREE.Mesh(this.geos.cyl, this.mats.bamboo);
      basket.scale.set(0.28, 0.24, 0.28);
      basket.position.set(0.14, 0.48, bz);
      g.add(basket);

      const produce = new THREE.Mesh(
        this.geos.sphere,
        bz < 0 ? this.mats.sunYellow : this.mats.lotusPink
      );
      produce.scale.set(0.23, 0.14, 0.23);
      produce.position.set(0.14, 0.62, bz);
      g.add(produce);
    }

    return this.finalizeGroup(g);
  }

  private buildTourist(): THREE.Group {
    const g = new THREE.Group();
    const isCoral = this.pedestrianVariant++ % 2 === 0;
    const shirtMat = isCoral ? this.mats.touristCoral : this.mats.touristSky;
    const hatMat = isCoral ? this.mats.conicalHat : this.mats.helmetWhite;

    for (const sx of [-0.09, 0.09]) {
      const leg = new THREE.Mesh(this.geos.box, this.mats.touristShorts);
      leg.scale.set(0.12, 0.42, 0.14);
      leg.position.set(sx, 0.55, 0);
      g.add(leg);

      const calf = new THREE.Mesh(this.geos.box, this.mats.skin);
      calf.scale.set(0.1, 0.34, 0.11);
      calf.position.set(sx, 0.2, 0);
      g.add(calf);

      const shoe = new THREE.Mesh(this.geos.box, this.mats.helmetWhite);
      shoe.scale.set(0.12, 0.08, 0.2);
      shoe.position.set(sx, 0.04, -0.03);
      g.add(shoe);
    }

    const torso = new THREE.Mesh(this.geos.box, shirtMat);
    torso.scale.set(0.36, 0.54, 0.22);
    torso.position.set(0, 1.02, 0);
    g.add(torso);

    // Travel backpack on back (+Z)
    const backpack = new THREE.Mesh(this.geos.box, this.mats.backpackOlive);
    backpack.scale.set(0.3, 0.44, 0.2);
    backpack.position.set(0, 1.04, 0.2);
    g.add(backpack);

    // Camera/phone held slightly forward (-Z)
    const armR = new THREE.Mesh(this.geos.box, this.mats.skin);
    armR.scale.set(0.09, 0.34, 0.1);
    armR.position.set(0.22, 1.04, -0.14);
    armR.rotation.x = 0.75;
    g.add(armR);

    const cameraBody = new THREE.Mesh(this.geos.box, this.mats.tire);
    cameraBody.scale.set(0.12, 0.08, 0.07);
    cameraBody.position.set(0.16, 1.18, -0.28);
    g.add(cameraBody);

    const head = new THREE.Mesh(this.geos.sphere, this.mats.skin);
    head.scale.setScalar(0.12);
    head.position.set(0, 1.4, 0);
    g.add(head);

    // Sunhat / cap
    const capCrown = new THREE.Mesh(this.geos.sphere, hatMat);
    capCrown.scale.set(0.135, 0.09, 0.135);
    capCrown.position.set(0, 1.47, 0);
    g.add(capCrown);

    const brim = new THREE.Mesh(this.geos.cyl, hatMat);
    brim.scale.set(0.24, 0.025, 0.24);
    brim.position.set(0, 1.45, -0.02);
    g.add(brim);

    return this.finalizeGroup(g);
  }

  private buildOfficeWorker(): THREE.Group {
    const g = new THREE.Group();
    const isWhiteShirt = this.pedestrianVariant++ % 2 === 0;
    const shirtMat = isWhiteShirt ? this.mats.officeShirtWhite : this.mats.officeShirtBlue;

    for (const sx of [-0.09, 0.09]) {
      const leg = new THREE.Mesh(this.geos.box, this.mats.pants);
      leg.scale.set(0.12, 0.74, 0.14);
      leg.position.set(sx, 0.39, 0);
      g.add(leg);

      const shoe = new THREE.Mesh(this.geos.box, this.mats.tire);
      shoe.scale.set(0.12, 0.07, 0.2);
      shoe.position.set(sx, 0.035, -0.03);
      g.add(shoe);
    }

    const shirt = new THREE.Mesh(this.geos.box, shirtMat);
    shirt.scale.set(0.35, 0.54, 0.22);
    shirt.position.set(0, 1.02, 0);
    g.add(shirt);

    const tie = new THREE.Mesh(this.geos.box, this.mats.carNavy);
    tie.scale.set(0.055, 0.32, 0.03);
    tie.position.set(0, 1.06, -0.115);
    g.add(tie);

    // Arms + leather briefcase carried on right side (+X)
    for (const sx of [-0.22, 0.22]) {
      const sleeve = new THREE.Mesh(this.geos.box, shirtMat);
      sleeve.scale.set(0.09, 0.42, 0.1);
      sleeve.position.set(sx, 1.02, 0);
      g.add(sleeve);
    }
    const briefcase = new THREE.Mesh(this.geos.box, this.mats.briefcaseLeather);
    briefcase.scale.set(0.11, 0.28, 0.36);
    briefcase.position.set(0.28, 0.66, -0.02);
    g.add(briefcase);

    const head = new THREE.Mesh(this.geos.sphere, this.mats.skin);
    head.scale.setScalar(0.115);
    head.position.set(0, 1.39, 0);
    g.add(head);

    const hair = new THREE.Mesh(this.geos.sphere, this.mats.hairDark);
    hair.scale.set(0.125, 0.1, 0.125);
    hair.position.set(0, 1.44, 0.015);
    g.add(hair);

    return this.finalizeGroup(g);
  }

  private buildCar(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.car; // halfW: 1.05, halfL: 2.25
    const variant = this.carColorVariant++ % 4;
    const bodyMats = [
      this.mats.taxiYellow,
      this.mats.carNavy,
      this.mats.taxiSilver,
      this.mats.carPearl
    ];
    const bodyMat = bodyMats[variant];
    const isTaxi = variant === 0 || variant === 2;

    const width = spec.halfW * 1.66; // ~1.74m compact Hanoi sedan proportion
    const length = spec.halfL * 1.88; // ~4.23m

    // 4 wheels
    for (const sx of [-width * 0.48, width * 0.48]) {
      for (const sz of [-length * 0.31, length * 0.31]) {
        const w = new THREE.Mesh(this.geos.carWheel, this.mats.tire);
        w.position.set(sx, 0.32, sz);
        g.add(w);
      }
    }

    // Lower sedan chassis & bumpers
    const chassis = new THREE.Mesh(this.geos.box, bodyMat);
    chassis.scale.set(width, 0.48, length);
    chassis.position.set(0, 0.5, 0);
    g.add(chassis);

    const rearBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    rearBumper.scale.set(width * 0.96, 0.12, 0.1);
    rearBumper.position.set(0, 0.36, length * 0.5 + 0.02);
    g.add(rearBumper);

    // Tapered green-tinted sedan cabin & sloped rear glass
    const cabin = new THREE.Mesh(this.geos.box, bodyMat);
    cabin.scale.set(width * 0.8, 0.46, length * 0.48);
    cabin.position.set(0, 0.96, 0.14);
    g.add(cabin);

    const glassBand = new THREE.Mesh(this.geos.box, this.mats.glass);
    glassBand.scale.set(width * 0.82, 0.34, length * 0.45);
    glassBand.position.set(0, 0.94, 0.14);
    g.add(glassBand);

    // Compact TAXI roof box only on Hanoi taxi variants
    if (isTaxi) {
      const roofBox = new THREE.Mesh(this.geos.box, this.mats.taxiRoofSign);
      roofBox.scale.set(0.48, 0.15, 0.22);
      roofBox.position.set(0, 1.26, -0.02);
      g.add(roofBox);
    }

    // Taillights (+Z) and Headlights (-Z)
    for (const sx of [-width * 0.36, width * 0.36]) {
      const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
      tail.scale.set(0.28, 0.12, 0.06);
      tail.position.set(sx, 0.62, length * 0.5 + 0.01);
      g.add(tail);

      const head = new THREE.Mesh(this.geos.box, this.mats.headLight);
      head.scale.set(0.32, 0.15, 0.07);
      head.position.set(sx, 0.56, -length * 0.5 - 0.02);
      g.add(head);
    }

    const frontBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    frontBumper.scale.set(width * 0.96, 0.12, 0.1);
    frontBumper.position.set(0, 0.36, -length * 0.5 - 0.02);
    g.add(frontBumper);

    return this.finalizeGroup(g);
  }

  private buildTaxiFallback(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.taxi; // halfW: 1.02, halfL: 2.08
    const width = spec.halfW * 1.78;
    const length = spec.halfL * 1.9;

    for (const sx of [-width * 0.46, width * 0.46]) {
      for (const sz of [-length * 0.32, length * 0.32]) {
        const w = new THREE.Mesh(this.geos.carWheel, this.mats.tire);
        w.position.set(sx, 0.33, sz);
        g.add(w);
      }
    }

    const lowerBody = new THREE.Mesh(this.geos.box, this.mats.xanhSmCyan);
    lowerBody.scale.set(width, 0.56, length);
    lowerBody.position.set(0, 0.58, 0);
    g.add(lowerBody);

    const cabin = new THREE.Mesh(this.geos.box, this.mats.xanhSmCyan);
    cabin.scale.set(width * 0.84, 0.56, length * 0.54);
    cabin.position.set(0, 1.12, 0.16);
    g.add(cabin);

    const glassBand = new THREE.Mesh(this.geos.box, this.mats.glass);
    glassBand.scale.set(width * 0.86, 0.4, length * 0.5);
    glassBand.position.set(0, 1.1, 0.16);
    g.add(glassBand);

    for (const sx of [-width * 0.36, width * 0.36]) {
      const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
      tail.scale.set(0.32, 0.12, 0.06);
      tail.position.set(sx, 0.72, length * 0.5 + 0.01);
      g.add(tail);

      const head = new THREE.Mesh(this.geos.box, this.mats.headLight);
      head.scale.set(0.34, 0.14, 0.06);
      head.position.set(sx, 0.68, -length * 0.5 - 0.01);
      g.add(head);
    }

    g.userData.isGltfTaxi = false;
    return this.finalizeGroup(g);
  }

  private buildBus(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.bus; // halfW: 1.3, halfL: 4.3
    const width = spec.halfW * 1.9; // ~2.47m
    const length = spec.halfL * 1.94; // ~8.34m

    // Wheels
    for (const sx of [-width * 0.47, width * 0.47]) {
      for (const sz of [-length * 0.32, length * 0.32]) {
        const w = new THREE.Mesh(this.geos.busWheel, this.mats.tire);
        w.position.set(sx, 0.5, sz);
        g.add(w);
      }
    }

    // Hanoi Bus #14 Lower Blue Body + Upper White Cabin + Yellow Stripe
    const lowerBody = new THREE.Mesh(this.geos.box, this.mats.busBlue);
    lowerBody.scale.set(width, 1.25, length);
    lowerBody.position.set(0, 1.05, 0);
    g.add(lowerBody);

    const stripe = new THREE.Mesh(this.geos.box, this.mats.busStripe);
    stripe.scale.set(width + 0.03, 0.16, length + 0.02);
    stripe.position.set(0, 1.68, 0);
    g.add(stripe);

    const upperBody = new THREE.Mesh(this.geos.box, this.mats.busWhite);
    upperBody.scale.set(width * 0.98, 1.35, length * 0.98);
    upperBody.position.set(0, 2.38, 0);
    g.add(upperBody);

    const windowBand = new THREE.Mesh(this.geos.box, this.mats.glass);
    windowBand.scale.set(width * 0.995, 0.92, length * 0.94);
    windowBand.position.set(0, 2.36, 0);
    g.add(windowBand);

    // Roof AC pods
    for (const az of [-1.4, 1.4]) {
      const ac = new THREE.Mesh(this.geos.box, this.mats.busWhite);
      ac.scale.set(1.4, 0.24, 1.5);
      ac.position.set(0, 3.16, az);
      g.add(ac);
    }

    // Iconic red LED "14" route plate on back (+Z) & front (-Z)
    const rearLed = new THREE.Mesh(this.geos.plane, this.mats.busLed);
    rearLed.scale.set(0.86, 0.42, 1);
    rearLed.position.set(0, 2.86, length * 0.495);
    g.add(rearLed);

    const frontLed = new THREE.Mesh(this.geos.plane, this.mats.busLed);
    frontLed.scale.set(0.86, 0.42, 1);
    frontLed.rotation.y = Math.PI;
    frontLed.position.set(0, 2.86, -length * 0.495);
    g.add(frontLed);

    // Taillights (+Z) & bright Front Headlights (-Z) for oncoming visibility
    for (const sx of [-width * 0.38, width * 0.38]) {
      const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
      tail.scale.set(0.32, 0.22, 0.06);
      tail.position.set(sx, 0.92, length * 0.5 + 0.02);
      g.add(tail);

      const head = new THREE.Mesh(this.geos.box, this.mats.headLight);
      head.scale.set(0.38, 0.22, 0.08);
      head.position.set(sx, 0.78, -length * 0.5 - 0.02);
      g.add(head);
    }

    return this.finalizeGroup(g);
  }

  private buildTruck(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.truck; // halfW: 1.32, halfL: 3.9
    const isSilverBox = this.truckVariant++ % 2 === 0;
    const cabMat = isSilverBox ? this.mats.truckCabBlue : this.mats.truckCabWhite;
    const cargoMat = isSilverBox ? this.mats.truckCargoSilver : this.mats.truckCargoCanvas;

    const width = spec.halfW * 1.86; // ~2.46m
    const length = spec.halfL * 1.9; // ~7.41m

    // 6 heavy tires: front steer axle + dual rear axles
    for (const sx of [-width * 0.44, width * 0.44]) {
      for (const sz of [-length * 0.34, length * 0.14, length * 0.37]) {
        const w = new THREE.Mesh(this.geos.busWheel, this.mats.tire);
        w.position.set(sx, 0.5, sz);
        g.add(w);
      }
    }

    // Heavy steel underframe
    const frame = new THREE.Mesh(this.geos.box, this.mats.tire);
    frame.scale.set(width * 0.72, 0.26, length * 0.94);
    frame.position.set(0, 0.62, 0.04);
    g.add(frame);

    // Forward cab (-Z)
    const cab = new THREE.Mesh(this.geos.box, cabMat);
    cab.scale.set(width * 0.9, 1.72, 1.84);
    cab.position.set(0, 1.54, -length * 0.34);
    g.add(cab);

    // Windshield & side cab glass
    const windshield = new THREE.Mesh(this.geos.box, this.mats.glass);
    windshield.scale.set(width * 0.84, 0.72, 1.76);
    windshield.position.set(0, 1.88, -length * 0.35);
    g.add(windshield);

    // Cab roof deflector & twin side mirrors
    const windDeflector = new THREE.Mesh(this.geos.box, cabMat);
    windDeflector.scale.set(width * 0.82, 0.34, 1.15);
    windDeflector.position.set(0, 2.54, -length * 0.28);
    windDeflector.rotation.x = 0.22;
    g.add(windDeflector);

    for (const sx of [-width * 0.52, width * 0.52]) {
      const mirror = new THREE.Mesh(this.geos.box, this.mats.chrome);
      mirror.scale.set(0.08, 0.32, 0.12);
      mirror.position.set(sx, 1.86, -length * 0.42);
      g.add(mirror);
    }

    // Front radiator grille, bumper & bright oncoming headlights (-Z)
    const grille = new THREE.Mesh(this.geos.box, this.mats.chrome);
    grille.scale.set(width * 0.62, 0.46, 0.06);
    grille.position.set(0, 1.14, -length * 0.465);
    g.add(grille);

    const frontBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    frontBumper.scale.set(width * 0.94, 0.22, 0.14);
    frontBumper.position.set(0, 0.62, -length * 0.475);
    g.add(frontBumper);

    for (const sx of [-width * 0.35, width * 0.35]) {
      const head = new THREE.Mesh(this.geos.box, this.mats.headLight);
      head.scale.set(0.32, 0.2, 0.07);
      head.position.set(sx, 0.96, -length * 0.47);
      g.add(head);
    }

    // Tall rear cargo container (+Z)
    const cargoLen = length * 0.67;
    const cargoCenterZ = 0.94;
    const cargo = new THREE.Mesh(this.geos.box, cargoMat);
    cargo.scale.set(width, 2.26, cargoLen);
    cargo.position.set(0, 1.98, cargoCenterZ);
    g.add(cargo);

    // Side structural ribs & high-vis amber safety stripe
    const stripe = new THREE.Mesh(this.geos.box, this.mats.truckStripeAmber);
    stripe.scale.set(width + 0.03, 0.14, cargoLen + 0.02);
    stripe.position.set(0, 1.06, cargoCenterZ);
    g.add(stripe);

    for (let r = -2; r <= 2; r++) {
      const rib = new THREE.Mesh(this.geos.box, this.mats.truckRib);
      rib.scale.set(width + 0.04, 2.16, 0.1);
      rib.position.set(0, 1.98, cargoCenterZ + r * (cargoLen * 0.2));
      g.add(rib);
    }

    // Rear bumper bar & red taillights (+Z)
    const rearBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    rearBumper.scale.set(width * 0.92, 0.16, 0.12);
    rearBumper.position.set(0, 0.56, length * 0.49);
    g.add(rearBumper);

    for (const sx of [-width * 0.38, width * 0.38]) {
      const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
      tail.scale.set(0.34, 0.2, 0.06);
      tail.position.set(sx, 0.88, length * 0.5 + 0.01);
      g.add(tail);

      const topClearance = new THREE.Mesh(this.geos.box, this.mats.truckStripeAmber);
      topClearance.scale.set(0.16, 0.12, 0.06);
      topClearance.position.set(sx, 3.04, length * 0.5 + 0.01);
      g.add(topClearance);
    }

    return this.finalizeGroup(g);
  }

  private buildHeavyTruck(): THREE.Group {
    const g = new THREE.Group();
    const spec = OBSTACLE_TYPES.heavy_truck; // halfW: 1.26, halfL: 4.5
    const variant = this.heavyTruckVariant++ % 2;
    const cabMat = variant === 0 ? this.mats.heavyCabRed : this.mats.heavyCabWhite;
    const containerMat = variant === 0 ? this.mats.containerBlue : this.mats.containerRust;

    const width = spec.halfW * 1.9; // ~2.39m
    const length = spec.halfL * 1.92; // ~8.64m

    // 8 heavy wheels: front steer axle + tandem twin rear axles
    for (const sx of [-width * 0.45, width * 0.45]) {
      for (const sz of [-length * 0.38, length * 0.04, length * 0.24, length * 0.41]) {
        const w = new THREE.Mesh(this.geos.busWheel, this.mats.tire);
        w.scale.set(1.08, 1.08, 1.08);
        w.position.set(sx, 0.54, sz);
        g.add(w);
      }
    }

    // Long heavy-duty steel chassis rails
    const frame = new THREE.Mesh(this.geos.box, this.mats.tire);
    frame.scale.set(width * 0.78, 0.32, length * 0.96);
    frame.position.set(0, 0.68, 0.02);
    g.add(frame);

    // Tall long-haul cab (-Z)
    const cab = new THREE.Mesh(this.geos.box, cabMat);
    cab.scale.set(width * 0.94, 2.08, 2.05);
    cab.position.set(0, 1.82, -length * 0.37);
    g.add(cab);

    const windshield = new THREE.Mesh(this.geos.box, this.mats.glass);
    windshield.scale.set(width * 0.88, 0.82, 1.96);
    windshield.position.set(0, 2.24, -length * 0.38);
    g.add(windshield);

    const visor = new THREE.Mesh(this.geos.box, this.mats.tire);
    visor.scale.set(width * 0.92, 0.16, 0.24);
    visor.position.set(0, 2.74, -length * 0.49);
    g.add(visor);

    const deflector = new THREE.Mesh(this.geos.box, cabMat);
    deflector.scale.set(width * 0.86, 0.56, 1.25);
    deflector.position.set(0, 3.12, -length * 0.32);
    deflector.rotation.x = 0.24;
    g.add(deflector);

    const grille = new THREE.Mesh(this.geos.box, this.mats.chrome);
    grille.scale.set(width * 0.68, 0.62, 0.07);
    grille.position.set(0, 1.32, -length * 0.49);
    g.add(grille);

    const frontBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    frontBumper.scale.set(width * 0.98, 0.26, 0.16);
    frontBumper.position.set(0, 0.72, -length * 0.5);
    g.add(frontBumper);

    for (const sx of [-width * 0.36, width * 0.36]) {
      const head = new THREE.Mesh(this.geos.box, this.mats.headLight);
      head.scale.set(0.36, 0.22, 0.08);
      head.position.set(sx, 1.06, -length * 0.495);
      g.add(head);

      const mirror = new THREE.Mesh(this.geos.box, this.mats.chrome);
      mirror.scale.set(0.09, 0.42, 0.14);
      mirror.position.set(sx * 1.48, 2.18, -length * 0.44);
      g.add(mirror);
    }

    // Tall ISO shipping container cargo box (+Z)
    const cargoLen = length * 0.71;
    const cargoCenterZ = 1.06;
    const container = new THREE.Mesh(this.geos.box, containerMat);
    container.scale.set(width * 1.02, 2.66, cargoLen);
    container.position.set(0, 2.28, cargoCenterZ);
    g.add(container);

    // Corrugated container ribs & hazard safety band
    const stripe = new THREE.Mesh(this.geos.box, this.mats.truckStripeAmber);
    stripe.scale.set(width * 1.04, 0.16, cargoLen + 0.04);
    stripe.position.set(0, 1.1, cargoCenterZ);
    g.add(stripe);

    for (let r = -3; r <= 3; r++) {
      const rib = new THREE.Mesh(this.geos.box, this.mats.truckRib);
      rib.scale.set(width * 1.05, 2.54, 0.1);
      rib.position.set(0, 2.28, cargoCenterZ + r * (cargoLen * 0.14));
      g.add(rib);
    }

    // Rear container locking bars & dual taillights
    const rearBumper = new THREE.Mesh(this.geos.box, this.mats.chrome);
    rearBumper.scale.set(width * 0.96, 0.18, 0.14);
    rearBumper.position.set(0, 0.6, length * 0.49);
    g.add(rearBumper);

    for (const sx of [-width * 0.2, width * 0.2]) {
      const lockBar = new THREE.Mesh(this.geos.cyl, this.mats.chrome);
      lockBar.scale.set(0.035, 2.45, 0.035);
      lockBar.position.set(sx, 2.28, cargoCenterZ + cargoLen * 0.5 + 0.03);
      g.add(lockBar);
    }

    for (const sx of [-width * 0.38, width * 0.38]) {
      const tail = new THREE.Mesh(this.geos.box, this.mats.tailRed);
      tail.scale.set(0.38, 0.22, 0.06);
      tail.position.set(sx, 0.96, length * 0.5 + 0.02);
      g.add(tail);

      const topClearance = new THREE.Mesh(this.geos.box, this.mats.truckStripeAmber);
      topClearance.scale.set(0.18, 0.14, 0.06);
      topClearance.position.set(sx, 3.48, length * 0.5 + 0.02);
      g.add(topClearance);
    }

    return this.finalizeGroup(g);
  }

  private disposeTemplate(template: THREE.Group | null): void {
    if (!template) return;
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    template.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      const mList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mList) {
        if (!m) continue;
        mats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        for (const tex of [
          std.map,
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
          std.emissiveMap,
          std.alphaMap
        ]) {
          if (tex) texs.add(tex);
        }
      }
    });
    texs.forEach((t) => t.dispose());
    mats.forEach((m) => m.dispose());
    geos.forEach((g) => g.dispose());
  }

  public dispose(): void {
    for (const type of Object.keys(this.pools) as ObstacleTypeId[]) {
      this.pools[type] = [];
    }
    this.disposeTemplate(this.taxiTemplate);
    this.taxiTemplate = null;
    for (const carTpl of this.carTemplates) {
      this.disposeTemplate(carTpl);
    }
    this.carTemplates = [];
    for (const busTpl of this.busTemplates) {
      this.disposeTemplate(busTpl);
    }
    this.busTemplates = [];
    for (const truckTpl of this.truckTemplates) {
      this.disposeTemplate(truckTpl);
    }
    this.truckTemplates = [];
    for (const heavyTruckTpl of this.heavyTruckTemplates) {
      this.disposeTemplate(heavyTruckTpl);
    }
    this.heavyTruckTemplates = [];
    for (const rmTpl of this.recklessMotoTemplates) {
      this.disposeTemplate(rmTpl);
    }
    this.recklessMotoTemplates = [];
    for (const mbTpl of this.motorbikeTemplates) {
      this.disposeTemplate(mbTpl);
    }
    this.motorbikeTemplates = [];
    for (const mixer of this.vehicleMixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
    this.vehicleMixers.length = 0;
    for (const bikeTpl of this.bicycleTemplates) {
      this.disposeTemplate(bikeTpl.scene);
    }
    this.bicycleTemplates = [];
    for (const mixer of this.pedestrianMixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
    this.pedestrianMixers.length = 0;
    for (const pedTpl of this.pedestrianTemplates) {
      this.disposeTemplate(pedTpl.scene);
    }
    this.pedestrianTemplates = [];
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }
}
