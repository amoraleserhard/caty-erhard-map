import type * as THREE from 'three';

type SkyUniforms = {
  uTime: THREE.IUniform<number>;
  uNight: THREE.IUniform<number>;
  uNightFactor: THREE.IUniform<number>;
  uHorizon: THREE.IUniform<THREE.Color>;
  uZenith: THREE.IUniform<THREE.Color>;
  uSun: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
};

const varyings = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
`;

// Preserve the DEM's haze hook. Three's default cache key only sees the
// outer function's source, so include both the inherited key and variant.
function inject(
  mat: THREE.MeshStandardMaterial, key: string, uniforms: Record<string, THREE.IUniform>,
  declarations: string, chunk: string, body: string,
) {
  const previous = mat.onBeforeCompile;
  const inherited = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => inherited + ':' + key;
  mat.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <worldpos_vertex>', /* glsl */ `
      #include <worldpos_vertex>
      #if defined(USE_ENVMAP) || defined(USE_SHADOWMAP)
        vWorldPos = worldPosition.xyz;
      #else
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif
      vWorldNormal = transformDirectionByInverseViewMatrix(transformedNormal, viewMatrix);
    `);
    shader.fragmentShader = varyings + declarations + shader.fragmentShader.replace(chunk, body);
  };
}

const surfaceNoise = /* glsl */ `
  float surfaceHash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float surfaceNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(surfaceHash(i), surfaceHash(i+vec2(1,0)), f.x),
               mix(surfaceHash(i+vec2(0,1)), surfaceHash(i+1.0), f.x), f.y);
  }

  float stoneNoise(vec3 q, vec3 w) {
    return dot(w, vec3(surfaceNoise(q.zy), surfaceNoise(q.xz), surfaceNoise(q.xy)));
  }

  // Warp the bedding planes with coarser joints. The planes stay continuous
  // across all three projections, including the ridgeline.
  vec3 limestone(vec3 p, vec3 n, float footprint) {
    vec3 w = n*n;
    w *= w;
    w /= dot(w, vec3(1.0));
    float faults = stoneNoise(p * vec3(.53,.31,.53), w) - .5;
    float joints = stoneNoise(p * vec3(1.8,3.7,1.8), w) - .5;
    float coarse = 1.0 - smoothstep(.12,.45,footprint);
    float fine = 1.0 - smoothstep(.026,.096,footprint);
    float chips = fine > 0.0 ? (stoneNoise(p*13.0, w)-.5)*fine : 0.0;
    float phase = dot(p, vec3(1.13, 8.0, -.93)) + 5.2*faults + 2.4*joints + chips;
    float crack = smoothstep(.54, .98, sin(phase)) * smoothstep(-.37,.28,joints + faults) * coarse;
    float grit = .61*faults + (.94*joints + 1.25*chips)*coarse;
    return vec3(crack, grit, cos(phase)*crack + chips);
  }
`;

const surfaceDetail = /* glsl */ `
  #include <normal_fragment_maps>
  vec3 groundN = normalize(vWorldNormal);
  float camDist = distance(cameraPosition, vWorldPos);
  float detailFade = 1.0 - smoothstep(140.0, 750.0, camDist);
  float footprint = max(length(dFdx(vWorldPos)), length(dFdy(vWorldPos)));
  if (detailFade > 0.0) {
    float slope = 1.0 - smoothstep(.61, .80, abs(groundN.y));
    if (slope > 0.0) {
      vec3 rock = limestone(vWorldPos, groundN, footprint);
      float strength = slope * detailFade;
      diffuseColor.rgb *= 1.0 + strength * (vec3(.45,.39,.31)*rock.y - vec3(.21,.26,.31)*rock.x);
      vec3 upSlope = vec3(0,1,0) - groundN * groundN.y;
      normal = normalize(normal + mat3(viewMatrix) * upSlope * strength * (.29*rock.z + .13*rock.y));
    }
    if (slope < 1.0) {
      vec3 base = diffuseColor.rgb;
      float turf = max(uTurf, smoothstep(0.0, .032, min(base.g - 1.08*base.r, base.g - 1.12*base.b)));
      // One unit spans five metres. Band-limit each octave independently,
      // including on grazing surfaces where distance alone misses aliasing.
      vec2 p = vWorldPos.xz;
      float grain = (surfaceNoise(p*4.4)-.5) * (1.0-smoothstep(.09,.29,footprint));
      grain += (surfaceNoise(p*1.32)-.5) * .54 * (1.0-smoothstep(.32,.84,footprint));
      if (footprint < .095) {
        grain += (surfaceNoise(p*vec2(23.0, mix(23.0,11.0,turf)))-.5)
                 * (1.0-smoothstep(.018,.095,footprint));
        grain += (surfaceNoise(p.yx*54.0)-.5) * (1.0-smoothstep(.008,.034,footprint));
      }
      float weight = detailFade * (1.0-slope);
      float asphalt = uAsphalt * (1.0-turf);
      // Dry pockets among irrigated patches, with the value of the source
      // albedo retained so pathways and tree shadows remain distinct.
      float moisture = smoothstep(.18,.85, surfaceNoise(.24*p) + grain*.18);
      vec3 olive = mix(vec3(.94,.92,.48), vec3(.54,.83,.53), moisture);
      float value = dot(base, vec3(.22,.68,.10));
      diffuseColor.rgb = mix(base, olive * value, .73 * turf * weight);
      diffuseColor.rgb *= 1.0 + weight * (grain * (.12 + .19*turf + .14*asphalt) - .07*asphalt);
      roughnessFactor = clamp(roughnessFactor + weight *
        (grain * (.11 + .09*turf + .11*asphalt) + asphalt * (.63-roughnessFactor)), .12, 1.0);
      vec2 grit = vec2(grain, moisture-.5);
      normal = normalize(normal + mat3(viewMatrix) * vec3(grit.x,0.,grit.y)
        * weight * (.073*asphalt + .09*turf));
    }
  }
  if (uNight < .999) {
    vec2 drift = (vWorldPos.xz + vec2(.94,.38)*uTime) * .0038;
    float cloudMask = smoothstep(.24,.74, .72*surfaceNoise(drift) + .28*surfaceNoise(drift*2.67));
    diffuseColor.rgb *= mix(.86, 1.0, mix(cloudMask, 1.0, uNight));
  }
`;

export function addGroundDetail(mat: THREE.MeshStandardMaterial, sky: SkyUniforms, hasHaze: boolean) {
  // The haze radiance function already declares the shared sky uniforms.
  inject(mat, hasHaze ? 'limestone-haze' : 'ground', {
    uTime: sky.uTime, uNight: sky.uNight,
    uTurf: { value: /^(Fairway|Rough|Putting|Meadow|Park|Pitch|Berm|Riparian|Lawn|Grass)$/.test(mat.name) ? 1 : 0 },
    uAsphalt: { value: /^(Avenue|Street|Residential|Road|Asphalt)$/i.test(mat.name) ? 1 : 0 },
  }, (hasHaze ? '' : 'uniform float uTime, uNight;\n') +
    'uniform float uTurf, uAsphalt;\n' + surfaceNoise, '#include <normal_fragment_maps>', surfaceDetail);
}

const rooms = /* glsl */ `
  uniform vec3 uHorizon, uZenith, uSun, uSunColor;
  uniform float uNightFactor;

  vec3 roomSeed(vec3 cell) {
    vec3 p = fract(cell * vec3(.1031,.1030,.0973));
    p += dot(p, p.yxz+33.33);
    return fract((p.xxy+p.yzz)*p.zyx);
  }

  // Origin is on the near face of a unit room. Only the exit distances
  // are needed. Positive z points away from the street into the building.
  vec3 roomRadiance(vec2 grid, vec3 ray, vec3 seed, float pixel, vec3 glow) {
    vec3 origin = vec3(fract(grid), 0.0);
    vec3 exits = (mix(origin, 1.0-origin, step(vec3(0.0),ray))) / max(abs(ray), vec3(.00001));
    float t = min(exits.x, min(exits.y, exits.z));
    vec3 hit = origin + t*ray;
    bool horizontal = exits.y == t;
    bool ceiling = horizontal && ray.y > 0.0;
    float shade = horizontal ? (ceiling ? .71 : .24) : (exits.x == t ? .46 : .97);
    shade *= .67 + .33 * smoothstep(.0, .45, hit.z);
    shade *= .68 + .32*sin(3.14159*hit.y);
    vec3 tungsten = mix(vec3(1,.45,.16), vec3(1,.79,.52), seed.y);
    float occupied = smoothstep(.38,.46,seed.x + min(.35, glow.r));
    float lit = occupied * uNightFactor;
    vec3 room = vec3(.057,.074,.082) * shade * (1.0-.76*uNightFactor);
    room += tungsten * shade * lit * (.64+.59*seed.z) + glow*(.12+.55*shade);
    if (ceiling) {
      float radius = length((hit.xz-vec2(.5,.46))*vec2(1.0,1.5));
      room += tungsten * lit * (2.5*(1.0-smoothstep(.055,.08+pixel,radius)) + .33*exp(-6.0*radius));
    }
    // Recessed back joinery and a pool of uplight on the ceiling give
    // occupied bays depth without adding geometry to the city fabric.
    float relief = 1.0 - smoothstep(.05,.18,pixel);
    float recess = smoothstep(.60,.86,hit.z) * (1.-smoothstep(.25,.31,hit.y));
    float lamp = exp(-9.0*length(hit.xy-vec2(.18+.62*seed.z,.56)));
    room = room * (1.0 - .55*recess*relief)
      + tungsten * lit * relief * (.29*lamp + .16*smoothstep(.72,1.,hit.y)*hit.z);
    float blind = smoothstep(.91-.39*seed.z, .94-.39*seed.z, origin.y);
    float bands = cos(origin.y*67.0) * (1.0-smoothstep(.02,.07,pixel));
    return mix(room, (.105 + .025*bands) * (vec3(.9,.89,.8)+lit*tungsten), blind*.74);
  }
`;

const glassDetail = /* glsl */ `
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition-vWorldPos);
  if (dot(N,V) < 0.0) N = -N;
  vec3 right = normalize(vec3(N.z,0.0,-N.x) + vec3(.000001,0,0));
  vec3 up = cross(N,right);
  vec2 grid = vec2(dot(vWorldPos,right), dot(vWorldPos,up)) / vec2(.96,.68);
  float pane = 1.0-smoothstep(.16,.44,abs(N.y));
  #ifdef CITY_MIXED_WALL
    // ORM green is 29–36/255 on panes, >=94/255 on bars, frames and masonry.
    pane *= 1.0-smoothstep(.155,.30,roughnessFactor);
    grid = vec2(vMapUv.x, -vMapUv.y);
  #elif defined(CITY_BAY_ATLAS)
    // The tower atlas contains eight three-pane bays. Leave its jambs,
    // head and sill untouched, including on non-emissive glass.
    grid = vec2(vMapUv.x*8.0, -vMapUv.y);
    vec2 bay = fract(vec2(grid.x*3.0,vMapUv.y));
    pane *= smoothstep(.04,.073,min(bay.x,1.0-bay.x))
          * smoothstep(.055,.092,bay.y) * (1.0-smoothstep(.89,.927,bay.y));
  #endif
  // UV winding differs between the tower bays and the municipal facades.
  // Recover the real width and height of this bay in world units.
  vec2 dx = dFdx(grid), dy = dFdy(grid);
  vec3 px = dFdx(vWorldPos), py = dFdy(vWorldPos);
  float det = dx.x*dy.y - dx.y*dy.x;
  vec2 span = abs(dx)+abs(dy);
  float pixel = max(span.x,span.y);
  pane *= (1.0-smoothstep(.096,.32,pixel)) * (1.0-smoothstep(95.0,240.0,length(vViewPosition)));
  if (pane > .001 && abs(det) > 1e-10) {
    float facing = clamp(dot(N,V),0.0,1.0);
    vec3 across = (px*dy.y - py*dx.y)/det;
    vec3 vertical = (py*dx.x - px*dy.x)/det;
    vec2 offset = fract(grid)-.5;
    vec3 center = vWorldPos - across*offset.x - vertical*offset.y;
    vec3 seed = roomSeed(floor(center*3.0+.5));
    vec2 lateral = vec2(dot(V,across),dot(V,vertical));
    vec2 scale = max(vec2(.01),vec2(dot(across,across),dot(vertical,vertical)));
    vec3 ray = vec3(-lateral/scale, facing/(1.1+.63*seed.y));
    vec3 inside = roomRadiance(grid, ray, seed, pixel, totalEmissiveRadiance);
    vec3 R = reflect(-V,N);
    vec3 sky = mix(uHorizon,uZenith,1.0-exp(-3.4*max(R.y,0.0)));
    sky *= mix(1.0,.29,smoothstep(0.0,.41,-R.y));
    sky += uSunColor * (1.0-uNightFactor) * 4.2 * pow(max(dot(R,uSun),0.0),320.0);
    float fresnel = .045 + .955*pow(1.0-facing,4.0);
    float jamb = min(.5-abs(offset.x), .5-abs(offset.y));
    vec3 throughGlass = mix(inside, totalDiffuse + totalEmissiveRadiance, .17);
    throughGlass *= .52 + .48 * smoothstep(.012,.057 + pixel,jamb);
    outgoingLight = mix(outgoingLight, mix(throughGlass, sky, fresnel) + totalSpecular*(1.0-fresnel), pane);
  }
  #include <opaque_fragment>
`;

export function addWindowInteriors(mat: THREE.MeshStandardMaterial, sky: SkyUniforms) {
  if (/^(Roof_AzoteaAndTiles|Terrace_Roof|Roofscape|Helideck)$/.test(mat.name)) {
    inject(mat, 'roof-gravel', {}, surfaceNoise, '#include <normal_fragment_maps>', /* glsl */ `
      #include <normal_fragment_maps>
      vec2 p = vWorldPos.xz;
      float close = 1.0 - smoothstep(45.,160., length(vViewPosition));
      float fleck = (surfaceNoise(p*6.) - .5) * close;
      float grit = fleck + (surfaceNoise(p*1.37) - .5)*.61;
      diffuseColor.rgb *= 1. + .19*grit;
      roughnessFactor = clamp(.79 * roughnessFactor + .16 - .17*grit, .28, .96);
      normal = normalize(normal + mat3(viewMatrix) * vec3(fleck,0.,grit)*.093);
    `);
    return;
  }
  if (!/^(?:ContextWindowGlow|WindowGlow_|FacadeGlass_|Glass_|ShopGlass$|glass$|BlueGlass$|SilverGlass$)/.test(mat.name)) return;
  const mixed = mat.name.startsWith('ContextWindowGlow-');
  if (mixed && (!mat.map || !mat.roughnessMap)) return;
  const variant = mixed ? 'CITY_MIXED_WALL' : mat.map ? 'CITY_BAY_ATLAS' : 'CITY_PANE';
  inject(mat, variant, {
    uNightFactor: sky.uNightFactor, uHorizon: sky.uHorizon, uZenith: sky.uZenith,
    uSun: sky.uSun, uSunColor: sky.uSunColor,
  }, `#define ${variant}\n` + rooms, '#include <opaque_fragment>', glassDetail);
}
