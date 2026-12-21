import * as THREE from 'three';
import type { TimeOfDay } from '../../data/listings';

const stops: TimeOfDay[] = ['day', 'golden', 'evening'];

// Prefilter each HDR sky at most once. A single, stable cube texture lets all
// materials (including glass with explicit envMap) follow the same sun slider.
// Interpolating the linear radiance maps also interpolates every roughness mip.
export class SkyReflections {
  private readonly generator: THREE.PMREMGenerator;
  private readonly skies = new Map<TimeOfDay, THREE.WebGLCubeRenderTarget>();
  private readonly result: THREE.WebGLCubeRenderTarget;
  private readonly mix = new THREE.ShaderMaterial({
    uniforms: { skyA: { value: null }, skyB: { value: null }, amount: { value: 0 }, lod: { value: 0 } },
    vertexShader: THREE.ShaderChunk.cube_vert, side: THREE.BackSide,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldDirection;
      uniform samplerCube skyA, skyB;
      uniform float amount, lod;
      void main() {
        vec3 d = normalize(vWorldDirection);
        gl_FragColor = mix(textureLod(skyA,d,lod), textureLod(skyB,d,lod), amount);
      }
    `,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  });
  private readonly cube = new THREE.Mesh(new THREE.BoxGeometry(2,2,2), this.mix);
  private readonly world = new THREE.Scene();
  private readonly camera: THREE.CubeCamera;
  private readonly levels: number;
  private previous = -1;

  constructor(private readonly renderer: THREE.WebGLRenderer,
              private readonly source: (key: TimeOfDay) => THREE.DataTexture, initial: number) {
    this.generator = new THREE.PMREMGenerator(renderer);
    const first = this.map(stops[Math.round(initial)]);
    this.result = new THREE.WebGLCubeRenderTarget(first.width, {
      minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.LinearSRGBColorSpace,
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
    });
    this.camera = new THREE.CubeCamera(.1, 10, this.result);
    this.world.add(this.cube);
    this.result.texture.mipmaps = first.texture.mipmaps?.slice() ?? [];
    this.levels = this.result.texture.mipmaps.length;
    this.result.texture.isPMREMTexture = true;
    this.result.texture.name = 'San Pedro · sky radiance';
    this.update(initial);
  }

  private map(key: TimeOfDay) {
    let map = this.skies.get(key);
    if (!map) {
      const hdr = this.source(key);
      try {
        map = this.generator.fromEquirectangular(hdr);
        this.skies.set(key, map);
      } finally {
        hdr.dispose();
      }
    }
    return map;
  }

  get texture() { return this.result.texture; }

  update(moment: number) {
    // 32 smooth radiance stops avoid firing 48 CubeCamera mip passes on every single slider frame.
    const step = Math.round(moment * 32) / 32;
    if (step === this.previous) return;
    const gl = this.renderer;
    const target = gl.getRenderTarget();
    const shadowDirty = gl.shadowMap.needsUpdate;
    const xr = gl.xr.enabled;
    try {
      gl.xr.enabled = false;
      const { skyA, skyB, amount } = this.mix.uniforms;
      skyA.value = this.map(stops[Math.floor(step)]).texture;
      skyB.value = this.map(stops[Math.ceil(step)]).texture;
      amount.value = step % 1;
      for (let level = 0; level < this.levels; level++) {
        const size = this.result.width >> level;
        this.mix.uniforms.lod.value = level;
        this.result.viewport.set(0, 0, size, size);
        this.camera.activeMipmapLevel = level;
        this.camera.update(gl, this.world);
      }
      this.result.viewport.set(0, 0, this.result.width, this.result.height);
      this.previous = step;
    } finally {
      gl.setRenderTarget(target);
      gl.xr.enabled = xr;
      gl.shadowMap.needsUpdate = shadowDirty;
    }
  }

  dispose() {
    this.generator.dispose();
    for (const map of this.skies.values()) map.dispose();
    this.skies.clear();
    this.result.dispose();
    this.cube.geometry.dispose();
    this.mix.dispose();
  }
}
