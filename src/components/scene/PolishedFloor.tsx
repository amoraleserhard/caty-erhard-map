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
    void main() {
      vec4 p = modelMatrix * vec4(position,1.);
      eye = cameraPosition - p.xyz;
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
    void main() {
      // A small, roughness-dependent footprint diffuses the reflection while
      // leaving the original veining, contact shadows and joints underneath.
      vec2 uv = projected.xy / projected.w;
      vec2 r = texel * (1.8 - gloss);
      vec3 reflection = .4 * texture2D(tDiffuse, uv).rgb;
      reflection += .15 * (texture2D(tDiffuse,uv+r).rgb + texture2D(tDiffuse,uv-r).rgb
        + texture2D(tDiffuse,uv+vec2(-r.x,r.y)).rgb + texture2D(tDiffuse,uv+vec2(r.x,-r.y)).rgb);
      float facing = clamp(normalize(eye).y,0.,1.);
      float fresnel = .085 + .63 * pow(1.-facing, 4.);
      gl_FragColor = vec4(min(reflection,vec3(3.)), gloss * fresnel);
    }
  `,
};

// One bounded planar pass, shared by all stone slabs. Capture the actual room
// and skyline only while moving or changing light. Static views reuse the last
// texture instead of drawing the entire city twice on every frame.
export function PolishedFloor({ surface, liveRoom }: {
  surface: UnitShowcase['polish']; liveRoom: LiveRoomControls;
}) {
  const landscape = useThree(state => state.size.width >= state.size.height);
  const reflector = useMemo(() => {
    const w = landscape ? 512 : 216;
    const h = landscape ? 320 : 448;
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
    let minutes = -1;
    let settle = 0;
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      if (material !== mat) return;
      const now = performance.now();
      if (minutes !== liveRoom.minutes) {
        minutes = liveRoom.minutes;
        settle = now + 1350;
      }
      if (now > settle && previousView.equals(camera.matrixWorld)
        && previousProjection.equals(camera.projectionMatrix)) return;
      draw.call(mesh, renderer, scene, camera, geometry, material, group);
      previousView.copy(camera.matrixWorld);
      previousProjection.copy(camera.projectionMatrix);
    };
    return mesh;
  }, [surface, liveRoom, landscape]);

  useLayoutEffect(() => () => {
    reflector.geometry.dispose();
    reflector.dispose();
  }, [reflector]);
  return <primitive object={reflector} dispose={null} />;
}
