import data from '../../data/san-pedro-map-data.json';
import { z } from 'zod';

export const { zones, streets, landmarks, meta } = data;
export type Zone = (typeof zones)[number];
export const fps = 30;
export const zoomStart = fps * 2;
export const cueStart = fps * 4.5;
export const cueFrames = fps * 2.8;
export const pad = (n: number) => String(n).padStart(2, '0');
export const zoneSchema = z.object({
  zoneId: z.number().int().min(1).max(zones.length),
  revealStyle: z.enum(['deck', 'classic']).default('deck'),
  zoneHoldEndSec: z.number().min(4.5).optional(),
  streetCueTimesSec: z.array(z.number().nonnegative()).optional(),
  labelCueTimesSec: z.array(z.number().nonnegative()).optional(),
  showSafeZone: z.boolean().optional(),
});
export const overviewSchema = z.object({
  episode: z
    .number()
    .int()
    .min(1)
    .max(Math.max(...zones.map((z) => z.episode))),
  showSafeZone: z.boolean().optional(),
});
export const endSchema = z.object({
  phone: z.string().min(1).max(16),
  handle: z.string().min(1).max(24),
});

export function getZone(id: number) {
  const zone = zones.find((zone) => zone.zone === id);
  if (!zone) throw new Error('Zona desconocida: ' + id);
  return zone;
}

export type Style = z.infer<typeof zoneSchema>['revealStyle'];
type Timing = Pick<
  z.infer<typeof zoneSchema>,
  'zoneHoldEndSec' | 'streetCueTimesSec' | 'labelCueTimesSec'
>;
export const streetTraceFrames = 48;
export const labelCueFrames = 72;

export function cues(zone: Zone, style: Style = 'deck') {
  const order = [...zone.scriptAvenueOrder];
  if (style === 'deck' || !order.length) {
    for (const streetNumber of zone.streetNumbers) {
      if (!order.some((item) => item.streetNumber === streetNumber)) {
        order.push({
          streetNumber,
          displayName: '',
          note: 'Zona ' + pad(zone.zone) + ' · ' + zone.shortName,
        });
      }
    }
  }
  return order.map(({ streetNumber, displayName, note }) => {
    const street = streets.find((s) => s.number === streetNumber);
    if (!street?.pathsAerialPx.length)
      throw new Error('Falta el trazo de la calle ' + streetNumber);
    return {
      streetNumber,
      streetName: street.name,
      name: displayName || street.name,
      paths: street.pathsAerialPx,
      approximate: !street.osmMatched,
      note,
    };
  });
}
export type Cue = ReturnType<typeof cues>[number];

export function timeline(zone: Zone, style: Style = 'deck', timing: Timing = {}) {
  const list = cues(zone, style);
  if (style === 'classic') {
    const labels = list.map((_, i) => cueStart + i * cueFrames);
    return { list, traces: labels, labels, end: cueStart + list.length * cueFrames };
  }
  function schedule(times: number[] | undefined, start: number, step: number) {
    if (times && times.length > list.length) throw new Error('Sobran tiempos para esta zona');
    const frames: number[] = [];
    for (let i = 0; i < list.length; i++) {
      const time = times?.[i];
      const frame =
        time === undefined ? (i ? frames[i - 1] + step : start) : Math.round(time * fps);
      if (frame < (i ? frames[i - 1] + 1 : start))
        throw new Error('Revisa el orden de los tiempos de la zona ' + zone.zone);
      frames.push(frame);
    }
    return frames;
  }
  const traces = schedule(
    timing.streetCueTimesSec,
    Math.round((timing.zoneHoldEndSec ?? 5) * fps),
    streetTraceFrames,
  );
  const labels = schedule(
    timing.labelCueTimesSec,
    traces.at(-1)! + streetTraceFrames,
    labelCueFrames,
  );
  return { list, traces, labels, end: labels.at(-1)! + labelCueFrames };
}
export const duration = (id: number, style: Style = 'deck', timing: Timing = {}) =>
  timeline(getZone(id), style, timing).end;
