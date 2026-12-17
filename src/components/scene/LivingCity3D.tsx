import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { streets } from '../../data/sanPedroZones';
import type { TimeOfDay } from '../../data/listings';

type Height = (x: number, z: number) => number | undefined;

// The two meshes are quantized independently, in steps larger than the
// distance from asphalt to soil. Restore the exporter's offsets against the
// exact DEM triangles before first draw. Cache by shared GLTF geometry.
const grids = new WeakMap<THREE.BufferGeometry, (x: number, z: number) => number>();
function terrainHeight(root: THREE.Object3D) {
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

// Street labels have a deliberate vertical lift. Sample both right-hand
// lanes against the Avenue mesh instead and split wherever the datasets diverge.
function lanes(root: THREE.Object3D) {
  const asphalt = surface(root, 'Avenue');
  const major = new Set([1, 4, 9, 10, 11, 13, 17, 18, 19, 27]);
  const routes: THREE.Vector3[][] = [];
  for (const street of streets) {
    if (!major.has(street.number)) continue;
    for (const path of street.pathsWorld3D) {
      if (path.length < 3) continue;
      for (const points of [path, [...path].reverse()]) {
        let run: THREE.Vector3[] = [];
        const finish = () => {
          if (run.length >= 32) routes.push(run);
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
            if (y === undefined) finish();
            else run.push(new THREE.Vector3(px, y + 0.16, pz));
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
  return cars;
}

// All parts share a single vertex-colored material per instance batch.
// Local forward is +Z. One world unit is five meters.
function part(color: number, w: number, h: number, d: number, x: number, y: number, z: number,
              round = false, roll = 0, pitch = 0) {
  const shape = round ? new THREE.IcosahedronGeometry(0.55) : new THREE.BoxGeometry().toNonIndexed();
  shape.scale(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z);
  const tint = new THREE.Color(color);
  const colors = new Float32Array(shape.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return shape;
}

function batch(name: string, count: number, parts: THREE.BufferGeometry[], lights = false) {
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  const material = lights
    ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
    : new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The instance positions span the valley and move outside their first frame bounds.
  mesh.frustumCulled = false;
  return mesh;
}

const sides = [-1, 1];
function animal(coati: boolean) {
  const fur = coati ? 0x805238 : 0x332927;
  const scale = coati ? 0.4 : 1;
  const parts = [
    part(fur, .15, .155, .26, 0, .125, -.025, true),
    part(fur, .115, .115, .115, 0, .16, .105, true),
    part(0xb38b66, .063, .048, .06, 0, .143, .157, true),
    ...sides.flatMap(s => [
      part(fur, .035, .041, .03, s * .039, .205, .093, true),
      ...sides.map(t => part(fur, .045, .09, .057, s * .045, .045, t * .086)),
    ]),
  ];
  if (coati) {
    for (let j = 0; j < 5; j++) {
      parts.push(part(j % 2 ? 0xb69267 : fur, .032, .054, .032, 0, .16 + j * .045, -.14 - j * .021, false, 0, -.44));
    }
  }
  return batch(coati ? 'Coatis' : 'Bears', 6, parts.map(g => g.scale(scale, scale, scale)));
}

// Center, semiaxes and heading of the park walks, in east/south coordinates.
const walks = [
  [-31, 28, 6, 2.4, -.28],     // Arboleda
  [-76, -190.8, 11, .47, .32], // Punto Valle approach
  [405, 40, 7, 3.5, .55],     // Fashion Drive / Rufino Tamayo
  [-185, -163, 5.1, 3, .3],   // Centrito
  [-217, -144.15, 89, .75, .313], // Calzada del Valle median
];
// Clear foothill patches between the exported residential footprints.
const trails = [
  [-195, 452], [-186, 434], [-177, 524], [-168, 524], [-159, 470], [-141, 452],
  [-141, 488], [-141, 506], [-132, 479], [-132, 515], [-123, 443], [-123, 497],
];
const thermals = [[-202, 510], [177, 120], [-161, -373], [474, 76]];

function createCity(root: THREE.Object3D) {
  const ground = terrainHeight(root) ?? surface(root, 'Sierra_Limestone_Pine');
  const cars = lanes(root);
  const bodies = batch('Traffic', cars.length, [
    part(0xffffff, .38, .15, .90, 0, -.034, 0),
    part(0x536374, .32, .105, .52, 0, .085, -.04),
    part(0xececec, .31, .022, .45, 0, .143, -.049),
    ...sides.flatMap(s => sides.map(t => part(0x292929, .065, .127, .14, s * .164, -.087, t * .278, true))),
  ]);
  const lights = batch('Headlights and taillights', cars.length, sides.flatMap(s => [
    part(0xffe7ae, .087, .044, .018, s * .127, .002, .45),
    part(0xff2615, .092, .042, .018, s * .127, .002, -.45),
  ]), true);
  const birds = batch('Hawks', 36, [
    part(0x493e39, .044, .042, .16, 0, 0, 0, true),
    ...sides.map(s => part(0x403737, .24, .022, .092, .108 * s, .034, 0, true, s * .31)),
  ]);
  const bears = animal(false), coatis = animal(true);
  const people = batch('Plaza pedestrians', 140, [
    part(0xffceab, .056, .067, .06, 0, .327, 0, true),
    part(0xffffff, .089, .136, .059, 0, .221, 0),
    ...sides.flatMap(s => [
      part(0x434959, .034, .16, .037, .024 * s, .08, s * .016),
      part(0xdedbd6, .023, .118, .028, .056 * s, .223, -s * .012),
    ]),
  ]);
  const meshes = [bodies, lights, people, birds, bears, coatis];
  const paint = [0xfff8ef, 0xbec5cf, 0x595e66, 0x354665, 0xb68a67];
  const clothes = [0x65768b, 0x9c7262, 0x738676, 0xd2b295, 0xbcc7ce, 0xf0eae1, 0x87778a];
  const tint = new THREE.Color();
  cars.forEach((_, i) => bodies.setColorAt(i, tint.setHex(paint[i % paint.length])));
  for (let i = 0; i < people.count; i++) people.setColorAt(i, tint.setHex(clothes[(i * 3) % clothes.length]));

  const pose = new THREE.Object3D();
  const update = (time: number, mode: TimeOfDay, traffic: boolean) => {
    bodies.visible = lights.visible = traffic && cars.length > 0;
    if (traffic) {
      lights.material.color.setScalar(mode === 'evening' ? 5 : mode === 'golden' ? 2.5 : .65);
      for (let i = 0; i < cars.length; i++) {
        const { route, offset, speed } = cars[i];
        const u = (offset + speed * time) % (route.length - 1);
        const j = Math.floor(u), a = route[j], b = route[j + 1];
        pose.position.lerpVectors(a, b, u - j);
        const dx = b.x - a.x, dz = b.z - a.z;
        pose.rotation.set(-Math.atan2(b.y - a.y, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ');
        pose.updateMatrix();
        bodies.setMatrixAt(i, pose.matrix);
        lights.setMatrixAt(i, pose.matrix);
      }
    }

    for (let i = 0; i < people.count; i++) {
      const [cx, cz, length, width, angle] = walks[i % walks.length];
      const dir = i % 2 ? -1 : 1;
      const phase = i * (Math.PI * 2 / people.count) + dir * time * (.22 + (i % 6) * .017) / length;
      const along = Math.cos(phase) * length, across = Math.sin(phase) * width;
      const x = cx + along * Math.cos(angle) - across * Math.sin(angle);
      const z = cz + along * Math.sin(angle) + across * Math.cos(angle);
      const y = (ground(x, z) ?? 0) + (i % walks.length === 0 ? .085 : .048);
      pose.position.set(x, y + .009 * Math.abs(Math.sin(time * 5 + i)), z);
      pose.rotation.set(0, Math.atan2(-dir * length * Math.sin(phase), dir * width * Math.cos(phase)) - angle, 0);
      pose.updateMatrix();
      people.setMatrixAt(i, pose.matrix);
    }

    for (let i = 0; i < birds.count; i++) {
      const [cx, cz] = thermals[i % thermals.length];
      const phase = i * 2.4 + time * (.045 + (i % 3) * .013);
      const radius = 14 + (i % 9) * 2.6;
      const x = cx + radius * Math.cos(phase), z = cz + radius * Math.sin(phase);
      const y = (ground(cx, cz) ?? 0) + 32 + i % 8 * 3 + Math.sin(phase * 3) * 1.3;
      pose.position.set(x, y, z);
      pose.rotation.set(0, -phase, .18 + .12 * Math.sin(phase));
      pose.updateMatrix();
      birds.setMatrixAt(i, pose.matrix);
    }

    for (let i = 0; i < trails.length; i++) {
      const phase = i * 2.4 + time * (.027 + (i % 3) * .006);
      const x = trails[i][0] + 3.5 * Math.cos(phase);
      const z = trails[i][1] + 3 * Math.sin(phase);
      const y = ground(x, z) ?? 0;
      const ahead = ground(x - .12 * Math.sin(phase), z + .12 * Math.cos(phase)) ?? y;
      pose.position.set(x, y, z);
      pose.rotation.set(-Math.atan2(ahead - y, .12), -phase, 0, 'YXZ');
      pose.updateMatrix();
      (i % 2 ? coatis : bears).setMatrixAt(i >> 1, pose.matrix);
    }
    for (const mesh of meshes) if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
  };
  return { meshes, update };
}

interface Props {
  paused?: boolean;
  showTraffic?: boolean;
  timeOfDay: TimeOfDay;
}

export function LivingCity3D({ paused, showTraffic = true, timeOfDay }: Props) {
  const scene = useThree(state => state.scene);
  const group = useRef<THREE.Group>(null);
  const city = useRef<ReturnType<typeof createCity> | null>(null);
  const time = useRef(0);
  useLayoutEffect(() => {
    const parent = group.current!;
    const layer = createCity(scene);
    city.current = layer;
    parent.add(...layer.meshes);
    return () => {
      city.current = null;
      parent.remove(...layer.meshes);
      for (const mesh of layer.meshes) {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    };
  }, [scene]);
  useLayoutEffect(() => {
    city.current?.update(time.current, timeOfDay, showTraffic);
  }, [timeOfDay, showTraffic]);
  useFrame((_, dt) => {
    if (paused) return;
    time.current += Math.min(dt, .1);
    city.current?.update(time.current, timeOfDay, showTraffic);
  });
  return <group name="Living City" ref={group} />;
}
