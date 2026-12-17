import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { TilesRenderer as ThreeTilesRenderer } from '3d-tiles-renderer';
import {
  TilesAttributionOverlay,
  TilesPlugin,
  TilesRenderer,
} from '3d-tiles-renderer/r3f';
import {
  GLTFExtensionsPlugin,
  GoogleCloudAuthPlugin,
  ReorientationPlugin,
  TilesFadePlugin,
} from '3d-tiles-renderer/plugins';
import { TimeOfDay } from '../../data/listings';

// Exact Valle del Campestre / Arboleda origin shared with scene-manifest.json
// WGS84 ellipsoid height (~625.9m ASL + EGM96 geoid undulation -18.5m in Monterrey)
const ORIGIN_LAT_RAD = (25.6492 * Math.PI) / 180;
const ORIGIN_LON_RAD = (-100.354 * Math.PI) / 180;
const ORIGIN_HEIGHT_M = 607.4;

const TILE_MOOD_TINTS: Record<TimeOfDay, THREE.Color> = {
  day: new THREE.Color('#fffdfa'),
  golden: new THREE.Color('#ffdfc6'),
  evening: new THREE.Color('#686e94'),
};

const ATTRIBUTION_STYLE: React.CSSProperties = {
  left: 'auto',
  right: '24px',
  bottom: '10px',
  fontSize: '10px',
  opacity: 0.72,
  background: 'transparent',
  padding: 0,
  pointerEvents: 'none',
};

const MAX_MASKS = 80;

export interface FootprintMask {
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  groundY: number;
}

interface LandmarksMaskManifest {
  supersededPerimeterNodes?: string[];
  masks: FootprintMask[];
}

// Padded exported podium bounds, in scene units. Keep the five heroes even
// when the optional city manifest only describes the district models.
const HERO_MASKS: FootprintMask[] = [
  { name: 'Árbol', minX: -22.6, maxX: -10.1, minZ: 38, maxZ: 54.2, groundY: 0.82 },
  { name: 'Dana', minX: -28.6, maxX: -21.4, minZ: 6, maxZ: 14, groundY: 0.1 },
  { name: 'La Nube', minX: -15.2, maxX: -6.8, minZ: 19.4, maxZ: 28.6, groundY: 0.25 },
  { name: 'Dahlia', minX: -51.5, maxX: -42.2, minZ: 36.3, maxZ: 45.6, groundY: 0.35 },
  { name: 'Punto Central', minX: -48, maxX: -23.8, minZ: 57.9, maxZ: 72, groundY: 1.35 },
];

const FALLBACK_MANIFEST: LandmarksMaskManifest = {
  masks: [
    ...HERO_MASKS,
    { name: 'KOI', minX: 426.8, maxX: 449, minZ: 101.4, maxZ: 121, groundY: -2.44 },
    { name: 'Fashion Drive', minX: 350.8, maxX: 380.3, minZ: -33.2, maxZ: -10.3, groundY: -1.12 },
    { name: 'Rufino Tamayo', minX: 460.8, maxX: 487, minZ: 65.9, maxZ: 85, groundY: -3.1 },
    { name: 'Club Campestre', minX: 160.8, maxX: 192, minZ: 108.3, maxZ: 131.6, groundY: 0.23 },
    { name: 'JW Marriott', minX: 19, maxX: 37.3, minZ: -48, maxZ: -31.6, groundY: -0.96 },
    { name: 'Punto Valle', minX: -92.7, maxX: -60, minZ: -207.1, maxZ: -179.6, groundY: -4.34 },
    { name: 'Zambrano', minX: 276.4, maxX: 302.1, minZ: -32.3, maxZ: -12.2, groundY: -0.28 },
  ],
};

function validMask(m: FootprintMask) {
  return m && typeof m.name === 'string' &&
    [m.minX, m.maxX, m.minZ, m.maxZ, m.groundY].every(Number.isFinite) &&
    m.minX < m.maxX && m.minZ < m.maxZ;
}

export function useLandmarkMasks(enabled: boolean) {
  const [manifest, setManifest] = useState(FALLBACK_MANIFEST);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      const urls = [
        '/models/city-landmarks-masks.json',
        '/models/san-pedro-west-masks.json',
        '/models/district-centrito-masks.json',
        '/models/district-casco-masks.json',
        '/models/hero-landmarks-wave2-masks.json',
      ];
      const results = await Promise.all(
        urls.map(async (url) => {
          try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) return null;
            return (await response.json()) as LandmarksMaskManifest;
          } catch {
            return null;
          }
        })
      );
      if (controller.signal.aborted) return;
      const masks = results.flatMap((d) => (Array.isArray(d?.masks) ? d.masks.filter(validMask) : []));
      if (!masks.length) return;
      const missingHeroes = HERO_MASKS.filter(hero => {
        const x = (hero.minX + hero.maxX) / 2;
        const z = (hero.minZ + hero.maxZ) / 2;
        return !masks.some(m => x >= m.minX && x <= m.maxX && z >= m.minZ && z <= m.maxZ);
      });
      const superseded = results.flatMap((d) =>
        Array.isArray(d?.supersededPerimeterNodes)
          ? d.supersededPerimeterNodes.filter((name) => typeof name === 'string')
          : []
      );
      setManifest({
        masks: [...missingHeroes, ...masks].slice(0, MAX_MASKS),
        supersededPerimeterNodes: [...new Set(superseded)],
      });
    }
    // A missing, incomplete, or not-yet-deployed manifest leaves the defaults active.
    void load().catch(() => {});
    return () => controller.abort();
  }, [enabled]);
  return manifest;
}

const MASK_VERTEX = /* glsl */ `
  // modelMatrix includes the parent metres-to-scene scale.
  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  if (worldPos.x >= uMaskExtent.x && worldPos.x <= uMaskExtent.y &&
      worldPos.z >= uMaskExtent.z && worldPos.z <= uMaskExtent.w) {
    for (int i = 0; i < ${MAX_MASKS}; ++i) {
      if (i >= uMaskCount) break;
      vec4 b = uMaskBounds[i];
      if (worldPos.x >= b.x && worldPos.x <= b.y && worldPos.z >= b.z && worldPos.z <= b.w &&
          worldPos.y > uMaskGroundY[i] - 0.25) {
        float edge = min(min(worldPos.x - b.x, b.y - worldPos.x),
                         min(worldPos.z - b.z, b.w - worldPos.z));
        worldPos.y = mix(worldPos.y, uMaskGroundY[i] - 0.35, smoothstep(0.0, 0.6, edge));
      }
    }
  }
`;

function createTileMasks() {
  const uniforms = {
    uMaskBounds: { value: Array.from({ length: MAX_MASKS }, () => new THREE.Vector4()) },
    uMaskGroundY: { value: new Float32Array(MAX_MASKS) },
    uMaskCount: { value: 0 },
    uMaskExtent: { value: new THREE.Vector4() },
  };
  const patched = new WeakSet<THREE.Material>();
  return {
    update(masks: FootprintMask[]) {
      const extent = uniforms.uMaskExtent.value.set(Infinity, -Infinity, Infinity, -Infinity);
      uniforms.uMaskCount.value = Math.min(masks.length, MAX_MASKS);
      for (let i = 0; i < uniforms.uMaskCount.value; i++) {
        const { minX, maxX, minZ, maxZ, groundY } = masks[i];
        uniforms.uMaskBounds.value[i].set(minX, maxX, minZ, maxZ);
        uniforms.uMaskGroundY.value[i] = groundY;
        extent.set(Math.min(extent.x, minX), Math.max(extent.y, maxX),
          Math.min(extent.z, minZ), Math.max(extent.w, maxZ));
      }
    },
    patch(material: THREE.Material) {
      if (patched.has(material)) return;
      patched.add(material);
      // Chain the tile fade plugin, irrespective of load-model listener order.
      const previous = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}:landmark-mask-v1-${MAX_MASKS}`;
      material.onBeforeCompile = (shader, renderer) => {
        previous(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = /* glsl */ `
          uniform vec4 uMaskBounds[${MAX_MASKS}];
          uniform float uMaskGroundY[${MAX_MASKS}];
          uniform int uMaskCount;
          uniform vec4 uMaskExtent;
        ` + shader.vertexShader
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + MASK_VERTEX)
          .replace('#include <project_vertex>', /* glsl */ `
            vec4 mvPosition = viewMatrix * worldPos;
            gl_Position = projectionMatrix * mvPosition;
          `)
          .replace('#include <worldpos_vertex>', 'vec4 worldPosition = worldPos;');
      };
      material.needsUpdate = true;
    },
  };
}

type TileMasks = ReturnType<typeof createTileMasks>;

function applyTileMood(root: THREE.Object3D, mood: TimeOfDay, tileMasks: TileMasks) {
  const targetTint = TILE_MOOD_TINTS[mood];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      tileMasks.patch(m);
      if (m.userData.__tileMood === mood) continue;
      const mat = m as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.roughness = Math.max(mat.roughness, 0.86);
        mat.metalness = Math.min(mat.metalness, 0.04);
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.specularIntensity = Math.min(mat.specularIntensity, 0.28);
        }
      }
      if (mat.color && typeof mat.color.copy === 'function') {
        mat.color.copy(targetTint);
      }
      if ('fog' in mat && !mat.fog) {
        mat.fog = true;
        mat.needsUpdate = true;
      }
      mat.userData.__tileMood = mood;
    }
  });
}

interface GoogleTilesCoreProps {
  apiKey: string;
  tilesRef: React.MutableRefObject<ThreeTilesRenderer | null>;
  timeRef: React.MutableRefObject<TimeOfDay>;
  tileMasks: TileMasks;
}

// Memoized so TilesRenderer and its plugins never tear down when timeOfDay changes
const GoogleTilesCore = React.memo<GoogleTilesCoreProps>(({ apiKey, tilesRef, timeRef, tileMasks }) => {
  const dracoLoader = useMemo(() => {
    const loader = new DRACOLoader();
    loader.setDecoderPath('/draco/');
    return loader;
  }, []);

  const authArgs = useMemo(
    () => [
      {
        apiToken: apiKey,
        autoRefreshToken: true,
        useRecommendedSettings: false,
      },
    ],
    [apiKey]
  );

  const gltfArgs = useMemo(() => [{ dracoLoader }], [dracoLoader]);

  // ReorientationPlugin defaults to +X=West, +Z=North at azimuth=0.
  // Rotating by Math.PI aligns Google 3D Tiles with our GIS +X=East, +Z=South world.
  const reorientArgs = useMemo(
    () => [
      {
        lat: ORIGIN_LAT_RAD,
        lon: ORIGIN_LON_RAD,
        height: ORIGIN_HEIGHT_M,
        azimuth: Math.PI,
        recenter: true,
      },
    ],
    []
  );

  // Callback ref runs the instant 3d-tiles-renderer assigns the TilesRenderer instance
  const handleTilesRef = useCallback(
    (tiles: ThreeTilesRenderer | null) => {
      const prev = tilesRef.current as (ThreeTilesRenderer & {
        __moodListener?: (e: { scene: THREE.Object3D }) => void;
      }) | null;
      if (prev && prev.__moodListener) {
        prev.removeEventListener('load-model', prev.__moodListener as never);
        delete prev.__moodListener;
      }
      tilesRef.current = tiles;
      if (!tiles) return;
      // Keep loadSiblings=true so Google 3D Tiles quadtree + TilesFadePlugin refine cleanly at all altitudes
      tiles.errorTarget = 18;
      tiles.loadSiblings = true;
      tiles.lruCache.minSize = 550;
      tiles.lruCache.maxSize = 950;
      tiles.lruCache.minBytesSize = 200 * 1024 * 1024;
      tiles.lruCache.maxBytesSize = 420 * 1024 * 1024;
      tiles.downloadQueue.maxJobsPerOrigin = 12;
      tiles.parseQueue.maxJobs = 6;

      const onLoadModel = (e: { scene?: THREE.Object3D }) => {
        if (e?.scene) applyTileMood(e.scene, timeRef.current, tileMasks);
      };
      (tiles as ThreeTilesRenderer & { __moodListener?: typeof onLoadModel }).__moodListener = onLoadModel;
      tiles.addEventListener('load-model', onLoadModel as never);
    },
    [tilesRef, timeRef, tileMasks]
  );

  return (
    <TilesRenderer ref={handleTilesRef}>
      <TilesPlugin plugin={GoogleCloudAuthPlugin} args={authArgs} />
      <TilesPlugin plugin={GLTFExtensionsPlugin} args={gltfArgs} />
      <TilesPlugin plugin={ReorientationPlugin} args={reorientArgs} />
      <TilesPlugin plugin={TilesFadePlugin} />
      <TilesAttributionOverlay style={ATTRIBUTION_STYLE} />
    </TilesRenderer>
  );
});

interface Google3DTilesLayerProps {
  apiKey: string;
  timeOfDay: TimeOfDay;
  masks: FootprintMask[];
  scaleMetersPerUnit?: number;
}

export const Google3DTilesLayer: React.FC<Google3DTilesLayerProps> = ({
  apiKey,
  timeOfDay,
  masks,
  scaleMetersPerUnit = 5,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const tilesRef = useRef<ThreeTilesRenderer | null>(null);
  const timeRef = useRef<TimeOfDay>(timeOfDay);
  const lastLodCheckRef = useRef(0);
  timeRef.current = timeOfDay;

  const worldScale = 1 / scaleMetersPerUnit;
  const tileMasks = useMemo(createTileMasks, []);
  useLayoutEffect(() => tileMasks.update(masks), [tileMasks, masks]);

  // Re-tint loaded tiles ONLY when timeOfDay actually changes (zero per-frame traverse!)
  useEffect(() => {
    if (groupRef.current) {
      applyTileMood(groupRef.current, timeOfDay, tileMasks);
    }
  }, [timeOfDay, tileMasks]);

  // Adapt tile errorTarget smoothly to camera altitude so citywide bird's-eye stays 60fps
  // while zone/tower close-ups still stream crisp high-detail photogrammetry.
  useFrame(({ camera, clock }) => {
    const tiles = tilesRef.current;
    if (!tiles) return;
    const now = clock.elapsedTime;
    if (now - lastLodCheckRef.current < 0.35) return;
    lastLodCheckRef.current = now;

    const altitude = camera.position.y;
    const target = altitude > 260 ? 18 : altitude > 110 ? 14 : 11;
    if (tiles.errorTarget !== target) {
      tiles.errorTarget = target;
    }
  });

  return (
    <group ref={groupRef} scale={[worldScale, worldScale, worldScale]}>
      <GoogleTilesCore apiKey={apiKey} tilesRef={tilesRef} timeRef={timeRef} tileMasks={tileMasks} />
    </group>
  );
};
