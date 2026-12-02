/**
 * Selective RGB/HSL livery recoloring for `racing_boy_yamaha.glb` textures so one
 * downloaded GLB expands into 6 distinct street-racing colorways at runtime without
 * distorting neutral black/grey/chrome parts, white decals, gold calipers, or PBR maps.
 */

export interface RecklessMotoLiverySpec {
  id: string;
  hueShiftDeg: number;
  satScale: number;
  lightShift: number;
  accentHex: number | null;
  shoeHex: number | null;
  hairHex: number | null;
}

export const RECKLESS_MOTO_LIVERIES: readonly RecklessMotoLiverySpec[] = [
  {
    id: 'yamaha_blue',
    hueShiftDeg: 0,
    satScale: 1,
    lightShift: 0,
    accentHex: null,
    shoeHex: null,
    hairHex: null
  },
  {
    id: 'crimson_red',
    hueShiftDeg: 140,
    satScale: 1.08,
    lightShift: 0.02,
    accentHex: 0xe01e24,
    shoeHex: 0xf2d6d6,
    hairHex: 0x161210
  },
  {
    id: 'kawasaki_lime',
    hueShiftDeg: -112,
    satScale: 1.12,
    lightShift: 0.04,
    accentHex: 0x39d926,
    shoeHex: 0xd8f5d0,
    hairHex: 0x8c6d36
  },
  {
    id: 'sunset_orange',
    hueShiftDeg: 164,
    satScale: 1.1,
    lightShift: 0.03,
    accentHex: 0xff6a00,
    shoeHex: 0xffe3cc,
    hairHex: 0x3b2416
  },
  {
    id: 'petronas_cyan',
    hueShiftDeg: -45,
    satScale: 1.04,
    lightShift: 0.04,
    accentHex: 0x00d2be,
    shoeHex: 0xe6faf8,
    hairHex: 0x6b727a
  },
  {
    id: 'stealth_violet',
    hueShiftDeg: 65,
    satScale: 1.06,
    lightShift: -0.06,
    accentHex: 0xa626ff,
    shoeHex: 0xd8c8eb,
    hairHex: 0x1f1429
  }
];

export interface RecolorLiveryOptions {
  hueShiftDeg: number;
  satScale?: number;
  lightShift?: number;
  blueBandOnly?: boolean;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = r > g ? (r > b ? r : b) : g > b ? g : b;
  const min = r < g ? (r < b ? r : b) : g < b ? g : b;
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d <= 1e-6) {
    return [0, 0, l];
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }
  return [h * 60, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  if (s <= 1e-6) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  ];
}

/**
 * Shifts saturated blue/colored livery pixels inside `rgba` by `hueShiftDeg`,
 * returning a newly allocated `Uint8ClampedArray` while preserving neutral blacks,
 * whites, chrome greys, and (when `blueBandOnly` is true) gold/red hardware accents.
 */
export function recolorBlueLiveryRgba(
  rgba: Uint8ClampedArray,
  options: RecolorLiveryOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const {
    hueShiftDeg,
    satScale = 1,
    lightShift = 0,
    blueBandOnly = false
  } = options;

  if (hueShiftDeg === 0 && satScale === 1 && lightShift === 0) {
    return out;
  }

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i] / 255;
    const g = out[i + 1] / 255;
    const b = out[i + 2] / 255;

    const [h, s, l] = rgbToHsl(r, g, b);
    if (s <= 0.2 || l <= 0.07 || l >= 0.93) {
      continue;
    }
    if (blueBandOnly && (h < 175 || h > 275)) {
      continue;
    }

    const nextH = ((h + hueShiftDeg) % 360 + 360) % 360;
    const nextS = Math.max(0, Math.min(1, s * satScale));
    const nextL = Math.max(0.04, Math.min(0.95, l + lightShift));
    const [nr, ng, nb] = hslToRgb(nextH, nextS, nextL);
    out[i] = nr;
    out[i + 1] = ng;
    out[i + 2] = nb;
  }

  return out;
}

export type ScooterPatternStyle =
  | 'solid'
  | 'racing_stripe'
  | 'two_tone'
  | 'checker_sport';

export interface ScooterLiverySpec {
  id: string;
  bodyHex: number;
  accentHex: number;
  pattern: ScooterPatternStyle;
  helmetHex: number;
  helmetRoughness: number;
  riderJacketHueShiftDeg: number;
}

export const SCOOTER_LIVERIES: readonly ScooterLiverySpec[] = [
  {
    id: 'scooter_ruby_red',
    bodyHex: 0xc91e2b,
    accentHex: 0xf6efe4,
    pattern: 'racing_stripe',
    helmetHex: 0xf4f1ea,
    helmetRoughness: 0.28,
    riderJacketHueShiftDeg: 18
  },
  {
    id: 'scooter_pearl_mint',
    bodyHex: 0x36b59f,
    accentHex: 0xf7f3e8,
    pattern: 'two_tone',
    helmetHex: 0xf2ece1,
    helmetRoughness: 0.3,
    riderJacketHueShiftDeg: -35
  },
  {
    id: 'scooter_racing_blue',
    bodyHex: 0x145bd9,
    accentHex: 0xffd21f,
    pattern: 'checker_sport',
    helmetHex: 0x102a5c,
    helmetRoughness: 0.24,
    riderJacketHueShiftDeg: 0
  },
  {
    id: 'scooter_retro_cream',
    bodyHex: 0xe8ddc2,
    accentHex: 0x8f4222,
    pattern: 'two_tone',
    helmetHex: 0x6e3a20,
    helmetRoughness: 0.36,
    riderJacketHueShiftDeg: 120
  },
  {
    id: 'scooter_sunset_orange',
    bodyHex: 0xf26419,
    accentHex: 0x1d232b,
    pattern: 'racing_stripe',
    helmetHex: 0x22272f,
    helmetRoughness: 0.26,
    riderJacketHueShiftDeg: 195
  },
  {
    id: 'scooter_emerald_city',
    bodyHex: 0x1b7a4b,
    accentHex: 0xe8c547,
    pattern: 'solid',
    helmetHex: 0xeae6dc,
    helmetRoughness: 0.32,
    riderJacketHueShiftDeg: -85
  },
  {
    id: 'scooter_lemon_yellow',
    bodyHex: 0xf4c41c,
    accentHex: 0x181c22,
    pattern: 'checker_sport',
    helmetHex: 0x22262c,
    helmetRoughness: 0.28,
    riderJacketHueShiftDeg: 85
  },
  {
    id: 'scooter_plum_metallic',
    bodyHex: 0x682d8c,
    accentHex: 0xe7dcf2,
    pattern: 'two_tone',
    helmetHex: 0xe5dcee,
    helmetRoughness: 0.26,
    riderJacketHueShiftDeg: -150
  }
];

function hexToRgbNorm(hex: number): [number, number, number] {
  return [
    ((hex >> 16) & 0xff) / 255,
    ((hex >> 8) & 0xff) / 255,
    (hex & 0xff) / 255
  ];
}

function isScooterPatternAccent(
  u: number,
  v: number,
  pattern: ScooterPatternStyle
): boolean {
  if (pattern === 'solid') return false;
  if (pattern === 'racing_stripe') {
    const band = (u * 2.4 + v * 1.1) % 1;
    return (band > 0.14 && band < 0.22) || (band > 0.25 && band < 0.31);
  }
  if (pattern === 'two_tone') {
    return Math.sin((u * 2 + v * 1.4) * Math.PI * 2) > 0.2;
  }
  // checker_sport
  const stripe = (u * 1.8 + v * 1.2) % 0.65;
  if (stripe >= 0.18) return false;
  const cx = Math.floor(u * 18);
  const cy = Math.floor(v * 18);
  return (cx + cy) % 2 === 0;
}

/**
 * Colorizes neutral grey/white fairing pixels in `scooter_rider.glb` (`Material_01`)
 * using luminance-preserving tint + procedural UV decal patterns while keeping dark
 * plastics/tires (`l < 0.18`) and pre-colored decals (`s >= 0.28`) intact.
 */
export function recolorNeutralScooterRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  livery: ScooterLiverySpec
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const bodyRgb = hexToRgbNorm(livery.bodyHex);
  const accentRgb = hexToRgbNorm(livery.accentHex);
  const wSafe = Math.max(1, width);
  const hSafe = Math.max(1, height);

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i] / 255;
    const g = out[i + 1] / 255;
    const b = out[i + 2] / 255;

    const [, s, l] = rgbToHsl(r, g, b);
    if (l < 0.18 || s >= 0.28) {
      continue;
    }

    const pxIndex = i / 4;
    const px = pxIndex % wSafe;
    const py = Math.floor(pxIndex / wSafe);
    const u = px / wSafe;
    const v = py / hSafe;

    const useAccent = isScooterPatternAccent(u, v, livery.pattern);
    const tint = useAccent ? accentRgb : bodyRgb;
    const shade = Math.min(1.22, l * 1.45);
    const specLift = l > 0.84 ? (l - 0.84) * 1.35 : 0;

    out[i] = Math.min(255, Math.round((tint[0] * shade + specLift) * 255));
    out[i + 1] = Math.min(255, Math.round((tint[1] * shade + specLift) * 255));
    out[i + 2] = Math.min(255, Math.round((tint[2] * shade + specLift) * 255));
  }

  return out;
}

export type BlousePatternStyle =
  | 'solid'
  | 'polka_dot'
  | 'stripes'
  | 'plaid'
  | 'brocade';

export interface XeHoaLiverySpec {
  id: string;
  blouseHex: number;
  blouseAccentHex: number;
  blousePattern: BlousePatternStyle;
  pantsHex: number;
  frameHex: number;
  rimHex: number;
  basketHex: number;
  hatStrapHex: number;
  kraftHex: number;
  flowerColors: Record<string, number>;
}

export const XEHOA_LIVERIES: readonly XeHoaLiverySpec[] = [
  {
    id: 'xehoa_hanoi_classic',
    blouseHex: 0xec5c94,
    blouseAccentHex: 0xfff3f8,
    blousePattern: 'solid',
    pantsHex: 0x1c2028,
    frameHex: 0x7f4c14,
    rimHex: 0xbf9940,
    basketHex: 0x40b259,
    hatStrapHex: 0xbf1f40,
    kraftHex: 0xbd803d,
    flowerColors: {}
  },
  {
    id: 'xehoa_ao_dai_gold',
    blouseHex: 0xd99b1e,
    blouseAccentHex: 0xfff6d1,
    blousePattern: 'brocade',
    pantsHex: 0xf4efe4,
    frameHex: 0x265c47,
    rimHex: 0xd6d9de,
    basketHex: 0x8f6232,
    hatStrapHex: 0xc92a2a,
    kraftHex: 0xc9935b,
    flowerColors: {
      H_Sen_Hong: 0xf25278,
      H_Cuc_Tim: 0xe64980,
      H_CamTu_Xanh: 0x6ea8fe
    }
  },
  {
    id: 'xehoa_mint_lotus',
    blouseHex: 0x35a79c,
    blouseAccentHex: 0xe6fcf8,
    blousePattern: 'polka_dot',
    pantsHex: 0x263248,
    frameHex: 0x2b5b84,
    rimHex: 0xcfd4da,
    basketHex: 0x51a351,
    hatStrapHex: 0xe8590c,
    kraftHex: 0xd4a36a,
    flowerColors: {
      H_CamTu_Hong: 0xffb3c6,
      H_HuongDuong_Canh: 0xfcc419,
      H_Cuc_Tim: 0x845ef7
    }
  },
  {
    id: 'xehoa_crimson_tet',
    blouseHex: 0xc92a2a,
    blouseAccentHex: 0xffe066,
    blousePattern: 'plaid',
    pantsHex: 0x1e2024,
    frameHex: 0x6b2416,
    rimHex: 0xd4af37,
    basketHex: 0xc27d38,
    hatStrapHex: 0xfcc419,
    kraftHex: 0xe6b88a,
    flowerColors: {
      H_Sen_Hong: 0xff6b8b,
      H_HuongDuong_Canh: 0xff922b,
      H_Baby_Xanh: 0x4dabf7
    }
  },
  {
    id: 'xehoa_lavender_autumn',
    blouseHex: 0x7950f2,
    blouseAccentHex: 0xf3f0ff,
    blousePattern: 'stripes',
    pantsHex: 0x343a40,
    frameHex: 0x5c677d,
    rimHex: 0xd9dde2,
    basketHex: 0x3ca374,
    hatStrapHex: 0xae3ec9,
    kraftHex: 0xc28f5c,
    flowerColors: {
      H_Cuc_Tim: 0x9c36b5,
      H_CamTu_Hong: 0xf783ac,
      H_CamTu_Xanh: 0x74c0fc
    }
  }
];

export interface BicycleRiderLiverySpec {
  id: string;
  frameHex: number;
  frameAccentHex: number;
  cableHex: number;
  saddleHex: number;
  hairHex: number;
  shoeTintHex: number;
  jerseyHueShiftDeg: number;
}

export const BICYCLE_RIDER_LIVERIES: readonly BicycleRiderLiverySpec[] = [
  {
    id: 'bicycle_forest_green',
    frameHex: 0x298c14,
    frameAccentHex: 0x298c14,
    cableHex: 0x33426e,
    saddleHex: 0x5c450f,
    hairHex: 0x080503,
    shoeTintHex: 0xffffff,
    jerseyHueShiftDeg: 0
  },
  {
    id: 'bicycle_crimson_sport',
    frameHex: 0xd92626,
    frameAccentHex: 0xf5f5f5,
    cableHex: 0xe03131,
    saddleHex: 0x1e1e22,
    hairHex: 0x2b1d14,
    shoeTintHex: 0xf2d9d9,
    jerseyHueShiftDeg: 140
  },
  {
    id: 'bicycle_cobalt_tour',
    frameHex: 0x1971c2,
    frameAccentHex: 0xffd43b,
    cableHex: 0x1864ab,
    saddleHex: 0x422c18,
    hairHex: 0x1c1816,
    shoeTintHex: 0xdceeff,
    jerseyHueShiftDeg: -105
  },
  {
    id: 'bicycle_amber_retro',
    frameHex: 0xe67700,
    frameAccentHex: 0x1c2541,
    cableHex: 0xd9480f,
    saddleHex: 0x704214,
    hairHex: 0x4a3520,
    shoeTintHex: 0xfff0d6,
    jerseyHueShiftDeg: -50
  }
];
