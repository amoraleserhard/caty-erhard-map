import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { getListingsForTower, type Language } from '../../data/listings';
import { APARTMENTS, floorLabel, unitBand, type UnitShowcase } from '../../data/buildingShowcases';
import type { LiveRoomControls, MapBuildingShowcaseState } from '../../data/omnyaShowcase';
import { PolishedFloor } from './PolishedFloor';
import { useApartmentModel } from './useApartmentModel';

interface Props {
  showcase: MapBuildingShowcaseState;
  liveRoom: LiveRoomControls;
  lang: Language;
  hoveredFloorId: string | null;
  hoveredRoomId: string | null;
  reducedMotion: boolean;
  onHoverFloor: (id: string | null) => void;
  onActivateFloor: (listingId: string) => void;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoom: (roomId: string) => void;
}

const asset = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '');

function Floor({ unit, selected, hovered, lang, onHoverFloor, onActivateFloor, reducedMotion }: {
  unit: UnitShowcase; selected: boolean; hovered: boolean; lang: Language;
} & Pick<Props, 'onHoverFloor' | 'onActivateFloor' | 'reducedMotion'>) {
  const fill = useRef<THREE.MeshBasicMaterial>(null);
  const { y, height, id } = unitBand(unit);
  const { shaft: [w, d], center: [x, z], yaw } = unit.mount;
  const punto = unit.listing.towerId === 'punto-central';
  const rotation = punto ? yaw : 0;
  const width = w + .18, depth = d + (punto ? .92 : .18);
  const showRails = hovered || selected;
  useFrame(({ clock }) => {
    if (!fill.current) return;
    const pulse = reducedMotion ? 0 : Math.sin(2.4 * clock.elapsedTime) * .07;
    fill.current.opacity = hovered ? .60 : selected ? .44 + pulse : .12;
  });
  return <group position={[x,y,z]} rotation={[0,rotation,0]}>
    <mesh onPointerOver={event => { event.stopPropagation(); onHoverFloor(id); }}
      onPointerOut={() => onHoverFloor(null)} onClick={event => {
        event.stopPropagation();
        if (event.delta <= 4) onActivateFloor(id);
      }}>
      <boxGeometry args={[width,height,depth]} />
      <meshBasicMaterial ref={fill} color="#F5C76B" transparent depthWrite={false} />
    </mesh>
    {showRails && [-1,1].map(sign => <group key={sign} position={[0,sign * height/2,0]}>
      <mesh raycast={() => null}>
        <boxGeometry args={[width+.10,.11,depth+.10]} />
        <meshBasicMaterial color="#FFF9EC" />
      </mesh>
      <mesh position={[0, sign * .07, 0]} raycast={() => null}>
        <boxGeometry args={[width+.14,.04,depth+.14]} />
        <meshBasicMaterial color="#1F2A44" />
      </mesh>
    </group>)}
    {selected && (
      <Html position={[width * 0.56, 0, depth * 0.12]} zIndexRange={[24, 12]} style={{ pointerEvents: 'none' }}>
        <button
          type="button"
          className="live-floor-callout"
          data-floor-callout={id}
          onPointerEnter={() => onHoverFloor(id)}
          onPointerLeave={() => onHoverFloor(null)}
          onClick={event => {
            event.stopPropagation();
            onActivateFloor(id);
          }}
        >
          <span className="live-floor-callout-dot" aria-hidden="true" />
          <span className="live-floor-callout-copy">
            <small>{floorLabel(unit, lang)} · {Math.round(unit.listing.totalAreaM2)} m²</small>
            <strong>{lang === 'es' ? 'Abrir departamento 3D →' : 'Open 3D apartment →'}</strong>
          </span>
        </button>
      </Html>
    )}
  </group>;
}

function Apartment({ unit, showcase, liveRoom, lang, hoveredRoomId, onHoverRoom, onSelectRoom, reducedMotion }:
  Props & { unit: UnitShowcase }) {
  const { scene, roof, lid, lamps, night } = useApartmentModel(asset(unit.modelUrl), unit);
  const { gl } = useThree();
  const progress = useRef(0);
  const open = showcase.mode === 'cutaway' && showcase.roofLifted;
  const inside = showcase.mode === 'first-person';
  const { mount, scale, width, depth } = unit;
  const skirt = mount.roof - mount.deck;

  useLayoutEffect(() => {
    liveRoom.readyListing = unit.listing.id;
    liveRoom.onReady?.(unit.listing.id);
    gl.shadowMap.needsUpdate = true;
    return () => {
      if (liveRoom.readyListing === unit.listing.id) {
        delete liveRoom.readyListing;
        liveRoom.onReady?.('');
      }
      gl.shadowMap.needsUpdate = true;
    };
  }, [liveRoom, unit, gl]);

  useFrame(({ camera }, delta) => {
    // Wait for the eye to pass the ceiling plane before closing the roof.
    // On ascent, clear it before the camera reaches the slab.
    const pastLid = camera.position.y < unit.origin[1] + (unit.ceiling - .36) * scale;
    const wasVisible = roof.visible;
    const lastY = roof.position.y;
    if (inside) {
      roof.visible = pastLid;
      roof.position.y = 0;
      progress.current = 1;
    } else {
      const goal = open ? 1 : 0;
      const p = reducedMotion ? goal : THREE.MathUtils.damp(progress.current, goal, 4.8, Math.min(.12, delta));
      progress.current = Math.abs(p-goal)<.002 ? goal : p;
      roof.visible = progress.current < .93;
      roof.position.y = 7.8 * progress.current;
    }
    const fade = inside ? 1 : 1 - THREE.MathUtils.smoothstep(progress.current, .065, .93);
    for (const mat of lid) {
      const transparent = fade < .999;
      if (mat.transparent !== transparent) {
        mat.transparent = transparent;
        mat.needsUpdate = true;
      }
      mat.opacity = fade;
      mat.depthWrite = !transparent;
    }
    if (wasVisible !== roof.visible || (roof.visible && lastY !== roof.position.y)) gl.shadowMap.needsUpdate = true;
    night.value = THREE.MathUtils.damp(night.value, THREE.MathUtils.smoothstep(liveRoom.minutes, 917, 1275), 6, delta);
    for (const mat of lamps) mat.emissiveIntensity = (mat.name === 'Frost' ? 2.2 : 1.68) + night.value * 3;
  });

  return <group position={unit.origin} rotation={[0,mount.yaw,0]} scale={scale}>
    <mesh position={[0,-.42 - skirt/(2*scale),0]} castShadow receiveShadow>
      <boxGeometry args={[width*.949,skirt/scale+.018,depth*.949]} />
      <meshStandardMaterial color="#A88B5C" metalness={.46} roughness={.34} />
    </mesh>
    <primitive object={scene} dispose={null} />
    {inside && unit.polish.gloss > 0 && <PolishedFloor surface={unit.polish} liveRoom={liveRoom} />}
    {open && unit.rooms.map((room, i) => {
      const active = hoveredRoomId === room.id;
      return <Html key={room.id} center position={room.hotspotPosition}
        zIndexRange={[24,10]} style={{ pointerEvents: 'none' }}>
        <div className="map-3d-pin-anchor">
          <button type="button" className="showcase-circle-pin map-3d-room-pin"
            data-room-badge={room.badge} data-active={active}
            aria-label={`${room.badge} · ${room.label[lang]}`}
            onPointerEnter={() => onHoverRoom(room.id)} onPointerLeave={() => onHoverRoom(null)}
            onFocus={() => onHoverRoom(room.id)} onBlur={() => onHoverRoom(null)}
            onClick={e => { e.stopPropagation(); onSelectRoom(room.id); }}>
            {!reducedMotion && (active || (!hoveredRoomId && i === 0)) &&
              <span className="showcase-pin-ring" aria-hidden="true" />}
            <span className="showcase-pin-core">{room.badge}</span>
          </button>
          {active && <div className="map-3d-pin-tooltip" aria-hidden="true">
            <img src={asset(room.photoUrl)} alt="" />
            <div><strong>{room.shortLabel[lang]}</strong>
              <span>{lang === 'es' ? 'Entrar · 360°' : 'Enter · 360°'}</span></div>
          </div>}
        </div>
      </Html>;
    })}
  </group>;
}

export function TowerBuildingExperience3D(props: Props) {
  const { showcase, hoveredFloorId, onActivateFloor } = props;
  const unit = APARTMENTS[showcase.listingId];
  const { center: [x,z], deck, base, shaft } = unit.mount;
  const tower = showcase.mode === 'tower';
  useEffect(() => {
    if (!hoveredFloorId || !tower) return;
    document.body.style.cursor = 'pointer';
    return () => { document.body.style.cursor = ''; };
  }, [hoveredFloorId, tower]);
  return <group name={`${showcase.towerId}-live`}>
    {tower ? <>
      <mesh position={[x,(deck+base)/2,z]} rotation={[0,showcase.towerId === 'punto-central' ? unit.mount.yaw : 0,0]}
        onClick={event => {
          event.stopPropagation();
          if (event.delta <= 4) onActivateFloor(unit.listing.id);
        }}>
        <boxGeometry args={[shaft[0],deck-base,shaft[1]]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
      {getListingsForTower(showcase.towerId).map(item => <Floor key={item.id}
        unit={APARTMENTS[item.id]} selected={item.id === showcase.listingId} hovered={item.id === hoveredFloorId}
        lang={props.lang} reducedMotion={props.reducedMotion} onActivateFloor={onActivateFloor} onHoverFloor={props.onHoverFloor} />)}
    </> : <Suspense fallback={null}>
      <Apartment key={showcase.listingId} {...props} unit={unit} />
    </Suspense>}
  </group>;
}
