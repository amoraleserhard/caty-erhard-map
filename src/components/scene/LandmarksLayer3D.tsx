import { useState } from 'react';
import { Html, Line } from '@react-three/drei';
import { Landmark, landmarks } from '../../data/sanPedroZones';

interface LandmarkProps {
  selected?: Landmark;
  onLandmark: (landmark: Landmark) => void;
}

function Beacon({ landmark, selected, onLandmark }: LandmarkProps & { landmark: Landmark }) {
  const [hovered, setHovered] = useState(false);
  const [x, y, z] = landmark.worldPosition;
  const base = landmark.groundY + 0.35;
  const active = selected === landmark || hovered;
  return (
    <group position={[x, 0, z]}>
      <mesh rotation-x={-Math.PI / 2} position-y={base} renderOrder={9}>
        <ringGeometry args={[3.4, 4, 48]} />
        <meshBasicMaterial color="#F7F3EC" transparent depthTest depthWrite={false} fog={false} />
      </mesh>
      <Line points={[[0, base, 0], [0, y, 0]]} color="#A88B5C" lineWidth={1.5}
        transparent depthTest depthWrite={false} fog={false} renderOrder={10} />
      <Html center position={[0, y, 0]} zIndexRange={active ? [19, 18] : [12, 11]}>
        <button type="button" className="landmark-marker" aria-label={landmark.name}
          aria-pressed={selected === landmark} onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)} onClick={() => onLandmark(landmark)}>
          <span>{landmark.name}</span>
        </button>
      </Html>
    </group>
  );
}

export function LandmarksLayer3D(props: LandmarkProps) {
  return landmarks.map(landmark => <Beacon key={landmark.id} landmark={landmark} {...props} />);
}
