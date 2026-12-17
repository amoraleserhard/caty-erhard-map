import React, { useCallback, useEffect, useMemo, useRef } from 'react';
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

function applyTileMood(root: THREE.Object3D, mood: TimeOfDay) {
  const targetTint = TILE_MOOD_TINTS[mood];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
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
}

// Memoized so TilesRenderer and its plugins never tear down when timeOfDay changes
const GoogleTilesCore = React.memo<GoogleTilesCoreProps>(({ apiKey, tilesRef, timeRef }) => {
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
      // Start at city-scale friendly errorTarget; dynamically tightens on zoom-in
      tiles.errorTarget = 32;
      tiles.loadSiblings = false;
      tiles.lruCache.minSize = 260;
      tiles.lruCache.maxSize = 520;
      tiles.lruCache.minBytesSize = 120 * 1024 * 1024;
      tiles.lruCache.maxBytesSize = 260 * 1024 * 1024;
      tiles.downloadQueue.maxJobsPerOrigin = 8;
      tiles.parseQueue.maxJobs = 3;

      const onLoadModel = (e: { scene?: THREE.Object3D }) => {
        if (e?.scene) applyTileMood(e.scene, timeRef.current);
      };
      (tiles as ThreeTilesRenderer & { __moodListener?: typeof onLoadModel }).__moodListener = onLoadModel;
      tiles.addEventListener('load-model', onLoadModel as never);
    },
    [tilesRef, timeRef]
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
  scaleMetersPerUnit?: number;
}

export const Google3DTilesLayer: React.FC<Google3DTilesLayerProps> = ({
  apiKey,
  timeOfDay,
  scaleMetersPerUnit = 5,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const tilesRef = useRef<ThreeTilesRenderer | null>(null);
  const timeRef = useRef<TimeOfDay>(timeOfDay);
  const lastLodCheckRef = useRef(0);
  timeRef.current = timeOfDay;

  const worldScale = 1 / scaleMetersPerUnit;

  // Re-tint loaded tiles ONLY when timeOfDay actually changes (zero per-frame traverse!)
  useEffect(() => {
    if (groupRef.current) {
      applyTileMood(groupRef.current, timeOfDay);
    }
  }, [timeOfDay]);

  // Adapt tile errorTarget smoothly to camera altitude so citywide bird's-eye stays 60fps
  // while zone/tower close-ups still stream crisp high-detail photogrammetry.
  useFrame(({ camera, clock }) => {
    const tiles = tilesRef.current;
    if (!tiles) return;
    const now = clock.elapsedTime;
    if (now - lastLodCheckRef.current < 0.35) return;
    lastLodCheckRef.current = now;

    const altitude = camera.position.y;
    const target = altitude > 260 ? 38 : altitude > 110 ? 24 : 16;
    if (tiles.errorTarget !== target) {
      tiles.errorTarget = target;
    }
  });

  return (
    <group ref={groupRef} scale={[worldScale, worldScale, worldScale]}>
      <GoogleTilesCore apiKey={apiKey} tilesRef={tilesRef} timeRef={timeRef} />
    </group>
  );
};
