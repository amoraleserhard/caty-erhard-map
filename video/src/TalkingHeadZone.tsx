import { OffthreadVideo, staticFile, useVideoConfig } from 'remotion';
import { z } from 'zod';
import { ZoneReveal } from './MapFilm';
import { zoneSchema } from './model';
import { champagne, ink, paper, rule } from './theme';

export const talkingHeadSchema = zoneSchema.extend({
  talkingHeadSrc: z.string().min(1).optional(),
  muted: z.boolean().default(false),
  durationInSeconds: z.number().positive().optional(),
});

export function TalkingHeadZone({
  talkingHeadSrc,
  muted,
  ...props
}: z.infer<typeof talkingHeadSchema>) {
  const { width, height } = useVideoConfig();
  const tall = height > width;
  return (
    <>
      <ZoneReveal {...props} showSafeZone={false} />
      <div
        lang="es-MX"
        style={{
          position: 'absolute',
          overflow: 'hidden',
          boxSizing: 'border-box',
          display: 'grid',
          placeItems: 'center',
          textAlign: 'center',
          background: ink,
          color: paper,
          font: '600 36px Montserrat',
          ...(tall
            ? { bottom: 0, left: 0, width: 1080, height: 640, borderTop: rule }
            : {
                bottom: 24,
                right: 24,
                width: 372,
                height: 372,
                borderRadius: '50%',
                border: '3px solid ' + champagne,
                boxShadow: '0 10px 36px ' + ink,
              }),
        }}
      >
        {talkingHeadSrc ? (
          <OffthreadVideo
            src={/^https?:\/\//i.test(talkingHeadSrc) ? talkingHeadSrc : staticFile(talkingHeadSrc)}
            muted={muted}
            style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'absolute' }}
          />
        ) : (
          <span style={{ maxWidth: tall ? undefined : 260 }}>Cámara · Caty Erhard</span>
        )}
      </div>
    </>
  );
}
