import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Hud } from '@react-three/drei';
import * as THREE from 'three';
import { BADGE_LIFT, ROAD_LIFT, streets, zones, type Avenue } from '../../data/sanPedroZones';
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

const SEGMENTS = 8;
const VERTS_PER_LABEL = (SEGMENTS + 1) * 2;
const TRIS_PER_LABEL = SEGMENTS * 2;
const SAMPLE_STEP = 4;

interface ResampledPoint {
  x: number;
  y: number;
  z: number;
  s: number;
  tx: number;
  tz: number;
}

interface AnchorCandidate {
  points: ResampledPoint[];
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  centerArc: number;
  minArc: number;
  maxArc: number;
  span: number;
}

// Resample each continuous OSM road path into equidistant centerline stations
// and measure smooth gently-curved runs so text hugs the exact street geometry.
function buildAnchors(path: Avenue['pathsWorld3D'][number]): AnchorCandidate[] {
  if (path.length < 2) return [];
  const raw = path.map(([x, y, z]) => new THREE.Vector3(x, y - ROAD_LIFT + 0.14, z));
  const samples: ResampledPoint[] = [{ x: raw[0].x, y: raw[0].y, z: raw[0].z, s: 0, tx: 1, tz: 0 }];
  let totalArc = 0;
  let next = SAMPLE_STEP;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 1e-4) continue;
    while (next <= length) {
      const t = next / length;
      totalArc += SAMPLE_STEP;
      samples.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        s: totalArc,
        tx: 1,
        tz: 0,
      });
      next += SAMPLE_STEP;
    }
    next -= length;
  }
  const n = samples.length;
  if (n < 3) return [];

  // Smooth local unit tangents across neighbors so curved letters never kink.
  for (let i = 0; i < n; i++) {
    const prev = samples[Math.max(0, i - 2)];
    const curr = samples[Math.min(n - 1, i + 2)];
    const dx = curr.x - prev.x;
    const dz = curr.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    samples[i].tx = dx / len;
    samples[i].tz = dz / len;
  }

  const candidates: AnchorCandidate[] = [];
  for (let i = 1; i < n - 1; i += 2) {
    const mid = samples[i];
    let leftIdx = i;
    let rightIdx = i;
    const maxRadius = Math.min(i, n - 1 - i, 44);
    for (let r = 1; r <= maxRadius; r++) {
      const a = samples[i - r];
      const b = samples[i + r];
      // Allow gentle road curves while rejecting sharp bends or hairpins.
      const dotL = samples[i - r + 1].tx * a.tx + samples[i - r + 1].tz * a.tz;
      const dotR = samples[i + r - 1].tx * b.tx + samples[i + r - 1].tz * b.tz;
      const dotCenterL = mid.tx * a.tx + mid.tz * a.tz;
      const dotCenterR = mid.tx * b.tx + mid.tz * b.tz;
      if (dotL < 0.94 || dotR < 0.94 || dotCenterL < 0.78 || dotCenterR < 0.78) break;
      leftIdx = i - r;
      rightIdx = i + r;
    }
    const minArc = samples[leftIdx].s;
    const maxArc = samples[rightIdx].s;
    const span = maxArc - minArc;
    if (span >= SAMPLE_STEP * 2) {
      candidates.push({
        points: samples,
        center: new THREE.Vector3(mid.x, mid.y, mid.z),
        tangent: new THREE.Vector3(mid.tx, 0, mid.tz),
        centerArc: mid.s,
        minArc,
        maxArc,
        span,
      });
    }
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

// Interpolate exact road centerline point & unit tangent at arc-length `arc`.
function sampleRouteAt(
  points: ResampledPoint[],
  arc: number,
  outPos: THREE.Vector3,
  outTan: THREE.Vector2,
) {
  const maxIdx = points.length - 1;
  const f = THREE.MathUtils.clamp(arc / SAMPLE_STEP, 0, maxIdx);
  const idx = Math.min(Math.floor(f), maxIdx - 1);
  const frac = f - idx;
  const a = points[idx];
  const b = points[idx + 1];
  outPos.set(
    a.x + (b.x - a.x) * frac,
    a.y + (b.y - a.y) * frac,
    a.z + (b.z - a.z) * frac,
  );
  const tx = a.tx + (b.tx - a.tx) * frac;
  const tz = a.tz + (b.tz - a.tz) * frac;
  const len = Math.hypot(tx, tz) || 1;
  outTan.set(tx / len, tz / len);
}

// Give signature primary avenues first choice, then shorter streets. Long boulevards have more fallback positions.
const routes = streets.map(street => ({
  number: street.number,
  primary: PRIMARY_AVENUE_NUMBERS.has(street.number),
  rank: priorityRank[street.number] ?? 99,
  zones: new Set(zones.filter(z => z.streetNumbers.includes(street.number)).map(z => z.zone)),
  name: (shortNames[street.number] ?? street.name.split(' / ')[0]).replace('Calzada ', 'Calz. ').toUpperCase(),
  anchors: street.pathsWorld3D
    .flatMap(buildAnchors)
    .filter(a => !nearCrossing(a.center))
    .sort((a, b) => b.span - a.span),
})).sort((a, b) => Number(b.primary) - Number(a.primary) || a.rank - b.rank || a.anchors.length - b.anchors.length);

const atlasSize = 2048;
const rowHeight = 100;

function createAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = atlasSize;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '700 58px Montserrat, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 13;
  ctx.strokeStyle = '#1F2A44';
  ctx.fillStyle = '#F7F3EC';
  const entries = routes.map(({ name }, i) => {
    const x = (i % 2) * (atlasSize / 2);
    const y = Math.floor(i / 2) * rowHeight;
    const width = Math.min(atlasSize / 2 - 32, Math.ceil(ctx.measureText(name).width));
    const midY = y + rowHeight * 0.5;
    ctx.strokeText(name, x + 16, midY, width);
    ctx.fillText(name, x + 16, midY, width);
    return {
      aspect: (width + 32) / (rowHeight - 20),
      u0: x / atlasSize,
      u1: (x + width + 32) / atlasSize,
      v0: 1 - (y + rowHeight - 10) / atlasSize,
      v1: 1 - (y + 10) / atlasSize,
    };
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return { entries, texture };
}

// Batch all road-hugging curved label strips into a single draw call.
function createBatch() {
  const maxLabels = routes.length * 2;
  const positions = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 3), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 2), 2);
  const colors = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 4).fill(1), 4);
  const indices: number[] = [];
  for (let l = 0; l < maxLabels; l++) {
    const base = l * VERTS_PER_LABEL;
    for (let s = 0; s < SEGMENTS; s++) {
      const bl = base + s * 2;
      const tl = bl + 1;
      const br = bl + 2;
      const tr = bl + 3;
      indices.push(bl, br, tl, tl, br, tr);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uvs);
  geometry.setAttribute('color', colors);
  geometry.setIndex(indices);
  const boxes = Array.from({ length: maxLabels + zones.length + crossingAnchors.length }, () => ({
    bounds: new THREE.Box2(),
    vertices: Array.from({ length: 4 }, () => new THREE.Vector2()),
  }));
  const stripVerts = Array.from({ length: VERTS_PER_LABEL }, () => new THREE.Vector3());
  return {
    geometry, positions, uvs, colors, boxes, stripVerts,
    pinScreens: pins.map(() => new THREE.Vector2()), showProperties: false,
    right: new THREE.Vector3(), point: new THREE.Vector3(), screen: new THREE.Vector2(),
    samplePos: new THREE.Vector3(), sampleTan: new THREE.Vector2(),
    projection: new THREE.Matrix4(), previous: new THREE.Matrix4(),
    width: 0, height: 0, showZones: false, showAllStreets: false, focusZone: undefined as number | undefined,
    atlas: null as THREE.Texture | null, ground: undefined as ReturnType<typeof terrainHeight>,
  };
}

// Use the projected quad edges as separating axes. Axis-aligned bounds alone
// would reject parallel diagonal streets even when there is ample space.
const nextCorner = [1, 3, 0, 2]; // bottom left -> bottom right -> top right -> top left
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
    if (!document.fonts.check('700 58px Montserrat')) {
      document.fonts.load('700 58px Montserrat').then(() => {
        if (!cancelled) setAtlas(createAtlas());
      }).catch(() => {}); // Keep the fallback lettering offline.
    }
    return () => { cancelled = true; };
  }, []);
  useEffect(() => () => atlas.texture.dispose(), [atlas]);
  useEffect(() => () => batch.geometry.dispose(), [batch]);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const {
      geometry, positions, colors, uvs, boxes, stripVerts,
      point, right, screen, samplePos, sampleTan, projection,
    } = batch;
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
    // Reserve space for the visible zone number + name pill so street names stay clear.
    const zoneRx = size.width < 768 ? 34 : 64;
    const zoneRy = size.width < 768 ? 17 : 22;
    if (showZones) for (const zone of zones) {
      const [zx, zy, zz] = zone.centerWorld3D;
      const badgeY = (ground ? ground(zx, zz) : zy - BADGE_LIFT) + BADGE_LIFT + 1.5;
      point.set(zx, badgeY, zz).applyMatrix4(projection);
      if (Math.abs(point.z) > 1) continue;
      screen.set(point.x * size.width / 2, point.y * size.height / 2);
      const { bounds, vertices } = boxes[occupied++];
      bounds.makeEmpty().expandByPoint(
        new THREE.Vector2(screen.x - zoneRx, screen.y - zoneRy),
      ).expandByPoint(
        new THREE.Vector2(screen.x + zoneRx, screen.y + zoneRy),
      );
      for (let k = 0; k < 4; k++) {
        vertices[k].set(
          screen.x + (k & 1 ? zoneRx : -zoneRx),
          screen.y + (k & 2 ? zoneRy : -zoneRy),
        );
      }
    }

    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      const inFocusedZone = focusZone !== undefined && route.zones.has(focusZone) && camera.position.y < 760;
      const routeAlpha = route.primary ? 1 : inFocusedZone ? Math.max(secondary, 0.92) : secondary;
      if (routeAlpha <= 0.01) continue;
      const entry = atlas.entries[i];
      let first: THREE.Vector3 | undefined;
      let fallback = -1;
      for (let j = 0; j <= route.anchors.length; j++) {
        const retry = j === route.anchors.length;
        if (retry && (fallback < 0 || first)) break;
        const candidate = route.anchors[retry ? fallback : j];
        const { points: routePts, center, tangent, centerArc, minArc, maxArc, span } = candidate;
        if (first && first.distanceToSquared(center) < 520 ** 2) continue;
        point.copy(center).applyMatrix4(projection);
        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue;
        const distance = camera.position.distanceTo(center);
        const units = distance / focal;
        const facing = right.dot(tangent);
        const elevation = Math.max(0.45, (camera.position.y - center.y) / distance);
        // Tighter, crisper lettering sits snugly along the street ribbon rather than floating wide.
        const height = (route.primary ? 22 - 4 * overview : 19) * units;
        const width = height * entry.aspect * (1 - 0.16 * overview);
        const halfWidth = width * 0.5;
        // Require the label to fit cleanly on the actual street polyline without overhanging.
        if (span < Math.min(width * 0.82, 72)) continue;
        const availableLeft = centerArc - minArc;
        const availableRight = maxArc - centerArc;
        if (availableLeft < halfWidth * 0.65 || availableRight < halfWidth * 0.65) continue;

        const sign = facing < 0 ? -1 : 1;
        const halfW = (height * 0.34) / Math.max(0.58, THREE.MathUtils.lerp(1, elevation, facing ** 2));
        const { bounds: box, vertices } = boxes[occupied];
        box.makeEmpty();
        let outOfDepth = false;
        for (let c = 0; c <= SEGMENTS; c++) {
          const u = c / SEGMENTS;
          const arc = THREE.MathUtils.clamp(centerArc + sign * (u - 0.5) * width, minArc, maxArc);
          sampleRouteAt(routePts, arc, samplePos, sampleTan);
          const nx = sign * sampleTan.y;
          const nz = -sign * sampleTan.x;
          const bx = samplePos.x - nx * halfW;
          const bz = samplePos.z - nz * halfW;
          const tx = samplePos.x + nx * halfW;
          const tz = samplePos.z + nz * halfW;
          const by = ground ? ground(bx, bz) + 0.14 : samplePos.y;
          const ty = ground ? ground(tx, tz) + 0.14 : samplePos.y;
          const vBot = stripVerts[c * 2].set(bx, by, bz);
          const vTop = stripVerts[c * 2 + 1].set(tx, ty, tz);

          point.copy(vBot).applyMatrix4(projection);
          if (Math.abs(point.z) > 1) { outOfDepth = true; break; }
          const sxB = point.x * size.width / 2;
          const syB = point.y * size.height / 2;
          box.expandByPoint(screen.set(sxB, syB));
          if (c === 0) vertices[0].set(sxB, syB);
          else if (c === SEGMENTS) vertices[1].set(sxB, syB);

          point.copy(vTop).applyMatrix4(projection);
          if (Math.abs(point.z) > 1) { outOfDepth = true; break; }
          const sxT = point.x * size.width / 2;
          const syT = point.y * size.height / 2;
          box.expandByPoint(screen.set(sxT, syT));
          if (c === 0) vertices[2].set(sxT, syT);
          else if (c === SEGMENTS) vertices[3].set(sxT, syT);
        }
        if (outOfDepth) continue;
        box.expandByScalar(2.5);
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
        const baseVertex = count * VERTS_PER_LABEL;
        for (let c = 0; c <= SEGMENTS; c++) {
          const u = c / SEGMENTS;
          const uCoord = entry.u0 + (entry.u1 - entry.u0) * u;
          const vb = baseVertex + c * 2;
          const vt = vb + 1;
          const pb = stripVerts[c * 2];
          const pt = stripVerts[c * 2 + 1];
          positions.setXYZ(vb, pb.x, pb.y, pb.z);
          positions.setXYZ(vt, pt.x, pt.y, pt.z);
          uvs.setXY(vb, uCoord, entry.v0);
          uvs.setXY(vt, uCoord, entry.v1);
          colors.setW(vb, routeAlpha);
          colors.setW(vt, routeAlpha);
        }
        occupied++;
        count++;
        if (first || !route.primary || camera.position.y > 520) break;
        first = center;
      }
    }
    geometry.setDrawRange(0, count * TRIS_PER_LABEL * 3);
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
