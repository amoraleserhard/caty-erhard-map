import { useLayoutEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { releaseTour3DAsset, retainTour3DAsset } from '../../data/penthouseTour3d';
import type { UnitShowcase } from '../../data/buildingShowcases';

function disposeSource(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    geometries.add(obj.geometry);
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) materials.add(mat);
  });
  for (const mat of materials) {
    for (const value of Object.values(mat)) if (value instanceof THREE.Texture) textures.add(value);
    mat.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
}

// The drawer and map may reference the same loader result across a transition.
// Geometry and image textures belong to the cache. Per-view material clones
// (lighting, glazing, animated lid) belong only to their individual scene.
export function useApartmentModel(url: string, unit?: UnitShowcase) {
  const { scene: source } = useGLTF(url);
  const model = useMemo(() => {
    const scene = source.clone(true);
    const roof = scene.getObjectByName('RoofCutawayGroup')!;
    const night = { value: .32 };
    const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    const lamps: THREE.MeshStandardMaterial[] = [];
    const lid = new Set<THREE.MeshStandardMaterial>();
    const inverse = new THREE.Matrix4();
    const pools = Array.from({ length: 4 }, (_, i) => new THREE.Vector3().fromArray(unit?.lights[i] ?? [1000,1000,1]));
    if (unit) inverse.makeRotationY(unit.mount.yaw).scale(new THREE.Vector3().setScalar(unit.scale))
      .setPosition(...unit.origin).invert();

    function surface(original: THREE.MeshStandardMaterial) {
      const existing = materials.get(original);
      if (existing) return existing;
      const name = original.name;
      if (name === 'Glazing') {
        const glass = new THREE.MeshPhysicalMaterial({
          name, transparent: true, opacity: .105, side: THREE.DoubleSide,
          depthWrite: false, color: '#b8d8e0', roughness: .095, metalness: .09,
          ior: 1.52, clearcoat: .7, clearcoatRoughness: .085, envMapIntensity: 1.35,
        });
        glass.forceSinglePass = true;
        glass.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            float facing = clamp(abs(dot(normalize(vViewPosition), normal)), 0., 1.);
            diffuseColor.a = .045 + .34 * pow(1.0-facing, 3.);
            #include <opaque_fragment>
          `);
        };
        materials.set(original, glass);
        return glass;
      }
      const mat = original.clone();
      materials.set(original, mat);
      if (name === 'Frost' || name === 'Cove') {
        mat.emissiveIntensity = 2.1;
        lamps.push(mat);
      } else if (unit) {
        const metal = mat.metalness > .5;
        // Local-space indirect cove wash keeps the millwork warm even after
        // the ceiling closes. The sun and window reflections remain world-space.
        mat.customProgramCacheKey = () => 'apartment-bounce-v1';
        mat.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, {
            uWorldToRoom: { value: inverse }, uRoomNight: night, uCeiling: { value: unit!.ceiling },
            uCoves: { value: pools }, uBounce: { value: metal ? .08 : 1 },
          });
          shader.vertexShader = 'uniform mat4 uWorldToRoom; varying vec3 vRoomPoint;\n' +
            shader.vertexShader.replace('#include <project_vertex>', `
              vRoomPoint = (uWorldToRoom * modelMatrix * vec4(transformed,1.)).xyz;
              #include <project_vertex>
            `);
          shader.fragmentShader = `varying vec3 vRoomPoint;
            uniform float uRoomNight, uCeiling, uBounce;
            uniform vec3 uCoves[4];\n` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            float h = max(vRoomPoint.y, 0.);
            float edge = max(0.,uCeiling - h);
            float baseAO = 1. - .33*exp(-6.*h) * smoothstep(.005,.045,h);
            float wash = 0.;
            for(int i=0;i<4;i++) {
              vec2 offset = abs(vRoomPoint.xz-uCoves[i].xy);
              float reach = max(offset.x,offset.y) / uCoves[i].z;
              wash += exp(-1.32*reach*reach);
            }
            float ambient = .077 + .11*wash + .046*smoothstep(.0,1.75,h);
            float cove = (.14 + .42*wash) * exp(-3.85*edge);
            vec3 bounce = mix(vec3(1.,.84,.68),vec3(1.,.605,.31),uRoomNight);
            vec3 gi = bounce * (ambient+cove) * (.75 + 1.43*uRoomNight) * uBounce;
            float ao = 1.;
            #ifdef USE_AOMAP
              ao = texture2D(aoMap,vAoMapUv).r;
            #endif
            outgoingLight = (outgoingLight + gi*diffuseColor.rgb*ao) * baseAO * mix(.63,1.,ao);
            #include <opaque_fragment>
          `);
        };
      }
      return mat;
    }
    scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      o.material = Array.isArray(o.material) ? o.material.map(surface) : surface(o.material);
      o.castShadow = !/Glazing|Frost|Cove/.test(o.material.name);
      o.receiveShadow = o.castShadow;
    });
    roof.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      // A finish can be shared by the ceiling and the floor. Never fade
      // the room when moving the lid, even if the exporter deduplicated them.
      const local = o.material.clone() as THREE.MeshStandardMaterial;
      local.onBeforeCompile = o.material.onBeforeCompile;
      local.customProgramCacheKey = o.material.customProgramCacheKey;
      o.material = local;
      lid.add(local);
      if (local.emissiveIntensity && /Frost|Cove/.test(local.name)) lamps.push(local);
    });
    return { scene, roof, lid, materials, night, lamps };
  }, [source, unit]);

  useLayoutEffect(() => {
    retainTour3DAsset(url);
    return () => {
      for (const mat of model.lid) mat.dispose();
      for (const mat of model.materials.values()) mat.dispose();
      releaseTour3DAsset(url, () => {
        disposeSource(source);
        useGLTF.clear(url);
      });
    };
  }, [source, url, model]);
  return model;
}
