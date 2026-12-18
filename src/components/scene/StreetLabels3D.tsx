import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Hud } from '@react-three/drei';
import * as THREE from 'three';
import {
  BADGE_LIFT,
  MAIN_AVENUE_NUMBERS,
  ROAD_LIFT,
  ROUNDABOUT_AND_CROSSING_EXCLUSIONS,
  streets,
  zones,
  type Avenue,
} from '../../data/sanPedroZones';
import { sanPedroCrossings } from '../../data/sanPedroCrossings';
import { listings } from '../../data/ametriaSanPedroListings.json';
import { terrainHeight } from './LivingCity3D';

// Match the listing layer's unshifted pin positions. Hover labels and filters can
// change independently, so these are preferences, never hard exclusions.
const pins = listings.map(({ worldPos: [x, y, z] }) => new THREE.Vector3(x, y + 3.2, z));
const shortNames: Record<number, string> = {
  4: 'Av. José Vasconcelos',
  6: 'Ant. Camino a San Agustín Ote.',
  7: 'Ant. Camino a San Agustín Pte.',
  38: 'Av. Manuel Clouthier',
};

// Unified list of roundabouts & iconic crossings to keep clear of street labels
// (combining all rendered 3D roundabouts from RoundaboutsLayer3D with key junctions).
const EXCLUSION_ZONES = (() => {
  const merged: { x: number; y: number; z: number; radius: number; screenRadius: number }[] = [];
  const addUnique = (x: number, y: number, z: number, radius: number, screenRadius: number) => {
    const existing = merged.find(item => Math.hypot(item.x - x, item.z - z) < 18);
    if (existing) {
      existing.radius = Math.max(existing.radius, radius);
      existing.screenRadius = Math.max(existing.screenRadius, screenRadius);
    } else {
      merged.push({ x, y, z, radius, screenRadius });
    }
  };
  for (const c of sanPedroCrossings) {
    const worldR = c.kind === 'roundabout' ? Math.max(11, c.radius + 3.5) : 10;
    const screenR = c.kind === 'roundabout' ? 13 : 10;
    addUnique(c.worldPos[0], c.worldPos[1], c.worldPos[2], worldR, screenR);
  }
  for (const c of ROUNDABOUT_AND_CROSSING_EXCLUSIONS) {
    addUnique(c.position[0], c.position[1], c.position[2], c.radius, c.screenRadius);
  }
  return merged;
})();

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

// Squared distance in XZ from point (px, pz) to segment (ax, az)-(bx, bz).
function pointToSegmentDistSqXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

function overlapsCrossingWorld(
  center: THREE.Vector3,
  tangent: THREE.Vector3,
  halfLen: number,
  halfWidth: number,
  overview: number
) {
  const effectiveHalfLen = halfLen * THREE.MathUtils.lerp(0.95, 0.22, overview);
  const ax = center.x - tangent.x * effectiveHalfLen;
  const az = center.z - tangent.z * effectiveHalfLen;
  const bx = center.x + tangent.x * effectiveHalfLen;
  const bz = center.z + tangent.z * effectiveHalfLen;
  for (const crossing of EXCLUSION_ZONES) {
    const clearance =
      crossing.radius * THREE.MathUtils.lerp(1.0, 0.68, overview) +
      halfWidth * THREE.MathUtils.lerp(0.75, 0.14, overview);
    if (
      pointToSegmentDistSqXZ(crossing.x, crossing.z, ax, az, bx, bz) <
      clearance * clearance
    ) {
      return true;
    }
  }
  return false;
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
  if (candidates.length === 0 && n >= 3) {
    const mid = samples[Math.floor(n / 2)];
    candidates.push({
      points: samples,
      center: new THREE.Vector3(mid.x, mid.y, mid.z),
      tangent: new THREE.Vector3(mid.tx, 0, mid.tz),
      centerArc: mid.s,
      minArc: samples[0].s,
      maxArc: samples[n - 1].s,
      span: samples[n - 1].s - samples[0].s,
    });
  }
  return candidates;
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

// Give shorter main avenues first choice. Long boulevards have more fallback positions.
const routes = streets.map(street => ({
  number: street.number,
  primary: MAIN_AVENUE_NUMBERS.has(street.number),
  name: (shortNames[street.number] ?? street.name.split(' / ')[0]).replace('Calzada ', 'Calz. ').toUpperCase(),
  anchors: street.pathsWorld3D.flatMap(buildAnchors).sort((a, b) => b.span - a.span),
})).sort((a, b) => Number(b.primary) - Number(a.primary) || a.anchors.length - b.anchors.length);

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

// Batch all road-hugging curved ribbons into one draw. Each vertex carries its tier's fade.
function createBatch() {
  const maxLabels = routes.length * 2;
  const positions = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 3), 3);
  const uvs = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 2), 2);
  const colors = new THREE.BufferAttribute(new Float32Array(maxLabels * VERTS_PER_LABEL * 4).fill(1), 4);
  const indices: number[] = [];
  for (let i = 0; i < maxLabels; i++) {
    const base = i * VERTS_PER_LABEL;
    for (let s = 0; s < SEGMENTS; s++) {
      const a = base + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uvs);
  geometry.setAttribute('color', colors);
  geometry.setIndex(indices);
  const boxes = Array.from(
    { length: maxLabels + zones.length + EXCLUSION_ZONES.length },
    () => ({
      bounds: new THREE.Box2(),
      vertices: Array.from({ length: 4 }, () => new THREE.Vector2()),
    })
  );
  const stripVerts = Array.from({ length: VERTS_PER_LABEL }, () => new THREE.Vector3());
  return {
    geometry, positions, uvs, colors, boxes, stripVerts,
    pinScreens: pins.map(() => new THREE.Vector2()), showProperties: false,
    right: new THREE.Vector3(), point: new THREE.Vector3(), screen: new THREE.Vector2(),
    samplePos: new THREE.Vector3(), sampleTan: new THREE.Vector2(),
    projection: new THREE.Matrix4(), previous: new THREE.Matrix4(),
    width: 0, height: 0, showZones: false, showAllStreets: false,
    selectedStreetNumber: undefined as number | undefined,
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
  selectedStreetNumber,
  showAllStreets = false,
}: {
  showZones: boolean;
  showProperties: boolean;
  selectedStreetNumber?: number;
  showAllStreets?: boolean;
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
  useEffect(() => () => {
    delete document.documentElement.dataset.visibleStreets;
  }, []);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const {
      geometry, positions, colors, uvs, boxes, stripVerts,
      point, right, screen, samplePos, sampleTan, projection,
    } = batch;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (
      batch.previous.equals(projection) &&
      batch.width === size.width &&
      batch.height === size.height &&
      batch.atlas === atlas.texture &&
      batch.showZones === showZones &&
      batch.showProperties === showProperties &&
      batch.showAllStreets === showAllStreets &&
      batch.selectedStreetNumber === selectedStreetNumber &&
      batch.ground === ground
    ) return;
    batch.previous.copy(projection);
    batch.width = size.width;
    batch.height = size.height;
    batch.showZones = showZones;
    batch.showProperties = showProperties;
    batch.showAllStreets = showAllStreets;
    batch.selectedStreetNumber = selectedStreetNumber;
    batch.atlas = atlas.texture;
    batch.ground = ground;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const secondary = showAllStreets ? 1 : 1 - THREE.MathUtils.smoothstep(camera.position.y, 320, 520);
    const overview = THREE.MathUtils.smoothstep(camera.position.y, 400, 1350);
    const focal = size.height * camera.projectionMatrix.elements[5] / 2;
    let occupied = 0, count = 0;
    let pinCount = 0;
    if (showProperties) for (const pin of pins) {
      point.copy(pin).applyMatrix4(projection);
      if (Math.abs(point.z) <= 1) batch.pinScreens[pinCount++].set(point.x * size.width / 2, point.y * size.height / 2);
    }

    const reserveBox = (worldPos: [number, number, number], rx: number, ry: number) => {
      point.fromArray(worldPos).applyMatrix4(projection);
      if (Math.abs(point.z) > 1) return;
      screen.set(point.x * size.width / 2, point.y * size.height / 2);
      const { bounds, vertices } = boxes[occupied++];
      bounds.setFromCenterAndSize(screen, new THREE.Vector2(rx * 2, ry * 2));
      for (let k = 0; k < 4; k++) {
        vertices[k].set(
          screen.x + (k & 1 ? rx : -rx),
          screen.y + (k & 2 ? ry : -ry)
        );
      }
    };

    // Reserve screen space around rendered 3D roundabouts and iconic crossings so labels stay clear.
    const crossingScale = THREE.MathUtils.lerp(1.0, 0.35, overview);
    for (const crossing of EXCLUSION_ZONES) {
      const r = crossing.screenRadius * crossingScale;
      reserveBox([crossing.x, crossing.y, crossing.z], r, r);
    }

    if (showZones) for (const zone of zones) {
      const [zx, zy, zz] = zone.centerWorld3D;
      reserveBox([zx, zy - BADGE_LIFT + 2.4, zz], 35, 11);
    }

    // Evaluate the selected street first so it always renders cleanly when chosen.
    const order: number[] = [];
    if (selectedStreetNumber !== undefined) {
      const selIdx = routes.findIndex(r => r.number === selectedStreetNumber);
      if (selIdx >= 0) order.push(selIdx);
    }
    for (let i = 0; i < routes.length; i++) {
      if (routes[i].number !== selectedStreetNumber) order.push(i);
    }

    const visibleNumbers: number[] = [];
    for (const i of order) {
      const route = routes[i];
      const isSelected = route.number === selectedStreetNumber;
      if (!route.primary && !isSelected && !secondary) continue;
      const entry = atlas.entries[i];
      let first: THREE.Vector3 | undefined;
      // Retry the best pin-obstructed candidate only when no clear run fits.
      let fallback = -1;
      for (let j = 0; j <= route.anchors.length; j++) {
        const retry = j === route.anchors.length;
        if (retry && (fallback < 0 || first)) break;
        const { points: routePts, center, tangent, centerArc, minArc, maxArc, span } = route.anchors[retry ? fallback : j];
        if (first && first.distanceToSquared(center) < 550 ** 2) continue;
        point.copy(center).applyMatrix4(projection);
        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue;
        const distance = camera.position.distanceTo(center);
        const units = distance / focal;
        const facing = right.dot(tangent);
        const elevation = Math.max(0.4, (camera.position.y - center.y) / distance);
        const height = (route.primary || isSelected ? 21 - 5.5 * overview : 19) * units;
        const width = height * entry.aspect * (1 - 0.24 * overview);
        const halfWidth = width * 0.5;
        const minSpan = isSelected
          ? 0
          : route.primary
            ? Math.min(width * 0.48, 42)
            : Math.min(width * 0.78, 72);
        if (span < minSpan) continue;
        const availableLeft = centerArc - minArc;
        const availableRight = maxArc - centerArc;
        const sideNeed = isSelected ? 0 : route.primary ? halfWidth * 0.45 : halfWidth * 0.65;
        if (availableLeft < sideNeed || availableRight < sideNeed) continue;

        const sign = facing < 0 ? -1 : 1;
        const halfW = (height * 0.34) / Math.max(0.58, THREE.MathUtils.lerp(1, elevation, facing ** 2));

        // Never allow a street label ribbon to cover a roundabout or iconic crossing.
        if (overlapsCrossingWorld(center, tangent, halfWidth, halfW, overview)) continue;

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
        if (
          box.min.x < -size.width / 2 ||
          box.max.x > size.width / 2 ||
          box.min.y < -size.height / 2 + Math.min(155, size.height * 0.17) ||
          box.max.y > size.height / 2 - Math.min(140, size.height * 0.16)
        ) continue;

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

        const alpha = route.primary || isSelected ? 1 : secondary;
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
          colors.setW(vb, alpha);
          colors.setW(vt, alpha);
        }
        occupied++;
        count++;
        if (!visibleNumbers.includes(route.number)) visibleNumbers.push(route.number);
        if (first || (!route.primary && !isSelected) || camera.position.y > 520) break;
        first = center;
      }
    }
    geometry.setDrawRange(0, count * TRIS_PER_LABEL * 3);
    positions.needsUpdate = colors.needsUpdate = uvs.needsUpdate = true;
    visibleNumbers.sort((a, b) => a - b);
    document.documentElement.dataset.visibleStreets = visibleNumbers.join(',');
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
