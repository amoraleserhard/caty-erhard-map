import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { z } from 'zod';
import { Atlas, easeCamera } from './Atlas';
import {
  cueFrames,
  cues,
  cueStart,
  getZone,
  getZoneTalkingPoints,
  meta,
  overviewSchema,
  pad,
  streetLabelDelayFrames,
  talkingPointCategories,
  talkingPointMeta,
  zoneSchema,
  zoomStart,
  type Cue,
  type Zone,
} from './model';
import { ink, linen, paper, ramp, rise, rule, Seal, Sheet } from './theme';

const glass = 'rgba(31,42,68,.92)';
function Credit({ tall }: { tall: boolean }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: tall ? 1057 : 902,
        bottom: 0,
        background: tall
          ? undefined
          : 'linear-gradient(to right,rgba(31,42,68,.98) 65%,rgba(31,42,68,.25))',
        color: paper,
        padding: tall ? '0 36px' : '0 58px',
      }}
    >
      <div
        style={{
          borderTop: rule,
          paddingTop: tall ? 12 : 18,
          width: tall ? 1008 : 1450,
          letterSpacing: '-.018em',
          lineHeight: 1.17,
        }}
      >
        <div style={{ fontWeight: 600 }}>{meta.credit}</div>
        <div
          style={{
            fontWeight: 400,
            fontSize: tall ? 19 : 20,
            lineHeight: 1.25,
            opacity: 0.72,
            marginTop: 8,
          }}
        >
          Clasificación de 15 zonas y 38 calles creada por Caty Erhard · División oficial municipal: 6 sectores · © Google · © OpenStreetMap
        </div>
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
  const labelFrame = Math.max(0, frame - Math.floor(streetLabelDelayFrames / 2));
  const progress = rise(labelFrame);
  return (
    <div
      style={{
        position: 'absolute',
        left: tall ? 36 : 68,
        top: tall ? 811 : '50%',
        transform: `translate(${(1 - progress) * -24}px,${tall ? '0' : '-50%'})`,
        opacity:
          ramp(labelFrame, 0, 10) * (1 - ramp(frame, cueFrames - 6, cueFrames)),
        width: tall ? 1008 : 612,
        background: glass,
        borderTop: rule,
        borderRadius: 14,
        boxShadow: '0 12px 42px #101a3240',
        color: paper,
        padding: tall ? '18px 30px 22px' : '40px 42px 46px',
        height: tall ? 234 : undefined,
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
        style={{
          fontSize: tall ? 42 : 46,
          fontWeight: 600,
          lineHeight: 1.1,
          letterSpacing: '-.02em',
          textWrap: 'balance',
        }}
      >
        {cue.name.replace(' / ', '\u00a0· ')}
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
        {cue.approximate && <div style={{ marginTop: 6 }}>Trazo aproximado</div>}
      </div>
    </div>
  );
}

/**
 * Post-streets Zone Talking Points / Fact Cards overlay:
 * Appears after all streets of the zone are revealed so Caty can talk through
 * schools, commercial centers, approximate house price ranges, construction era,
 * and today's family profile. Empty slots stay explicitly marked for verification.
 */
function ZoneFactsCard({
  zone,
  frame,
  tall,
}: {
  zone: Zone;
  frame: number;
  tall: boolean;
}) {
  const progress = rise(frame);
  const slots = getZoneTalkingPoints(zone.zone);
  const verifiedCount = talkingPointCategories.filter(
    (cat) => slots[cat.id].status === 'verified' && slots[cat.id].items.length > 0,
  ).length;
  return (
    <div
      style={{
        position: 'absolute',
        left: tall ? 36 : 68,
        top: tall ? 224 : 148,
        width: tall ? 1008 : 1400,
        maxHeight: tall ? 818 : 736,
        overflow: 'hidden',
        background: 'rgba(31, 42, 68, 0.95)',
        borderTop: '3px solid #A88B5C',
        borderRadius: 16,
        boxShadow: '0 18px 54px rgba(16, 26, 50, 0.5)',
        color: paper,
        padding: tall ? '22px 26px 24px' : '28px 34px 30px',
        boxSizing: 'border-box',
        opacity: ramp(frame, 0, 12),
        transform: `translateY(${(1 - progress) * 20}px)`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          marginBottom: tall ? 14 : 20,
        }}
      >
        <div
          style={{
            fontSize: tall ? 32 : 38,
            fontWeight: 600,
            letterSpacing: '-.015em',
          }}
        >
          DATOS DE LA ZONA · {zone.shortName.toLocaleUpperCase('es-MX')}
        </div>
        <div
          style={{
            padding: tall ? '6px 14px' : '8px 18px',
            borderRadius: 999,
            border: rule,
            background: 'rgba(230, 217, 198, 0.14)',
            color: linen,
            fontSize: tall ? 20 : 22,
            fontWeight: 600,
            letterSpacing: '.04em',
            whiteSpace: 'nowrap',
          }}
        >
          {verifiedCount === talkingPointCategories.length
            ? 'VERIFICADO POR CATY'
            : `${talkingPointMeta.pendingLabelEs.toLocaleUpperCase('es-MX')} (${verifiedCount}/${talkingPointCategories.length})`}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: tall ? '1fr' : '1fr 1fr',
          gap: tall ? 11 : 16,
        }}
      >
        {talkingPointCategories.map((cat, idx) => {
          const slot = slots[cat.id];
          const isVerified = slot.status === 'verified' && slot.items.length > 0;
          const isFullRow = !tall && idx === talkingPointCategories.length - 1;
          return (
            <div
              key={cat.id}
              style={{
                gridColumn: isFullRow ? '1 / -1' : undefined,
                padding: tall ? '13px 18px' : '18px 22px',
                borderRadius: 12,
                background: 'rgba(247, 243, 236, 0.08)',
                borderLeft: '3px solid #A88B5C',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: tall ? 4 : 8,
                }}
              >
                <span style={{ fontSize: tall ? 28 : 30, fontWeight: 600, color: paper }}>
                  {cat.labelEs}
                </span>
                <span
                  style={{
                    fontSize: tall ? 20 : 22,
                    fontWeight: 600,
                    color: linen,
                    opacity: 0.9,
                    letterSpacing: '.03em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isVerified ? 'Verificado' : '[POR VERIFICAR]'}
                </span>
              </div>
              <div
                style={{
                  fontSize: tall ? 24 : 26,
                  fontWeight: 400,
                  lineHeight: 1.24,
                  color: linen,
                  opacity: isVerified ? 1 : 0.86,
                }}
              >
                {isVerified
                  ? slot.items.join(' · ')
                  : 'Espacio reservado para datos confirmados por Caty Erhard.'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MapFilm({
  zoneId,
  episode,
  showSafeZone,
  includeFacts = true,
}: {
  zoneId?: number;
  episode: number;
  showSafeZone?: boolean;
  includeFacts?: boolean;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const tall = height > width;
  const zone = zoneId ? getZone(zoneId) : undefined;
  const focus = zone ? easeCamera(ramp(frame, zoomStart, cueStart)) : 0;
  const list = zone ? cues(zone) : [];
  const rawIndex = frame < cueStart ? -1 : Math.floor((frame - cueStart) / cueFrames);
  const factsStart = cueStart + cueFrames * list.length;
  const showFacts = Boolean(zone && includeFacts && frame >= factsStart);
  const activeIndex = showFacts ? list.length : rawIndex;
  const cueFrame = rawIndex >= 0 ? frame - cueStart - rawIndex * cueFrames : 0;
  const cue = rawIndex >= 0 && rawIndex < list.length ? list[rawIndex] : undefined;
  const factsFrame = showFacts ? frame - factsStart : 0;
  const title = zone
    ? 'ZONA ' +
      pad(zone.zone) +
      ' · ' +
      zone.shortName.replace(' / ', '\u00A0· ').toLocaleUpperCase('es-MX')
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
      <Atlas {...{ width, height, zone, frame, focus, episode, list, activeIndex, cueFrame }} />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: tall ? 200 : 140,
          bottom: tall ? 960 : 160,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: tall ? 8 : 10,
          pointerEvents: 'none',
          transform: 'rotate(-14deg)',
          userSelect: 'none',
        }}
      >
        <div
          style={{
            width: tall ? 66 : 84,
            height: tall ? 66 : 84,
            borderRadius: '50%',
            border: '2px solid rgba(168, 139, 92, 0.36)',
            display: 'grid',
            placeItems: 'center',
            color: 'rgba(247, 243, 236, 0.24)',
            fontSize: tall ? 28 : 34,
            fontWeight: 600,
            letterSpacing: '-0.04em',
            textShadow: '0 2px 12px rgba(31, 42, 68, 0.34)',
          }}
        >
          CE
        </div>
        <div
          style={{
            fontSize: tall ? 76 : 112,
            fontWeight: 600,
            letterSpacing: '0.22em',
            textIndent: '0.22em',
            color: 'rgba(247, 243, 236, 0.22)',
            textShadow: '0 2px 16px rgba(31, 42, 68, 0.36)',
            whiteSpace: 'nowrap',
          }}
        >
          CATY ERHARD
        </div>
        <div
          style={{
            fontSize: tall ? 20 : 26,
            fontWeight: 500,
            letterSpacing: '0.26em',
            textIndent: '0.26em',
            color: 'rgba(230, 217, 198, 0.22)',
            textShadow: '0 1px 10px rgba(31, 42, 68, 0.36)',
            whiteSpace: 'nowrap',
          }}
        >
          SAN PEDRO GARZA GARCÍA · @CATYERHARD
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          padding: tall ? '0 36px' : '0 56px',
          background: glass,
          color: paper,
          height: tall ? 210 : 126,
          display: 'flex',
          alignItems: 'center',
          gap: 30,
          borderBottom: rule,
        }}
      >
        <Seal size={tall ? 86 : 88} />
        <div style={{ display: 'grid', alignItems: 'center', flex: 1 }}>
          <div style={{ ...headerStyle, gridArea: '1 / 1', opacity: intro }}>
            LAS 15 ZONAS DE SAN PEDRO GARZA GARCÍA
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
      {cue && <Avenue {...{ cue, index: rawIndex, frame: cueFrame, total: list.length, tall }} />}
      {zone && showFacts && <ZoneFactsCard zone={zone} frame={factsFrame} tall={tall} />}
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
