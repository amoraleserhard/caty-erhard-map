import data from '../../data/san-pedro-map-data.json';
import talkingPointsData from '../../data/zone-talking-points.json';
import { z } from 'zod';

export const { zones, streets, landmarks, meta } = data;
export type Zone = (typeof zones)[number];
export type TalkingPointCategoryId =
  | 'colegios'
  | 'centrosComerciales'
  | 'rangoPrecios'
  | 'epocaConstruccion'
  | 'perfilFamilias';
export interface TalkingPointSlot {
  status: 'pending_verification' | 'verified';
  items: string[];
  source: string | null;
}
export interface TalkingPointCategory {
  id: TalkingPointCategoryId;
  labelEs: string;
  labelEn: string;
  promptEs: string;
  promptEn: string;
}

export const talkingPointMeta = talkingPointsData.meta;
export const talkingPointCategories =
  talkingPointsData.categories as TalkingPointCategory[];

const talkingPointsByZone = new Map<
  number,
  Record<TalkingPointCategoryId, TalkingPointSlot>
>(
  talkingPointsData.zones.map((entry) => [
    entry.zone,
    entry.talkingPoints as Record<TalkingPointCategoryId, TalkingPointSlot>,
  ]),
);

const emptySlot: TalkingPointSlot = {
  status: 'pending_verification',
  items: [],
  source: null,
};

export function getZoneTalkingPoints(
  zoneId: number,
): Record<TalkingPointCategoryId, TalkingPointSlot> {
  const slots = talkingPointsByZone.get(zoneId);
  return {
    colegios: slots?.colegios ?? emptySlot,
    centrosComerciales: slots?.centrosComerciales ?? emptySlot,
    rangoPrecios: slots?.rangoPrecios ?? emptySlot,
    epocaConstruccion: slots?.epocaConstruccion ?? emptySlot,
    perfilFamilias: slots?.perfilFamilias ?? emptySlot,
  };
}

export const fps = 30;
export const zoomStart = fps * 2;
export const cueStart = fps * 4.5;
export const cueFrames = fps * 2.8;
// Street line reveals first (frames 0..38), and its name label appears immediately
// right behind the trace (frames 14..26) — one street + name at a time, never two-phase.
export const streetLineFrames = 38;
export const streetLabelDelayFrames = 14;
export const factsFrames = fps * 5;
export const pad = (n: number) => String(n).padStart(2, '0');
export const zoneSchema = z.object({
  zoneId: z.number().int().min(1).max(zones.length),
  showSafeZone: z.boolean().optional(),
  includeFacts: z.boolean().optional(),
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
      streetNumber,
      name: displayName || street.name,
      paths: street.pathsAerialPx,
      approximate: !street.osmMatched,
      note,
    };
  });
}
export type Cue = ReturnType<typeof cues>[number];
export const factsStartFrame = (id: number) =>
  cueStart + cueFrames * cues(getZone(id)).length;
export const duration = (id: number, includeFacts = true) =>
  factsStartFrame(id) + (includeFacts ? factsFrames : 0);
