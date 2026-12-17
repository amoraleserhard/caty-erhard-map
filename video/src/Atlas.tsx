import { Easing, interpolate } from 'remotion';
import { landmarks, meta, streets, zones, type Cue, type Zone } from './model';
import { localPath, pen, points } from './geometry';
import { ink, linen, paper, ramp, rise } from './theme';

const [mapWidth, mapHeight] = meta.slideSizePx;
const river =
  'M-300 397 Q-35 345 73 356 T288 304 C470 270 504 160 625 188 S773 228 850 163 S1020 174 1160 164 S1390 96 1740 94';
const landforms = Array.from({ length: 34 }, (_, i) => {
  const y = i * 9;
  return `M-400 ${665 + y} Q-45 ${516 + y * 1.3} 142 ${570 + y}
    T411 ${581 + y * 1.2} C478 ${557 + y} 515 ${665 + y * 1.35} 641 ${632 + y}
    S825 ${836 + y * 0.8} 960 ${744 + y} S1111 ${807 + y} 1248 ${665 + y}
    S1497 ${545 + y * 1.2} 1800 ${530 + y}`;
});

function Landscape() {
  return (
    <>
      <defs>
        <pattern id="survey" width="88" height="88" patternUnits="userSpaceOnUse">
          <path
            d="M0 5V0H5 M83 0H88V5 M88 83V88H83 M5 88H0V83"
            stroke={ink}
            opacity=".15"
            fill="none"
          />
        </pattern>
        <pattern
          id="park"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(32)"
        >
          <rect width="6" height="6" fill={linen} />
          <path d="M1 0V6" stroke={ink} opacity=".36" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect
        x="-600"
        y="-300"
        width={mapWidth + 1200}
        height={mapHeight + 600}
        fill="url(#survey)"
      />
      <g fill="none" stroke={ink}>
        {landforms.map((d, i) => (
          <path
            key={i}
            d={d}
            opacity={i % 5 === 0 ? 0.16 : 0.085}
            strokeWidth={i % 5 === 0 ? 1.4 : 0.85}
          />
        ))}
        <path d={river} strokeWidth="15" opacity=".11" />
        <path d={river} strokeWidth="1.2" opacity=".18" transform="translate(0 -11)" />
        <path d={river} strokeWidth="1.2" opacity=".18" transform="translate(0 11)" />
      </g>
    </>
  );
}

function Parks() {
  return (
    <g fill="url(#park)" stroke={paper} strokeWidth="1.4" opacity=".8">
      {landmarks
        .filter((l) => ['club-campestre', 'parque-rufino-tamayo'].includes(l.id))
        .map((l) => (
          <path
            key={l.id}
            transform={`translate(${l.px.join(' ')})`}
            d={
              l.id === 'club-campestre'
                ? 'M-45 -21 Q-43 -51 -15 -48 L34 -30 Q51 -22 31 -7 L5 -12 Q-7 -7 19 9 T30 37 L-3 48 Q-23 41 -17 9 L-34 1Z'
                : 'M-25 -23 Q-7 -35 6 -19 L27 -5 Q30 8 14 7 L4 30 Q-7 42 -13 18 L-9 1Z'
            }
          />
        ))}
    </g>
  );
}

function Trace({
  zone,
  cue,
  frame,
  scale,
}: {
  zone: Zone;
  cue: Cue;
  frame: number;
  scale: number;
}) {
  const path = localPath(cue.path, zone.bboxPx);
  const progress = 1 - Math.pow(1 - ramp(frame, 0, 46), 2);
  const [x, y] = pen(path, progress);
  return (
    <g opacity={ramp(frame, 0, 6)} strokeLinejoin="round" strokeLinecap="round">
      <g fill="none" strokeDasharray="1 1" strokeDashoffset={1 - progress}>
        {(
          [
            [32, ink, 0.12],
            [23, paper, 1],
            [12, ink, 1],
          ] as const
        ).map(([w, color, opacity]) => (
          <polyline
            key={w}
            pathLength={1}
            points={points(path)}
            stroke={color}
            opacity={opacity}
            strokeWidth={Number(w) / scale}
          />
        ))}
      </g>
      {[path[0], [x, y]].map(([cx, cy], i) => (
        <g key={i} transform={`translate(${cx} ${cy}) scale(${1 / scale})`}>
          {i === 1 && <circle r={30 + 6 * Math.sin(frame * 0.16)} fill={paper} opacity=".38" />}
          <circle r={i ? 16 : 11} fill={ink} stroke={paper} strokeWidth="5" />
          {i === 1 && <circle r="5" fill={paper} />}
        </g>
      ))}
    </g>
  );
}

type AtlasProps = {
  width: number;
  height: number;
  frame: number;
  focus: number;
  zone?: Zone;
  episode: number;
  cue?: Cue;
  cueFrame: number;
};

export function Atlas({ width, height, frame, focus, zone, episode, cue, cueFrame }: AtlasProps) {
  const tall = width < height;
  const h = tall ? 622 : 748;
  const box = zone?.bboxPx;
  const mix = (a: number, b: number) => interpolate(focus, [0, 1], [a, b]);
  const startScale = tall ? 0.79 : 1.025;
  const scale = mix(
    startScale,
    box
      ? Math.min((tall ? 824 : 770) / (box.width + 74), (h - 34) / (box.height + 74))
      : startScale,
  );
  const left =
    mix(tall ? 540 : 878, tall ? 510 : 1172) -
    scale * mix(706, box ? (box.minX + box.maxX) / 2 : 706);
  const top = h / 2 - scale * mix(400, box ? (box.minY + box.maxY) / 2 : 400);
  const project = `translate(${left} ${top}) scale(${scale})`;
  const emphasis = zone ? ramp(frame, 12, 35) : ramp(frame, 184, 219);
  const active = (z: Zone) => (zone ? zone.zone === z.zone : z.episode === episode);
  const entrance = (id: number) => (zone ? 1 : rise(frame - 10 - (id - 1) * 10));
  return (
    <svg
      width={width}
      height={h}
      style={{
        position: 'absolute',
        top: tall ? 221 : 155,
        maskImage:
          'linear-gradient(to bottom,transparent,currentColor 3%,currentColor 97%,transparent)',
      }}
    >
      <g transform={project}>
        <Landscape />
        {zones.map((z) => {
          const strength = active(z) ? emphasis : 0;
          return (
            <g
              key={z.zone}
              opacity={Math.min(1, entrance(z.zone)) * (active(z) ? 1 : 1 - 0.63 * focus)}
            >
              <polygon
                points={points(z.polygonPx)}
                fill={linen}
                stroke={ink}
                strokeOpacity=".6"
                strokeWidth={1.8 / scale}
                strokeLinejoin="round"
              />
              <polygon
                points={points(z.polygonPx)}
                fill={ink}
                fillOpacity={strength * 0.86 + (z.zone % 3) * 0.045}
                stroke={ink}
                strokeOpacity={strength}
                strokeWidth={4 / scale}
                strokeLinejoin="round"
              />
            </g>
          );
        })}
        <Parks />
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          {streets.map((s) => (
            <g key={s.number}>
              <polyline
                points={points(s.pathPx)}
                stroke={ink}
                strokeWidth={3.6 + 1 / scale}
                opacity=".12"
              />
              <polyline points={points(s.pathPx)} stroke={paper} strokeWidth={2.8} opacity=".72" />
            </g>
          ))}
        </g>
        {zone && cue && <Trace zone={zone} cue={cue} frame={cueFrame} scale={scale} />}
      </g>
      <g opacity={1 - ramp(focus, 0, 0.44)}>
        {zones.map((z) => {
          const amount = entrance(z.zone);
          const [cx, cy] = z.centerPx;
          const on = active(z) ? emphasis : 0;
          return amount <= 0 ? null : (
            <g
              key={z.zone}
              transform={`translate(${left + cx * scale} ${top + cy * scale}) scale(${amount})`}
            >
              <circle r={tall ? 27 : 32} fill={paper} stroke={ink} strokeWidth="2" />
              <circle
                r={tall ? 27 : 32}
                fill={ink}
                stroke={paper}
                strokeWidth="3"
                opacity={on > 0.5 ? 1 : 0}
              />
              <text
                textAnchor="middle"
                y="13"
                fill={on > 0.5 ? paper : ink}
                fontSize={36}
                fontWeight="600"
              >
                {z.zone}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export const easeCamera = Easing.bezier(0.56, 0, 0.23, 1);
