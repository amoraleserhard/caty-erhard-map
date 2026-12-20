"""Tileable architectural finishes shared by the nine Blender exports.

Use metre-scale UVs, linear normals/roughness and sRGB albedo. One cacheable
WebP set per surface avoids duplicating large bitmaps in every apartment.
"""
from math import tau
from pathlib import Path
import json
import struct
import subprocess

import numpy as np

MODELS = Path(__file__).resolve().parents[1] / 'public' / 'models'
FINISHES = MODELS / 'finishes'
# tint, perceptual roughness, metallic, tile, metres per repeat
MATERIALS = {
    'Marquina': ('53473e', .22, .07, 'marble', 3.6),
    'Verde': ('767973', .24, .06, 'marble', 3.4),
    'Quartz': ('fffbf0', .26, .035, 'stone', 2.8),
    'Travertine': ('ded0ba', .41, .025, 'stone', 2.8),
    'Limestone': ('f5eada', .34, .025, 'tile', 3.15),
    'Paving': ('c7bba7', .74, 0, 'tile', 2.2),
    'Plaster': ('f7f1e8', .84, 0, 'plaster', 2.7),
    'Ceiling': ('fff9f2', .78, 0, 'plaster', 3.1),
    'Smoked': ('9a7458', .36, .02, 'parquet', 2.6),
    'Parquet': ('e0b98a', .39, .02, 'parquet', 2.4),
    'Oak': ('eac193', .45, .015, 'timber', 1.5),
    'Walnut': ('a27859', .42, .015, 'timber', 1.5),
    'Espresso': ('624535', .38, .03, 'timber', 1.4),
    'Lacquer': ('dfd6c7', .33, .09, 'plaster', 2.2),
    'Anthracite': ('31302f', .36, .28, '', 1),
    'Brass': ('d4a872', .26, .78, '', 1),
    'Titanium': ('bcb9b3', .25, .85, '', 1),
    'Anodized': ('403e3a', .31, .69, '', 1),
    'Chrome': ('e9e5dd', .13, .92, '', 1),
    'Ceramic': ('fffefb', .22, .04, '', 1),
    'Glazing': ('b0d8e1', .09, .29, '', 1),
    'Screen': ('191a1d', .17, .42, '', 1),
    'Frost': ('f8ddac', .41, 0, '', 1),
    'Cove': ('ffe5bc', .32, 0, '', 1),
    'Boucle': ('f5ead9', .89, 0, 'linen', .56),
    'Duvet': ('fffdf7', .82, 0, 'linen', .82),
    'Taupe': ('bda58d', .87, 0, 'linen', .5),
    'Ink': ('44454a', .8, .01, 'linen', .66),
    'Velvet': ('6f7865', .87, 0, 'linen', .54),
    'Cognac': ('a05d3a', .58, .01, 'linen', .54),
    'Wool': ('d6c8b6', .94, 0, 'weave', 1.2),
    'Drape': ('e4d9cc', .92, 0, 'linen', .78),
    'Terracotta': ('af7555', .74, 0, 'plaster', 1),
    'Leaf': ('607443', .69, 0, '', 1),
    'Sage': ('899358', .63, 0, '', 1),
    'Laurel': ('305539', .65, 0, '', 1),
    'Charcoal': ('2e2925', .83, 0, '', 1),
    'Canvas': ('d2baa0', .85, 0, 'art', 1.0),
    'Cobalt': ('30475c', .75, 0, '', 1),
    'Ochre': ('c99053', .76, 0, '', 1),
}


def webp(name, rgb, quality=86):
    arr = np.ascontiguousarray(np.clip(rgb * 255 + .5, 0, 255), dtype=np.uint8)
    ppm = f'P6\n{arr.shape[1]} {arr.shape[0]}\n255\n'.encode() + arr.tobytes()
    subprocess.run(['cwebp', '-quiet', '-q', str(quality), '-m', '5', '-o',
                    str(FINISHES / f'{name}.webp'), '--', '-'], input=ppm, check=True)


def generate_textures():
    FINISHES.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(4295)
    for name in sorted({m[3] for m in MATERIALS.values()} - {''}):
        n = 768 if name in ('marble', 'timber', 'parquet') else 384
        y, x = np.mgrid[:n, :n] / n
        u = np.fft.fftfreq(n) * n
        noise = rng.normal(size=x.shape)
        spectrum = np.fft.fft2(noise)

        def field(fx, fy=None, phase=0):
            kernel = np.exp(-.5*((u[None, :] / fx)**2 + (u[:, None] / (fy or fx))**2))
            result = np.fft.ifft2(spectrum * kernel).real
            return np.roll((result-result.mean()) / result.std(), phase, axis=0)

        f = field(4) + .54*field(12, phase=77) + .28*field(39) + .14*field(95)
        speck = field(165)
        grain = field(6, 84) + .56*field(19, 182)
        if name == 'marble':
            # Thin calcite fractures and cloudy inclusions, cut into large slabs.
            v = np.abs(f + .47*field(2, 6, 64))
            branch = np.exp(-np.abs(field(8, 21, 30)) * 21) * np.exp(-v*1.6)
            veins = .32*np.exp(-v*2.8) + .86*np.exp(-v*24) + .72*branch
            tone = .68 + .085*f + .031*speck + veins
            height = .11*veins + .026*f + .012*speck
        elif name in ('timber', 'parquet'):
            ridge = np.sin(tau * (y*113 + .45*field(2, 7) + .19*grain))
            tone = .811 + .053*grain + .043*field(1.8, 34) + .025*ridge + .014*speck
            height = .074*grain + .043*ridge + .014*speck
            if name == 'parquet':
                row = np.floor(y*12)
                length = (x*2 + row*.43) % 1
                seam = ((y*12 % 1 < .027) | (length < .004))
                tone += .09*np.sin(17*row + np.floor(x*2 + row*.43)*3.6) - .27*seam
                height -= seam*.51
        elif name in ('tile', 'stone'):
            pores = np.maximum(0, -grain - 1.85)
            tone = .925 + .024*f + .016*grain + .013*speck - .095*pores
            height = .085*f + .044*grain + .018*speck - .17*pores
        elif name in ('weave', 'linen'):
            weave = np.sin(104*tau*x)*np.sin(112*tau*y)
            tone = .905 + .025*f + .048*noise + .063*weave
            height = .17*weave + .086*speck
            if name == 'weave':
                tone += .048*grain + .039*field(32)
                height += .10*grain
        elif name == 'art':
            t = np.clip(np.floor(4*x + 1.7*y + .5*f), 0, 6).astype(int)
            palette = np.array([[.15,.27,.35],[.76,.66,.5],[.91,.83,.64],[.21,.34,.33],
                                [.62,.3,.17],[.86,.66,.37],[.28,.24,.21]])
            tone = palette[t] + .026*noise[..., None]
            height = .082*speck
        else:
            tone = .959 + .012*f + .014*speck
            height = .037*speck + .06*f
        if name in ('tile', 'marble'):
            edge = np.minimum(x*3 % 1, y*3 % 1)
            joint = np.clip(1-edge*n/4.8, 0, 1)
            tone -= .28*joint
            height -= .49*joint
        if tone.ndim == 2:
            tone = np.repeat(tone[..., None], 3, axis=-1)
        webp(name, tone, 88)
        dx, dy = [np.roll(height, 1, axis=i)-np.roll(height, -1, axis=i) for i in (1, 0)]
        normal = np.stack([dx, dy, np.ones_like(height)], axis=2)
        normal /= np.linalg.norm(normal, axis=2)[..., None]
        webp(f'{name}-n', normal*.5+.5, 84)
        roughness = np.clip(.795 + .066*f - .092*height + .058*speck, .3, 1)
        webp(f'{name}-r', np.repeat(roughness[::3, ::3, None], 3, axis=-1), 80)


def linear(hex_color):
    return [((int(hex_color[i:i+2], 16)/255 + .055)/1.055)**2.4 for i in (0, 2, 4)]


def finish_glb(source, output, ao_name):
    """Attach shared material maps after Meshopt so they stay external to the GLB."""
    raw = source.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    data = json.loads(raw[20:20+size])
    rest = raw[20+size:]
    images = data['images'] = []
    textures = data['textures'] = []
    indices = {}
    for key in ('extensionsUsed', 'extensionsRequired'):
        data.setdefault(key, []).append('EXT_texture_webp')

    def tex(name):
        if name not in indices:
            indices[name] = len(textures)
            textures.append({'extensions': {'EXT_texture_webp': {'source': len(images)}}})
            images.append({'uri': f'finishes/{name}.webp'})
        return {'index': indices[name]}

    for mat in data['materials']:
        name = mat['name']
        color, rough, metal, tile, _ = MATERIALS[name]
        pbr = mat['pbrMetallicRoughness'] = {
            'baseColorFactor': [*linear(color), .105 if name == 'Glazing' else 1],
            'roughnessFactor': min(1, rough*1.22) if tile else rough,
            'metallicFactor': metal,
        }
        if tile:
            pbr['baseColorTexture'] = tex(tile)
            pbr['metallicRoughnessTexture'] = tex(tile+'-r')
            mat['normalTexture'] = {**tex(tile+'-n'), 'scale': .72 if tile != 'marble' else .35}
        if name in ('Frost', 'Cove'):
            mat['emissiveFactor'] = [1, .59, .24]
        if name == 'Glazing':
            mat.update(alphaMode='BLEND', doubleSided=True)
        if name in ('Sage', 'Leaf', 'Laurel', 'Drape'):
            mat['doubleSided'] = True
        if name in ('Marquina', 'Verde', 'Smoked', 'Parquet', 'Limestone', 'Paving', 'Wool'):
            mat['occlusionTexture'] = {**tex(ao_name), 'texCoord': 1}
    assert any(n.get('name') == 'RoofCutawayGroup' for n in data['nodes'])
    for mesh in data['meshes']:
        for prim in mesh['primitives']:
            assert 'TEXCOORD_0' in prim['attributes']
            if 'occlusionTexture' in data['materials'][prim['material']]:
                assert 'TEXCOORD_1' in prim['attributes']
    js = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 20+len(js)+len(rest), len(js), b'JSON')
    output.write_bytes(header+js+rest)
