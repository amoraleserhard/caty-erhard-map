import React, { ComponentRef, Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Language } from '../../data/listings';
import {
  ListingTour3DConfig,
  Tour3DStop,
  releaseTour3DAsset,
  retainTour3DAsset,
} from '../../data/penthouseTour3d';

export type Tour3DLightingMode = 'sunset' | 'day';

interface PenthouseTour3DSceneProps {
  config: ListingTour3DConfig;
  lang: Language;
  activeStopIndex: number;
  cameraNonce: number;
  showHotspots: boolean;
  lightingMode: Tour3DLightingMode;
  reducedMotion: boolean;
  paused: boolean;
  isCompact: boolean;
  onSelectStop: (index: number) => void;
  onUserInteract: () => void;
  onSceneLoaded?: () => void;
  onWebGLFailure: () => void;
}

const withBase = (p: string) =>
  /^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`;

const LIGHTING_THEMES: Record<
  Tour3DLightingMode,
  {
    bg: string;
    fog: string;
    sunColor: string;
    sunIntensity: number;
    sunPos: [number, number, number];
    fillColor: string;
    fillIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    interiorGlow: number;
    exposure: number;
  }
> = {
  sunset: {
    bg: '#162038',
    fog: '#1b2640',
    sunColor: '#ffca92',
    sunIntensity: 2.85,
    sunPos: [-22, 19, 26],
    fillColor: '#90abd4',
    fillIntensity: 0.72,
    hemiSky: '#a8bee0',
    hemiGround: '#4a3d33',
    hemiIntensity: 0.92,
    interiorGlow: 2.4,
    exposure: 1.08,
  },
  day: {
    bg: '#a9c6e2',
    fog: '#bfd5ea',
    sunColor: '#fff5e6',
    sunIntensity: 3.1,
    sunPos: [18, 28, 20],
    fillColor: '#c4daf0',
    fillIntensity: 0.82,
    hemiSky: '#e4effa',
    hemiGround: '#7a7064',
    hemiIntensity: 1.08,
    interiorGlow: 0.9,
    exposure: 1.02,
  },
};

interface ModelProps {
  modelUrl: string;
  enableShadows: boolean;
  onLoaded?: () => void;
}

const PenthouseModel: React.FC<ModelProps> = ({ modelUrl, enableShadows, onLoaded }) => {
  const gltf = useGLTF(modelUrl);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);

  useEffect(() => {
    scene.traverse((obj) => {
      if (obj.name === 'RoofCutawayGroup') {
        obj.visible = false;
        return;
      }
      if (obj instanceof THREE.Mesh) {
        const isGlass = obj.name.includes('Glazing') || obj.parent?.name.includes('Glazing');
        const isHorizon = obj.name.includes('Horizon') || obj.parent?.name.includes('Horizon');
        const isTowerShell = obj.name === 'TowerExteriorShell' || obj.parent?.name === 'TowerExteriorShell';
        obj.castShadow = enableShadows && !isGlass && !isHorizon && !isTowerShell;
        obj.receiveShadow = enableShadows && !isHorizon;
      }
    });
    onLoaded?.();
  }, [scene, enableShadows, onLoaded]);

  // Only dispose shared glTF GPU resources & clear drei cache when the last active consumer unmounts.
  useEffect(() => {
    retainTour3DAsset(modelUrl);
    return () => {
      releaseTour3DAsset(modelUrl, () => {
        const disposedGeos = new Set<THREE.BufferGeometry>();
        const disposedMats = new Set<THREE.Material>();
        const disposedTex = new Set<THREE.Texture>();

        const disposeRoot = (root: THREE.Object3D) => {
          root.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            if (obj.geometry && !disposedGeos.has(obj.geometry)) {
              disposedGeos.add(obj.geometry);
              obj.geometry.dispose();
            }
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat || disposedMats.has(mat)) continue;
              disposedMats.add(mat);
              for (const val of Object.values(mat)) {
                if (val && typeof val === 'object' && 'isTexture' in val) {
                  const tex = val as THREE.Texture;
                  if (!disposedTex.has(tex)) {
                    disposedTex.add(tex);
                    tex.dispose();
                  }
                }
              }
              mat.dispose();
            }
          });
        };

        disposeRoot(gltf.scene);
        useGLTF.clear(modelUrl);
      });
    };
  }, [gltf.scene, modelUrl]);

  return <primitive object={scene} />;
};

interface CameraRigProps {
  config: ListingTour3DConfig;
  activeStopIndex: number;
  cameraNonce: number;
  reducedMotion: boolean;
  onUserInteract: () => void;
}

const CameraRig: React.FC<CameraRigProps> = ({
  config,
  activeStopIndex,
  cameraNonce,
  reducedMotion,
  onUserInteract,
}) => {
  const { camera, invalidate } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const desiredPos = useRef(new THREE.Vector3(...config.stops[0].cameraPosition));
  const desiredTarget = useRef(new THREE.Vector3(...config.stops[0].cameraTarget));
  const isAnimating = useRef(!reducedMotion);
  const hasInitialized = useRef(false);

  // Set cinematic reveal origin on first mount (or snap immediately for reduced motion).
  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    const stop = config.stops[activeStopIndex] ?? config.stops[0];
    if (reducedMotion) {
      camera.position.set(...stop.cameraPosition);
      desiredPos.current.set(...stop.cameraPosition);
      desiredTarget.current.set(...stop.cameraTarget);
      if (controlsRef.current) {
        controlsRef.current.target.set(...stop.cameraTarget);
        controlsRef.current.update();
      }
      isAnimating.current = false;
    } else {
      camera.position.set(...config.revealStartPosition);
      desiredPos.current.set(...stop.cameraPosition);
      desiredTarget.current.set(...stop.cameraTarget);
      if (controlsRef.current) {
        controlsRef.current.target.set(...config.revealStartTarget);
        controlsRef.current.update();
      }
      isAnimating.current = true;
    }
    invalidate();
  }, [camera, config, activeStopIndex, reducedMotion, invalidate]);

  // Trigger camera move whenever active stop or reset nonce changes.
  useEffect(() => {
    const stop = config.stops[activeStopIndex] ?? config.stops[0];
    desiredPos.current.set(...stop.cameraPosition);
    desiredTarget.current.set(...stop.cameraTarget);
    if (reducedMotion) {
      camera.position.copy(desiredPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredTarget.current);
        controlsRef.current.update();
      }
      isAnimating.current = false;
    } else {
      isAnimating.current = true;
    }
    invalidate();
  }, [activeStopIndex, cameraNonce, config.stops, reducedMotion, camera, invalidate]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (isAnimating.current) {
      const dt = Math.min(rawDelta, 0.05);
      const alpha = 1 - Math.exp(-4.4 * dt);
      camera.position.lerp(desiredPos.current, alpha);
      controls.target.lerp(desiredTarget.current, alpha);

      if (
        camera.position.distanceTo(desiredPos.current) < 0.03 &&
        controls.target.distanceTo(desiredTarget.current) < 0.03
      ) {
        camera.position.copy(desiredPos.current);
        controls.target.copy(desiredTarget.current);
        isAnimating.current = false;
      }
      controls.update();
    }

    // Clamp pan target softly inside penthouse bounds so visitors never drift into void.
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -14, 14);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.25, 5.5);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -10.5, 10.5);
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.075}
      rotateSpeed={0.68}
      zoomSpeed={0.85}
      panSpeed={0.75}
      minDistance={1.9}
      maxDistance={36}
      minPolarAngle={0.18}
      maxPolarAngle={Math.PI * 0.485}
      onStart={() => {
        isAnimating.current = false;
        onUserInteract();
      }}
    />
  );
};

interface HotspotProjectorProps {
  stops: Tour3DStop[];
  pinRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  enabled: boolean;
}

const HotspotProjector: React.FC<HotspotProjectorProps> = ({ stops, pinRefs, enabled }) => {
  const { camera, size } = useThree();
  const projected = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    if (!enabled) return;
    const width = size.width;
    const height = size.height;

    for (const stop of stops) {
      if (!stop.showHotspot) continue;
      const el = pinRefs.current[stop.id];
      if (!el) continue;

      projected.set(
        stop.hotspotPosition[0],
        stop.hotspotPosition[1],
        stop.hotspotPosition[2]
      );
      projected.project(camera);

      // Hide pins behind camera or outside viewport bounds.
      const inFront = projected.z >= -1 && projected.z <= 1;
      const inBounds =
        Math.abs(projected.x) <= 1.04 && Math.abs(projected.y) <= 1.04;

      if (!inFront || !inBounds) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }

      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
    }
  });

  return null;
};

interface ToneUpdaterProps {
  exposure: number;
}

const ToneUpdater: React.FC<ToneUpdaterProps> = ({ exposure }) => {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);
  return null;
};

export const PenthouseTour3DScene: React.FC<PenthouseTour3DSceneProps> = ({
  config,
  lang,
  activeStopIndex,
  cameraNonce,
  showHotspots,
  lightingMode,
  reducedMotion,
  paused,
  isCompact,
  onSelectStop,
  onUserInteract,
  onSceneLoaded,
  onWebGLFailure,
}) => {
  const modelUrl = useMemo(() => withBase(config.modelUrl), [config.modelUrl]);
  const theme = LIGHTING_THEMES[lightingMode];
  const enableShadows = !isCompact;
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const failureCallbackRef = useRef(onWebGLFailure);
  failureCallbackRef.current = onWebGLFailure;
  const unmountingRef = useRef(false);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const contextLostHandlerRef = useRef<((e: Event) => void) | null>(null);

  useEffect(() => {
    unmountingRef.current = false;
    return () => {
      unmountingRef.current = true;
      if (canvasElRef.current && contextLostHandlerRef.current) {
        canvasElRef.current.removeEventListener('webglcontextlost', contextLostHandlerRef.current);
      }
      canvasElRef.current = null;
      contextLostHandlerRef.current = null;
    };
  }, []);

  return (
    <>
      <Canvas
        frameloop={paused ? 'demand' : 'always'}
        shadows={enableShadows}
        dpr={isCompact ? [1, 1.25] : [1, 1.5]}
        camera={{
          position: config.revealStartPosition,
          fov: 46,
          near: 0.25,
          far: 260,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: theme.exposure,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          const onLost = (event: Event) => {
            event.preventDefault();
            if (unmountingRef.current) return;
            failureCallbackRef.current();
          };
          canvasElRef.current = dom;
          contextLostHandlerRef.current = onLost;
          dom.addEventListener('webglcontextlost', onLost, { once: true });
        }}
        className="tour3d-canvas"
      >
        <color attach="background" args={[theme.bg]} />
        <fog attach="fog" args={[theme.fog, 64, 195]} />
        <ToneUpdater exposure={theme.exposure} />

        <hemisphereLight args={[theme.hemiSky, theme.hemiGround, theme.hemiIntensity]} />
        <directionalLight
          position={theme.sunPos}
          intensity={theme.sunIntensity}
          color={theme.sunColor}
          castShadow={enableShadows}
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-18}
          shadow-camera-right={18}
          shadow-camera-top={16}
          shadow-camera-bottom={-16}
          shadow-camera-near={4}
          shadow-camera-far={70}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[18, 12, -22]}
          intensity={theme.fillIntensity}
          color={theme.fillColor}
        />

        {/* Warm subtle architectural interior glow over kitchen, salon, and primary suite */}
        <pointLight
          position={[-1.2, 2.9, -1.6]}
          intensity={theme.interiorGlow}
          distance={11}
          decay={2}
          color="#ffe2b5"
        />
        <pointLight
          position={[5.2, 2.9, 1.6]}
          intensity={theme.interiorGlow * 0.9}
          distance={12}
          decay={2}
          color="#ffdfb0"
        />
        <pointLight
          position={[-9.4, 2.8, 1.4]}
          intensity={theme.interiorGlow * 0.85}
          distance={10}
          decay={2}
          color="#ffddb0"
        />

        <CameraRig
          config={config}
          activeStopIndex={activeStopIndex}
          cameraNonce={cameraNonce}
          reducedMotion={reducedMotion}
          onUserInteract={onUserInteract}
        />

        <Suspense fallback={null}>
          <PenthouseModel
            modelUrl={modelUrl}
            enableShadows={enableShadows}
            onLoaded={onSceneLoaded}
          />
        </Suspense>

        <HotspotProjector
          stops={config.stops}
          pinRefs={pinRefs}
          enabled={showHotspots}
        />
      </Canvas>

      {showHotspots && (
        <div className="tour3d-hotspots-layer" aria-hidden="false">
          {config.stops.map((stop, idx) => {
            if (!stop.showHotspot) return null;
            const active = idx === activeStopIndex;
            return (
              <button
                key={stop.id}
                ref={(el) => {
                  pinRefs.current[stop.id] = el;
                }}
                type="button"
                className="tour3d-pin"
                data-active={active}
                aria-pressed={active}
                aria-label={stop.label[lang]}
                style={{ opacity: 0, pointerEvents: 'none' }}
                onClick={() => onSelectStop(idx)}
              >
                <span className="tour3d-pin-dot" aria-hidden="true" />
                <span className="tour3d-pin-label">{stop.shortLabel[lang]}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};

export default PenthouseTour3DScene;
