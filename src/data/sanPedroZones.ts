import map from '../../data/san-pedro-map-data.json';
import type { CameraPreset, Vec3 } from '../types/scene';
import type { SanPedroCrossing } from './sanPedroCrossings';

function vector([x, y, z]: number[]): Vec3 {
  return [x, y, z];
}

export const zones = map.zones.map(zone => ({
  ...zone,
  polygonWorld3D: zone.polygonWorld3D.map(vector),
  centerWorld3D: vector(zone.centerWorld3D),
  cameraPreset: {
    position: vector(zone.cameraPreset.position),
    target: vector(zone.cameraPreset.target),
  },
}));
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
  avenues: 'off' | 'zone' | 'all';
  landmarks: boolean;
  crossings: boolean;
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

// Long routes cross several zones. Frame the segment nearest this zone's center.
export function avenuePoint(avenue: Avenue, zone?: Zone) {
  const paths = avenue.pathsWorld3D;
  if (!zone) return paths[0][Math.floor(paths[0].length / 2)];
  const [cx, , cz] = zone.centerWorld3D;
  let best = paths[0][0];
  let distance = Infinity;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [x, y, z] = path[i - 1];
      const dx = path[i][0] - x;
      const dz = path[i][2] - z;
      const t = Math.max(0, Math.min(1, ((cx - x) * dx + (cz - z) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(cx - x - t * dx, cz - z - t * dz);
      if (d < distance) {
        distance = d;
        best = [x + t * dx, y + t * (path[i][1] - y), z + t * dz];
      }
    }
  }
  return best;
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
