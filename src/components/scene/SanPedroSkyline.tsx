import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, useGLTF } from '@react-three/drei';
import { Bloom, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { drapeCitySurfaces, LivingCity3D } from './LivingCity3D';
import { getApprovedFeaturedHomes3D } from '../../data/featuredHomes3D';
import { addGroundDetail, addWindowInteriors } from './AaaShaders';
import { InstancedTrees3D } from './InstancedTrees3D';
import {
  HERO_TOWERS,
  Language,
  TimeOfDay,
  TowerId,
  getListingsForTower,
} from '../../data/listings';
import { t } from '../../data/i18n';
import { CameraPreset, SceneManifest, Vec3 } from '../../types/scene';
import { CityFocus, CityLayers, Landmark, municipio, zones } from '../../data/sanPedroZones';
import type { SanPedroCrossing } from '../../data/sanPedroCrossings';
import { StreetLabels3D } from './StreetLabels3D';
import { ZonesOverlay3D } from './ZonesOverlay3D';
import { AvenuesOverlay3D } from './AvenuesOverlay3D';
import { LandmarksLayer3D } from './LandmarksLayer3D';
import { ZoneRevealOverlay3D } from './ZoneRevealOverlay3D';
import type { Zone } from '../../data/sanPedroZones';
import type { ZoneRevealState } from '../../data/zoneReveal';
import { RoundaboutsLayer3D } from './RoundaboutsLayer3D';
import { SierraMadreLaM, shapeBaseTerrainForLaM, type ValleyAtmosphere } from './SierraMadreLaM';
import type { FootprintMask } from './Google3DTilesLayer';
import { TowerBuildingExperience3D } from './TowerBuildingExperience3D';
import { SkyReflections } from './SkyReflections';
import { SUN_TIMES } from '../../data/omnyaShowcase';
import { APARTMENTS } from '../../data/buildingShowcases';
import { buildingCamera, useBuildingCamera } from './useBuildingCamera';
import type {
  MapBuildingMode,
  MapBuildingShowcaseState,
  LiveRoomControls,
} from '../../data/omnyaShowcase';

function assetUrl(relPath: string) {
  if (/^(?:https?:|blob:|data:|\/\/)/.test(relPath)) return relPath;
  return import.meta.env.BASE_URL + relPath.replace(/^\/+/, '');
}

const TERRAIN = 'models/gta-terrain-sierra-2026.glb';
const ROADS = 'models/gta-roads-parks-2026.glb';
const FABRIC = ['east', 'central', 'midwest', 'farwest'];
// Meshopt's district primitives already share GPU buffers. Merging their
// interleaved attributes again at runtime stalls the first landmark frame.
const DISTRICTS = [
  'models/modern-corridor-2026.glb',
  'models/corridor-landmarks-2026.glb',
  'models/san-pedro-west-2026.glb',
  'models/district-centrito-del-valle-2026.glb',
  'models/district-casco-poniente-2026.glb',
  'models/hero-landmarks-wave2-2026.glb',
  'models/hero-landmarks-wave3-2026.glb',
];
const CITY_EXCLUSIONS = ['Club Campestre de Monterrey', 'Punto Valle Town Center'];
const featuredHomes = getApprovedFeaturedHomes3D();

// Drei installs its bundled decoder after extendLoader. Pin the worker-enabled
// Three decoder on the parser too. register deduplicates by callback identity.
type ExtendLoader = NonNullable<Parameters<typeof useGLTF>[3]>;
type ParserPlugin = Parameters<Parameters<ExtendLoader>[0]['register']>[0];
const cityDecoder: ParserPlugin = parser => {
  parser.options.meshoptDecoder = MeshoptDecoder;
  return { name: 'CityMeshopt', beforeRoot: () => null };
};
const configureLoader: ExtendLoader = loader => {
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register(cityDecoder);
};
if (typeof Worker !== 'undefined' && MeshoptDecoder.supported) {
  MeshoptDecoder.useWorkers(2);
  import.meta.hot?.dispose(() => MeshoptDecoder.useWorkers(0));
}
for (const path of [TERRAIN, ROADS, 'models/tower-arbol.glb', 'models/tower-dahlia.glb', 'models/tower-punto-central.glb']) {
  useGLTF.preload(assetUrl(path), assetUrl('draco/'), true, configureLoader);
}

interface SanPedroSkylineProps {
  manifest: SceneManifest;
  timeOfDay: TimeOfDay;
  selectedTower: TowerId | null;
  hoveredTower: TowerId | null;
  activeCamera: CameraPreset;
  layers: CityLayers;
  focus: CityFocus | null;
  onFocusCity: (focus: CityFocus) => void;
  onLandmark: (landmark: Landmark) => void;
  onSelectCrossing?: (crossing: SanPedroCrossing) => void;
  cameraTrigger: number;
  showTraffic?: boolean;
  extraOverlay?: React.ReactNode;
  lang: Language;
  onSelectTower: (towerId: TowerId) => void;
  onHoverTower: (towerId: TowerId | null) => void;
  onSceneReady: () => void;
  tourActive?: boolean;
  onTourStop?: () => void;
  onTourTimeOfDay?: (mode: TimeOfDay) => void;
  useGoogleTiles?: boolean;
  googleMapsApiKey?: string;
  paused?: boolean;
  zoneReveal?: ZoneRevealState | null;
  onRevealZoneChange?: (zone: Zone) => void;
  onSelectLaM?: () => void;
  buildingShowcase?: MapBuildingShowcaseState | null;
  hoveredBuildingFloorId?: string | null;
  liveRoom?: LiveRoomControls;
  hoveredBuildingRoomId?: string | null;
  reducedMotion?: boolean;
  onHoverBuildingFloor?: (id: string | null) => void;
  onActivateBuildingFloor?: (listingId: string) => void;
  onHoverBuildingRoom?: (roomId: string | null) => void;
  onSelectBuildingRoom?: (roomId: string) => void;
}

interface LightingConfig {
  zenith: THREE.Color;
  horizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunPosition: THREE.Vector3;
  sunIntensity: number;
  sunColor: THREE.Color;
  fillIntensity: number;
  fillColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  urbanLightIntensity: number;
  exposure: number;
  environmentIntensity: number;
  nightFactor: number;
  cloud: THREE.Color;
  water: THREE.Color;
  halo: number;
  texturedWindowEmissive: number;
  heroWindowEmissive: number;
  penthouseEmissive: number;
  contextWindowEmissive: number;
  bloomIntensity: number;
}

const COLOR_PENTHOUSE = new THREE.Color('#ffc26f');
const COLOR_WARM = new THREE.Color('#ffce89');
const COLOR_SOFT = new THREE.Color('#ffe2b5');
const COLOR_CONTEXT = new THREE.Color('#f5cb8b');
const COLOR_HIGHLIGHT = new THREE.Color('#c8a97e');

// Fog density is per world unit (5 m). At noon the air veils about 2% of
// the near district and 36–71% of the ridges 6–10 km across the valley.
const LIGHTING_PRESETS: Record<TimeOfDay, LightingConfig> = {
  day: {
    zenith: new THREE.Color('#356fae'),
    horizon: new THREE.Color('#e5e9e6'),
    fogColor: new THREE.Color('#c1d3e2'),
    fogDensity: 0.00076,
    sunPosition: new THREE.Vector3(300, 445, 145),
    sunIntensity: 3.25,
    sunColor: new THREE.Color('#fff4e6'),
    fillIntensity: 0.68,
    fillColor: new THREE.Color('#b8d0e8'),
    hemiSky: new THREE.Color('#deebfa'),
    hemiGround: new THREE.Color('#827769'),
    hemiIntensity: 0.91,
    urbanLightIntensity: 0,
    exposure: 1.16,
    environmentIntensity: 0.58,
    nightFactor: 0,
    cloud: new THREE.Color('#fffaf3'),
    water: new THREE.Color('#16899b'),
    halo: 0,
    texturedWindowEmissive: 0.06,
    heroWindowEmissive: 0.035,
    penthouseEmissive: 0.06,
    contextWindowEmissive: 0.015,
    bloomIntensity: 0.09,
  },
  golden: {
    zenith: new THREE.Color('#48558f'),
    horizon: new THREE.Color('#f8cfad'),
    fogColor: new THREE.Color('#dfbba5'),
    fogDensity: 0.00088,
    sunPosition: new THREE.Vector3(-460, 85, 94),
    sunIntensity: 3.85,
    sunColor: new THREE.Color('#ffcb98'),
    fillIntensity: 0.83,
    fillColor: new THREE.Color('#a7bede'),
    hemiSky: new THREE.Color('#cbd8ed'),
    hemiGround: new THREE.Color('#80665a'),
    hemiIntensity: 0.84,
    urbanLightIntensity: 10,
    exposure: 1.36,
    environmentIntensity: 0.54,
    nightFactor: 0.32,
    cloud: new THREE.Color('#f6d5ba'),
    water: new THREE.Color('#177d90'),
    halo: 0.32,
    texturedWindowEmissive: 0.55,
    heroWindowEmissive: 0.45,
    penthouseEmissive: 0.72,
    contextWindowEmissive: 0.28,
    bloomIntensity: 0.15,
  },
  evening: {
    zenith: new THREE.Color('#111d45'),
    horizon: new THREE.Color('#465783'),
    fogColor: new THREE.Color('#354369'),
    fogDensity: 0.00072,
    sunPosition: new THREE.Vector3(-340, 110, -185),
    sunIntensity: 0.83,
    sunColor: new THREE.Color('#9bb6e2'),
    fillIntensity: 0.51,
    fillColor: new THREE.Color('#748fbe'),
    hemiSky: new THREE.Color('#788fbc'),
    hemiGround: new THREE.Color('#423d49'),
    hemiIntensity: 0.78,
    urbanLightIntensity: 26,
    exposure: 1.28,
    environmentIntensity: 0.46,
    nightFactor: 1,
    cloud: new THREE.Color('#8290af'),
    water: new THREE.Color('#12506c'),
    halo: 0.76,
    texturedWindowEmissive: 1.65,
    heroWindowEmissive: 0.88,
    penthouseEmissive: 1.15,
    contextWindowEmissive: 0.62,
    bloomIntensity: 0.22,
  },
};

function daylight(minutes: number) {
  const { day, golden, evening } = SUN_TIMES;
  return THREE.MathUtils.clamp(minutes < golden ? (minutes - day) / (golden - day)
    : 1 + (minutes - golden) / (evening - golden), 0, 2);
}

type ScalarKey = { [K in keyof LightingConfig]: LightingConfig[K] extends number ? K : never }[keyof LightingConfig];
const lightingKeys = Object.keys(LIGHTING_PRESETS.day) as (keyof LightingConfig)[];
function createLightingSample(mode: TimeOfDay) {
  const preset = LIGHTING_PRESETS[mode];
  return Object.fromEntries(lightingKeys.map(key => {
    const value = preset[key];
    return [key, typeof value === 'number' ? value : value.clone()];
  })) as unknown as LightingConfig;
}

// Reuse the same colors and vectors in all city layers while the range control
// moves. The three named stops retain the existing map's keyboard shortcuts.
function sampleLighting(cfg: LightingConfig, moment: number) {
  const a = moment < 1 ? LIGHTING_PRESETS.day : LIGHTING_PRESETS.golden;
  const b = moment < 1 ? LIGHTING_PRESETS.golden : LIGHTING_PRESETS.evening;
  const t = moment < 1 ? moment : moment - 1;
  for (const key of lightingKeys) {
    const field = cfg[key];
    if (typeof field === 'number') {
      cfg[key as ScalarKey] = THREE.MathUtils.lerp(a[key] as number, b[key] as number, t);
    } else if (field instanceof THREE.Color) {
      field.lerpColors(a[key] as THREE.Color, b[key] as THREE.Color, t);
    } else {
      field.lerpVectors(a.sunPosition, b.sunPosition, t);
    }
  }
}

// One set of linear-space uniforms drives the sky and every pool. The models
// retain these references throughout a lighting change, including during a tour.
function createAtmosphere(mode: TimeOfDay) {
  const cfg = LIGHTING_PRESETS[mode];
  return {
    uMoment: { value: daylight(SUN_TIMES[mode]) },
    lighting: { value: createLightingSample(mode) },
    windowIntensity: { value: cfg.texturedWindowEmissive },
    uTime: { value: 0 },
    uHorizon: { value: cfg.horizon.clone() },
    uZenith: { value: cfg.zenith.clone() },
    uCloud: { value: cfg.cloud.clone() },
    uWater: { value: cfg.water.clone() },
    uSun: { value: cfg.sunPosition.clone().normalize() },
    uSunColor: { value: cfg.sunColor.clone() },
    uDisc: { value: SKY_BOUNCE[mode].disc },
    uNightFactor: { value: cfg.nightFactor },
    uNight: { value: mode === 'evening' ? 1 : 0 },
  };
}

type Atmosphere = ReturnType<typeof createAtmosphere>;

const skyRadiance = /* glsl */ `
  uniform float uTime, uNight, uDisc;
  uniform vec3 uHorizon, uZenith, uSun, uSunColor;

  vec3 skyColor(vec3 ray) {
    float elevation = max(ray.y, 0.0);
    float alignment = max(dot(ray, uSun), 0.0);
    vec3 sky = mix(uHorizon, uZenith, 1.0 - exp(-3.4 * elevation));
    float glow = 0.17 * pow(alignment, 9.0) + 0.54 * pow(alignment, 95.0);
    sky += uSunColor * glow * (1.0 - uNight);
    // The distant terrain and dome must agree even below the geometric horizon.
    return mix(sky, uHorizon * vec3(0.43, 0.47, 0.55), smoothstep(0.0, 0.42, -ray.y));
  }
`;

function createPoolMaterial(name: string, atmosphere: Atmosphere) {
  const pool = name === 'Pool_Water';
  const mat = new THREE.MeshStandardMaterial({
    name, roughness: pool ? 0.075 : 0.11, metalness: 0,
    color: pool ? '#ffffff' : '#92b8d1',
  });
  // Use the same filtered environment, lighting and depth as the architecture.
  // Perturb only the shading normal so water stays flush with its basin.
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = atmosphere.uTime;
    shader.uniforms.uWater = atmosphere.uWater;
    shader.vertexShader = 'varying vec2 vWaterXZ;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
        vWaterXZ = (modelMatrix * vec4(position, 1.0)).xz;`);
    shader.fragmentShader = /* glsl */ `
      uniform float uTime;
      uniform vec3 uWater;
      varying vec2 vWaterXZ;
      vec2 ripple(vec2 direction, float rate) {
        float phase = dot(vWaterXZ, direction) + rate * uTime;
        return normalize(direction) * cos(phase) * (1.0 - smoothstep(1.0, 3.1, fwidth(phase)));
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= uWater;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 slope = ripple(vec2(3.8, 1.6), 1.1) * 0.032
                   + ripple(vec2(-2.0, 6.4), -1.6) * 0.023
                   + ripple(vec2(8.8, 5.7), 1.8) * 0.014;
        normal = normalize(mat3(viewMatrix) * vec3(slope.x, 1.0, slope.y));
      `);
  };
  return mat;
}

const SKY_BOUNCE = {
  day: { ground: new THREE.Color('#978e71'), disc: 14 },
  golden: { ground: new THREE.Color('#a36246'), disc: 18 },
  evening: { ground: new THREE.Color('#322c38'), disc: 0 },
};

// Linear radiance, south pole first (DataTexture.flipY is false). Project the
// sun onto each longitude once, then vary only latitude in the inner product.
function makeSkyTexture(mode: TimeOfDay) {
  const { zenith, horizon, sunPosition, sunColor } = LIGHTING_PRESETS[mode];
  const { ground, disc } = SKY_BOUNCE[mode];
  const sun = sunPosition.clone().normalize();
  const width = 512, height = 256;
  const pixels = new Float32Array(width * height * 4);
  const azimuth = new Float32Array(width);
  const ridge = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const angle = ((x + 0.5) / width - 0.5) * Math.PI * 2;
    azimuth[x] = sun.x * Math.cos(angle) + sun.z * Math.sin(angle);
    // A reflected foothill silhouette, highest along the southern (+Z) skyline.
    ridge[x] = 0.045 + 0.13 * Math.max(0, Math.sin(angle)) + 0.022 * Math.sin(8 * angle)
      + 0.012 * Math.cos(19 * angle) + 0.007 * Math.sin(37 * angle);
  }
  const cityGlow = new THREE.Color(0.16, 0.063, 0.02);
  const glowColor = new THREE.Color();
  const base = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const h = Math.sin(latitude), radius = Math.cos(latitude);
    const sky = 1 - THREE.MathUtils.smoothstep(-h, 0, 0.32);
    base.copy(horizon).lerp(zenith, 1 - Math.exp(-3.4 * Math.max(h, 0)));
    if (mode === 'evening') {
      base.add(glowColor.copy(cityGlow).multiplyScalar(Math.exp(-14 * Math.abs(h))));
    }
    base.lerp(ground, 1 - sky);
    for (let x = 0; x < width; x++) {
      const alignment = Math.max(0, radius * azimuth[x] + h * sun.y);
      // Give the disc a texel-sized footprint so it survives prefiltering.
      const light = sky * (mode === 'evening'
        ? 0.24 * alignment ** 10
        : 0.17 * alignment ** 9 + 0.54 * alignment ** 95
          + disc * 3.8 * THREE.MathUtils.smoothstep(alignment, 0.99983, 0.99998));
      const foothills = sky * THREE.MathUtils.smoothstep(ridge[x] - h, -0.015, 0.015);
      const bay = Math.floor(x / 5);
      const parapet = .016 + .077 * Math.pow(Math.sin(bay * 27.17), 8);
      const skyline = h > -.085 && h < parapet ? .34 : 0;
      const windows = skyline && (x % 5) && Math.sin(x * 43 + y * 13) > .18
        ? LIGHTING_PRESETS[mode].nightFactor * .52 : 0;
      const rim = Math.exp(-26 * Math.abs(h - .11)) * (mode === 'golden' ? .54 : .08);
      const i = (y * width + x) * 4;
      pixels[i] = base.r * (1 - .57 * foothills - skyline) + light * sunColor.r + windows + rim;
      pixels[i + 1] = base.g * (1 - .49 * foothills - skyline) + light * sunColor.g + .53*windows + .62*rim;
      pixels[i + 2] = base.b * (1 - .37 * foothills - skyline) + light * sunColor.b + .26*windows + .4*rim;
      pixels[i + 3] = 1;
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function SkyEnvironment({ atmosphere }: { atmosphere: Atmosphere }) {
  const { scene, gl } = useThree();
  const reflection = useRef<SkyReflections | null>(null);
  React.useLayoutEffect(() => {
    const previous = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    const sky = new SkyReflections(gl, makeSkyTexture, atmosphere.uMoment.value);
    reflection.current = sky;
    scene.environment = sky.texture;
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = previousIntensity;
      reflection.current = null;
      sky.dispose();
    };
  }, [scene, gl, atmosphere]);
  useFrame(() => {
    reflection.current?.update(atmosphere.uMoment.value);
    scene.environmentIntensity = atmosphere.lighting.value.environmentIntensity;
  });
  return null;
}

// Only the distant DEM needs directional airlight. Use radial distance here so
// a ridge keeps the same contrast as it moves across the camera's field of view.
function addValleyHaze(mat: THREE.MeshStandardMaterial, atmosphere: ValleyAtmosphere) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphere);
    shader.fragmentShader = `
      ${skyRadiance}
      ${shader.fragmentShader}
    `.replace('#include <fog_fragment>', /* glsl */ `
      #if defined(USE_FOG) && defined(FOG_EXP2)
        vec3 ray = transformDirectionByInverseViewMatrix(-vViewPosition, viewMatrix);
        float distanceToEye = length(vViewPosition);
        // Keep the near slopes clear and soften the skyline toward the horizon.
        float lowAir = 1.0 - smoothstep(0.04, 0.32, abs(ray.y));
        // Aerial views thin the near fog. Add extinction beyond the city
        // so the extended basin still fades out before the 16,000-unit far plane.
        float opticalDepth = fogDensity * distanceToEye
          * (1.0 + 0.24 * lowAir * smoothstep(160.0, 880.0, distanceToEye))
          + max(distanceToEye - 2750.0, 0.0) * 0.00032;
        float haze = 1.0 - exp(-opticalDepth * opticalDepth);
        vec3 air = mix(fogColor, skyColor(ray), smoothstep(0.42, 1.84, opticalDepth));
        // Shade the foothills toward the valley's cool skylight, retaining
        // detail on the nearest outcrops as the sun drops behind the ridge.
        air = mix(air, uZenith, .13 * (1.0 - smoothstep(.35,1.6,opticalDepth)));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, haze);
      #else
        #include <fog_fragment>
      #endif
    `);
  };
}

function cloneAndBucketScene(source: THREE.Object3D, receiveOnly: boolean, atmosphere: Atmosphere, url: string) {
  const scene = source.clone(true);
  const materials = new Map<THREE.Material, THREE.Material>();
  const reflective: THREE.MeshStandardMaterial[] = [];
  const details: THREE.MeshStandardMaterial[] = [];
  const textured: THREE.MeshStandardMaterial[] = [];
  const windows: THREE.MeshStandardMaterial[] = [];
  const soft: THREE.MeshStandardMaterial[] = [];
  const penthouse: THREE.MeshStandardMaterial[] = [];
  const context: THREE.MeshStandardMaterial[] = [];
  const facades: THREE.MeshStandardMaterial[] = [];
  const lamps: THREE.MeshStandardMaterial[] = [];

  function register(original: THREE.Material) {
    const previous = materials.get(original);
    if (previous) return previous;
    const { name } = original;
    const water = name.startsWith('Water_Pool') || name === 'Pool_Water';
    const mat = water
      ? createPoolMaterial(name, atmosphere)
      : original.clone();
    materials.set(original, mat);
    if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;

    const haze = /^(Sierra_|Chipinque$|Basin$)/.test(name);
    if (haze) addValleyHaze(mat, atmosphere);
    if (!water && (url === TERRAIN || url === ROADS)) addGroundDetail(mat, atmosphere, haze);
    else if (!water && !haze) addWindowInteriors(mat, atmosphere);
    // At municipal scale roof equipment, railings and ornamental plantings
    // occupy fractions of a pixel, yet their separate draws dominate CPU time.
    if (mat.visible && /^(Fan|Louvers|Railing_Glass|Agave|Hedge|OakSpray|Bark)$/.test(name)) {
      details.push(mat);
    }
    const bronze = name.includes('Facade_Bronze');
    const railing = name.includes('Railing_Glass') || name.includes('Glass_Balustrade');
    const archGlass = !railing && name.includes('Glass');
    if (bronze || railing || archGlass || name.includes('WindowGlow_')) {
      mat.roughness = bronze ? 0.32 : railing ? 0.14 : THREE.MathUtils.clamp(mat.roughness, 0.105, 0.18);
    }
    if (mat.normalMap) {
      const balance = (n: number) => (n < 0 ? -1 : 1) * THREE.MathUtils.clamp(Math.abs(n), 1, 1.15);
      mat.normalScale.set(balance(mat.normalScale.x), balance(mat.normalScale.y));
    }
    const glossy = mat.roughness < 0.35 || /glass|window|water|brass|steel|alumini?um|curtain|metal/i.test(name);
    mat.envMapIntensity = water ? 1.85 : glossy ? 1.65 : 0.65;
    if (glossy) reflective.push(mat);

    const addGlow = (bucket: THREE.MeshStandardMaterial[], color: THREE.Color) => {
      mat.emissive.copy(color);
      mat.emissiveIntensity = 0;
      if (bucket !== facades) mat.toneMapped = false;
      bucket.push(mat);
    };
    // Retain the GLB's emissive factor and multicolored room texture.
    if (mat.emissiveMap && name.includes('WindowGlow')) {
      mat.emissiveIntensity = atmosphere.windowIntensity.value;
      textured.push(mat);
    } else if (name.includes('WindowGlow_Penthouse')) addGlow(penthouse, COLOR_PENTHOUSE);
    else if (name.includes('WindowGlow_Warm')) addGlow(windows, COLOR_WARM);
    else if (name.includes('WindowGlow_Soft')) addGlow(soft, COLOR_SOFT);
    else if (name.includes('ContextWindowGlow')) addGlow(context, COLOR_CONTEXT);
    else if (name.includes('PromenadeLight')) addGlow(lamps, COLOR_WARM);
    else if (bronze || name.includes('Facade_Travertine')) addGlow(facades, COLOR_HIGHLIGHT);
    return mat;
  }

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.receiveShadow = true;
    obj.castShadow = !receiveOnly;
    obj.material = Array.isArray(obj.material) ? obj.material.map(register) : register(obj.material);
  });
  const shapedGeometries = url === TERRAIN ? shapeBaseTerrainForLaM(scene) : [];
  return { scene, materials, shapedGeometries, reflective, textured, windows, soft, penthouse, context, facades, lamps, details, overview: false };
}

function fadeEmission(bucket: THREE.MeshStandardMaterial[], target: number, k: number) {
  if (!bucket.length) return;
  const current = bucket[0].emissiveIntensity;
  if (Math.abs(current - target) < 0.001) return;
  const value = THREE.MathUtils.lerp(current, target, k);
  for (const mat of bucket) mat.emissiveIntensity = value;
}

interface ModelProps {
  url: string;
  timeOfDay: TimeOfDay;
  atmosphere: Atmosphere;
}

function useSceneModel({ url, atmosphere }: ModelProps, receiveOnly: boolean, boost = 0) {
  const { scene } = useGLTF(assetUrl(url), assetUrl('draco/'), true, configureLoader);
  const gl = useThree(state => state.gl);
  const model = useMemo(
    () => scene && cloneAndBucketScene(scene, receiveOnly, atmosphere, url),
    [scene, receiveOnly, atmosphere, url]
  );
  React.useLayoutEffect(() => {
    if (!model || receiveOnly) return;
    // A newly streamed caster invalidates the cached shadow even at rest.
    gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.needsUpdate = true; };
  }, [gl, model, receiveOnly]);
  useEffect(() => () => {
    model?.materials.forEach((mat) => mat.dispose());
    model?.shapedGeometries.forEach((geo) => geo.dispose());
  }, [model]);

  useFrame(({ scene: world, camera }, delta) => {
    if (!model) return;
    const overview = camera.position.y > (model.overview ? 760 : 900);
    if (model.overview !== overview && model.details.length) {
      model.overview = overview;
      for (const mat of model.details) mat.visible = !overview;
      gl.shadowMap.needsUpdate = true;
    }
    // Three uses scene.environmentIntensity unless the material owns an explicit map.
    // Borrow the filtered sky without taking ownership of its lifetime.
    if (model.reflective.length && model.reflective[0].envMap !== world.environment) {
      for (const mat of model.reflective) mat.envMap = world.environment;
    }
    const cfg = atmosphere.lighting.value;
    const k = 1 - Math.exp(-3.8 * delta);
    for (const mat of model.textured) mat.emissiveIntensity = atmosphere.windowIntensity.value;
    fadeEmission(model.context, cfg.contextWindowEmissive, k);
    fadeEmission(model.windows, cfg.heroWindowEmissive + boost * 0.09, k);
    fadeEmission(model.soft, cfg.heroWindowEmissive * 0.78 + boost * 0.07, k);
    fadeEmission(model.penthouse, cfg.penthouseEmissive + boost * 0.12, k);
    fadeEmission(model.facades, boost * 0.045, k);
    fadeEmission(model.lamps, cfg.halo * 1.7, k);
  });
  return model?.scene;
}

class OptionalPerimeter extends React.Component<React.PropsWithChildren<{ fallback?: React.ReactNode }>> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback ?? null : this.props.children;
  }
}

function OptionalLayer({ children }: React.PropsWithChildren) {
  return (
    <OptionalPerimeter>
      <Suspense fallback={null}>{children}</Suspense>
    </OptionalPerimeter>
  );
}

// District replacements shared by both maps, including before satellite masks arrive.
const SUPERSEDED_PERIMETER_NODES = [
  'KOI', 'Club Campestre', 'Metropolitan III', 'Metropolitan II', 'Safi', 'Helicon', 'Magma', 'Malva',
];

function DistrictModel({
  excludeNodes,
  castShadow = true,
  ...props
}: ModelProps & { excludeNodes?: string[]; castShadow?: boolean }) {
  const scene = useSceneModel(props, !castShadow);
  React.useLayoutEffect(() => {
    if (!scene || !excludeNodes?.length) return;
    const excluded = new Set(excludeNodes);
    const hidden: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      // GLTFLoader sanitizes spaces in Object3D.name but keeps the source name.
      if (obj.visible && (excluded.has(obj.name) || excluded.has(obj.userData.name))) {
        hidden.push(obj);
        obj.visible = false;
      }
    });
    return () => { for (const obj of hidden) obj.visible = true; };
  }, [scene, excludeNodes]);
  return scene ? <primitive object={scene} dispose={null} /> : null;
}

const CAMERA_FOV = 40;

function towerCrown(anchor: SceneManifest['towers'][TowerId]): Vec3 {
  // The exported pin includes vertical clearance for the old floating badge.
  return [anchor.pinPosition[0], anchor.center[1] + anchor.heightUnits / 2, anchor.pinPosition[2]];
}

// Project the overview once on resize. Reserve the expanded label height, so
// hovering never moves a neighbouring pin. The needles stay attached at the base.
function overviewPins(manifest: SceneManifest, width: number, height: number) {
  const { position, target } = manifest.cameraPresets.overview;
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height);
  camera.position.fromArray(position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const pins = (Object.keys(manifest.towers) as TowerId[]).map((id) => {
    const point = new THREE.Vector3(...towerCrown(manifest.towers[id])).project(camera);
    const stem = id === 'torre-arbol' ? 40 : 24;
    return { id, x: point.x * width / 2, bottom: -point.y * height / 2 - stem, stem };
  });
  pins.sort((a, b) => b.bottom - a.bottom);
  for (const [i, pin] of pins.entries()) {
    for (let j = 0; j < i; j++) {
      const lower = pins[j];
      if (Math.abs(lower.x - pin.x) >= 124) continue;
      const lift = Math.max(0, Math.ceil(pin.bottom - lower.bottom + 40));
      pin.stem += lift;
      pin.bottom -= lift;
    }
  }
  return pins;
}

function HeroTowers({
  manifest, atmosphere, timeOfDay, selectedTower, hoveredTower, tourActive, buildingShowcase, lang, onSelectTower, onHoverTower,
}: Pick<SanPedroSkylineProps,
  'manifest' | 'timeOfDay' | 'selectedTower' | 'hoveredTower' | 'tourActive' | 'buildingShowcase' | 'lang' | 'onSelectTower' | 'onHoverTower'
> & { atmosphere: Atmosphere }) {
  const { width, height } = useThree((state) => state.size);
  const pins = useMemo(() => overviewPins(manifest, width, height), [manifest, width, height]);
  const [nearby, setNearby] = useState(false);
  useFrame(({ camera }) => {
    const next = camera.position.length() < (nearby ? 680 : 620);
    if (next !== nearby) setNearby(next);
  });
  return pins.map(({ id: towerId, stem }) => {
    const isFocusedBuilding = buildingShowcase?.towerId === towerId;
    return (
      <HeroTowerModel
        key={towerId}
        towerId={towerId}
        anchor={manifest.towers[towerId]}
        stem={stem}
        atmosphere={atmosphere}
        timeOfDay={timeOfDay}
        isSelected={selectedTower === towerId || isFocusedBuilding}
        isHovered={hoveredTower === towerId}
        showPin={nearby && !selectedTower && !tourActive && !buildingShowcase}
        lang={lang}
        onSelect={() => {
          if (!buildingShowcase) onSelectTower(towerId);
        }}
        onHover={(h) => {
          if (!buildingShowcase) onHoverTower(h ? towerId : null);
        }}
      />
    );
  });
}

function StandaloneHeroMesh({
  url,
  timeOfDay,
  atmosphere,
  emphasis,
  onSelect,
  onHover,
}: {
  url: string;
  timeOfDay: TimeOfDay;
  atmosphere: Atmosphere;
  emphasis: number;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const scene = useSceneModel({ url, timeOfDay, atmosphere }, false, emphasis);
  if (!scene) return null;
  return (
    <primitive
      object={scene}
      dispose={null}
      onClick={(e: { stopPropagation: () => void; delta: number }) => {
        e.stopPropagation();
        if (e.delta <= 3) onSelect();
      }}
      onPointerOver={(e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHover(true);
      }}
      onPointerOut={(e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHover(false);
      }}
    />
  );
}

function HeroTowerModel({
  towerId,
  anchor,
  stem,
  atmosphere,
  timeOfDay,
  isSelected,
  isHovered,
  showPin,
  lang,
  onSelect,
  onHover,
}: {
  towerId: TowerId;
  anchor: SceneManifest['towers'][TowerId];
  stem: number;
  atmosphere: Atmosphere;
  timeOfDay: TimeOfDay;
  isSelected: boolean;
  isHovered: boolean;
  showPin: boolean;
  lang: Language;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const meta = HERO_TOWERS[towerId];
  const listings = getListingsForTower(towerId);
  const copy = t(lang);
  const emphasis = isSelected ? 1 : isHovered ? 0.65 : 0;

  return (
    <group>
      {anchor.modelUrl ? (
        <OptionalPerimeter>
          <StandaloneHeroMesh
            url={anchor.modelUrl}
            timeOfDay={timeOfDay}
            atmosphere={atmosphere}
            emphasis={emphasis}
            onSelect={onSelect}
            onHover={onHover}
          />
        </OptionalPerimeter>
      ) : (
        <mesh
          position={anchor.center}
          onClick={(e) => {
            e.stopPropagation();
            if (e.delta <= 3) onSelect();
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            onHover(true);
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            onHover(false);
          }}
        >
          <boxGeometry args={[6.4, anchor.heightUnits, 6.4]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {showPin && (
        <Html
          position={towerCrown(anchor)}
          className="flex w-max flex-col items-center"
          style={{ transform: 'translate(-50%, -100%)', pointerEvents: 'none' }}
          zIndexRange={[23, 22]}
        >
          <button
            type="button"
            data-tower-id={towerId}
            aria-label={`${meta.name}, ${copy.unitsCount(listings.length)} · ${lang === 'es' ? 'Entrar al tour 3D' : 'Enter 3D tour'}`}
            onClick={(e) => {
              e.stopPropagation();
              onHover(false);
              onSelect();
            }}
            onMouseEnter={() => onHover(true)}
            onMouseLeave={() => onHover(false)}
            className="group pointer-events-auto cursor-pointer rounded-full border border-[#e6d9c6]/65 bg-[#1F2A44]/90 px-3 py-1.5 whitespace-nowrap text-[#F7F3EC] shadow-[0_8px_24px_rgba(12,18,32,0.45)] backdrop-blur-md transition-all select-none hover:-translate-y-0.5 hover:border-[#F7F3EC] hover:bg-[#1F2A44] focus-visible:outline focus-visible:outline-[#f3d5a4]"
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block size-2 rounded-full bg-[#f5c76b] shadow-[0_0_0_3px_rgba(245,199,107,0.28)]"
              />
              <span className="font-serif-editorial text-[14px] leading-[17px] font-semibold tracking-wide">
                {meta.name}
              </span>
              <span className="rounded-full bg-[#F7F3EC] px-1.5 py-0.5 text-[10px] leading-none font-bold tracking-[0.08em] text-[#1F2A44] uppercase">
                3D
              </span>
            </span>
            <span
              className={`mt-0.5 text-[10px] leading-3 font-semibold tracking-[0.08em] text-[#E6D9C6] uppercase group-focus-visible:block ${isHovered ? 'block' : 'hidden'}`}
            >
              {lang === 'es' ? 'Entrar · Tour 3D →' : 'Enter · 3D Tour →'} · {copy.unitsCount(listings.length)}
            </span>
          </button>
          <span
            aria-hidden="true"
            className={`w-px bg-[#d8b683]/90 ${towerId === 'torre-arbol' ? 'h-10' : 'h-6'}`}
            style={{ minHeight: stem }}
          />
          <span
            aria-hidden="true"
            className="absolute bottom-0 size-[5px] translate-y-1/2 rounded-full bg-[#f2d6a6] shadow-[0_0_6px_1px_rgba(216,182,131,0.7)]"
          />
        </Html>
      )}
    </group>
  );
}

// Probe short spans of each lane once for all cars. Unverified spans remain
// hidden. A ray starting above the skyline detects a roof before the roadway.
function createTrafficProbe(curves: THREE.CatmullRomCurve3[], masks: FootprintMask[]) {
  const lanes = curves.map(curve => {
    const points = curve.getSpacedPoints(Math.ceil(curve.getLength() / 1.25));
    const heights = new Float32Array(points.length).fill(NaN);
    // A cached height must never keep an evicted Google tile in memory.
    const surfaces = new Array<WeakRef<THREE.Object3D> | undefined>(points.length);
    return { points, heights, surfaces };
  });
  const ray = Object.assign(new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 129), {
    firstHitOnly: true,
  });
  const normal = new THREE.Vector3();
  let lane = 0;
  let index = 0;
  let root: THREE.Group;
  function stillLoaded(surface?: WeakRef<THREE.Object3D>) {
    let node: THREE.Object3D | null | undefined = surface?.deref();
    while (node && node !== root) node = node.parent;
    return !!node && node === root;
  }
  return {
    refresh(terrain: THREE.Group) {
      root = terrain;
      const deadline = performance.now() + 1.5;
      for (let n = 0; n < 4; n++) {
        const { points, heights, surfaces } = lanes[lane];
        const { x, y, z } = points[index];
        heights[index] = NaN;
        surfaces[index] = undefined;
        // CPU raycasts see the original photogrammetry, not the displaced vertices.
        if (!masks.some(m => x >= m.minX - 0.6 && x <= m.maxX + 0.6 &&
                             z >= m.minZ - 0.6 && z <= m.maxZ + 0.6)) {
          ray.ray.origin.set(x, y + 128, z);
          const hit = ray.intersectObject(terrain, true)[0];
          if (hit?.face && Math.abs(hit.point.y - y) <= 0.8 &&
              normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y > 0.9) {
            heights[index] = hit.point.y;
            surfaces[index] = new WeakRef(hit.object);
          }
        }
        if (++index === points.length) {
          index = 0;
          lane = (lane + 1) % lanes.length;
        }
        if (performance.now() >= deadline) break;
      }
    },
    height(curveIdx: number, u: number) {
      const { heights, surfaces } = lanes[curveIdx];
      const at = u * (heights.length - 1);
      const i = Math.floor(at);
      const a = heights[i], b = heights[i + 1];
      // Reject discontinuities, including either end of a covered segment.
      if (!(Math.abs(a - b) < 0.35) || !stillLoaded(surfaces[i]) || !stillLoaded(surfaces[i + 1])) return NaN;
      return THREE.MathUtils.lerp(a, b, at - i);
    },
  };
}

function TrafficFlow({
  paths,
  timeOfDay,
  terrain,
  masks,
}: {
  paths: SceneManifest['trafficPaths'];
  timeOfDay: TimeOfDay;
  terrain?: React.RefObject<THREE.Group | null>;
  masks: FootprintMask[];
}) {
  const curves = useMemo(() => paths.filter(p => p.points.length >= 2).map(p =>
    new THREE.CatmullRomCurve3(p.points.map(pt => new THREE.Vector3(...pt)))
  ), [paths]);
  const probe = useMemo(() => terrain ? createTrafficProbe(curves, masks) : null, [curves, terrain, masks]);
  const hidden = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), []);

  const carsPerPath = 9;
  const totalCars = curves.length * carsPerPath;
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const cabinRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const tailRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const tan = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const lookTarget = useMemo(() => new THREE.Vector3(), []);

  const seeds = useMemo(() => {
    const palette = ['#1b1f26', '#d8d5ce', '#3c434d', '#8e939b', '#272420', '#c7bca8'];
    const out: { curveIdx: number; offset: number; speed: number; color: string; isSuv: boolean }[] = [];
    for (let c = 0; c < curves.length; c++) {
      for (let i = 0; i < carsPerPath; i++) {
        const hash = c * 13 + i * 7;
        out.push({
          curveIdx: c,
          offset: (i / carsPerPath + ((c * 0.19 + i * 0.041) % 0.11)) % 1,
          speed: 0.015 + (hash % 5) * 0.0024,
          color: palette[hash % palette.length],
          isSuv: hash % 3 === 0,
        });
      }
    }
    return out;
  }, [curves.length]);

  useEffect(() => {
    if (!bodyRef.current) return;
    const col = new THREE.Color();
    for (let i = 0; i < seeds.length; i++) {
      col.set(seeds[i].color);
      bodyRef.current.setColorAt(i, col);
    }
    if (bodyRef.current.instanceColor) {
      bodyRef.current.instanceColor.needsUpdate = true;
    }
  }, [seeds]);

  useFrame(({ clock }) => {
    if (
      !bodyRef.current ||
      !cabinRef.current ||
      !headRef.current ||
      !tailRef.current ||
      curves.length === 0
    ) {
      return;
    }
    if (terrain?.current) probe?.refresh(terrain.current);
    const elapsed = clock.elapsedTime;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const u = (s.offset + elapsed * s.speed) % 1;
      const curve = curves[s.curveIdx];
      const roadY = probe?.height(s.curveIdx, u);
      if (roadY !== undefined && !Number.isFinite(roadY)) {
        bodyRef.current.setMatrixAt(i, hidden);
        cabinRef.current.setMatrixAt(i, hidden);
        headRef.current.setMatrixAt(i, hidden);
        tailRef.current.setMatrixAt(i, hidden);
        continue;
      }
      curve.getPointAt(u, pos);
      curve.getTangentAt(u, tan).normalize();

      // Ground-hugging vehicle chassis (~1.9m wide x 1.0m body x 4.5m long)
      const len = s.isSuv ? 0.96 : 0.88;
      const bodyH = s.isSuv ? 0.2 : 0.16;
      pos.y = roadY === undefined ? pos.y + 0.22 : roadY + bodyH * 0.5 + 0.015;
      dummy.position.copy(pos);
      lookTarget.copy(dummy.position).add(tan);
      dummy.up.copy(up);
      dummy.lookAt(lookTarget);
      dummy.scale.set(0.38, bodyH, len);
      dummy.updateMatrix();
      bodyRef.current.setMatrixAt(i, dummy.matrix);

      // Tinted cabin greenhouse slightly aft of center
      dummy.position.copy(pos).addScaledVector(up, bodyH * 0.72).addScaledVector(tan, -0.06);
      lookTarget.copy(dummy.position).add(tan);
      dummy.lookAt(lookTarget);
      dummy.scale.set(0.32, s.isSuv ? 0.15 : 0.12, len * 0.56);
      dummy.updateMatrix();
      cabinRef.current.setMatrixAt(i, dummy.matrix);

      // Subtle headlights at front bumper
      dummy.position.copy(pos).addScaledVector(tan, len * 0.52).addScaledVector(up, 0.02);
      lookTarget.copy(dummy.position).add(tan);
      dummy.lookAt(lookTarget);
      dummy.scale.set(0.28, 0.07, 0.14);
      dummy.updateMatrix();
      headRef.current.setMatrixAt(i, dummy.matrix);

      // Subtle crimson taillights at rear bumper
      dummy.position.copy(pos).addScaledVector(tan, -len * 0.52).addScaledVector(up, 0.03);
      lookTarget.copy(dummy.position).add(tan);
      dummy.lookAt(lookTarget);
      dummy.scale.set(0.26, 0.065, 0.1);
      dummy.updateMatrix();
      tailRef.current.setMatrixAt(i, dummy.matrix);
    }
    bodyRef.current.instanceMatrix.needsUpdate = true;
    cabinRef.current.instanceMatrix.needsUpdate = true;
    headRef.current.instanceMatrix.needsUpdate = true;
    tailRef.current.instanceMatrix.needsUpdate = true;
  });

  if (totalCars === 0) return null;

  const isDark = timeOfDay === 'evening';
  const isGolden = timeOfDay === 'golden';
  const headOpacity = isDark ? 0.94 : isGolden ? 0.72 : 0.25;
  const tailOpacity = isDark ? 0.88 : isGolden ? 0.64 : 0.22;

  return (
    <group>
      <instancedMesh ref={bodyRef} args={[undefined, undefined, totalCars]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.28} metalness={0.55} />
      </instancedMesh>
      <instancedMesh ref={cabinRef} args={[undefined, undefined, totalCars]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#101722" roughness={0.12} metalness={0.75} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, totalCars]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          color={isDark ? '#fff1cc' : '#fff8e8'}
          transparent
          opacity={headOpacity}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh ref={tailRef} args={[undefined, undefined, totalCars]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          color="#e83b30"
          transparent
          opacity={tailOpacity}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

function AtmosphericClouds({ atmosphere }: { atmosphere: Atmosphere }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: atmosphere,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position;
        // Ignore translation and project the dome onto the far depth plane.
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${skyRadiance}
      uniform vec3 uCloud;
      varying vec3 vRay;

      float hash21(vec2 p) {
        vec3 p3 = fract(p.xyx * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise2d(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
                   mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float sum = 0.0, weight = 0.52;
        for (int i = 0; i < 5; i++) {
          sum += weight * noise2d(p);
          p = mat2(1.72, 1.07, -1.07, 1.72) * p + 5.3;
          weight *= 0.49;
        }
        return sum;
      }
      void main() {
        vec3 ray = normalize(vRay);
        vec3 sky = skyColor(ray);
        float sun = max(dot(ray, uSun), 0.0);
        float disc = smoothstep(0.999981, 0.999995, sun);
        sky += disc * uSunColor * uDisc;

        if (ray.y > 0.0) {
          // Project onto a high cloud deck. An unbounded wind offset avoids UV seams.
          vec2 uv = ray.xz / (ray.y + 0.085);
          vec2 wind = vec2(0.003, -0.001) * uTime;
          vec2 p = uv * vec2(0.62, 1.28) + wind;
          p.y += 0.48 * noise2d(p * 0.74 - wind * 0.35);
          float density = fbm(p);
          float cover = smoothstep(0.49, 0.77, density) * smoothstep(0.01, 0.16, ray.y);
          float edge = 1.0 - smoothstep(0.51, 0.74, density);
          vec3 cloud = uCloud * (0.8 + edge * 0.28 + 0.31 * pow(sun, 6.0));
          // Thin, stretched high cloud above the slower, denser lower deck.
          vec2 streak = uv * vec2(0.53, 4.5) + wind * 1.6 + density * 0.8;
          float cirrus = smoothstep(0.51, 0.88, noise2d(streak)) * smoothstep(0.05, 0.35, ray.y);
          sky = mix(sky, uCloud, cirrus * mix(0.14, 0.045, uNight));
          sky = mix(sky, cloud, cover * mix(0.58, 0.24, uNight));

          if (uNight > 0.0 && ray.y > 0.08) {
            // Fixed celestial coordinates with a sparse range of stellar magnitudes.
            vec2 grid = ray.xz / (1.0 + ray.y) * 185.0;
            vec2 cell = floor(grid);
            float seed = hash21(cell);
            vec2 point = fract(grid) - 0.2 - 0.6 * vec2(hash21(cell + 13.0), hash21(cell + 2.0));
            float star = (1.0 - smoothstep(0.0, 0.13, length(point))) * smoothstep(0.974, 1.0, seed);
            float light = 0.34 + 0.025 * sin(seed * 630.0 + uTime * (0.6 + seed));
            sky += star * light * uNight * smoothstep(0.08, 0.34, ray.y) * (1.0 - cover);
          }
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }), [atmosphere]);
  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh frustumCulled={false} renderOrder={1000}>
      <sphereGeometry args={[1, 32, 16]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const falloff = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  falloff.addColorStop(0, 'rgba(255,255,255,1)');
  falloff.addColorStop(0.1, 'rgba(255,255,255,0.78)');
  falloff.addColorStop(0.27, 'rgba(255,255,255,0.32)');
  falloff.addColorStop(0.6, 'rgba(255,255,255,0.075)');
  falloff.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = falloff;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const BEACON_POSITIONS_CORE = new Float32Array([
  11.75, 31.8, 26.74,
  -16.36, 27.6, 46.54,
]);

const BEACON_POSITIONS_ALL = new Float32Array([
  11.75, 31.8, 26.74,
  -16.36, 27.6, 46.54,
  97.14, 34, -56.5,
  584, 56.8, 73.3,
  517.8, 47.5, -15.6,
]);

function CrownBeacons({
  atmosphere,
  includePerimeter,
}: {
  atmosphere: Atmosphere;
  includePerimeter: boolean;
}) {
  const uniforms = useMemo(() => ({ uTime: atmosphere.uTime }), [atmosphere]);
  const positions = includePerimeter ? BEACON_POSITIONS_ALL : BEACON_POSITIONS_CORE;
  return (
    <points key={includePerimeter ? 'all' : 'core'}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <shaderMaterial
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        vertexShader={`
          uniform float uTime;
          varying float pulse;
          void main() {
            vec4 view = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * view;
            gl_PointSize = clamp(540.0 / max(1.0, -view.z), 3.0, 6.0);
            pulse = 0.08 + 0.92 * pow(0.5 + 0.5 * sin(uTime * 2.35 + position.x * 0.13), 3.0);
          }
        `}
        fragmentShader={`
          varying float pulse;
          void main() {
            vec2 d = gl_PointCoord - 0.5;
            float r2 = dot(d, d);
            float glow = exp(-48.0 * r2) + 0.14 * exp(-14.0 * r2);
            gl_FragColor = vec4(1.9, 0.035, 0.012, glow * pulse);
          }
        `}
      />
    </points>
  );
}

function PaseoLights({ manifest, terrain }: {
  manifest: SceneManifest;
  terrain: React.RefObject<THREE.Group | null>;
}) {
  const lights = useRef<THREE.InstancedMesh>(null);
  const texture = useMemo(makeGlowTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  const samples = useMemo(() => {
    const positions: THREE.Vector3[] = [];
    for (const { name, points } of manifest.trafficPaths) {
      if (!name.startsWith('Roble ') && !name.startsWith('Ricardo Margáin ')) continue;
      // Match the exported lamp posts on the right shoulder of each carriageway.
      const offset = name.startsWith('Roble ') ? 0.69 : 1.01;
      for (let i = 1; i < points.length - 1; i += 3) {
        const [x, y, z] = points[i];
        if (Math.max(Math.abs(x), Math.abs(z)) > 188) continue;
        const dx = points[i + 1][0] - points[i - 1][0];
        const dz = points[i + 1][2] - points[i - 1][2];
        const k = offset / Math.max(0.001, Math.hypot(dx, dz));
        positions.push(new THREE.Vector3(x - dz * k, y, z + dx * k));
      }
    }
    return positions;
  }, [manifest]);
  const probe = useMemo(() => ({
    ray: Object.assign(new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 4), {
      firstHitOnly: true,
    }),
    normal: new THREE.Vector3(),
    pose: new THREE.Object3D(),
    axis: new THREE.Vector3(0, 0, 1),
    index: 0,
    next: 0,
  }), [samples]);

  // Spread terrain queries over frames and recheck as higher resolution tiles arrive.
  useFrame(({ clock }) => {
    const mesh = lights.current;
    if (!mesh || !samples.length || clock.elapsedTime < probe.next) return;
    const { pose, normal, ray, axis } = probe;
    const i = probe.index;
    pose.position.copy(samples[i]);
    normal.set(0, 1, 0);
    if (terrain.current) {
      ray.ray.origin.copy(samples[i]).y += 2;
      const hit = ray.intersectObject(terrain.current, true)[0];
      if (hit?.face) {
        pose.position.copy(hit.point);
        normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      } else {
        normal.setScalar(0);
      }
    }
    // Hide missing surfaces and steep sides of trees or buildings.
    pose.scale.setScalar(normal.y > 0.92 ? 1 : 0);
    pose.position.addScaledVector(normal, 0.018);
    pose.quaternion.setFromUnitVectors(axis, normal);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    mesh.count = Math.max(mesh.count, i + 1);
    mesh.instanceMatrix.needsUpdate = true;
    probe.index = (i + 1) % samples.length;
    if (probe.index === 0) probe.next = terrain.current ? clock.elapsedTime + 2 : Infinity;
  });

  return (
    <instancedMesh ref={lights} args={[undefined, undefined, samples.length]} count={0} frustumCulled={false}>
      <planeGeometry args={[3.8, 3.8]} />
      <meshBasicMaterial map={texture} color="#ffcf91" transparent opacity={0.45}
        blending={THREE.AdditiveBlending} depthWrite={false} />
    </instancedMesh>
  );
}

function LampHalos({ manifest, timeOfDay }: Pick<SanPedroSkylineProps, 'manifest' | 'timeOfDay'>) {
  const texture = useMemo(makeGlowTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useRef<THREE.PointsMaterial>(null);
  const positions = useMemo(() => {
    const points: number[] = [];
    // Subtle podium glow halos around each hero tower base
    (Object.keys(manifest.towers) as TowerId[]).forEach((id) => {
      const [cx, cy, cz] = manifest.towers[id].center;
      const baseY = Math.max(0.8, cy - manifest.towers[id].heightUnits * 0.5 + 1.8);
      for (let a = 0; a < 4; a++) {
        const ang = (a / 4) * Math.PI * 2 + 0.4;
        points.push(cx + Math.cos(ang) * 5.2, baseY, cz + Math.sin(ang) * 5.2);
      }
    });
    return new Float32Array(points);
  }, [manifest]);

  useFrame((_, delta) => {
    const m = material.current;
    if (!m) return;
    const target = LIGHTING_PRESETS[timeOfDay].halo;
    m.opacity = THREE.MathUtils.damp(m.opacity, target, 3.2, delta);
    if (Math.abs(m.opacity - target) < 0.001) m.opacity = target;
    m.visible = m.opacity > 0;
  });

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={material}
        map={texture}
        color="#ffd19a"
        size={4.5}
        transparent
        opacity={0}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  );
}

function GlidingBirds({ timeOfDay }: { timeOfDay: TimeOfDay }) {
  const groupRef = useRef<THREE.Group>(null);
  const birds = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => ({
        radius: 52 + i * 5.5,
        height: 46 + (i % 3) * 6,
        speed: 0.12 + (i % 4) * 0.015,
        phase: i * 0.55,
      })),
    []
  );

  useFrame(({ clock }) => {
    if (!groupRef.current || timeOfDay === 'evening') return;
    const sec = clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const b = birds[i];
      const angle = sec * b.speed + b.phase;
      const x = Math.cos(angle) * b.radius - 10;
      const z = Math.sin(angle) * (b.radius * 0.65) - 22;
      const y = b.height + Math.sin(sec * 1.8 + b.phase) * 1.1;
      child.position.set(x, y, z);
      child.rotation.y = -angle;
    });
  });

  return (
    <group ref={groupRef} visible={timeOfDay !== 'evening'}>
      {birds.map((_, idx) => (
        <mesh key={idx} scale={[1.1, 0.14, 0.45]}>
          <octahedronGeometry args={[0.55, 0]} />
          <meshBasicMaterial color={timeOfDay === 'golden' ? '#3d2a24' : '#303948'} />
        </mesh>
      ))}
    </group>
  );
}

function fogAtAltitude(density: number, altitude: number) {
  const overview = THREE.MathUtils.smoothstep(altitude, 70, 650);
  const distant = THREE.MathUtils.smoothstep(altitude, 650, 2400);
  return THREE.MathUtils.lerp(density, THREE.MathUtils.lerp(0.000085, 0.000065, distant), overview);
}

function LightingRig({ timeOfDay, atmosphere, buildingShowcase, liveRoom }: {
  timeOfDay: TimeOfDay; atmosphere: Atmosphere;
} & Pick<SanPedroSkylineProps, 'buildingShowcase' | 'liveRoom'>) {
  const unit = buildingShowcase && APARTMENTS[buildingShowcase.listingId];
  const roof = buildingShowcase?.mode !== 'tower';
  const anchor = useMemo(() => {
    if (!unit) return null;
    const { mount, origin, width, depth, scale, ceiling } = unit;
    const y = roof ? origin[1] + .5 * ceiling * scale : (mount.deck + mount.base) * .5;
    const radius = roof ? Math.hypot(width, depth, ceiling) * scale * .56 + .35
      : .62 * Math.hypot(mount.deck - mount.base, ...mount.shaft);
    return { center: new THREE.Vector3(origin[0], y, origin[2]), radius };
  }, [unit, roof]);
  const dirLight = useRef<THREE.DirectionalLight>(null);
  const fillLight = useRef<THREE.DirectionalLight>(null);
  const hemiLight = useRef<THREE.HemisphereLight>(null);
  const urbanLight = useRef<THREE.PointLight>(null);
  // Keep initial JSX props stable so React never snaps the lights to the next preset.
  const [initial] = useState(() => LIGHTING_PRESETS[timeOfDay]);
  const camera = useThree(state => state.camera);
  const [sunOffset] = useState(() => initial.sunPosition.clone());
  const [shadow] = useState(() => ({
    right: new THREE.Vector3(), up: new THREE.Vector3(), dir: new THREE.Vector3(),
    center: new THREE.Vector3(), extent: 0,
  }));
  const [initialDensity] = useState(() => fogAtAltitude(initial.fogDensity, camera.position.y));

  useFrame(({ scene, gl, clock, camera, controls }, delta) => {
    const desired = daylight(buildingShowcase && liveRoom ? liveRoom.minutes : SUN_TIMES[timeOfDay]);
    const moment = atmosphere.uMoment;
    moment.value = Math.abs(desired - moment.value) < .0002 ? desired
      : THREE.MathUtils.damp(moment.value, desired, buildingShowcase ? 7 : 3.8, delta);
    const cfg = atmosphere.lighting.value;
    sampleLighting(cfg, moment.value);
    const k = 1 - Math.exp(-(buildingShowcase ? 11 : 4.6) * delta);
    const sun = dirLight.current!;
    const fill = fillLight.current!;
    const hemi = hemiLight.current!;
    const urban = urbanLight.current!;
    const focus = anchor?.center ?? (controls && 'target' in controls ? controls.target : null);
    const moving = sunOffset.distanceToSquared(cfg.sunPosition) > 0.0001;
    if (moving) sunOffset.lerp(cfg.sunPosition, k);
    if (focus instanceof THREE.Vector3) {
      const { dir, right, up, center } = shadow;
      dir.copy(sunOffset).normalize();
      right.crossVectors(sun.shadow.camera.up, dir).normalize();
      up.crossVectors(dir, right);

      let d: number;
      if (anchor) {
        d = anchor.radius;
      } else {
        // Bucket city shadow extent with hysteresis so normal panning/orbiting does NOT
        // re-render a 2048x2048 shadow map on every single frame.
        const raw = camera.position.distanceTo(focus) * .48;
        const cur = shadow.extent || 340;
        if (raw < 175 && cur > 140) d = 140;
        else if (raw > 215 && raw < 480 && (cur < 200 || cur > 520)) d = 340;
        else if (raw > 560 && cur < 640) d = 860;
        else d = cur < 200 ? 140 : cur < 560 ? 340 : 860;
      }
      const texel = 2 * d / sun.shadow.mapSize.x;
      const snapStep = anchor ? texel : texel * 24;
      // Snap in the shadow camera's basis, never on the world's XZ grid.
      center.copy(right).multiplyScalar(Math.round(focus.dot(right) / snapStep) * snapStep)
        .addScaledVector(up, Math.round(focus.dot(up) / snapStep) * snapStep)
        .addScaledVector(dir, Math.round(focus.dot(dir) / (anchor ? 1 : 8)) * (anchor ? 1 : 8));
      if (moving || d !== shadow.extent || !center.equals(sun.target.position)) {
        const ortho = sun.shadow.camera;
        const wide = THREE.MathUtils.smoothstep(d, 8, 75);
        const reach = d + THREE.MathUtils.lerp(42, 150, wide);
        sun.target.position.copy(center);
        sun.target.updateMatrixWorld();
        sun.position.copy(center).addScaledVector(dir, reach);
        if (shadow.extent !== d) {
          shadow.extent = d;
          ortho.left = ortho.bottom = -d;
          ortho.right = ortho.top = d;
          ortho.far = 2 * reach;
          ortho.updateProjectionMatrix();
          sun.shadow.normalBias = Math.min(.1, Math.max(.0014, texel * .54));
          sun.shadow.bias = THREE.MathUtils.lerp(-.000023, -.00025, wide);
          sun.shadow.radius = THREE.MathUtils.lerp(1.85, 1.25, wide);
        }
        gl.shadowMap.needsUpdate = true;
      }
    }
    sun.color.lerp(cfg.sunColor, k);
    sun.intensity = THREE.MathUtils.lerp(sun.intensity, cfg.sunIntensity, k);
    fill.color.lerp(cfg.fillColor, k);
    fill.intensity = THREE.MathUtils.lerp(fill.intensity, cfg.fillIntensity, k);
    hemi.color.lerp(cfg.hemiSky, k);
    hemi.groundColor.lerp(cfg.hemiGround, k);
    hemi.intensity = THREE.MathUtils.lerp(hemi.intensity, cfg.hemiIntensity, k);
    urban.intensity = THREE.MathUtils.lerp(urban.intensity, cfg.urbanLightIntensity, k);
    if (urban.intensity < 0.001 && !cfg.urbanLightIntensity) urban.intensity = 0;
    gl.toneMappingExposure = THREE.MathUtils.lerp(gl.toneMappingExposure, cfg.exposure, k);

    // New shards join the current fade without flashing their GLB default.
    const windows = atmosphere.windowIntensity;
    windows.value = Math.abs(windows.value - cfg.texturedWindowEmissive) < 0.001
      ? cfg.texturedWindowEmissive
      : THREE.MathUtils.damp(windows.value, cfg.texturedWindowEmissive, 3.8, delta);
    atmosphere.uTime.value = clock.elapsedTime;
    atmosphere.uNightFactor.value = THREE.MathUtils.lerp(atmosphere.uNightFactor.value, cfg.nightFactor, k);
    atmosphere.uSun.value.copy(sunOffset).normalize();
    atmosphere.uDisc.value = moment.value < 1
      ? THREE.MathUtils.lerp(SKY_BOUNCE.day.disc, SKY_BOUNCE.golden.disc, moment.value)
      : SKY_BOUNCE.golden.disc * (2 - moment.value);
    atmosphere.uSunColor.value.copy(sun.color);
    atmosphere.uHorizon.value.lerp(cfg.horizon, k);
    atmosphere.uZenith.value.lerp(cfg.zenith, k);
    atmosphere.uCloud.value.lerp(cfg.cloud, k);
    atmosphere.uWater.value.lerp(cfg.water, k);
    atmosphere.uNight.value = THREE.MathUtils.lerp(atmosphere.uNight.value, Math.max(0, moment.value - 1), k);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.lerp(cfg.fogColor, k);
      const density = fogAtAltitude(cfg.fogDensity, camera.position.y);
      scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, density, k);
    }
  });

  return (
    <>
      <fogExp2 attach="fog" args={[initial.fogColor, initialDensity]} />
      <SkyEnvironment atmosphere={atmosphere} />
      <AtmosphericClouds atmosphere={atmosphere} />
      <hemisphereLight ref={hemiLight} args={[initial.hemiSky, initial.hemiGround, initial.hemiIntensity]} />

      <directionalLight
        ref={dirLight}
        position={initial.sunPosition}
        intensity={initial.sunIntensity}
        color={initial.sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-220}
        shadow-camera-right={220}
        shadow-camera-top={220}
        shadow-camera-bottom={-220}
        shadow-camera-near={20}
        shadow-camera-far={950}
        shadow-radius={1.25}
        shadow-bias={-0.00025}
        shadow-normalBias={0.04}
      />

      <directionalLight
        ref={fillLight}
        position={[80, 185, -270]}
        intensity={initial.fillIntensity}
        color={initial.fillColor}
      />

      <pointLight
        ref={urbanLight}
        position={[18, 28, 12]}
        intensity={initial.urbanLightIntensity}
        distance={320}
        decay={1.6}
        color="#ffba72"
      />
    </>
  );
}

const TOUR_SECONDS = 44;
const ORBIT_CEILING = Math.PI * 0.465;

function createTour(manifest: SceneManifest) {
  const arbol = manifest.towers['torre-arbol'].center;
  const dahlia = manifest.towers['torre-dahlia'].center;
  // East / up / south in the same five-meter grid as the district exports.
  // Two seconds per beat. Widen the view between districts, then slow down
  // locally by spacing the low passes more closely together.
  const shots: [Vec3, Vec3][] = [
    [[967, 168, -90], [764, 5, 210]],    // Galerías Valle Oriente
    [[752, 76, 4], [636, 21, 148]],      // KOI
    [[590, 55, -48], [511, 3, 83]],     // Rufino Tamayo
    [[448, 51, -132], [405, 12, -25]],  // Metropolitan / Fashion Drive
    [[295, 71, -90], [218, 9, 110]],    // Campestre with Chipinque behind
    [[157, 28, 12], [119, 3, 85]],
    [[62, 36, -4], arbol],
    [[-31, 45, -38], dahlia],
    [[-95, 89, -96], [-78, 12, 135]],   // Veredalta
    [[-16, 81, -305], [-8, 0, -213]],   // Punto Valle
    [[-132, 39, -246], [-185, 0, -163]], // Mississippi / Centrito
    [[-255, 62, -321], [-293, 0, -174]], // Calzada del Valle
    [[-257, 67, -490], [-204, -4, -386]], // El Capitán
    [[-460, 64, -523], [-526, 7, -428]], // Atirantado
    [[-737, 102, -497], [-830, 4, -314]],
    [[-937, 49, -431], [-961, 2, -354]], // Plaza Juárez
    [[-1152, 94, -489], [-1220, 9, -295]],
    [[-1350, 64, -422], [-1364, 12, -303]], // UDEM
    [[-1654, 99, -396], [-1708, 20, -207]], // Vía Cordillera
    [[-1680, 515, -1010], [-1280, 52, -66]],
    [municipio.position, municipio.target],
    [[660, 773, -1120], [455, 40, 35]], // continuous return to the east
  ];
  // Interpolate sight lines independently from focus distance. Otherwise
  // the long panorama tangent can whip the camera around at Vía Cordillera.
  const positions = shots.map(([p]) => new THREE.Vector3(...p));
  const rays = shots.map(([, target], i) => new THREE.Vector3(...target).sub(positions[i]));
  const distances = rays.map(ray => ray.length());
  const position = new THREE.CatmullRomCurve3(positions, true);
  const heading = new THREE.CatmullRomCurve3(rays.map(ray => ray.normalize()), true, 'catmullrom');
  return (t: number, eye: THREE.Vector3, target: THREE.Vector3) => {
    const index = t * shots.length;
    const i = Math.floor(index);
    const focus = THREE.MathUtils.lerp(distances[i], distances[(i + 1) % shots.length],
      THREE.MathUtils.smoothstep(index - i, 0, 1));
    position.getPoint(t, eye);
    heading.getPoint(t, target).setLength(focus).add(eye);
  };
}

type CameraRigProps = Pick<SanPedroSkylineProps,
  'manifest' | 'activeCamera' | 'cameraTrigger' | 'tourActive' | 'paused' | 'onTourStop' | 'onTourTimeOfDay'
  | 'buildingShowcase' | 'liveRoom' | 'reducedMotion'
>;

// Account for perspective foreshortening at the northern boundary and reserve
// space for the masthead and controls on taller tablet screens.
function cityZoom(width: number, height: number) {
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height);
  camera.position.fromArray(municipio.position);
  camera.lookAt(...municipio.target);
  camera.updateMatrixWorld();
  const point = new THREE.Vector3();
  const verticalLimit = Math.max(0.45, 1 - 240 / height);
  let zoom = 1;
  for (const zone of zones) {
    for (const [x, z] of zone.polygonWorld) {
      point.set(x, 3, z).project(camera);
      zoom = Math.min(zoom, 0.92 / Math.abs(point.x), verticalLimit / Math.abs(point.y));
    }
  }
  return zoom;
}

function CameraRig({
  manifest, activeCamera: mapCamera, cameraTrigger, tourActive, paused, buildingShowcase = null,
  liveRoom, reducedMotion = false, onTourStop, onTourTimeOfDay,
}: CameraRigProps) {
  const { camera, size } = useThree();
  const fit = useMemo(() => cityZoom(size.width, size.height), [size.width, size.height]);
  const buildingMode = buildingShowcase?.mode ?? null;
  const unit = buildingShowcase ? APARTMENTS[buildingShowcase.listingId] : undefined;
  const tower = buildingMode === 'tower';
  const activeCamera = useMemo(() => unit
    ? buildingCamera(unit, tower, size.width / size.height, CAMERA_FOV) : mapCamera,
    [unit, tower, size.width, size.height, mapCamera]);
  const [initialTarget] = useState(() => activeCamera.target);
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const firstPerson = useBuildingCamera(controlsRef, buildingShowcase, unit, activeCamera, liveRoom, reducedMotion, CAMERA_FOV);
  const tour = useMemo(() => createTour(manifest), [manifest]);
  const motion = useMemo(() => ({
    preset: true,
    nudging: false,
    duration: 0,
    from: new THREE.Spherical(),
    to: new THREE.Spherical(),
    orbit: new THREE.Spherical(),
    playing: false,
    elapsed: 0,
    mode: null as TimeOfDay | null,
    position: new THREE.Vector3(),
    target: new THREE.Vector3(),
    startPosition: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
  }), []);

  React.useLayoutEffect(() => {
    if (tourActive) {
      const controls = controlsRef.current!;
      motion.startPosition.copy(camera.position);
      motion.startTarget.copy(controls.target);
      // Flush residual orbit inertia before taking over the camera.
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      motion.elapsed = 0;
      motion.mode = null;
      motion.nudging = false;
      motion.preset = false;
    }
    motion.playing = !!tourActive;
  }, [camera, motion, tourActive]);

  // The dock's Centrar button selects a city preset directly. Use the same
  // shortest-arc glide as reset-city, including when already facing south.
  const glideToCity = React.useCallback((preset: CameraPreset) => {
    const controls = controlsRef.current!;
    controls.minDistance = 12;
    controls.maxDistance = 3400;
    const { from, to, startTarget, target } = motion;
    startTarget.copy(controls.target);
    from.setFromVector3(camera.position.clone().sub(startTarget));
    target.fromArray(preset.target);
    to.setFromVector3(new THREE.Vector3(...preset.position).sub(target));
    to.theta += Math.round((from.theta - to.theta) / (2 * Math.PI)) * 2 * Math.PI;
    motion.orbit.copy(from);
    motion.elapsed = 0;
    motion.duration = 1;
    motion.preset = false;
    motion.nudging = true;
  }, [camera, motion]);

  React.useLayoutEffect(() => {
    if (motion.playing) return;
    if (buildingMode === 'first-person') {
      motion.nudging = motion.preset = false;
      return;
    }
    if (activeCamera.target.every((value, i) => value === municipio.target[i])) {
      glideToCity(activeCamera);
      return;
    }
    const controls = controlsRef.current;
    if (controls) {
      // Keep wide orbit bounds while gliding so OrbitControls never clamps/teleports on frame 1.
      controls.minDistance = .001;
      controls.maxDistance = 3400;
    }
    motion.nudging = false;
    motion.position.fromArray(activeCamera.position);
    motion.target.fromArray(activeCamera.target);
    motion.preset = true;
  }, [motion, activeCamera, cameraTrigger, glideToCity, buildingMode]);

  useEffect(() => {
    const onNudge = (ev: Event) => {
      if (buildingModeRef.current) return;
      const controls = controlsRef.current;
      if (!controls) return;
      const detail = (ev as CustomEvent<{ action?: string } | string>).detail;
      const raw = typeof detail === 'string' ? detail : detail?.action;
      if (typeof raw !== 'string') return;
      const action = raw.replace(/-/g, '').toLowerCase();
      if (!['zoomin', 'zoomout', 'rotateleft', 'rotateright', 'resetnorth', 'resetcity'].includes(action)) return;
      if (motion.playing) {
        motion.playing = false;
        onTourStop?.();
      }

      if (action === 'resetcity') {
        glideToCity(municipio);
        return;
      }

      // Start from the rendered view but accumulate rapid clicks on the destination.
      // Interpolate the orbit itself so a half turn never cuts through its target.
      const { from, to, startTarget, target } = motion;
      startTarget.copy(controls.target);
      from.setFromVector3(camera.position.clone().sub(startTarget));
      if (!motion.nudging) {
        target.copy(startTarget);
        to.copy(from);
      }
      switch (action) {
        case 'zoomin': to.radius = Math.max(controls.minDistance, to.radius * 0.72); break;
        case 'zoomout': to.radius = Math.min(controls.maxDistance, to.radius * 1.38); break;
        case 'rotateleft': to.theta += Math.PI / 6; break;
        case 'rotateright': to.theta -= Math.PI / 6; break;
        case 'resetnorth':
          to.theta = 0;
          to.phi = THREE.MathUtils.clamp(to.phi, 0.45, 1.08);
          break;
      }
      if (action === 'resetnorth') {
        to.theta += Math.round((from.theta - to.theta) / (2 * Math.PI)) * 2 * Math.PI;
      } else if (motion.nudging) {
        // Keep the requested direction as OrbitControls wraps across ±π.
        from.theta += Math.round((motion.orbit.theta - from.theta) / (2 * Math.PI)) * 2 * Math.PI;
      }
      motion.orbit.copy(from);
      motion.elapsed = 0;
      motion.duration = 0.36 + Math.abs(to.theta - from.theta) * 0.12;
      motion.preset = false;
      motion.nudging = true;
    };
    window.addEventListener('sanpedro:camera-nudge', onNudge);
    return () => window.removeEventListener('sanpedro:camera-nudge', onNudge);
  }, [camera, motion, onTourStop, glideToCity]);

  // Minecraft Creative Mode / Google Maps style smooth keyboard gliding:
  // WASD / Arrow keys pan horizontally relative to camera heading,
  // E / Space rise smoothly, Q / C lower smoothly (scaled by altitude).
  const keysRef = useRef<Set<string>>(new Set());
  const pausedRef = useRef(Boolean(paused));
  const buildingModeRef = useRef<MapBuildingMode | null>(buildingMode);
  useEffect(() => {
    pausedRef.current = Boolean(paused);
    buildingModeRef.current = buildingMode;
    if (paused || buildingMode) keysRef.current.clear();
  }, [paused, buildingMode]);
  // Preserve full 24-bit depth precision (near=1.0) across the city map; tighten near only in close rooftop cutaway.
  React.useLayoutEffect(() => {
    const nextNear = buildingMode === 'first-person' ? .12 : buildingMode === 'cutaway' ? .45 : 1;
    if (camera.near !== nextNear) {
      camera.near = nextNear;
      camera.updateProjectionMatrix();
    }
  }, [camera, buildingMode]);
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const isButtonTarget = (el: EventTarget | null) =>
      el instanceof HTMLElement && Boolean(el.closest('button, a, [role="button"]'));
    const onKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current || buildingModeRef.current || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      const k = e.code;
      if (k === 'Space' && isButtonTarget(e.target)) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'Space', 'KeyC'].includes(k)) {
        keysRef.current.add(k);
        if (k.startsWith('Arrow') || k === 'Space') e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => keysRef.current.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const flyForward = useMemo(() => new THREE.Vector3(), []);
  const flyRight = useMemo(() => new THREE.Vector3(), []);
  const flyMove = useMemo(() => new THREE.Vector3(), []);
  const compassDir = useMemo(() => new THREE.Vector3(), []);
  const lastCompassDeg = useRef<number>(Number.NaN);
  const mapAppEl = useRef<HTMLElement | null>(null);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls || firstPerson.current) return;
    // Drive the always-visible rotating North compass rose (points toward true North / Loma Larga on screen).
    camera.getWorldDirection(compassDir);
    if (compassDir.x * compassDir.x + compassDir.z * compassDir.z > 1e-6) {
      const northRotDeg = Math.round((-Math.atan2(compassDir.x, -compassDir.z) * 180 / Math.PI) * 2) / 2;
      if (northRotDeg !== lastCompassDeg.current) {
        lastCompassDeg.current = northRotDeg;
        if (!mapAppEl.current) mapAppEl.current = document.querySelector<HTMLElement>('.map-app');
        mapAppEl.current?.style.setProperty('--map-north-rot', `${northRotDeg}deg`);
      }
    }
    const keys = keysRef.current;
    if (keys.size > 0) {
      motion.preset = false;
      motion.nudging = false;
      if (motion.playing) {
        motion.playing = false;
        onTourStop?.();
      }
      const dt = Math.min(delta, 0.08);
      const dist = camera.position.distanceTo(controls.target);
      const speed = Math.max(45, dist * 0.72) * dt;
      camera.getWorldDirection(flyForward);
      flyForward.y = 0;
      if (flyForward.lengthSq() < 1e-6) flyForward.set(0, 0, -1);
      flyForward.normalize();
      flyRight.set(-flyForward.z, 0, flyForward.x);
      flyMove.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) flyMove.addScaledVector(flyForward, speed);
      if (keys.has('KeyS') || keys.has('ArrowDown')) flyMove.addScaledVector(flyForward, -speed);
      if (keys.has('KeyD') || keys.has('ArrowRight')) flyMove.addScaledVector(flyRight, speed);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) flyMove.addScaledVector(flyRight, -speed);
      if (flyMove.lengthSq() > 0) {
        camera.position.add(flyMove);
        controls.target.add(flyMove);
      }
      const vertSpeed = Math.max(24, dist * 0.48) * dt;
      if (keys.has('KeyE') || keys.has('Space')) {
        camera.position.y = Math.min(2600, camera.position.y + vertSpeed);
      }
      if (keys.has('KeyQ') || keys.has('KeyC')) {
        camera.position.y = Math.max(controls.target.y + 8, camera.position.y - vertSpeed);
      }
      controls.update();
    }
    const wide = THREE.MathUtils.smoothstep(camera.position.distanceTo(controls.target), 500, 2400);
    const zoom = THREE.MathUtils.lerp(1, fit, wide);
    if (Math.abs(camera.zoom - zoom) > 0.0001) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    if (motion.playing) {
      // Don't skip a shot when a background tab resumes.
      motion.elapsed += Math.min(delta, 0.1);
      const seconds = motion.elapsed % TOUR_SECONDS;
      const mode = seconds < 14 || seconds >= 42 ? 'day' : seconds < 30 ? 'golden' : 'evening';
      if (motion.mode !== mode) {
        motion.mode = mode;
        onTourTimeOfDay?.(mode);
      }

      const t = seconds / TOUR_SECONDS;
      tour(t, motion.position, motion.target);
      const blend = THREE.MathUtils.smootherstep(motion.elapsed, 0, 2);
      camera.position.lerpVectors(motion.startPosition, motion.position, blend);
      controls.target.lerpVectors(motion.startTarget, motion.target, blend);
      controls.maxPolarAngle = Math.PI * 0.7;
      controls.update();
      return;
    }

    // Preserve an upward-looking shot on interruption. Restore the usual orbit
    // limit as the user looks back down, without pushing the camera at handoff.
    controls.maxPolarAngle = Math.max(ORBIT_CEILING, controls.getPolarAngle());
    if (motion.nudging) {
      motion.elapsed += Math.min(delta, 0.08);
      const t = THREE.MathUtils.smoothstep(motion.elapsed, 0, motion.duration);
      const { from, to, orbit } = motion;
      orbit.set(
        from.radius * Math.pow(to.radius / from.radius, t),
        THREE.MathUtils.lerp(from.phi, to.phi, t),
        THREE.MathUtils.lerp(from.theta, to.theta, t),
      );
      controls.target.lerpVectors(motion.startTarget, motion.target, t);
      camera.position.setFromSpherical(orbit).add(controls.target);
      controls.update();
      motion.nudging = t < 1;
      return;
    }
    if (!motion.preset) return;
    const k = reducedMotion ? 1 : 1 - Math.exp(-3.8 * delta);
    camera.position.lerp(motion.position, k);
    controls.target.lerp(motion.target, k);
    controls.update();
    if (camera.position.distanceTo(motion.position) < .025 &&
        controls.target.distanceTo(motion.target) < .025) {
      camera.position.copy(motion.position);
      controls.target.copy(motion.target);
      controls.update();
      motion.preset = false;
      const bm = buildingModeRef.current;
      controls.minDistance = bm === 'cutaway' ? 6.5 : bm === 'tower' ? 14 : 12;
      controls.maxDistance = bm === 'cutaway' ? 56 : bm === 'tower' ? 130 : 3400;
    }
  });

  const mouseButtons = useMemo(
    () => ({
      // In building showcase mode, primary drag orbits 360° around the literal 3D tower & rooftop apartment.
      LEFT: buildingMode ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: buildingMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
    }),
    [buildingMode]
  );

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.mouseButtons.LEFT = mouseButtons.LEFT;
    controls.mouseButtons.RIGHT = mouseButtons.RIGHT;
    if (!motion.preset && !firstPerson.current) {
      controls.minDistance = buildingMode === 'cutaway' ? 6.5 : buildingMode === 'tower' ? 14 : 12;
      controls.maxDistance = buildingMode === 'cutaway' ? 56 : buildingMode === 'tower' ? 130 : 3400;
    }
  }, [mouseButtons, buildingMode, motion]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      screenSpacePanning={false}
      panSpeed={1.25}
      zoomSpeed={1.15}
      rotateSpeed={0.85}
      enableRotate
      enablePan={!buildingMode}
      mouseButtons={mouseButtons}
      target={initialTarget}
      maxPolarAngle={ORBIT_CEILING}
      minPolarAngle={0.14}
      onStart={() => {
        const wasFlying = motion.preset;
        motion.preset = false;
        motion.nudging = false;
        const controls = controlsRef.current;
        if (controls && wasFlying) {
          const bm = buildingModeRef.current;
          const dist = camera.position.distanceTo(controls.target);
          controls.minDistance = bm === 'cutaway' ? 6.5 : bm === 'tower' ? 14 : 12;
          controls.maxDistance = Math.max(bm === 'cutaway' ? 56 : bm === 'tower' ? 130 : 3400, dist + 2);
        }
        if (!motion.playing) return;
        motion.playing = false;
        onTourStop?.();
      }}
    />
  );
}

function CityGround({
  showLaMLabel = false,
  onSelectLaM,
  ...modelProps
}: Omit<ModelProps, 'url'> & { showLaMLabel?: boolean; onSelectLaM?: () => void }) {
  const root = useRef<THREE.Group>(null);
  React.useLayoutEffect(() => {
    drapeCitySurfaces(root.current!);
  }, []);
  return (
    <group ref={root}>
      <OptionalPerimeter>
        <OptionalPerimeter fallback={
          <DistrictModel url="models/terrain-and-sierra.glb" {...modelProps} castShadow={false} />
        }>
          <DistrictModel url={TERRAIN} {...modelProps} castShadow={false} />
        </OptionalPerimeter>
      </OptionalPerimeter>
      <SierraMadreLaM
        atmosphere={modelProps.atmosphere}
        addValleyHaze={addValleyHaze}
        showLabel={showLaMLabel}
        onSelectLaM={onSelectLaM}
      />
      <OptionalPerimeter>
        <DistrictModel url={ROADS} {...modelProps} castShadow={false} />
      </OptionalPerimeter>
    </group>
  );
}

// These layers populate their groups asynchronously. Only their opaque
// instanced geometry casts, never the additive lamp or headlight sprites.
function StreetCasters({ children }: React.PropsWithChildren) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ gl, camera, controls }) => {
    const focus = controls && 'target' in controls ? controls.target : null;
    const near = camera.near >= 1 && focus instanceof THREE.Vector3 && camera.position.distanceTo(focus) < 220;
    group.current?.traverse(mesh => {
      if (!(mesh instanceof THREE.InstancedMesh)) return;
      const vehicle = /^(Sedans|SUVs|Coupes|Vans|Golf carts)$/.test(mesh.name);
      const tree = mesh.parent === group.current && !mesh.material.transparent;
      if (!tree && !vehicle) return;
      const cast = near && mesh.visible && mesh.count > 0;
      if (mesh.castShadow !== cast) {
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        gl.shadowMap.needsUpdate = true;
      }
      if (cast && vehicle) gl.shadowMap.needsUpdate = true;
    });
  });
  return <group ref={group}>{children}</group>;
}

// This component commits with the five base models in the same Suspense
// boundary. Later requests each have their own boundary and cannot hide it.
function CityStream({
  onSceneReady, focus, googleTilesActive, showTraffic, paused, excludedNodes, ...modelProps
}: Omit<ModelProps, 'url'> & Pick<SanPedroSkylineProps, 'onSceneReady' | 'focus' | 'showTraffic' | 'paused'> & {
  googleTilesActive: boolean;
  excludedNodes: string[];
}) {
  const gl = useThree(state => state.gl);
  const [loadStage, setLoadStage] = useState(0);
  const [fabric, setFabric] = useState<string[]>([]);
  const zone = focus?.zone.zone ?? 1;
  const priority = FABRIC[zone <= 3 ? 0 : zone <= 7 ? 1 : zone <= 11 ? 2 : 3];
  const { timeOfDay } = modelProps;
  const landmarksActive = loadStage >= 1;
  React.useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [gl, timeOfDay, landmarksActive]);
  const signalled = useRef(false);
  useEffect(() => {
    if (signalled.current) return;
    signalled.current = true;
    onSceneReady();
  }, [onSceneReady]);

  useEffect(() => {
    if (loadStage >= 5 || (googleTilesActive && loadStage >= 1)) return;
    let idle: number | undefined;
    const advance = () => {
      if (loadStage >= 1) {
        // Append only. Changing focus never evicts an already streamed district.
        const next = [priority, ...FABRIC].find(key => !fabric.includes(key))!;
        setFabric([...fabric, next]);
      }
      setLoadStage(loadStage + 1);
    };
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(advance, { timeout: 80 });
      else advance();
    }, loadStage === 0 ? 160 : 180);
    return () => {
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [loadStage, priority, fabric, googleTilesActive]);

  if (!landmarksActive) return null;
  return (
    <>
      {DISTRICTS.map(url => (
        <OptionalLayer key={url}>
          <DistrictModel url={url} {...modelProps} />
        </OptionalLayer>
      ))}
      <OptionalLayer>
        <DistrictModel url="models/skyline-2026-perimeter.glb" excludeNodes={excludedNodes} {...modelProps} />
      </OptionalLayer>
      <OptionalLayer>
        <DistrictModel url="models/city-landmarks-2026.glb" excludeNodes={CITY_EXCLUSIONS} {...modelProps} />
      </OptionalLayer>
      {!googleTilesActive && (
        <>
          <StreetCasters>
            <OptionalLayer>
              <InstancedTrees3D url={assetUrl('models/gta-trees-2026.json')} timeOfDay={timeOfDay} />
            </OptionalLayer>
            <LivingCity3D timeOfDay={timeOfDay} showTraffic={showTraffic} paused={paused} />
          </StreetCasters>
          {fabric.map(key => (
            <OptionalLayer key={key}>
              <DistrictModel url={`models/gta-fabric-${key}-2026.glb`} {...modelProps} castShadow={false} />
            </OptionalLayer>
          ))}
          {featuredHomes.map(home => (
            <OptionalLayer key={home.id}>
              <group position={home.positionWorld} name={home.title}>
                {home.glbUrl ? (
                  <DistrictModel url={home.glbUrl} {...modelProps} />
                ) : (
                  <Html center style={{ pointerEvents: 'none' }}>
                    <span className="block w-max rounded bg-[#F7F3EC] px-2 py-1 text-[#1F2A44]">
                      {home.title} · {home.neighborhoodLabel}
                    </span>
                  </Html>
                )}
              </group>
            </OptionalLayer>
          ))}
        </>
      )}
    </>
  );
}

function useWaveMasks(wave: 2 | 3) {
  const [extra, setExtra] = useState<FootprintMask[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(assetUrl(`models/hero-landmarks-wave${wave}-masks.json`), { signal: controller.signal });
      if (!response.ok) return;
      const manifest = await response.json();
      if (!controller.signal.aborted && Array.isArray(manifest?.masks)) {
        setExtra(manifest.masks.filter((mask: FootprintMask) =>
          typeof mask?.name === 'string' &&
          [mask.minX, mask.maxX, mask.minZ, mask.maxZ, mask.groundY].every(Number.isFinite) &&
          mask.minX < mask.maxX && mask.minZ < mask.maxZ
        ));
      }
    }
    void load().catch(() => {});
    return () => controller.abort();
  }, [wave]);
  return extra;
}

interface SatelliteMasks {
  masks: FootprintMask[];
  supersededPerimeterNodes?: string[];
}

// Keep the tile renderer, auth plugins and mask requests off the city startup path.
const SatelliteLayer = React.lazy(async () => {
  const { Google3DTilesLayer, useLandmarkMasks } = await import('./Google3DTilesLayer');
  type Props = Omit<React.ComponentProps<typeof Google3DTilesLayer>, 'masks'> & {
    onMasks: (manifest: SatelliteMasks) => void;
  };
  function Satellite({ onMasks, ...props }: Props) {
    const { masks, supersededPerimeterNodes } = useLandmarkMasks(true);
    const wave2 = useWaveMasks(2);
    const wave3 = useWaveMasks(3);
    const combined = useMemo(() => [...masks, ...wave2, ...wave3], [masks, wave2, wave3]);
    useEffect(() => {
      onMasks({ masks: combined, supersededPerimeterNodes });
    }, [combined, supersededPerimeterNodes, onMasks]);
    return <Google3DTilesLayer {...props} masks={combined} />;
  }
  return { default: Satellite };
});

// Use the main depth buffer. Re-rendering the entire transparent layer twice
// for map markers and glow sprites is costly in the city-wide view.
function configureSceneDepth(pass: { autoDetectTransparency: boolean; configuration: { transparencyAware: boolean } } | null) {
  if (!pass) return;
  pass.autoDetectTransparency = false;
  pass.configuration.transparencyAware = false;
}

export const SanPedroSkyline: React.FC<SanPedroSkylineProps> = ({
  manifest,
  timeOfDay,
  selectedTower,
  hoveredTower,
  activeCamera,
  focus,
  layers,
  onFocusCity,
  onLandmark,
  onSelectCrossing,
  cameraTrigger,
  showTraffic = true,
  extraOverlay,
  lang,
  onSelectTower,
  onHoverTower,
  onSceneReady,
  tourActive = false,
  onTourStop,
  onTourTimeOfDay,
  useGoogleTiles = false,
  googleMapsApiKey,
  paused = false,
  zoneReveal = null,
  onRevealZoneChange,
  onSelectLaM,
  buildingShowcase = null,
  hoveredBuildingFloorId = null,
  liveRoom,
  hoveredBuildingRoomId = null,
  reducedMotion = false,
  onHoverBuildingFloor,
  onActivateBuildingFloor,
  onHoverBuildingRoom,
  onSelectBuildingRoom,
}) => {
  const [atmosphere] = useState(() => createAtmosphere(timeOfDay));
  const [initialPosition] = useState(() => buildingShowcase
    ? buildingCamera(APARTMENTS[buildingShowcase.listingId], buildingShowcase.mode === 'tower',
        window.innerWidth / window.innerHeight, CAMERA_FOV).position
    : activeCamera.position);
  const [contextLost, setContextLost] = useState(false);
  const [warmedUp, setWarmedUp] = useState(false);
  const terrain = useRef<THREE.Group>(null);
  const lighting = LIGHTING_PRESETS[timeOfDay];
  const roomScale = buildingShowcase && buildingShowcase.mode !== 'tower'
    ? APARTMENTS[buildingShowcase.listingId].scale : 0;
  const googleTilesActive = Boolean(useGoogleTiles && googleMapsApiKey);
  const [{ masks, supersededPerimeterNodes }, setSatelliteMasks] = useState<SatelliteMasks>({ masks: [] });
  const modelProps = { timeOfDay, atmosphere };
  const excludedNodes = useMemo(() => [
    ...new Set([...SUPERSEDED_PERIMETER_NODES, ...(supersededPerimeterNodes ?? [])]),
  ], [supersededPerimeterNodes]);

  // Let city layers settle briefly while hidden behind the landing page,
  // then pause the 60fps WebGL loop so scrolling Caty's landing stays silky smooth.
  useEffect(() => {
    if (!paused) return;
    const timer = window.setTimeout(() => setWarmedUp(true), 2600);
    return () => window.clearTimeout(timer);
  }, [paused]);

  if (contextLost) {
    throw new Error('WebGL context lost');
  }

  return (
    <Canvas
      frameloop={paused && warmedUp ? 'demand' : 'always'}
      shadows={{ type: THREE.PCFShadowMap, autoUpdate: false }}
      dpr={[1, 1.25]}
      camera={{
        position: initialPosition,
        fov: CAMERA_FOV,
        near: 1.0,
        far: 16000,
      }}
      gl={{
        antialias: false,
        powerPreference: 'high-performance',
        toneMapping: THREE.AgXToneMapping,
        toneMappingExposure: lighting.exposure,
      }}
      onCreated={({ gl }) => {
        const canvas = gl.domElement;
        const onLost = (e: Event) => {
          e.preventDefault();
          setContextLost(true);
        };
        canvas.addEventListener('webglcontextlost', onLost, { once: true });
      }}
      className="w-full h-full block"
    >
      <CameraRig
        manifest={manifest}
        activeCamera={activeCamera}
        cameraTrigger={cameraTrigger}
        tourActive={tourActive}
        paused={paused}
        buildingShowcase={buildingShowcase}
        liveRoom={liveRoom}
        reducedMotion={reducedMotion}
        onTourStop={onTourStop}
        onTourTimeOfDay={onTourTimeOfDay}
      />
      <LightingRig timeOfDay={timeOfDay} atmosphere={atmosphere}
        buildingShowcase={buildingShowcase} liveRoom={liveRoom} />

      <Suspense fallback={null}>
        {googleTilesActive && googleMapsApiKey ? (
          <OptionalLayer>
            <group ref={terrain}>
              <SatelliteLayer
                apiKey={googleMapsApiKey}
                onMasks={setSatelliteMasks}
                timeOfDay={timeOfDay}
                scaleMetersPerUnit={manifest.scaleMetersPerUnit}
              />
            </group>
          </OptionalLayer>
        ) : (
          <CityGround
            {...modelProps}
            showLaMLabel={!tourActive && !selectedTower && !zoneReveal && !buildingShowcase}
            onSelectLaM={onSelectLaM}
          />
        )}

        <HeroTowers
          manifest={manifest}
          atmosphere={atmosphere}
          timeOfDay={timeOfDay}
          selectedTower={selectedTower}
          hoveredTower={hoveredTower}
          tourActive={tourActive}
          buildingShowcase={buildingShowcase}
          lang={lang}
          onSelectTower={onSelectTower}
          onHoverTower={onHoverTower}
        />

        {buildingShowcase && liveRoom && (
          <OptionalLayer>
            <TowerBuildingExperience3D
              showcase={buildingShowcase}
              lang={lang}
              hoveredFloorId={hoveredBuildingFloorId}
              liveRoom={liveRoom}
              hoveredRoomId={hoveredBuildingRoomId}
              reducedMotion={reducedMotion}
              onHoverFloor={(id) => onHoverBuildingFloor?.(id)}
              onActivateFloor={(band) => onActivateBuildingFloor?.(band)}
              onHoverRoom={(roomId) => onHoverBuildingRoom?.(roomId)}
              onSelectRoom={(roomId) => onSelectBuildingRoom?.(roomId)}
            />
          </OptionalLayer>
        )}

        {!tourActive && !selectedTower && !buildingShowcase && (
          zoneReveal ? (
            <ZoneRevealOverlay3D
              reveal={zoneReveal}
              onChangeZone={zone => onRevealZoneChange?.(zone)}
            />
          ) : (
            <>
              <StreetLabels3D
                key={String(googleTilesActive)}
                showZones={layers.zones}
                showProperties={!!extraOverlay}
                selectedStreetNumber={focus?.avenue?.number}
                showAllStreets={layers.avenues === 'all'}
              />
              {layers.zones && (
                <ZonesOverlay3D terrain={googleTilesActive ? terrain : undefined} focus={focus} onFocusCity={onFocusCity} />
              )}
              {layers.crossings && (
                <RoundaboutsLayer3D
                  lang={lang}
                  selectedId={focus?.crossing?.id}
                  onSelectCrossing={(crossing) => {
                    if (onSelectCrossing) {
                      onSelectCrossing(crossing);
                    } else {
                      const zone = zones.find(z => z.zone === crossing.zone) ?? zones[0];
                      onFocusCity({ zone, crossing });
                    }
                  }}
                />
              )}
              {layers.avenues !== 'off' && (
                <AvenuesOverlay3D
                  showZones={layers.zones}
                  mode={layers.avenues}
                  focus={focus}
                  onFocusCity={onFocusCity}
                />
              )}
              {layers.landmarks && <LandmarksLayer3D selected={focus?.landmark} onLandmark={onLandmark} />}
            </>
          )
        )}

        {extraOverlay && <OptionalLayer>{extraOverlay}</OptionalLayer>}
        {googleTilesActive && showTraffic && (
          <TrafficFlow
            paths={manifest.trafficPaths}
            timeOfDay={timeOfDay}
            terrain={googleTilesActive ? terrain : undefined}
            masks={masks}
          />
        )}
        {!googleTilesActive && <LampHalos manifest={manifest} timeOfDay={timeOfDay} />}
        {timeOfDay === 'evening' && (
          <>
            <CrownBeacons atmosphere={atmosphere} includePerimeter />
            <PaseoLights key={String(googleTilesActive)} manifest={manifest} terrain={terrain} />
          </>
        )}
        {googleTilesActive && <GlidingBirds timeOfDay={timeOfDay} />}
        <CityStream
          {...modelProps}
          focus={focus}
          googleTilesActive={googleTilesActive}
          paused={paused}
          showTraffic={showTraffic}
          excludedNodes={excludedNodes}
          onSceneReady={onSceneReady}
        />
      </Suspense>

      <EffectComposer multisampling={0}>
        {/* Keep contact occlusion at furniture scale when the camera dives inside. */}
        <N8AO ref={configureSceneDepth} halfRes
          aoRadius={roomScale ? roomScale * .78 : buildingShowcase ? 1.15 : 5.2}
          distanceFalloff={roomScale ? .72 : 1.3} intensity={roomScale ? 1.42 : 1.55}
          aoSamples={roomScale ? 6 : 4} denoiseSamples={3} color="#161d2b" />
        <Bloom
          intensity={roomScale ? lighting.bloomIntensity * .78 : lighting.bloomIntensity}
          luminanceThreshold={1.05}
          luminanceSmoothing={0.12}
          mipmapBlur
        />
        <HueSaturation saturation={roomScale ? .015 : .035} />
        {/* The composer renders linear HDR and takes over tone mapping from WebGLRenderer. */}
        <ToneMapping mode={ToneMappingMode.AGX} />
        <Vignette eskil={false} offset={0.23} darkness={timeOfDay === 'evening' ? 0.24 : 0.17} />
        <SMAA />
      </EffectComposer>
    </Canvas>
  );
};

export {
  LIGHTING_PRESETS,
  SUPERSEDED_PERIMETER_NODES,
  createAtmosphere,
  LightingRig,
  CityGround,
  DistrictModel,
  OptionalLayer,
};

export default SanPedroSkyline;
