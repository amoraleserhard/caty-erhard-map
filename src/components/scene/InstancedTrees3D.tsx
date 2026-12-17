import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TimeOfDay } from '../../data/listings';

type Tree = [number, number, number, number, 0 | 1 | 2];
type Species = Tree[4];

function isTree(row: unknown): row is Tree {
  return Array.isArray(row) && row.length === 5 && row.every(Number.isFinite)
    && row[3] > 0 && (row[4] === 0 || row[4] === 1 || row[4] === 2);
}

function seeded(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

const tint: Record<TimeOfDay, THREE.Color> = {
  day: new THREE.Color(1, 1, 1),
  golden: new THREE.Color(1.08, 1, 0.94),
  evening: new THREE.Color(0.48, 0.63, 0.88),
};
const backlight = { day: 0.35, golden: 1, evening: 0 };
const tile = 512;

function canvas(width: number, height = width) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element.getContext('2d')!;
}

// A stem with offset lateral shoots. Paint the two halves of each blade at
// different values so the midrib also forms a ridge in the height channel.
function paintBough(ctx: CanvasRenderingContext2D, kind: Species | 'palm') {
  const pine = kind === 2, oak = kind === 0, palm = kind === 'palm';
  const random = seeded(palm ? 537 : 2026 + kind);
  ctx.lineCap = 'round';
  function twig(x: number, y: number, u: number, v: number, width: number) {
    ctx.strokeStyle = pine ? '#513b2a' : '#675237';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  function blade(x: number, y: number, angle: number, length: number, width: number, light: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const hue = (pine ? 139 : oak ? 86 : 103) + random() * 21 - light * 15;
    const value = (pine ? 17 : 20) + light * 18 + random() * 11;
    for (const side of [-1, 1]) {
      ctx.fillStyle = `hsl(${hue} ${pine ? 29 : 37}% ${value + side * 4}%)`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(length * 0.27, side * width, length * 0.69, side * width, length, -width * 0.14);
      ctx.fill();
    }
    ctx.restore();
  }

  if (palm) {
    twig(256, 508, 254, 335, 9);
    for (let i = -21; i <= 21; i++) {
      const angle = i * 0.052 + (random() - 0.5) * 0.025;
      const length = (288 - 64 * angle ** 2) * (0.82 + random() * 0.27);
      blade(254, 335, angle - Math.PI / 2, length, 8 + random() * 6, 0.6 + random() * 0.4);
    }
    return;
  }

  const shoots = pine ? 26 : 18;
  let x = 256, y = 508;
  for (let i = 0; i < shoots; i++) {
    const t = (i + 1) / shoots, side = i % 2 ? 1 : -1;
    const u = 256 + 13 * Math.sin(t * 7), v = 484 - 382 * t;
    twig(x, y, u, v, 2 + (1 - t) * 8);
    x = u;
    y = v;
    const dx = side * (95 + 100 * Math.sin(t * Math.PI)) * (0.72 + random() * 0.33);
    const dy = -(42 + random() * 73) * (1 - 0.55 * t);
    const angle = Math.atan2(dy, dx);
    const count = pine ? 46 : 21;
    twig(x, y, x + dx, y + dy, pine ? 2 : 3);
    for (let j = 0; j < count; j++) {
      const f = (j + random()) / count;
      const tilt = (j % 2 ? 1 : -1) * (0.35 + random() * 1.25);
      const length = (pine ? 37 : oak ? 33 : 40) * (0.52 + random() * 0.67);
      blade(x + dx * f, y + dy * f, angle + tilt, length,
        length * (pine ? 0.085 : oak ? 0.33 : 0.21), 0.15 + 0.4 * t + 0.45 * f);
    }
  }
}

function boughMaps(species: Species) {
  // Laurels and the less frequent fan palms share one draw and two atlas tiles.
  const width = species === 1 ? tile * 2 : tile;
  const paint = canvas(width, tile);
  const albedo = canvas(width, tile);
  // Canvas premultiplies transparent pixels, losing their RGB. Keep the color
  // canvas opaque and store coverage separately to preserve bleed at every mip.
  albedo.fillStyle = '#23331c';
  albedo.fillRect(0, 0, width, tile);
  paintBough(paint, species);
  if (species === 1) {
    paint.translate(tile, 0);
    paintBough(paint, 'palm');
  }
  albedo.drawImage(paint.canvas, 0, 0);
  const pixels = paint.getImageData(0, 0, width, tile);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] * data[i + 3] / 255; // bump height
    data[i + 1] = data[i + 3]; // alphaMap reads green
    data[i + 3] = 255;
  }
  paint.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(albedo.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const alphaMap = new THREE.CanvasTexture(paint.canvas);
  return { map, alphaMap, bumpMap: alphaMap };
}

const crownTop = [2.18, 2.32, 3.12];

function createCrown(species: Species, overview: boolean) {
  const pine = species === 2, oak = species === 0;
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  const uvs: number[] = [], indices: number[] = [], ranges: number[] = [];
  const random = seeded(138 + species);
  const normal = new THREE.Vector3();
  const top = crownTop[species];
  const cards = overview ? 3 : pine ? 14 : 12;
  const rows = overview ? 1 : 2;
  const columns = overview ? 2 : 3;
  for (let i = 0; i < cards; i++) {
    const angle = i * 2.4 + random() * 0.27;
    const c = Math.cos(angle), s = Math.sin(angle);
    const tier = pine && i >= 11 ? 3 : Math.floor(i / 4);
    const leader = pine && tier === 3;
    const base = pine ? (leader ? 1.91 : 1.5 + tier * 0.5) : 0.76 + 0.15 * tier;
    const reach = pine ? 0.89 - 0.23 * tier : (oak ? 1.2 : 0.91) - 0.29 * tier;
    const rise = pine ? (leader ? 1.17 : -0.93 + 0.2 * random())
      : 0.65 + 0.24 * tier + (random() - 0.5) * 0.42;
    const width = (pine ? 0.86 - 0.15 * tier : oak ? 0.89 : 0.72) * (0.85 + random() * 0.23);
    const offset = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const bend = 4 * t * (1 - t);
      for (let col = 0; col < columns; col++) {
        const side = 2 * col / (columns - 1) - 1;
        const fold = side * side * (0.06 + 0.15 * t);
        let radial = t * reach + (pine ? 0.09 : 0.19) * bend - fold;
        let lateral = width * side * (leader ? 1.5 - t : 0.68 + 0.48 * t);
        let y = base + rise * t + (pine ? 0.07 : 0.11) * bend - fold + side * 0.28 * Math.sin(i * 5);
        if (overview) {
          // Slanted intersecting sprigs stay visible even looking straight down.
          radial = (t - 0.5) * (pine ? 1 : 1.68);
          lateral = side * (pine ? 0.85 : oak ? 1.24 : 1);
          y = 0.43 + t * (top - 0.43);
        }
        const x = radial * c - lateral * s, z = radial * s + lateral * c;
        positions.push(x, y, z);
        normal.set(x, (y - (pine ? 1.36 : 1.04)) * (pine ? 0.53 : 1.2) + 0.23, z).normalize();
        normals.push(normal.x, normal.y, normal.z);
        const exposure = THREE.MathUtils.smoothstep(y, 0.54, top);
        const shade = 0.52 + 0.48 * (0.73 * exposure + 0.27 * t);
        colors.push(shade, shade, shade);
        // Retain at least one spray on every tier to the horizon.
        ranges.push(overview || i % 4 === 0 || (pine && i === 11) ? 16000 : 150 + 125 * (i % 4));
        uvs.push(col / (columns - 1), t);
        if (row && col) {
          const k = offset + columns * row + col;
          indices.push(k - columns - 1, k - 1, k - columns, k - columns, k - 1, k);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('cardRange', new THREE.Float32BufferAttribute(ranges, 1));
  geometry.setIndex(indices);
  return geometry;
}

function createWood(count: number, mask: THREE.Texture) {
  const up = new THREE.Vector3(0, 1, 0);
  function branch(start: THREE.Vector3, end: THREE.Vector3, bottom: number, top: number) {
    const axis = end.clone().sub(start);
    const part = new THREE.CylinderGeometry(top, bottom, axis.length(), 7, 1, true);
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    const center = start.clone().lerp(end, 0.5);
    return part.translate(center.x, center.y, center.z);
  }
  const fork = new THREE.Vector3(0.024, 0.52, -0.014);
  const parts: THREE.BufferGeometry[] = [
    branch(new THREE.Vector3(0, -0.09, 0), fork, 0.092, 0.057),
    branch(fork, new THREE.Vector3(-0.046, 1.52, 0.03), 0.061, 0.016),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1, x = Math.cos(a), z = Math.sin(a);
    const joint = new THREE.Vector3(x * 0.25, 0.76 + i * 0.12, z * 0.25);
    parts.push(branch(fork, joint, 0.041, 0.026),
      branch(joint, new THREE.Vector3(x * 0.44, 1.1 + i * 0.1, z * 0.44), 0.027, 0.009));
  }
  // StreetCasters refreshes the local sun map for moving vehicles. Append
  // three crossed cutouts to the wood index buffer for just that pass, so
  // all species and their trunks can cast together in one instanced draw.
  const woodCount = parts.reduce((sum, part) => sum + part.index!.count, 0);
  const proxy = createCrown(0, true);
  proxy.deleteAttribute('color');
  proxy.deleteAttribute('cardRange');
  const uv = proxy.getAttribute('uv');
  // Reserve [2,3] for the proxy so UVs distinguish it from the solid wood.
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + 2);
  parts.push(proxy);
  const geometry = mergeGeometries(parts);
  geometry.setDrawRange(0, woodCount);
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(3 * count), 3);
  geometry.setAttribute('shadowShape', shape.setUsage(THREE.DynamicDrawUsage));
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = shader => {
    shader.uniforms.uBough = { value: mask };
    shader.vertexShader = 'attribute vec3 shadowShape;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        if (uv.x > 1.5) {
          transformed.xz *= shadowShape.x;
          transformed.y = transformed.y * shadowShape.y + shadowShape.z;
        }
      `);
    shader.fragmentShader = 'uniform sampler2D uBough;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', /* glsl */ `
        float coverage = texture2D(uBough, vMapUv - vec2(2.0, 0.0)).g;
        if (vMapUv.x > 1.5 && coverage < 0.32) discard;
      `);
  };
  parts.forEach(part => part.dispose());
  const bark = canvas(128, 256);
  bark.fillStyle = '#503b29';
  bark.fillRect(0, 0, 128, 256);
  const random = seeded(93);
  for (let i = 0; i < 420; i++) {
    const x = random() * 128, y = random() * 300 - 45;
    bark.strokeStyle = i % 3 ? '#32241bc0' : '#85634880';
    bark.lineWidth = 0.5 + random() * 2.5;
    bark.beginPath();
    bark.moveTo(x, y);
    bark.quadraticCurveTo(x + 4, y + 13, x - random() * 4, y + 14 + random() * 35);
    bark.stroke();
  }
  const map = new THREE.CanvasTexture(bark.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.33, roughness: 1 });
  material.shadowSide = THREE.DoubleSide;
  return { geometry, material, map, depth, shape, woodCount };
}

function createContact() {
  const ctx = canvas(64);
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,0.66)');
  gradient.addColorStop(0.24, 'rgba(0,0,0,0.32)');
  gradient.addColorStop(0.64, 'rgba(0,0,0,0.1)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(ctx.canvas);
  const geometry = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  // The grass overlay can sit 0.11 above the terrain samples. Keep the
  // disc at +0.04 and bias depth only, so it does not float at low angles.
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      #include <project_vertex>
      float lift = min(0.32, 0.08 / max(0.1, abs(viewMatrix[1].z)));
      vec4 biased = projectionMatrix * (mvPosition + vec4(0.0, 0.0, lift, 0.0));
      gl_Position.z = biased.z * gl_Position.w / max(0.1, biased.w);
    `);
  };
  return { geometry, material, map };
}

function createLeaves(species: Species, time: THREE.Uniform<number>, scatter: THREE.Uniform<number>) {
  const maps = boughMaps(species);
  const material = new THREE.MeshStandardMaterial({
    ...maps, vertexColors: true, roughness: 0.92, bumpScale: 0.14,
    alphaTest: 0.46, alphaToCoverage: true, side: THREE.DoubleSide,
  });
  material.customProgramCacheKey = () => 'bough-' + species;
  // With SMAA and a single-sample composer, partially transparent output
  // would leak the page background through the canvas after postprocessing.
  const multisampled = new THREE.Uniform(false);
  material.onBeforeRender = renderer => {
    multisampled.value = (renderer.getRenderTarget()?.samples ?? 0) > 0;
  };
  material.onBeforeCompile = shader => {
    shader.uniforms.uMultisampled = multisampled;
    shader.uniforms.uTime = time;
    shader.uniforms.uScatter = scatter;
    shader.vertexShader = /* glsl */ `
      uniform float uTime;
      attribute float cardRange;
      ${species === 1 ? 'attribute float palm;' : ''}
    ` + shader.vertexShader.replace('void main() {', /* glsl */ `
      void main() {
        vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
        if (distance(root, cameraPosition) > cardRange * instanceMatrix[1].y) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
    `).replace('#include <uv_vertex>', /* glsl */ `
      #include <uv_vertex>
      ${species === 1 ? `
        vMapUv.x = (uv.x + palm) * 0.5;
        vAlphaMapUv.x = vBumpMapUv.x = vMapUv.x;
      ` : ''}
    `).replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      float phase = dot(root.xz, vec2(0.14, 0.09)) + uTime * 1.27;
      float heightMask = position.y / ${crownTop[species].toFixed(2)};
      float sway = smoothstep(0.25, 1.0, heightMask) *
        (0.038 * sin(phase) + 0.013 * sin(phase * 2.3 + position.x + position.z));
      // Undo each tree's random yaw so adjacent trees bend with the same gust.
      vec3 wind = vec3(0.86, 0.0, 0.51);
      transformed.xz += sway * vec2(dot(normalize(instanceMatrix[0].xyz), wind),
                                    dot(normalize(instanceMatrix[2].xyz), wind));
    `);
    shader.fragmentShader = 'uniform bool uMultisampled; uniform float uScatter;\n' + shader.fragmentShader
      .replace('#include <alphatest_fragment>', /* glsl */ `
        // Compensate for thinning in coarse mips. At subpixel scales the
        // filtered coverage is the average of the entire (mostly empty) tile.
        vec2 footprint = fwidth(vAlphaMapUv) * vec2(${species === 1 ? '1024.0' : '512.0'}, 512.0);
        float coarse = smoothstep(3.0, 110.0, min(footprint.x, footprint.y));
        diffuseColor.a *= 1.0 + coarse * 1.8;
        #include <alphatest_fragment>
        if (!uMultisampled) diffuseColor.a = 1.0;
      `)
      // These normals describe the crown, so keep them facing out even on
      // back faces. The card winding must not flip the lighting hemisphere.
      .replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <opaque_fragment>', /* glsl */ `
        #if NUM_DIR_LIGHTS > 0
          vec3 eye = normalize(vViewPosition);
          vec3 sun = directionalLights[0].direction;
          float through = pow(saturate(dot(-eye, sun + normal * 0.45)), 3.0);
          float edge = 1.0 - abs(dot(eye, normal));
          float transmission = uScatter * through * (0.16 + 0.84 * edge * edge);
          outgoingLight += transmission * vec3(1.0, 0.78, 0.22) * diffuseColor.g;
        #endif
        #include <opaque_fragment>
      `);
  };
  return material;
}

function createForest(trees: Tree[]) {
  const counts = [0, 0, 0];
  for (const tree of trees) counts[tree[4]]++;
  const time = new THREE.Uniform(0);
  const scatter = new THREE.Uniform(0);
  const species = [0, 1, 2] as const;
  const crowns = species.map(i => createCrown(i, false));
  const silhouettes = species.map(i => createCrown(i, true));
  const palm = new THREE.InstancedBufferAttribute(new Float32Array(counts[1]), 1);
  palm.setUsage(THREE.DynamicDrawUsage);
  for (const group of [crowns, silhouettes]) group[1].setAttribute('palm', palm);
  const leaves = species.map(i => createLeaves(i, time, scatter));
  const canopies = crowns.map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, leaves[i], counts[i]);
    mesh.name = ['Encinos', 'Laurels and palms', 'Sierra pines'][i];
    mesh.receiveShadow = true;
    return mesh;
  });
  const wood = createWood(trees.length, leaves[0].alphaMap!), contact = createContact();
  const trunks = new THREE.InstancedMesh(wood.geometry, wood.material, trees.length);
  const shadows = new THREE.InstancedMesh(contact.geometry, contact.material, trees.length);
  trunks.name = 'Tree trunks';
  trunks.receiveShadow = true;
  trunks.customDepthMaterial = wood.depth;
  trunks.onBeforeShadow = () => wood.geometry.setDrawRange(0, Infinity);
  trunks.onAfterShadow = () => wood.geometry.setDrawRange(0, wood.woodCount);
  shadows.name = 'Tree contact shadows';
  shadows.position.y = 0.04;
  shadows.instanceMatrix = trunks.instanceMatrix;

  let distant = false;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  const palms = new Uint8Array(trees.length);
  const random = seeded(2026);
  // Cull spatial cells without splitting the draws. Repack the visible
  // prefix only when a cell enters or leaves the camera frustum.
  const cells = new Map<string, { bounds: THREE.Box3; indices: number[]; visible: boolean; detailed: boolean }>();
  const matrices = new Float32Array(trees.length * 16);
  const colors = new Float32Array(trees.length * 3);
  const corner = new THREE.Vector3();
  trees.forEach(([x, y, z, scale, kind], i) => {
    palms[i] = kind === 1 && random() < 0.085 ? 1 : 0;
    pose.position.set(x, y, z);
    pose.rotation.y = random() * 2 * Math.PI;
    pose.scale.set(scale, scale * (0.91 + 0.18 * random()), scale * (0.86 + 0.23 * random()));
    pose.updateMatrix();
    pose.matrix.toArray(matrices, i * 16);
    const warmth = random();
    color.setRGB(0.68 + warmth * 0.57, 0.86 + 0.22 * warmth, 1.04 - 0.45 * warmth)
      .multiplyScalar(0.68 + random() * 0.48).toArray(colors, i * 3);
    const key = Math.floor(x / 64) + ',' + Math.floor(z / 64);
    let cell = cells.get(key);
    if (!cell) {
      cell = { bounds: new THREE.Box3(), indices: [], visible: false, detailed: false };
      cells.set(key, cell);
    }
    cell.indices.push(i);
    cell.bounds.expandByPoint(corner.set(x - 2 * scale, y - scale, z - 2 * scale));
    cell.bounds.expandByPoint(corner.set(x + 2 * scale, y + 4 * scale, z + 2 * scale));
  });

  const meshes = [trunks, ...canopies, shadows];
  for (const mesh of meshes) {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  return {
    trunks, canopies, shadows, leaves, time, scatter,
    updateVisibility(camera: THREE.Camera) {
      const overview = camera.position.y > (distant ? 760 : 900);
      if (overview !== distant) {
        distant = overview;
        trunks.visible = shadows.visible = !distant;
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
        // Once a trunk is narrower than a pixel, skip all eight wood
        // segments and its ground disc. Keep the foliage to the horizon.
        const detailed = visible && cell.bounds.distanceToPoint(camera.position) < 260;
        if (visible !== cell.visible || detailed !== cell.detailed) changed = true;
        cell.detailed = detailed;
        cell.visible = visible;
      }
      if (!changed) return;
      for (const mesh of meshes) mesh.count = 0;
      for (const cell of cells.values()) {
        if (!cell.visible) continue;
        for (const i of cell.indices) {
          const kind = trees[i][4];
          const canopy = canopies[kind];
          pose.matrix.fromArray(matrices, i * 16);
          if (kind === 1) palm.setX(canopy.count, palms[i]);
          if (cell.detailed) {
            const height = pose.matrix.elements[5];
            if (palms[i] || kind === 2) pose.matrix.elements[5] *= palms[i] ? 1.95 : 1.77;
            // Width, height and lift in the stretched trunk's local frame.
            if (palms[i]) wood.shape.setXYZ(trunks.count, 0.68, 0.32, 0.78);
            else if (kind === 2) wood.shape.setXYZ(trunks.count, 0.71, 0.78, 0.06);
            else wood.shape.setXYZ(trunks.count, kind === 0 ? 1 : 0.79, 1, 0);
            trunks.setMatrixAt(trunks.count++, pose.matrix);
            pose.matrix.elements[5] = height;
          }
          if (palms[i]) {
            // Raise and flatten the fan while keeping the bole on the ground.
            pose.matrix.elements[5] = matrices[16 * i + 5] * 0.68;
            pose.matrix.elements[13] += matrices[16 * i + 5] * 1.48;
          }
          canopy.setColorAt(canopy.count, color.fromArray(colors, i * 3));
          canopy.setMatrixAt(canopy.count++, pose.matrix);
        }
      }
      shadows.count = trunks.count;
      palm.needsUpdate = true;
      wood.shape.needsUpdate = true;
      for (const mesh of [trunks, ...canopies]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const geometry of [...crowns, ...silhouettes]) geometry.dispose();
      wood.depth.dispose();
      for (const part of [wood, contact]) {
        part.geometry.dispose();
        part.material.dispose();
        part.map.dispose();
      }
      for (const material of leaves) {
        material.map?.dispose();
        material.alphaMap?.dispose();
        material.dispose();
      }
    },
  };
}

function Forest({ trees, timeOfDay }: { trees: Tree[]; timeOfDay: TimeOfDay }) {
  const forest = useMemo(() => createForest(trees), [trees]);
  useEffect(() => () => forest.dispose(), [forest]);
  useFrame(({ camera }, delta) => {
    forest.updateVisibility(camera);
    forest.time.value += delta;
    const k = 1 - Math.exp(-3.8 * delta);
    for (const material of forest.leaves) material.color.lerp(tint[timeOfDay], k);
    forest.scatter.value = THREE.MathUtils.lerp(forest.scatter.value, backlight[timeOfDay], k);
  });
  return (
    <>
      {/* Only the combined caster is a direct child of StreetCasters. */}
      <primitive object={forest.trunks} dispose={null} />
      <group dispose={null}>
        {forest.canopies.map(mesh => <primitive key={mesh.uuid} object={mesh} />)}
        <primitive object={forest.shadows} />
      </group>
    </>
  );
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
