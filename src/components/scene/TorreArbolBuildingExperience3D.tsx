import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Language } from '../../data/listings';
import { landingT } from '../../data/i18n';
import {
  ARBOL_WORLD_X,
  ARBOL_WORLD_Z,
  MapBuildingShowcaseState,
  SHOWCASE_ROOMS,
  ShowcaseFloorBand,
  TOWER_FLOOR_BANDS,
} from '../../data/omnyaShowcase';
import {
  getTour3DForListing,
  releaseTour3DAsset,
  retainTour3DAsset,
} from '../../data/penthouseTour3d';

// Penthouse GLB plinth spans local y = -0.54..-0.05; at scale 0.31, y = 27.38 seats its bottom
// at 27.213 flush inside the literal tower-arbol.glb parapet (y = 27.22).
const PENTHOUSE_MOUNT_POS: [number, number, number] = [ARBOL_WORLD_X, 27.38, ARBOL_WORLD_Z];
const PENTHOUSE_MOUNT_ROT: [number, number, number] = [0, -Math.PI / 2, 0];
const PENTHOUSE_MOUNT_SCALE = 0.31;

// 3D wrap-around glowing architectural floor bands mapped 1:1 to TOWER_FLOOR_BANDS
// Hugging the literal tower-arbol.glb facade in world coordinates
interface FloorBand3DGeom {
  id: string;
  centerY: number;
  height: number;
  width: number;
  depth: number;
}

const FLOOR_BANDS_3D: FloorBand3DGeom[] = [
  { id: 'ph-36', centerY: 26.02, height: 2.34, width: 6.66, depth: 8.66 },
  { id: 'sky-30', centerY: 22.95, height: 3.10, width: 6.58, depth: 8.58 },
  { id: 'sky-24', centerY: 19.55, height: 3.15, width: 6.58, depth: 8.58 },
  { id: 'mid-18', centerY: 16.15, height: 3.15, width: 6.58, depth: 8.58 },
  { id: 'mid-12', centerY: 12.75, height: 3.15, width: 6.58, depth: 8.58 },
  { id: 'low-06', centerY: 9.35, height: 3.15, width: 6.58, depth: 8.58 },
  { id: 'podio-01', centerY: 4.55, height: 3.90, width: 11.10, depth: 14.65 },
];

// Local 3D coordinates inside torre-arbol-penthouse-3d.glb for all 7 SHOWCASE_ROOMS pins
const ROOM_LOCAL_POSITIONS: Record<string, [number, number, number]> = {
  vestibulo: [0.0, 2.05, -6.4],
  cocina: [-1.15, 1.85, -1.45],
  sala: [5.0, 1.85, 2.15],
  terraza: [5.4, 2.0, 6.7],
  recamara: [-9.8, 1.85, 2.95],
  bano: [-11.9, 1.85, -3.35],
  amenidades: [0.6, 2.0, 6.4],
};

const assetUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

interface ClonedRoofMaterial {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
}

interface FloorBandMeshProps {
  geom: FloorBand3DGeom;
  band: ShowcaseFloorBand;
  isLit: boolean;
  isFeaturedIdle: boolean;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onActivate: (band: ShowcaseFloorBand) => void;
}

const FloorBand3D: React.FC<FloorBandMeshProps> = ({
  geom,
  band,
  isLit,
  isFeaturedIdle,
  reducedMotion,
  onHover,
  onActivate,
}) => {
  const glowMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rimTopMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rimBotMatRef = useRef<THREE.MeshBasicMaterial | null>(null);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.2);
    const targetGlow = isLit ? (isFeaturedIdle ? 0.17 + pulse * 0.12 : 0.34) : 0.0;
    const targetRim = isLit ? (isFeaturedIdle ? 0.55 + pulse * 0.25 : 0.92) : 0.0;
    const k = reducedMotion ? 1 : 1 - Math.exp(-10 * dt);

    if (glowMatRef.current) {
      glowMatRef.current.opacity += (targetGlow - glowMatRef.current.opacity) * k;
    }
    if (rimTopMatRef.current) {
      rimTopMatRef.current.opacity += (targetRim - rimTopMatRef.current.opacity) * k;
    }
    if (rimBotMatRef.current) {
      rimBotMatRef.current.opacity += (targetRim - rimBotMatRef.current.opacity) * k;
    }
  });

  const rimW = geom.width + 0.14;
  const rimD = geom.depth + 0.14;
  const halfH = geom.height * 0.5;

  return (
    <group position={[ARBOL_WORLD_X, geom.centerY, ARBOL_WORLD_Z]}>
      {/* Interactive floor facade wrap (hoverable & clickable directly on the literal 3D tower) */}
      <mesh
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(band.id);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(null);
          document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 4) onActivate(band);
        }}
      >
        <boxGeometry args={[geom.width, geom.height, geom.depth]} />
        <meshBasicMaterial
          ref={glowMatRef}
          color="#F7E7CE"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Crisp champagne top & bottom architectural slab rims */}
      <mesh position={[0, halfH - 0.04, 0]} raycast={() => null}>
        <boxGeometry args={[rimW, 0.09, rimD]} />
        <meshBasicMaterial
          ref={rimTopMatRef}
          color="#FFF6E5"
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, -halfH + 0.04, 0]} raycast={() => null}>
        <boxGeometry args={[rimW, 0.09, rimD]} />
        <meshBasicMaterial
          ref={rimBotMatRef}
          color="#E6D9C6"
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

interface PerchedPenthouseOnTowerProps {
  modelUrl: string;
  roofOpen: boolean;
  showPins: boolean;
  lang: Language;
  activeRoomId: string | null;
  hoveredRoomId: string | null;
  reducedMotion: boolean;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoom: (roomId: string) => void;
}

const PerchedPenthouseOnTower: React.FC<PerchedPenthouseOnTowerProps> = ({
  modelUrl,
  roofOpen,
  showPins,
  lang,
  activeRoomId,
  hoveredRoomId,
  reducedMotion,
  onHoverRoom,
  onSelectRoom,
}) => {
  const gltf = useGLTF(modelUrl);
  const { gl, invalidate } = useThree();
  const copy = landingT(lang);

  const penthouseGroupRef = useRef<THREE.Group | null>(null);
  const roofGroupRef = useRef<THREE.Object3D | null>(null);
  const roofMatsRef = useRef<ClonedRoofMaterial[]>([]);
  const interiorLightRef = useRef<THREE.PointLight | null>(null);
  const roofProgressRef = useRef(0);
  const lastVisibleRef = useRef(false);

  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);

  // Ref-counted shared GLTF ownership with full texture disposal so ListingDrawer and Map cutaway never leak GPU memory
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

  // Clone roof materials once for smooth opacity fade during physical roof lift
  useEffect(() => {
    const clonedRoofMats: ClonedRoofMaterial[] = [];
    const roofObj = scene.getObjectByName('RoofCutawayGroup') ?? null;
    roofGroupRef.current = roofObj;

    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const parentName = obj.parent?.name ?? '';
      const isGlass = obj.name.includes('Glazing') || parentName.includes('Glazing');
      const isHorizon = obj.name.includes('Horizon') || parentName.includes('Horizon');
      obj.castShadow = !isGlass && !isHorizon;
      obj.receiveShadow = !isHorizon;
    });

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
    gl.shadowMap.needsUpdate = true;

    return () => {
      for (const item of clonedRoofMats) {
        item.material.dispose();
      }
      roofMatsRef.current = [];
      roofGroupRef.current = null;
    };
  }, [scene, gl]);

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
    if (interiorLightRef.current) {
      interiorLightRef.current.intensity = shouldShow ? eased * 14 : 0;
    }
    if (!shouldShow) return;

    // Physically lift the penthouse roof straight off the top of Torre Árbol into the San Pedro sky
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
      <pointLight
        ref={interiorLightRef}
        position={[1.5, 4.8, 1.2]}
        intensity={0}
        distance={14}
        decay={2}
        color="#FFF2DC"
      />

      {/* Real 3D world-space 01–07 circular sonar room pins anchored inside the literal penthouse rooms */}
      {showPins &&
        SHOWCASE_ROOMS.map((room, idx) => {
          const localPos = ROOM_LOCAL_POSITIONS[room.id] ?? [0, 2.0, 0];
          const isHovered = hoveredRoomId === room.id;
          const isFeatured = hoveredRoomId ? isHovered : idx === 1;
          return (
            <Html
              key={room.id}
              position={localPos}
              center
              zIndexRange={[24, 10]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="map-3d-pin-anchor">
                <button
                  type="button"
                  className="showcase-circle-pin map-3d-room-pin"
                  data-room-badge={room.badge}
                  data-active={activeRoomId === room.id || isHovered}
                  aria-label={`${room.badge} · ${room.label[lang]}`}
                  onPointerEnter={() => onHoverRoom(room.id)}
                  onPointerLeave={() => onHoverRoom(null)}
                  onFocus={() => onHoverRoom(room.id)}
                  onBlur={() => onHoverRoom(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRoom(room.id);
                  }}
                >
                  {!reducedMotion && isFeatured && (
                    <>
                      <span className="showcase-pin-ring" aria-hidden="true" />
                      <span className="showcase-pin-ring showcase-pin-ring-b" aria-hidden="true" />
                    </>
                  )}
                  <span className="showcase-pin-core">{room.badge}</span>
                </button>
                {isHovered && (
                  <div className="map-3d-pin-tooltip" role="presentation">
                    <img src={assetUrl(room.photoUrl)} alt="" loading="eager" />
                    <div>
                      <strong>
                        {room.badge} · {room.shortLabel[lang]}
                      </strong>
                      <span>
                        {room.videoUrl
                          ? lang === 'es'
                            ? 'Clic · recorrido'
                            : 'Click · tour'
                          : copy.showcaseClickToOpen}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </Html>
          );
        })}
    </group>
  );
};

export interface TorreArbolBuildingExperience3DProps {
  showcase: MapBuildingShowcaseState;
  lang: Language;
  hoveredFloorId: string | null;
  activeRoomId: string | null;
  hoveredRoomId: string | null;
  reducedMotion: boolean;
  onHoverFloor: (id: string | null) => void;
  onActivateFloor: (band: ShowcaseFloorBand) => void;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoom: (roomId: string) => void;
}

export const TorreArbolBuildingExperience3D: React.FC<TorreArbolBuildingExperience3DProps> = ({
  showcase,
  lang,
  hoveredFloorId,
  activeRoomId,
  hoveredRoomId,
  reducedMotion,
  onHoverFloor,
  onActivateFloor,
  onHoverRoom,
  onSelectRoom,
}) => {
  const tourConfig = useMemo(() => getTour3DForListing('torre-arbol-penthouse'), []);
  const modelUrl = tourConfig ? assetUrl(tourConfig.modelUrl) : null;

  const isTowerMode = showcase.mode === 'tower';
  const isCutawayMode = showcase.mode === 'cutaway';
  const roofOpen = isCutawayMode && showcase.roofLifted;
  const showPins = roofOpen && activeRoomId === null;

  useEffect(() => {
    if (!isTowerMode) {
      document.body.style.cursor = 'auto';
    }
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [isTowerMode]);

  return (
    <group name="torre-arbol-live-experience">
      {/* 7 Interactive 3D Glowing Floor Bands right on the literal tower-arbol.glb facade */}
      {isTowerMode &&
        FLOOR_BANDS_3D.map((geom) => {
          const band = TOWER_FLOOR_BANDS.find((b) => b.id === geom.id);
          if (!band) return null;
          const isFeaturedIdle = !hoveredFloorId && Boolean(band.featured);
          const isLit = hoveredFloorId === band.id || isFeaturedIdle;
          return (
            <FloorBand3D
              key={geom.id}
              geom={geom}
              band={band}
              isLit={isLit}
              isFeaturedIdle={isFeaturedIdle}
              reducedMotion={reducedMotion}
              onHover={onHoverFloor}
              onActivate={onActivateFloor}
            />
          );
        })}

      {/* Literal 3D Furnished Penthouse Apartment + Physically Lifting Roof perched flush on Torre Árbol's crown */}
      {modelUrl && (
        <Suspense fallback={null}>
          <PerchedPenthouseOnTower
            modelUrl={modelUrl}
            roofOpen={roofOpen}
            showPins={showPins}
            lang={lang}
            activeRoomId={activeRoomId}
            hoveredRoomId={hoveredRoomId}
            reducedMotion={reducedMotion}
            onHoverRoom={onHoverRoom}
            onSelectRoom={onSelectRoom}
          />
        </Suspense>
      )}
    </group>
  );
};
