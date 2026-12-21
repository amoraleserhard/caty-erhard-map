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
          name, transparent: true, opacity: .09, side: THREE.DoubleSide,
          depthWrite: false, color: '#cfe0e8', roughness: .07, metalness: .12,
          ior: 1.52, clearcoat: .85, clearcoatRoughness: .06, envMapIntensity: 1.65,
        });
        glass.forceSinglePass = true;
        glass.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            float facing = clamp(abs(dot(normalize(vViewPosition), normal)), 0., 1.);
            diffuseColor.a = .032 + .38 * pow(1.0-facing, 3.2);
            #include <opaque_fragment>
          `);
        };
        materials.set(original, glass);
        return glass;
      }
      const mat = original.clone();
      materials.set(original, mat);
      if (name === 'Frost' || name === 'Cove') {
        mat.emissiveIntensity = 2.25;
        lamps.push(mat);
      } else if (unit) {
        const metal = mat.metalness > .5;
        // Local-space indirect cove wash + cool perimeter sky fill + deep floor/cornice contact AO
        // delivers warm-vs-cool architectural contrast even when the ceiling closes.
        mat.customProgramCacheKey = () => 'apartment-bounce-v2';
        mat.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, {
            uWorldToRoom: { value: inverse }, uRoomNight: night, uCeiling: { value: unit!.ceiling },
            uCoves: { value: pools }, uBounce: { value: metal ? .1 : 1 },
            uHalfSpan: { value: new THREE.Vector2(unit!.width * .5, unit!.depth * .5) },
          });
          shader.vertexShader = 'uniform mat4 uWorldToRoom; varying vec3 vRoomPoint;\n' +
            shader.vertexShader.replace('#include <project_vertex>', `
              vRoomPoint = (uWorldToRoom * modelMatrix * vec4(transformed,1.)).xyz;
              #include <project_vertex>
            `);
          shader.fragmentShader = `varying vec3 vRoomPoint;
            uniform float uRoomNight, uCeiling, uBounce;
            uniform vec3 uCoves[4];
            uniform vec2 uHalfSpan;\n` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            float h = max(vRoomPoint.y, 0.);
            float edge = max(0.,uCeiling - h);
            float baseAO = 1. - .38*exp(-6.5*h) * smoothstep(.004,.042,h);
            float corniceAO = 1. - .16*exp(-7.5*edge) * smoothstep(.004,.045,edge);
            float wash = 0.;
            for(int i=0;i<4;i++) {
              vec2 offset = abs(vRoomPoint.xz-uCoves[i].xy);
              float reach = max(offset.x,offset.y) / uCoves[i].z;
              wash += exp(-1.32*reach*reach);
            }
            float perim = smoothstep(.52, 1.0, max(abs(vRoomPoint.x)/max(uHalfSpan.x, 1.), abs(vRoomPoint.z)/max(uHalfSpan.y, 1.)));
            float ambient = .065 + .115*wash + .05*smoothstep(.0,1.75,h);
            float cove = (.15 + .46*wash) * exp(-3.65*edge);
            vec3 warmBounce = mix(vec3(1.,.86,.70),vec3(1.,.62,.32),uRoomNight);
            vec3 skyFill = mix(vec3(.78,.88,1.), vec3(.22,.32,.52), uRoomNight) * (.13 * perim * (1. - .68*uRoomNight));
            vec3 gi = (warmBounce * (ambient+cove) * (.76 + 1.48*uRoomNight) + skyFill) * uBounce;
            float ao = 1.;
            #ifdef USE_AOMAP
              ao = texture2D(aoMap,vAoMapUv).r;
            #endif
            outgoingLight = (outgoingLight + gi*diffuseColor.rgb*ao) * baseAO * corniceAO * mix(.58,1.,ao);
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
