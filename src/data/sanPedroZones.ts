import map from '../../data/san-pedro-map-data.json';
import type { CameraPreset, Vec3 } from '../types/scene';

function vector([x, y, z]: number[]): Vec3 {
  return [x, y, z];
}

export const zones = map.zones.map(zone => ({
  ...zone,
  cameraPreset: {
    position: vector(zone.cameraPreset.position),
    target: vector(zone.cameraPreset.target),
  },
}));
export const { streets, landmarks } = map;
export type Zone = typeof zones[number];
export type Avenue = typeof streets[number];
export type Landmark = typeof landmarks[number];
export interface CityFocus {
  zone: Zone;
  landmark?: Landmark;
  avenue?: Avenue;
}
export interface CityLayers {
  zones: boolean;
  avenues: 'off' | 'zone' | 'all';
  landmarks: boolean;
}

export const cityCredit = map.meta.credit +
  ' · Clasificación propia de 15 zonas y 38 calles (no corresponde a los 6 sectores oficiales K1–K6).';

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
  const path = avenue.pathWorld;
  if (!zone) return path[Math.floor(path.length / 2)];
  const [cx, cz] = zone.centerWorld;
  let best = path[0];
  let distance = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1];
    const dx = path[i][0] - x;
    const dz = path[i][1] - z;
    const t = Math.max(0, Math.min(1, ((cx - x) * dx + (cz - z) * dz) / (dx * dx + dz * dz || 1)));
    const point = [x + t * dx, z + t * dz];
    const d = Math.hypot(cx - point[0], cz - point[1]);
    if (d < distance) {
      distance = d;
      best = point;
    }
  }
  return best;
}

export function focusCamera({ zone, landmark, avenue }: CityFocus): CameraPreset {
  if (landmark) {
    const [x, y, z] = landmark.worldPosition;
    return { position: [x + 46, y + 77, z - 112], target: [x, y, z] };
  }
  if (avenue) {
    const [x, z] = avenuePoint(avenue, zone);
    return { position: [x, 150, z - 120], target: [x, 5, z] };
  }
  return zone.cameraPreset;
}
