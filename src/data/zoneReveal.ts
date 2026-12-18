import { Avenue, Zone, zoneAvenues, zones } from './sanPedroZones';

export type RevealPhase = 'overview' | 'zone' | 'streets' | 'labels';
export type CameraGuideMode = 'off' | '16x9' | '9x16';

export interface RevealStreetItem {
  avenue: Avenue;
  label: string;
  note: string;
  orderIndex: number;
  approximate: boolean;
}

export interface ZoneRevealStep {
  index: number;
  phase: RevealPhase;
  /** Number of zone streets currently traced onto the map (0..N). */
  revealedStreets: number;
  /** Number of street labels currently shown on the map (0..N). */
  revealedLabels: number;
  /** Newly drawn street during 'streets' phase, or newly labeled street during 'labels' phase. */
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

export function getZoneRevealStreets(zone: Zone): RevealStreetItem[] {
  const scriptOrder = zone.scriptAvenueOrder;
  return zoneAvenues(zone).map(({ avenue, label }, orderIndex) => {
    const scriptCue = scriptOrder.find(entry => entry.streetNumber === avenue.number);
    return {
      avenue,
      label,
      note: scriptCue?.note || `Zona ${String(zone.zone).padStart(2, '0')} · ${zone.shortName}`,
      orderIndex,
      approximate: !avenue.osmMatched,
    };
  });
}

/**
 * Reproduces Caty Erhard's Canva deck reveal sequence for any of the 15 zones:
 *  0. Whole municipality with all 15 numbered zones (1–15)
 *  1. Single zone isolated (its traced colored polygon, no streets yet)
 *  2..1+N. Main streets appear one by one cumulatively WITHOUT labels
 *  2+N..1+2N. Street labels appear one by one, auto-generated from streets.json / zones.json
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
      durationMs: 2800,
    },
    {
      index: 1,
      phase: 'zone',
      revealedStreets: 0,
      revealedLabels: 0,
      durationMs: 2600,
    },
  ];

  for (let i = 0; i < total; i++) {
    steps.push({
      index: steps.length,
      phase: 'streets',
      revealedStreets: i + 1,
      revealedLabels: 0,
      activeStreet: items[i],
      durationMs: 1900,
    });
  }

  for (let i = 0; i < total; i++) {
    steps.push({
      index: steps.length,
      phase: 'labels',
      revealedStreets: total,
      revealedLabels: i + 1,
      activeStreet: items[i],
      durationMs: 2600,
    });
  }

  return steps;
}

export function phaseStartStep(zone: Zone, phase: RevealPhase): number {
  const count = getZoneRevealStreets(zone).length;
  switch (phase) {
    case 'overview':
      return 0;
    case 'zone':
      return 1;
    case 'streets':
      return count > 0 ? 2 : 1;
    case 'labels':
      return count > 0 ? 2 + count : 1;
  }
}

export function getZoneById(zoneId: number): Zone {
  return zones.find(z => z.zone === zoneId) ?? zones[0];
}
