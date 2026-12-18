import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Vector3 } from 'three';
import {
  Avenue,
  avenuePoint,
  BADGE_LIFT,
  CityFocus,
  ROAD_LIFT,
  ROUNDABOUT_AND_CROSSING_EXCLUSIONS,
  streets,
  zones,
} from '../../data/sanPedroZones';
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

function labelFor(avenue: Avenue, focus: CityFocus | null, ground: Ground) {
  const local = focus?.zone.streetNumbers.includes(avenue.number);
  const zone = local && focus ? focus.zone : zones.find(z => z.streetNumbers.includes(avenue.number))!;
  const [x, y, z] = avenuePoint(avenue, local ? zone : undefined);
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
          aria-label={`${avenue.number}. ${avenue.name}`}
          aria-pressed={selected}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onClick={() => onFocusCity({ zone, avenue })}
        >
          <span>
            <b className="avenue-marker-num">{avenue.number}</b>
            {selected ? avenue.name : compactAvenueName(avenue)}
          </span>
        </button>
      </Html>
    </group>
  );
}

export function AvenuesOverlay3D({
  mode,
  showZones,
  ...props
}: AvenueProps & { mode: 'selected' | 'zone' | 'all'; showZones: boolean }) {
  const { focus } = props;
  const scene = useThree(state => state.scene);
  const [ground, setGround] = useState<Ground>();
  useLayoutEffect(() => {
    const sample = terrainHeight(scene);
    setGround(() => sample);
  }, [scene]);
  const labels = useMemo(() => streets
    .filter(s => {
      if (mode === 'all') return true;
      if (mode === 'selected') return focus?.avenue?.number === s.number;
      return focus?.zone.streetNumbers.includes(s.number);
    })
    .map(s => labelFor(s, focus, ground))
    .sort((a, b) => Number(b.avenue === focus?.avenue) - Number(a.avenue === focus?.avenue)
      || Number(!!b.local) - Number(!!a.local)), [mode, focus, ground]);
  const point = useMemo(() => new Vector3(), []);
  const lastCheck = useRef(-1);

  // Reserve screen space for every visible zone pill, rendered 3D roundabout, and iconic crossing
  // before placing street pills, keeping pills close to their street.
  useFrame(({ camera, size, clock }) => {
    if (clock.elapsedTime - lastCheck.current < 0.08) return;
    lastCheck.current = clock.elapsedTime;
    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    for (const crossing of sanPedroCrossings) {
      point.fromArray(crossing.worldPos).project(camera);
      if (Math.abs(point.z) > 1) continue;
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      const pad = crossing.kind === 'roundabout' ? 24 : 18;
      occupied.push({ x, y, w: pad, h: pad });
    }
    for (const crossing of ROUNDABOUT_AND_CROSSING_EXCLUSIONS) {
      point.fromArray(crossing.position).project(camera);
      if (Math.abs(point.z) > 1) continue;
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      occupied.push({ x, y, w: crossing.screenRadius, h: crossing.screenRadius });
    }
    if (showZones) for (const zone of zones) {
      const [zx, zy, zz] = zone.centerWorld3D;
      point.set(zx, zy - BADGE_LIFT + 2.4, zz).project(camera);
      if (Math.abs(point.z) > 1) continue;
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      occupied.push({ x, y, w: 64, h: 16 });
      if (zone === focus?.zone) occupied.push({ x, y: y - 34, w: 126, h: 24 });
    }
    for (const label of labels) {
      const button = label.button;
      if (!button) continue;
      point.copy(label.anchor).project(camera);
      const x = point.x * size.width / 2, y = -point.y * size.height / 2;
      const fits = (w: number, h: number, dy = 0) => !occupied.some(other =>
        Math.abs(other.x - x) < w + other.w && Math.abs(other.y - y - dy) < h + other.h);
      const selected = label.avenue === focus?.avenue;
      const dy = selected ? [0, -24, 24, -44, 44].find(offset => fits(95, 22, offset)) ?? 0 : 0;
      const expanded = selected || fits(85, 22);
      const visible = Math.abs(point.z) <= 1 && (expanded || fits(10, 10));
      if (visible) occupied.push({ x, y: y + dy, w: expanded ? 85 : 10, h: expanded ? 22 : 10 });
      const visibility = visible ? 'visible' : 'hidden';
      if (button.style.visibility !== visibility) button.style.visibility = visibility;
      const offset = dy ? `translateY(${dy}px)` : '';
      if (button.style.transform !== offset) button.style.transform = offset;
      if (button.dataset.expanded !== String(expanded)) button.dataset.expanded = String(expanded);
    }
  });

  return labels.map(label => <AvenuePath key={label.avenue.number} label={label} ground={ground} {...props} />);
}
