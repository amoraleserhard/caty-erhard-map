import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Vector3 } from 'three';
import { Avenue, avenuePoint, BADGE_LIFT, CityFocus, ROAD_LIFT, streets, zones } from '../../data/sanPedroZones';
import { sanPedroCrossings } from '../../data/sanPedroCrossings';
import type { Vec3 } from '../../types/scene';
import { terrainHeight } from './LivingCity3D';

interface AvenueProps {
  focus: CityFocus | null;
  onFocusCity: (focus: CityFocus) => void;
}

type Ground = ReturnType<typeof terrainHeight>;

function compactAvenueName(avenue: Avenue) {
  return avenue.name.split(' / ')[0].replace('Calzada ', 'Calz. ');
}

function isNearRoundabout(x: number, z: number) {
  return sanPedroCrossings.some(
    c => c.kind === 'roundabout' && Math.hypot(x - c.worldPos[0], z - c.worldPos[2]) < c.radius + 20
  );
}

function clearAvenueAnchor(avenue: Avenue, zone?: typeof zones[number]): Vec3 {
  const initial = avenuePoint(avenue, zone);
  if (!isNearRoundabout(initial[0], initial[2])) return initial;
  // Pick the nearest vertex along the avenue that is safely outside every roundabout.
  let best = initial;
  let bestDist = Infinity;
  for (const path of avenue.pathsWorld3D) {
    for (const pt of path) {
      if (isNearRoundabout(pt[0], pt[2])) continue;
      const d = Math.hypot(pt[0] - initial[0], pt[2] - initial[2]);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
  }
  return best;
}

function labelFor(avenue: Avenue, focus: CityFocus | null, ground: Ground) {
  const local = focus?.zone.streetNumbers.includes(avenue.number);
  const zone = local && focus ? focus.zone : zones.find(z => z.streetNumbers.includes(avenue.number))!;
  const [x, y, z] = clearAvenueAnchor(avenue, local ? zone : undefined);
  const roadY = (ground ? ground(x, z) : y - ROAD_LIFT) + 0.24;
  return { avenue, zone, local, anchor: new Vector3(x, roadY, z), button: null as HTMLButtonElement | null };
}

function drape(path: Vec3[], ground: Ground) {
  if (!ground) return path;
  const points: Vec3[] = [];
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i];
    const next = path[i + 1] ?? path[i];
    const dx = next[0] - x, dz = next[2] - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
    for (let j = 0; j < steps; j++) {
      const px = x + dx * j / steps, pz = z + dz * j / steps;
      points.push([px, (ground(px, pz) ?? y - ROAD_LIFT) + 0.2, pz]);
    }
  }
  return points;
}

function AvenuePath({ label, focus, onFocusCity, ground }: AvenueProps & {
  label: ReturnType<typeof labelFor>;
  ground: Ground;
}) {
  const [hovered, setHovered] = useState(false);
  const { avenue, zone, anchor } = label;
  const paths = useMemo(() => avenue.pathsWorld3D.map(path => drape(path, ground)), [avenue, ground]);
  const selected = focus?.avenue === avenue;
  const active = selected || hovered;
  return (
    <group>
      {paths.map((points, i) => (
        <group key={i}>
          <Line
            points={points}
            lineWidth={active ? 5 : 3.4}
            color="#1F2A44"
            opacity={active ? 0.9 : 0.65}
            transparent
            depthWrite={false}
            depthTest
            toneMapped={false}
            fog={false}
            renderOrder={active ? 6 : 4}
          />
          <Line
            points={points}
            lineWidth={active ? 2.6 : 1.7}
            color={active ? '#E2C382' : '#F7F3EC'}
            opacity={active ? 0.98 : 0.85}
            transparent
            depthWrite={false}
            depthTest
            toneMapped={false}
            fog={false}
            renderOrder={active ? 7 : 5}
          />
        </group>
      ))}
      <Html center position={anchor} zIndexRange={active ? [19, 18] : [8, 7]}>
        <button
          type="button"
          ref={el => { label.button = el; }}
          className="avenue-marker"
          aria-label={avenue.name}
          aria-pressed={selected}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onClick={() => onFocusCity({ zone, avenue })}
        >
          <span>{selected ? avenue.name : compactAvenueName(avenue)}</span>
        </button>
      </Html>
    </group>
  );
}

export function AvenuesOverlay3D({ all, showZones, ...props }: AvenueProps & { all: boolean; showZones: boolean }) {
  const { focus } = props;
  const scene = useThree(state => state.scene);
  const [ground, setGround] = useState<Ground>();
  useLayoutEffect(() => {
    const sample = terrainHeight(scene);
    setGround(() => sample);
  }, [scene]);
  const labels = useMemo(() => streets
    .filter(s => all || focus?.zone.streetNumbers.includes(s.number))
    .map(s => labelFor(s, focus, ground))
    .sort((a, b) => Number(b.avenue === focus?.avenue) - Number(a.avenue === focus?.avenue)
      || Number(!!b.local) - Number(!!a.local)), [all, focus, ground]);
  const point = useMemo(() => new Vector3(), []);
  const lastCheck = useRef(-1);

  // Keep street labels anchored directly onto their road line with only tiny local
  // collision nudges so they never drift visually away from the street.
  useFrame(({ camera, size, clock }) => {
    if (clock.elapsedTime - lastCheck.current < 0.08) return;
    lastCheck.current = clock.elapsedTime;
    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    // Never place an avenue marker on top of a roundabout or iconic crossing.
    for (const crossing of sanPedroCrossings) {
      point.fromArray(crossing.worldPos).project(camera);
      if (Math.abs(point.z) > 1) continue;
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      const pad = crossing.kind === 'roundabout' ? (crossing.featured ? 56 : 34) : 22;
      occupied.push({ x, y, w: pad, h: pad });
    }
    if (showZones) for (const zone of zones) {
      const [zx, zy, zz] = zone.centerWorld3D;
      const badgeY = (ground ? ground(zx, zz) : zy - BADGE_LIFT) + BADGE_LIFT + 1.5;
      point.set(zx, badgeY, zz).project(camera);
      if (Math.abs(point.z) > 1) continue;
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      occupied.push({ x, y, w: 60, h: 19 });
    }
    for (const label of labels) {
      const button = label.button;
      if (!button) continue;
      point.copy(label.anchor).project(camera);
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      const fits = (w: number, h: number, dy = 0) => !occupied.some(other =>
        Math.abs(other.x - x) < w + other.w && Math.abs(other.y - y - dy) < h + other.h);
      const selected = label.avenue === focus?.avenue;
      const inFrame = Math.abs(point.z) <= 1
        && Math.abs(x) < size.width / 2 - 86
        && Math.abs(y) < size.height / 2 - 115;
      const dy = selected ? [0, -18, 18].find(offset => fits(76, 18, offset)) ?? 0 : 0;
      const expanded = inFrame && (selected || fits(76, 18));
      const visible = Math.abs(point.z) <= 1 && (expanded || (inFrame && fits(8, 8)));
      if (visible) occupied.push({ x, y: y + dy, w: expanded ? 76 : 8, h: expanded ? 18 : 8 });
      const visibility = visible ? 'visible' : 'hidden';
      if (button.style.visibility !== visibility) button.style.visibility = visibility;
      const offset = dy ? `translateY(${dy}px)` : '';
      if (button.style.transform !== offset) button.style.transform = offset;
      if (button.dataset.expanded !== String(expanded)) button.dataset.expanded = String(expanded);
    }
  });

  return labels.map(label => <AvenuePath key={label.avenue.number} label={label} ground={ground} {...props} />);
}
