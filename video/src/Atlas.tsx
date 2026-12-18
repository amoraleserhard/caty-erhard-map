import { Img, staticFile, spring } from 'remotion';
import {
  streetTraceFrames,
  type timeline,
  cueFrames,
  fps,
  meta,
  zones,
  type Cue,
  type Zone,
} from './model';
import { deckGeometry, localPaths, pen, points, streetAnchor } from './geometry';
import { champagne, linen, ink, paper, ramp } from './theme';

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

type Plan = ReturnType<typeof timeline>;
type Runs = ReturnType<typeof localPaths>;

function StreetPills({
  zone,
  plan,
  runs,
  index,
  scale,
  tx,
  ty,
  tall,
}: {
  zone: Zone;
  plan: Plan;
  runs: Runs[];
  index: number;
  scale: number;
  tx: number;
  ty: number;
  tall: boolean;
}) {
  // Assign the nearest free row in reveal order. Earlier pills never move.
  const rows = Array.from({ length: 9 }, (_, i) => (tall ? 248 + i * 62 : 180 + i * 82));
  const left = tall ? 28 : 712;
  const right = tall ? 1052 : 1500;
  return (
    <svg width={tall ? 1080 : 1920} height={tall ? 1920 : 1080} style={{ position: 'absolute' }}>
      {plan.list.slice(0, index + 1).map(({ name: cueName }, i) => {
        const run = runs[i][0];
        if (!run) return null;
        const [x, y] = streetAnchor(runs[i], zone.polygonAerialPx);
        const ax = x * scale + tx,
          ay = y * scale + ty;
        const name = cueName
          .split(' / ')[0]
          .replace('Antiguo Camino a San Agustín', 'Ant. Camino a San Agustín');
        const width = Math.min(right - left, name.length * 21 + 48);
        const cx = Math.max(left + width / 2, Math.min(right - width / 2, ax));
        rows.sort((a, b) => Math.abs(a - ay) - Math.abs(b - ay));
        const cy = rows.shift()!;
        return (
          <g key={i} opacity={i === index ? 1 : 0.76}>
            <path d={`M${ax} ${ay} L${cx} ${cy}`} stroke={paper} strokeWidth={3} />
            <circle cx={ax} cy={ay} r={6} fill={paper} stroke={ink} strokeWidth={2} />
            <rect
              x={cx - width / 2}
              y={cy - 27}
              width={width}
              height={54}
              rx={27}
              fill={ink}
              stroke={champagne}
              strokeWidth={2}
            />
            <text
              x={cx}
              y={cy + 12}
              textAnchor="middle"
              fill={paper}
              fontSize={36}
              fontWeight={600}
            >
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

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
function Trace({
  zone,
  cue,
  frame,
  scale,
  clipped,
  active,
  traceLength = streetTraceFrames,
}: {
  clipped?: Runs;
  active?: boolean;
  traceLength?: number;
  zone: Zone;
  cue: Cue;
  frame: number;
  scale: number;
}) {
  // The north and south ends meet the title and credit bars. Limit
  // overscan there. Keep only road branches that enter the zone crop.
  const box = zone.bboxAerialPx;
  const lateral = (zone.zone === 3 ? 112 : 76) / scale;
  const top = (zone.zone === 3 ? 32 : 35) / scale;
  const bottom = (zone.zone === 3 ? 106 : 37) / scale;
  const local = cue.paths.filter((path, i) => i === 0 || localPaths([path], box, 15).length);
  let runs =
    clipped ??
    localPaths(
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
  if (!runs.length) runs = deckGeometry(zone, [cue]).runs[0];
  if (!runs.length) return null;
  const progress = ramp(frame, 0, clipped ? traceLength : 57);
  const [cx, cy] = pen(runs[0], progress);
  const pulse = (frame % 29) / 29;
  return (
    <g
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={
        clipped
          ? active === false
            ? 0.65
            : 1
          : ramp(frame, 0, 5) * (1 - ramp(frame, cueFrames - 5, cueFrames))
      }
    >
      {[
        [active ? 18 : 27, active ? 1 : 0.25, active ? champagne : paper],
        [16, 0.8, ink],
        [active === false ? 6 : 9, 1, active === false ? linen : paper],
      ].map(([width, opacity, color]) => (
        <g key={width} stroke={String(color)} strokeWidth={Number(width) / scale} opacity={opacity}>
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
      {(!clipped || progress < 1) && (
        <g transform={`translate(${cx} ${cy}) scale(${1 / scale})`}>
          <circle r={15 + pulse * 25} stroke={paper} strokeWidth={4} opacity={1 - pulse} />
          <circle r={14} stroke={ink} strokeWidth={5} fill={paper} />
        </g>
      )}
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
  cue,
  cueFrame,
  deck,
  index,
  showingFacts = false,
}: {
  deck?: Plan;
  index: number;
  showingFacts?: boolean;
  width: number;
  height: number;
  zone?: Zone;
  frame: number;
  focus: number;
  episode: number;
  cue?: Cue;
  cueFrame: number;
}) {
  const tall = height > width;
  const geometry = zone && deck ? deckGeometry(zone, deck.list) : undefined;
  const traceIndex = deck ? deck.traces.filter((t) => t <= frame).length - 1 : index;
  const box = geometry?.box ?? zone?.bboxAerialPx;
  const scale0 = deck && !tall ? 0.38 : width / w;
  const startX = (width - w * scale0) / 2;
  const startY = tall ? 242 : deck ? 120 : 0;
  const scale1 = box
    ? Math.min(
        (deck ? (tall ? 960 : 760) : tall ? 910 : 890) / box.width,
        (deck ? (tall ? 520 : 686) : zone?.zone === 3 ? (tall ? 438 : 550) : tall ? 514 : 623) /
          box.height,
      )
    : scale0;
  const scale = scale0 + (scale1 - scale0) * focus;
  const tx = box
    ? deck
      ? (tall ? 540 : 1106) - ((box.minX + box.maxX) * scale1) / 2
      : Math.min(
          0,
          Math.max(width - w * scale1, (tall ? 540 : 1148) - ((box.minX + box.maxX) * scale1) / 2),
        )
    : 0;
  const ty = box
    ? (deck ? 494 : tall ? 516 : 498) -
      (!deck && zone?.zone === 3 ? 26 : 0) -
      ((box.minY + box.maxY) * scale1) / 2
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
          transform: `translate(${startX * (1 - focus) + tx * focus}px,${startY * (1 - focus) + ty * focus}px) scale(${scale})`,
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
                fill={isChosen && highlight ? linen : z.zone % 2 ? ink : linen}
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
              opacity={0.82 * (1 - highlight)}
            />
            {zones.map((z) => {
              return (
                <path
                  key={`border-${z.zone}`}
                  d={polygon(z)}
                  stroke={paper}
                  strokeWidth={3.2 / scale}
                  opacity={1 - highlight}
                />
              );
            })}
            {highlight > 0 &&
              chosen.map((z) => {
                return (
                  <g key={z.zone} opacity={highlight}>
                    <path d={polygon(z)} stroke={ink} strokeWidth={12 / scale} opacity=".72" />
                    <path d={polygon(z)} stroke={paper} strokeWidth={5.5 / scale} />
                  </g>
                );
              })}
          </g>
          {zone &&
            deck &&
            geometry &&
            deck.list
              .map((_, i) => i)
              .sort((a, b) => Number(a === traceIndex) - Number(b === traceIndex))
              .map((i) => {
                const street = deck.list[i];
                const elapsed = frame - deck.traces[i];
                if (elapsed < 0) return null;
                return (
                  <Trace
                    key={i}
                    zone={zone}
                    cue={street}
                    clipped={geometry.runs[i]}
                    active={showingFacts ? false : traceIndex === i}
                    frame={elapsed}
                    scale={scale}
                    traceLength={Math.min(
                      streetTraceFrames,
                      (deck.traces[i + 1] ?? deck.factsStart) - deck.traces[i],
                    )}
                  />
                );
              })}
          {!deck && zone && cue && <Trace zone={zone} cue={cue} frame={cueFrame} scale={scale} />}
        </svg>
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: tall
            ? 'linear-gradient(180deg,#1f2a44 10%,transparent 15%,transparent 38%, #1f2a44 45%),radial-gradient(ellipse at 50% 29%, transparent 16%, #1F2A44aa 60%)'
            : 'radial-gradient(ellipse at center,transparent 38%,rgba(31,42,68,.55) 95%)',
        }}
      />
      {zone && deck && geometry && index >= 0 && !showingFacts && (
        <StreetPills
          zone={zone}
          plan={deck}
          runs={geometry.runs}
          {...{ index, scale, tx, ty, tall }}
        />
      )}
      {deck && focus < 0.25 && (
        <svg width={width} height={height} style={{ position: 'absolute', opacity: 1 - focus * 4 }}>
          {zones.map(({ zone: id, centerAerialPx: [x, y] }) => (
            <g key={id} transform={`translate(${startX + x * scale0} ${startY + y * scale0})`}>
              <circle r={28} fill={paper} stroke={ink} strokeWidth={3} />
              <text textAnchor="middle" y={12} fontSize={36} fontWeight={700} fill={ink}>
                {id}
              </text>
            </g>
          ))}
        </svg>
      )}
      {!deck && focus < 0.25 && (
        <Labels tall={tall} episode={episode} highlight={highlight} opacity={1 - focus * 4} />
      )}
    </div>
  );
}
