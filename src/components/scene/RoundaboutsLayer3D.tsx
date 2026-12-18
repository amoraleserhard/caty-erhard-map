import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Language } from '../../data/listings';
import { sanPedroCrossings, type SanPedroCrossing } from '../../data/sanPedroCrossings';
import { terrainHeight } from './LivingCity3D';

interface RoundaboutsLayerProps {
  lang: Language;
  selectedId?: string;
  onSelectCrossing: (crossing: SanPedroCrossing) => void;
}

type GroundSampler = ReturnType<typeof terrainHeight>;

function RoundaboutGeometry({
  crossing,
  groundY,
  active,
  onSelect,
  onHover,
}: {
  crossing: SanPedroCrossing;
  groundY: number;
  active: boolean;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const r = crossing.radius;
  const isSignature = crossing.id === 'rotonda-calzadas';
  const yBase = groundY + 0.24;

  // Build crisp circular ring points for the architectural highlight
  const outerRingPoints = useMemo(() => {
    const segs = 64;
    const rad = r + (isSignature ? 3.2 : 2.1);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * rad, yBase + 0.34, Math.sin(a) * rad]);
    }
    return pts;
  }, [r, isSignature, yBase]);

  const innerCurbPoints = useMemo(() => {
    const segs = 48;
    const rad = Math.max(2.1, r * 0.62);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * rad, yBase + 0.36, Math.sin(a) * rad]);
    }
    return pts;
  }, [r, yBase]);

  const islandRadius = Math.max(1.9, r * 0.58);
  const roadInner = islandRadius + 0.35;
  const roadOuter = r + 1.65;

  return (
    <group position={[crossing.worldPos[0], 0, crossing.worldPos[2]]}>
      {/* Paved circular roundabout roadway ring */}
      <mesh
        rotation-x={-Math.PI / 2}
        position-y={yBase}
        renderOrder={3}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 3) onSelect();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(false);
        }}
      >
        <ringGeometry args={[roadInner, roadOuter, 64]} />
        <meshStandardMaterial
          color="#3A4252"
          roughness={0.86}
          metalness={0.04}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* Architectural Lino limestone curb around central island */}
      <mesh position-y={yBase + 0.16} renderOrder={4}>
        <cylinderGeometry args={[islandRadius + 0.35, islandRadius + 0.48, 0.32, 48]} />
        <meshStandardMaterial color="#E6D9C6" roughness={0.78} metalness={0.04} />
      </mesh>

      {/* Landscaped green central island */}
      <mesh position-y={yBase + 0.28} renderOrder={5}>
        <cylinderGeometry args={[islandRadius - 0.12, islandRadius, 0.24, 48]} />
        <meshStandardMaterial color={isSignature ? '#4F6D4F' : '#567255'} roughness={0.92} metalness={0} />
      </mesh>

      {/* Sculptural limestone & champagne center monument plinth (prominent on Rotonda de las Calzadas) */}
      <mesh position-y={yBase + (isSignature ? 0.58 : 0.44)} renderOrder={6}>
        <cylinderGeometry
          args={[
            isSignature ? islandRadius * 0.28 : islandRadius * 0.24,
            isSignature ? islandRadius * 0.36 : islandRadius * 0.3,
            isSignature ? 0.5 : 0.26,
            32,
          ]}
        />
        <meshStandardMaterial
          color={active ? '#A88B5C' : '#F7F3EC'}
          roughness={0.55}
          metalness={0.12}
        />
      </mesh>
      {isSignature && (
        <mesh rotation-x={-Math.PI / 2} position-y={yBase + 0.86} renderOrder={7}>
          <ringGeometry args={[islandRadius * 0.16, islandRadius * 0.26, 32]} />
          <meshBasicMaterial color="#A88B5C" toneMapped={false} />
        </mesh>
      )}

      {/* High-visibility outer architectural halo so the roundabout silhouette reads clearly even from overview */}
      <Line
        points={outerRingPoints}
        color={active ? '#F7F3EC' : isSignature ? '#F7F3EC' : '#E6D9C6'}
        lineWidth={active ? 3.2 : isSignature ? 2.6 : 1.7}
        opacity={active ? 1 : isSignature ? 0.94 : 0.78}
        transparent
        depthWrite={false}
        depthTest
        fog={false}
        renderOrder={8}
      />
      <Line
        points={innerCurbPoints}
        color="#A88B5C"
        lineWidth={active ? 2.2 : isSignature ? 1.8 : 1.2}
        opacity={active ? 0.96 : 0.84}
        transparent
        depthWrite={false}
        depthTest
        fog={false}
        renderOrder={8}
      />
    </group>
  );
}

function CrossingMarkerGeometry({
  crossing,
  groundY,
  active,
  visible,
  onSelect,
  onHover,
}: {
  crossing: SanPedroCrossing;
  groundY: number;
  active: boolean;
  visible: boolean;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const yBase = groundY + 0.36;
  const ringPoints = useMemo(() => {
    const segs = 32;
    const rad = active ? 6.2 : 4.8;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * rad, yBase, Math.sin(a) * rad]);
    }
    return pts;
  }, [active, yBase]);

  if (!visible && !active) return null;

  return (
    <group position={[crossing.worldPos[0], 0, crossing.worldPos[2]]}>
      <mesh
        rotation-x={-Math.PI / 2}
        position-y={yBase}
        renderOrder={7}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 3) onSelect();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(false);
        }}
      >
        <ringGeometry args={[2.2, 4.4, 32]} />
        <meshBasicMaterial
          color={active ? '#A88B5C' : '#F7F3EC'}
          opacity={active ? 0.55 : 0.28}
          transparent
          depthWrite={false}
          fog={false}
        />
      </mesh>
      <Line
        points={ringPoints}
        color={active ? '#A88B5C' : '#F7F3EC'}
        lineWidth={active ? 2.4 : 1.5}
        opacity={active ? 0.96 : 0.72}
        transparent
        depthWrite={false}
        depthTest
        fog={false}
        renderOrder={8}
      />
    </group>
  );
}

function CrossingCallout({
  crossing,
  groundY,
  lang,
  selected,
  hovered,
  showCallout,
  compact,
  onSelect,
  onHover,
}: {
  crossing: SanPedroCrossing;
  groundY: number;
  lang: Language;
  selected: boolean;
  hovered: boolean;
  showCallout: boolean;
  compact: boolean;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const [cx, , cz] = crossing.worldPos;
  const [ox, oz] = crossing.calloutOffset;
  const active = selected || hovered;

  // Compute leader line from outer rim of the roundabout/crossing to the offset callout anchor
  // so the pill NEVER sits on top of the roundabout itself.
  const leaderPoints = useMemo<[number, number, number][]>(() => {
    const len = Math.hypot(ox, oz) || 1;
    const ux = ox / len;
    const uz = oz / len;
    const startR = crossing.kind === 'roundabout' ? crossing.radius + 3.0 : 5.2;
    const sx = cx + ux * startR;
    const sz = cz + uz * startR;
    const ex = cx + ox;
    const ez = cz + oz;
    return [
      [sx, groundY + 0.55, sz],
      [ex, groundY + 7.2, ez],
    ];
  }, [cx, cz, ox, oz, crossing.kind, crossing.radius, groundY]);

  if (!showCallout && !active) return null;

  const anchor: [number, number, number] = [cx + ox, groundY + 7.5, cz + oz];
  const subtitle = lang === 'es' ? crossing.streetsLabel : crossing.streetsLabelEn;
  const expanded = active || (!compact && Boolean(crossing.featured));

  return (
    <group>
      <Line
        points={leaderPoints}
        color={active ? '#A88B5C' : '#F7F3EC'}
        lineWidth={active ? 1.8 : 1.2}
        opacity={active ? 0.96 : 0.78}
        transparent
        depthWrite={false}
        depthTest
        fog={false}
        renderOrder={9}
      />
      <Html center position={anchor} zIndexRange={active ? [21, 20] : [13, 12]}>
        <button
          type="button"
          className="crossing-callout"
          data-kind={crossing.kind}
          data-featured={Boolean(crossing.featured)}
          data-expanded={Boolean(expanded)}
          title={`${crossing.name} · ${subtitle}`}
          aria-label={`${crossing.name} · ${subtitle}`}
          aria-pressed={selected}
          onPointerEnter={() => onHover(true)}
          onPointerLeave={() => onHover(false)}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          <span className="crossing-dot" aria-hidden="true" />
          <span className="crossing-text">
            <strong>{crossing.name}</strong>
            <small>{subtitle}</small>
          </span>
        </button>
      </Html>
    </group>
  );
}

export function RoundaboutsLayer3D({ lang, selectedId, onSelectCrossing }: RoundaboutsLayerProps) {
  const scene = useThree((state) => state.scene);
  const [ground, setGround] = useState<GroundSampler>();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [detailTier, setDetailTier] = useState<'overview' | 'mid' | 'close'>('overview');
  const tierRef = useRef<'overview' | 'mid' | 'close'>('overview');

  useLayoutEffect(() => {
    const sampler = terrainHeight(scene);
    setGround(() => sampler);
  }, [scene]);

  useFrame(({ camera }) => {
    const y = camera.position.y;
    const next: 'overview' | 'mid' | 'close' = y < 380 ? 'close' : y < 860 ? 'mid' : 'overview';
    if (next !== tierRef.current) {
      tierRef.current = next;
      setDetailTier(next);
    }
  });

  const groundHeights = useMemo(
    () =>
      sanPedroCrossings.map((c) => {
        if (!ground) return c.worldPos[1];
        const sampled = ground(c.worldPos[0], c.worldPos[2]);
        return Number.isFinite(sampled) ? sampled : c.worldPos[1];
      }),
    [ground]
  );

  return (
    <group name="san-pedro-roundabouts-and-crossings">
      {sanPedroCrossings.map((crossing, idx) => {
        const groundY = groundHeights[idx];
        const selected = selectedId === crossing.id;
        const hovered = hoveredId === crossing.id;
        const active = selected || hovered;

        // At city-wide overview: show all 6 roundabout 3D geometries clearly + offset callout for Rotonda de las Calzadas.
        // At mid zoom: also show callouts for the other 5 roundabouts and markers for iconic crossings.
        // At close zoom: show all roundabout and crossing callouts cleanly offset from the junction.
        const showCrossingGeometry = crossing.kind === 'crossing' && detailTier !== 'overview';
        const showCallout =
          Boolean(crossing.featured) ||
          (crossing.kind === 'roundabout' && detailTier !== 'overview') ||
          (crossing.kind === 'crossing' && detailTier === 'close');

        return (
          <group key={crossing.id}>
            {crossing.kind === 'roundabout' ? (
              <RoundaboutGeometry
                crossing={crossing}
                groundY={groundY}
                active={active}
                onSelect={() => onSelectCrossing(crossing)}
                onHover={(h) => setHoveredId(h ? crossing.id : null)}
              />
            ) : (
              <CrossingMarkerGeometry
                crossing={crossing}
                groundY={groundY}
                active={active}
                visible={showCrossingGeometry}
                onSelect={() => onSelectCrossing(crossing)}
                onHover={(h) => setHoveredId(h ? crossing.id : null)}
              />
            )}
            <CrossingCallout
              crossing={crossing}
              groundY={groundY}
              lang={lang}
              selected={selected}
              hovered={hovered}
              showCallout={showCallout}
              compact={detailTier === 'overview'}
              onSelect={() => onSelectCrossing(crossing)}
              onHover={(h) => setHoveredId(h ? crossing.id : null)}
            />
          </group>
        );
      })}
    </group>
  );
}
