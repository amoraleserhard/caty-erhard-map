import '@fontsource/montserrat/latin-400.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-600.css';
import '@fontsource/montserrat/latin-700.css';
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  interpolate,
  spring,
} from 'remotion';
import { useEffect, useState, type ReactNode } from 'react';
import { fps } from './model';

export const ink = '#1F2A44';
export const paper = '#F7F3EC';
export const linen = '#E6D9C6';
export const body = '#2E2A27';
export const champagne = '#A88B5C';
export const rule = '1.5px solid ' + champagne;

export function Sheet({ children }: { children: ReactNode }) {
  const [handle] = useState(() => delayRender('Cargando Montserrat'));
  useEffect(() => {
    Promise.all(
      [400, 500, 600, 700].map(async (weight) => {
        const faces = await document.fonts.load(weight + ' 40px Montserrat');
        if (!faces.length) throw new Error('Falta Montserrat ' + weight);
      }),
    )
      .then(() => continueRender(handle))
      .catch(cancelRender);
  }, [handle]);
  return (
    <AbsoluteFill
      lang="es-MX"
      style={{
        background: paper,
        color: ink,
        fontFamily: 'Montserrat',
        fontSize: 36,
        fontWeight: 500,
        lineHeight: 1.16,
      }}
    >
      {children}
    </AbsoluteFill>
  );
}

export function Seal({ size }: { size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
        border: rule,
        display: 'grid',
        placeItems: 'center',
        color: champagne,
        fontSize: Math.max(36, size * 0.42),
        fontWeight: 500,
        letterSpacing: '-0.065em',
        paddingRight: '0.065em',
      }}
    >
      CE
    </div>
  );
}

export const ramp = (frame: number, from: number, to: number) =>
  interpolate(frame, [from, to], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
export const rise = (frame: number) =>
  spring({ fps, frame, config: { damping: 19, stiffness: 145 }, durationInFrames: 25 });
