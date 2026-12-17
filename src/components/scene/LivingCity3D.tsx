import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { streets } from '../../data/sanPedroZones';
import type { TimeOfDay } from '../../data/listings';

type Height = (x: number, z: number) => number | undefined;

// The two meshes are quantized independently, in steps larger than the
// distance from asphalt to soil. Restore the exporter's offsets against the
// exact DEM triangles before first draw. Cache by shared GLTF geometry.
const grids = new WeakMap<THREE.BufferGeometry, (x: number, z: number) => number>();
export function terrainHeight(root: THREE.Object3D) {
  const mesh = root.getObjectByName('Sierra_Limestone_Pine')?.getObjectByProperty('isMesh', true);
  if (!(mesh instanceof THREE.Mesh)) return;
  const cached = grids.get(mesh.geometry);
  if (cached) return cached;
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.getAttribute('position');
  const xs = new Set<number>(), zs = new Set<number>();
  const vertices = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray(vertices, i * 3);
    xs.add(vertices[i * 3]);
    zs.add(vertices[i * 3 + 2]);
  }
  const nx = xs.size, nz = zs.size;
  if (nx * nz !== pos.count || nx < 2 || nz < 2) return;
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
  const dx = (nx - 1) / (X[nx - 1] - X[0]), dz = (nz - 1) / (Z[nz - 1] - Z[0]);
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < vertices.length; i += 3) {
    const col = Math.round((vertices[i] - X[0]) * dx);
    const row = Math.round((vertices[i + 2] - Z[0]) * dz);
    heights[row * nx + col] = vertices[i + 1];
  }
  const height = (x: number, z: number) => {
    let i = Math.floor((x - X[0]) * dx), j = Math.floor((z - Z[0]) * dz);
    // The rounded grid lines can lie either side of the ideal cell boundary.
    if (x < X[i]) i--;
    else if (x > X[i + 1]) i++;
    if (z < Z[j]) j--;
    else if (z > Z[j + 1]) j++;
    i = Math.max(0, Math.min(nx - 2, i));
    j = Math.max(0, Math.min(nz - 2, j));
    const u = (x - X[i]) / (X[i + 1] - X[i]), v = (z - Z[j]) / (Z[j + 1] - Z[j]);
    const k = j * nx + i;
    return u + v <= 1
      ? heights[k] * (1 - u - v) + heights[k + 1] * u + heights[k + nx] * v
      : heights[k + nx + 1] * (u + v - 1) + heights[k + 1] * (1 - v) + heights[k + nx] * (1 - u);
  };
  grids.set(mesh.geometry, height);
  return height;
}

// Matches build_gta_terrain_2026.py. The source has a single scale and
// translation per layer. Float or legacy assets retain their original heights.
const lifts: Record<string, number> = {
  Park: .041, Meadow: .04, Campus: .04, Walk: .048, Pitch: .045, Rough: .04,
  Fairway: .043, Putting: .046, Bunker: .046, Water_Pool: .05, Santa_Catarina_Gravel: .046,
  Riverbed: .043, Riparian: .041, Curb: .06, Residential: .069, Street: .078, Avenue: .089, Stripe: .1,
};

export function drapeCitySurfaces(root: THREE.Object3D) {
  const height = terrainHeight(root);
  if (!height) return;
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const lift = lifts[node.material.name];
    const pos = node.geometry.getAttribute('position');
    if (lift === undefined || !(pos.array instanceof Uint16Array) || pos.normalized) return;
    node.updateWorldMatrix(true, false);
    const m = node.matrixWorld.elements;
    const vertices = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      vertices[i * 3] = x;
      vertices[i * 3 + 1] = (height(x * m[0] + m[12], z * m[10] + m[14]) + lift - m[13]) / m[5];
      vertices[i * 3 + 2] = z;
    }
    node.geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  });
}

// Index only the named surface. Meshopt stores quantized positions with a
// node transform, so interpolate the actual rendered triangle in world space.
function surface(root: THREE.Object3D, name: string): Height {
  const layer = root.getObjectByName(name);
  const mesh = layer?.getObjectByProperty('isMesh', true);
  if (!(mesh instanceof THREE.Mesh) || !mesh.geometry.index) return () => undefined;
  mesh.updateWorldMatrix(true, false);
  const geometry: THREE.BufferGeometry = mesh.geometry;
  const positions = geometry.getAttribute('position');
  const indices = geometry.index!.array;
  const vertices = new Float32Array(positions.count * 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).toArray(vertices, 3 * i);
  }
  const bins = new Map<number, number[]>();
  const cell = (v: number) => Math.floor(v / 16);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const x0 = cell(Math.min(vertices[a], vertices[b], vertices[c]));
    const x1 = cell(Math.max(vertices[a], vertices[b], vertices[c]));
    const z0 = cell(Math.min(vertices[a + 2], vertices[b + 2], vertices[c + 2]));
    const z1 = cell(Math.max(vertices[a + 2], vertices[b + 2], vertices[c + 2]));
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = x * 1024 + z;
        const bin = bins.get(key);
        if (bin) bin.push(i);
        else bins.set(key, [i]);
      }
    }
  }
  return (x, z) => {
    const bin = bins.get(cell(x) * 1024 + cell(z));
    if (!bin) return;
    for (const i of bin) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const dx = x - vertices[a], dz = z - vertices[a + 2];
      const bx = vertices[b] - vertices[a], bz = vertices[b + 2] - vertices[a + 2];
      const cx = vertices[c] - vertices[a], cz = vertices[c + 2] - vertices[a + 2];
      const det = bx * cz - bz * cx;
      if (!det) continue;
      const u = (dx * cz - dz * cx) / det, v = (dz * bx - dx * bz) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) {
        return vertices[a + 1] * (1 - u - v) + vertices[b + 1] * u + vertices[c + 1] * v;
      }
    }
  };
}

// The road and building surveys overlap at a few corners. These clearance
// rectangles come from fabric_*.json and san_pedro_2026_inside_sp.json:
// intersect the lane samples with footprints expanded by a car half-diagonal,
// then pad by half a sample and merge neighboring bounds. Keep this small
// subset here so traffic doesn't have to load the full building survey.
const obstructions = [
  [-1786,-243,-1775,-223], [-907,-261,-900,-252], [-889,-254,-876,-247],
  [-875,-91,-868,-84], [-801,-222,-790,-210], [-797,-63,-782,-52],
  [-786,-215,-774,-207], [-762,-199,-748,-186], [-717,169,-697,188],
  [-710,-10,-691,8], [-671,22,-666,27], [-652,-142,-646,-138],
  [-642,17,-634,22], [-637,27,-633,30], [-619,22,-611,30],
  [-614,-186,-603,-171], [-578,-115,-567,-105], [-571,49,-554,68],
  [-565,-306,-560,-301], [-555,-331,-544,-323], [-550,-102,-544,-95],
  [-549,-346,-542,-337], [-539,55,-524,77], [-526,80,-521,84],
  [-461,104,-455,109], [-294,173,-286,183], [-282,302,-275,308],
  [-182,-67,-169,-50], [-159,205,-143,227], [-134,205,-131,208],
  [-108,215,-104,218], [-97,217,-86,224], [-81,221,-76,224],
  [10,-74,24,-60], [17,93,24,99], [25,25,30,34],
  [77,148,84,155], [210,-203,214,-200], [443,-30,447,-26],
];
function obstructed(x: number, z: number) {
  for (const b of obstructions) {
    if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return true;
  }
  return false;
}

// Street labels have a deliberate vertical lift. Sample both right-hand
// lanes against the Avenue mesh instead and split wherever the datasets diverge.
function lanes(root: THREE.Object3D) {
  const avenue = surface(root, 'Avenue');
  // Tertiary access street at Fashion Drive from roads_and_landscape_sp.
  const entrance = {
    number: 0, pathsWorld3D: [[[384.31,0,-59.57],[388.18,0,-54.95],[388.84,0,-53.92],
      [391.73,0,-49.29],[393.79,0,-44.71],[395.05,0,-38.61],[395.25,0,-36.43],
      [395.34,0,-35.26],[395.68,0,-30.92]]],
  };
  const major = new Set([1, 4, 9, 10, 11, 13, 17, 18, 19, 27]);
  const routes: THREE.Vector3[][] = [];
  const lamps: { base: THREE.Vector3; yaw: number }[] = [];
  const accessRoutes: THREE.Vector3[][] = [];
  for (const street of [...streets, entrance]) {
    const local = street === entrance;
    if (!local && !major.has(street.number)) continue;
    const asphalt = local ? surface(root, 'Street') : avenue;
    for (const path of street.pathsWorld3D) {
      if (path.length < 3) continue;
      for (const points of [path, [...path].reverse()]) {
        let run: THREE.Vector3[] = [];
        let nextLamp = 4;
        const finish = () => {
          if (run.length >= 32) (local ? accessRoutes : routes).push(run);
          run = [];
        };
        for (let i = 1; i < points.length; i++) {
          const [x, , z] = points[i - 1];
          const dx = points[i][0] - x, dz = points[i][2] - z;
          const length = Math.hypot(dx, dz);
          if (length < 0.01) continue;
          const steps = Math.ceil(length / 0.6);
          for (let j = 0; j < steps; j++) {
            const px = x + dx * j / steps - dz * 0.35 / length;
            const pz = z + dz * j / steps + dx * 0.35 / length;
            const y = asphalt(px, pz);
            // One row per boulevard, spaced by arc length, never bridging gaps.
            if (!local && points === path) {
              nextLamp -= length / steps;
              if (nextLamp <= 0) {
                nextLamp += 7;
                const lx = px - dz * 0.53 / length, lz = pz + dx * 0.53 / length;
                const ly = asphalt(lx, lz);
                if (ly !== undefined) lamps.push({ base: new THREE.Vector3(lx, ly, lz), yaw: Math.atan2(dz, -dx) });
              }
            }
            // Validate the tire tracks too. Never join the two sides of a
            // missing road section, even on tight bends or divided avenues.
            const nx = dz * .2 / length, nz = -dx * .2 / length;
            const last = run[run.length - 1];
            if (y === undefined || obstructed(px, pz) || asphalt(px + nx, pz + nz) === undefined ||
                asphalt(px - nx, pz - nz) === undefined ||
                (last && Math.hypot(px - last.x, y - last.y, pz - last.z) > 1)) finish();
            else run.push(new THREE.Vector3(px, y, pz));
          }
        }
        finish();
      }
    }
  }
  // Equal spacing over the combined lane length favors longer boulevards.
  const total = routes.reduce((n, route) => n + route.length, 0);
  const cars = [];
  let start = total / 200;
  for (const route of routes) {
    for (let i = start; i < route.length; i += total / 100) {
      cars.push({ route, offset: i, speed: 2.9 + (cars.length % 5) * 0.28 });
    }
    start = (start - route.length) % (total / 100);
    if (start < 0) start += total / 100;
  }
  for (const route of accessRoutes) {
    for (let j = 0; j < 4; j++) cars.push({ route, offset: (j + .5) * (route.length - 1) / 4, speed: 2.12 });
  }
  return { cars, lamps };
}

// All parts share a single vertex-colored material per instance batch.
// Local forward is +Z. One world unit is five meters.
function part(color: number, w: number, h: number, d: number, x: number, y: number, z: number,
              round = false, roll = 0, pitch = 0) {
  const shape = round ? new THREE.IcosahedronGeometry(0.55) : new THREE.BoxGeometry().toNonIndexed();
  shape.scale(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z);
  return paintGeometry(shape, color);
}

function paintGeometry(shape: THREE.BufferGeometry, color: number) {
  const tint = new THREE.Color(color);
  const colors = new Float32Array(shape.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return shape;
}

function batch(name: string, count: number, parts: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The instance positions span the valley and move outside their first frame bounds.
  mesh.frustumCulled = false;
  return mesh;
}

// Each quad stores its local light center in position. Expand in view space
// after instancing to keep the core round, even when a car turns or climbs.
function glowQuad(color: number, x = 0, z = 0, y = 0) {
  const quad = new THREE.PlaneGeometry();
  const rgb = new THREE.Color(color);
  const colors = new THREE.BufferAttribute(new Float32Array(12), 3);
  for (let i = 0; i < 4; i++) {
    quad.attributes.position.setXYZ(i, x, y, z);
    colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
  }
  return quad.setAttribute('color', colors);
}

function glowBatch(name: string, count: number, radius: number, quads: THREE.BufferGeometry[]) {
  const geometry = mergeGeometries(quads, false);
  quads.forEach(quad => quad.dispose());
  const material = new THREE.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { radius: { value: radius }, intensity: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float radius;
      varying vec2 offset;
      varying vec3 tint;
      void main() {
        vec4 center = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        offset = uv * 2.0 - 1.0;
        tint = color * (1.0 - smoothstep(280.0, 1250.0, -center.z));
        center.xy += offset * max(radius, -center.z * 0.003 / projectionMatrix[1][1]);
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float intensity;
      varying vec2 offset;
      varying vec3 tint;
      void main() {
        float r2 = dot(offset, offset);
        float glow = exp(-32.0 * r2) + 0.17 * exp(-5.5 * r2);
        gl_FragColor = vec4(tint * intensity * glow, 1.0);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.frustumCulled = false;
  return mesh;
}

const sides = [-1, 1];
function animal(coati: boolean) {
  const fur = coati ? 0x805238 : 0x332927;
  const scale = coati ? .42 : .62;
  const parts = [
    part(fur, .15, .155, .26, 0, .125, -.025, true),
    part(fur, .115, .115, .115, 0, .16, .105, true),
    part(0xb38b66, .063, .048, .06, 0, .143, .157, true),
    ...sides.map(s => part(fur, .035, .041, .03, s * .039, .205, .093, true)),
  ];
  if (coati) {
    for (let j = 0; j < 5; j++) {
      parts.push(part(j % 2 ? 0xb69267 : fur, .032, .054, .032, 0, .16 + j * .045, -.14 - j * .021, false, 0, -.44));
    }
  }
  return batch(coati ? 'Coatis' : 'Bears', coati ? 8 : 6, parts.map(g => g.scale(scale, scale, scale)));
}

type XZ = [number, number];
const tau = 2 * Math.PI;

// Precompute uniform arc-length samples once. Even the narrow hairpins of a
// promenade or cart return maintain walking speed. No curve work per frame.
function circuit(points: XZ[], height: Height) {
  const path = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true);
  path.arcLengthDivisions = Math.max(256, points.length * 12);
  const length = path.getLength();
  const route = path.getSpacedPoints(Math.ceil(length / .12));
  for (const point of route) point.y = height(point.x, point.z) ?? 0;
  return { route, length };
}

function oval(x: number, z: number, a: number, b: number, heading = 0, garden = false): XZ[] {
  return Array.from({ length: 48 }, (_, k) => {
    const t = k * tau / 48;
    // Same organic perimeter as park_gardens in build_gta_terrain_2026.py.
    const r = garden ? 1 + .074 * Math.sin(3 * t) + .048 * Math.sin(5 * t) : 1;
    const u = a * r * Math.cos(t), v = b * r * Math.sin(t);
    return [x + u * Math.cos(heading) - v * Math.sin(heading), z + u * Math.sin(heading) + v * Math.cos(heading)];
  });
}

// The five open Walk ribbons exported by campestre(). Make a close return
// along the opposite edge, rounding the ends instead of teleporting carts.
const cartPaths: XZ[][] = [
  [[31,9],[32,72],[31,118],[38,135],[71,130],[91,120],[115,106],[122,95]],
  [[82,-18],[78,-1],[82,24],[80,58],[82,87],[78,110],[71,130]],
  [[127,62],[130,38],[128,7],[131,-13],[120,-37]],
  [[158,111],[169,118],[174,135],[186,153],[203,166],[231,183],[263,194],[296,220]],
  [[160,82],[164,48],[166,22],[179,10],[209,27],[247,51],[286,77],[294,109],[302,155]],
];

function returnPath(points: XZ[]) {
  const side: XZ[] = [];
  for (let j = 1; j < points.length; j++) {
    const [x, z] = points[j - 1];
    const dx = points[j][0] - x, dz = points[j][1] - z;
    const d = Math.hypot(dx, dz);
    const n = Math.ceil(d / 1.5);
    for (let k = 0; k < n; k++) side.push([x + dx * k / n - .11 * dz / d, z + dz * k / n + .11 * dx / d]);
  }
  side.push(points[points.length - 1]);
  return side;
}

// One group per selected tee/pin pair. Follow the same sinusoidal fairway
// centerline as the course mesh, including the alternating dogleg direction.
const holes = [
  [0,39,14,39,124], [1,55,126,57,14], [2,74,11,72,119], [3,89,112,93,-11],
  [5,120,67,121,-31], [7,155,59,154,4], [10,220,43,183,144], [15,288,92,256,179],
];
const trails = [
  [-195,452], [-186,434], [-177,524], [-168,524], [-159,470], [-141,452],
  [-141,488], [-141,506], [-132,479], [-132,515], [-123,443], [-123,497],
  [-159,493], [-175,468],
];
const thermals = [[-202,510], [177,120], [-190,-390], [520,102], [-457,720], [-862,603]];

const withBase = (path: string) => import.meta.env.BASE_URL + path;

// Export uses floating-point positions in metres and identity node transforms.
// Keep one matrix buffer across the paint, trim and glass of each vehicle.
function prop(name: string, count: number, material: THREE.MeshStandardMaterial,
              parent?: THREE.InstancedMesh) {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, count);
  mesh.name = name;
  mesh.frustumCulled = false;
  if (parent) mesh.instanceMatrix = parent.instanceMatrix;
  else mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

function loadProps(parts: Map<string, THREE.InstancedMesh>, onReady: () => void) {
  // Keep the independently animated groups alive during fetch or on failure.
  let disposed = false;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.load(withBase('models/aaa-props-2026.glb'), ({ scene }) => {
    scene.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const target = parts.get(node.name);
      if (!disposed && target) {
        target.geometry.dispose();
        target.geometry = node.geometry.scale(.2, .2, .2);
      } else node.geometry.dispose();
      node.material.dispose();
    });
    if (!disposed) onReady();
  }, undefined, error => console.warn('Could not load living city models', error));
  return () => { disposed = true; };
}

function groundContacts(count: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [r, alpha] of [[0,.87],[.44,.72],[.67,.49],[.85,.13],[1,0]]) {
    gradient.addColorStop(r, `rgba(0,0,0,${alpha})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2), material, count);
  mesh.name = 'Ground contacts';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

function aircraft(plane: ReturnType<typeof prop>) {
  const nav = glowBatch('Wingtip lights', 1, .52, [glowQuad(0xff130b, 3.908, -1.836, 1.312), glowQuad(0x15ff7a, -3.908, -1.836, 1.312)]);
  const strobe = glowBatch('Flight beacon', 1, .77, [glowQuad(0xffffff, 0, -4.08, 2.336)]);
  nav.instanceMatrix = strobe.instanceMatrix = plane.instanceMatrix;
  // A pair of soft ribbons in local space. Widen and dissipate downstream.
  const ribbons = sides.map(s => new THREE.PlaneGeometry(1, 152).rotateX(Math.PI / 2).translate(s * 1.52, .284, -76.5));
  const trail = new THREE.InstancedMesh(mergeGeometries(ribbons), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `
      varying vec2 vUv;
      void main(){
        vUv = uv;
        vec3 p = position;
        p.x += (uv.x - .5) * (1.0 - uv.y) * 4.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      void main(){
        float edge = 1.0 - smoothstep(.0, .5, abs(vUv.x - .5));
        gl_FragColor = vec4(.93,.96,1., .36 * edge * vUv.y * (1. - smoothstep(.95, 1., vUv.y)));
      }`,
  }), 1);
  ribbons.forEach(g => g.dispose());
  trail.name = 'Contrails';
  trail.frustumCulled = false;
  trail.instanceMatrix = plane.instanceMatrix;
  const update = (time: number, pose: THREE.Object3D) => {
    // The return leg is far north beyond the map. Continuous heading at wrap.
    const phase = tau * time / 60;
    const t = phase - .71 * Math.sin(phase);
    const x = 2440 * Math.sin(t), z = 1260 * (Math.cos(t) - 1);
    pose.position.set(x - 500, 214 + 9 * Math.sin(t), z + x * .18 - 52);
    pose.rotation.set(0, Math.atan2(2440 * Math.cos(t), -1260 * Math.sin(t) + 439.2 * Math.cos(t)), 0);
    pose.updateMatrix();
    plane.setMatrixAt(0, pose.matrix);
    plane.instanceMatrix.needsUpdate = true;
    nav.material.uniforms.intensity.value = 1.7 + 6 * Math.pow(.5 + .5 * Math.cos(time * tau), 8);
    strobe.material.uniforms.intensity.value = time % 1.35 < .095 ? 10 : .14;
  };
  return { meshes: [plane, nav, strobe, trail], update };
}

function createCity(root: THREE.Scene, invalidate: () => void) {
  const ground = terrainHeight(root) ?? surface(root, 'Sierra_Limestone_Pine');
  const { cars, lamps } = lanes(root);
  const transform = new THREE.Matrix4();
  const parts = new Map<string, THREE.InstancedMesh>();
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    metalness: .55, roughness: .22, clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 1.6,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x163349, metalness: .15, roughness: .06, envMapIntensity: 2,
  });
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .31, roughness: .33 });
  const poles = prop('Avenue poles', lamps.length, trim);
  parts.set('Streetlamp_Pole', poles);
  const streetlights = glowBatch('Avenue lamps', lamps.length, .64, [glowQuad(0xffca7a, 0, .16, .849)]);
  streetlights.instanceMatrix = poles.instanceMatrix;
  poles.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  lamps.forEach(({ base, yaw }, i) => poles.setMatrixAt(i, transform.makeRotationY(yaw).setPosition(base)));

  const fleet = ['Sedan', 'SUV', 'Coupe', 'Van'].map((model, index) => {
    const count = Math.floor((cars.length + 3 - index) / 4);
    const body = prop(model + 's', count, paintMaterial);
    const detail = prop(model + ' trim', count, trim, body);
    const windows = prop(model + ' glass', count, glass, body);
    parts.set(`Vehicle_${model}_Body`, body);
    parts.set(`Vehicle_${model}_Detail`, detail);
    parts.set(`Vehicle_${model}_Glass`, windows);
    return [body, detail, windows];
  });
  const trafficMeshes = fleet.flat();
  // The lamps sit .23 m below the belt in front, .13 m at the rear.
  const belts = [.914, 1.072, .848, 1.139];
  const lights = glowBatch('Headlights and taillights', cars.length, .138, sides.flatMap(s => [
    glowQuad(0xffedcc, s * .132, .46, -.046),
    glowQuad(0xff2010, s * .132, -.46, -.026),
  ]));
  const paint = [0xfff8ef, 0xbec5cf, 0x434850, 0x273b5a, 0xd7c3a6, 0x822c40];
  const tint = new THREE.Color();
  cars.forEach((_, i) => fleet[i % 4][0].setColorAt(i >> 2, tint.setHex(paint[(i + (i >> 2)) % paint.length])));

  const walk = surface(root, 'Walk');
  const footpath = (x: number, z: number) => walk(x, z) ?? (ground(x, z) ?? 0) + .019;
  const course = surface(root, 'Fairway'), green = surface(root, 'Putting');
  const turf = (x: number, z: number) => green(x, z) ?? course(x, z) ?? ground(x, z);
  // Follow the sloped Paving ribbon in modern-corridor and the raised
  // Walk decks of Punto Valle, El Capitán and Juárez. Deck elevations are
  // measured on the decoded meshes, where the DEM can be below the deck.
  const arboleda: XZ[] = [
    [-37.1,29],[-34,28],[-31.5,27.4],[-28.2,26.5],[-25.1,26.2],[-25.2,28.8],
    [-25.7,31.8],[-26.9,34.5],[-28.2,36],[-30.5,35.3],[-33.1,32.8],[-35.5,30.9],
  ];
  const capitan: XZ[] = [
    [-163.18,-379.38],[-161.78,-378.21],[-160.48,-377.96],[-159.25,-377.5],
    [-158.41,-376.34],[-157.34,-375.15],[-155.28,-374.29],[-152.98,-373.82],
    [-151.73,-372.85],[-150.79,-371.31],[-150.44,-369.17],[-149.19,-367.48],
    [-147.97,-366.13],[-147.5,-365.02],[-147.4,-364.17],[-147.55,-362.69],
  ];
  const walks = [
    circuit(arboleda, (x,z) => Math.max(.184 + (z - 26.2) * .0107, ground(x,z) ?? 0)),
    circuit(oval(392.72, -39.1, 5.1, .39, 1.36), footpath), // Fashion Drive
    circuit(oval(13.2, -213.48, 7.3, .34, .273), () => -4.323), // Punto Valle
    circuit(oval(-182, -174, 14, 5, 1.87, true), footpath), // Centrito / Mississippi
    circuit(oval(520, 102, 36, 14, .05, true), footpath), // Rufino Tamayo
    circuit([...returnPath(capitan), ...returnPath([...capitan].reverse())], () => -6.15),
    circuit(oval(-962.185, -351.205, .39, 2.41, .372),
      (x,z) => Math.max(1.336, (ground(x,z) ?? 0) + .006)), // Juárez
    circuit(oval(-217, -144.15, 89, .75, .313), footpath), // Calzada
  ];
  const paths = cartPaths.map(points => circuit([...returnPath(points), ...returnPath([...points].reverse())], footpath));
  const fairways = holes.map(([i,x,z,u,v]) => {
    const heading = Math.atan2(v - z, u - x);
    const d = Math.hypot(u - x, v - z);
    const center = i === 2 ? .5 : i === 1 ? .57 : i % 3 === 0 ? .97 : .38;
    const points = oval(center * d, 0, 3.8, .75).map(([s,w]): XZ => {
      const r = w + 1.45 * Math.sin(tau * s / d) * (-1) ** i;
      return [x + s * Math.cos(heading) - r * Math.sin(heading), z + s * Math.sin(heading) + r * Math.cos(heading)];
    });
    return circuit(points, turf);
  });
  const ponds = [
    // Use the two visible Water_Pool_Park decks above the older terrain ponds.
    circuit(oval(508.39, 101.52, 2.78, .39), () => -3.944),
    circuit(oval(-159.2, -374.35, 2.09, 1.1, .52), () => -6.196),
  ];
  const carts = prop('Golf carts', 7, trim);
  const windshields = prop('Cart windshields', carts.count, glass, carts);
  const plane = prop('Airliner', 1, trim);
  parts.set('GolfCart_Mesh', carts);
  parts.set('GolfCart_Glass', windshields);
  parts.set('Airliner_Mesh', plane);
  const flight = aircraft(plane);
  const birds = batch('Hawks', 46, [part(0x493e39, .044, .042, .16, 0, 0, 0, true)]);
  const wings = batch('Wings', birds.count * 2, [part(0x403737, .24, .022, .092, .113, 0, 0, true)]);
  const ducks = batch('Ducks', 10, [
    part(0x90694d, .083, .075, .144, 0, .021, 0, true),
    part(0x254f45, .055, .062, .062, 0, .069, .048, true),
    part(0xdfaa52, .028, .015, .042, 0, .063, .085),
  ]);
  const bears = animal(false), coatis = animal(true);
  const paws = batch('Paws', trails.length * 4, [part(0x392c27, .045, .09, .057, 0, -.045, 0)]);
  const walkerCounts = [20, 13, 17, 21, 27, 23, 6, 29];
  const pedestrians = walkerCounts.flatMap((n, j) => Array.from({ length: n }, (_, i) => ({
    path: walks[j], offset: i / n, speed: .25 + (j % 4) * .014,
  })));
  const people = batch('Plaza pedestrians', pedestrians.length, [
    part(0xffffff, .089, .136, .059, 0, .221, 0),
    part(0xffddbf, .061, .074, .065, 0, .324, 0, true),
    part(0x473830, .065, .035, .068, 0, .35, -.004, true),
  ]);
  const golfers = batch('Golfers', fairways.length * 2, [
    part(0x77a9ad, .092, .139, .064, 0, .222, 0),
    part(0xe2a980, .062, .07, .065, 0, .322, 0, true),
    part(0xfffaf1, .071, .029, .092, 0, .354, .009),
  ]);
  const limbs = (people.count + golfers.count) * 2;
  const legs = batch('Strides', limbs, [
    part(0x38445b, .034, .147, .039, 0, -.071, 0),
    part(0xeee9de, .036, .024, .062, 0, -.148, .008),
  ]);
  const arms = batch('Arms', limbs, [
    part(0xf0eee3, .029, .074, .036, 0, -.026, 0),
    part(0xd8a281, .024, .069, .03, 0, -.094, 0),
  ]);
  const clubs = batch('Golf clubs', golfers.count, [
    part(0x54606b, .008, .213, .008, 0, -.106, 0),
    part(0x333c42, .047, .017, .019, .017, -.213, 0),
  ]);
  const clothes = [0x65768b, 0x9c7262, 0x738676, 0xd2b295, 0xbcc7ce, 0xf0eae1, 0x87778a];
  for (let i = 0; i < people.count; i++) people.setColorAt(i, tint.setHex(clothes[(i * 3) % clothes.length]));
  const details = [people, legs, arms, golfers, clubs, carts, windshields, birds, wings, bears, coatis, paws, ducks];
  const walkers = people.count + golfers.count;
  const contacts = groundContacts(walkers + carts.count + cars.length);
  const meshes = [...trafficMeshes, lights, ...details, poles, streetlights, contacts, ...flight.meshes];
  // Suppress floating light sprites and shadows until their models arrive.
  let modelsReady = false;
  const loadedMeshes = [...trafficMeshes, lights, carts, windshields, poles, streetlights, ...flight.meshes];
  for (const mesh of loadedMeshes) mesh.layers.disableAll();
  const cancelLoad = loadProps(parts, () => {
    modelsReady = true;
    for (const mesh of loadedMeshes) mesh.layers.enable(0);
    invalidate();
  });
  function dispose() {
    cancelLoad();
    contacts.material.map?.dispose();
    const materials = new Set<THREE.Material>();
    for (const mesh of meshes) {
      mesh.dispose();
      mesh.geometry.dispose();
      materials.add(mesh.material);
    }
    for (const material of materials) material.dispose();
  }
  const pose = new THREE.Object3D();
  const joint = new THREE.Object3D();
  const tangent = new THREE.Vector3();

  function follow(route: THREE.Vector3[], u: number, incline = false) {
    const j = Math.floor(u), a = route[j], b = route[j + 1];
    pose.position.lerpVectors(a, b, u - j);
    // Blend adjacent chord directions through a bend without cutting corners.
    tangent.subVectors(b, route[Math.max(0, j - 1)]).lerp(
      joint.position.subVectors(route[Math.min(route.length - 1, j + 2)], a), u - j);
    const pitch = incline ? -Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)) : 0;
    pose.rotation.set(pitch, Math.atan2(tangent.x, tangent.z), 0, 'YXZ');
  }
  function cruise(path: ReturnType<typeof circuit>, offset: number, distance: number, incline = false) {
    follow(path.route, ((offset + distance / path.length) % 1) * (path.route.length - 1), incline);
  }
  function attach(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, pitch: number, roll = 0) {
    joint.position.set(x, y, z);
    joint.rotation.set(pitch, 0, roll);
    joint.updateMatrix();
    mesh.setMatrixAt(index, transform.multiplyMatrices(pose.matrix, joint.matrix));
  }
  // Apply the same heading and grade as the axle line, before walk bob.
  function shadow(index: number, w: number, d: number) {
    joint.position.set(0, .004, 0);
    joint.rotation.set(0, 0, 0);
    joint.scale.set(w, 1, d);
    joint.updateMatrix();
    contacts.setMatrixAt(index, transform.multiplyMatrices(pose.matrix, joint.matrix));
    joint.scale.setScalar(1);
  }
  function stride(mesh: THREE.InstancedMesh, i: number, phase: number, walkAmount: number, swing = 0) {
    pose.updateMatrix();
    shadow(mesh === people ? i : people.count + i, .24, .29);
    const step = Math.sin(phase) * walkAmount;
    pose.position.y += .007 * (1 - step * step);
    pose.rotation.z = step * .045;
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    const base = (mesh === people ? i : people.count + i) * 2;
    for (const side of sides) {
      const index = side === 1 ? base : base + 1;
      attach(legs, index, side * .023, .153, 0, side * step * .43);
      attach(arms, index, side * .055, .273, 0, -side * step * .36 - (1 - walkAmount) * .8, swing);
    }
    if (mesh === golfers) {
      attach(clubs, i, .05 + .09 * Math.sin(swing), .273 - .09 * Math.cos(swing), .091, -.56, swing);
    }
  }

  const update = (time: number, mode: TimeOfDay, traffic: boolean, altitude = 0) => {
    // An explicit PMREM preserves the per-material reflection strengths.
    if (paintMaterial.envMap !== root.environment) {
      paintMaterial.envMap = glass.envMap = root.environment;
      paintMaterial.needsUpdate = glass.needsUpdate = true;
    }
    const nearby = altitude < 800;
    poles.visible = nearby && lamps.length > 0;
    contacts.visible = nearby;
    contacts.count = modelsReady ? walkers + carts.count + (traffic ? cars.length : 0) : walkers;
    streetlights.visible = mode !== 'day' && lamps.length > 0;
    streetlights.material.uniforms.intensity.value = mode === 'evening' ? 4.6 : .78;
    lights.material.uniforms.intensity.value = mode === 'evening' ? 6 : mode === 'golden' ? 2 : .92;
    for (const mesh of trafficMeshes) mesh.visible = nearby && traffic && mesh.count > 0;
    lights.visible = traffic && cars.length > 0;
    if (traffic) {
      for (let i = 0; i < cars.length; i++) {
        const { route, offset, speed } = cars[i];
        follow(route, (offset + speed * time) % (route.length - 1), true);
        pose.updateMatrix();
        // At city scale only the moving light sprites resolve on screen.
        if (nearby) {
          fleet[i % 4][0].setMatrixAt(i >> 2, pose.matrix);
          shadow(walkers + carts.count + i, .614, 1.31);
        }
        attach(lights, i, 0, belts[i % 4] * .2, 0, 0);
      }
      if (nearby) for (const [body] of fleet) body.instanceMatrix.needsUpdate = true;
      lights.instanceMatrix.needsUpdate = true;
    }
    flight.update(time, pose);
    // At the municipality scale even a cart is below a pixel. Skip its
    // draw and matrix work. Re-entry samples the same continuous city clock.
    for (const mesh of details) mesh.visible = nearby;
    if (!nearby) return;
    for (let i = 0; i < people.count; i++) {
      const { path, offset, speed } = pedestrians[i];
      cruise(path, offset, speed * time);
      stride(people, i, time * speed * 21 + i, 1);
    }
    for (let i = 0; i < golfers.count; i++) {
      const t = time + i * 3.19;
      const cycle = t % 12;
      // Integrate an ease-in/out walk followed by a planted four-second swing.
      const travel = (t - cycle) * 2 / 3 + Math.min(8, cycle) - Math.sin(Math.min(8, cycle) * tau / 8) * .36;
      const walking = 1 - THREE.MathUtils.smoothstep(cycle, 7.6, 8) + THREE.MathUtils.smoothstep(cycle, 11.6, 12);
      const swing = 1.84 * Math.sin(tau * THREE.MathUtils.smootherstep(cycle, 8.35, 11.48));
      cruise(fairways[i >> 1], (i % 2) * .48, travel * .235);
      pose.rotation.y += .43 * swing;
      stride(golfers, i, travel * 5.5, walking, swing);
    }
    for (let i = 0; i < carts.count; i++) {
      cruise(paths[i % paths.length], (i * .317) % 1, time * (.81 + i * .043), true);
      pose.updateMatrix();
      carts.setMatrixAt(i, pose.matrix);
      shadow(walkers + i, .395, .688);
    }
    for (let i = 0; i < ducks.count; i++) {
      cruise(ponds[i % 2], (i >> 1) / 5, time * (.09 + i % 2 * .022));
      pose.position.y += .003 * Math.sin(i + 3 * time);
      pose.updateMatrix();
      ducks.setMatrixAt(i, pose.matrix);
    }
    for (let i = 0; i < birds.count; i++) {
      const [cx, cz] = thermals[i % thermals.length];
      const phase = i * 2.4 + time * (.045 + (i % 3) * .013);
      const radius = 14 + (i % 9) * 2.6;
      const y = (ground(cx, cz) ?? 0) + 32 + i % 8 * 3 + Math.sin(phase * 3) * 1.3;
      pose.position.set(cx + radius * Math.cos(phase), y, cz + radius * Math.sin(phase));
      pose.rotation.set(0, -phase, .18 + .12 * Math.sin(phase), 'YXZ');
      pose.updateMatrix();
      birds.setMatrixAt(i, pose.matrix);
      const flap = .21 + .39 * Math.sin(7 * time + i) * Math.max(0, Math.sin(time + i));
      attach(wings, i * 2, 0, 0, 0, 0, flap);
      attach(wings, i * 2 + 1, 0, 0, 0, 0, Math.PI - flap);
    }
    for (let i = 0; i < trails.length; i++) {
      const phase = i * 2.4 + time * (.027 + (i % 3) * .006);
      const x = trails[i][0] + 3.5 * Math.cos(phase);
      const z = trails[i][1] + 3 * Math.sin(phase);
      const y = ground(x, z) ?? 0;
      const ahead = ground(x - .12 * Math.sin(phase), z + .12 * Math.cos(phase)) ?? y;
      pose.position.set(x, y + .004 * Math.abs(Math.sin(time * 6 + i)), z);
      pose.rotation.set(-Math.atan2(ahead - y, .12) + .12 * Math.max(0, Math.sin(time + i)), -phase, .05 * Math.sin(6 * time + i), 'YXZ');
      pose.updateMatrix();
      if (i < bears.count) bears.setMatrixAt(i, pose.matrix);
      else coatis.setMatrixAt(i - bears.count, pose.matrix);
      const scale = i < bears.count ? .62 : .42;
      const step = .34 * Math.sin(time * 6 + i);
      joint.scale.setScalar(scale);
      for (let j = 0; j < 4; j++) {
        const side = sides[j % 2], end = sides[j >> 1];
        attach(paws, i * 4 + j, side * .045 * scale, .09 * scale, end * .086 * scale, side * end * step);
      }
      joint.scale.setScalar(1);
    }
    contacts.instanceMatrix.needsUpdate = true;
    for (const mesh of details) mesh.instanceMatrix.needsUpdate = true;
  };
  return { meshes, update, dispose };
}

interface Props {
  paused?: boolean;
  showTraffic?: boolean;
  timeOfDay: TimeOfDay;
}

export function LivingCity3D({ paused, showTraffic = true, timeOfDay }: Props) {
  const scene = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const group = useRef<THREE.Group>(null);
  const city = useRef<ReturnType<typeof createCity> | null>(null);
  const time = useRef(0);
  useLayoutEffect(() => {
    const parent = group.current!;
    const layer = createCity(scene, invalidate);
    city.current = layer;
    parent.add(...layer.meshes);
    return () => {
      city.current = null;
      parent.remove(...layer.meshes);
      layer.dispose();
    };
  }, [scene, invalidate]);
  useLayoutEffect(() => {
    city.current?.update(time.current, timeOfDay, showTraffic);
  }, [timeOfDay, showTraffic]);
  useFrame(({ camera }, dt) => {
    if (paused) return;
    time.current += Math.min(dt, .1);
    city.current?.update(time.current, timeOfDay, showTraffic, camera.position.y);
  });
  return <group name="Living City" ref={group} />;
}
