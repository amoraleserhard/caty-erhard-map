import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TimeOfDay } from '../../data/listings';

type Tree = [number, number, number, number, 0 | 1 | 2];

function isTree(row: unknown): row is Tree {
  return Array.isArray(row) && row.length === 5 && row.every(Number.isFinite)
    && row[3] > 0 && (row[4] === 0 || row[4] === 1 || row[4] === 2);
}

const foliage = ['#264225', '#34572d', '#1f3a24'].map(color => new THREE.Color(color));
const tint: Record<TimeOfDay, THREE.Color> = {
  day: new THREE.Color(1, 1, 1),
  golden: new THREE.Color(1.13, 1, 0.89),
  evening: new THREE.Color(0.48, 0.55, 0.65),
};

function mergeCrown(parts: THREE.BufferGeometry[]) {
  const crown = mergeGeometries(parts, false);
  parts.forEach(part => part.dispose());
  return crown;
}

function createForest(trees: Tree[]) {
  const counts = [0, 0, 0];
  for (const tree of trees) counts[tree[4]]++;

  // Keep the lobes and tiers in one geometry per species, without material groups.
  const crowns = [
    mergeCrown([
      new THREE.IcosahedronGeometry().scale(0.75, 0.68, 0.78).translate(0, 1.49, 0),
      new THREE.IcosahedronGeometry().scale(0.65, 0.52, 0.63).translate(-0.49, 1.21, 0.12),
      new THREE.IcosahedronGeometry().scale(0.7, 0.55, 0.62).translate(0.44, 1.29, -0.13),
    ]),
    new THREE.IcosahedronGeometry().scale(0.73, 0.88, 0.69).translate(0, 1.28, 0),
    mergeCrown([
      new THREE.ConeGeometry(0.68, 1.44, 7).translate(0, 1.31, 0),
      new THREE.ConeGeometry(0.53, 1.35, 7).translate(0, 1.88, 0),
      new THREE.ConeGeometry(0.38, 1.24, 7).translate(0, 2.38, 0),
    ]),
  ];
  const leaves = new THREE.MeshLambertMaterial({ flatShading: true });
  const bark = new THREE.MeshLambertMaterial({ color: '#49372c' });
  const canopies = crowns.map((geometry, i) => new THREE.InstancedMesh(geometry, leaves, counts[i]));
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.054, 0.094, 1.2, 5, 1, true).translate(0, 0.5, 0),
    bark, trees.length,
  );

  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  const cursor = [0, 0, 0];
  let seed = 2026;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  trees.forEach(([x, y, z, scale, species], i) => {
    pose.position.set(x, y, z);
    pose.rotation.y = random() * 2 * Math.PI;
    pose.scale.setScalar(scale);
    pose.updateMatrix();
    trunks.setMatrixAt(i, pose.matrix);
    const canopy = canopies[species];
    const index = cursor[species]++;
    canopy.setMatrixAt(index, pose.matrix);
    canopy.setColorAt(index, color.copy(foliage[species]).multiplyScalar(0.85 + 0.3 * random()));
  });

  const meshes = [trunks, ...canopies];
  return {
    meshes, leaves,
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose();
        mesh.geometry.dispose();
      }
      leaves.dispose();
      bark.dispose();
    },
  };
}

function Forest({ trees, timeOfDay }: { trees: Tree[]; timeOfDay: TimeOfDay }) {
  const forest = useMemo(() => createForest(trees), [trees]);
  useEffect(() => () => forest.dispose(), [forest]);
  useFrame((_, delta) => {
    // One shared material transition. Instance buffers stay static.
    forest.leaves.color.lerp(tint[timeOfDay], 1 - Math.exp(-3.8 * delta));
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
