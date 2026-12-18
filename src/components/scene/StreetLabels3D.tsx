import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Hud } from '@react-three/drei';
import * as THREE from 'three';
import { ROAD_LIFT, streets, zones, type Avenue } from '../../data/sanPedroZones';
import { PRIMARY_AVENUE_NUMBERS, sanPedroCrossings } from '../../data/sanPedroCrossings';
import { listings } from '../../data/ametriaSanPedroListings.json';
import { terrainHeight } from './LivingCity3D';

// Match the listing layer's unshifted pin positions. Hover labels and filters can
// change independently, so these are preferences, never hard exclusions.
const pins = listings.map(({ worldPos: [x, y, z] }) => new THREE.Vector3(x, y + 3.2, z));
const crossingAnchors = sanPedroCrossings.map(c => ({
  pos: new THREE.Vector3(...c.worldPos),
  worldClearance: c.kind === 'roundabout' ? c.radius + 14 : 10,
  minPad: c.kind === 'roundabout' ? (c.featured ? 15 : 11) : 8,
  isRoundabout: c.kind === 'roundabout',
  radius: c.radius,
}));
// Signature avenues placed first so Calzada del Valle and San Pedro's key arteries
// always win road-label placement at default city-wide overview.
const priorityRank: Record<number, number> = {
  18: 1, // Calzada del Valle
  17: 2, // Calzada San Pedro
  4: 3,  // Av. José Vasconcelos
  13: 4, // Av. Gómez Morín
  9: 5,  // Av. Alfonso Reyes
  10: 6, // Av. Ricardo Margáin
  1: 7,  // Av. Lázaro Cárdenas
  27: 8, // Av. Morones Prieto
  19: 9, // Av. Humberto Lobo
  11: 10, // Av. Roberto Garza Sada
  38: 11, // Av. Manuel J. Clouthier
};
const shortNames: Record<number, string> = {
  4: 'Av. Vasconcelos',
  6: 'Ant. Camino a San Agustín Ote.',
  7: 'Ant. Camino a San Agustín Pte.',
  17: 'Calz. San Pedro',
  18: 'Calz. del Valle',
  38: 'Av. Manuel Clouthier',
};

// Measure continuous straight runs across OSM vertices, never across path breaks.
// Retain alternate anchors so a long avenue can be labeled in a neighborhood view.
function anchors(path: Avenue['pathsWorld3D'][number]) {
  const points = path.map(([x, y, z]) => new THREE.Vector3(x, y - ROAD_LIFT + 0.28, z));
  const route = [points[0]];
  // Equidistant samples keep densely digitized bends from dominating placement.
  const interval = 6;
  let next = interval;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = Math.hypot(a.x - b.x, a.z - b.z);
    while (next <= length) {
      route.push(new THREE.Vector3().lerpVectors(a, b, next / length));
      next += interval;
    }
    next -= length;
  }
  const steps = route.length - 1;
  const candidates = [];
  for (let i = 1; i < steps; i += 2) {
    const center = route[i];
    const tangent = new THREE.Vector3();
    const direction = new THREE.Vector3();
    let span = 0;
    for (let r = 1; r <= Math.min(i, steps - i, 42); r++) {
      direction.subVectors(route[i + r], route[i - r]).setY(0);
      const distance = direction.length();
      if (distance < 0.96 * 2 * r * interval) break;
      direction.normalize();
      const tolerance = Math.max(0.65, distance * 0.025);
      let straight = true;
      for (let k = i - r; k <= i + r; k++) {
        const p = route[k];
        if (Math.abs((p.x - center.x) * direction.z - (p.z - center.z) * direction.x) > tolerance) {
          straight = false;
          break;
        }
      }
      if (!straight) break;
      tangent.copy(direction);
      span = distance;
    }
    if (span) candidates.push({ center, tangent, span });
  }
  return candidates;
}

// Keep road labels clear of roundabouts and iconic crossings in world space.
function nearCrossing(center: THREE.Vector3) {
  for (const c of crossingAnchors) {
    if (Math.hypot(center.x - c.pos.x, center.z - c.pos.z) < c.worldClearance) return true;
  }
  return false;
}

// Give signature primary avenues first choice, then shorter streets. Long boulevards have more fallback positions.
const routes = streets.map(street => ({
  number: street.number,
  primary: PRIMARY_AVENUE_NUMBERS.has(street.number),
  rank: priorityRank[street.number] ?? 99,
  zones: new Set(zones.filter(z => z.streetNumbers.includes(street.number)).map(z => z.zone)),
  name: (shortNames[street.number] ?? street.name.split(' / ')[0]).replace('Calzada ', 'Calz. ').toUpperCase(),
  anchors: street.pathsWorld3D
    .flatMap(anchors)
    .filter(a => !nearCrossing(a.center))
    .sort((a, b) => b.span - a.span),
})).sort((a, b) => Number(b.primary) - Number(a.primary) || a.rank - b.rank || a.anchors.length - b.anchors.length);

const atlasSize = 2048;
const rowHeight = 100;

function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = atlasSize;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '700 62px Montserrat, Arial, sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#1F2A44';
  ctx.fillStyle = '#F7F3EC';
  const entries = routes.map(({ name }, i) => {
    const x = i % 2 * atlasSize / 2;
    const y = Math.floor(i / 2) * rowHeight;
    const width = Math.min(atlasSize / 2 - 32, Math.ceil(ctx.measureText(name).width));
    ctx.strokeText(name, x + 16, y + 73, width);
    ctx.fillText(name, x + 16, y + 73, width);
    return {
      aspect: (width + 32) / rowHeight,
      u0: x / atlasSize, u1: (x + width + 32) / atlasSize,
      v0: 1 - (y + rowHeight - 14) / atlasSize, v1: 1 - (y + 6) / atlasSize,
    };
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return { entries, texture };
}

// Batch all the pavement quads into one draw. Each vertex carries its tier's fade.
function createBatch() {
  const count = routes.length * 2;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 12), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array(count * 8), 2);
  const colors = new THREE.BufferAttribute(new Float32Array(count * 16).fill(1), 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uvs);
  geometry.setAttribute('color', colors);
  geometry.setIndex(Array.from({ length: count }, (_, i) => [0, 1, 2, 2, 1, 3].map(k => i * 4 + k)).flat());
  const boxes = Array.from({ length: count + zones.length + crossingAnchors.length }, () => ({
    bounds: new THREE.Box2(),
    vertices: Array.from({ length: 4 }, () => new THREE.Vector2()),
  }));
  const corners = Array.from({ length: 4 }, () => new THREE.Vector3());
  return {
    geometry, positions, uvs, colors, boxes, corners,
    pinScreens: pins.map(() => new THREE.Vector2()), showProperties: false,
    right: new THREE.Vector3(), point: new THREE.Vector3(), screen: new THREE.Vector2(),
    projection: new THREE.Matrix4(), previous: new THREE.Matrix4(),
    width: 0, height: 0, showZones: false, showAllStreets: false, focusZone: undefined as number | undefined,
    atlas: null as THREE.Texture | null, ground: undefined as ReturnType<typeof terrainHeight>,
  };
}

// Use the projected quad edges as separating axes. Axis-aligned bounds alone
// would reject parallel diagonal streets even when there is ample space.
const nextCorner = [1, 3, 0, 2]; // bottom left → bottom right → top right → top left
function separated(a: THREE.Vector2[], b: THREE.Vector2[]) {
  for (let i = 0; i < 4; i++) {
    const p = a[i], q = a[nextCorner[i]];
    const dx = q.x - p.x, dy = q.y - p.y;
    const gap = -2 * Math.hypot(dx, dy);
    let outside = true;
    for (const v of b) {
      if (dx * (v.y - p.y) - dy * (v.x - p.x) >= gap) { outside = false; break; }
    }
    if (outside) return true;
  }
  return false;
}

export function StreetLabels3D({
  showZones,
  showProperties,
  showAllStreets = false,
  focusZone,
}: {
  showZones: boolean;
  showProperties: boolean;
  showAllStreets?: boolean;
  focusZone?: number;
}) {
  const scene = useThree(state => state.scene);
  const [ground, setGround] = useState<ReturnType<typeof terrainHeight>>();
  useLayoutEffect(() => {
    const height = terrainHeight(scene);
    setGround(() => height);
  }, [scene]);
  const [atlas, setAtlas] = useState(createAtlas);
  const batch = useMemo(createBatch, []);
  useEffect(() => {
    let cancelled = false;
    if (!document.fonts.check('700 62px Montserrat')) {
      document.fonts.load('700 62px Montserrat').then(() => {
        if (!cancelled) setAtlas(createAtlas());
      }).catch(() => {}); // Keep the fallback lettering offline.
    }
    return () => { cancelled = true; };
  }, []);
  useEffect(() => () => atlas.texture.dispose(), [atlas]);
  useEffect(() => () => batch.geometry.dispose(), [batch]);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const { geometry, positions, colors, uvs, boxes, corners, point, right, screen, projection } = batch;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (batch.previous.equals(projection) && batch.width === size.width && batch.height === size.height &&
        batch.atlas === atlas.texture && batch.showZones === showZones &&
        batch.showProperties === showProperties && batch.showAllStreets === showAllStreets &&
        batch.focusZone === focusZone && batch.ground === ground) return;
    batch.previous.copy(projection);
    batch.width = size.width;
    batch.height = size.height;
    batch.showZones = showZones;
    batch.showProperties = showProperties;
    batch.showAllStreets = showAllStreets;
    batch.focusZone = focusZone;
    batch.atlas = atlas.texture;
    batch.ground = ground;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    // Default overview shows only the 11 major avenues. Secondary streets fade in smoothly on zoom
    // (below y=460) or appear immediately on demand when "Todas las calles (38)" is turned on.
    const secondaryZoom = 1 - THREE.MathUtils.smoothstep(camera.position.y, 280, 460);
    const secondary = showAllStreets ? 1 : secondaryZoom;
    const overview = THREE.MathUtils.smoothstep(camera.position.y, 400, 1350);
    const focal = size.height * camera.projectionMatrix.elements[5] / 2;
    let occupied = 0, count = 0;
    let pinCount = 0;
    if (showProperties) for (const pin of pins) {
      point.copy(pin).applyMatrix4(projection);
      if (Math.abs(point.z) <= 1) batch.pinScreens[pinCount++].set(point.x * size.width / 2, point.y * size.height / 2);
    }
    // Always reserve screen space around every roundabout (at all altitudes) and around
    // iconic crossings once zoomed in, so no street label ever covers a roundabout or active crossing.
    for (const crossing of crossingAnchors) {
      if (!crossing.isRoundabout && camera.position.y >= 860) continue;
      point.copy(crossing.pos).applyMatrix4(projection);
      if (Math.abs(point.z) > 1) continue;
      screen.set(point.x * size.width / 2, point.y * size.height / 2);
      const dist = camera.position.distanceTo(crossing.pos);
      const projectedRadius = crossing.isRoundabout ? (crossing.radius * focal) / Math.max(dist, 1) + 5 : 0;
      const pad = Math.max(crossing.minPad, projectedRadius);
      const { bounds, vertices } = boxes[occupied++];
      bounds.makeEmpty().expandByPoint(screen).expandByScalar(pad);
      for (let k = 0; k < 4; k++) {
        vertices[k].set(screen.x + (k & 1 ? pad : -pad), screen.y + (k & 2 ? pad : -pad));
      }
    }
    const badgeRadius = 15; // Plus 2px of clearance in separated().
    if (showZones) for (const zone of zones) {
      point.fromArray(zone.centerWorld3D).applyMatrix4(projection);
      if (Math.abs(point.z) > 1) continue;
      screen.set(point.x * size.width / 2, point.y * size.height / 2);
      const { bounds, vertices } = boxes[occupied++];
      bounds.makeEmpty().expandByPoint(screen).expandByScalar(badgeRadius);
      for (let k = 0; k < 4; k++) {
        vertices[k].set(screen.x + (k & 1 ? badgeRadius : -badgeRadius), screen.y + (k & 2 ? badgeRadius : -badgeRadius));
      }
    }

    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      const inFocusedZone = focusZone !== undefined && route.zones.has(focusZone) && camera.position.y < 760;
      const routeAlpha = route.primary ? 1 : inFocusedZone ? Math.max(secondary, 0.92) : secondary;
      if (routeAlpha <= 0.01) continue;
      const entry = atlas.entries[i];
      let first: THREE.Vector3 | undefined;
      // Retry the best pin-obstructed candidate only when no clear run fits.
      let fallback = -1;
      for (let j = 0; j <= route.anchors.length; j++) {
        const retry = j === route.anchors.length;
        if (retry && (fallback < 0 || first)) break;
        const { center, tangent, span } = route.anchors[retry ? fallback : j];
        if (first && first.distanceToSquared(center) < 550 ** 2) continue;
        point.copy(center).applyMatrix4(projection);
        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue;
        const distance = camera.position.distanceTo(center);
        const units = distance / focal;
        const facing = right.dot(tangent);
        const elevation = Math.max(0.4, (camera.position.y - center.y) / distance);
        const height = (route.primary ? 30 - 6 * overview : 27) * units;
        const width = height * entry.aspect * (1 - 0.28 * overview);
        if (span < Math.min(width * 0.7, 85)) continue;
        // Reverse both axes (a half turn about Y) whenever the road runs right to left.
        const sign = facing < 0 ? -1 : 1;
        const halfX = sign * width * 0.5;
        const halfZ = sign * height * 0.4 / THREE.MathUtils.lerp(1, elevation, facing ** 2);
        const y = ground ? ground(center.x, center.z) + 0.16 : center.y;
        const { bounds: box, vertices } = boxes[occupied];
        box.makeEmpty();
        for (let k = 0; k < 4; k++) {
          const x = k & 1 ? halfX : -halfX, z = k & 2 ? -halfZ : halfZ;
          corners[k].set(center.x + tangent.x * x - tangent.z * z, y, center.z + tangent.z * x + tangent.x * z);
          point.copy(corners[k]).applyMatrix4(projection);
          box.expandByPoint(vertices[k].set(point.x * size.width / 2, point.y * size.height / 2));
        }
        box.expandByScalar(3);
        if (box.min.x < -size.width / 2 || box.max.x > size.width / 2 ||
            box.min.y < -size.height / 2 + Math.min(155, size.height * 0.17) ||
            box.max.y > size.height / 2 - Math.min(140, size.height * 0.16)) continue;
        let clash = false;
        for (let n = 0; n < occupied; n++) {
          const other = boxes[n];
          if (box.intersectsBox(other.bounds) && !separated(vertices, other.vertices) && !separated(other.vertices, vertices)) {
            clash = true;
            break;
          }
        }
        if (clash) continue;
        if (!retry) {
          for (let n = 0; n < pinCount; n++) {
            if (box.containsPoint(batch.pinScreens[n])) {
              if (fallback < 0) fallback = j;
              clash = true;
              break;
            }
          }
          if (clash) continue;
        }
        for (let k = 0; k < 4; k++) {
          const v = count * 4 + k;
          const p = corners[k];
          positions.setXYZ(v, p.x, p.y, p.z);
          uvs.setXY(v, k & 1 ? entry.u1 : entry.u0, k & 2 ? entry.v1 : entry.v0);
          colors.setW(v, routeAlpha);
        }
        occupied++;
        count++;
        if (first || !route.primary || camera.position.y > 520) break;
        first = center;
      }
    }
    geometry.setDrawRange(0, count * 6);
    positions.needsUpdate = colors.needsUpdate = uvs.needsUpdate = true;
  });

  return (
    // Use the same perspective camera after the city's color grading and SMAA.
    // This preserves the atlas colors and keeps sloping tiles from clipping glyphs.
    <Hud renderPriority={2}>
      <mesh geometry={batch.geometry} renderOrder={6} frustumCulled={false} raycast={() => {}}>
        <meshBasicMaterial map={atlas.texture} vertexColors transparent fog={false} toneMapped={false}
          depthTest={false} depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </mesh>
    </Hud>
  );
}
