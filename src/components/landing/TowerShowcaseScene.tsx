import React, { ComponentRef, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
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

// Harmonized strictly to Caty's brand palette (#1F2A44, #F7F3EC, #E6D9C6, #2E2A27, #A88B5C).
// Golden-hour afternoon sun over San Pedro & Sierra Madre — zero harsh orange, zero black+gold.
const SHOWCASE_LIGHTING: Record<
  ShowcaseLightingMode,
  {
    zenith: string;
    midSky: string;
    horizon: string;
    sunGlow: string;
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
    envIntensity: number;
    exposure: number;
  }
> = {
  sunset: {
    zenith: '#4E6B8A',
    midSky: '#98B0C6',
    horizon: '#EAE0D2',
    sunGlow: '#F7EFE2',
    fog: '#DFD7CA',
    sunColor: '#F7E7CE',
    sunIntensity: 3.15,
    sunPos: [-65, 42, 72],
    fillColor: '#A9C0DA',
    fillIntensity: 0.92,
    hemiSky: '#D5E1EC',
    hemiGround: '#5B5349',
    hemiIntensity: 1.02,
    interiorGlow: 2.6,
    envIntensity: 0.85,
    exposure: 1.04,
  },
  day: {
    zenith: '#5D84AD',
    midSky: '#AEC8DF',
    horizon: '#EFF2F5',
    sunGlow: '#FAF8F3',
    fog: '#DCE6EE',
    sunColor: '#FFFBF4',
    sunIntensity: 3.35,
    sunPos: [55, 76, 60],
    fillColor: '#CBE0F2',
    fillIntensity: 0.98,
    hemiSky: '#F0F6FB',
    hemiGround: '#7B746A',
    hemiIntensity: 1.15,
    interiorGlow: 1.0,
    envIntensity: 0.95,
    exposure: 1.0,
  },
};

const TOWER_REVEAL_START: [number, number, number] = [44, 18, 126];
const TOWER_REVEAL_TARGET: [number, number, number] = [-6, -16, 0];

const SKY_VERTEX_SHADER = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAGMENT_SHADER = `
uniform vec3 uZenith;
uniform vec3 uMidSky;
uniform vec3 uHorizon;
uniform vec3 uSunGlow;
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vWorldPos;

void main() {
  vec3 dir = normalize(vWorldPos);
  float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  // Horizon sits near dir.y = -0.04 so lower valley mist blends cleanly with fog
  float elev = clamp((dir.y + 0.06) / 0.72, 0.0, 1.0);
  vec3 col = mix(uHorizon, uMidSky, smoothstep(0.0, 0.42, elev));
  col = mix(col, uZenith, smoothstep(0.36, 1.0, elev));

  // Soft low-frequency horizon cloud wisps
  float az = atan(dir.z, dir.x);
  float wisp1 = sin(az * 4.0 + uTime * 0.04) * cos(dir.y * 18.0 + 0.8);
  float wisp2 = sin(az * 7.0 - uTime * 0.025 + 1.9) * sin(dir.y * 26.0);
  float cloudMask = smoothstep(0.02, 0.16, dir.y) * (1.0 - smoothstep(0.22, 0.56, dir.y));
  float clouds = clamp((wisp1 * 0.5 + wisp2 * 0.5) * 0.5 + 0.5, 0.0, 1.0) * cloudMask;
  col = mix(col, uSunGlow, clouds * 0.22);

  // Restrained sun atmospheric scattering glow
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunGlow * pow(sunAmt, 10.0) * 0.22;
  col += uSunGlow * pow(sunAmt, 64.0) * 0.24;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const AtmosphericSkyDome: React.FC<{
  lightingMode: ShowcaseLightingMode;
  reducedMotion: boolean;
}> = ({ lightingMode, reducedMotion }) => {
  const theme = SHOWCASE_LIGHTING[lightingMode];
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uZenith: { value: new THREE.Color(theme.zenith) },
      uMidSky: { value: new THREE.Color(theme.midSky) },
      uHorizon: { value: new THREE.Color(theme.horizon) },
      uSunGlow: { value: new THREE.Color(theme.sunGlow) },
      uSunDir: { value: new THREE.Vector3(...theme.sunPos).normalize() },
      uTime: { value: 0 },
    }),
    []
  );

  useEffect(() => {
    uniforms.uZenith.value.set(theme.zenith);
    uniforms.uMidSky.value.set(theme.midSky);
    uniforms.uHorizon.value.set(theme.horizon);
    uniforms.uSunGlow.value.set(theme.sunGlow);
    uniforms.uSunDir.value.set(...theme.sunPos).normalize();
  }, [theme, uniforms]);

  useFrame((_, delta) => {
    if (!reducedMotion && matRef.current) {
      matRef.current.uniforms.uTime.value += Math.min(delta, 0.05);
    }
  });

  return (
    <mesh scale={[380, 380, 380]} frustumCulled={false}>
      <sphereGeometry args={[1, 32, 20]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={SKY_VERTEX_SHADER}
        fragmentShader={SKY_FRAGMENT_SHADER}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
};

interface ClonedRoofMaterial {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
}

interface TowerModelProps {
  modelUrl: string;
  mode: ShowcaseMode;
  roofOpen: boolean;
  crownHovered: boolean;
  enableShadows: boolean;
  reducedMotion: boolean;
  onCrownHover: (hovered: boolean) => void;
  onCrownClick: () => void;
  onLoaded?: () => void;
}

const TowerCutawayModel: React.FC<TowerModelProps> = ({
  modelUrl,
  mode,
  roofOpen,
  crownHovered,
  enableShadows,
  reducedMotion,
  onCrownHover,
  onCrownClick,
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
    onLoaded?.();

    return () => {
      for (const item of clonedRoofMats) {
        item.material.dispose();
      }
      roofMatsRef.current = [];
      roofGroupRef.current = null;
    };
  }, [scene, onLoaded]);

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
        // Coordinated ~1.15s roof-lift cadence
        const step = 1 - Math.exp(-3.1 * dt);
        roofProgressRef.current += diff * step;
      } else {
        roofProgressRef.current = target;
      }
    }

    const p = THREE.MathUtils.clamp(roofProgressRef.current, 0, 1);
    const eased = p * p * (3 - 2 * p);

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
    <group>
      <primitive object={scene} />

      {/* Interactive Penthouse Crown Hover Proxy & Subtle Champagne Rim Glow (exterior mode) */}
      {mode === 'tower' && (
        <group position={[0, 1.85, 0]}>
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
            <boxGeometry args={[26.6, 5.2, 18.6]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>

          {crownHovered && (
            <mesh>
              <boxGeometry args={[26.8, 5.1, 18.8]} />
              <meshBasicMaterial
                color="#E6D9C6"
                transparent
                opacity={0.14}
                depthWrite={false}
              />
            </mesh>
          )}
        </group>
      )}
    </group>
  );
};

interface ShowcaseCameraRigProps {
  mode: ShowcaseMode;
  cameraNonce: number;
  zoomRequest: ShowcaseZoomRequest | null;
  reducedMotion: boolean;
  isCompact: boolean;
  onAzimuthUpdate?: (deg: number) => void;
  onUserInteract: () => void;
}

const ShowcaseCameraRig: React.FC<ShowcaseCameraRigProps> = ({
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
  const desiredPos = useRef(new THREE.Vector3(38, -20, 114));
  const desiredTarget = useRef(new THREE.Vector3(-8, -36, 0));
  const isAnimating = useRef(!reducedMotion);
  const userHasOrbited = useRef(false);
  const hasMounted = useRef(false);
  const lastZoomSeq = useRef(0);
  const lastReportedDeg = useRef<number>(-1);
  const initialAzimuthRef = useRef<number | null>(null);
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

  const computeTargetPose = (
    nextMode: ShowcaseMode,
    compact: boolean
  ): { pos: [number, number, number]; target: [number, number, number] } => {
    if (nextMode === 'cutaway') {
      // Commanding ~58° overhead architectural dollhouse angle filling the viewport
      return compact
        ? { pos: [17.5, 27.5, 24.0], target: [-0.8, 0.4, 0.4] }
        : { pos: [13.0, 22.8, 18.8], target: [-0.8, 0.4, 0.4] };
    }
    // Tall architectural full-bleed exterior framing: tower offset slightly right on desktop
    // with generous sky breathing room above crown & full stepped Arboleda arrival podium below.
    return compact
      ? { pos: [36, -18, 146], target: [0, -37, 0] }
      : { pos: [42, -16, 134], target: [-10, -35, 0] };
  };

  // Atmospheric cloud-descent reveal on first mount.
  useEffect(() => {
    if (hasMounted.current) return;
    hasMounted.current = true;
    const pose = computeTargetPose(mode, isCompact);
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
  }, [camera, mode, isCompact, reducedMotion, invalidate]);

  // Choreographed smooth transition when switching between Tower and Cutaway or resetting angle.
  useEffect(() => {
    const pose = computeTargetPose(mode, isCompact);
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
  }, [mode, cameraNonce, isCompact, reducedMotion, camera, invalidate]);

  // Explicit +/- button zoom (keeps mouse wheel free for page scrolling).
  useEffect(() => {
    if (!zoomRequest || zoomRequest.seq === lastZoomSeq.current) return;
    lastZoomSeq.current = zoomRequest.seq;
    const controls = controlsRef.current;
    if (!controls) return;
    const minDist = mode === 'cutaway' ? 14 : 62;
    const maxDist = mode === 'cutaway' ? 48 : 165;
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
  }, [zoomRequest, mode, reducedMotion, camera, offsetVec, invalidate]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(rawDelta, 0.05);

    if (isAnimating.current) {
      const alpha = 1 - Math.exp(-3.4 * dt);
      camera.position.lerp(desiredPos.current, alpha);
      controls.target.lerp(desiredTarget.current, alpha);

      if (
        camera.position.distanceTo(desiredPos.current) < 0.06 &&
        controls.target.distanceTo(desiredTarget.current) < 0.06
      ) {
        camera.position.copy(desiredPos.current);
        controls.target.copy(desiredTarget.current);
        isAnimating.current = false;
      }
      controls.update();
    } else if (mode === 'tower' && !userHasOrbited.current && !reducedMotion) {
      // Gentle architectural showroom orbit until user drags
      const angle = 0.065 * dt;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const dx = camera.position.x - controls.target.x;
      const dz = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + dx * cos - dz * sin;
      camera.position.z = controls.target.z + dx * sin + dz * cos;
      controls.update();
    }

    // Live integer azimuth telemetry for the 360° pill (zero per-frame React churn)
    if (onAzimuthUpdate) {
      const az = controls.getAzimuthalAngle();
      if (initialAzimuthRef.current === null) {
        initialAzimuthRef.current = az;
      }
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
      minDistance={12}
      maxDistance={172}
      minPolarAngle={0.22}
      maxPolarAngle={mode === 'tower' ? Math.PI * 0.505 : Math.PI * 0.44}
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
  pinCoordsRef: React.MutableRefObject<Record<string, { x: number; y: number; w: number; h: number }>>;
  enabled: boolean;
}

const NumberedHotspotProjector: React.FC<NumberedHotspotProjectorProps> = ({
  stops,
  pinRefs,
  pinCoordsRef,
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

const RendererToneSync: React.FC<{ exposure: number; useComposer: boolean }> = ({
  exposure,
  useComposer,
}) => {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMapping = useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = exposure;
  }, [gl, exposure, useComposer]);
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
  onCrownHover,
  onCrownClick,
  onSelectRoom,
  onHoverRoom,
  onAzimuthUpdate,
  onUserInteract,
  onSceneLoaded,
  onWebGLFailure,
}) => {
  const modelUrl = useMemo(() => withBase(config.modelUrl), [config.modelUrl]);
  const theme = SHOWCASE_LIGHTING[lightingMode];
  const enableShadows = !isCompact;
  const useComposer = !isCompact;
  const roofOpen = mode === 'cutaway';
  const showHotspots = roofOpen;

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
        shadows={enableShadows}
        dpr={isCompact ? [1, 1.25] : [1, 1.5]}
        camera={{
          position: TOWER_REVEAL_START,
          fov: 40,
          near: 0.4,
          far: 520,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping,
          toneMappingExposure: theme.exposure,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.style.touchAction = 'pan-y';
          const onLost = (event: Event) => {
            event.preventDefault();
            if (unmountingRef.current) return;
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
        <fog attach="fog" args={[theme.fog, 118, 355]} />
        <RendererToneSync exposure={theme.exposure} useComposer={useComposer} />

        <AtmosphericSkyDome lightingMode={lightingMode} reducedMotion={reducedMotion} />

        {/* Procedural studio/skybox PMREM environment so glass, water & stone catch real sky reflections */}
        <Environment resolution={128} frames={1} environmentIntensity={theme.envIntensity}>
          <Lightformer
            form="ring"
            intensity={1.7}
            color="#F7EFE2"
            position={[-40, 38, 45]}
            scale={36}
            target={[0, 0, 0]}
          />
          <Lightformer
            form="rect"
            intensity={1.25}
            color="#C5D8EA"
            position={[35, 55, -25]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[90, 90, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.6}
            color="#E6D9C6"
            position={[0, -35, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[110, 110, 1]}
          />
        </Environment>

        <hemisphereLight args={[theme.hemiSky, theme.hemiGround, theme.hemiIntensity]} />
        <directionalLight
          position={theme.sunPos}
          intensity={theme.sunIntensity}
          color={theme.sunColor}
          castShadow={enableShadows}
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-32}
          shadow-camera-right={32}
          shadow-camera-top={32}
          shadow-camera-bottom={-32}
          shadow-camera-near={12}
          shadow-camera-far={220}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[55, 36, -65]}
          intensity={theme.fillIntensity}
          color={theme.fillColor}
        />

        {/* Warm recessed penthouse illumination visible when roof lifts */}
        <pointLight
          position={[-1.2, 2.9, -1.6]}
          intensity={theme.interiorGlow}
          distance={14}
          decay={2}
          color="#F7E4C4"
        />
        <pointLight
          position={[5.2, 2.9, 1.6]}
          intensity={theme.interiorGlow * 0.92}
          distance={15}
          decay={2}
          color="#F5E1BE"
        />
        <pointLight
          position={[-9.4, 2.8, 1.4]}
          intensity={theme.interiorGlow * 0.85}
          distance={12}
          decay={2}
          color="#F5E1BE"
        />

        <ShowcaseCameraRig
          mode={mode}
          cameraNonce={cameraNonce}
          zoomRequest={zoomRequest}
          reducedMotion={reducedMotion}
          isCompact={isCompact}
          onAzimuthUpdate={onAzimuthUpdate}
          onUserInteract={onUserInteract}
        />

        <Suspense fallback={null}>
          <TowerCutawayModel
            modelUrl={modelUrl}
            mode={mode}
            roofOpen={roofOpen}
            crownHovered={crownHovered}
            enableShadows={enableShadows}
            reducedMotion={reducedMotion}
            onCrownHover={onCrownHover}
            onCrownClick={onCrownClick}
            onLoaded={onSceneLoaded}
          />
        </Suspense>

        <NumberedHotspotProjector
          stops={config.stops}
          pinRefs={pinRefs}
          pinCoordsRef={pinCoordsRef}
          enabled={showHotspots}
        />

        {useComposer && (
          <EffectComposer multisampling={4}>
            <Bloom
              mipmapBlur
              luminanceThreshold={1.08}
              luminanceSmoothing={0.28}
              intensity={0.22}
            />
            <Vignette eskil={false} offset={0.26} darkness={0.22} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          </EffectComposer>
        )}
      </Canvas>

      {/* Minimal Circular Numbered Hotspots (01–07) with Animated Concentric Sonar Rings */}
      {showHotspots && (
        <div className="showcase-hotspots-layer">
          {numberedStops.map(({ stop, stopIdx, badge }) => {
            const active = activeRoomIdx === stopIdx || hoveredRoomIdx === stopIdx;
            const pulsing = !reducedMotion && (active || featuredPinIdx === stopIdx);
            return (
              <button
                key={stop.id}
                ref={(el) => {
                  pinRefs.current[stop.id] = el;
                }}
                type="button"
                className="showcase-circle-pin"
                data-active={active}
                data-pulsing={pulsing}
                data-room-badge={badge}
                aria-pressed={activeRoomIdx === stopIdx}
                aria-label={`${badge} · ${stop.label[lang]}`}
                style={{ opacity: 0, visibility: 'hidden', pointerEvents: 'none' }}
                tabIndex={-1}
                onMouseEnter={() => emitHover(stop.id, stopIdx, badge)}
                onFocus={() => emitHover(stop.id, stopIdx, badge)}
                onMouseLeave={() => onHoverRoom(null)}
                onBlur={() => onHoverRoom(null)}
                onClick={() => onSelectRoom(stopIdx)}
              >
                {pulsing && (
                  <>
                    <span className="showcase-pin-ring showcase-pin-ring-a" aria-hidden="true" />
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

export default TowerShowcaseScene;
