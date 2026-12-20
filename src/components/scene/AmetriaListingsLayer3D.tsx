import { Html, useProgress } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import { zones } from '../../data/sanPedroZones';
import { sanPedroRoundabouts } from '../../data/sanPedroCrossings';
import { listings } from '../../data/ametriaSanPedroListings.json';

export type AmetriaListing = typeof listings[number];
export type PropertyFilter = 'all' | 'sale' | 'rent';

interface Props {
  filter: PropertyFilter;
  showZones: boolean;
  onWarm?: () => void;
  onSelect: (listing: AmetriaListing) => void;
}

// Curated houses are photo-only. The separate consent registry owns any
// future public 3D placement, including its approved map coordinates.
const pins = listings.filter(property => !property.houseId).map(property => {
  const [x, y, z] = property.worldPos;
  const price = property.priceAmount
    ? '$' + property.priceAmount.toLocaleString('es-MX', { notation: 'compact', maximumFractionDigits: 2 })
    : 'Consultar';
  return {
    property, position: new Vector3(x, y + 3.2, z),
    label: `${property.isCaty ? '★' : property.propertyType} · ${price}${property.operation === 'rent' ? '/mes' : ''}`,
  };
});

// The initial scene-ready signal precedes the streamed districts. Wait for a
// quiet interval between loads before compiling the mounted scene offscreen.
function Warmup({ onWarm }: { onWarm: () => void }) {
  const gl = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const active = useProgress(state => state.active);
  const loaded = useProgress(state => state.loaded);
  useEffect(() => {
    if (active) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        await gl.compileAsync(scene, camera);
      } catch {
        // The already-rendered scene remains usable without extra precompilation.
      }
      if (!cancelled) onWarm();
    }, 550);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, loaded, gl, scene, camera, onWarm]);
  return null;
}

const centers = zones.map(zone => new Vector3(...zone.centerWorld3D));
const roundaboutCenters = sanPedroRoundabouts.flatMap(r => [
  { pos: new Vector3(...r.worldPos), pad: r.featured ? 26 : 18 },
  ...(r.featured
    ? [{ pos: new Vector3(r.worldPos[0] + r.calloutOffset[0], r.worldPos[1] + 7.5, r.worldPos[2] + r.calloutOffset[1]), pad: 22 }]
    : []),
]);
const offsets = [[0, 0], [0, -30], [-30, 0], [30, 0], [0, 30], [-24, -24], [24, -24], [-24, 24], [24, 24]];
type Box = { x: number; y: number; w: number; h: number };

export function AmetriaListingsLayer3D({ filter, showZones, onWarm, onSelect }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const projected = useRef(new Vector3());

  // Use screen pixels so labels stay legible at every altitude. Reserve room for
  // each visible label, collapsing nearby listings to focusable dots.
  useFrame(({ camera, size }) => {
    const occupied: Box[] = [];
    const fits = (x: number, y: number, w: number, h: number) =>
      !occupied.some(box => Math.abs(x - box.x) < w + box.w && Math.abs(y - box.y) < h + box.h);
    function project(position: Vector3) {
      const point = projected.current.copy(position).project(camera);
      const x = (1 + point.x) * size.width / 2;
      const y = (1 - point.y) * size.height / 2;
      if (Math.abs(point.z) <= 1 && x >= 0 && x <= size.width && y >= 0 && y <= size.height) return { x, y };
    }
    for (const { pos, pad } of roundaboutCenters) {
      const point = project(pos);
      if (point) occupied.push({ ...point, w: pad, h: pad });
    }
    if (showZones) {
      for (const center of centers) {
        const point = project(center);
        if (point) occupied.push({ ...point, w: 17, h: 17 });
      }
    }
    for (const { property, position } of pins) {
      const button = buttons.current.get(property.id);
      if (!button) continue;
      const point = project(position);
      if (button.hidden !== !point) button.hidden = !point;
      if (!point) continue;
      const nearby = camera.position.distanceTo(position) < 440;
      const wantsLabel = nearby || property.isCaty;
      const halfWidth = property.isCaty ? 44 : 96;
      const free = ([dx, dy]: number[]) => fits(point.x + dx, point.y + dy, 10, 10);
      const labeled = wantsLabel && offsets.find(offset => free(offset) &&
        fits(point.x + offset[0], point.y + offset[1] - 23, halfWidth, 14));
      const [dx, dy] = labeled || offsets.find(free) || offsets[0];
      const x = point.x + dx, y = point.y + dy;
      const shift = dy ? `${dx}px ${dy}px` : `${dx}px`;
      if (button.style.translate !== shift) button.style.translate = shift;
      occupied.push({ x, y, w: 10, h: 10 });
      const expanded = active === property.id || !!labeled;
      if (expanded) occupied.push({ x, y: y - 23, w: halfWidth, h: 14 });
      if (button.dataset.expanded !== String(expanded)) button.dataset.expanded = String(expanded);
    }
  });

  const markers = pins.map(({ property, position, label }) => {
    if (filter !== 'all' && property.operation !== filter) return null;
    const { id, isCaty } = property;
    const colors = isCaty ? 'border-[#A88B5C] bg-[#1F2A44] text-[#F7F3EC]' : 'border-[#1F2A44] bg-[#F7F3EC] text-[#1F2A44]';
    return (
      <Html key={id} center position={position} zIndexRange={active === id ? [21, 21] : [20, 20]}>
        <button ref={node => { if (node) buttons.current.set(id, node); else buttons.current.delete(id); }}
          type="button" data-property-id={id} aria-label={`${property.title} · ${property.priceDisplay}`}
          className="group/pin relative block size-5 rounded-full focus-visible:outline-[#1F2A44]"
          onPointerEnter={() => setActive(id)} onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(id)} onBlur={() => setActive(null)}
          onClick={event => { event.stopPropagation(); onSelect(property); }}>
          <span className={`mx-auto block size-3 rounded-full border-2 shadow-md ${colors}`} />
          <span className={`absolute bottom-full left-1/2 hidden -translate-x-1/2 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shadow-md group-data-[expanded=true]/pin:block ${colors}`}>
            {label}
          </span>
        </button>
      </Html>
    );
  });
  return <>{onWarm && <Warmup onWarm={onWarm} />}{markers}</>;
}
