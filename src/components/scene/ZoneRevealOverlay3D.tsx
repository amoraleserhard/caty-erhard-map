import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Vector3 } from 'three';
import { avenuePoint, ROAD_LIFT, Zone } from '../../data/sanPedroZones';
import { sanPedroCrossings } from '../../data/sanPedroCrossings';
import {
  getZoneStreetSequence,
  ZoneRevealState,
  ZoneStreetStep,
} from '../../data/zoneTalkingPoints';
import type { Vec3 } from '../../types/scene';
import { terrainHeight } from './LivingCity3D';

type Ground = ReturnType<typeof terrainHeight>;

const LINE_REVEAL_SECONDS = 0.85;
const LABEL_REVEAL_THRESHOLD = 0.38;

function isNearRoundabout(x: number, z: number) {
  return sanPedroCrossings.some(
    (c) =>
      c.kind === 'roundabout' &&
      Math.hypot(x - c.worldPos[0], z - c.worldPos[2]) < c.radius + 20
  );
}

function clearStreetAnchor(step: ZoneStreetStep, zone: Zone, ground: Ground): Vector3 {
  const initial = avenuePoint(step.avenue, zone);
  let chosen = initial;
  if (isNearRoundabout(initial[0], initial[2])) {
    let bestDist = Infinity;
    for (const path of step.avenue.pathsWorld3D) {
      for (const pt of path) {
        if (isNearRoundabout(pt[0], pt[2])) continue;
        const d = Math.hypot(pt[0] - initial[0], pt[2] - initial[2]);
        if (d < bestDist) {
          bestDist = d;
          chosen = pt;
        }
      }
    }
  }
  const [x, y, z] = chosen;
  const roadY = (ground ? ground(x, z) : y - ROAD_LIFT) + 1.4;
  return new Vector3(x, roadY, z);
}

function drapePath(path: Vec3[], ground: Ground): Vec3[] {
  if (!ground) return path;
  const points: Vec3[] = [];
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i];
    const next = path[i + 1] ?? path[i];
    const dx = next[0] - x;
    const dz = next[2] - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 3));
    for (let j = 0; j < steps; j++) {
      const px = x + (dx * j) / steps;
      const pz = z + (dz * j) / steps;
      points.push([px, (ground(px, pz) ?? y - ROAD_LIFT) + 0.35, pz]);
    }
  }
  return points;
}

function slicePolyline(points: Vec3[], progress: number): { sliced: Vec3[]; tip: Vec3 } {
  if (points.length <= 1 || progress >= 0.999) {
    return { sliced: points, tip: points[points.length - 1] };
  }
  const clamped = Math.max(0.02, Math.min(1, progress));
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const dz = points[i][2] - points[i - 1][2];
    const len = Math.hypot(dx, dy, dz);
    segLengths.push(len);
    total += len;
  }
  const target = total * clamped;
  let acc = 0;
  const sliced: Vec3[] = [points[0]];
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (acc + len >= target && len > 0) {
      const t = (target - acc) / len;
      const a = points[i];
      const b = points[i + 1];
      const tip: Vec3 = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ];
      sliced.push(tip);
      return { sliced, tip };
    }
    acc += len;
    sliced.push(points[i + 1]);
  }
  return { sliced, tip: points[points.length - 1] };
}

function RevealedStreet3D({
  step,
  index,
  zone,
  ground,
  isActive,
  onSelectStep,
}: {
  step: ZoneStreetStep;
  index: number;
  zone: Zone;
  ground: Ground;
  isActive: boolean;
  onSelectStep?: (stepIndex: number) => void;
}) {
  const drapedPaths = useMemo(
    () => step.avenue.pathsWorld3D.map((p) => drapePath(p, ground)),
    [step.avenue, ground]
  );
  const anchor = useMemo(
    () => clearStreetAnchor(step, zone, ground),
    [step, zone, ground]
  );

  // Active street traces its line first (0 -> 1) and immediately reveals its label.
  // Never two-phase across all streets: each street pairs line + name together.
  const [progress, setProgress] = useState(isActive ? 0.04 : 1);
  const elapsedRef = useRef(0);

  useEffect(() => {
    elapsedRef.current = 0;
    setProgress(isActive ? 0.04 : 1);
  }, [isActive, step.streetNumber, zone.zone]);

  useFrame((_, delta) => {
    if (!isActive) return;
    if (elapsedRef.current >= LINE_REVEAL_SECONDS) return;
    elapsedRef.current = Math.min(LINE_REVEAL_SECONDS, elapsedRef.current + Math.min(delta, 0.05));
    const raw = elapsedRef.current / LINE_REVEAL_SECONDS;
    const eased = 1 - Math.pow(1 - raw, 3);
    setProgress(Math.max(0.04, eased));
  });

  const labelVisible = !isActive || progress >= LABEL_REVEAL_THRESHOLD;
  const compactName = step.displayName.split(' / ')[0].replace('Calzada ', 'Calz. ');

  const renderedPaths = useMemo(() => {
    if (!isActive || progress >= 0.999) {
      return drapedPaths.map((pts) => ({ sliced: pts, tip: pts[pts.length - 1] }));
    }
    return drapedPaths.map((pts) => slicePolyline(pts, progress));
  }, [drapedPaths, isActive, progress]);

  const leadTip = renderedPaths[0]?.tip;

  return (
    <group>
      {renderedPaths.map(({ sliced }, i) =>
        sliced.length >= 2 ? (
          <group key={i}>
            <Line
              points={sliced}
              lineWidth={isActive ? 6.5 : 3.6}
              color="#1F2A44"
              opacity={isActive ? 0.94 : 0.62}
              transparent
              depthWrite={false}
              depthTest
              toneMapped={false}
              fog={false}
              renderOrder={isActive ? 10 : 5}
            />
            <Line
              points={sliced}
              lineWidth={isActive ? 3.2 : 1.9}
              color={isActive ? '#E2C382' : '#F7F3EC'}
              opacity={isActive ? 1 : 0.84}
              transparent
              depthWrite={false}
              depthTest
              toneMapped={false}
              fog={false}
              renderOrder={isActive ? 11 : 6}
            />
          </group>
        ) : null
      )}

      {isActive && leadTip && progress < 0.999 && (
        <mesh position={leadTip} renderOrder={12}>
          <sphereGeometry args={[2.1, 14, 14]} />
          <meshBasicMaterial color="#F7F3EC" toneMapped={false} depthTest={false} />
        </mesh>
      )}

      {labelVisible && (
        <Html center position={anchor} zIndexRange={isActive ? [26, 25] : [16, 15]}>
          <button
            type="button"
            className="reveal-street-pill"
            data-reveal-state={isActive ? 'active' : 'completed'}
            aria-label={`${index + 1}. ${step.displayName}`}
            onClick={() => onSelectStep?.(index)}
          >
            <b>{String(index + 1).padStart(2, '0')}</b>
            <span>{isActive ? step.displayName : compactName}</span>
          </button>
        </Html>
      )}
    </group>
  );
}

export function ZoneRevealOverlay3D({
  reveal,
  onSelectStep,
}: {
  reveal: ZoneRevealState;
  onSelectStep?: (stepIndex: number) => void;
}) {
  const scene = useThree((state) => state.scene);
  const [ground, setGround] = useState<Ground>();

  useLayoutEffect(() => {
    const sample = terrainHeight(scene);
    setGround(() => sample);
  }, [scene]);

  const steps = useMemo(() => getZoneStreetSequence(reveal.zone), [reveal.zone]);

  if (reveal.stepIndex < 0) return null;

  const visibleCount = Math.min(steps.length, reveal.stepIndex + 1);
  const visibleSteps = steps.slice(0, visibleCount);

  return (
    <group>
      {visibleSteps.map((step, idx) => (
        <RevealedStreet3D
          key={`${reveal.zone.zone}-${step.streetNumber}-${idx}`}
          step={step}
          index={idx}
          zone={reveal.zone}
          ground={ground}
          isActive={idx === reveal.stepIndex && reveal.stepIndex < steps.length}
          onSelectStep={onSelectStep}
        />
      ))}
    </group>
  );
}
