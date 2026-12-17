import { useMemo, useState } from 'react';
import { Html, Line } from '@react-three/drei';
import { DoubleSide, Shape } from 'three';
import { CityFocus, Zone, zones } from '../../data/sanPedroZones';
import type { Vec3 } from '../../types/scene';

interface ZoneProps {
  zone: Zone;
  selected: boolean;
  onFocusCity: (focus: CityFocus) => void;
}

function ZoneFootprint({ zone, selected, onFocusCity }: ZoneProps) {
  const [hovered, setHovered] = useState(false);
  const [x, z] = zone.centerWorld;
  const { shape, perimeter } = useMemo(() => {
    const shape = new Shape();
    const perimeter: Vec3[] = [];
    zone.polygonWorld.forEach(([x, z], i) => {
      // Rotating XY into the ground plane sends local Y to -Z.
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
      perimeter.push([x, 3.2, z]);
    });
    shape.closePath();
    perimeter.push(perimeter[0]);
    return { shape, perimeter };
  }, [zone]);

  const select = () => onFocusCity({ zone });
  return (
    <group>
      <mesh
        position-y={2.4}
        rotation-x={-Math.PI / 2}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
        onClick={e => {
          if (e.delta <= 3) select();
        }}
      >
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial
          color={selected ? '#1F2A44' : zone.color}
          side={DoubleSide}
          transparent
          opacity={selected ? 0.4 : hovered ? 0.34 : 0.16}
          depthTest depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1}
          fog={false}
        />
      </mesh>
      <Line
        points={perimeter}
        color={selected || hovered ? '#F7F3EC' : zone.stroke}
        lineWidth={selected ? 3 : 1.6}
        transparent depthWrite={false} depthTest={false} fog={false}
        renderOrder={selected ? 4 : 2}
      />
      <Html center position={[x, 12, z]} zIndexRange={selected || hovered ? [15, 14] : [10, 9]}>
        <button type="button" className="zone-marker" aria-label={`Zona ${zone.zone} · ${zone.name}`}
          aria-pressed={selected} data-highlight={hovered || selected}
          onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
          onClick={select}>
          {zone.zone}<span>{zone.shortName}</span>
        </button>
      </Html>
    </group>
  );
}

export function ZonesOverlay3D({ focus, onFocusCity }: {
  focus: CityFocus | null;
  onFocusCity: ZoneProps['onFocusCity'];
}) {
  return zones.map(zone => (
    <ZoneFootprint key={zone.zone} zone={zone} selected={focus?.zone === zone} onFocusCity={onFocusCity} />
  ));
}
