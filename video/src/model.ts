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

export function cues(zone: Zone) {
  const order = zone.scriptAvenueOrder.length
    ? zone.scriptAvenueOrder
    : zone.streetNumbers.map((streetNumber) => ({
        streetNumber,
        displayName: '',
        note: 'Zona ' + pad(zone.zone) + ' · ' + zone.shortName,
      }));
  return order.map(({ streetNumber, displayName, note }) => {
    const street = streets.find((s) => s.number === streetNumber);
    if (!street?.pathsAerialPx.length)
      throw new Error('Falta el trazo de la calle ' + streetNumber);
    return {
      name: displayName || street.name,
      paths: street.pathsAerialPx,
      approximate: !street.osmMatched,
      note,
    };
  });
}
export type Cue = ReturnType<typeof cues>[number];
export const duration = (id: number) => cueStart + cueFrames * cues(getZone(id)).length;
