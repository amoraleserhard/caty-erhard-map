import map from '../../data/san-pedro-map-data.json';
import type { CameraPreset, Vec3 } from '../types/scene';
import type { SanPedroCrossing } from './sanPedroCrossings';

function vector([x, y, z]: number[]): Vec3 {
  return [x, y, z];
}

// Refined architectural cartography palette for the 15 zones:
// echoes Caty's base deck color separation across adjacent zones while staying
// cohesive with her Azul Tinta / Hueso / Lino / Champaña brand (no neon or terracotta).
export const ZONE_PALETTE: Record<number, { fill: string; border: string; mapLabel: string }> = {
  1: { fill: '#9E3B4A', border: '#E48490', mapLabel: 'Valle Oriente' },
  2: { fill: '#A68C3B', border: '#E4CC76', mapLabel: 'Campestre\nSan Agustín' },
  3: { fill: '#4668A6', border: '#92B6F0', mapLabel: 'Arboleda\nVereda Alta' },
  4: { fill: '#2D7D56', border: '#70D4A0', mapLabel: 'Chipinque\nSan Ángel' },
  5: { fill: '#964B7A', border: '#E092C2', mapLabel: 'Carrizalejo\nJ. Siller' },
  6: { fill: '#3880A6', border: '#7CC8EC', mapLabel: 'Sta. Engracia\nCentrito' },
  7: { fill: '#6A52A4', border: '#B29AF0', mapLabel: 'Del Valle\nLos Ríos' },
  8: { fill: '#2B8A84', border: '#74DAD2', mapLabel: 'Bosques\nLomas del Valle' },
  9: { fill: '#2B5094', border: '#7CA6F0', mapLabel: 'Pedregal\nEl Rosario' },
  10: { fill: '#8B6240', border: '#DCAC82', mapLabel: 'Mirasierra\nPalo Blanco' },
  11: { fill: '#7C4A8A', border: '#CC96DC', mapLabel: 'La Cima\nVillamontaña' },
  12: { fill: '#AE8036', border: '#ECC47A', mapLabel: 'Callejones\nCasco' },
  13: { fill: '#A44452', border: '#EA8E9A', mapLabel: 'Valle Poniente\nJiménez' },
  14: { fill: '#8B9238', border: '#D6DD7C', mapLabel: 'San Pedro\nPoniente' },
  15: { fill: '#2A7A70', border: '#70CEC4', mapLabel: 'Sta. Catarina\nV. Poniente' },
};

export const zones = map.zones.map(zone => {
  const style = ZONE_PALETTE[zone.zone] ?? {
    fill: zone.color,
    border: '#F7F3EC',
    mapLabel: zone.shortName,
  };
  return {
    ...zone,
    fillColor: style.fill,
    borderColor: style.border,
    mapLabel: style.mapLabel,
    polygonWorld3D: zone.polygonWorld3D.map(vector),
    centerWorld3D: vector(zone.centerWorld3D),
    cameraPreset: {
      position: vector(zone.cameraPreset.position),
      target: vector(zone.cameraPreset.target),
    },
  };
});
// The data exporter already adds 0.55 to borders, 4.5 to badges and 0.85
// to roads. Normalize the road clearance once, including the non-OSM paths.
export const BORDER_LIFT = 0.55;
export const BADGE_LIFT = 4.5;
export const ROAD_LIFT = 0.7;
export const streets = map.streets.map(street => ({
  ...street,
  pathsWorld3D: (street.pathsWorld3D.length ? street.pathsWorld3D : [street.pathWorld3D])
    .map(chain => chain.map(([x, y, z]): Vec3 => [x, y - 0.85 + ROAD_LIFT, z])),
}));
export const { landmarks } = map;
export type Zone = typeof zones[number];
export type Avenue = typeof streets[number];
export type Landmark = typeof landmarks[number];
export interface CityFocus {
  zone: Zone;
  landmark?: Landmark;
  avenue?: Avenue;
  crossing?: SanPedroCrossing;
}
export interface CityLayers {
  zones: boolean;
  avenues: 'off' | 'selected' | 'zone' | 'all';
  landmarks: boolean;
  crossings: boolean;
}

/**
 * The 15 main avenues shown always on the map at default view.
 * Numbers match source/caty-deck/streets.json verbatim.
 */
export const MAIN_AVENUE_NUMBERS = new Set<number>([
  1,  // Av. Lázaro Cárdenas
  3,  // Av. Real San Agustín
  4,  // Av. José Vasconcelos
  9,  // Av. Alfonso Reyes
  10, // Av. Ricardo Margáin
  11, // Av. Roberto Garza Sada
  13, // Av. Gómez Morín
  15, // Bosques del Valle
  17, // Calzada San Pedro / Av. Mauricio Fernández Garza
  18, // Calzada del Valle
  19, // Av. Humberto Lobo
  20, // Lomas del Valle
  21, // Av. Santa Bárbara
  27, // Av. Morones Prieto
  35, // José Calderón
]);

export interface CrossingExclusion {
  id: string;
  name: string;
  position: Vec3;
  radius: number;
  screenRadius: number;
}

/**
 * Iconic San Pedro roundabouts (glorietas) and landmark crossings
 * that street labels must keep clear of.
 */
export const ROUNDABOUT_AND_CROSSING_EXCLUSIONS: CrossingExclusion[] = [
  // Iconic roundabouts (glorietas)
  { id: 'rotonda-calzadas', name: 'Rotonda de las Calzadas', position: [-322.4, -2.2, -169.2], radius: 14, screenRadius: 13 },
  { id: 'rotonda-humberto-lobo', name: 'Glorieta Calzada del Valle y Humberto Lobo', position: [-580.1, -2.0, -265.4], radius: 13, screenRadius: 12 },
  { id: 'puente-atirantado', name: 'Puente Atirantado (Humberto Lobo y Morones Prieto)', position: [-525.5, -4.7, -411.8], radius: 16, screenRadius: 14 },
  { id: 'rotonda-fuentes', name: 'Rotonda Fuentes del Valle', position: [-469.4, -2.0, -468.4], radius: 11, screenRadius: 10 },
  { id: 'rotonda-chipinque', name: 'Glorieta Roberto Garza Sada y Gómez Morín', position: [-186.4, 12.6, 309.4], radius: 13, screenRadius: 12 },
  { id: 'rotonda-rio-rosas', name: 'Cruce Calzada del Valle y Río Rosas', position: [-135.7, -2.6, -122.3], radius: 10, screenRadius: 9 },
  // Iconic landmark crossings
  { id: 'cruce-palacio', name: 'Vasconcelos y Gómez Morín (Palacio de Hierro)', position: [-84.6, -1.4, -82.0], radius: 12, screenRadius: 11 },
  { id: 'cruce-lazaro-vasconcelos', name: 'Lázaro Cárdenas y Vasconcelos (Túnel Loma Larga)', position: [315.0, 0.7, -112.0], radius: 14, screenRadius: 11 },
];

export function primaryZoneForStreet(streetNumber: number): Zone {
  return zones.find(z => z.streetNumbers.includes(streetNumber)) ?? zones[0];
}

export function isNearCrossing(x: number, z: number, extraPadding = 0): boolean {
  for (const c of ROUNDABOUT_AND_CROSSING_EXCLUSIONS) {
    const r = c.radius + extraPadding;
    const dx = x - c.position[0];
    const dz = z - c.position[2];
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

export const cityCredit = map.meta.credit +
  ' · Clasificación propia de 15 zonas y 38 calles (división oficial municipal: 6 sectores).';

// The western edge reaches x = -2006. Center the whole footprint, facing south.
export const municipio: CameraPreset = {
  position: [-600, 1480, -2080],
  target: [-600, 0, -100],
};

export function zoneAvenues(zone: Zone) {
  const script = zone.scriptAvenueOrder;
  const order = [...new Set([...script.map(s => s.streetNumber), ...zone.streetNumbers])];
  return order.map(number => {
    const avenue = streets.find(s => s.number === number)!;
    const label = script.find(s => s.streetNumber === number)?.displayName ?? avenue.name;
    return { avenue, label };
  });
}

// Long routes cross several zones. Frame a clear segment nearest this zone's center
// while staying off roundabouts and iconic crossings.
export function avenuePoint(avenue: Avenue, zone?: Zone): Vec3 {
  const paths = avenue.pathsWorld3D;
  if (!zone) {
    for (const path of paths) {
      const mid = Math.floor(path.length / 2);
      for (let offset = 0; offset < path.length; offset++) {
        for (const sign of offset === 0 ? [0] : [1, -1]) {
          const idx = mid + sign * offset;
          if (idx < 0 || idx >= path.length) continue;
          const pt = path[idx];
          if (!isNearCrossing(pt[0], pt[2])) return pt;
        }
      }
    }
    return paths[0][Math.floor(paths[0].length / 2)];
  }
  const [cx, , cz] = zone.centerWorld3D;
  let bestClear: Vec3 | null = null;
  let clearDist = Infinity;
  let bestAny: Vec3 = paths[0][0];
  let anyDist = Infinity;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [x, y, z] = path[i - 1];
      const dx = path[i][0] - x;
      const dz = path[i][2] - z;
      const t = Math.max(0, Math.min(1, ((cx - x) * dx + (cz - z) * dz) / (dx * dx + dz * dz || 1)));
      const px = x + t * dx;
      const py = y + t * (path[i][1] - y);
      const pz = z + t * dz;
      const d = Math.hypot(cx - px, cz - pz);
      if (d < anyDist) {
        anyDist = d;
        bestAny = [px, py, pz];
      }
      if (d < clearDist && !isNearCrossing(px, pz)) {
        clearDist = d;
        bestClear = [px, py, pz];
      }
    }
  }
  return bestClear ?? bestAny;
}

export function focusCamera({ zone, landmark, avenue, crossing }: CityFocus): CameraPreset {
  if (crossing) {
    const [x, y, z] = crossing.worldPos;
    const dist = crossing.kind === 'roundabout' ? Math.max(96, crossing.radius * 7.8) : 112;
    return { position: [x + dist * 0.34, y + dist * 1.05, z - dist * 0.92], target: [x, y, z] };
  }
  if (landmark) {
    const [x, y, z] = landmark.worldPosition;
    return { position: [x + 46, y + 77, z - 112], target: [x, y, z] };
  }
  if (avenue) {
    const [x, y, z] = avenuePoint(avenue, zone);
    return { position: [x, y + 145, z - 120], target: [x, y, z] };
  }
  return zone.cameraPreset;
}
