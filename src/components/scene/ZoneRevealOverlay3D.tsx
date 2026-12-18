import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import {
  DoubleSide,
  MathUtils,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import {
  Avenue,
  avenuePoint,
  BADGE_LIFT,
  BORDER_LIFT,
  ROAD_LIFT,
  Zone,
  zones,
} from '../../data/sanPedroZones';
import {
  buildZoneRevealSteps,
  getZoneRevealStreets,
  type RevealStreetItem,
  type ZoneRevealState,
} from '../../data/zoneReveal';
import type { Vec3 } from '../../types/scene';
import { terrainHeight } from './LivingCity3D';

type Ground = ReturnType<typeof terrainHeight>;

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

function drapeRing(ring: Vec3[], ground: Ground, lift: number): Vec3[] {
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

function triangulateZone(zone: Zone, ring: Vec3[], ground: Ground) {
  const contour = ring.map(([x, , z]) => new Vector2(x, z));
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, , z] of ring) {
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
      if (inside(x, z, ring) && minEdgeDistanceSq(x, z, ring) >= minClearanceSq) {
        const y = (ground ? ground(x, z) : zone.centerWorld3D[1] - BADGE_LIFT) + 0.28;
        interior.push([x, y, z]);
      }
    }
  }
  const [cx, cy, cz] = zone.centerWorld3D;
  if (inside(cx, cz, ring) && minEdgeDistanceSq(cx, cz, ring) >= 16) {
    interior.push([cx, (ground ? ground(cx, cz) : cy - BADGE_LIFT) + 0.28, cz]);
  }
  const indices = ShapeUtils.triangulateShape(
    contour,
    interior.map(([x, , z]) => [new Vector2(x, z)]),
  );
  const positions = new Float32Array([
    ...ring.flatMap(([x, y, z]) => [x, (ground ? ground(x, z) : y - BORDER_LIFT) + 0.28, z]),
    ...interior.flat(),
  ]);
  return { indices: new Uint16Array(indices.flat()), positions };
}

function zoneBoundsXZ(zone: Zone, pad: number) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, , z] of zone.polygonWorld3D) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
}

function clipPathXZ(path: Vec3[], bounds: ReturnType<typeof zoneBoundsXZ>): Vec3[][] {
  const runs: Vec3[][] = [];
  let run: Vec3[] = [];
  for (let i = 1; i < path.length; i++) {
    const [ax, ay, az] = path[i - 1];
    const [bx, by, bz] = path[i];
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    let start = 0;
    let end = 1;
    for (const [d, gap] of [
      [-dx, ax - bounds.minX],
      [dx, bounds.maxX - ax],
      [-dz, az - bounds.minZ],
      [dz, bounds.maxZ - az],
    ]) {
      if (d < 0) start = Math.max(start, gap / d);
      else if (d > 0) end = Math.min(end, gap / d);
      else if (gap < 0) end = -1;
    }
    if (end <= start) {
      run = [];
      continue;
    }
    if (!run.length || start > 0) {
      run = [[ax + dx * start, ay + dy * start, az + dz * start]];
      runs.push(run);
    }
    run.push([ax + dx * end, ay + dy * end, az + dz * end]);
    if (end < 1) run = [];
  }
  return runs.filter(r => r.length >= 2);
}

function drapeRoad(path: Vec3[], ground: Ground): Vec3[] {
  if (!ground) return path.map(([x, y, z]): Vec3 => [x, y + 0.35, z]);
  const points: Vec3[] = [];
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i];
    const next = path[i + 1];
    if (!next) {
      points.push([x, (ground(x, z) ?? y - ROAD_LIFT) + 0.65, z]);
      continue;
    }
    const dx = next[0] - x;
    const dz = next[2] - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 4));
    for (let j = 0; j < steps; j++) {
      const px = x + (dx * j) / steps;
      const pz = z + (dz * j) / steps;
      points.push([px, (ground(px, pz) ?? y - ROAD_LIFT) + 0.65, pz]);
    }
  }
  return points;
}

function clipAvenueToZone(avenue: Avenue, zone: Zone, ground: Ground): Vec3[][] {
  for (const pad of [55, 140, 320]) {
    const bounds = zoneBoundsXZ(zone, pad);
    const clipped = avenue.pathsWorld3D.flatMap(path => clipPathXZ(path, bounds));
    if (clipped.length > 0) {
      return clipped.map(run => drapeRoad(run, ground));
    }
  }
  return avenue.pathsWorld3D.map(path => drapeRoad(path, ground));
}

function slicePolylineByFraction(points: Vec3[], fraction: number): Vec3[] {
  if (points.length < 2) return points;
  if (fraction >= 0.999) return points;
  const clamped = MathUtils.clamp(fraction, 0.02, 1);
  let total = 0;
  const segLengths: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(
      points[i][0] - points[i - 1][0],
      points[i][1] - points[i - 1][1],
      points[i][2] - points[i - 1][2],
    );
    segLengths.push(d);
    total += d;
  }
  if (total <= 1e-4) return points.slice(0, 2);
  let remaining = total * clamped;
  const out: Vec3[] = [points[0]];
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (remaining <= len) {
      const t = len > 0 ? remaining / len : 1;
      const a = points[i];
      const b = points[i + 1];
      out.push([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ]);
      return out;
    }
    out.push(points[i + 1]);
    remaining -= len;
  }
  return out;
}

function RevealZoneShape({
  zone,
  ground,
  isolated,
  selected,
  onSelectZone,
}: {
  zone: Zone;
  ground: Ground;
  isolated: boolean;
  selected: boolean;
  onSelectZone?: (zone: Zone) => void;
}) {
  const ring = zone.polygonWorld3D;
  const drapedBorder = useMemo(() => (ground ? drapeRing(ring, ground, 0.65) : ring), [ring, ground]);
  const perimeter = useMemo(() => [...drapedBorder, drapedBorder[0]], [drapedBorder]);
  const { indices, positions } = useMemo(() => triangulateZone(zone, ring, ground), [zone, ring, ground]);

  const [cx, cy, cz] = zone.centerWorld3D;
  const groundCenterY = useMemo(
    () => (ground ? ground(cx, cz) : cy - BADGE_LIFT),
    [ground, cx, cy, cz],
  );
  const badgePosition = useMemo<Vec3>(
    () => [cx, groundCenterY + BADGE_LIFT + (isolated ? 2 : 3.5), cz],
    [cx, groundCenterY, cz, isolated],
  );

  return (
    <group>
      {/* Draped colored polygon fill */}
      <mesh renderOrder={isolated ? 3 : 1}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="index" args={[indices, 1]} />
        </bufferGeometry>
        <meshBasicMaterial
          color={zone.fillColor}
          side={DoubleSide}
          transparent
          opacity={isolated ? 0.34 : selected ? 0.32 : 0.24}
          depthTest
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* Subtle top veil so dense roofs keep unmistakable zone tint */}
      <mesh renderOrder={isolated ? 3 : 1} raycast={() => {}}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="index" args={[indices, 1]} />
        </bufferGeometry>
        <meshBasicMaterial
          color={zone.fillColor}
          side={DoubleSide}
          transparent
          opacity={isolated ? 0.14 : selected ? 0.22 : 0.16}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* Bold perimeter outline */}
      <Line
        points={perimeter}
        color="#1F2A44"
        opacity={isolated ? 0.96 : 0.88}
        lineWidth={isolated ? 7.5 : selected ? 6.2 : 4.2}
        transparent
        depthWrite={false}
        depthTest
        toneMapped={false}
        fog={false}
        renderOrder={4}
      />
      <Line
        points={perimeter}
        color={zone.borderColor}
        opacity={1}
        lineWidth={isolated ? 4.4 : selected ? 3.6 : 2.5}
        transparent
        depthWrite={false}
        depthTest
        toneMapped={false}
        fog={false}
        renderOrder={5}
      />
      <Line
        points={perimeter}
        color={isolated || selected ? '#F7F3EC' : zone.borderColor}
        opacity={isolated ? 0.82 : selected ? 0.72 : 0.4}
        lineWidth={isolated ? 2.4 : 1.8}
        transparent
        depthWrite={false}
        depthTest={false}
        toneMapped={false}
        fog={false}
        renderOrder={5}
      />

      {/* In Overview phase, show bold 1..15 numbers matching Caty's Slide 7 */}
      {!isolated && (
        <Html center position={badgePosition} zIndexRange={selected ? [20, 19] : [12, 11]}>
          <button
            type="button"
            className="reveal-zone-num"
            data-selected={selected}
            aria-label={`Zona ${zone.zone} · ${zone.name}`}
            style={
              {
                '--zone-fill': zone.fillColor,
                '--zone-border': zone.borderColor,
              } as React.CSSProperties
            }
            onClick={() => onSelectZone?.(zone)}
          >
            {zone.zone}
          </button>
        </Html>
      )}
    </group>
  );
}

function AnimatedRevealStreet({
  item,
  paths,
  animateDraw,
  highlighted,
  quiet,
}: {
  item: RevealStreetItem;
  paths: Vec3[][];
  animateDraw: boolean;
  highlighted: boolean;
  quiet: boolean;
}) {
  const [drawProgress, setDrawProgress] = useState(animateDraw ? 0.04 : 1);
  const progressRef = useRef(animateDraw ? 0.04 : 1);

  useEffect(() => {
    if (animateDraw) {
      progressRef.current = 0.04;
      setDrawProgress(0.04);
    } else {
      progressRef.current = 1;
      setDrawProgress(1);
    }
  }, [animateDraw, item.avenue.number]);

  useFrame((_, delta) => {
    if (!animateDraw || progressRef.current >= 1) return;
    const next = Math.min(1, progressRef.current + delta / 0.85);
    if (next - progressRef.current >= 0.025 || next >= 1) {
      progressRef.current = next;
      setDrawProgress(next);
    }
  });

  const renderedPaths = useMemo(
    () => (drawProgress >= 0.999 ? paths : paths.map(p => slicePolylineByFraction(p, drawProgress))),
    [paths, drawProgress],
  );

  const coreColor = highlighted ? '#F7F3EC' : quiet ? '#E6D9C6' : '#F7F3EC';
  const casingWidth = highlighted ? 9.5 : quiet ? 5.2 : 7.0;
  const coreWidth = highlighted ? 5.2 : quiet ? 2.5 : 3.8;
  const casingOpacity = highlighted ? 0.96 : quiet ? 0.55 : 0.84;
  const coreOpacity = highlighted ? 1 : quiet ? 0.72 : 0.96;

  return (
    <group>
      {renderedPaths.map((pts, idx) => (
        <group key={idx}>
          {/* Dark Azul Tinta casing for crisp aerial legibility */}
          <Line
            points={pts}
            color="#1F2A44"
            lineWidth={casingWidth}
            opacity={casingOpacity}
            transparent
            depthWrite={false}
            depthTest={false}
            toneMapped={false}
            fog={false}
            renderOrder={highlighted ? 12 : 8}
          />
          {/* Subtle Champagne accent halo on active street */}
          {highlighted && (
            <Line
              points={pts}
              color="#A88B5C"
              lineWidth={coreWidth + 2.2}
              opacity={0.78}
              transparent
              depthWrite={false}
              depthTest={false}
              toneMapped={false}
              fog={false}
              renderOrder={13}
            />
          )}
          {/* Pure Hueso white line echoing Caty's Canva deck traced avenues */}
          <Line
            points={pts}
            color={coreColor}
            lineWidth={coreWidth}
            opacity={coreOpacity}
            transparent
            depthWrite={false}
            depthTest={false}
            toneMapped={false}
            fog={false}
            renderOrder={highlighted ? 14 : 9}
          />
        </group>
      ))}
    </group>
  );
}

export function ZoneRevealOverlay3D({
  reveal,
  onChangeZone,
}: {
  reveal: ZoneRevealState;
  onChangeZone: (zone: Zone) => void;
}) {
  const scene = useThree(state => state.scene);
  const [ground, setGround] = useState<Ground>();
  useLayoutEffect(() => {
    const sample = terrainHeight(scene);
    setGround(() => sample);
  }, [scene]);

  const { zone, stepIndex } = reveal;
  const steps = useMemo(() => buildZoneRevealSteps(zone), [zone]);
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? steps[0];
  const streetsList = useMemo(() => getZoneRevealStreets(zone), [zone]);

  // Paired micro-timing: on each 'street' step, the street line begins tracing first,
  // and immediately (after ~280ms) its name label appears right on the street —
  // never waiting for other streets in a separate second phase.
  const [newestLabelReady, setNewestLabelReady] = useState(true);
  useEffect(() => {
    if (step.phase !== 'street') {
      setNewestLabelReady(true);
      return;
    }
    setNewestLabelReady(false);
    const timer = window.setTimeout(() => setNewestLabelReady(true), 280);
    return () => window.clearTimeout(timer);
  }, [zone.zone, step.phase, step.revealedStreets]);

  const streetGeometries = useMemo(
    () =>
      streetsList.map(item => {
        const paths = clipAvenueToZone(item.avenue, zone, ground);
        const [ax, ay, az] = avenuePoint(item.avenue, zone);
        const anchorY = (ground ? ground(ax, az) : ay - ROAD_LIFT) + 2.4;
        return {
          item,
          paths,
          anchor: new Vector3(ax, anchorY, az),
          el: null as HTMLDivElement | null,
        };
      }),
    [streetsList, zone, ground],
  );

  // De-overlap auto-generated street label pills in screen space during paired 'street' steps.
  const projected = useMemo(() => new Vector3(), []);
  const lastLayout = useRef(-1);
  useFrame(({ camera, size, clock }) => {
    if (step.phase !== 'street' || clock.elapsedTime - lastLayout.current < 0.08) return;
    lastLayout.current = clock.elapsedTime;
    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    // Prioritize the newest revealed label first so it always anchors cleanly.
    const visibleItems = streetGeometries.slice(0, step.revealedLabels).reverse();
    for (const entry of visibleItems) {
      const el = entry.el;
      if (!el) continue;
      projected.copy(entry.anchor).project(camera);
      if (Math.abs(projected.z) > 1) {
        el.style.visibility = 'hidden';
        continue;
      }
      el.style.visibility = 'visible';
      const x = (projected.x * size.width) / 2;
      const y = (-projected.y * size.height) / 2;
      const halfW = 92;
      const halfH = 19;
      const fits = (dy: number) =>
        !occupied.some(
          box => Math.abs(box.x - x) < halfW + box.w && Math.abs(box.y - (y + dy)) < halfH + box.h,
        );
      const dy = [0, -38, 38, -76, 76, -114, 114].find(fits) ?? 0;
      occupied.push({ x, y: y + dy, w: halfW, h: halfH });
      el.style.transform = dy ? `translateY(${dy}px)` : '';
    }
  });

  // Stage 0: Whole municipality with all 15 numbered zones
  if (step.phase === 'overview') {
    return (
      <group>
        {zones.map(z => (
          <RevealZoneShape
            key={z.zone}
            zone={z}
            ground={ground}
            isolated={false}
            selected={z.zone === zone.zone}
            onSelectZone={onChangeZone}
          />
        ))}
      </group>
    );
  }

  // Stages 1–3: Isolated zone -> paired street + immediate label one-by-one -> post-streets zone facts
  const visibleStreets = streetGeometries.slice(0, step.revealedStreets);
  const visibleLabels =
    step.phase === 'street'
      ? streetGeometries.slice(
          0,
          newestLabelReady ? step.revealedLabels : Math.max(0, step.revealedLabels - 1),
        )
      : [];

  return (
    <group>
      <RevealZoneShape zone={zone} ground={ground} isolated selected />

      {visibleStreets.map((entry, idx) => {
        const isCurrentStreet = step.phase === 'street' && idx === step.revealedStreets - 1;
        const isQuiet = step.phase === 'facts' || (step.phase === 'street' && !isCurrentStreet);
        return (
          <AnimatedRevealStreet
            key={`${zone.zone}-${entry.item.avenue.number}`}
            item={entry.item}
            paths={entry.paths}
            animateDraw={isCurrentStreet}
            highlighted={isCurrentStreet}
            quiet={isQuiet}
          />
        );
      })}

      {visibleLabels.map((entry, idx) => {
        const isCurrent = idx === step.revealedLabels - 1;
        return (
          <Html
            key={`label-${zone.zone}-${entry.item.avenue.number}`}
            center
            position={entry.anchor}
            zIndexRange={isCurrent ? [24, 23] : [16, 15]}
          >
            <div
              ref={el => {
                entry.el = el;
              }}
              className="reveal-street-pill"
              data-active={isCurrent}
            >
              <span className="reveal-street-pill-index">{idx + 1}</span>
              <span className="reveal-street-pill-name">{entry.item.label}</span>
            </div>
          </Html>
        );
      })}
    </group>
  );
}
