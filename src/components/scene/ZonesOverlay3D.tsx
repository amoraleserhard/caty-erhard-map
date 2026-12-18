import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import {
  DoubleSide,
  Group,
  MathUtils,
  MeshBasicMaterial,
  Raycaster,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import {
  BADGE_LIFT,
  BORDER_LIFT,
  CityFocus,
  Zone,
  zones,
} from '../../data/sanPedroZones';
import type { Vec3 } from '../../types/scene';
import { terrainHeight } from './LivingCity3D';

type Ground = ReturnType<typeof terrainHeight>;

interface ZoneProps {
  zone: Zone;
  border: Vec3[];
  ground: Ground;
  selected: boolean;
  hasFocus: boolean;
  onFocusCity: (focus: CityFocus) => void;
}

function inside(x: number, z: number, ring: Vec3[]) {
  let contained = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, , az] = ring[i];
    const [bx, , bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ax + ((bx - ax) * (z - az)) / (bz - az)) {
      contained = !contained;
    }
  }
  return contained;
}

function minEdgeDistanceSq(x: number, z: number, ring: Vec3[]) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, , az] = ring[j];
    const [bx, , bz] = ring[i];
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz || 1;
    const t = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / lenSq, 0, 1);
    const px = ax + t * dx - x;
    const pz = az + t * dz - z;
    const dSq = px * px + pz * pz;
    if (dSq < best) best = dSq;
  }
  return best;
}

// Subdivide long perimeter segments and drape vertices directly onto the terrain
// so zone outlines hug hills and valleys cleanly without clipping underground.
function drapeBorder(ring: Vec3[], ground: Ground, lift: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 14));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = a[0] + dx * t;
      const z = a[2] + dz * t;
      const fallbackY = a[1] + (b[1] - a[1]) * t - BORDER_LIFT;
      const y = (ground ? ground(x, z) : fallbackY) + lift;
      out.push([x, y, z]);
    }
  }
  return out;
}

// Earcut treats single-point holes as Steiner vertices. Sample a regular interior
// grid on the actual terrain DEM so sloped foothill zones drape seamlessly.
function triangulateZone(zone: Zone, border: Vec3[], ground: Ground) {
  const contour = border.map(([x, , z]) => new Vector2(x, z));
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, , z] of border) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const interior: Vec3[] = [];
  const step = 28;
  const minClearanceSq = 9 * 9;
  for (let x = Math.floor(minX / step) * step + step * 0.5; x < maxX; x += step) {
    for (let z = Math.floor(minZ / step) * step + step * 0.5; z < maxZ; z += step) {
      if (inside(x, z, border) && minEdgeDistanceSq(x, z, border) >= minClearanceSq) {
        const y = (ground ? ground(x, z) : zone.centerWorld3D[1] - BADGE_LIFT) + 0.24;
        interior.push([x, y, z]);
      }
    }
  }
  const [cx, cy, cz] = zone.centerWorld3D;
  if (inside(cx, cz, border) && minEdgeDistanceSq(cx, cz, border) >= 4 * 4) {
    interior.push([cx, (ground ? ground(cx, cz) : cy - BADGE_LIFT) + 0.24, cz]);
  }
  const indices = ShapeUtils.triangulateShape(
    contour,
    interior.map(([x, , z]) => [new Vector2(x, z)]),
  );
  const positions = new Float32Array([
    ...border.flatMap(([x, y, z]) => [x, (ground ? ground(x, z) : y - BORDER_LIFT) + 0.24, z]),
    ...interior.flat(),
  ]);
  return { indices: new Uint16Array(indices.flat()), positions };
}

function ZoneFootprint({ zone, border, ground, selected, hasFocus, onFocusCity }: ZoneProps) {
  const [hovered, setHovered] = useState(false);
  const overviewFillMat = useRef<MeshBasicMaterial>(null);
  const active = selected || hovered;
  const dimmed = hasFocus && !active;

  const drapedBorder = useMemo(
    () => (ground ? drapeBorder(border, ground, 0.58) : border),
    [border, ground],
  );
  const perimeter = useMemo(() => [...drapedBorder, drapedBorder[0]], [drapedBorder]);
  const { indices, positions } = useMemo(
    () => triangulateZone(zone, border, ground),
    [zone, border, ground],
  );

  const [cx, cy, cz] = zone.centerWorld3D;
  const groundCenterY = useMemo(
    () => (ground ? ground(cx, cz) : cy - BADGE_LIFT),
    [ground, cx, cy, cz],
  );
  const badgePosition = useMemo<Vec3>(
    () => [cx, groundCenterY + BADGE_LIFT + 1.5, cz],
    [cx, groundCenterY, cz],
  );
  const stem = useMemo<Vec3[]>(
    () => [
      [cx, groundCenterY + 0.45, cz],
      badgePosition,
    ],
    [cx, groundCenterY, cz, badgePosition],
  );

  // Subtle overview color veil keeps dense roofed neighborhoods unmistakably
  // color-coded from helicopter view, then fades completely as you zoom in
  // so 3D buildings and towers rise cleanly above the ground-draped fill.
  useFrame(({ camera }) => {
    const mat = overviewFillMat.current;
    if (!mat) return;
    const overview = MathUtils.smoothstep(camera.position.y, 460, 1080);
    const target = (active ? 0.25 : dimmed ? 0.06 : 0.19) * overview;
    mat.opacity = target;
    mat.visible = target > 0.005;
  });

  const groundFillOpacity = active ? 0.25 : dimmed ? 0.11 : 0.21;
  const select = () => onFocusCity({ zone });

  return (
    <group>
      {/* Interactive ground-draped zone fill (buildings & trees rise above it) */}
      <mesh
        renderOrder={active ? 2 : 1}
        onPointerOver={e => {
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={e => {
          e.stopPropagation();
          setHovered(false);
        }}
        onClick={e => {
          e.stopPropagation();
          if (e.delta <= 3) select();
        }}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="index" args={[indices, 1]} />
        </bufferGeometry>
        <meshBasicMaterial
          color={zone.fillColor}
          side={DoubleSide}
          transparent
          opacity={groundFillOpacity}
          depthTest
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* High-altitude overview color tint (fades to 0 at neighborhood zoom) */}
      <mesh renderOrder={active ? 2 : 1} raycast={() => {}}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="index" args={[indices, 1]} />
        </bufferGeometry>
        <meshBasicMaterial
          ref={overviewFillMat}
          color={zone.fillColor}
          side={DoubleSide}
          transparent
          opacity={0}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* Dual-stroke perimeter outline: dark Azul Tinta casing + vivid zone border */}
      <Line
        points={perimeter}
        color="#1F2A44"
        opacity={active ? 0.94 : dimmed ? 0.48 : 0.86}
        lineWidth={active ? 6.8 : 4.4}
        transparent
        depthWrite={false}
        depthTest
        toneMapped={false}
        fog={false}
        renderOrder={active ? 4 : 2}
      />
      <Line
        points={perimeter}
        color={zone.borderColor}
        opacity={active ? 1 : dimmed ? 0.52 : 0.96}
        lineWidth={active ? 3.8 : 2.5}
        transparent
        depthWrite={false}
        depthTest
        toneMapped={false}
        fog={false}
        renderOrder={active ? 5 : 3}
      />
      {/* Subtle always-readable perimeter pass so buildings never erase the border */}
      <Line
        points={perimeter}
        color={active ? '#F7F3EC' : zone.borderColor}
        opacity={active ? 0.68 : dimmed ? 0.16 : 0.36}
        lineWidth={active ? 2.6 : 1.7}
        transparent
        depthWrite={false}
        depthTest={false}
        toneMapped={false}
        fog={false}
        renderOrder={active ? 5 : 3}
      />
      {active && (
        <Line
          points={perimeter}
          color="#F7F3EC"
          opacity={0.95}
          lineWidth={1.6}
          transparent
          depthWrite={false}
          depthTest
          toneMapped={false}
          fog={false}
          renderOrder={6}
        />
      )}

      {/* Ground anchor stem */}
      <Line
        points={stem}
        color={active ? '#F7F3EC' : zone.borderColor}
        opacity={active ? 0.95 : 0.72}
        lineWidth={active ? 2 : 1.3}
        transparent
        depthWrite={false}
        depthTest
        toneMapped={false}
        fog={false}
      />

      {/* Zone medallion + name pill (always visible on the map) */}
      <Html
        center
        position={badgePosition}
        zIndexRange={active ? [18, 17] : [11, 10]}
      >
        <button
          type="button"
          className="zone-marker"
          aria-label={`Zona ${zone.zone} · ${zone.name}`}
          aria-pressed={selected}
          data-highlight={active}
          data-dimmed={dimmed}
          style={
            {
              '--zone-fill': zone.fillColor,
              '--zone-border': zone.borderColor,
            } as React.CSSProperties
          }
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onClick={select}
        >
          <b className="zone-badge-num">{zone.zone}</b>
          <span className="zone-badge-name">{active ? zone.name : zone.mapLabel}</span>
        </button>
      </Html>
    </group>
  );
}

export function ZonesOverlay3D({
  focus,
  onFocusCity,
  terrain,
}: {
  focus: CityFocus | null;
  onFocusCity: ZoneProps['onFocusCity'];
  terrain?: RefObject<Group | null>;
}) {
  const scene = useThree(state => state.scene);
  const [ground, setGround] = useState<Ground>();
  useLayoutEffect(() => {
    if (terrain) {
      setGround(undefined);
      return;
    }
    const sample = terrainHeight(scene);
    setGround(() => sample);
  }, [scene, terrain]);

  const [borders, setBorders] = useState(() => zones.map(zone => zone.polygonWorld3D));
  const probe = useMemo(
    () => ({
      ray: Object.assign(new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 7), {
        firstHitOnly: true,
      }),
      normal: new Vector3(),
      zoneIndex: Math.max(0, zones.findIndex(zone => zone.zone === focus?.zone.zone)),
      points: [] as Vec3[],
      next: 0,
    }),
    [focus?.zone, terrain],
  );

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
    const groundHit =
      hit?.face && normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y > 0.9
        ? MathUtils.clamp(hit.point.y + BORDER_LIFT, dem - 3, dem + 1.8)
        : y;
    points.push([x, groundHit, z]);
    if (points.length === ring.length) {
      if (points.some((p, i) => Math.abs(p[1] - borders[zoneIndex][i][1]) > 0.05)) {
        setBorders(prev => prev.map((border, i) => (i === zoneIndex ? points : border)));
      }
      probe.points = [];
      probe.zoneIndex = (zoneIndex + 1) % zones.length;
      probe.next = clock.elapsedTime + 0.25;
    }
  });

  const hasFocus = Boolean(focus?.zone);

  return zones.map((zone, i) => (
    <ZoneFootprint
      key={zone.zone}
      zone={zone}
      border={terrain ? borders[i] : zone.polygonWorld3D}
      ground={terrain ? undefined : ground}
      selected={focus?.zone === zone}
      hasFocus={hasFocus}
      onFocusCity={onFocusCity}
    />
  ));
}
