import React, { useCallback, useMemo, useRef } from 'react';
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

interface GoogleTilesCoreProps {
  apiKey: string;
}

// Memoized so TilesRenderer and its plugins never tear down when timeOfDay changes
const GoogleTilesCore = React.memo<GoogleTilesCoreProps>(({ apiKey }) => {
  const dracoLoader = useMemo(() => {
    const loader = new DRACOLoader();
    loader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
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
  const handleTilesRef = useCallback((tiles: ThreeTilesRenderer | null) => {
    if (!tiles) return;
    tiles.errorTarget = 12;
    tiles.loadSiblings = true;
    tiles.lruCache.minSize = 900;
    tiles.lruCache.maxSize = 1500;
    tiles.lruCache.minBytesSize = 300 * 1024 * 1024;
    tiles.lruCache.maxBytesSize = 700 * 1024 * 1024;
    tiles.downloadQueue.maxJobsPerOrigin = 12;
    tiles.parseQueue.maxJobs = 6;
  }, []);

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
  const timeRef = useRef<TimeOfDay>(timeOfDay);
  const lastSyncRef = useRef(0);
  timeRef.current = timeOfDay;

  const worldScale = 1 / scaleMetersPerUnit;

  // Harmonize unlit photogrammetry tile textures with Day / Golden / Evening mood & horizon fog
  useFrame((state) => {
    const root = groupRef.current;
    if (!root) return;
    const now = state.clock.elapsedTime;
    if (now - lastSyncRef.current < 0.05) return;
    lastSyncRef.current = now;

    const currentMood = timeRef.current;
    const targetTint = TILE_MOOD_TINTS[currentMood];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m.userData.__tileMood === currentMood) continue;
        const mat = m as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        // Most Google tiles are unlit. Suppress double highlights only on lit variants.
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
        mat.userData.__tileMood = currentMood;
      }
    });
  });

  return (
    <group ref={groupRef} scale={[worldScale, worldScale, worldScale]}>
      <GoogleTilesCore apiKey={apiKey} />
    </group>
  );
};
