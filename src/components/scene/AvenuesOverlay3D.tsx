import { Fragment, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Vector3 } from 'three';
import { Avenue, avenuePoint, CityFocus, streets, zones } from '../../data/sanPedroZones';

interface AvenueProps {
  focus: CityFocus | null;
  onFocusCity: (focus: CityFocus) => void;
}

function labelFor(avenue: Avenue, focus: CityFocus | null) {
  const local = focus?.zone.streetNumbers.includes(avenue.number);
  const zone = local && focus ? focus.zone : zones.find(z => z.streetNumbers.includes(avenue.number))!;
  const [x, y, z] = avenuePoint(avenue, local ? zone : undefined);
  return { avenue, zone, local, anchor: new Vector3(x, y + 2, z), button: null as HTMLButtonElement | null };
}

function AvenuePath({ label, focus, onFocusCity }: AvenueProps & { label: ReturnType<typeof labelFor> }) {
  const [hovered, setHovered] = useState(false);
  const { avenue, zone, anchor } = label;
  const selected = focus?.avenue === avenue;
  const active = selected || hovered;
  return (
    <group>
      {avenue.pathsWorld3D.map((points, i) => (
        <Fragment key={i}>
          <Line points={points} lineWidth={active ? 6 : 2} color="#F7F3EC" opacity={active ? 1 : 0.78}
            transparent depthWrite={false} depthTest fog={false} renderOrder={active ? 7 : 5} />
          {active && (
            <Line points={points} lineWidth={2} color="#1F2A44" transparent depthTest
              depthWrite={false} fog={false} renderOrder={8} />
          )}
        </Fragment>
      ))}
      <Html center position={anchor} zIndexRange={active ? [19, 18] : [6, 5]}>
        <button type="button" ref={el => { label.button = el; }}
          className="avenue-marker" aria-label={avenue.name} aria-pressed={selected}
          onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
          onClick={() => onFocusCity({ zone, avenue })}>
          <span>{avenue.name}</span>
        </button>
      </Html>
    </group>
  );
}

export function AvenuesOverlay3D({ all, ...props }: AvenueProps & { all: boolean }) {
  const { focus } = props;
  const labels = useMemo(() => streets
    .filter(s => all || focus?.zone.streetNumbers.includes(s.number))
    .map(s => labelFor(s, focus)), [all, focus]);
  const point = useMemo(() => new Vector3(), []);
  const lastCheck = useRef(-1);

  // Reserve space for the zone badge and the chosen route. Collapse overlapping
  // callouts to dots without reading DOM layout or causing React frame updates.
  useFrame(({ camera, size, clock }) => {
    if (!focus || clock.elapsedTime - lastCheck.current < 0.1) return;
    lastCheck.current = clock.elapsedTime;
    const occupied = [new Vector3(...focus.zone.centerWorld3D).project(camera)];
    const selected = labels.find(l => l.avenue === focus.avenue);
    if (selected) occupied.push(selected.anchor.clone().project(camera));
    for (const label of labels) {
      if (!label.button) continue;
      if (!label.local) {
        if (label.button.dataset.expanded) delete label.button.dataset.expanded;
        continue;
      }
      point.copy(label.anchor).project(camera);
      const clear = label === selected || !occupied.some(other =>
        Math.abs(other.x - point.x) * size.width < 396 &&
        Math.abs(other.y - point.y) * size.height < 108
      );
      if (clear && label !== selected) occupied.push(point.clone());
      if (label.button.dataset.expanded !== String(clear)) label.button.dataset.expanded = String(clear);
    }
  });

  return labels.map(label => <AvenuePath key={`${focus?.zone.zone ?? 0}-${label.avenue.number}`} label={label} {...props} />);
}
