import { useMemo, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { DoubleSide, Group, MathUtils, Raycaster, ShapeUtils, Vector2, Vector3 } from 'three';
import {
  BADGE_LIFT, BORDER_LIFT, CityFocus, ROAD_LIFT, streets, Zone, zones,
} from '../../data/sanPedroZones';
import type { Vec3 } from '../../types/scene';

interface ZoneProps {
  zone: Zone;
  border: Vec3[];
  selected: boolean;
  onFocusCity: (focus: CityFocus) => void;
}

function inside(x: number, z: number, ring: Vec3[]) {
  let contained = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, , az] = ring[i];
    const [bx, , bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) {
      contained = !contained;
    }
  }
  return contained;
}

// Earcut treats single-point holes as Steiner vertices. Include actual DEM
// samples from inside the polygon so long triangles don't bridge the valley.
function triangulateZone(zone: Zone) {
  const contour = zone.polygonWorld3D.map(([x, , z]) => new Vector2(x, z));
  const interior = new Map<string, Vec3>();
  function sample([x, y, z]: Vec3, lift: number) {
    const cell = `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
    if (!interior.has(cell) && inside(x, z, zone.polygonWorld3D)) {
      interior.set(cell, [x, y - lift + 0.35, z]);
    }
  }
  sample(zone.centerWorld3D, BADGE_LIFT);
  for (const road of streets) {
    if (!zone.streetNumbers.includes(road.number)) continue;
    for (const path of road.pathsWorld3D) for (const point of path) sample(point, ROAD_LIFT);
  }
  const points = [...interior.values()];
  const indices = ShapeUtils.triangulateShape(contour, points.map(([x, , z]) => [new Vector2(x, z)]));
  return { indices: new Uint16Array(indices.flat()), points };
}

function ZoneFootprint({ zone, border, selected, onFocusCity }: ZoneProps) {
  const [hovered, setHovered] = useState(false);
  const [x, y, z] = zone.centerWorld3D;
  const { indices, points } = useMemo(() => triangulateZone(zone), [zone]);
  const positions = useMemo(() => new Float32Array([
    ...border.flatMap(([x, y, z]) => [x, y - BORDER_LIFT + 0.35, z]),
    ...points.flat(),
  ]), [border, points]);
  const perimeter = useMemo(() => [...border, border[0]], [border]);
  const stem = useMemo<Vec3[]>(() => [[x, y - BADGE_LIFT + 0.35, z], [x, y, z]], [x, y, z]);
  const select = () => onFocusCity({ zone });
  return (
    <group>
      <mesh
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
        onClick={e => {
          if (e.delta <= 3) select();
        }}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="index" args={[indices, 1]} />
        </bufferGeometry>
        <meshBasicMaterial
          color="#F7F3EC" visible={selected || hovered}
          side={DoubleSide}
          transparent
          opacity={0.14} forceSinglePass
          depthTest depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-1}
          fog={false}
        />
      </mesh>
      <Line
        points={perimeter}
        color={selected || hovered ? '#A88B5C' : '#F7F3EC'}
        opacity={selected || hovered ? 1 : 0.72}
        lineWidth={selected || hovered ? 2 : 1.15}
        transparent depthWrite={false} depthTest fog={false}
        renderOrder={selected ? 4 : 2}
      />
      <Line points={stem} color="#F7F3EC" lineWidth={1.5} transparent depthWrite={false} depthTest fog={false} />
      <Html center position={zone.centerWorld3D} zIndexRange={selected || hovered ? [15, 14] : [10, 9]}>
        <button type="button" className="zone-marker" aria-label={`Zona ${zone.zone} · ${zone.name}`}
          aria-pressed={selected} data-highlight={hovered || selected}
          onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
          onClick={select}>
          {zone.zone}<span>{zone.shortName}</span>
        </button>
      </Html>
    </group>
  );
}

export function ZonesOverlay3D({ focus, onFocusCity, terrain }: {
  focus: CityFocus | null;
  onFocusCity: ZoneProps['onFocusCity'];
  terrain?: RefObject<Group | null>;
}) {
  const [borders, setBorders] = useState(() => zones.map(zone => zone.polygonWorld3D));
  const probe = useMemo(() => ({
    ray: Object.assign(new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 7), { firstHitOnly: true }),
    normal: new Vector3(),
    zoneIndex: Math.max(0, zones.findIndex(zone => zone.zone === focus?.zone.zone)),
    points: [] as Vec3[],
    next: 0,
  }), [focus?.zone, terrain]);

  // One query per frame at close range, publishing a complete ring at a time.
  // Re-sample as tiles refine, always relative to the original DEM.
  useFrame(({ camera, clock }) => {
    if (!terrain?.current || camera.position.y > 500 || clock.elapsedTime < probe.next) return;
    const { ray, normal, points, zoneIndex } = probe;
    const ring = zones[zoneIndex].polygonWorld3D;
    const [x, y, z] = ring[points.length];
    const dem = y - BORDER_LIFT;
    ray.ray.origin.set(x, dem + 4, z);
    const hit = ray.intersectObject(terrain.current, true)[0];
    const ground = hit?.face && normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y > 0.9
      ? MathUtils.clamp(hit.point.y + BORDER_LIFT, dem - 3, dem + 1.8) : y;
    points.push([x, ground, z]);
    if (points.length === ring.length) {
      if (points.some((p, i) => Math.abs(p[1] - borders[zoneIndex][i][1]) > 0.05)) {
        setBorders(prev => prev.map((border, i) => i === zoneIndex ? points : border));
      }
      probe.points = [];
      probe.zoneIndex = (zoneIndex + 1) % zones.length;
      probe.next = clock.elapsedTime + 0.25;
    }
  });

  return zones.map((zone, i) => (
    <ZoneFootprint key={zone.zone} zone={zone} border={terrain ? borders[i] : zone.polygonWorld3D}
      selected={focus?.zone === zone} onFocusCity={onFocusCity} />
  ));
}
