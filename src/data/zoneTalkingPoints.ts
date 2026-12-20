import talkingPointsData from '../../data/zone-talking-points.json';
import { Avenue, streets, Zone } from './sanPedroZones';

export type TalkingPointCategoryId =
  | 'colegios'
  | 'centrosComerciales'
  | 'rangoPrecios'
  | 'epocaConstruccion'
  | 'perfilFamilias';

export type VerificationStatus = 'pending_verification' | 'verified';

export interface TalkingPointSlot {
  status: VerificationStatus;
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

export interface ZoneTalkingPointsRecord {
  zone: number;
  name: string;
  talkingPoints: Record<TalkingPointCategoryId, TalkingPointSlot>;
}

export interface ZoneStreetStep {
  streetNumber: number;
  avenue: Avenue;
  displayName: string;
  note: string;
  fromScript: boolean;
}

export interface ZoneRevealState {
  zone: Zone;
  /**
   * -1: Zone perimeter overview (before first street)
   * 0 .. streets.length - 1: Paired reveal of street i (line traces, then immediately its label appears)
   * streets.length: Post-streets zone talking points / fact cards (empty & marked for verification)
   */
  stepIndex: number;
  playing: boolean;
}

export const TALKING_POINTS_META = talkingPointsData.meta;

export const TALKING_POINT_CATEGORIES =
  talkingPointsData.categories as TalkingPointCategory[];

const RECORDS_BY_ZONE = new Map<number, ZoneTalkingPointsRecord>(
  (talkingPointsData.zones as ZoneTalkingPointsRecord[]).map((entry) => [
    entry.zone,
    entry,
  ])
);

const EMPTY_SLOT: TalkingPointSlot = {
  status: 'pending_verification',
  items: [],
  source: null,
};

export function getZoneTalkingPoints(zoneId: number): Record<TalkingPointCategoryId, TalkingPointSlot> {
  const record = RECORDS_BY_ZONE.get(zoneId);
  return {
    colegios: record?.talkingPoints.colegios ?? EMPTY_SLOT,
    centrosComerciales: record?.talkingPoints.centrosComerciales ?? EMPTY_SLOT,
    rangoPrecios: record?.talkingPoints.rangoPrecios ?? EMPTY_SLOT,
    epocaConstruccion: record?.talkingPoints.epocaConstruccion ?? EMPTY_SLOT,
    perfilFamilias: record?.talkingPoints.perfilFamilias ?? EMPTY_SLOT,
  };
}

export function countVerifiedTalkingPoints(zoneId: number): { verified: number; total: number } {
  const slots = getZoneTalkingPoints(zoneId);
  const total = TALKING_POINT_CATEGORIES.length;
  const verified = TALKING_POINT_CATEGORIES.filter((cat) => {
    const slot = slots[cat.id];
    return slot.status === 'verified' && slot.items.length > 0;
  }).length;
  return { verified, total };
}

/**
 * Returns the exact per-zone street reveal sequence in script order.
 * If Caty's script defines `scriptAvenueOrder` for the zone, we follow that exact
 * order and naming; otherwise we fall back to `zone.streetNumbers` until her script
 * for that zone is finalized.
 */
export function getZoneStreetSequence(zone: Zone): ZoneStreetStep[] {
  const hasScript = zone.scriptAvenueOrder.length > 0;
  if (hasScript) {
    return zone.scriptAvenueOrder
      .map((entry) => {
        const avenue = streets.find((s) => s.number === entry.streetNumber);
        if (!avenue) return null;
        return {
          streetNumber: entry.streetNumber,
          avenue,
          displayName: entry.displayName || avenue.name,
          note: entry.note,
          fromScript: true,
        };
      })
      .filter((step): step is ZoneStreetStep => step !== null);
  }

  const deckOrder = zone.deckStreetOrder?.length ? zone.deckStreetOrder : zone.streetNumbers;
  return deckOrder
    .map((streetNumber) => {
      const avenue = streets.find((s) => s.number === streetNumber);
      if (!avenue) return null;
      return {
        streetNumber,
        avenue,
        displayName: avenue.name,
        note: `Zona ${String(zone.zone).padStart(2, '0')} · ${zone.shortName}`,
        fromScript: false,
      };
    })
    .filter((step): step is ZoneStreetStep => step !== null);
}
