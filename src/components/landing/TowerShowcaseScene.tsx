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

export type ShowcaseMode = 'tower' | 'cutaway';
export type ShowcaseLightingMode = 'sunset' | 'day';

export interface ShowcaseZoomRequest {
  seq: number;
  factor: number;
}

interface TowerShowcaseSceneProps {
  config: ListingTour3DConfig;
  lang: Language;
  mode: ShowcaseMode;
  selectedRoomIdx: number | null;
  cameraNonce: number;
  zoomRequest: ShowcaseZoomRequest | null;
  lightingMode: ShowcaseLightingMode;
  reducedMotion: boolean;
  paused: boolean;
  isCompact: boolean;
  onSelectRoom: (stopIdx: number) => void;
  onUserInteract: () => void;
  onSceneLoaded?: () => void;
  onWebGLFailure: () => void;
}

const withBase = (p: string) =>
  /^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`;

// Harmonized strictly to Caty's brand palette (#1F2A44, #F7F3EC, #E6D9C6, #2E2A27, #A88B5C)
const SHOWCASE_LIGHTING: Record<
  ShowcaseLightingMode,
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
    bg: '#1F2A44',
    fog: '#253352',
    sunColor: '#F3E3CA',
    sunIntensity: 2.75,
    sunPos: [-28, 24, 34],
    fillColor: '#9FB5D1',
    fillIntensity: 0.78,
    hemiSky: '#B8C9DF',
    hemiGround: '#4A433C',
    hemiIntensity: 0.96,
    interiorGlow: 2.2,
    exposure: 1.06,
  },
  day: {
    bg: '#C7D8E8',
    fog: '#D6E3EE',
    sunColor: '#FFF9F0',
    sunIntensity: 3.05,
    sunPos: [24, 38, 28],
    fillColor: '#D4E4F2',
    fillIntensity: 0.85,
    hemiSky: '#EEF4FA',
    hemiGround: '#827A70',
    hemiIntensity: 1.12,
    interiorGlow: 0.85,
    exposure: 1.02,
  },
};

const TOWER_REVEAL_START: [number, number, number] = [60, 26, 68];
const TOWER_REVEAL_TARGET: [number, number, number] = [0, -15, 0];

interface ClonedRoofMaterial {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
}

interface TowerModelProps {
  modelUrl: string;
  roofOpen: boolean;
  enableShadows: boolean;
  reducedMotion: boolean;
  onLoaded?: () => void;
}

const TowerCutawayModel: React.FC<TowerModelProps> = ({
  modelUrl,
  roofOpen,
  enableShadows,
  reducedMotion,
  onLoaded,
}) => {
  const gltf = useGLTF(modelUrl);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const roofGroupRef = useRef<THREE.Object3D | null>(null);
  const roofMatsRef = useRef<ClonedRoofMaterial[]>([]);
  const roofProgressRef = useRef(roofOpen ? 1 : 0);
  const { invalidate } = useThree();

  // Retain shared glTF asset via ref-counted cache owner; dispose only when last consumer unmounts.
  useEffect(() => {
    retainTour3DAsset(modelUrl);
    return () => {
      releaseTour3DAsset(modelUrl, () => {
        const disposedGeos = new Set<THREE.BufferGeometry>();
        const disposedMats = new Set<THREE.Material>();
        const disposedTex = new Set<THREE.Texture>();
        gltf.scene.traverse((obj) => {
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
        useGLTF.clear(modelUrl);
      });
    };
  }, [gltf.scene, modelUrl]);

  // Clone roof materials ONCE per scene instance (isolated from shadow-flag updates on resize).
  useEffect(() => {
    const clonedRoofMats: ClonedRoofMaterial[] = [];
    const roofObj = scene.getObjectByName('RoofCutawayGroup') ?? null;
    roofGroupRef.current = roofObj;

    if (roofObj) {
      roofObj.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const srcMaterial = (obj.userData.srcMaterial as THREE.Material | THREE.Material[] | undefined) ?? obj.material;
        obj.userData.srcMaterial = srcMaterial;
        const cloneOne = (mat: THREE.Material): THREE.Material => {
          const cloned = mat.clone();
          clonedRoofMats.push({
            material: cloned,
            baseOpacity: cloned.opacity,
            baseTransparent: cloned.transparent,
          });
          return cloned;
        };
        obj.material = Array.isArray(srcMaterial)
          ? srcMaterial.map(cloneOne)
          : cloneOne(srcMaterial);
      });
    }

    roofMatsRef.current = clonedRoofMats;
    onLoaded?.();

    return () => {
      for (const item of clonedRoofMats) {
        item.material.dispose();
      }
      roofMatsRef.current = [];
      roofGroupRef.current = null;
    };
  }, [scene, onLoaded]);

  // Update shadow casting/receiving independently without re-cloning roof materials.
  useEffect(() => {
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const parentName = obj.parent?.name ?? '';
      const isGlass = obj.name.includes('Glazing') || parentName.includes('Glazing');
      const isHorizon = obj.name.includes('Horizon') || parentName.includes('Horizon');
      obj.castShadow = enableShadows && !isGlass && !isHorizon;
      obj.receiveShadow = enableShadows && !isHorizon;
    });
  }, [scene, enableShadows]);

  useEffect(() => {
    invalidate();
  }, [roofOpen, reducedMotion, invalidate]);

  useFrame((_, rawDelta) => {
    const roofObj = roofGroupRef.current;
    if (!roofObj) return;

    const target = roofOpen ? 1 : 0;
    if (reducedMotion) {
      roofProgressRef.current = target;
    } else {
      const dt = Math.min(rawDelta, 0.05);
      const diff = target - roofProgressRef.current;
      if (Math.abs(diff) > 0.001) {
        const step = 1 - Math.exp(-3.6 * dt);
        roofProgressRef.current += diff * step;
      } else {
        roofProgressRef.current = target;
      }
    }

    const p = THREE.MathUtils.clamp(roofProgressRef.current, 0, 1);
    const eased = p * p * (3 - 2 * p);

    // Smooth vertical roof-lift + progressive fade into sky
    roofObj.position.y = eased * 11.5;
    const fade = 1 - THREE.MathUtils.clamp((p - 0.14) / 0.80, 0, 1);
    roofObj.visible = fade > 0.015;

    for (const item of roofMatsRef.current) {
      const nextOpacity = item.baseOpacity * fade;
      const nextTransparent = item.baseTransparent || fade < 0.995;
      if (item.material.transparent !== nextTransparent) {
        item.material.transparent = nextTransparent;
        item.material.needsUpdate = true;
      }
      item.material.opacity = nextOpacity;
      item.material.depthWrite = !nextTransparent && fade > 0.98;
    }
  });

  return <primitive object={scene} />;
};

interface ShowcaseCameraRigProps {
  config: ListingTour3DConfig;
  mode: ShowcaseMode;
  selectedRoomIdx: number | null;
  cameraNonce: number;
  zoomRequest: ShowcaseZoomRequest | null;
  reducedMotion: boolean;
  isCompact: boolean;
  onUserInteract: () => void;
}

const ShowcaseCameraRig: React.FC<ShowcaseCameraRigProps> = ({
  config,
  mode,
  selectedRoomIdx,
  cameraNonce,
  zoomRequest,
  reducedMotion,
  isCompact,
  onUserInteract,
}) => {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const desiredPos = useRef(new THREE.Vector3(43, 8, 52));
  const desiredTarget = useRef(new THREE.Vector3(0, -13, 0));
  const isAnimating = useRef(!reducedMotion);
  const userHasOrbited = useRef(false);
  const hasMounted = useRef(false);
  const lastZoomSeq = useRef(0);
  const offsetVec = useMemo(() => new THREE.Vector3(), []);

  // Preserve native vertical page scrolling on touch devices (zero scroll-hijacking).
  // drei's OrbitControls sets touch-action: none on its connected wrapper div, so set pan-y on both.
  useEffect(() => {
    const applyPanY = () => {
      gl.domElement.style.touchAction = 'pan-y';
      const ctrlDom = controlsRef.current?.domElement as HTMLElement | undefined;
      if (ctrlDom) ctrlDom.style.touchAction = 'pan-y';
      const parentDiv = gl.domElement.parentElement;
      if (parentDiv) parentDiv.style.touchAction = 'pan-y';
    };
    applyPanY();
    const frame = requestAnimationFrame(applyPanY);
    return () => cancelAnimationFrame(frame);
  }, [gl, mode, isCompact]);

  const computeTargetPose = (
    nextMode: ShowcaseMode,
    roomIdx: number | null,
    compact: boolean
  ): { pos: [number, number, number]; target: [number, number, number] } => {
    if (roomIdx !== null && config.stops[roomIdx]) {
      const stop = config.stops[roomIdx];
      return { pos: stop.cameraPosition, target: stop.cameraTarget };
    }
    if (nextMode === 'cutaway') {
      return compact
        ? { pos: [21.0, 21.5, 25.0], target: [-0.8, 0.8, 0.4] }
        : { pos: [17.5, 19.2, 22.0], target: [-0.8, 0.8, 0.4] };
    }
    return compact
      ? { pos: [48, 4, 58], target: [0, -18, 0] }
      : { pos: [46, 3, 56], target: [0, -17, 0] };
  };

  // Atmospheric sky/Sierra Madre entry descent on first mount.
  useEffect(() => {
    if (hasMounted.current) return;
    hasMounted.current = true;
    const pose = computeTargetPose(mode, selectedRoomIdx, isCompact);
    desiredPos.current.set(...pose.pos);
    desiredTarget.current.set(...pose.target);

    if (reducedMotion) {
      camera.position.copy(desiredPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredTarget.current);
        controlsRef.current.update();
      }
      isAnimating.current = false;
    } else {
      camera.position.set(...TOWER_REVEAL_START);
      if (controlsRef.current) {
        controlsRef.current.target.set(...TOWER_REVEAL_TARGET);
        controlsRef.current.update();
      }
      isAnimating.current = true;
    }
    invalidate();
  }, [camera, mode, selectedRoomIdx, isCompact, reducedMotion, invalidate]);

  // Move camera smoothly when mode, room, or reset nonce changes.
  useEffect(() => {
    const pose = computeTargetPose(mode, selectedRoomIdx, isCompact);
    desiredPos.current.set(...pose.pos);
    desiredTarget.current.set(...pose.target);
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
  }, [mode, selectedRoomIdx, cameraNonce, isCompact, reducedMotion, camera, invalidate]);

  // Explicit +/- button zoom (keeps mouse wheel free for page scrolling).
  useEffect(() => {
    if (!zoomRequest || zoomRequest.seq === lastZoomSeq.current) return;
    lastZoomSeq.current = zoomRequest.seq;
    const controls = controlsRef.current;
    if (!controls) return;
    const minDist = selectedRoomIdx !== null ? 2.4 : mode === 'cutaway' ? 10 : 28;
    const maxDist = mode === 'cutaway' ? 42 : 96;
    offsetVec.copy(camera.position).sub(controls.target);
    const nextLen = THREE.MathUtils.clamp(offsetVec.length() * zoomRequest.factor, minDist, maxDist);
    offsetVec.setLength(nextLen);
    desiredPos.current.copy(controls.target).add(offsetVec);
    desiredTarget.current.copy(controls.target);
    if (reducedMotion) {
      camera.position.copy(desiredPos.current);
      controls.update();
      isAnimating.current = false;
    } else {
      isAnimating.current = true;
    }
    invalidate();
  }, [zoomRequest, mode, selectedRoomIdx, reducedMotion, camera, offsetVec, invalidate]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(rawDelta, 0.05);

    if (isAnimating.current) {
      const alpha = 1 - Math.exp(-3.8 * dt);
      camera.position.lerp(desiredPos.current, alpha);
      controls.target.lerp(desiredTarget.current, alpha);

      if (
        camera.position.distanceTo(desiredPos.current) < 0.04 &&
        controls.target.distanceTo(desiredTarget.current) < 0.04
      ) {
        camera.position.copy(desiredPos.current);
        controls.target.copy(desiredTarget.current);
        isAnimating.current = false;
      }
      controls.update();
      return;
    }

    // Subtle idle 360° orbit in exterior tower showcase until user interacts
    if (mode === 'tower' && selectedRoomIdx === null && !userHasOrbited.current && !reducedMotion) {
      const angle = 0.075 * dt;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const dx = camera.position.x - controls.target.x;
      const dz = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + dx * cos - dz * sin;
      camera.position.z = controls.target.z + dx * sin + dz * cos;
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.075}
      enableZoom={false}
      enablePan={false}
      rotateSpeed={0.65}
      minDistance={2.2}
      maxDistance={108}
      minPolarAngle={0.18}
      maxPolarAngle={mode === 'tower' ? Math.PI * 0.56 : Math.PI * 0.485}
      onStart={() => {
        isAnimating.current = false;
        userHasOrbited.current = true;
        onUserInteract();
      }}
    />
  );
};

interface NumberedHotspotProjectorProps {
  stops: Tour3DStop[];
  pinRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  enabled: boolean;
}

const NumberedHotspotProjector: React.FC<NumberedHotspotProjectorProps> = ({
  stops,
  pinRefs,
  enabled,
}) => {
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

      projected.set(stop.hotspotPosition[0], stop.hotspotPosition[1], stop.hotspotPosition[2]);
      projected.project(camera);

      const inFront = projected.z >= -1 && projected.z <= 1;
      const inBounds = Math.abs(projected.x) <= 0.96 && Math.abs(projected.y) <= 0.92;

      if (!inFront || !inBounds) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
        el.tabIndex = -1;
        continue;
      }

      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = '1';
      el.style.visibility = 'visible';
      el.style.pointerEvents = 'auto';
      el.tabIndex = 0;
    }
  });

  return null;
};

const ExposureSync: React.FC<{ exposure: number }> = ({ exposure }) => {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);
  return null;
};

export const TowerShowcaseScene: React.FC<TowerShowcaseSceneProps> = ({
  config,
  lang,
  mode,
  selectedRoomIdx,
  cameraNonce,
  zoomRequest,
  lightingMode,
  reducedMotion,
  paused,
  isCompact,
  onSelectRoom,
  onUserInteract,
  onSceneLoaded,
  onWebGLFailure,
}) => {
  const modelUrl = useMemo(() => withBase(config.modelUrl), [config.modelUrl]);
  const theme = SHOWCASE_LIGHTING[lightingMode];
  const enableShadows = !isCompact;
  const roofOpen = mode === 'cutaway' || selectedRoomIdx !== null;
  const showHotspots = roofOpen;

  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const failureRef = useRef(onWebGLFailure);
  failureRef.current = onWebGLFailure;
  const unmountingRef = useRef(false);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const contextLostRef = useRef<((e: Event) => void) | null>(null);
  const contextRestoredRef = useRef<(() => void) | null>(null);
  const contextLossTimerRef = useRef<number | null>(null);

  useEffect(() => {
    unmountingRef.current = false;
    return () => {
      unmountingRef.current = true;
      if (contextLossTimerRef.current !== null) {
        window.clearTimeout(contextLossTimerRef.current);
        contextLossTimerRef.current = null;
      }
      if (canvasElRef.current) {
        if (contextLostRef.current) {
          canvasElRef.current.removeEventListener('webglcontextlost', contextLostRef.current);
        }
        if (contextRestoredRef.current) {
          canvasElRef.current.removeEventListener('webglcontextrestored', contextRestoredRef.current);
        }
      }
      canvasElRef.current = null;
      contextLostRef.current = null;
      contextRestoredRef.current = null;
    };
  }, []);

  // Build numbered hotspot list (01..07) from config.stops where showHotspot is true
  const numberedStops = useMemo(
    () =>
      config.stops
        .map((stop, stopIdx) => ({ stop, stopIdx }))
        .filter((entry) => entry.stop.showHotspot)
        .map((entry, idx) => ({
          ...entry,
          badge: String(idx + 1).padStart(2, '0'),
        })),
    [config.stops]
  );

  return (
    <>
      <Canvas
        frameloop={paused ? 'demand' : 'always'}
        shadows={enableShadows}
        dpr={isCompact ? [1, 1.25] : [1, 1.5]}
        camera={{
          position: TOWER_REVEAL_START,
          fov: 44,
          near: 0.2,
          far: 340,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: theme.exposure,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.style.touchAction = 'pan-y';
          const onLost = (event: Event) => {
            event.preventDefault();
            if (unmountingRef.current) return;
            // Allow transient browser backgrounding a brief window to restore before switching to fallback.
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
            }
            contextLossTimerRef.current = window.setTimeout(() => {
              contextLossTimerRef.current = null;
              if (!unmountingRef.current) failureRef.current();
            }, 1800);
          };
          const onRestored = () => {
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
              contextLossTimerRef.current = null;
            }
          };
          canvasElRef.current = dom;
          contextLostRef.current = onLost;
          contextRestoredRef.current = onRestored;
          dom.addEventListener('webglcontextlost', onLost);
          dom.addEventListener('webglcontextrestored', onRestored);
        }}
        className="showcase-canvas"
      >
        <color attach="background" args={[theme.bg]} />
        <fog attach="fog" args={[theme.fog, 98, 250]} />
        <ExposureSync exposure={theme.exposure} />

        <hemisphereLight args={[theme.hemiSky, theme.hemiGround, theme.hemiIntensity]} />
        <directionalLight
          position={theme.sunPos}
          intensity={theme.sunIntensity}
          color={theme.sunColor}
          castShadow={enableShadows}
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-22}
          shadow-camera-right={22}
          shadow-camera-top={20}
          shadow-camera-bottom={-20}
          shadow-camera-near={6}
          shadow-camera-far={100}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[24, 18, -28]}
          intensity={theme.fillIntensity}
          color={theme.fillColor}
        />

        {/* Warm interior accents visible once the penthouse roof lifts */}
        <pointLight
          position={[-1.2, 2.9, -1.6]}
          intensity={theme.interiorGlow}
          distance={12}
          decay={2}
          color="#F3E2C6"
        />
        <pointLight
          position={[5.2, 2.9, 1.6]}
          intensity={theme.interiorGlow * 0.9}
          distance={13}
          decay={2}
          color="#F1DFC0"
        />
        <pointLight
          position={[-9.4, 2.8, 1.4]}
          intensity={theme.interiorGlow * 0.85}
          distance={11}
          decay={2}
          color="#F1DFC0"
        />

        <ShowcaseCameraRig
          config={config}
          mode={mode}
          selectedRoomIdx={selectedRoomIdx}
          cameraNonce={cameraNonce}
          zoomRequest={zoomRequest}
          reducedMotion={reducedMotion}
          isCompact={isCompact}
          onUserInteract={onUserInteract}
        />

        <Suspense fallback={null}>
          <TowerCutawayModel
            modelUrl={modelUrl}
            roofOpen={roofOpen}
            enableShadows={enableShadows}
            reducedMotion={reducedMotion}
            onLoaded={onSceneLoaded}
          />
        </Suspense>

        <NumberedHotspotProjector
          stops={config.stops}
          pinRefs={pinRefs}
          enabled={showHotspots}
        />
      </Canvas>

      {showHotspots && (
        <div className="showcase-hotspots-layer">
          {numberedStops.map(({ stop, stopIdx, badge }) => {
            const active = selectedRoomIdx === stopIdx;
            return (
              <button
                key={stop.id}
                ref={(el) => {
                  pinRefs.current[stop.id] = el;
                }}
                type="button"
                className="showcase-pin"
                data-active={active}
                data-room-badge={badge}
                aria-pressed={active}
                aria-label={`${badge} · ${stop.label[lang]}`}
                style={{ opacity: 0, visibility: 'hidden', pointerEvents: 'none' }}
                tabIndex={-1}
                onClick={() => onSelectRoom(stopIdx)}
              >
                <span className="showcase-pin-num">{badge}</span>
                <span className="showcase-pin-label">{stop.shortLabel[lang]}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};

export default TowerShowcaseScene;
