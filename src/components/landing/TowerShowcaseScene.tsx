import React, { ComponentRef, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import {
  Bloom,
  EffectComposer,
  HueSaturation,
  N8AO,
  SMAA,
  ToneMapping,
  Vignette,
} from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { Language, TimeOfDay } from '../../data/listings';
import {
  ListingTour3DConfig,
  Tour3DStop,
  releaseTour3DAsset,
  retainTour3DAsset,
} from '../../data/penthouseTour3d';
import {
  CityGround,
  DistrictModel,
  LIGHTING_PRESETS,
  LightingRig,
  OptionalLayer,
  SUPERSEDED_PERIMETER_NODES,
  createAtmosphere,
} from '../scene/SanPedroSkyline';
import { InstancedTrees3D } from '../scene/InstancedTrees3D';

export type ShowcaseMode = 'tower' | 'cutaway';
export type ShowcaseLightingMode = 'sunset' | 'day';

export interface ShowcaseZoomRequest {
  seq: number;
  factor: number;
}

export interface HoveredPinInfo {
  stopIdx: number;
  badge: string;
  x: number;
  y: number;
  containerW: number;
  containerH: number;
}

interface TowerShowcaseSceneProps {
  config: ListingTour3DConfig;
  lang: Language;
  mode: ShowcaseMode;
  activeRoomIdx: number | null;
  hoveredRoomIdx: number | null;
  cameraNonce: number;
  zoomRequest: ShowcaseZoomRequest | null;
  lightingMode: ShowcaseLightingMode;
  reducedMotion: boolean;
  paused: boolean;
  isCompact: boolean;
  crownHovered: boolean;
  crownPinLabel: string;
  onCrownHover: (hovered: boolean) => void;
  onCrownClick: () => void;
  onSelectRoom: (stopIdx: number) => void;
  onHoverRoom: (info: HoveredPinInfo | null) => void;
  onAzimuthUpdate?: (deg: number) => void;
  onUserInteract: () => void;
  onSceneLoaded?: () => void;
  onWebGLFailure: () => void;
}

const withBase = (p: string) =>
  /^https?:\/\//.test(p) ? p : `${import.meta.env.BASE_URL}${p.replace(/^\/+/, '')}`;

// Real San Pedro world-space coordinates for public/models/tower-arbol.glb
// (1 world unit = 5 m; shaft center [-16.36, 14.15, 46.54], footprint 6.28 x 8.28, rooftop parapet y = 27.22).
const ARBOL_X = -16.36;
const ARBOL_Z = 46.54;
// Penthouse GLB plinth spans local y = -0.54..-0.05; at scale 0.31, y = 27.38 seats its bottom at 27.213 flush on the 27.22 parapet.
const PENTHOUSE_MOUNT_POS: [number, number, number] = [ARBOL_X, 27.38, ARBOL_Z];
// Rotate -90 deg around Y so the 26.2m x 18.2m conceptual model aligns with tower-arbol's 8.28 (Z) x 6.28 (X) crown
// and places the panoramic pergola terrace on the SW corner facing Arboleda Park and the Sierra Madre (+Z).
const PENTHOUSE_MOUNT_ROT: [number, number, number] = [0, -Math.PI / 2, 0];
const PENTHOUSE_MOUNT_SCALE = 0.31;

// Cloud-descent entrance camera above northwest Arboleda looking south-southeast toward Torre Árbol & Sierra Madre.
const TOWER_REVEAL_START: [number, number, number] = [-58, 36, -6];
const TOWER_REVEAL_TARGET: [number, number, number] = [-19, 16, ARBOL_Z];

const CITY_LANDMARK_EXCLUSIONS = ['Club Campestre de Monterrey', 'Punto Valle Town Center'];

// Keep N8AO on the main depth buffer without double-rendering transparent layers.
function configureSceneDepth(
  pass: { autoDetectTransparency: boolean; configuration: { transparencyAware: boolean } } | null
) {
  if (!pass) return;
  pass.autoDetectTransparency = false;
  pass.configuration.transparencyAware = false;
}

interface ClonedRoofMaterial {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
}

const CoreReadyBeacon: React.FC<{ onLoaded?: () => void }> = ({ onLoaded }) => {
  const gl = useThree((state) => state.gl);
  const firedRef = useRef(false);

  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    if (firedRef.current) return;
    firedRef.current = true;
    onLoaded?.();
  }, [gl, onLoaded]);

  return null;
};

interface PerchedPenthouseCutawayProps {
  modelUrl: string;
  roofOpen: boolean;
  enableShadows: boolean;
  reducedMotion: boolean;
  penthouseGroupRef: React.RefObject<THREE.Group | null>;
  onReady?: () => void;
}

const PerchedPenthouseCutaway: React.FC<PerchedPenthouseCutawayProps> = ({
  modelUrl,
  roofOpen,
  enableShadows,
  reducedMotion,
  penthouseGroupRef,
  onReady,
}) => {
  const gltf = useGLTF(modelUrl);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const roofGroupRef = useRef<THREE.Object3D | null>(null);
  const interiorLightRef = useRef<THREE.PointLight | null>(null);
  const roofMatsRef = useRef<ClonedRoofMaterial[]>([]);
  const roofProgressRef = useRef(roofOpen ? 1 : 0);
  const lastVisibleRef = useRef(roofOpen);
  const { gl, invalidate } = useThree();

  // Ref-counted shared GLTF cache owner (coexists safely with ListingDrawer's PenthouseTour3D).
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

  // Clone roof materials ONCE per scene instance (isolated from shadow-flag updates on resize)
  // and hide the standalone HorizonContext since the real San Pedro city surrounds the tower.
  useEffect(() => {
    const clonedRoofMats: ClonedRoofMaterial[] = [];
    const roofObj = scene.getObjectByName('RoofCutawayGroup') ?? null;
    roofGroupRef.current = roofObj;

    const horizonObj = scene.getObjectByName('SanPedro_HorizonContext');
    if (horizonObj) horizonObj.visible = false;

    if (roofObj) {
      roofObj.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const srcMaterial =
          (obj.userData.srcMaterial as THREE.Material | THREE.Material[] | undefined) ??
          obj.material;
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
    if (penthouseGroupRef.current) {
      const initialVis = roofProgressRef.current > 0.005 || roofOpen;
      penthouseGroupRef.current.visible = initialVis;
      lastVisibleRef.current = initialVis;
    }
    onReady?.();

    return () => {
      for (const item of clonedRoofMats) {
        item.material.dispose();
      }
      roofMatsRef.current = [];
      roofGroupRef.current = null;
    };
  }, [scene, penthouseGroupRef, onReady]);

  // Update shadow flags independently without re-cloning roof materials.
  useEffect(() => {
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const parentName = obj.parent?.name ?? '';
      const isGlass = obj.name.includes('Glazing') || parentName.includes('Glazing');
      const isHorizon = obj.name.includes('Horizon') || parentName.includes('Horizon');
      obj.castShadow = enableShadows && !isGlass && !isHorizon;
      obj.receiveShadow = enableShadows && !isHorizon;
    });
    gl.shadowMap.needsUpdate = true;
  }, [scene, enableShadows, gl]);

  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [roofOpen, reducedMotion, gl, invalidate]);

  useFrame((_, rawDelta) => {
    const group = penthouseGroupRef.current;
    const roofObj = roofGroupRef.current;
    if (!group || !roofObj) return;

    const target = roofOpen ? 1 : 0;
    if (reducedMotion) {
      roofProgressRef.current = target;
    } else {
      const dt = Math.min(rawDelta, 0.05);
      const diff = target - roofProgressRef.current;
      if (Math.abs(diff) > 0.001) {
        const step = 1 - Math.exp(-3.1 * dt);
        roofProgressRef.current += diff * step;
      } else {
        roofProgressRef.current = target;
      }
    }

    const p = THREE.MathUtils.clamp(roofProgressRef.current, 0, 1);
    const shouldShow = roofOpen || p > 0.005;
    if (shouldShow !== lastVisibleRef.current) {
      group.visible = shouldShow;
      lastVisibleRef.current = shouldShow;
      gl.shadowMap.needsUpdate = true;
    }

    const eased = p * p * (3 - 2 * p);
    // Tween constant-mounted interior fill light intensity (zero NUM_POINT_LIGHTS shader recompile)
    if (interiorLightRef.current) {
      interiorLightRef.current.intensity = shouldShow ? eased * 14 : 0;
    }
    if (!shouldShow) return;

    roofObj.position.y = eased * 13.5;
    const fade = 1 - THREE.MathUtils.clamp((p - 0.16) / 0.78, 0, 1);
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

  return (
    <group
      ref={penthouseGroupRef}
      position={PENTHOUSE_MOUNT_POS}
      rotation={PENTHOUSE_MOUNT_ROT}
      scale={PENTHOUSE_MOUNT_SCALE}
    >
      <primitive object={scene} dispose={null} />
      {/* Always-mounted interior fill light tweened in useFrame to avoid city-wide shader recompilation */}
      <pointLight
        ref={interiorLightRef}
        position={[1.5, 4.8, 1.2]}
        intensity={0}
        distance={12}
        decay={2}
        color="#FFF2DC"
      />
    </group>
  );
};

interface CrownInteractiveProxyProps {
  visible: boolean;
  crownHovered: boolean;
  onCrownHover: (hovered: boolean) => void;
  onCrownClick: () => void;
}

const CrownInteractiveProxy: React.FC<CrownInteractiveProxyProps> = ({
  visible,
  crownHovered,
  onCrownHover,
  onCrownClick,
}) => {
  const glowMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rimTopMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rimBotMatRef = useRef<THREE.MeshBasicMaterial | null>(null);

  useFrame(({ clock }, rawDelta) => {
    if (!visible) return;
    const dt = Math.min(rawDelta, 0.05);
    const k = 1 - Math.exp(-7 * dt);
    const breathe = 0.045 + 0.025 * Math.sin(clock.elapsedTime * 2.1);
    const targetGlow = crownHovered ? 0.2 : breathe;
    const targetRim = crownHovered ? 0.88 : 0.34;
    if (glowMatRef.current) {
      glowMatRef.current.opacity = THREE.MathUtils.lerp(glowMatRef.current.opacity, targetGlow, k);
    }
    if (rimTopMatRef.current) {
      rimTopMatRef.current.opacity = THREE.MathUtils.lerp(rimTopMatRef.current.opacity, targetRim, k);
    }
    if (rimBotMatRef.current) {
      rimBotMatRef.current.opacity = THREE.MathUtils.lerp(rimBotMatRef.current.opacity, targetRim, k);
    }
  });

  if (!visible) return null;

  return (
    <group position={[ARBOL_X, 26.05, ARBOL_Z]}>
      {/* Invisible pointer hit target wrapping Torre Árbol's penthouse level */}
      <mesh
        onPointerOver={(e) => {
          e.stopPropagation();
          onCrownHover(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onCrownHover(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta > 4) return;
          onCrownClick();
        }}
      >
        <boxGeometry args={[6.9, 3.3, 8.9]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Architectural glass-floor penthouse illumination band (Omnya floor-selector style) */}
      <mesh raycast={() => null}>
        <boxGeometry args={[6.52, 2.25, 8.52]} />
        <meshBasicMaterial
          ref={glowMatRef}
          color="#F7E7CE"
          transparent
          opacity={0.05}
          depthWrite={false}
        />
      </mesh>

      {/* Upper & lower champagne hairline bands framing the 36th-level penthouse */}
      <mesh position={[0, 1.15, 0]} raycast={() => null}>
        <boxGeometry args={[6.64, 0.12, 8.64]} />
        <meshBasicMaterial
          ref={rimTopMatRef}
          color="#E6D9C6"
          transparent
          opacity={0.34}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, -1.12, 0]} raycast={() => null}>
        <boxGeometry args={[6.64, 0.1, 8.64]} />
        <meshBasicMaterial
          ref={rimBotMatRef}
          color="#A88B5C"
          transparent
          opacity={0.34}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

const CrownPinProjector: React.FC<{
  pinRef: React.RefObject<HTMLButtonElement | null>;
  enabled: boolean;
}> = ({ pinRef, enabled }) => {
  const { camera, size } = useThree();
  const projected = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const el = pinRef.current;
    if (!el || !enabled) return;

    // Anchor just outside the right corner of Torre Árbol's crown roof line so the leader line points cleanly to it
    projected.set(ARBOL_X + 5.0, 26.25, ARBOL_Z + 0.5);
    projected.project(camera);

    const inFront = projected.z >= -1 && projected.z <= 1;
    const inBounds = Math.abs(projected.x) <= 0.88 && Math.abs(projected.y) <= 0.82;
    if (!inFront || !inBounds) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
      el.tabIndex = -1;
      return;
    }

    const x = Math.min(size.width - 210, Math.max(120, (projected.x * 0.5 + 0.5) * size.width + 36));
    const y = Math.min(size.height - 160, Math.max(88, (-projected.y * 0.5 + 0.5) * size.height));
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(0, -50%)`;
    el.style.opacity = '1';
    el.style.visibility = 'visible';
    el.style.pointerEvents = 'auto';
    el.tabIndex = 0;
  });

  return null;
};

interface ShowcaseCameraRigProps {
  coreReady: boolean;
  mode: ShowcaseMode;
  cameraNonce: number;
  zoomRequest: ShowcaseZoomRequest | null;
  reducedMotion: boolean;
  isCompact: boolean;
  onAzimuthUpdate?: (deg: number) => void;
  onUserInteract: () => void;
}

const ShowcaseCameraRig: React.FC<ShowcaseCameraRigProps> = ({
  coreReady,
  mode,
  cameraNonce,
  zoomRequest,
  reducedMotion,
  isCompact,
  onAzimuthUpdate,
  onUserInteract,
}) => {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const flightRef = useRef({
    active: false,
    elapsed: 0,
    duration: 1.35,
    startPos: new THREE.Vector3(...TOWER_REVEAL_START),
    startTarget: new THREE.Vector3(...TOWER_REVEAL_TARGET),
    endPos: new THREE.Vector3(-52.5, 19.0, 5.5),
    endTarget: new THREE.Vector3(-21.5, 14.5, ARBOL_Z),
  });
  const userHasOrbited = useRef(false);
  const hasRevealedRef = useRef(false);
  const prevModeRef = useRef(mode);
  const prevNonceRef = useRef(cameraNonce);
  const prevCompactRef = useRef(isCompact);
  const lastZoomSeq = useRef(0);
  const lastReportedDeg = useRef<number>(-1);
  const initialAzimuthRef = useRef<number>(0);
  const offsetVec = useMemo(() => new THREE.Vector3(), []);

  // Preserve native vertical page scrolling on touch devices (zero scroll-hijacking).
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

  const applyModeLimits = (controls: ComponentRef<typeof OrbitControls>, nextMode: ShowcaseMode) => {
    controls.minDistance = nextMode === 'cutaway' ? 5.5 : 22;
    controls.maxDistance = nextMode === 'cutaway' ? 28 : 130;
    controls.minPolarAngle = 0.2;
    controls.maxPolarAngle = nextMode === 'tower' ? Math.PI * 0.475 : Math.PI * 0.44;
  };

  const computeTargetPose = (
    nextMode: ShowcaseMode,
    compact: boolean
  ): { pos: [number, number, number]; target: [number, number, number] } => {
    if (nextMode === 'cutaway') {
      // Swoop directly atop real Torre Árbol: ~44–48° architectural dollhouse cutaway
      // with real Arboleda, Club Campestre, and Sierra Madre stretching behind the terrace.
      return compact
        ? { pos: [-24.6, 38.8, 39.8], target: [ARBOL_X, 27.7, ARBOL_Z] }
        : { pos: [-23.4, 36.2, 41.2], target: [ARBOL_X, 27.7, ARBOL_Z] };
    }
    // Commanding real-San-Pedro establishing shot: Torre Árbol framed center-right on desktop
    // with clean sky clearance under the top pill bar, real Arboleda park below & Sierra Madre behind.
    return compact
      ? { pos: [-58, 20.5, -4.0], target: [ARBOL_X, 11.5, ARBOL_Z] }
      : { pos: [-52.5, 19.0, 5.5], target: [-21.5, 14.5, ARBOL_Z] };
  };

  // Hold camera at cloud-descent start before coreReady, then play visible 1.35s reveal
  // right as the 3-layer CSS clouds part.
  useEffect(() => {
    const restPose = computeTargetPose('tower', isCompact);
    initialAzimuthRef.current = Math.atan2(
      restPose.pos[0] - restPose.target[0],
      restPose.pos[2] - restPose.target[2]
    );

    if (!coreReady) {
      if (!reducedMotion) {
        camera.position.set(...TOWER_REVEAL_START);
        if (controlsRef.current) {
          controlsRef.current.target.set(...TOWER_REVEAL_TARGET);
        }
        camera.lookAt(...TOWER_REVEAL_TARGET);
      }
      return;
    }
    if (hasRevealedRef.current) return;
    hasRevealedRef.current = true;

    const pose = computeTargetPose(mode, isCompact);
    const flight = flightRef.current;
    flight.endPos.set(...pose.pos);
    flight.endTarget.set(...pose.target);

    if (reducedMotion) {
      camera.position.copy(flight.endPos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(flight.endTarget);
        applyModeLimits(controlsRef.current, mode);
        controlsRef.current.enableDamping = false;
        controlsRef.current.update();
      }
      flight.active = false;
    } else {
      camera.position.set(...TOWER_REVEAL_START);
      flight.startPos.set(...TOWER_REVEAL_START);
      flight.startTarget.set(...TOWER_REVEAL_TARGET);
      flight.elapsed = 0;
      flight.duration = 1.35;
      flight.active = true;
      if (controlsRef.current) {
        controlsRef.current.minDistance = 3;
        controlsRef.current.maxDistance = 180;
        controlsRef.current.maxPolarAngle = Math.PI * 0.495;
        controlsRef.current.target.copy(flight.startTarget);
      }
      camera.lookAt(flight.startTarget);
    }
    invalidate();
  }, [coreReady, camera, mode, isCompact, reducedMotion, invalidate]);

  // Choreographed facade glide only when mode, cameraNonce, or compact breakpoint actually changes after reveal.
  useEffect(() => {
    const changed =
      prevModeRef.current !== mode ||
      prevNonceRef.current !== cameraNonce ||
      prevCompactRef.current !== isCompact;
    prevModeRef.current = mode;
    prevNonceRef.current = cameraNonce;
    prevCompactRef.current = isCompact;

    if (!hasRevealedRef.current || !changed) return;

    const pose = computeTargetPose(mode, isCompact);
    const flight = flightRef.current;
    const controls = controlsRef.current;
    flight.endPos.set(...pose.pos);
    flight.endTarget.set(...pose.target);

    if (reducedMotion) {
      camera.position.copy(flight.endPos);
      if (controls) {
        controls.target.copy(flight.endTarget);
        applyModeLimits(controls, mode);
        controls.enableDamping = false;
        controls.update();
      }
      flight.active = false;
    } else {
      flight.startPos.copy(camera.position);
      flight.startTarget.copy(controls ? controls.target : flight.endTarget);
      flight.elapsed = 0;
      flight.duration = 1.25;
      flight.active = true;
      if (controls) {
        controls.minDistance = 3;
        controls.maxDistance = 180;
        controls.maxPolarAngle = Math.PI * 0.495;
      }
    }
    invalidate();
  }, [mode, cameraNonce, isCompact, reducedMotion, camera, invalidate]);

  // Explicit +/- button zoom (keeps mouse wheel free for page scrolling and preserves destination target mid-flight).
  useEffect(() => {
    if (!zoomRequest || zoomRequest.seq === lastZoomSeq.current) return;
    lastZoomSeq.current = zoomRequest.seq;
    const controls = controlsRef.current;
    if (!controls) return;
    const minDist = mode === 'cutaway' ? 6.0 : 24;
    const maxDist = mode === 'cutaway' ? 26 : 120;
    const flight = flightRef.current;
    const baseTarget = flight.active ? flight.endTarget : controls.target;
    const basePos = flight.active ? flight.endPos : camera.position;
    offsetVec.copy(basePos).sub(baseTarget);
    const nextLen = THREE.MathUtils.clamp(offsetVec.length() * zoomRequest.factor, minDist, maxDist);
    offsetVec.setLength(nextLen);
    flight.startPos.copy(camera.position);
    flight.startTarget.copy(controls.target);
    flight.endTarget.copy(baseTarget);
    flight.endPos.copy(baseTarget).add(offsetVec);
    if (reducedMotion) {
      camera.position.copy(flight.endPos);
      controls.target.copy(flight.endTarget);
      applyModeLimits(controls, mode);
      controls.update();
      flight.active = false;
    } else {
      flight.elapsed = 0;
      flight.duration = 0.38;
      flight.active = true;
    }
    invalidate();
  }, [zoomRequest, mode, reducedMotion, camera, offsetVec, invalidate]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(rawDelta, 0.05);
    const flight = flightRef.current;

    if (flight.active) {
      flight.elapsed += dt;
      const t = Math.min(1, flight.elapsed / flight.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      camera.position.lerpVectors(flight.startPos, flight.endPos, ease);
      controls.target.lerpVectors(flight.startTarget, flight.endTarget, ease);
      camera.lookAt(controls.target);

      if (t >= 1) {
        flight.active = false;
        camera.position.copy(flight.endPos);
        controls.target.copy(flight.endTarget);
        applyModeLimits(controls, mode);
        // Flush any residual damping delta cleanly on landing
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = !reducedMotion;
      }
    } else if (coreReady && mode === 'tower' && !userHasOrbited.current && !reducedMotion) {
      // Gentle showroom orbit around real Torre Árbol until user drags
      const angle = 0.045 * dt;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const dx = camera.position.x - controls.target.x;
      const dz = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + dx * cos - dz * sin;
      camera.position.z = controls.target.z + dx * sin + dz * cos;
      controls.update();
    }

    // Live integer azimuth telemetry for the 360° pill (anchored to resting pose = 000°)
    if (onAzimuthUpdate && coreReady) {
      const az = Math.atan2(
        camera.position.x - controls.target.x,
        camera.position.z - controls.target.z
      );
      const rawDeg = THREE.MathUtils.radToDeg(az - initialAzimuthRef.current);
      const deg = ((Math.round(rawDeg) % 360) + 360) % 360;
      if (deg !== lastReportedDeg.current) {
        lastReportedDeg.current = deg;
        onAzimuthUpdate(deg);
      }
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
      rotateSpeed={0.62}
      onStart={() => {
        const wasFlying = flightRef.current.active;
        flightRef.current.active = false;
        const controls = controlsRef.current;
        if (controls) {
          if (wasFlying) {
            // Avoid a single-frame distance/polar snap if the user grabs mid-glide
            const curDist = camera.position.distanceTo(controls.target);
            const baseMin = mode === 'cutaway' ? 5.5 : 22;
            const baseMax = mode === 'cutaway' ? 28 : 130;
            controls.minDistance = Math.min(baseMin, curDist);
            controls.maxDistance = Math.max(baseMax, curDist);
            controls.minPolarAngle = 0.2;
            controls.maxPolarAngle = Math.max(
              mode === 'tower' ? Math.PI * 0.475 : Math.PI * 0.44,
              controls.getPolarAngle()
            );
          } else {
            applyModeLimits(controls, mode);
          }
        }
        userHasOrbited.current = true;
        onUserInteract();
      }}
    />
  );
};

interface NumberedHotspotProjectorProps {
  stops: Tour3DStop[];
  penthouseGroupRef: React.RefObject<THREE.Group | null>;
  pinRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  pinCoordsRef: React.MutableRefObject<Record<string, { x: number; y: number; w: number; h: number }>>;
  enabled: boolean;
}

const NumberedHotspotProjector: React.FC<NumberedHotspotProjectorProps> = ({
  stops,
  penthouseGroupRef,
  pinRefs,
  pinCoordsRef,
  enabled,
}) => {
  const { camera, size } = useThree();
  const projected = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    if (!enabled) return;
    const group = penthouseGroupRef.current;
    const width = size.width;
    const height = size.height;

    if (group) {
      group.updateWorldMatrix(true, false);
    }

    for (const stop of stops) {
      if (!stop.showHotspot) continue;
      const el = pinRefs.current[stop.id];
      if (!el) continue;

      projected.set(stop.hotspotPosition[0], stop.hotspotPosition[1], stop.hotspotPosition[2]);
      if (group) {
        group.localToWorld(projected);
      } else {
        // Fallback transform matching PENTHOUSE_MOUNT_POS / ROT (-90 deg Y) / SCALE (0.31)
        const lx = projected.x;
        const ly = projected.y;
        const lz = projected.z;
        projected.set(
          PENTHOUSE_MOUNT_POS[0] - lz * PENTHOUSE_MOUNT_SCALE,
          PENTHOUSE_MOUNT_POS[1] + ly * PENTHOUSE_MOUNT_SCALE,
          PENTHOUSE_MOUNT_POS[2] + lx * PENTHOUSE_MOUNT_SCALE
        );
      }
      projected.project(camera);

      const inFront = projected.z >= -1 && projected.z <= 1;
      const inBounds = Math.abs(projected.x) <= 0.94 && Math.abs(projected.y) <= 0.88;

      if (!inFront || !inBounds) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
        el.tabIndex = -1;
        continue;
      }

      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      pinCoordsRef.current[stop.id] = { x, y, w: width, h: height };
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = '1';
      el.style.visibility = 'visible';
      el.style.pointerEvents = 'auto';
      el.tabIndex = 0;
    }
  });

  return null;
};

const RendererToneSync: React.FC<{ useComposer: boolean }> = ({ useComposer }) => {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMapping = useComposer ? THREE.NoToneMapping : THREE.AgXToneMapping;
  }, [gl, useComposer]);
  return null;
};

export const TowerShowcaseScene: React.FC<TowerShowcaseSceneProps> = ({
  config,
  lang,
  mode,
  activeRoomIdx,
  hoveredRoomIdx,
  cameraNonce,
  zoomRequest,
  lightingMode,
  reducedMotion,
  paused,
  isCompact,
  crownHovered,
  crownPinLabel,
  onCrownHover,
  onCrownClick,
  onSelectRoom,
  onHoverRoom,
  onAzimuthUpdate,
  onUserInteract,
  onSceneLoaded,
  onWebGLFailure,
}) => {
  const timeOfDay: TimeOfDay = lightingMode === 'sunset' ? 'golden' : 'day';
  const [atmosphere] = useState(() => createAtmosphere(timeOfDay));
  const [coreReady, setCoreReady] = useState(false);
  const [loadStage, setLoadStage] = useState(0);
  const [penthouseReady, setPenthouseReady] = useState(false);
  const [penthouseRequested, setPenthouseRequested] = useState(mode === 'cutaway');
  const lighting = LIGHTING_PRESETS[timeOfDay];
  const modelUrl = useMemo(() => withBase(config.modelUrl), [config.modelUrl]);
  const enableShadows = !isCompact;
  const useComposer = !isCompact;
  const roofOpen = mode === 'cutaway';
  const showHotspots = roofOpen && penthouseReady;
  const modelProps = { timeOfDay, atmosphere };

  useEffect(() => {
    if (roofOpen) setPenthouseRequested(true);
  }, [roofOpen]);

  // Idle-stage surrounding city layers after the 6.7 MB core commits.
  // Mobile skips heavy meshopt fabric & city-landmarks to stay lightweight and prevent WebGL OOM.
  useEffect(() => {
    if (!coreReady) return;
    const maxStage = isCompact ? 1 : 2;
    if (loadStage >= maxStage) return;
    let idleId: number | undefined;
    const advance = () => setLoadStage((s) => Math.min(maxStage, s + 1));
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) {
        idleId = window.requestIdleCallback(advance, { timeout: 120 });
      } else {
        advance();
      }
    }, loadStage === 0 ? 160 : 320);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
    };
  }, [coreReady, loadStage, isCompact]);

  const handleCoreLoaded = useCallback(() => {
    setCoreReady(true);
    onSceneLoaded?.();
  }, [onSceneLoaded]);

  const handlePenthouseReady = useCallback(() => {
    setPenthouseReady(true);
  }, []);

  const mountPenthouse = penthouseRequested || (!isCompact && loadStage >= 1);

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

  const defaultFeaturedStopIdx = numberedStops[1]?.stopIdx ?? numberedStops[0]?.stopIdx ?? 0;
  const [featuredPinIdx, setFeaturedPinIdx] = useState<number>(defaultFeaturedStopIdx);
  const penthouseGroupRef = useRef<THREE.Group | null>(null);
  const crownPinRef = useRef<HTMLButtonElement | null>(null);
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pinCoordsRef = useRef<Record<string, { x: number; y: number; w: number; h: number }>>({});
  const failureRef = useRef(onWebGLFailure);
  failureRef.current = onWebGLFailure;
  const unmountingRef = useRef(false);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const contextLostRef = useRef<((e: Event) => void) | null>(null);
  const contextRestoredRef = useRef<(() => void) | null>(null);
  const contextLossTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (hoveredRoomIdx !== null) setFeaturedPinIdx(hoveredRoomIdx);
    else if (activeRoomIdx !== null) setFeaturedPinIdx(activeRoomIdx);
  }, [hoveredRoomIdx, activeRoomIdx]);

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

  const emitHover = (stopId: string, stopIdx: number, badge: string) => {
    const pos = pinCoordsRef.current[stopId];
    if (!pos) return;
    onHoverRoom({
      stopIdx,
      badge,
      x: pos.x,
      y: pos.y,
      containerW: pos.w,
      containerH: pos.h,
    });
  };

  return (
    <>
      <Canvas
        frameloop={paused ? 'demand' : 'always'}
        shadows={enableShadows ? { type: THREE.PCFShadowMap, autoUpdate: false } : false}
        dpr={isCompact ? [1, 1.25] : [1, 1.4]}
        camera={{
          position: TOWER_REVEAL_START,
          fov: 40,
          near: 0.25,
          far: 12000,
        }}
        gl={{
          antialias: isCompact,
          powerPreference: 'high-performance',
          toneMapping: useComposer ? THREE.NoToneMapping : THREE.AgXToneMapping,
          toneMappingExposure: lighting.exposure,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.style.touchAction = 'pan-y';
          if (dom.parentElement) dom.parentElement.style.touchAction = 'pan-y';
          canvasElRef.current = dom;
          const onLost = (event: Event) => {
            event.preventDefault();
            if (unmountingRef.current) return;
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
            }
            // Allow transient mobile Safari tab-switch context restoration before switching to fallback.
            contextLossTimerRef.current = window.setTimeout(() => {
              contextLossTimerRef.current = null;
              if (!unmountingRef.current) {
                failureRef.current();
              }
            }, 1800);
          };
          const onRestored = () => {
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
              contextLossTimerRef.current = null;
            }
          };
          contextLostRef.current = onLost;
          contextRestoredRef.current = onRestored;
          dom.addEventListener('webglcontextlost', onLost, false);
          dom.addEventListener('webglcontextrestored', onRestored, false);
        }}
        className="showcase-canvas"
      >
        <RendererToneSync useComposer={useComposer} />
        <LightingRig timeOfDay={timeOfDay} atmosphere={atmosphere} />

        {/* Stage 0 core (~6.7 MB): real Sierra Madre terrain, Arboleda roads/parks, and real hero towers */}
        <Suspense fallback={null}>
          <CityGround {...modelProps} />
          <DistrictModel url="models/tower-arbol.glb" {...modelProps} castShadow={enableShadows} />
          <DistrictModel url="models/tower-dahlia.glb" {...modelProps} castShadow={enableShadows} />
          <DistrictModel url="models/tower-punto-central.glb" {...modelProps} castShadow={enableShadows} />
          <CoreReadyBeacon onLoaded={handleCoreLoaded} />
        </Suspense>

        {/* Stage 1 (idle-staged after core, ~3.6 MB): Arboleda/Campestre corridor, skyline silhouettes & real trees */}
        {loadStage >= 1 && (
          <>
            <OptionalLayer>
              <DistrictModel url="models/modern-corridor-2026.glb" {...modelProps} castShadow={enableShadows} />
            </OptionalLayer>
            <OptionalLayer>
              <DistrictModel url="models/corridor-landmarks-2026.glb" {...modelProps} castShadow={enableShadows} />
            </OptionalLayer>
            <OptionalLayer>
              <DistrictModel
                url="models/skyline-2026-perimeter.glb"
                excludeNodes={SUPERSEDED_PERIMETER_NODES}
                {...modelProps}
                castShadow={enableShadows}
              />
            </OptionalLayer>
            <OptionalLayer>
              <InstancedTrees3D url={withBase('models/gta-trees-2026.json')} timeOfDay={timeOfDay} />
            </OptionalLayer>
          </>
        )}

        {/* Stage 2 (desktop-only idle stage): dense San Pedro neighborhood fabric & extended landmarks */}
        {!isCompact && loadStage >= 2 && (
          <>
            <OptionalLayer>
              <DistrictModel
                url="models/city-landmarks-2026.glb"
                excludeNodes={CITY_LANDMARK_EXCLUSIONS}
                {...modelProps}
                castShadow={enableShadows}
              />
            </OptionalLayer>
            <OptionalLayer>
              <DistrictModel url="models/gta-fabric-central-2026.glb" {...modelProps} castShadow={false} />
            </OptionalLayer>
          </>
        )}

        {/* Interactive crown hover/click proxy right on top of real Torre Árbol */}
        <CrownInteractiveProxy
          visible={mode === 'tower'}
          crownHovered={crownHovered}
          onCrownHover={onCrownHover}
          onCrownClick={onCrownClick}
        />

        {/* Conceptual 687 m² penthouse cutaway mounted directly atop real Torre Árbol's crown */}
        {mountPenthouse && (
          <OptionalLayer>
            <PerchedPenthouseCutaway
              modelUrl={modelUrl}
              roofOpen={roofOpen}
              enableShadows={enableShadows}
              reducedMotion={reducedMotion}
              penthouseGroupRef={penthouseGroupRef}
              onReady={handlePenthouseReady}
            />
          </OptionalLayer>
        )}

        <ShowcaseCameraRig
          coreReady={coreReady}
          mode={mode}
          cameraNonce={cameraNonce}
          zoomRequest={zoomRequest}
          reducedMotion={reducedMotion}
          isCompact={isCompact}
          onAzimuthUpdate={onAzimuthUpdate}
          onUserInteract={onUserInteract}
        />

        <NumberedHotspotProjector
          stops={config.stops}
          penthouseGroupRef={penthouseGroupRef}
          pinRefs={pinRefs}
          pinCoordsRef={pinCoordsRef}
          enabled={showHotspots}
        />

        <CrownPinProjector
          pinRef={crownPinRef}
          enabled={mode === 'tower' && coreReady && !isCompact}
        />

        {useComposer && (
          <EffectComposer multisampling={0}>
            <N8AO
              ref={configureSceneDepth}
              halfRes
              aoRadius={4.0}
              distanceFalloff={1.3}
              intensity={1.55}
              aoSamples={6}
              denoiseSamples={4}
              color="#181f2c"
            />
            <Bloom
              intensity={lighting.bloomIntensity}
              luminanceThreshold={1.05}
              luminanceSmoothing={0.12}
              mipmapBlur
            />
            <HueSaturation saturation={0.11} />
            <ToneMapping mode={ToneMappingMode.AGX} />
            <Vignette eskil={false} offset={0.23} darkness={0.15} />
            <SMAA />
          </EffectComposer>
        )}
      </Canvas>

      {/* Projected 3D Penthouse Floor Selector Pin beside Torre Árbol's crown (exterior mode, desktop) */}
      {mode === 'tower' && coreReady && !isCompact && (
        <div className="showcase-hotspots-layer">
          <button
            ref={crownPinRef}
            type="button"
            className="showcase-crown-pin"
            data-hovered={crownHovered}
            style={{ opacity: 0, visibility: 'hidden', pointerEvents: 'none' }}
            onPointerEnter={() => onCrownHover(true)}
            onPointerLeave={() => onCrownHover(false)}
            onFocus={() => onCrownHover(true)}
            onBlur={() => onCrownHover(false)}
            onClick={(event) => {
              event.stopPropagation();
              onCrownClick();
            }}
          >
            <span className="showcase-crown-pin-dot" aria-hidden="true" />
            <span>{crownPinLabel}</span>
            <span className="showcase-crown-pin-arrow" aria-hidden="true">→</span>
          </button>
        </div>
      )}

      {/* Minimal circular numbered 01–07 architectural pins over perched Penthouse Cutaway */}
      {showHotspots && (
        <div className="showcase-hotspots-layer">
          {numberedStops.map(({ stop, stopIdx, badge }) => {
            const isActive = activeRoomIdx === stopIdx;
            const isHovered = hoveredRoomIdx === stopIdx;
            const isFeatured = featuredPinIdx === stopIdx;
            const showPulse = !reducedMotion && (isFeatured || isActive || isHovered);
            return (
              <button
                key={stop.id}
                ref={(el) => {
                  pinRefs.current[stop.id] = el;
                }}
                type="button"
                className="showcase-circle-pin"
                data-pin={badge}
                data-room-badge={badge}
                data-active={isActive}
                aria-label={`${badge} · ${stop.label[lang]}`}
                style={{ opacity: 0, visibility: 'hidden', pointerEvents: 'none' }}
                onPointerEnter={() => emitHover(stop.id, stopIdx, badge)}
                onPointerLeave={() => onHoverRoom(null)}
                onFocus={() => emitHover(stop.id, stopIdx, badge)}
                onBlur={() => onHoverRoom(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectRoom(stopIdx);
                }}
              >
                {showPulse && (
                  <>
                    <span className="showcase-pin-ring" aria-hidden="true" />
                    <span className="showcase-pin-ring showcase-pin-ring-b" aria-hidden="true" />
                  </>
                )}
                <span className="showcase-pin-core">{badge}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};
