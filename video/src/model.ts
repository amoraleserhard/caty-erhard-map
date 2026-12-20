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
// Paired street-line + immediate name label reveal:
// Street line traces over 38 frames (~1.27s); its name label appears immediately
// at frame +14 (~0.47s) — one street + name at a time, NEVER two-phase.
export const streetTraceFrames = 38;
export const streetLabelDelayFrames = 14;
export const factsFrames = fps * 5;
export const pad = (n: number) => String(n).padStart(2, '0');
export const zoneSchema = z.object({
  zoneId: z.number().int().min(1).max(zones.length),
  revealStyle: z.enum(['deck', 'classic']).default('deck'),
  zoneHoldEndSec: z.number().min(4.5).optional(),
  streetCueTimesSec: z.array(z.number().nonnegative()).optional(),
  labelCueTimesSec: z.array(z.number().nonnegative()).optional(),
  includeFacts: z.boolean().default(true),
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
type Timing = Partial<
  Pick<
    z.infer<typeof zoneSchema>,
    'zoneHoldEndSec' | 'streetCueTimesSec' | 'labelCueTimesSec' | 'includeFacts'
  >
>;

/**
 * Returns the streets of a zone in the exact order Caty names them in her script.
 * Zones without a finalized script follow the authoritative slide-by-slide street
 * reveal order extracted from Caty's Canva deck (`deckStreetOrder`, falling back
 * to `streetNumbers`).
 */
export function cues(zone: Zone, _style: Style = 'deck') {
  const deckOrder = zone.deckStreetOrder?.length ? zone.deckStreetOrder : zone.streetNumbers;
  const order = zone.scriptAvenueOrder.length
    ? zone.scriptAvenueOrder
    : deckOrder.map((streetNumber) => ({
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
  const includeFacts = timing.includeFacts ?? true;
  if (style === 'classic') {
    const traces = list.map((_, i) => cueStart + i * cueFrames);
    const labels = traces.map((t) => t + streetLabelDelayFrames);
    const factsStart = cueStart + list.length * cueFrames;
    return {
      list,
      traces,
      labels,
      factsStart,
      end: factsStart + (includeFacts ? factsFrames : 0),
    };
  }

  const baseStart = Math.round((timing.zoneHoldEndSec ?? 4.5) * fps);
  if (timing.streetCueTimesSec && timing.streetCueTimesSec.length > list.length) {
    throw new Error('Sobran tiempos de calle para la zona ' + zone.zone);
  }
  if (timing.labelCueTimesSec && timing.labelCueTimesSec.length > list.length) {
    throw new Error('Sobran tiempos de etiqueta para la zona ' + zone.zone);
  }

  const traces: number[] = [];
  const labels: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const traceSec = timing.streetCueTimesSec?.[i];
    const traceFrame =
      traceSec === undefined
        ? i
          ? traces[i - 1] + cueFrames
          : baseStart
        : Math.round(traceSec * fps);
    if (traceFrame < (i ? traces[i - 1] + 1 : baseStart)) {
      throw new Error('Revisa el orden de los tiempos de la zona ' + zone.zone);
    }
    traces.push(traceFrame);

    const labelSec = timing.labelCueTimesSec?.[i];
    const labelFrame =
      labelSec === undefined
        ? traceFrame + streetLabelDelayFrames
        : Math.max(traceFrame, Math.round(labelSec * fps));
    labels.push(labelFrame);
  }

  const factsStart = traces.length ? traces[traces.length - 1] + cueFrames : baseStart;
  return {
    list,
    traces,
    labels,
    factsStart,
    end: factsStart + (includeFacts ? factsFrames : 0),
  };
}
export const duration = (id: number, style: Style = 'deck', timing: Timing = {}) =>
  timeline(getZone(id), style, timing).end;
