import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TimeOfDay } from '../../data/listings';

type Tree = [number, number, number, number, 0 | 1 | 2];

function isTree(row: unknown): row is Tree {
  return Array.isArray(row) && row.length === 5 && row.every(Number.isFinite)
    && row[3] > 0 && (row[4] === 0 || row[4] === 1 || row[4] === 2);
}

// Interpolate in linear light, independently of value and crown exposure.
const foliage = [
  ['#274635', '#606638'], // encino
  ['#355344', '#657854'], // laurel
  ['#193e36', '#376055'], // pine
].map(pair => pair.map(color => new THREE.Color(color)));
const tint: Record<TimeOfDay, THREE.Color> = {
  day: new THREE.Color(1, 1, 1),
  golden: new THREE.Color(1.08, 1.00, 0.94),
  evening: new THREE.Color(0.48, 0.63, 0.88),
};

function lobeShape(species: Tree[4], i: number, distant: boolean) {
  if (distant) return { spread: 0, y: species === 2 ? 1.69 : 1.32,
    width: [1.14, 0.84, 0.66][species], height: species === 2 ? 1.4 : 0.87 };
  if (species === 2) return { spread: 0.06, y: 0.93 + i * 0.39, width: 0.71 - i * 0.094, height: 0.58 };
  const oak = species === 0;
  const height = oak ? 0.54 : 0.68;
  if (i === 0) return { spread: 0, y: 1.57, width: 0.69, height };
  return { spread: oak ? 0.56 : 0.33, y: 1.16 + 0.13 * Math.sin(i * 4), width: oak ? 0.57 : 0.47, height };
}

// Each lobe shares its twelve vertices. Displacing before computing smooth
// normals gives irregular silhouettes without splitting faces at normal/UV seams.
function createCrown(species: Tree[4], distant = false) {
  const oak = species === 0, pine = species === 2;
  const raw = new THREE.IcosahedronGeometry();
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const seed = mergeVertices(raw);
  raw.dispose();

  const lobes = Array.from({ length: distant ? 1 : oak ? 6 : 5 }, (_, i) => {
    const lobe = seed.clone();
    const positions = lobe.getAttribute('position');
    const angle = i * (pine ? 2.4 : 2 * Math.PI / (oak ? 5 : 4));
    const { spread, y, width, height } = lobeShape(species, i, distant);
    const colors = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
    const point = new THREE.Vector3();
    lobe.rotateY(angle);
    for (let j = 0; j < positions.count; j++) {
      point.fromBufferAttribute(positions, j);
      const noise = Math.sin(j * 31.7 + i * 17.3);
      const size = width * (1 + 0.11 * noise) * (pine ? 1 - 0.63 * point.y : 1);
      const top = point.y * height + y + 0.075 * noise;
      positions.setXYZ(j, Math.cos(angle) * spread + point.x * size, top,
        Math.sin(angle) * spread + point.z * size * 0.93);
      // Both the lower crown and the undersides of overlapping boughs lose light.
      const exposure = THREE.MathUtils.smoothstep(top, 0.55, pine ? 3 : 2.1);
      const shade = (0.46 + 0.74 * exposure) * (1 + 0.21 * point.y + 0.1 * noise + 0.09 * Math.cos(i * 5));
      colors.setXYZ(j, shade * (0.83 + 0.31 * exposure), shade, shade * (1.06 - 0.16 * exposure));
    }
    lobe.setAttribute('color', colors);
    lobe.computeVertexNormals();
    // Blend branch normals toward the entire crown to soften lobe boundaries.
    const normals = lobe.getAttribute('normal');
    const outward = new THREE.Vector3();
    for (let j = 0; j < positions.count; j++) {
      outward.fromBufferAttribute(positions, j);
      outward.y = (outward.y - (pine ? 1.55 : 1.22)) * (pine ? 0.4 : 1);
      point.fromBufferAttribute(normals, j).lerp(outward.normalize(), 0.32).normalize();
      normals.setXYZ(j, point.x, point.y, point.z);
    }
    return lobe;
  });
  seed.dispose();
  const crown = mergeGeometries(lobes, false);
  lobes.forEach(lobe => lobe.dispose());
  return crown;
}

// A repeatable, mipmapped leaf pattern breaks up broad patches of smooth
// shading up close. Filtering folds it back into the canopy tint at map scale.
function leafPattern() {
  const size = 128;
  const data = new Uint8Array(size * size);
  let seed = 427;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createForest(trees: Tree[]) {
  const counts = [0, 0, 0];
  for (const tree of trees) counts[tree[4]]++;

  // Live oak, laurel and mountain pine each retain one instanced draw.
  const crowns = [createCrown(0), createCrown(1), createCrown(2)];
  const silhouettes = [createCrown(0, true), createCrown(1, true), createCrown(2, true)];
  let distant = false;
  const leaves = new THREE.MeshLambertMaterial({ vertexColors: true });
  const pattern = leafPattern();
  const backlight = { value: 0 };
  leaves.onBeforeCompile = shader => {
    shader.uniforms.uBacklight = backlight;
    shader.uniforms.uLeaves = { value: pattern };
    shader.vertexShader = 'varying vec3 vBranch;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vBranch = position;');
    // Three sorts shadow-casting lights first. The sun and normal are in view space.
    shader.fragmentShader = /* glsl */ `
      uniform float uBacklight;
      uniform sampler2D uLeaves;
      varying vec3 vBranch;
    ` + shader.fragmentShader.replace(
      '#include <opaque_fragment>', /* glsl */ `
        vec2 uvLeaf = vBranch.xy + vBranch.z * vec2(0.67, -0.76);
        float fine = texture2D(uLeaves, uvLeaf * 0.58).r;
        float clump = texture2D(uLeaves, (vBranch.zy - vBranch.x * 0.62) * 0.14).r;
        float foliageLight = fine + clump;
        vec3 eye = normalize(vViewPosition);
        float rim = 1.0 - saturate(dot(normal, eye));
        // Break up close silhouettes. Distant mip levels average to 1, so
        // individual subpixel leaves never flicker in and out at city scale.
        if (foliageLight < 0.78 * rim) discard;
        outgoingLight *= 0.34 + 0.66 * foliageLight;
        #if NUM_DIR_LIGHTS > 0
          float throughLeaves = saturate(-dot(eye, directionalLights[0].direction));
          outgoingLight += vec3(0.11, 0.085, 0.035) * foliageLight * (uBacklight * rim * rim * throughLeaves);
        #endif
        #include <opaque_fragment>
      `);
  };
  const bark = new THREE.MeshLambertMaterial({ color: '#594434' });
  const canopies = crowns.map((geometry, i) => new THREE.InstancedMesh(geometry, leaves, counts[i]));
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.034, 0.099, 1.38, 6, 1, true).translate(0, 0.59, 0),
    bark, trees.length,
  );

  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  // Cull spatial cells without splitting the four draws. Repack the visible
  // prefix only when a cell enters or leaves the camera frustum.
  const cells = new Map<string, { bounds: THREE.Box3; indices: number[]; visible: boolean }>();
  const matrices = new Float32Array(trees.length * 16);
  const colors = new Float32Array(trees.length * 3);
  let seed = 2026;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const corner = new THREE.Vector3();
  trees.forEach(([x, y, z, scale, species], i) => {
    pose.position.set(x, y, z);
    pose.rotation.y = random() * 2 * Math.PI;
    pose.scale.set(scale, scale * (0.91 + 0.18 * random()), scale * (0.86 + 0.23 * random()));
    pose.updateMatrix();
    pose.matrix.toArray(matrices, i * 16);
    const [shade, sun] = foliage[species];
    color.lerpColors(shade, sun, random()).multiplyScalar(0.76 + 0.45 * random()).toArray(colors, i * 3);
    const key = Math.floor(x / 64) + ',' + Math.floor(z / 64);
    let cell = cells.get(key);
    if (!cell) {
      cell = { bounds: new THREE.Box3(), indices: [], visible: false };
      cells.set(key, cell);
    }
    cell.indices.push(i);
    cell.bounds.expandByPoint(corner.set(x - 2 * scale, y - scale, z - 2 * scale));
    cell.bounds.expandByPoint(corner.set(x + 2 * scale, y + 4 * scale, z + 2 * scale));
  });

  const meshes = [trunks, ...canopies];
  for (const mesh of meshes) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  return {
    meshes, leaves, backlight,
    updateVisibility(camera: THREE.Camera) {
      // Above the valley each tree spans only a few pixels. Hysteresis keeps
      // small altitude changes from toggling between the two geometries.
      const overview = camera.position.y > (distant ? 760 : 900);
      if (overview !== distant) {
        distant = overview;
        trunks.visible = !distant; // Subpixel at municipal scale.
        canopies.forEach((mesh, i) => { mesh.geometry = (distant ? silhouettes : crowns)[i]; });
      }
      camera.updateMatrixWorld();
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (previous.equals(view)) return;
      previous.copy(view);
      frustum.setFromProjectionMatrix(view);
      let changed = false;
      for (const cell of cells.values()) {
        const visible = frustum.intersectsBox(cell.bounds);
        if (visible !== cell.visible) changed = true;
        cell.visible = visible;
      }
      if (!changed) return;
      for (const mesh of meshes) mesh.count = 0;
      for (const cell of cells.values()) {
        if (!cell.visible) continue;
        for (const i of cell.indices) {
          const canopy = canopies[trees[i][4]];
          pose.matrix.fromArray(matrices, i * 16);
          trunks.setMatrixAt(trunks.count++, pose.matrix);
          canopy.setColorAt(canopy.count, color.fromArray(colors, i * 3));
          canopy.setMatrixAt(canopy.count++, pose.matrix);
        }
      }
      for (const mesh of meshes) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const geometry of [...crowns, ...silhouettes, trunks.geometry]) geometry.dispose();
      pattern.dispose();
      leaves.dispose();
      bark.dispose();
    },
  };
}

function Forest({ trees, timeOfDay }: { trees: Tree[]; timeOfDay: TimeOfDay }) {
  const forest = useMemo(() => createForest(trees), [trees]);
  useEffect(() => () => forest.dispose(), [forest]);
  useFrame(({ camera }, delta) => {
    forest.updateVisibility(camera);
    const k = 1 - Math.exp(-3.8 * delta);
    forest.leaves.color.lerp(tint[timeOfDay], k);
    forest.backlight.value = THREE.MathUtils.lerp(forest.backlight.value, timeOfDay === 'golden' ? 1 : 0, k);
  });
  return forest.meshes.map(mesh => <primitive key={mesh.uuid} object={mesh} dispose={null} />);
}

export function InstancedTrees3D({ url, timeOfDay }: { url: string; timeOfDay: TimeOfDay }) {
  const [trees, setTrees] = useState<Tree[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setTrees(null);
    async function load() {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted && Array.isArray(data?.trees) && data.count === data.trees.length
          && data.count > 0 && data.trees.every(isTree)) {
        setTrees(data.trees);
      }
    }
    void load().catch(() => {});
    return () => controller.abort();
  }, [url]);

  return trees ? <Forest trees={trees} timeOfDay={timeOfDay} /> : null;
}
