import { Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { z } from 'zod';
import type { endSchema } from './model';
import { body, ink, ramp, rise, rule, Seal, Sheet } from './theme';

export function EndCard({ phone, handle }: z.infer<typeof endSchema>) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const tall = height > width;
  const enter = (delay: number) => ({
    opacity: ramp(frame, delay, delay + 14),
    transform: 'translateY(' + (1 - rise(frame - delay)) * 18 + 'px)',
  });
  return (
    <Sheet>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          height: '100%',
          justifyContent: 'center',
          paddingBottom: tall ? 310 : 170,
        }}
      >
        <div style={enter(0)}>
          <Seal size={tall ? 176 : 138} />
        </div>
        <div style={{ ...enter(5), marginTop: tall ? 76 : 38 }}>
          <div style={{ fontSize: tall ? 100 : 118, letterSpacing: '.092em', fontWeight: 600 }}>
            CATY ERHARD
          </div>
          <div style={{ fontSize: tall ? 44 : 46, color: body, marginTop: 16, fontWeight: 400 }}>
            Cuarta generación en bienes raíces.
          </div>
        </div>
        <div
          style={{
            borderTop: rule,
            width: 260 * ramp(frame, 10, 36),
            margin: tall ? '94px 0' : '52px 0',
          }}
        />
        <div
          style={{
            ...enter(16),
            fontWeight: 600,
            fontSize: tall ? 88 : 94,
            letterSpacing: '.045em',
          }}
        >
          {phone}
        </div>
        <div style={{ ...enter(22), marginTop: 22, fontSize: 46 }}>{handle}</div>
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          width: '100%',
          height: tall ? 280 : 172,
          background: ink,
          display: 'grid',
          placeItems: 'center',
        }}
      >
        <Img
          src={staticFile('ametria-logo.png')}
          style={{ ...enter(28), width: tall ? 410 : 352 }}
        />
      </div>
    </Sheet>
  );
}
