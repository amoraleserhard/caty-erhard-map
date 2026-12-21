import { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { UnitShowcase } from '../../data/buildingShowcases';
import type { LiveRoomControls } from '../../data/omnyaShowcase';

const polish = {
  name: 'Honed stone reflections',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    gloss: { value: 1 }, texel: { value: new THREE.Vector2() },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 projected;
    varying vec3 eye;
    varying vec2 slabUv;
    void main() {
      vec4 p = modelMatrix * vec4(position,1.);
      eye = cameraPosition - p.xyz;
      slabUv = position.xy;
      projected = textureMatrix * vec4(position,1.);
      gl_Position = projectionMatrix * viewMatrix * p;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float gloss;
    uniform vec2 texel;
    varying vec4 projected;
    varying vec3 eye;
    varying vec2 slabUv;
    float stoneHash(vec2 p) {
      vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float stoneNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(stoneHash(i), stoneHash(i + vec2(1., 0.)), f.x),
                 mix(stoneHash(i + vec2(0., 1.)), stoneHash(i + 1.), f.x), f.y);
    }
    void main() {
      // Micro-roughness slab variation breaks up the reflection organically across honed stone veining.
      float vein = stoneNoise(slabUv * vec2(1.45, 2.1)) * .62 + stoneNoise(slabUv * 5.2) * .38;
      float localGloss = gloss * mix(.74, 1.12, vein);
      vec2 uv = projected.xy / max(projected.w, .0001);
      // Fade cleanly near reflection texture edges so fast drags never smear edge pixels.
      float inBounds = smoothstep(0., .04, uv.x) * smoothstep(0., .04, 1. - uv.x)
        * smoothstep(0., .04, uv.y) * smoothstep(0., .04, 1. - uv.y);
      vec2 r = texel * (1.9 - clamp(localGloss, .2, 1.2));
      vec3 reflection = .4 * texture2D(tDiffuse, uv).rgb;
      reflection += .15 * (texture2D(tDiffuse,uv+r).rgb + texture2D(tDiffuse,uv-r).rgb
        + texture2D(tDiffuse,uv+vec2(-r.x,r.y)).rgb + texture2D(tDiffuse,uv+vec2(r.x,-r.y)).rgb);
      float facing = clamp(normalize(eye).y,0.,1.);
      float fresnel = .09 + .66 * pow(1.-facing, 3.8);
      gl_FragColor = vec4(min(reflection,vec3(3.)), clamp(localGloss * fresnel * inBounds, 0., .92));
    }
  `,
};

// One bounded planar pass, shared by all stone slabs. Captures immediately on mount,
// throttles to ~10 Hz during active drag or 1.35s lighting transitions, and snaps one
// final crisp reflection once motion and lighting settle — leaving shadowMap.enabled
// untouched so Three.js r187 material shaders keep their shadows intact.
export function PolishedFloor({ surface, liveRoom }: {
  surface: UnitShowcase['polish']; liveRoom: LiveRoomControls;
}) {
  const landscape = useThree(state => state.size.width >= state.size.height);
  const reflector = useMemo(() => {
    const w = landscape ? 448 : 200;
    const h = landscape ? 280 : 400;
    const mesh = new Reflector(new THREE.PlaneGeometry(surface.width, surface.depth), {
      shader: polish, textureWidth: w, textureHeight: h, multisample: 0,
    });
    const mat = mesh.material as THREE.ShaderMaterial;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.uniforms.gloss.value = surface.gloss;
    mat.uniforms.texel.value.set(1/w,1/h);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(surface.x, .0018, surface.z);
    mesh.raycast = () => {};
    const previousView = new THREE.Matrix4();
    const previousProjection = new THREE.Matrix4();
    const draw = mesh.onBeforeRender;
    let minutes = liveRoom.minutes;
    let capturedOnce = false;
    let needsFinalCapture = true;
    let lastCapture = 0;
    let lightSettleUntil = 0;
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      if (material !== mat) return;
      const now = performance.now();
      const moved = !previousView.equals(camera.matrixWorld)
        || !previousProjection.equals(camera.projectionMatrix);
      if (moved) {
        previousView.copy(camera.matrixWorld);
        previousProjection.copy(camera.projectionMatrix);
        needsFinalCapture = true;
      }
      if (minutes !== liveRoom.minutes) {
        minutes = liveRoom.minutes;
        lightSettleUntil = now + 1350;
        needsFinalCapture = true;
      }
      const lightingActive = now < lightSettleUntil;
      if (!needsFinalCapture && !lightingActive) return;
      if (capturedOnce && (moved || lightingActive) && now - lastCapture < 105) return;

      const prevAuto = renderer.shadowMap.autoUpdate;
      const prevDirty = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      try {
        draw.call(mesh, renderer, scene, camera, geometry, material, group);
      } finally {
        renderer.shadowMap.autoUpdate = prevAuto;
        renderer.shadowMap.needsUpdate = prevDirty;
      }
      capturedOnce = true;
      lastCapture = now;
      if (!moved && !lightingActive) needsFinalCapture = false;
    };
    return mesh;
  }, [surface, liveRoom, landscape]);

  useLayoutEffect(() => () => {
    reflector.geometry.dispose();
    reflector.dispose();
  }, [reflector]);
  return <primitive object={reflector} dispose={null} />;
}
