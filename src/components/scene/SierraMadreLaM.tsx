import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { addGroundDetail } from './AaaShaders';

// Matches scripts/build_gta_terrain_2026.py DEM -> satellite atlas UV breakpoints
// so La M samples the exact same Sierra_Limestone_Pine textures as the rest of the mountain.
const DEM_X0 = -2500;
const DEM_DX = 3900 / 222;
const DEM_Z0 = -1300;
const DEM_DZ = 3500 / 200;
const DEM_COLS = [0, 27, 93, 180, 222];
const DEM_U = [0, 215 / 4096, 1310 / 4096, 3650 / 4096, 1];
const DEM_ROWS = [0, 44, 60, 96, 119, 169, 200];
const DEM_V = [0, 345 / 3072, 626 / 3072, 1598 / 3072, 1968 / 3072, 2840 / 3072, 1];

function piecewiseInterp(x: number, xs: readonly number[], ys: readonly number[]): number {
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  for (let i = 0; i < last; i++) {
    if (x <= xs[i + 1]) {
      const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + t * (ys[i + 1] - ys[i]);
    }
  }
  return ys[last];
}

function terrainUvForWorld(wx: number, wz: number): [number, number] {
  const col = (wx - DEM_X0) / DEM_DX;
  const row = (wz - DEM_Z0) / DEM_DZ;
  return [piecewiseInterp(col, DEM_COLS, DEM_U), piecewiseInterp(row, DEM_ROWS, DEM_V)];
}

export interface ValleyAtmosphere {
  windowIntensity: { value: number };
  uTime: { value: number };
  uHorizon: { value: THREE.Color };
  uZenith: { value: THREE.Color };
  uCloud: { value: THREE.Color };
  uWater: { value: THREE.Color };
  uSun: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uDisc: { value: number };
  uNightFactor: { value: number };
  uNight: { value: number };
}

// World-space anchor for "La M" (Cerro de la M / Sierra Madre front above Chipinque & Zone 4).
// Coordinate convention: +X East, +Y Up, +Z South (1 world unit = 5 m).
// Looking south (+Z) from San Pedro: +u (East) is LEFT on screen, -u (West) is RIGHT on screen.
// Triangulated directly from Caty's reference photo caty-la-m-7.jpg (Av. Gómez Morín #1270,
// ~250 m north of Av. Roberto Garza Sada, looking straight SSW down Gómez Morín toward Chipinque)
// and caty-la-m-1..6.jpg (Valle de San Ángel / Chipinque road & San Pedro panorama).
export const LA_M_CENTER_X = -375;
export const LA_M_CENTER_Z = 970;
// Natural WNW-ESE strike angle of the Sierra Madre front above Zone 4 / Chipinque (~29 deg).
const STRIKE_RAD = 0.51;
const COS_S = Math.cos(STRIKE_RAD);
const SIN_S = Math.sin(STRIKE_RAD);

// Convert world (x, z) to ridge-local (u along strike East+, v perpendicular South+).
function worldToRidge(wx: number, wz: number): [number, number] {
  const dx = wx - LA_M_CENTER_X;
  const dz = wz - LA_M_CENTER_Z;
  return [dx * COS_S + dz * SIN_S, -dx * SIN_S + dz * COS_S];
}

function ridgeToWorld(u: number, v: number): [number, number] {
  return [
    LA_M_CENTER_X + u * COS_S - v * SIN_S,
    LA_M_CENTER_Z + u * SIN_S + v * COS_S,
  ];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Deterministic multi-octave geological noise for authentic Sierra Madre limestone crags & crevices.
function hash2(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * ux) + (c - a + (a - b - c + d) * ux) * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.09;
    amp *= 0.49;
  }
  return sum;
}

function ridgedFbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(valueNoise(x * freq, z * freq) * 2 - 1);
    n = n * n * weight;
    weight = Math.max(0.2, Math.min(1, n * 1.8));
    sum += n * amp;
    freq *= 2.13;
    amp *= 0.47;
  }
  return sum;
}

/**
 * Photo-calibrated crest silhouette of La M above Chipinque, measured directly from Caty's
 * 7 reference photos (caty-la-m-1..7.jpg) and scaled to the true angular width (~13° for the
 * 3-buttress crown + ~12° for the stepped western escarpment) seen from Av. Gómez Morín #1270.
 *
 * Ordered from WEST (-u, RIGHT on screen when facing south) to EAST (+u, LEFT on screen):
 *   1. Western Sierra Madre high cliff wall (u = -310..-165, joining the real DEM peak at (-585,800))
 *   2. Right (West) Buttress (u = -160..-82): chunky broad flat-topped pale-limestone monolith
 *      with bright chalky vertical cliff face
 *   3. Notch 2 — West V-cleft (u = -73): crisp deep V-notch cutting down to the green Meseta shelf
 *   4. Center Buttress (u = -65..+10): chunky rounded-flat monolith, sheer vertical east wall,
 *      gently sloping west crown, slightly lower than Left Buttress
 *   5. Notch 1 — East V-cleft (u = +18): deepest, sharpest V-notch aligned just right of Gómez Morín
 *   6. Left (East) Buttress (u = +26..+168): widest & tallest broad crenellated limestone dome
 *      (~44% of La M crown width) straddling the Av. Gómez Morín axis, with west-shoulder turret
 *   7. Far-east approach ridge (u = +175..+275): forested shoulder blending into eastern Chipinque DEM
 */
const PHOTO_CREST_PROFILE: readonly [number, number][] = [
  // Western Sierra Madre continuation (high stepped cliff wall from caty-la-m-6 & 7)
  [-310, 232],
  [-278, 266],
  [-248, 288],
  [-220, 294],
  [-195, 290],
  [-176, 298],
  [-162, 304],
  // Right (West) Buttress — broad, chunky flat-topped pale-limestone monolith
  [-148, 312],
  [-130, 315],
  [-110, 316],
  [-94, 315],
  [-85, 308],
  [-79, 284],
  // Notch 2 — crisp deep West V-cleft cutting cleanly to the green Meseta treeline shelf
  [-75, 264],
  [-72, 256],
  [-66, 270],
  // Center Buttress — chunky blocky dome with sheer East/+u wall and gently sloping West crown
  [-56, 296],
  [-44, 309],
  [-30, 316],
  [-15, 318],
  [-3, 316],
  [5, 304],
  [10, 278],
  // Notch 1 — deepest, sharpest East V-cleft cutting right down to the Meseta apron
  [14, 256],
  [18, 246],
  [25, 262],
  // Left (East) Buttress — widest & tallest broad crenellated dome + west-shoulder turret
  [37, 292],
  [46, 310],
  [53, 318], // signature small rocky turret on west shoulder (visible in all 7 photos)
  [60, 315],
  [71, 327],
  [83, 334], // twin crown crag (west)
  [96, 336], // main highest summit crag
  [109, 328], // subtle crown dip
  [122, 331], // east crown crag
  [136, 322],
  [150, 302],
  [164, 276],
  [178, 256],
  // Far-east forested approach ridge with lower rocky hump blending into eastern Chipinque DEM
  [196, 252],
  [218, 264],
  [244, 254],
  [275, 232],
];

function samplePhotoCrest(u: number): number {
  const pts = PHOTO_CREST_PROFILE;
  if (u <= pts[0][0]) return pts[0][1];
  if (u >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, y0] = pts[i];
    const [u1, y1] = pts[i + 1];
    if (u >= u0 && u <= u1) {
      const t = (u - u0) / (u1 - u0);
      // Blended linear+cosine preserves crisp cliff corners and sharp V-notch bottoms.
      const s = t * 0.58 + (0.5 - 0.5 * Math.cos(t * Math.PI)) * 0.42;
      return y0 + (y1 - y0) * s;
    }
  }
  return pts[pts.length - 1][1];
}

// Gaussian weights around the two iconic V-notches (u = +18 East cleft, u = -72 West cleft).
function notchWeights(u: number): { n1: number; n2: number; anyNotch: number } {
  const n1 = Math.exp(-Math.pow((u - 18) / 14, 2));
  const n2 = Math.exp(-Math.pow((u + 72) / 12, 2));
  return { n1, n2, anyNotch: Math.max(n1, n2) };
}

function mCrestHeight(u: number): number {
  const base = samplePhotoCrest(u);
  const { n1, n2 } = notchWeights(u);
  // Keep both V-notch floors razor-clean while adding organic limestone serration
  // across the crenellated Left Dome, Center/Right monoliths, and western escarpment.
  const notchGuard = Math.min(1 - 0.90 * n1, 1 - 0.88 * n2);
  const leftCrenellation = smoothstep(32, 68, u) * (1 - smoothstep(132, 165, u));
  const macroCrag = fbm(u * 0.044, 4.7, 3) * (4.2 + 3.0 * leftCrenellation) * notchGuard;
  const microCrag = (ridgedFbm(u * 0.115, 2.3, 3) - 0.42) * (4.8 + 3.0 * leftCrenellation) * notchGuard;
  return base + macroCrag + microCrag;
}

/**
 * Sample sculpted height (world Y) and geological rock/forest shading masks on the La M massif.
 * Models the two distinct geological tiers visible across Caty's 7 reference photos:
 *   1. Lush dark-green forested Meseta de Chipinque apron with vertical fluted buttress spurs (v < -28)
 *   2. Sheer, blocky, steep-walled weathered limestone monoliths rising sharply above the treeline
 */
function sampleLaM(u: number, v: number): {
  y: number;
  limestone: number;
  paleScar: number;
  couloir: number;
  ridgeHighlight: number;
  rockRib: number;
} {
  // Subtle natural sinuosity along the Sierra Madre front.
  const crestV = 7 * Math.sin(u * 0.011) - 5 * Math.exp(-Math.pow((u - 18) / 36, 2));
  const dv = v - crestV;

  const crestY = mCrestHeight(u);
  const { n1, n2, anyNotch } = notchWeights(u);

  const leftMass = smoothstep(28, 76, u) * (1 - smoothstep(135, 175, u));
  const centerMass = smoothstep(-66, -34, u) * (1 - smoothstep(-4, 12, u));
  const rightMass = smoothstep(-156, -126, u) * (1 - smoothstep(-88, -76, u));
  const westWallMass = smoothstep(-270, -220, u) * (1 - smoothstep(-168, -152, u));
  const buttressMask = Math.max(leftMass, centerMass, rightMass, westWallMass * 0.75);

  // Tier 1: Smooth green forested Chipinque / Valle de San Ángel apron sweeping up below the sheer cliffs,
  // sculpted with natural vertical green drainage spurs/gullies visible in caty-la-m-1..7.jpg.
  const apronBaseY = dv < 0
    ? 118 + Math.max(0, (v + 195) * 0.56) + 12 * Math.exp(-Math.pow((v + 78) / 64, 2))
    : 170 - Math.max(0, dv * 0.16);
  const spurWave = Math.sin(u * 0.115 + fbm(u * 0.028, v * 0.018, 2) * 1.4) * 6.5;
  const apronFluting = (spurWave + fbm(u * 0.042, v * 0.016, 3) * 5.2)
    * smoothstep(-185, -72, v) * (1 - smoothstep(-40, -10, dv));
  const floorY = Math.min(238, apronBaseY + apronFluting);

  // Tier 2: Sheer monolithic limestone headwall rising abruptly above the green treeline.
  const northCliffSpan = 86 + 22 * buttressMask - 28 * anyNotch;
  const southCliffSpan = 104 + 18 * buttressMask - 20 * anyNotch;
  const cliffSpan = dv < 0 ? northCliffSpan : southCliffSpan;
  const distNorm = Math.abs(dv) / cliffSpan;

  // Steep blocky upper limestone cliff face easing into talus at the treeline.
  const cliffProfile = Math.exp(-Math.pow(distNorm, 1.78) * 2.30);

  let y = floorY + Math.max(0, crestY - floorY) * cliffProfile;

  // Vertical limestone fluting, bedding ledges, and shadowed chutes beneath both V-notches.
  const cliffFaceMask = smoothstep(1.02, 0.14, distNorm) * smoothstep(222, 260, y);
  const northFaceMask = smoothstep(-105, -8, dv) * smoothstep(18, -6, dv);

  const verticalRibs = (ridgedFbm(u * 0.092, v * 0.016, 4) - 0.40) * 11.5 * cliffFaceMask;
  const fineCrags = fbm(u * 0.15, v * 0.075, 3) * 3.6 * cliffFaceMask;
  const strata = Math.sin(y * 0.22 + u * 0.024 + fbm(u * 0.025, v * 0.025, 2) * 2.1) * 1.7 * cliffFaceMask;

  const notch1Carve = n1 * northFaceMask * 22;
  const notch2Carve = n2 * northFaceMask * 18;

  y = y + verticalRibs + fineCrags + strata - notch1Carve - notch2Carve;

  // Smooth outer perimeter taper so edges tuck cleanly beneath gta-terrain-sierra-2026.glb
  // well south of Zone 4 (z <= 809).
  const uFade = (1 - smoothstep(225, 275, u)) * smoothstep(-310, -255, u);
  const vFadeNorth = smoothstep(-195, -125, v);
  const vFadeSouth = 1 - smoothstep(125, 195, v);
  const edgeMask = uFade * vFadeNorth * vFadeSouth;
  y = THREE.MathUtils.lerp(floorY - 48, y, edgeMask);

  // Geological shading masks:
  // Crisp treeline around y = 228-258 (lush pine-oak forest below, exposed weathered limestone above).
  // Green vegetation creeps slightly upward into both V-notch gullies and shadowed ravines.
  const treelineShift = (fbm(u * 0.055, v * 0.055, 2) * 12) + anyNotch * 20;
  const aboveTreeline = smoothstep(224 + treelineShift, 256 + treelineShift, y);
  const rockRib = Math.max(0, Math.min(1, ridgedFbm(u * 0.092, v * 0.016, 3)));
  const northExposure = dv < 12 ? 1.0 : 0.46;
  const limestone = Math.min(
    1,
    aboveTreeline * smoothstep(0.28, 0.88, cliffProfile) * northExposure * (0.78 + 0.30 * rockRib)
  );

  // Signature pale chalky limestone vertical face scars prominent in ALL 7 photos:
  // lower-west face of Center Buttress + broad sheer face of Right Buttress + subtle streaks on Left Dome.
  const centerScar = Math.exp(-Math.pow((u + 44) / 16, 2))
    * smoothstep(-54, -18, dv) * (1 - smoothstep(-6, 6, dv));
  const rightWallScar = smoothstep(-150, -126, u) * (1 - smoothstep(-90, -78, u))
    * smoothstep(-56, -14, dv) * (1 - smoothstep(4, 16, dv)) * (0.72 + 0.28 * rockRib);
  const leftFaceStreaks = smoothstep(48, 82, u) * (1 - smoothstep(126, 152, u))
    * smoothstep(-52, -14, dv) * (1 - smoothstep(4, 14, dv)) * smoothstep(0.52, 0.88, rockRib) * 0.48;
  const paleScar = Math.min(1, (centerScar * 0.92 + rightWallScar * 0.96 + leftFaceStreaks) * aboveTreeline);

  const couloir = Math.min(
    1,
    Math.max(n1, n2 * 0.92) * smoothstep(-108, -6, dv) * smoothstep(46, -6, dv)
  );
  const ridgeHighlight = smoothstep(0.80, 0.98, cliffProfile) * smoothstep(262, 326, y);

  return { y, limestone, paleScar, couloir, ridgeHighlight, rockRib };
}

/**
 * Runtime-only localized terrain shaping on the cloned `gta-terrain-sierra-2026.glb` scene.
 * Keeps the GLB file on disk untouched and leaves all San Pedro zones/roads/buildings
 * (Zone 4 z <= 809) 100% unmodified. Smoothly recesses coarse 88m DEM ridges directly behind
 * both V-notches and the rear canyon of La M so clean open sky shows through the silhouette.
 */
export function shapeBaseTerrainForLaM(terrainScene: THREE.Object3D): THREE.BufferGeometry[] {
  terrainScene.updateMatrixWorld(true);
  const worldPos = new THREE.Vector3();
  const invMatrix = new THREE.Matrix4();
  const createdGeometries: THREE.BufferGeometry[] = [];

  terrainScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const name = mat?.name ?? obj.name;
    if (name !== 'Chipinque' && name !== 'Sierra_Limestone_Pine') return;

    const srcGeo = obj.geometry;
    const srcPos = srcGeo.attributes.position;
    if (!srcPos) return;

    // Clone geometry so we never mutate the cached useGLTF buffer.
    const geo = srcGeo.clone();
    const count = srcPos.count;
    const floatPos = new Float32Array(count * 3);
    invMatrix.copy(obj.matrixWorld).invert();

    let modified = false;
    for (let i = 0; i < count; i++) {
      const lx = srcPos.getX(i);
      const ly = srcPos.getY(i);
      const lz = srcPos.getZ(i);
      worldPos.set(lx, ly, lz).applyMatrix4(obj.matrixWorld);

      // Strictly keep all of San Pedro and Zone 4 (z <= 809) 100% untouched.
      if (worldPos.z > 825 && worldPos.z < 2200 && worldPos.x > -920 && worldPos.x < 160) {
        const [u, v] = worldToRidge(worldPos.x, worldPos.z);

        // Corridor covering La M, the western escarpment, and rear ridges directly behind both V-notches
        // so coarse background DEM bumps never peek through Notch 1 (u=+18) or Notch 2 (u=-72).
        const corridorU = (1 - smoothstep(210, 340, u)) * smoothstep(-360, -250, u);
        const corridorV = smoothstep(-115, -20, v) * (1 - smoothstep(560, 960, v));
        const mask = corridorU * corridorV;

        if (mask > 0.001) {
          const rearCanyon = smoothstep(12, 145, v);
          const notch1Win = Math.exp(-Math.pow((u - 18) / 44, 2));
          const notch2Win = Math.exp(-Math.pow((u + 72) / 40, 2));
          const eastSaddleWin = smoothstep(155, 205, u) * (1 - smoothstep(250, 330, u));
          const recessWeight = Math.min(1, rearCanyon * 0.94 + notch1Win * 0.90 + notch2Win * 0.88 + eastSaddleWin * 0.68);
          const targetCeiling = THREE.MathUtils.lerp(218, 172, recessWeight);
          if (worldPos.y > targetCeiling) {
            worldPos.y = THREE.MathUtils.lerp(worldPos.y, targetCeiling, mask);
            worldPos.applyMatrix4(invMatrix);
            floatPos[i * 3] = worldPos.x;
            floatPos[i * 3 + 1] = worldPos.y;
            floatPos[i * 3 + 2] = worldPos.z;
            modified = true;
            continue;
          }
        }
      }

      floatPos[i * 3] = lx;
      floatPos[i * 3 + 1] = ly;
      floatPos[i * 3 + 2] = lz;
    }

    if (modified) {
      geo.setAttribute('position', new THREE.BufferAttribute(floatPos, 3));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      obj.geometry = geo;
      createdGeometries.push(geo);
    } else {
      geo.dispose();
    }
  });
  return createdGeometries;
}

function buildLaMGeometry(): THREE.BufferGeometry {
  // High horizontal resolution (240 segments across 585 units ≈ 2.4 units / ~12 m)
  // so both steep asymmetric V-notches, sheer monolith faces, and western escarpment read sharply.
  const segU = 240;
  const segV = 88;
  const uMin = -310;
  const uMax = 275;
  const vMin = -195;
  const vMax = 195;

  const verts = (segU + 1) * (segV + 1);
  const positions = new Float32Array(verts * 3);
  const colors = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);

  // Neutral shading modulation centered at white (#ffffff) so the cloned
  // Sierra_Limestone_Pine satellite/limestone atlas drives the exact same mountain
  // color as the rest of the Sierra Madre, with only gentle relief depth in crevices.
  const cBase = new THREE.Color('#ffffff');
  const cCliffShadow = new THREE.Color('#d4d0c8');
  const cCliffLight = new THREE.Color('#fffcf5');
  const cCouloirShadow = new THREE.Color('#b8b4ac');
  const cRearShade = new THREE.Color('#d0ccc4');
  const tmp = new THREE.Color();

  let ptr = 0;
  let uvPtr = 0;
  for (let j = 0; j <= segV; j++) {
    const tv = j / segV;
    const v = THREE.MathUtils.lerp(vMin, vMax, tv);
    for (let i = 0; i <= segU; i++) {
      const tu = i / segU;
      const u = THREE.MathUtils.lerp(uMin, uMax, tu);
      const [wx, wz] = ridgeToWorld(u, v);
      const { y, limestone, paleScar, couloir, ridgeHighlight, rockRib } = sampleLaM(u, v);

      positions[ptr] = wx;
      positions[ptr + 1] = y;
      positions[ptr + 2] = wz;

      // Exact DEM satellite atlas UVs (normalized [0,1]) matching Sierra_Limestone_Pine.
      const [sU, sV] = terrainUvForWorld(wx, wz);
      uvs[uvPtr] = sU;
      uvs[uvPtr + 1] = sV;
      uvPtr += 2;

      const n1 = fbm(wx * 0.024, wz * 0.024, 3);
      const verticalStreak = 0.5 + 0.5 * Math.sin(u * 0.36 + n1 * 3.4);

      tmp.copy(cBase);
      tmp.lerp(cCliffShadow, limestone * 0.32 * (1 - rockRib));
      tmp.lerp(cCliffLight, (limestone * rockRib * 0.16 + paleScar * 0.18 + ridgeHighlight * 0.12) * (0.75 + 0.25 * verticalStreak));

      if (couloir > 0.01) {
        tmp.lerp(cCouloirShadow, couloir * 0.38);
      }
      if (v > 12) {
        tmp.lerp(cRearShade, smoothstep(12, 102, v) * 0.22);
      }

      colors[ptr] = tmp.r;
      colors[ptr + 1] = tmp.g;
      colors[ptr + 2] = tmp.b;
      ptr += 3;
    }
  }

  const indices: number[] = [];
  const stride = segU + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = (j + 1) * stride + i;
      const d = c + 1;
      // Winding facing +Y (counter-clockwise when viewed from above).
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface SierraMadreLaMProps {
  atmosphere: ValleyAtmosphere;
  addValleyHaze: (mat: THREE.MeshStandardMaterial, atmosphere: ValleyAtmosphere) => void;
  showLabel?: boolean;
  onSelectLaM?: () => void;
}

// Position the optional "La M" label cleanly above the center buttress / east notch
// so it frames the 3-buttress massif without obstructing any peak or sitting in the masthead.
const [LA_M_LABEL_X, LA_M_LABEL_Z] = ridgeToWorld(-8, -20);
const LA_M_LABEL_POS: [number, number, number] = [LA_M_LABEL_X, 332, LA_M_LABEL_Z];

export const SierraMadreLaM: React.FC<SierraMadreLaMProps> = ({
  atmosphere,
  addValleyHaze,
  showLabel = false,
  onSelectLaM,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useMemo(() => buildLaMGeometry(), []);

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      name: 'Sierra_LaM_Limestone',
      color: '#8f8472',
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.65,
    });
    addValleyHaze(mat, atmosphere);
    addGroundDetail(mat, atmosphere, true);
    return mat;
  }, [atmosphere, addValleyHaze]);

  // Share the exact satellite/limestone PBR textures from gta-terrain-sierra-2026.glb
  // (Sierra_Limestone_Pine) so La M matches the rest of the Sierra Madre seamlessly.
  useLayoutEffect(() => {
    const parent = groupRef.current?.parent;
    if (!parent) return;
    let source: THREE.MeshStandardMaterial | null = null;
    parent.traverse((obj) => {
      if (source || !(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial && m.name === 'Sierra_Limestone_Pine' && m.map) {
          source = m;
          break;
        }
      }
    });
    if (!source) return;
    const src = source as THREE.MeshStandardMaterial;
    const clonedMaps: THREE.Texture[] = [];
    const cloneClean = (tex: THREE.Texture | null) => {
      if (!tex) return null;
      const copy = tex.clone();
      copy.offset.set(0, 0);
      copy.repeat.set(1, 1);
      copy.needsUpdate = true;
      clonedMaps.push(copy);
      return copy;
    };
    material.color.set('#ffffff');
    material.map = cloneClean(src.map);
    material.normalMap = cloneClean(src.normalMap);
    if (src.normalScale) material.normalScale.copy(src.normalScale);
    material.roughnessMap = cloneClean(src.roughnessMap);
    material.roughness = src.roughness;
    material.metalness = src.metalness;
    material.envMapIntensity = src.envMapIntensity;
    material.needsUpdate = true;
    return () => {
      for (const t of clonedMaps) t.dispose();
    };
  }, [material]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  return (
    <group ref={groupRef} name="SierraMadre_LaM">
      <mesh geometry={geometry} material={material} receiveShadow castShadow={false} />
      {showLabel && (
        <Html position={LA_M_LABEL_POS} center zIndexRange={[20, 12]} style={{ pointerEvents: 'none' }}>
          <button
            type="button"
            className="la-m-badge"
            aria-label="La M — Sierra Madre"
            title="La M — Sierra Madre"
            onClick={(e) => {
              e.stopPropagation();
              onSelectLaM?.();
            }}
          >
            <span className="la-m-badge-dot" aria-hidden="true" />
            <span>La M</span>
          </button>
        </Html>
      )}
    </group>
  );
};
