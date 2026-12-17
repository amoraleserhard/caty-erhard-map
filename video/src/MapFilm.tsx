import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { z } from 'zod';
import { Atlas, easeCamera } from './Atlas';
import {
  cueFrames,
  cues,
  cueStart,
  getZone,
  meta,
  overviewSchema,
  pad,
  zoneSchema,
  zoomStart,
  type Cue,
} from './model';
import { body, ink, linen, paper, ramp, rise, rule, Seal, Sheet } from './theme';

function Compass({ tall }: { tall: boolean }) {
  return (
    <svg
      width="200"
      height="200"
      viewBox="-100 -100 200 200"
      style={{ position: 'absolute', right: tall ? 12 : 76, top: tall ? 221 : 192 }}
      fill={ink}
    >
      <circle r="53" stroke={ink} strokeWidth="1.5" fill={paper} />
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={i % 4 ? 'M0 -53v4' : 'M0 -53v9'}
          transform={`rotate(${i * 11.25})`}
          stroke={ink}
          strokeWidth="1.5"
        />
      ))}
      {['N', 'E', 'S', 'O'].map((dir, i) => (
        <g key={dir} transform={`rotate(${i * 90})`}>
          <path d="M0 -60 L11 0H-11Z" fill={paper} stroke={ink} strokeWidth="1.6" />
          <path d="M0 -60V0H-11Z" />
          <text
            textAnchor="middle"
            fontSize="36"
            fontWeight={i === 0 ? 700 : 500}
            transform={`translate(0 -82) rotate(${-90 * i})`}
            y="13"
          >
            {dir}
          </text>
        </g>
      ))}
      <circle r="6" fill={paper} stroke={ink} strokeWidth="2" />
    </svg>
  );
}

function Credit({ tall }: { tall: boolean }) {
  return (
    <div
      style={{
        position: 'absolute',
        top: tall ? 1118 : 898,
        left: tall ? 38 : 72,
        width: tall ? 1004 : 1440,
        borderTop: rule,
        paddingTop: tall ? 14 : 14,
      }}
    >
      <div style={{ fontSize: tall ? 36 : 38, fontWeight: 600 }}>{meta.credit}</div>
      <div
        style={{
          fontWeight: 400,
          fontSize: 36,
          lineHeight: 1.18,
          color: body,
          marginTop: 6,
        }}
      >
        Clasificación propia de 15 zonas y 38 calles ·<br />
        No corresponde a los 6 sectores oficiales (K1–K6)
      </div>
    </div>
  );
}

function Avenue({
  cue,
  index,
  total,
  frame,
  tall,
}: {
  cue: Cue;
  index: number;
  total: number;
  frame: number;
  tall: boolean;
}) {
  const progress = rise(frame);
  return (
    <div
      style={{
        position: 'absolute',
        left: tall ? 36 : 68,
        top: tall ? 846 : '50%',
        transform: `translate(${(1 - progress) * -24}px,${tall ? '0' : '-50%'})`,
        opacity:
          ramp(frame, 0, 8) * (index === total - 1 ? 1 : 1 - ramp(frame, cueFrames - 6, cueFrames)),
        width: tall ? 1008 : 654,
        background: ink,
        color: paper,
        padding: tall ? '18px 30px 22px' : '40px 42px 46px',
        height: tall ? 258 : undefined,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <div style={{ display: 'flex', gap: 22, alignItems: 'center', marginBottom: tall ? 10 : 28 }}>
        <span style={{ letterSpacing: '.065em', fontSize: 36, fontWeight: 500 }}>
          CALLE {pad(index + 1)} DE {pad(total)}
        </span>
        <div style={{ display: 'flex', flex: 1, gap: 7 }}>
          {Array.from({ length: total }, (_, i) => (
            <div
              key={i}
              style={{ flex: 1, height: 5, background: linen, opacity: i <= index ? 1 : 0.24 }}
            />
          ))}
        </div>
      </div>
      <div
        style={{ fontSize: tall ? 42 : 49, fontWeight: 600, lineHeight: 1.1, textWrap: 'balance' }}
      >
        {cue.name}
      </div>
      <div
        style={{
          fontSize: tall ? 36 : 37,
          fontWeight: 400,
          color: paper,
          marginTop: tall ? 10 : 22,
          lineHeight: 1.16,
          textWrap: 'pretty',
        }}
      >
        {cue.note}
      </div>
    </div>
  );
}

function MapFilm({
  zoneId,
  episode,
  showSafeZone,
}: {
  zoneId?: number;
  episode: number;
  showSafeZone?: boolean;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const tall = height > width;
  const zone = zoneId ? getZone(zoneId) : undefined;
  const focus = zone ? easeCamera(ramp(frame, zoomStart, cueStart)) : 0;
  const list = zone ? cues(zone) : [];
  const index = Math.floor((frame - cueStart) / cueFrames);
  const cueFrame = frame - cueStart - index * cueFrames;
  const cue = list[index];
  const title = zone
    ? 'ZONA ' +
      pad(zone.zone) +
      ' · ' +
      zone.shortName
        .replace('Ant. Camino', 'Antiguo Camino')
        .replace(' / ', '\u00A0· ')
        .toLocaleUpperCase('es-MX')
    : '';
  const label = zone ? ramp(frame, zoomStart + 5, zoomStart + 24) : 0;
  const intro = 1 - (zone ? ramp(frame, zoomStart, zoomStart + 8) : 0);
  const headerStyle = {
    fontSize: 64,
    fontWeight: 600,
    lineHeight: 1.05,
    letterSpacing: '-.022em',
    textWrap: 'balance' as const,
  };
  return (
    <Sheet>
      <Atlas {...{ width, height, zone, frame, focus, episode, cue, cueFrame }} />
      <Compass tall={tall} />
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: tall ? 40 : 68,
          right: tall ? 40 : 68,
          height: tall ? 216 : 152,
          display: 'flex',
          alignItems: 'center',
          gap: 30,
          borderBottom: rule,
        }}
      >
        <Seal size={tall ? 90 : 98} />
        <div style={{ display: 'grid', alignItems: 'center', flex: 1 }}>
          <div style={{ ...headerStyle, gridArea: '1 / 1', opacity: intro }}>
            {tall ? (
              <>
                LAS 15 ZONAS DE
                <br />
                SAN PEDRO
                <br />
                GARZA GARCÍA
              </>
            ) : (
              'LAS 15 ZONAS DE SAN PEDRO GARZA GARCÍA'
            )}
          </div>
          {zone && (
            <div
              style={{
                ...headerStyle,
                gridArea: '1 / 1',
                opacity: label,
                transform: `translateY(${(1 - label) * 12}px)`,
              }}
            >
              {title}
            </div>
          )}
        </div>
      </div>
      {cue && <Avenue {...{ cue, index, frame: cueFrame, total: list.length, tall }} />}
      <Credit tall={tall} />
      {showSafeZone && (
        <div
          style={{
            position: 'absolute',
            right: tall ? 0 : 24,
            bottom: tall ? 0 : 24,
            width: tall ? 1080 : 372,
            height: tall ? 640 : 372,
            borderRadius: tall ? 0 : '50%',
            border: '2px dashed ' + ink,
            background: linen,
            opacity: 0.78,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          Cámara
        </div>
      )}
    </Sheet>
  );
}
export const Overview = (props: z.infer<typeof overviewSchema>) => <MapFilm {...props} />;
export const ZoneReveal = (props: z.infer<typeof zoneSchema>) => (
  <MapFilm episode={getZone(props.zoneId).episode} {...props} />
);
