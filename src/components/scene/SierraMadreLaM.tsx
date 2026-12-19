import React, { useEffect, useMemo } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { addGroundDetail } from './AaaShaders';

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

// World-space anchor for "La M" (Cerro de la M) on the Sierra Madre crest directly above
// Parque Ecológico Chipinque / Zone 4 (+X East, +Y Up, +Z South; 1 world unit = 5 m).
export const LA_M_CENTER_X = -155;
export const LA_M_CENTER_Z = 1095;
// Natural WNW-ESE strike angle of the Sierra Madre front above Chipinque (~24 deg).
const STRIKE_RAD = 0.42;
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

// Deterministic multi-octave geological noise for authentic Sierra Madre limestone crags.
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
 * Natural rugged Sierra Madre "La M" crest profile along strike `u` (world units).
 * Proportioned to real Cerro de Chipinque limestone geology (NOT smooth geometric cones):
 * - Broad, craggy twin limestone summit massifs at u = +134 (East) and u = -132 (West)
 *   reaching y ~ 348 / 340 (~2,350 m visual relief above San Pedro valley)
 * - Deep, crisp V-shaped central pass at u = 0 dropping to y ~ 236
 * - Steep outer limestone walls dropping to natural flanking passes at |u| ~ 265 (y ~ 214)
 */
function mCrestHeight(u: number): number {
  const eastPeakU = 134;
  const westPeakU = -132;
  const centralNotch = 232;
  const outerPass = 210;

  // Compute each massif shoulder with a slightly rounded-craggy summit crest (avoiding needle tips)
  // while keeping steep, taut diagonal M flanks into the central V and outer passes.
  const isEast = u >= 0;
  const peakU = isEast ? eastPeakU : westPeakU;
  const peakH = isEast ? 350 : 342;
  const distFromPeak = Math.abs(u - peakU);
  const innerSide = Math.abs(u) < Math.abs(peakU);

  // Soft-top peak plateau (~22 units wide) so summits read as rugged limestone massifs, not sharp cones.
  const effDist = Math.max(0, distFromPeak - 11);
  const span = innerSide ? Math.abs(peakU) - 11 : 138;
  const t = Math.max(0, 1 - effDist / span);
  // Crisp S-taper near the pass floor, strong steep straight walls forming the letter M.
  const shaped = Math.pow(t, 1.05) * (0.88 + 0.12 * smoothstep(0, 0.35, t));

  const baseH = innerSide ? centralNotch : outerPass;
  let h = baseH + (peakH - baseH) * shaped;

  // Natural rocky sub-peaks / crag shoulders on the outer flanks (characteristic of Chipinque ridge).
  h += 16 * Math.exp(-Math.pow((u - 196) / 28, 2));
  h += 14 * Math.exp(-Math.pow((u + 194) / 28, 2));
  // Subtle natural rocky outcrop halfway down each inner V wall.
  h += 7 * Math.exp(-Math.pow((u - 62) / 20, 2));
  h += 6 * Math.exp(-Math.pow((u + 66) / 20, 2));

  // Strong multi-scale jagged limestone serration along the entire ridge crest
  // (gently tamed right at the bottom of the V notch so the V stays crisp and unmistakable).
  const vClarity = smoothstep(10, 42, Math.abs(u));
  const macroCrag = fbm(u * 0.026, 4.7, 4) * 11.5 * vClarity;
  const microCrag = (ridgedFbm(u * 0.072, 2.3, 3) - 0.38) * 11.0 * (0.45 + 0.55 * vClarity);
  return h + macroCrag + microCrag;
}

/**
 * Sample sculpted height (world Y) and geological rock/forest shading masks on the La M massif.
 */
function sampleLaM(u: number, v: number): {
  y: number;
  limestone: number;
  couloir: number;
  ridgeHighlight: number;
  rockRib: number;
} {
  // Organic sinuous ridge line matching the Sierra Madre front.
  const crestV = 14 * Math.sin(u * 0.0095) - 16 * Math.exp(-Math.pow(u / 76, 2));
  const dv = v - crestV;

  const crestY = mCrestHeight(u);

  const eastPeak = Math.exp(-Math.pow((u - 134) / 76, 2));
  const westPeak = Math.exp(-Math.pow((u + 132) / 76, 2));
  const peakMass = Math.max(eastPeak, westPeak);
  const centralCouloir = Math.exp(-Math.pow(u / 48, 2));

  // Broad rocky buttresses project northward below each peak; the central V carves a dramatic canyon
  // down toward Chipinque so the M shape reads strongly from both oblique AND high aerial angles.
  const northSpan = 178 + 46 * peakMass - 50 * centralCouloir;
  const southSpan = 152 + 28 * peakMass - 28 * centralCouloir;

  const span = dv < 0 ? northSpan : southSpan;
  const distNorm = Math.abs(dv) / span;

  // Rugged concave-convex limestone cliff profile (steep rocky headwall, natural talus below).
  const crossProfile = Math.exp(-Math.pow(distNorm, 1.32) * 2.05);

  const northApronY = 122 + Math.max(0, (v + 245) * 0.25);
  const southApronY = 174 - Math.max(0, dv * 0.14);
  const floorY = dv < 0 ? northApronY : southApronY;

  let y = floorY + (crestY - floorY) * crossProfile;

  // Geological rock sculpting: vertical limestone ribs, erosion gullies ("chorreaderos"),
  // deep central V-couloir, and tilted limestone bedding strata.
  const faceMask = smoothstep(1.05, 0.12, distNorm);
  const northFaceMask = smoothstep(-168, -14, dv) * smoothstep(22, -6, dv);

  // Steep vertical rock ribs radiating down the north and south faces (eliminates smooth cone look!).
  const ribs = (ridgedFbm(u * 0.052, v * 0.017, 4) - 0.36) * 19.5 * faceMask;
  const fineCrags = fbm(u * 0.11, v * 0.065, 3) * 6.5 * faceMask;
  const couloirCarve = centralCouloir * northFaceMask * 32;
  const strata = Math.sin(y * 0.23 + u * 0.022 + fbm(u * 0.024, v * 0.024, 2) * 2.8) * 3.1 * faceMask;

  y = y + ribs + fineCrags + strata - couloirCarve;

  // Smooth outer skirt taper so the edges tuck cleanly beneath gta-terrain-sierra-2026.glb.
  const absU = Math.abs(u);
  const uFade = 1 - smoothstep(265, 345, absU);
  const vFadeNorth = smoothstep(-255, -162, v);
  const vFadeSouth = 1 - smoothstep(150, 232, v);
  const edgeMask = uFade * vFadeNorth * vFadeSouth;
  y = THREE.MathUtils.lerp(floorY - 46, y, edgeMask);

  // Shading masks: sunlit exposed pale limestone cliffs along the M's twin massifs and crest,
  // contrasting against dark pine-green lower slopes and deep shadowed couloir/backslope.
  const upperBand = smoothstep(218, 295, y);
  const crestMask = smoothstep(0.42, 0.94, crossProfile);
  const northBias = dv < 12 ? 1.0 : 0.42;
  const rockRib = Math.max(0, Math.min(1, ridgedFbm(u * 0.052, v * 0.017, 3)));
  const limestone = Math.min(
    1,
    Math.max(upperBand * crestMask * northBias, smoothstep(255, 315, y) * 0.9) *
      (0.75 + 0.35 * rockRib) *
      (1 - 0.5 * centralCouloir * smoothstep(-140, -18, dv))
  );
  const couloir = Math.min(1, centralCouloir * smoothstep(-165, -10, dv) * smoothstep(65, -8, dv));
  const ridgeHighlight = smoothstep(0.78, 0.98, crossProfile) * smoothstep(235, 325, y);

  return { y, limestone, couloir, ridgeHighlight, rockRib };
}

/**
 * Runtime-only localized terrain shaping on the cloned `gta-terrain-sierra-2026.glb` scene.
 * Keeps the GLB file on disk untouched and leaves all San Pedro zones/roads/buildings
 * (z <= 920) 100% unmodified. Smoothly recesses coarse 88m DEM ridges behind the central
 * V-notch and flanking passes of La M so nothing pokes through the iconic M silhouette.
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

      // Strictly keep all of San Pedro, Zone 4 (z <= 809), and Hotel Chipinque (z = 909) untouched.
      if (worldPos.z > 930 && worldPos.z < 2150 && worldPos.x > -760 && worldPos.x < 540) {
        const [u, v] = worldToRidge(worldPos.x, worldPos.z);
        const absU = Math.abs(u);

        // Wide corridor covering the La M ridge and distant ridges directly behind the V-notch
        // and outer passes so clean open sky shows through the V and flanks.
        const corridorU = 1 - smoothstep(260, 420, absU);
        const corridorV = smoothstep(-145, -30, v) * (1 - smoothstep(480, 880, v));
        const mask = corridorU * corridorV;

        if (mask > 0.001) {
          const rearCanyon = smoothstep(20, 180, v);
          const notchWindow = Math.exp(-Math.pow(u / 82, 2));
          const saddleWindow = smoothstep(160, 245, absU) * (1 - smoothstep(300, 410, absU));
          const targetCeiling = THREE.MathUtils.lerp(
            222,
            182,
            Math.min(1, rearCanyon * 0.9 + notchWindow * 0.78 + saddleWindow * 0.78)
          );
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
  const segU = 180;
  const segV = 80;
  const uMin = -345;
  const uMax = 345;
  const vMin = -255;
  const vMax = 232;

  const verts = (segU + 1) * (segV + 1);
  const positions = new Float32Array(verts * 3);
  const colors = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);

  // Authentic Sierra Madre Oriental palette matched to gta-terrain-sierra-2026.glb:
  // deep pine-oak lower slopes, dry olive mountain scrub, weathered pale limestone cliffs,
  // and rich cool-slate canyon crevices so the M silhouette reads cleanly at every altitude.
  const cPineDark = new THREE.Color('#243829');
  const cPineMid = new THREE.Color('#3f5439');
  const cScrub = new THREE.Color('#656b52');
  const cRockDark = new THREE.Color('#64625b');
  const cLimestone = new THREE.Color('#c8c0ae');
  const cCrestBright = new THREE.Color('#e6dfd0');
  const cCouloirShadow = new THREE.Color('#283333');
  const cRearShade = new THREE.Color('#343d39');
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
      const { y, limestone, couloir, ridgeHighlight, rockRib } = sampleLaM(u, v);

      positions[ptr] = wx;
      positions[ptr + 1] = y;
      positions[ptr + 2] = wz;

      uvs[uvPtr] = tu;
      uvs[uvPtr + 1] = tv;
      uvPtr += 2;

      const n1 = fbm(wx * 0.022, wz * 0.022, 3);
      const n2 = fbm(wx * 0.085, wz * 0.085, 2);
      const strata = 0.5 + 0.5 * Math.sin(y * 0.25 + u * 0.022 + n1 * 2.4);

      tmp.copy(cPineDark).lerp(cPineMid, smoothstep(-0.35, 0.45, n1));
      tmp.lerp(cScrub, smoothstep(168, 248, y) * (0.45 + 0.25 * n2));
      // Blend mottled dark rock fissures with bright stratified limestone cliffs.
      tmp.lerp(cRockDark, limestone * 0.45 * (1 - strata * 0.6));
      tmp.lerp(cLimestone, limestone * (0.58 + 0.42 * strata) * (0.78 + 0.22 * rockRib));
      tmp.lerp(cCrestBright, ridgeHighlight * (0.52 + 0.28 * rockRib));

      if (couloir > 0.01) {
        tmp.lerp(cCouloirShadow, couloir * 0.58);
      }
      if (v > 14) {
        tmp.lerp(cRearShade, smoothstep(14, 118, v) * 0.54);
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

// Position the optional "La M" label cleanly above the central V pass so it never obscures
// either twin peak and stays clear of the top masthead in both default and Sierra Madre views.
const [LA_M_LABEL_X, LA_M_LABEL_Z] = ridgeToWorld(0, -28);
const LA_M_LABEL_POS: [number, number, number] = [LA_M_LABEL_X, 316, LA_M_LABEL_Z];

export const SierraMadreLaM: React.FC<SierraMadreLaMProps> = ({
  atmosphere,
  addValleyHaze,
  showLabel = false,
  onSelectLaM,
}) => {
  const geometry = useMemo(() => buildLaMGeometry(), []);

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      name: 'Sierra_LaM_Limestone',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.52,
    });
    addValleyHaze(mat, atmosphere);
    addGroundDetail(mat, atmosphere, true);
    return mat;
  }, [atmosphere, addValleyHaze]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  return (
    <group name="SierraMadre_LaM">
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
