#!/usr/bin/env python3
"""Render the three review cuts with python3 scripts/render_real_footage_deliverables.py.

Requires FFmpeg + ffprobe, pip install Pillow fonttools numpy opencv-python-headless,
the project's video/node_modules, official PNGs and the existing 00/01/03 exports.
Use --only 04, --only 05 or --only ep01 to rebuild just one. --verify rechecks
the finished files and refreshes the stills. No source file is modified.
"""
import argparse
import io
import json
import os
import re
import subprocess as sp
import tempfile
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'deliverables/para-caty/videos'
BRAND = ROOT / 'public/assets/brand'
FONTS = ROOT / 'video/node_modules/@fontsource/montserrat/files'
ARCHIVE = Path(os.getenv('CATY_BROLL', '/Users/atina/dev/caty-erhard-map/source/broll'))
RAW = ARCHIVE / 'FOOTAGE Y OTROS '
DRONE = RAW / 'Videos Dron'
PARK = DRONE / 'dron parque mississippi.MP4'
TOWERS = DRONE / 'DJI_20240328133802_0053_D.MP4'
PLAZA = DRONE / 'DJI_20240328134029_0056_D.MP4'
MAP = OUT / '00-mapa-15-zonas-16x9.mp4'
VALLE = OUT / '01-zona-01-valle-oriente-16x9.mp4'
ARBOLEDA = OUT / '03-zona-03-arboleda-vereda-alta-9x16.mp4'
FPS = 30
PORTRAIT, WIDE = (1080, 1920), (1920, 1080)
INK, BONE, RULE = '#1F2A44', '#F7F3EC', '#A88B5C'
FF = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
JOBS = {
    '04': ('short-04-parque-mississippi-9x16', 57.8, [1.3, 9.8, 25.6, 36, 52, 55]),
    '05': ('short-05-planes-arboleda-9x16', 45.9, [1.8, 8.2, 16, 22.25, 35, 43]),
    'ep01': ('ep01-preview-real-footage-16x9', 65.4, [1.4, 10, 17, 23, 34, 63]),
}
# Source in and out, in seconds. Retain the natural break before "Lo que me gusta".
MIC = {
    '04': [('DJI_10_20240328_152708.WAV', 19.6, 72.4)],
    '05': [('DJI_18_20240328_185928.WAV', 65.5, 77.7),
           ('DJI_18_20240328_185928.WAV', 111.1, 131.2),
           ('DJI_19_20240328_190256.WAV', 6.1, 14.7)],
}
# Programme seconds, manually broken at phrase boundaries using the WAVs.
# [VERIFICAR CON CATY] Parque, Queño, más de 40 años y ubicación de las plazas.
CUES = {
    '04': [
        (0.16, 'Ahorita estoy en el|parque Mississippi.'),
        (2.53, 'Este es un parque|de toda la vida.'),
        (5.96, 'Yo aquí crecí.'),
        (7.66, 'Estamos parados|ahorita'),
        (9.36, 'donde era la pista|de patinaje.'),
        (12.48, ''), (13, 'Y atrás de nosotros|está el cohete'),
        (16.98, 'que reemplazó|a un cohete'),
        (19.8, 'que estuvo ahí|toda la vida.'),
        (21.14, 'Entonces pusieron|el mismo juego,'),
        (22.61, 'pero versión moderna.'),
        (24.56, 'Y algo que le falta|a este parque,'),
        (27.1, 'que solo los sanpetrinos|podemos saber,'),
        (29.55, 'es Queño.'),
        (30.78, 'Queño era el señor'),
        (32.2, 'que se ponía aquí|en la entrada del parque'),
        (34.43, 'durante más de 40 años,'),
        (36.84, 'vendiendo|jícamas y coco.'),
        (39.62, 'Y nos vio crecer|a nosotros'),
        (41.78, 'y vio crecer a muchos|de nuestros hijos.'),
        (43.91, 'Este parque,|sin lugar a dudas,'),
        (45.76, 'es un lugar muy padre'),
        (47.27, 'para convivir|con la familia'),
        (48.85, 'y está muy céntrico|y muy arbolado.'),
        (51.5, 'Los invito a conocerlo.'),
    ],
    '05': [
        (0.06, 'Hola, estamos aquí'),
        (1, 'en uno de mis|lugares favoritos.'),
        (3, 'Estamos en Arboleda.'),
        (4.57, 'Es un desarrollo|que tiene'),
        (6, 'vivienda vertical|y comercios.'),
        (7.48, 'Es un lugar ideal|para pasar con la familia.'),
        (10.08, 'Y es un lugar lleno de vida,|como pueden ver.'),
        (12.08, ''), (14.85, 'Lo que me gusta|de Arboleda'),
        (16, 'es que puedes|venir a comer'),
        (17.7, 'con tu familia o con|tus amigos en la noche.'),
        (20.2, 'Puedes venir a pasear'),
        (21.22, 'con tus amigos,|con tus hijos.'),
        (23.19, 'Y también puedes|disfrutar'),
        (24.25, 'de todos los restaurantes'),
        (25.54, 'y de todas las tiendas|que tienen.'),
        (27.15, 'Es un lugar|muy bien ubicado'),
        (29.06, 'y tiene hoteles'),
        (30.9, 'y te puedes|hospedar aquí.'),
        (32.4, 'Algo que me encanta|de Arboleda'),
        (34.23, 'es que lo puedes|disfrutar tú solo,'),
        (36.05, 'en pareja, con amigos'),
        (37.7, 'o con toda la familia.'),
        (39.11, 'Hay de todo|y para todos.'),
    ],
}
BANNED = re.compile(r'\b(luxury|exclusiv[oa]s?|exclusividad|de ensueño|residencias?|'
                    r'calle por calle|casa con alma|plusval[ií]a|lujo|vip|[eé]lite|'
                    r'alta gama|mejor zona|la m[aá]s segura)\b', re.I)


def frames(seconds):
    return round(seconds * FPS)


def source(pattern):
    match, = RAW.glob(pattern)
    return match


@lru_cache(None)
def typeface(weight):
    file = FONTS / f'montserrat-latin-{weight}-normal.woff'
    font_data = TTFont(file)
    assert font_data['OS/2'].usWeightClass == weight
    font_data.flavor = None
    stream = io.BytesIO()
    font_data.save(stream)
    assert 'Montserrat' in ImageFont.truetype(io.BytesIO(stream.getvalue()), 48).getname()[0]
    print('Montserrat', weight, file)
    return stream.getvalue()


@lru_cache(None)
def font(size, weight):
    return ImageFont.truetype(io.BytesIO(typeface(weight)), size)


def label(im, words, x, y, size, weight=600, color=INK, width=None):
    assert not BANNED.search(words), words
    assert size >= 36
    face = font(size, weight)
    draw = ImageDraw.Draw(im)
    a, b, c, d = draw.textbbox((0, 0), words, font=face)
    assert c-a <= (width or im.width) and 0 <= x-(c-a)/2 <= (im.width-(c-a)), words
    assert 0 <= y-(d-b)/2 <= im.height-(d-b), words
    draw.text((round(x-(a+c)/2), round(y-(b+d)/2)), words, font=face, fill=color)


def rule(im, y, half):
    x = im.width//2
    ImageDraw.Draw(im).line((x-half, y, x+half, y), fill=RULE, width=2)


def logo(im, name, y, w):
    art = Image.open(BRAND / name).convert('RGBA')
    art = art.resize((w, round(w*art.height/art.width)), Image.Resampling.LANCZOS)
    im.paste(art, ((im.width-w)//2, y-art.height//2), art)


def end_card(size):
    im = Image.new('RGB', size, BONE)
    x = im.width//2
    tall = size == PORTRAIT
    logo(im, 'caty-logo-on-light.png', 473 if tall else 196, 522 if tall else 428)
    label(im, 'Cuarta generación en bienes raíces.', x, 705 if tall else 360, 41, 500)
    rule(im, 800 if tall else 432, 234)
    label(im, 'WhatsApp', x, 900 if tall else 508, 39)
    label(im, '81 8087 2002', x, 1007 if tall else 605, 99, 700)
    label(im, 'cerhard@ametria.mx', x, 1173 if tall else 746, 49, 500)
    label(im, '@catyerhard', x, 1262 if tall else 818, 47)
    logo(im, 'ametria-logo-official.png', 1488 if tall else 955, 310)
    return np.asarray(im)


def slate(voice):
    im = Image.new('RGB', WIDE, BONE)
    label(im, 'VISTA PREVIA' if voice else 'EPISODIO 01', 960, 329, 41)
    rule(im, 408, 160)
    label(im, 'AQUÍ ENTRA TU VOZ EN OFF' if voice else 'MI SAN PEDRO', 960, 535, 92, 700)
    label(im, 'ZONA 1: VALLE ORIENTE' if voice else 'Del oriente a Arboleda', 960, 687, 64)
    return np.asarray(im)


def legal(size):
    # Replace the legacy small map footnote, retaining both providers' credits.
    tall = size == PORTRAIT
    band = Image.new('RGB', (size[0], 1920-846 if tall else 178), INK)
    rule(band, 0, size[0]//2-50)
    byline = 'Caty Erhard · Asesora inmobiliaria certificada'
    label(band, byline, size[0]//2, 43 if tall else 30, 36, 700, BONE)
    lines = (['Las 15 zonas y las 38 calles son una clasificación',
              'propia de Caty Erhard. La división oficial',
              'del municipio comprende 6 sectores (K1–K6).',
              '© Google · © OpenStreetMap'] if tall else
             ['Las 15 zonas y las 38 calles son una clasificación propia de Caty Erhard.',
              'La división oficial del municipio comprende 6 sectores (K1–K6).',
              '© Google · © OpenStreetMap'])
    for i, line in enumerate(lines):
        label(band, line, size[0]//2, (109+50*i) if tall else (72+41*i), 36, 500, BONE)
    return np.asarray(band)


def badge(key):
    text = 'Yo aquí crecí' if key == '04' else 'Uno de mis lugares favoritos'
    size = 60 if key == '04' else 49
    w = round(font(size, 600).getlength(text))+92
    im = Image.new('RGBA', (w, 114))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, w-1, 113), 57, fill=BONE)
    label(im, text, w/2, 57, size)
    return im


def caption(text):
    lines = text.split('|')
    assert len(lines) <= 2 and not BANNED.search(' '.join(lines)), text
    size = next(s for s in range(60, 35, -1)
                if max(font(s, 700).getlength(line) for line in lines) <= 804)
    im = Image.new('RGBA', (936, 180))
    for i, line in enumerate(lines):
        label(im, line, 468, 90 + (i-(len(lines)-1)/2)*72, size, 700, 'white', 810)
    # Two feathered shadows keep counters open over busy, bright backgrounds.
    out = Image.new('RGBA', im.size)
    for radius, opacity in [(12, 0.73), (3, 0.9)]:
        mask = im.getchannel('A').filter(ImageFilter.MaxFilter(7)).filter(
            ImageFilter.GaussianBlur(radius)).point(lambda a: round(a*opacity))
        shadow = Image.new('RGBA', im.size, (8, 15, 28))
        shadow.putalpha(mask)
        out.alpha_composite(shadow, (0, 4))
    out.alpha_composite(im)
    return out


def read_clip(file, start, duration, *, size=WIDE, band=None, window=None, hold=0,
              anchor_y=0.5):
    """Decode by media time. Windows are horizontal centres in a 320px proxy,
    plus vertical zoom. Subpixel interpolation avoids integer crop jitter."""
    print(file.name, start, duration, '+', hold, flush=True)
    width, height = size
    filters = ['fps=30']
    if window:
        # Decode the union of both crop windows. Only the visible part needs RGB.
        left, right, z0, z1 = window
        pad = 616
        x0 = max(0, int(min(left, right)*12-pad)//2*2)
        x1 = min(3840, int(max(left, right)*12+pad)//2*2)
        width, height = x1-x0, 2160
        filters.append(f'crop={width}:2160:{x0}:0')
    if band is None:
        filters.append(f'scale={width}:{height}:flags=bicubic:in_color_matrix=bt709')
    count = frames(duration)
    cmd = FF + ['-ss', str(start), '-threads', '5', '-i', file, '-map', '0:v:0',
                '-vf', ','.join(filters), '-frames:v', str(count), '-pix_fmt', 'rgb24',
                '-f', 'rawvideo', '-']
    with sp.Popen(cmd, stdout=sp.PIPE) as proc:
        for n in range(count):
            data = proc.stdout.read(width*height*3)
            if len(data) != width*height*3:
                raise RuntimeError(f'{file} ended after {n}/{count} frames')
            pic = np.frombuffer(data, np.uint8).reshape(height, width, 3)
            if window:
                u = n / max(count-1, 1)
                ease = u*u*(3-2*u)
                cx = (left+(right-left)*ease)*12-x0
                zoom = (z0+(z1-z0)*ease)*1920/2160
                matrix = np.float64([[zoom, 0, 540-cx*zoom],
                                     [0, zoom, anchor_y*(1920-2160*zoom)]])
                pic = cv2.warpAffine(pic, matrix, PORTRAIT, borderMode=cv2.BORDER_REPLICATE)
            if band is not None:
                pic = pic.copy()
                pic[-len(band):] = band
            yield pic
        if proc.wait():
            raise RuntimeError(file)
    for _ in range(frames(hold)):
        yield pic


def park_insert():
    mat = Image.new('RGB', PORTRAIT, BONE)
    label(mat, 'Parque Mississippi', 540, 436, 70, 700)
    rule(mat, 533, 165)
    ImageDraw.Draw(mat).rectangle((0, 1258, 1080, 1920), fill=INK)
    for pic in read_clip(PARK, 2, 6.6, size=(1080, 608)):
        card = np.array(mat)
        card[650:1258] = pic
        yield card


def park():
    yield from read_clip(PARK, 1, 7.5, window=(161, 166, 1.08, 1))
    yield from read_clip(PARK, 8.5, 5, window=(135, 143, 1.14, 1.03))
    yield from read_clip(PARK, 13.5, 7.5, window=(187, 177, 1.1, 1))
    yield from read_clip(PARK, 21, 4, window=(159, 156, 1.02, 1.08))
    yield from park_insert()
    yield from read_clip(PARK, 8.6, 7.2, window=(195, 211, 1.21, 1.13))
    yield from read_clip(PARK, 15.8, 6, window=(118, 131, 1.08, 1))
    for pic in read_clip(PARK, 21.8, 4, window=(162, 166, 1.19, 1.13)):
        yield pic
    # Hold the last instant of the flight. Ease out from detail to a full-height crop.
    still, = read_clip(PARK, 25.8-1/FPS, 1/FPS, size=(3840, 2160))
    for n in range(150):
        u = n/149
        ease = u*u*(3-2*u)
        s = (1.13-.13*ease)*1920/2160
        matrix = np.float64([[s, 0, 540-(166-6*ease)*12*s], [0, s, 960-1080*s]])
        yield cv2.warpAffine(still, matrix, PORTRAIT, borderMode=cv2.BORDER_REPLICATE)


def arboleda():
    band = legal(PORTRAIT)

    def camera(number, start, duration, window):
        return read_clip(source(f'Videos C*/C00{number}.MP4'), start, duration, window=window)

    def zone(start, duration, hold=0):
        return read_clip(ARBOLEDA, start, duration, size=PORTRAIT, band=band, hold=hold)

    yield from zone(2, 2.5)
    yield from zone(4, .5, 4.5)
    yield from camera(22, 3, 4.7, (164, 125, 1, 1))
    yield from camera(21, .4, 7.8, (149, 166, 1, 1))
    # Follow Caty's turn from the bottom edge, clearing the partial storefront sign.
    yield from read_clip(source('Videos C*/C0018.MP4'), 1.5, 3,
                         window=(205, 146, 1.24, 1.21), anchor_y=1)
    yield from camera(20, 2, 4, (112, 121, 1, 1.03))
    yield from zone(4, .5, 4.8)
    yield from camera(23, 1.5, 6.7, (179, 171, 1.09, 1.03))
    yield from camera(24, 4.5, 1.9, (174, 161, 1.02, 1))


def hold_frame(pic, seconds):
    for _ in range(frames(seconds)):
        yield pic


def episode():
    band = legal(WIDE)
    yield from read_clip(RAW / 'Intro.mp4', 0, 2)
    yield from hold_frame(slate(False), 4)
    yield from read_clip(MAP, 0, 7, band=band)
    yield from read_clip(VALLE, 1.5, 3, band=band)
    yield from hold_frame(slate(True), 5)
    yield from read_clip(TOWERS, .7, 9)
    yield from read_clip(VALLE, 4.5, 8.4, band=band)
    yield from read_clip(PLAZA, 6, 8)
    yield from read_clip(TOWERS, 11, 8)
    yield from read_clip(PLAZA, 29, 6)


def composite(pic, art, y):
    x = (1000-art.width)//2
    area = pic[y:y+art.height, x:x+art.width]
    alpha = np.asarray(art.getchannel('A'), dtype=np.float32)/255
    cv2.blendLinear(area, np.asarray(art.convert('RGB')), 1-alpha, alpha, dst=area)


def programme(key):
    if key == 'ep01':
        yield from episode()
        yield from hold_frame(end_card(WIDE), 5)
        return
    hook = badge(key)
    cues = {frames(start): caption(s) if s else None for start, s in CUES[key]}
    active = None
    for n, pic in enumerate(park() if key == '04' else arboleda()):
        active = cues.get(n, active)
        if active or n < 75:
            pic = pic.copy()
            if n < 75:
                composite(pic, hook, 239 if key == '04' else 1160)
            if active:
                composite(pic, active, 1320)
        yield pic
    yield from hold_frame(end_card(PORTRAIT), 5)


def narration(key, tmp):
    duration = JOBS[key][1]
    out = tmp / 'mix.wav'
    if key == 'ep01':
        # No licensed music or episode VO available. Keep an empty stereo track.
        sp.run(FF + ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
                     '-t', str(duration), out], check=True)
        return out
    inputs = []
    for file, a, b in MIC[key]:
        inputs += ['-ss', str(a), '-t', f'{b-a:.3f}', '-i', source('Audios*/'+file)]
    join = ('[0:a][1:a]acrossfade=d=0.02:c1=qsin:c2=qsin[j];'
            '[j][2:a]acrossfade=d=0.02:c1=qsin:c2=qsin,' if key == '05' else '[0:a]')
    end = duration-5-(len(MIC[key])-1)*.02
    chain = (join+'highpass=f=80,afftdn=nr=7:nf=-45:tn=1,'
             'acompressor=threshold=0.055:ratio=2.2:attack=12:release=180:knee=3,'
             f'afade=t=in:d=0.02,afade=t=out:st={end-.06:.3f}:d=0.06,'
             'pan=stereo|c0=c0|c1=c0,loudnorm=I=-14:TP=-1.5:LRA=9')
    stats = sp.run(['ffmpeg', '-hide_banner', *inputs, '-filter_complex',
                    chain+':print_format=json', '-f', 'null', '-'],
                   check=True, capture_output=True, text=True).stderr
    values = json.loads(stats[stats.rindex('{'):stats.rindex('}')+1])
    for param in ['i', 'lra', 'tp', 'thresh']:
        chain += f":measured_{param}={values['input_'+param]}"
    # Rebase the crossfade timestamps and fill the silent tail by exact sample count.
    chain += (f":offset={values['target_offset']}:linear=true,aresample=48000,"
              "alimiter=limit=0.805:level=false:latency=true,asetpts=N/SR/TB,"
              f"apad,atrim=end_sample={round(duration*48000)}")
    sp.run(FF + inputs + ['-filter_complex', chain, '-c:a', 'pcm_s24le', out], check=True)
    return out


def encode(key, dest, tmp):
    w, h = WIDE if key == 'ep01' else PORTRAIT
    wav = narration(key, tmp)
    cmd = FF + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '30',
                '-i', '-', '-i', wav, '-map', '0:v', '-map', '1:a',
                '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
                '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1',
                '-preset', 'veryfast', '-crf', '16', '-maxrate', '30M', '-bufsize', '40M',
                '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709',
                '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k',
                '-movflags', '+faststart', dest]
    with sp.Popen(cmd, stdin=sp.PIPE) as proc:
        for count, pic in enumerate(programme(key), 1):
            assert pic.shape == (h, w, 3)
            proc.stdin.write(pic)
        proc.stdin.close()
        if proc.wait() or count != frames(JOBS[key][1]):
            raise RuntimeError(f'Encoding {key} failed at frame {count}')


def verify(key, path):
    name, duration, times = JOBS[key]
    meta = json.loads(sp.check_output(['ffprobe', '-v', 'error', '-show_streams',
                                       '-show_format', '-of', 'json', path]))
    v, a = meta['streams']
    assert (v['width'], v['height']) == (WIDE if key == 'ep01' else PORTRAIT)
    assert (v['codec_name'], v['profile'], v['pix_fmt']) == ('h264', 'High', 'yuv420p')
    assert (a['codec_name'], a['sample_rate'], a['channels']) == ('aac', '48000', 2)
    assert v['r_frame_rate'] == v['avg_frame_rate'] == '30/1'
    assert int(v['nb_frames']) == frames(duration)
    assert all(abs(float(s['duration'])-duration) < .001 for s in (v, a, meta['format']))
    with path.open('rb') as stream:
        head = stream.read(1024*1024)
        assert 0 < head.find(b'moov') < head.find(b'mdat')
    stats = sp.run(['ffmpeg', '-hide_banner', '-i', path, '-vn', '-af',
                    'loudnorm=I=-14:TP=-1.5:LRA=9:print_format=json', '-f', 'null', '-'],
                   capture_output=True, text=True, check=True).stderr
    measured = json.loads(stats[stats.rindex('{'):stats.rindex('}')+1])
    print(name, path.stat().st_size, 'bytes', duration, 's', v['nb_frames'], 'frames',
          v['width'], v['height'], v['avg_frame_rate'], 'H.264 High +faststart',
          'AAC', a['bit_rate'], measured['input_i'], 'LUFS', measured['input_tp'], 'dBTP')
    if key != 'ep01':
        assert abs(float(measured['input_i'])+14) < .4
        assert float(measured['input_tp']) <= -1.5
    folder = OUT / 'previews'
    folder.mkdir(exist_ok=True)
    for i, time in enumerate(times, 1):
        prefix = 'ep01-preview' if key == 'ep01' else 'short-'+key
        sp.run(FF + ['-ss', str(time), '-i', path, '-frames:v', '1', '-q:v', '1',
                     '-vf', 'scale=in_color_matrix=bt709:out_color_matrix=bt601',
                     folder / f'{prefix}-f{i}.jpg'], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', choices=JOBS)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    cv2.setNumThreads(3)
    if not args.verify:
        for weight in (500, 600, 700):
            typeface(weight)
    for key in ([args.only] if args.only else JOBS):
        final = OUT / (JOBS[key][0]+'.mp4')
        if args.verify:
            verify(key, final)
            continue
        # Keep the intermediate WAV outside Git and atomically replace only a
        # validated MP4, including when the archive lives on a different volume.
        with tempfile.TemporaryDirectory() as folder:
            with tempfile.NamedTemporaryFile(dir=OUT, suffix='.mp4', delete=False) as f:
                path = Path(f.name)
            try:
                encode(key, path, Path(folder))
                verify(key, path)
                path.replace(final)
            finally:
                path.unlink(missing_ok=True)


if __name__ == '__main__':
    main()
