import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'assets', 'models');
const LANDMARKS_OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'assets', 'landmarks');
const TRAFFIC_OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'assets', 'traffic');
const DRACO_OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'assets', 'draco');
const DRACO_SRC_DIR = path.join(
  ROOT_DIR,
  'node_modules',
  'three',
  'examples',
  'jsm',
  'libs',
  'draco',
  'gltf'
);
const DRACO_FILES = [
  'draco_decoder.wasm',
  'draco_wasm_wrapper.js',
  'draco_decoder.js'
];
const MAX_TEXTURE_DIM = 512;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024; // 8 MB hard budget

const PASSTHROUGH_MODELS = [
  {
    name: 'vf_e34_taxi',
    inputRelPath: path.join('Models', 'VF_e34_Taxi.glb'),
    outputFilename: 'vf_e34_taxi.glb'
  },
  {
    name: 'suzuki_rgv',
    inputRelPath: path.join('Models', 'suzuky-rgv.glb'),
    outputFilename: 'suzuki_rgv.glb'
  },
  {
    name: 'suzuki_gsxs',
    inputRelPath: path.join('Models', 'GSX_S.glb'),
    outputFilename: 'suzuki_gsxs.glb'
  }
];

const PASSTHROUGH_TRAFFIC_MODELS = [
  ...[
    'coupe_black.glb',
    'coupe_grey.glb',
    'coupe_red.glb',
    'coupe_white.glb',
    'hatch_black.glb',
    'hatch_white.glb',
    'hatch_yellow.glb',
    'suv_black.glb',
    'suv_blue.glb',
    'suv_white.glb'
  ].map((file) => ({
    name: `car_${file.replace(/\.glb$/i, '')}`,
    inputRelPath: path.join('Models', 'cars', file),
    outputRelPath: path.join('cars', file)
  })),
  ...[
    'ecoline_blue.glb',
    'ecoline_green.glb',
    'ecoline_red.glb',
    'ecoline_white.glb'
  ].map((file) => ({
    name: `bus_${file.replace(/\.glb$/i, '')}`,
    inputRelPath: path.join('Models', 'buses', file),
    outputRelPath: path.join('buses', file)
  })),
  {
    name: 'bus_irizar_i6',
    inputRelPath: path.join('Models', 'buses', 'IRIZAR_I6.glb'),
    outputRelPath: path.join('buses', 'irizar_i6.glb')
  },
  ...[
    'dump_truck.glb',
    'semi_tractor.glb',
    'semi_container45_blue.glb',
    'semi_container45_green.glb',
    'semi_container45_grey.glb',
    'semi_container45_red.glb',
    'pickup_blue.glb',
    'pickup_grey.glb',
    'pickup_red.glb',
    'pickup_white.glb',
    'pickup_strada_black.glb',
    'pickup_strada_red.glb',
    'pickup_strada_silver.glb',
    'pickup_strada_white.glb',
    'van_beige.glb',
    'van_blue.glb',
    'van_silver.glb',
    'van_teal.glb',
    'van_white.glb'
  ].map((file) => ({
    name: `truck_${file.replace(/\.glb$/i, '')}`,
    inputRelPath: path.join('Models', 'Trucks', file),
    outputRelPath: path.join('trucks', file)
  }))
];

const OPTIMIZED_TRAFFIC_MODELS = [
  {
    name: 'racing_boy_yamaha',
    inputRelPath: path.join('Models', 'Bikes', 'racing_boy_yamaha.glb'),
    outputRelPath: path.join('bikes', 'racing_boy_yamaha.glb'),
    dropMeshPattern: /^(Teeth_CC_Base_Teeth|Tongue_CC_Game_Tongue)$/i,
    dropNormalMap: true,
    simplifyError: 0.02,
    minTrisToSimplify: 2500,
    ratioForMesh: (meshName) =>
      /polySurface16/i.test(meshName) ? 0.08 : 0.25,
    maxTextureDimForTexture: (texName) =>
      /Bike_BaseColor/i.test(texName) ? 1024 : 512,
    jpegQualityForTexture: (texName) =>
      /Bike_BaseColor/i.test(texName) ? 84 : 82,
    compressMeshopt: true
  },
  {
    name: 'scooter_rider',
    inputRelPath: path.join('Models', 'Bikes', 'scooter_rider.glb'),
    outputRelPath: path.join('bikes', 'scooter_rider.glb'),
    dropNormalMap: true,
    simplifyError: 0.015,
    minTrisToSimplify: 8000,
    ratioForMesh: () => 0.65,
    maxTextureDimForTexture: (texName) =>
      /Material_01_BaseColor/i.test(texName) ? 1024 : 512,
    jpegQualityForTexture: (texName) =>
      /basecolor/i.test(texName) ? 84 : 80,
    compressMeshopt: true
  },
  {
    name: 'bicycle_xehoa',
    inputRelPath: path.join('Models', 'Bicycle', 'XeHoa_DapXe_Game.glb'),
    outputRelPath: path.join('bicycles', 'xehoa_dapxe.glb'),
    preserveSkinAndAnimation: true,
    simplifyUnskinnedMeshes: true,
    dropNormalMap: true,
    simplifyError: 0.02,
    minTrisToSimplify: 5000,
    ratioForMesh: (meshName) => (/^Xe_Tinh$/i.test(meshName) ? 0.36 : 1),
    maxTextureDimForTexture: (texName) =>
      /eyebrow|eyelashes|eye/i.test(texName) ? 256 : 512,
    jpegQualityForTexture: () => 84,
    compressMeshopt: true
  },
  {
    name: 'bicycle_rider_male',
    inputRelPath: path.join('Models', 'Bicycle', 'rider_male_bike.glb'),
    outputRelPath: path.join('bicycles', 'rider_male_bike.glb'),
    preserveSkinAndAnimation: true,
    simplifyUnskinnedMeshes: true,
    dropNormalMap: true,
    simplifyError: 0.02,
    minTrisToSimplify: 4000,
    ratioForMesh: (meshName) => (/^Cylinder\.029$/i.test(meshName) ? 0.12 : 1),
    maxTextureDimForTexture: (texName) => (/eye/i.test(texName) ? 256 : 512),
    jpegQualityForTexture: () => 84,
    compressMeshopt: true
  },
  ...[
    'man1_walk.glb',
    'woman1_walk.glb',
    'woman2_walk.glb',
    'woman3_walk.glb',
    'woman4_walk.glb'
  ].map((file) => ({
    name: `pedestrian_${file.replace(/\.glb$/i, '')}`,
    inputRelPath: path.join('Models', 'Walking', file),
    outputRelPath: path.join('pedestrians', file),
    preserveSkinAndAnimation: true,
    dropNormalMap: false,
    maxTextureDimForTexture: () => 512,
    jpegQualityForTexture: (texName) =>
      /basecolor/i.test(texName) ? 84 : 80,
    compressMeshopt: true
  }))
];

const LANDMARK_MODELS = [
  {
    name: 'my_dinh_stadium',
    inputRelPath: path.join('Models', 'my_dinh_stadium.glb'),
    outputFilename: 'my_dinh_stadium.glb'
  },
  {
    name: 'military_museum',
    inputRelPath: path.join('Models', 'military_museum.glb'),
    outputFilename: 'military_museum.glb'
  },
  {
    name: 'vinuni_campus',
    inputRelPath: path.join('Models', 'vinuni_campus.glb'),
    outputFilename: 'vinuni_campus.glb'
  },
  {
    name: 'lang_bac',
    inputRelPath: path.join('Models', 'LangBac_Game.glb'),
    outputFilename: 'lang_bac.glb'
  },
  {
    name: 'cot_co',
    inputRelPath: path.join('Models', 'CotCoHaNoi_Game.glb'),
    outputFilename: 'cot_co.glb'
  },
  {
    name: 'ga_ha_noi',
    inputRelPath: path.join('Models', 'GaHaNoiCo_Game.glb'),
    outputFilename: 'ga_ha_noi.glb'
  }
];

const PASSTHROUGH_LANDMARK_MODELS = [
  {
    name: 'nha_hat_lon',
    inputRelPath: path.join('Models', 'NhaHatLon_ChiTiet_Game_Draco.glb'),
    outputFilename: 'nha_hat_lon.glb'
  },
  {
    name: 'nha_tho_lon',
    inputRelPath: path.join('Models', 'NhaThoLon_Game_Draco.glb'),
    outputFilename: 'nha_tho_lon.glb'
  },
  {
    name: 'thap_rua',
    inputRelPath: path.join('Models', 'ThapRua_Game_Draco.glb'),
    outputFilename: 'thap_rua.glb'
  }
];

const MODELS = [
  {
    name: 'honda',
    inputRelPath: path.join('Models', 'honda.glb'),
    outputFilename: 'honda.glb',
    simplifyRatio: null,
    simplifyError: null
  },
  {
    name: 'vinfast',
    // Models/vinfast2 replaces the original scooter (sharper, cleaner topology).
    inputRelPath: path.join('Models', 'vinfast2', 'model.glb'),
    outputFilename: 'vinfast.glb',
    simplifyRatio: 0.07,
    simplifyError: 0.02,
    // Normals are re-creased at load time (bikeLoader) and the 4K normal map is dropped:
    // it no longer matches the decimated surface and only produced shimmering noise.
    dropNormalMap: true,
    maxTextureDim: 1024
  },
  {
    name: 'driver',
    inputRelPath: path.join('Models', 'driver.glb'),
    outputFilename: 'driver.glb',
    simplifyRatio: null,
    simplifyError: null
  },
  {
    name: 'xe_buyt',
    inputRelPath: path.join('Models', 'xe_buyt.glb'),
    outputFilename: 'xe_buyt.glb',
    simplifyRatio: 0.1,
    simplifyError: 0.02,
    dropNormalMap: true,
    maxTextureDim: 768,
    compressMeshopt: true
  },
  {
    name: 'xe_tai_canter',
    inputRelPath: path.join('Models', 'xe_tai_canter.glb'),
    outputFilename: 'xe_tai_canter.glb',
    simplifyRatio: 0.11,
    simplifyError: 0.03,
    selectiveMeshSimplify: true,
    minTrisToSimplify: 2500,
    preserveMeshPattern: /^(stripe_|lettering|glass|taillight)/i,
    compressMeshopt: true
  }
];

function countDocumentTriangles(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (indices) {
        tris += indices.getCount() / 3;
      } else if (pos) {
        tris += pos.getCount() / 3;
      }
    }
  }
  return Math.round(tris);
}

/**
 * Rebuilds smooth area-weighted vertex normals on an indexed primitive
 * without unwelding shared vertices.
 */
function recomputeSmoothNormals(doc, prim) {
  const posAttr = prim.getAttribute('POSITION');
  const idxAttr = prim.getIndices();
  if (!posAttr || !idxAttr) return;

  const pos = posAttr.getArray();
  const idx = idxAttr.getArray();
  const vertCount = posAttr.getCount();
  const norm = new Float32Array(vertCount * 3);

  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i] * 3;
    const ib = idx[i + 1] * 3;
    const ic = idx[i + 2] * 3;

    const abx = pos[ib] - pos[ia];
    const aby = pos[ib + 1] - pos[ia + 1];
    const abz = pos[ib + 2] - pos[ia + 2];

    const acx = pos[ic] - pos[ia];
    const acy = pos[ic + 1] - pos[ia + 1];
    const acz = pos[ic + 2] - pos[ia + 2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    norm[ia] += nx;
    norm[ia + 1] += ny;
    norm[ia + 2] += nz;
    norm[ib] += nx;
    norm[ib + 1] += ny;
    norm[ib + 2] += nz;
    norm[ic] += nx;
    norm[ic + 1] += ny;
    norm[ic + 2] += nz;
  }

  for (let v = 0; v < vertCount; v++) {
    const o = v * 3;
    const x = norm[o];
    const y = norm[o + 1];
    const z = norm[o + 2];
    const len = Math.hypot(x, y, z);
    if (len > 1e-8) {
      norm[o] = x / len;
      norm[o + 1] = y / len;
      norm[o + 2] = z / len;
    } else {
      norm[o] = 0;
      norm[o + 1] = 1;
      norm[o + 2] = 0;
    }
  }

  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const normAccessor = doc
    .createAccessor('NORMAL')
    .setType('VEC3')
    .setArray(norm)
    .setBuffer(buffer);
  prim.setAttribute('NORMAL', normAccessor);
}

function mulMat4(a, b) {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function invertMat4(m) {
  const out = new Float64Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || Math.abs(det) < 1e-12) return null;
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

/**
 * Evaluates and bakes static skin deformations into vertex POSITION and NORMAL
 * attributes, then strips JOINTS_0/WEIGHTS_0/TANGENT and detaches the Skin.
 */
function bakeStaticSkins(doc) {
  const root = doc.getRoot();
  const bakedMeshes = new Set();

  for (const node of root.listNodes()) {
    const skin = node.getSkin();
    const mesh = node.getMesh();
    if (!skin || !mesh || bakedMeshes.has(mesh)) continue;
    bakedMeshes.add(mesh);

    const joints = skin.listJoints();
    const ibmAcc = skin.getInverseBindMatrices();
    const ibmArr = ibmAcc ? ibmAcc.getArray() : null;
    const invNodeWorld = invertMat4(node.getWorldMatrix()) ?? new Float64Array([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1
    ]);

    const jointMats = joints.map((joint, j) => {
      const jointWorld = joint.getWorldMatrix();
      let skinMat = jointWorld;
      if (ibmArr && ibmArr.length >= (j + 1) * 16) {
        const ibm = ibmArr.subarray(j * 16, j * 16 + 16);
        skinMat = mulMat4(jointWorld, ibm);
      }
      return mulMat4(invNodeWorld, skinMat);
    });

    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      const jointsAttr = prim.getAttribute('JOINTS_0');
      const weightsAttr = prim.getAttribute('WEIGHTS_0');
      if (posAttr && jointsAttr && weightsAttr) {
        const normAttr = prim.getAttribute('NORMAL');
        const count = posAttr.getCount();
        const posArr = posAttr.getArray();
        const newPos = new Float32Array(posArr.length);
        const normArr = normAttr ? normAttr.getArray() : null;
        const newNorm = normArr ? new Float32Array(normArr.length) : null;
        const jArr = jointsAttr.getArray();
        const wArr = weightsAttr.getArray();

        for (let i = 0; i < count; i++) {
          const base4 = i * 4;
          const j0 = jArr[base4], j1 = jArr[base4 + 1], j2 = jArr[base4 + 2], j3 = jArr[base4 + 3];
          let w0 = wArr[base4], w1 = wArr[base4 + 1], w2 = wArr[base4 + 2], w3 = wArr[base4 + 3];
          const wSum = w0 + w1 + w2 + w3;
          if (wSum > 1e-6) {
            w0 /= wSum; w1 /= wSum; w2 /= wSum; w3 /= wSum;
          } else {
            w0 = 1; w1 = 0; w2 = 0; w3 = 0;
          }

          const m0 = jointMats[j0], m1 = jointMats[j1], m2 = jointMats[j2], m3 = jointMats[j3];
          const b3 = i * 3;
          const px = posArr[b3], py = posArr[b3 + 1], pz = posArr[b3 + 2];

          let ox = 0, oy = 0, oz = 0;
          let onx = 0, ony = 0, onz = 0;
          const nx = normArr ? normArr[b3] : 0;
          const ny = normArr ? normArr[b3 + 1] : 0;
          const nz = normArr ? normArr[b3 + 2] : 0;

          const pairs = [[m0, w0], [m1, w1], [m2, w2], [m3, w3]];
          for (const [m, w] of pairs) {
            if (!m || w <= 0) continue;
            ox += w * (m[0] * px + m[4] * py + m[8] * pz + m[12]);
            oy += w * (m[1] * px + m[5] * py + m[9] * pz + m[13]);
            oz += w * (m[2] * px + m[6] * py + m[10] * pz + m[14]);
            if (newNorm) {
              onx += w * (m[0] * nx + m[4] * ny + m[8] * nz);
              ony += w * (m[1] * nx + m[5] * ny + m[9] * nz);
              onz += w * (m[2] * nx + m[6] * ny + m[10] * nz);
            }
          }

          newPos[b3] = ox;
          newPos[b3 + 1] = oy;
          newPos[b3 + 2] = oz;
          if (newNorm) {
            const len = Math.hypot(onx, ony, onz);
            if (len > 1e-7) {
              newNorm[b3] = onx / len;
              newNorm[b3 + 1] = ony / len;
              newNorm[b3 + 2] = onz / len;
            } else {
              newNorm[b3] = 0;
              newNorm[b3 + 1] = 1;
              newNorm[b3 + 2] = 0;
            }
          }
        }

        posAttr.setArray(newPos);
        if (normAttr && newNorm) {
          normAttr.setArray(newNorm);
        }
      }
      prim.setAttribute('JOINTS_0', null);
      prim.setAttribute('WEIGHTS_0', null);
      prim.setAttribute('TANGENT', null);
    }

    node.setSkin(null);
  }

  for (const skin of root.listSkins()) {
    skin.dispose();
  }
}

async function simplifyHeavyMeshes(doc, MeshoptSimplifier, spec) {
  const { dedup, prune, weld } = await import('@gltf-transform/functions');
  const skinnedMeshes = new Set();
  for (const node of doc.getRoot().listNodes()) {
    if (node.getSkin() && node.getMesh()) {
      skinnedMeshes.add(node.getMesh());
    }
  }
  if (skinnedMeshes.size === 0) {
    await doc.transform(dedup(), weld());
  } else {
    await doc.transform(dedup());
  }

  for (const mesh of doc.getRoot().listMeshes()) {
    if (skinnedMeshes.has(mesh)) continue;
    const name = mesh.getName() ?? '';
    if (spec.preserveMeshPattern?.test(name)) continue;

    let meshTris = 0;
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      meshTris += idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0;
    }
    if (meshTris < (spec.minTrisToSimplify ?? 0)) continue;

    const ratio = spec.ratioForMesh ? spec.ratioForMesh(name, meshTris) : spec.simplifyRatio;
    if (ratio == null || ratio >= 1) continue;

    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      const idxAttr = prim.getIndices();
      if (!posAttr || !idxAttr) continue;

      const rawPos = posAttr.getArray();
      const positions = rawPos instanceof Float32Array ? rawPos : new Float32Array(rawPos);
      const srcIndices = idxAttr.getArray();
      const targetCount = Math.max(
        96,
        Math.floor((srcIndices.length * ratio) / 3) * 3
      );
      if (targetCount >= srcIndices.length) continue;

      const [dstIndices] = MeshoptSimplifier.simplify(
        srcIndices,
        positions,
        3,
        targetCount,
        spec.simplifyError
      );
      let maxIdx = 0;
      for (let i = 0; i < dstIndices.length; i++) {
        if (dstIndices[i] > maxIdx) maxIdx = dstIndices[i];
      }
      idxAttr.setArray(
        maxIdx <= 65535 ? new Uint16Array(dstIndices) : new Uint32Array(dstIndices)
      );
    }
  }

  await doc.transform(dedup(), prune());
}

async function runMeshPhase() {
  const { dedup, meshopt, prune, simplify, weld } = await import('@gltf-transform/functions');
  const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await import('meshoptimizer');
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready]);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder
    });
  const meshReport = [];

  for (const spec of MODELS) {
    const inputPath = path.join(ROOT_DIR, spec.inputRelPath);
    const tempPath = path.join(OUTPUT_DIR, `${spec.name}.mesh.tmp.glb`);
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Missing source model: ${inputPath}`);
    }

    const doc = await io.read(inputPath);
    const srcBytes = fs.statSync(inputPath).size;
    const srcTris = countDocumentTriangles(doc);

    if (spec.dropNormalMap) {
      for (const mat of doc.getRoot().listMaterials()) {
        const tex = mat.getNormalTexture();
        mat.setNormalTexture(null);
        if (tex) tex.dispose();
      }
    }

    if (spec.selectiveMeshSimplify) {
      await simplifyHeavyMeshes(doc, MeshoptSimplifier, spec);
    } else if (spec.simplifyRatio !== null && spec.keepNormals) {
      // Keep the authored normals so hard edges stay crisp (no smoothing noise).
      await doc.transform(
        dedup(),
        weld(),
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: spec.simplifyRatio,
          error: spec.simplifyError
        }),
        prune()
      );
    } else if (spec.simplifyRatio !== null) {
      // Strip split vertex normals before weld+simplify so UV seam-free geometry
      // can decimate cleanly into the 10k-18k triangle budget, then rebuild smooth normals.
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          prim.setAttribute('NORMAL', null);
        }
      }
      await doc.transform(
        dedup(),
        weld(),
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: spec.simplifyRatio,
          error: spec.simplifyError
        }),
        prune()
      );
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          recomputeSmoothNormals(doc, prim);
        }
      }
    } else {
      await doc.transform(dedup(), weld(), prune());
    }

    if (spec.compressMeshopt) {
      await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    }

    await io.write(tempPath, doc);

    const dstTris = countDocumentTriangles(doc);
    meshReport.push({ name: spec.name, srcBytes, srcTris, dstTris });
  }

  // Run texture compression in an isolated child process so sharp@0.33 and
  // @gltf-transform/functions' nested sharp never load conflicting libvips DLLs.
  execFileSync(process.execPath, [__filename, '--phase=textures'], {
    stdio: 'inherit'
  });

  // Copy passthrough Draco-compressed GLBs (preserving PNG alpha decals) & Draco decoders
  for (const pass of PASSTHROUGH_MODELS) {
    const srcPath = path.join(ROOT_DIR, pass.inputRelPath);
    const dstPath = path.join(OUTPUT_DIR, pass.outputFilename);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing source passthrough model: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, dstPath);
  }

  fs.mkdirSync(DRACO_OUTPUT_DIR, { recursive: true });
  for (const filename of DRACO_FILES) {
    const srcPath = path.join(DRACO_SRC_DIR, filename);
    const dstPath = path.join(DRACO_OUTPUT_DIR, filename);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing Three.js Draco decoder file: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, dstPath);
  }

  let totalBytes = 0;
  for (const entry of meshReport) {
    const finalPath = path.join(OUTPUT_DIR, `${entry.name}.glb`);
    const dstBytes = fs.statSync(finalPath).size;
    totalBytes += dstBytes;
    const srcMb = (entry.srcBytes / (1024 * 1024)).toFixed(2);
    const dstKb = (dstBytes / 1024).toFixed(1);
    console.log(
      `[optimize-models] ${entry.name}: ${entry.srcTris} -> ${entry.dstTris} tris | ${srcMb} MB -> ${dstKb} KB (${finalPath})`
    );
  }
  for (const pass of PASSTHROUGH_MODELS) {
    const finalPath = path.join(OUTPUT_DIR, pass.outputFilename);
    const dstBytes = fs.statSync(finalPath).size;
    totalBytes += dstBytes;
    const dstKb = (dstBytes / 1024).toFixed(1);
    console.log(
      `[optimize-models] ${pass.name}: passthrough Draco+PNG (${dstKb} KB -> ${finalPath})`
    );
  }
  console.log(
    `[optimize-models] Copied ${DRACO_FILES.length} Draco decoder files -> ${DRACO_OUTPUT_DIR}`
  );

  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `[optimize-models] Total output size: ${totalBytes} bytes (${totalMb} MB / limit 8.00 MB)`
  );

  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new Error(
      `Optimized models exceed 8 MB budget: ${totalBytes} > ${MAX_TOTAL_BYTES}`
    );
  }

  // Optimize Chapter 1 destination landmark GLBs into separate public/assets/landmarks/
  // (dedup + weld + prune + meshopt, NO simplify so architectural detail stays crisp).
  fs.mkdirSync(LANDMARKS_OUTPUT_DIR, { recursive: true });
  for (const lm of LANDMARK_MODELS) {
    const inputPath = path.join(ROOT_DIR, lm.inputRelPath);
    const outPath = path.join(LANDMARKS_OUTPUT_DIR, lm.outputFilename);
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Missing source landmark model: ${inputPath}`);
    }
    const srcBytes = fs.statSync(inputPath).size;
    const doc = await io.read(inputPath);
    const srcTris = countDocumentTriangles(doc);
    await doc.transform(
      dedup(),
      weld(),
      prune(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' })
    );
    await io.write(outPath, doc);
    const dstBytes = fs.statSync(outPath).size;
    console.log(
      `[optimize-models] landmark ${lm.name}: ${srcTris} tris | ${(srcBytes / 1024).toFixed(1)} KB -> ${(dstBytes / 1024).toFixed(1)} KB (${outPath})`
    );
  }

  for (const passLm of PASSTHROUGH_LANDMARK_MODELS) {
    const srcPath = path.join(ROOT_DIR, passLm.inputRelPath);
    const outPath = path.join(LANDMARKS_OUTPUT_DIR, passLm.outputFilename);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing source passthrough landmark model: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, outPath);
    const dstBytes = fs.statSync(outPath).size;
    console.log(
      `[optimize-models] landmark ${passLm.name}: passthrough Draco+JPEG (${(dstBytes / 1024).toFixed(1)} KB -> ${outPath})`
    );
  }

  for (const passTraffic of PASSTHROUGH_TRAFFIC_MODELS) {
    const srcPath = path.join(ROOT_DIR, passTraffic.inputRelPath);
    const outPath = path.join(TRAFFIC_OUTPUT_DIR, passTraffic.outputRelPath);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing source passthrough traffic model: ${srcPath}`);
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.copyFileSync(srcPath, outPath);
    const dstBytes = fs.statSync(outPath).size;
    console.log(
      `[optimize-models] traffic ${passTraffic.name}: passthrough Draco (${(dstBytes / 1024).toFixed(1)} KB -> ${outPath})`
    );
  }

  for (const optTraffic of OPTIMIZED_TRAFFIC_MODELS) {
    const inputPath = path.join(ROOT_DIR, optTraffic.inputRelPath);
    const finalPath = path.join(TRAFFIC_OUTPUT_DIR, optTraffic.outputRelPath);
    const tempPath = path.join(
      TRAFFIC_OUTPUT_DIR,
      `${optTraffic.outputRelPath}.mesh.tmp.glb`
    );
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Missing source optimized traffic model: ${inputPath}`);
    }
    fs.mkdirSync(path.dirname(finalPath), { recursive: true });

    const doc = await io.read(inputPath);
    const srcBytes = fs.statSync(inputPath).size;
    const srcTris = countDocumentTriangles(doc);

    if (!optTraffic.preserveSkinAndAnimation) {
      bakeStaticSkins(doc);
    }

    if (optTraffic.dropMeshPattern) {
      for (const mesh of doc.getRoot().listMeshes()) {
        if (optTraffic.dropMeshPattern.test(mesh.getName() ?? '')) {
          mesh.dispose();
        }
      }
    }

    if (optTraffic.dropNormalMap) {
      for (const mat of doc.getRoot().listMaterials()) {
        const tex = mat.getNormalTexture();
        mat.setNormalTexture(null);
        if (tex) tex.dispose();
      }
    }

    await doc.transform(dedup(), prune());
    if (!optTraffic.preserveSkinAndAnimation || optTraffic.simplifyUnskinnedMeshes) {
      await simplifyHeavyMeshes(doc, MeshoptSimplifier, optTraffic);
    }

    if (optTraffic.compressMeshopt) {
      await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    }

    await io.write(tempPath, doc);
    const dstTris = countDocumentTriangles(doc);

    execFileSync(process.execPath, [__filename, '--phase=traffic-textures'], {
      stdio: 'inherit'
    });

    const dstBytes = fs.statSync(finalPath).size;
    console.log(
      `[optimize-models] traffic ${optTraffic.name}: ${srcTris} -> ${dstTris} tris | ${(srcBytes / (1024 * 1024)).toFixed(2)} MB -> ${(dstBytes / 1024).toFixed(1)} KB (${finalPath})`
    );
  }
}

async function runTrafficTexturesPhase() {
  const { default: sharp } = await import('sharp');
  const { MeshoptDecoder, MeshoptEncoder } = await import('meshoptimizer');
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder
    });

  for (const spec of OPTIMIZED_TRAFFIC_MODELS) {
    const finalPath = path.join(TRAFFIC_OUTPUT_DIR, spec.outputRelPath);
    const tempPath = path.join(
      TRAFFIC_OUTPUT_DIR,
      `${spec.outputRelPath}.mesh.tmp.glb`
    );
    if (!fs.existsSync(tempPath)) continue;

    const doc = await io.read(tempPath);
    for (const texture of doc.getRoot().listTextures()) {
      const srcImage = texture.getImage();
      if (!srcImage) continue;

      const texName = texture.getName() ?? '';
      const dim = spec.maxTextureDimForTexture
        ? spec.maxTextureDimForTexture(texName)
        : MAX_TEXTURE_DIM;
      const quality = spec.jpegQualityForTexture
        ? spec.jpegQualityForTexture(texName)
        : 84;
      const meta = await sharp(Buffer.from(srcImage)).metadata();
      const pipeline = sharp(Buffer.from(srcImage)).resize(dim, dim, {
        fit: 'inside',
        withoutEnlargement: true
      });
      if (meta.hasAlpha) {
        const outBuf = await pipeline
          .png({ compressionLevel: 9, palette: true, quality: 85 })
          .toBuffer();
        texture.setImage(new Uint8Array(outBuf)).setMimeType('image/png');
      } else {
        const outBuf = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
        const uri = texture.getURI();
        if (uri) {
          texture.setURI(uri.replace(/\.(png|webp|jpeg|jpg)$/i, '.jpg'));
        }
        texture.setImage(new Uint8Array(outBuf)).setMimeType('image/jpeg');
      }
    }

    await io.write(finalPath, doc);
    fs.rmSync(tempPath, { force: true });
  }
}

async function runTexturesPhase() {
  const { default: sharp } = await import('sharp');
  const { MeshoptDecoder, MeshoptEncoder } = await import('meshoptimizer');
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder
    });

  for (const spec of MODELS) {
    const tempPath = path.join(OUTPUT_DIR, `${spec.name}.mesh.tmp.glb`);
    const finalPath = path.join(OUTPUT_DIR, spec.outputFilename);
    const doc = await io.read(tempPath);

    for (const texture of doc.getRoot().listTextures()) {
      const srcImage = texture.getImage();
      if (!srcImage) continue;

      const isNormal = texture.getName().toLowerCase().includes('normal');
      const srcBuf = Buffer.from(srcImage);
      const dim = spec.maxTextureDim ?? MAX_TEXTURE_DIM;
      const resized = sharp(srcBuf).resize(dim, dim, {
        fit: 'inside',
        withoutEnlargement: true
      });

      if (isNormal) {
        const outBuf = await resized
          .png({ compressionLevel: 9, effort: 10 })
          .toBuffer();
        texture.setImage(new Uint8Array(outBuf)).setMimeType('image/png');
      } else {
        const outBuf = await resized
          .jpeg({ quality: 86, mozjpeg: true })
          .toBuffer();
        const uri = texture.getURI();
        if (uri) {
          texture.setURI(uri.replace(/\.(png|webp|jpeg|jpg)$/i, '.jpg'));
        }
        texture.setImage(new Uint8Array(outBuf)).setMimeType('image/jpeg');
      }
    }

    await io.write(finalPath, doc);
    fs.rmSync(tempPath, { force: true });
  }
}

const phase = process.argv.includes('--phase=textures')
  ? runTexturesPhase()
  : process.argv.includes('--phase=traffic-textures')
    ? runTrafficTexturesPhase()
    : runMeshPhase();
phase.catch((err) => {
  console.error('[optimize-models] Failed:', err);
  process.exit(1);
});
