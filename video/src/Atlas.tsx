import { Img, staticFile, spring } from 'remotion';
import {
  fps,
  meta,
  pad,
  streetLabelDelayFrames,
  streetLineFrames,
  zones,
  type Cue,
  type Zone,
} from './model';
import { localPaths, pen, points } from './geometry';
import { ink, linen, paper, ramp } from './theme';

const [w, h] = meta.aerialSizePx;
export const easeCamera = (progress: number) =>
  spring({
    fps,
    frame: progress * 75,
    durationInFrames: 75,
    config: { damping: 24, stiffness: 135, overshootClamping: true },
  });
const polygon = (z: Zone) => 'M' + points(z.polygonAerialPx) + 'Z';
const plate = `M0 0H${w}V${h}H0Z`;
const bounds = zones.map(polygon).join('');

// Shared 15-zone architectural cartography palette matching the 3D website map.
const zonePalette: Record<number, { fill: string; border: string }> = {
  1: { fill: '#9E3B4A', border: '#E48490' },
  2: { fill: '#A68C3B', border: '#E4CC76' },
  3: { fill: '#4668A6', border: '#92B6F0' },
  4: { fill: '#2D7D56', border: '#70D4A0' },
  5: { fill: '#964B7A', border: '#E092C2' },
  6: { fill: '#3880A6', border: '#7CC8EC' },
  7: { fill: '#6A52A4', border: '#B29AF0' },
  8: { fill: '#2B8A84', border: '#74DAD2' },
  9: { fill: '#2B5094', border: '#7CA6F0' },
  10: { fill: '#8B6240', border: '#DCAC82' },
  11: { fill: '#7C4A8A', border: '#CC96DC' },
  12: { fill: '#AE8036', border: '#ECC47A' },
  13: { fill: '#A44452', border: '#EA8E9A' },
  14: { fill: '#8B9238', border: '#D6DD7C' },
  15: { fill: '#2A7A70', border: '#70CEC4' },
};

// Label centers in the landscape overview. Leaders terminate on the actual
// zone centroid, so label widths never alter the geographic position.
const anchors = [
  [1658, 376],
  [1695, 570],
  [1310, 470],
  [1260, 830],
  [927, 527],
  [1480, 217],
  [1050, 211],
  [816, 830],
  [647, 719],
  [570, 557],
  [283, 753],
  [718, 211],
  [263, 345],
  [270, 206],
  [215, 583],
];
function Labels({
  tall,
  opacity,
  episode,
  highlight,
}: {
  tall: boolean;
  opacity: number;
  episode: number;
  highlight: number;
}) {
  const s = tall ? 1080 / w : 0.5;
  return (
    <svg
      width={tall ? 1080 : 1920}
      height={tall ? 1920 : 1080}
      style={{ position: 'absolute', opacity }}
    >
      {!tall &&
        zones.map(({ zone, centerAerialPx: [x, y] }) => {
          const [cx, cy] = anchors[zone - 1];
          const [px, py] = zone === 14 ? [495, 278] : [x * s, y * s];
          const d = `M${px} ${py} L${cx} ${cy}`;
          return (
            <g key={zone}>
              <path d={d} stroke={ink} strokeWidth={6} />
              <path d={d} stroke={paper} strokeWidth={2} />
              <circle cx={px} cy={py} r={8} stroke={ink} strokeWidth={3} fill={paper} />
            </g>
          );
        })}
      {zones.map((z) => {
        const [x, y] = z.centerAerialPx;
        const [cx, cy] = anchors[z.zone - 1];
        const active = z.episode === episode && highlight > 0;
        const lines = (z.zone === 2 ? 'Campestre / Ant. Camino / San Agustín' : z.shortName).split(
          ' / ',
        );
        const width =
          [290, 274, 252, 354, 304, 360, 226, 320, 242, 229, 291, 284, 304, 393, 321][z.zone - 1] +
          64;
        const height = Math.max(72, lines.length * 40 + 18);
        return (
          <g
            key={z.zone}
            transform={tall ? `translate(${x * s} ${y * s + 242})` : `translate(${cx} ${cy})`}
          >
            {!tall && (
              <>
                <rect
                  x={-width / 2}
                  y={-height / 2}
                  width={width}
                  height={height}
                  rx={14}
                  fill={ink}
                  fillOpacity=".95"
                  stroke={paper}
                  strokeWidth={active ? 3 : 1}
                  strokeOpacity={active ? highlight : 0.26}
                />
                <text
                  textAnchor="middle"
                  fontSize={36}
                  fontWeight={500}
                  fill={paper}
                  letterSpacing="-.025em"
                >
                  {lines.map((line, i) => (
                    <tspan key={i} x={31} y={12 + 40 * (i - (lines.length - 1) / 2)}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </>
            )}
            <g transform={`translate(${tall ? 0 : 38 - width / 2} 0)`}>
              <circle r={26} fill={paper} stroke={ink} strokeWidth={3} />
              <text
                textAnchor="middle"
                y={12}
                fontSize={36}
                letterSpacing="-.045em"
                fontWeight={700}
                fill={ink}
              >
                {z.zone}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
function streetRuns(zone: Zone, cue: Cue, scale: number) {
  // The north and south ends meet the title and credit bars. Limit
  // overscan there. Keep only road branches that enter the zone crop.
  const box = zone.bboxAerialPx;
  const lateral = (zone.zone === 3 ? 112 : 76) / scale;
  const top = (zone.zone === 3 ? 32 : 35) / scale;
  const bottom = (zone.zone === 3 ? 106 : 37) / scale;
  const local = cue.paths.filter((path, i) => i === 0 || localPaths([path], box, 15).length);
  const runs = localPaths(
    local,
    {
      ...box,
      minX: box.minX - lateral,
      maxX: box.maxX + lateral,
      minY: box.minY - top,
      maxY: box.maxY + bottom,
    },
    0,
  );
  if (!runs.length) throw new Error('Trazo fuera de la zona: ' + cue.name);
  return runs;
}

function StreetNameTag({
  x,
  y,
  index,
  name,
  scale,
  active,
  opacity,
}: {
  x: number;
  y: number;
  index: number;
  name: string;
  scale: number;
  active: boolean;
  opacity: number;
}) {
  if (opacity <= 0.01) return null;
  const compact = name.split(' / ')[0].replace('Calzada ', 'Calz. ');
  const fontSize = active ? 32 : 25;
  const approxWidth = Math.max(170, compact.length * (active ? 19.5 : 15.5) + 84);
  const height = active ? 58 : 44;
  const badgeR = active ? 20 : 16;
  const riseY = (1 - opacity) * 10;
  return (
    <g
      transform={`translate(${x} ${y}) scale(${1 / scale}) translate(0 ${riseY - (active ? 34 : 26)})`}
      opacity={opacity}
    >
      <rect
        x={-approxWidth / 2}
        y={-height / 2}
        width={approxWidth}
        height={height}
        rx={height / 2}
        fill={ink}
        fillOpacity={active ? 0.96 : 0.88}
        stroke={active ? '#E2C382' : linen}
        strokeWidth={active ? 3 : 1.8}
      />
      <circle
        cx={-approxWidth / 2 + badgeR + 10}
        cy={0}
        r={badgeR}
        fill={active ? '#E2C382' : paper}
      />
      <text
        x={-approxWidth / 2 + badgeR + 10}
        y={active ? 10 : 8}
        textAnchor="middle"
        fontSize={active ? 22 : 18}
        fontWeight={700}
        fill={ink}
      >
        {pad(index + 1)}
      </text>
      <text
        x={18}
        y={active ? 11 : 9}
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight={active ? 600 : 500}
        fill={paper}
        letterSpacing="-.015em"
      >
        {compact}
      </text>
    </g>
  );
}

function labelAnchor(run: ReturnType<typeof localPaths>[number], zone: Zone) {
  // Prefer the point along the traced street closest to the zone's visual center
  // (stays comfortably away from the bottom-right camera circle in 16:9).
  const [zx, zy] = zone.centerAerialPx;
  let best = pen(run, 0.5);
  let bestDist = Infinity;
  for (let t = 0.2; t <= 0.78; t += 0.06) {
    const [px, py] = pen(run, t);
    const d = Math.hypot(px - zx, py - zy);
    if (d < bestDist) {
      bestDist = d;
      best = [px, py];
    }
  }
  return best;
}

/**
 * Paired street-line + immediate on-map street label reveal:
 * Each street draws onto the map and immediately shows its name pill on the street,
 * then stays subtly visible with its label while the next street + label reveals.
 * Never two-phase (no unlabeled-streets pass followed by a labels pass).
 */
function StreetRevealLayer({
  zone,
  list,
  activeIndex,
  cueFrame,
  scale,
}: {
  zone: Zone;
  list: Cue[];
  activeIndex: number;
  cueFrame: number;
  scale: number;
}) {
  if (activeIndex < 0) return null;
  const showingFacts = activeIndex >= list.length;
  const visibleCount = Math.min(list.length, activeIndex + 1);
  const items = list.slice(0, visibleCount).map((cue, idx) => ({
    cue,
    idx,
    isActive: idx === activeIndex && !showingFacts,
    runs: streetRuns(zone, cue, scale),
  }));

  return (
    <g>
      {items.map(({ cue, idx, isActive, runs }) => {
        const progress = isActive ? ramp(cueFrame, 0, streetLineFrames) : 1;
        const [cx, cy] = pen(runs[0], progress);
        const pulse = (cueFrame % 29) / 29;
        const lineOpacity = isActive ? ramp(cueFrame, 0, 5) : 0.68;
        return (
          <g
            key={`line-${cue.streetNumber}-${idx}`}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={lineOpacity}
          >
            {(isActive
              ? [
                  [27, 0.25, '#E2C382'],
                  [16, 0.85, ink],
                  [9, 1, paper],
                ]
              : [
                  [14, 0.72, ink],
                  [6.5, 0.9, paper],
                ]
            ).map(([width, opacity, color]) => (
              <g
                key={String(width)}
                stroke={String(color)}
                strokeWidth={Number(width) / scale}
                opacity={Number(opacity)}
              >
                {runs.map(({ path, total }, i) => (
                  <polyline
                    key={i}
                    points={points(path)}
                    strokeDasharray={total}
                    strokeDashoffset={total * (1 - progress)}
                  />
                ))}
              </g>
            ))}
            {isActive && progress < 0.99 && (
              <g transform={`translate(${cx} ${cy}) scale(${1 / scale})`}>
                <circle
                  r={15 + pulse * 25}
                  stroke={paper}
                  strokeWidth={4}
                  opacity={1 - pulse}
                />
                <circle r={14} stroke={ink} strokeWidth={5} fill={paper} />
              </g>
            )}
          </g>
        );
      })}

      {/* Labels render above all polylines while streets are revealing, and step aside when ZoneFactsCard opens. */}
      {!showingFacts &&
        items.map(({ cue, idx, isActive, runs }) => {
          const [lx, ly] = labelAnchor(runs[0], zone);
          const labelOpacity = isActive
            ? ramp(cueFrame, streetLabelDelayFrames, streetLabelDelayFrames + 12)
            : 0.86;
          return (
            <StreetNameTag
              key={`label-${cue.streetNumber}-${idx}`}
              x={lx}
              y={ly}
              index={idx}
              name={cue.name}
              scale={scale}
              active={isActive}
              opacity={labelOpacity}
            />
          );
        })}
    </g>
  );
}

export function Atlas({
  width,
  height,
  zone,
  frame,
  focus,
  episode,
  list,
  activeIndex,
  cueFrame,
}: {
  width: number;
  height: number;
  zone?: Zone;
  frame: number;
  focus: number;
  episode: number;
  list: Cue[];
  activeIndex: number;
  cueFrame: number;
}) {
  const tall = height > width;
  const box = zone?.bboxAerialPx;
  const scale0 = width / w;
  const scale1 = box
    ? Math.min(
        (tall ? 910 : 890) / box.width,
        (zone?.zone === 3 ? (tall ? 438 : 550) : tall ? 514 : 623) / box.height,
      )
    : scale0;
  const scale = scale0 + (scale1 - scale0) * focus;
  const tx = box
    ? Math.min(
        0,
        Math.max(width - w * scale1, (tall ? 540 : 1148) - ((box.minX + box.maxX) * scale1) / 2),
      )
    : 0;
  const ty = box
    ? (tall ? 516 : 498) - (zone?.zone === 3 ? 26 : 0) - ((box.minY + box.maxY) * scale1) / 2
    : 0;
  const highlight = zone ? focus : ramp(frame, 190, 242);
  const chosen = zone ? [zone] : zones.filter((z) => z.episode === episode);
  return (
    <div style={{ position: 'absolute', inset: 0, background: ink, overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          width: w,
          height: h,
          transformOrigin: '0 0',
          willChange: 'transform',
          transform: `translate(${tx * focus}px,${(tall ? 242 : 0) * (1 - focus) + ty * focus}px) scale(${scale})`,
        }}
      >
        <Img
          src={staticFile('san-pedro-aerial-4k.jpg')}
          style={{
            position: 'absolute',
            width: w,
            height: h,
            filter: 'contrast(1.06) saturate(0.88) brightness(0.95)',
          }}
        />
        <svg width={w} height={h} style={{ position: 'absolute' }}>
          <path fillRule="evenodd" d={plate + bounds} fill={ink} opacity={0.46 * (1 - highlight)} />
          {zones.map((z) => {
            const tone = zonePalette[z.zone] ?? { fill: z.color, border: paper };
            const isChosen = chosen.some((c) => c.zone === z.zone);
            const fillOpacity =
              highlight > 0
                ? isChosen
                  ? 0.26 * highlight + 0.24 * (1 - highlight)
                  : 0.24 * (1 - highlight)
                : 0.24;
            return (
              <path
                key={`fill-${z.zone}`}
                d={polygon(z)}
                fill={tone.fill}
                fillOpacity={fillOpacity}
              />
            );
          })}
          {highlight > 0 && (
            <path
              fillRule="evenodd"
              d={plate + chosen.map(polygon).join('')}
              fill={ink}
              opacity={0.62 * highlight}
            />
          )}
          <g strokeLinejoin="round" fill="none">
            <path
              d={bounds}
              stroke={ink}
              strokeWidth={8 / scale}
              opacity={0.82 * (1 - highlight * 0.6)}
            />
            {zones.map((z) => {
              const tone = zonePalette[z.zone] ?? { fill: z.color, border: paper };
              return (
                <path
                  key={`border-${z.zone}`}
                  d={polygon(z)}
                  stroke={tone.border}
                  strokeWidth={3.2 / scale}
                  opacity={1 - 0.72 * highlight}
                />
              );
            })}
            {highlight > 0 &&
              chosen.map((z) => {
                const tone = zonePalette[z.zone] ?? { fill: z.color, border: paper };
                return (
                  <g key={z.zone} opacity={highlight}>
                    <path d={polygon(z)} stroke={ink} strokeWidth={12 / scale} opacity=".72" />
                    <path d={polygon(z)} stroke={tone.border} strokeWidth={5.5 / scale} />
                    <path d={polygon(z)} stroke={paper} strokeWidth={2 / scale} />
                  </g>
                );
              })}
          </g>
          {zone && list.length > 0 && (
            <StreetRevealLayer
              zone={zone}
              list={list}
              activeIndex={activeIndex}
              cueFrame={cueFrame}
              scale={scale}
            />
          )}
        </svg>
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: tall
            ? 'linear-gradient(180deg,#1f2a44 10%,transparent 15%,transparent 38%, #1f2a44 45%),radial-gradient(ellipse at 50% 29%, transparent 16%, #111d32aa 60%)'
            : 'radial-gradient(ellipse at center,transparent 38%,rgba(13,24,47,.55) 95%)',
        }}
      />
      {focus < 0.25 && (
        <Labels tall={tall} episode={episode} highlight={highlight} opacity={1 - focus * 4} />
      )}
    </div>
  );
}
