import { Avenue, streets, Zone, zones } from './sanPedroZones';

export type RevealPhase = 'overview' | 'zone' | 'street' | 'facts';
export type CameraGuideMode = 'off' | '16x9' | '9x16';

export interface RevealStreetItem {
  avenue: Avenue;
  label: string;
  note: string;
  orderIndex: number;
  approximate: boolean;
  fromScript: boolean;
}

export interface ZoneRevealStep {
  index: number;
  phase: RevealPhase;
  /** Number of zone streets currently traced onto the map (0..N). */
  revealedStreets: number;
  /** Number of street labels currently shown on the map (0..N) — paired 1-to-1 with revealedStreets. */
  revealedLabels: number;
  /** Active street during the paired 'street' reveal phase (line reveals, then immediately its label). */
  activeStreet?: RevealStreetItem;
  /** Suggested auto-play dwell time in milliseconds. */
  durationMs: number;
}

export interface ZoneRevealState {
  zone: Zone;
  stepIndex: number;
  playing: boolean;
  cameraGuide: CameraGuideMode;
}

/**
 * Returns the streets of a zone in the exact order Caty names them in her script.
 * Zones without a finalized script follow the authoritative slide-by-slide street
 * reveal order extracted from Caty's Canva deck (`deckStreetOrder`, falling back
 * to `streetNumbers`).
 */
export function getZoneRevealStreets(zone: Zone): RevealStreetItem[] {
  const hasScript = zone.scriptAvenueOrder.length > 0;
  if (hasScript) {
    return zone.scriptAvenueOrder
      .map((entry, orderIndex) => {
        const avenue = streets.find((s) => s.number === entry.streetNumber);
        if (!avenue) return null;
        return {
          avenue,
          label: entry.displayName || avenue.name,
          note: entry.note || `Zona ${String(zone.zone).padStart(2, '0')} · ${zone.shortName}`,
          orderIndex,
          approximate: !avenue.osmMatched,
          fromScript: true,
        };
      })
      .filter((item): item is RevealStreetItem => item !== null);
  }

  const deckOrder = zone.deckStreetOrder?.length ? zone.deckStreetOrder : zone.streetNumbers;
  return deckOrder
    .map((streetNumber, orderIndex) => {
      const avenue = streets.find((s) => s.number === streetNumber);
      if (!avenue) return null;
      return {
        avenue,
        label: avenue.name,
        note: `Zona ${String(zone.zone).padStart(2, '0')} · ${zone.shortName}`,
        orderIndex,
        approximate: !avenue.osmMatched,
        fromScript: false,
      };
    })
    .filter((item): item is RevealStreetItem => item !== null);
}

/**
 * Reproduces Caty Erhard's clarified per-zone presentation sequence for any of the 15 zones:
 *  0. Whole municipality with all 15 numbered zones (1–15)
 *  1. Single zone isolated (its traced colored polygon, no streets yet)
 *  2..1+N. One street AT A TIME together with its name label (line reveals, then immediately
 *          its label), in script order — NEVER a two-phase unlabeled-streets then labels pass
 *  2+N. Post-streets Zone Talking Points / Fact Cards (schools, commercial centers, approximate
 *       house price ranges, construction era, family profile) — empty & marked for verification
 */
export function buildZoneRevealSteps(zone: Zone): ZoneRevealStep[] {
  const items = getZoneRevealStreets(zone);
  const total = items.length;
  const steps: ZoneRevealStep[] = [
    {
      index: 0,
      phase: 'overview',
      revealedStreets: 0,
      revealedLabels: 0,
      durationMs: 2600,
    },
    {
      index: 1,
      phase: 'zone',
      revealedStreets: 0,
      revealedLabels: 0,
      durationMs: 2200,
    },
  ];

  for (let i = 0; i < total; i++) {
    steps.push({
      index: steps.length,
      phase: 'street',
      revealedStreets: i + 1,
      revealedLabels: i + 1,
      activeStreet: items[i],
      durationMs: 3200,
    });
  }

  steps.push({
    index: steps.length,
    phase: 'facts',
    revealedStreets: total,
    revealedLabels: total,
    durationMs: 5000,
  });

  return steps;
}

export function phaseStartStep(zone: Zone, phase: RevealPhase): number {
  const count = getZoneRevealStreets(zone).length;
  switch (phase) {
    case 'overview':
      return 0;
    case 'zone':
      return 1;
    case 'street':
      return count > 0 ? 2 : 1;
    case 'facts':
      return 2 + count;
  }
}

export function getZoneById(zoneId: number): Zone {
  return zones.find((z) => z.zone === zoneId) ?? zones[0];
}
