import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../deliverables/para-caty/videos/', import.meta.url));
const previews = join(out, 'previews');
await mkdir(previews, { recursive: true });
const { zones } = JSON.parse(
  await readFile(new URL('../../data/san-pedro-map-data.json', import.meta.url), 'utf8'),
);
function zoneClip(name, id) {
  const zone = zones.find((z) => z.zone === id);
  const classic = process.argv.includes('--classic');
  const count = (classic && zone.scriptAvenueOrder.length) || zone.streetNumbers.length;
  const start = classic ? 135 : 150 + 48 * count;
  const step = classic ? 84 : 72;
  return [
    name,
    start + step * count,
    Array.from({ length: count }, (_, i) => (start + step * i + 60) / 30),
  ];
}
const clips = [
  ['00-mapa-15-zonas', 300, [8.5]],
  zoneClip('01-zona-01-valle-oriente', 1),
  zoneClip('02-zona-02-campestre', 2),
  zoneClip('03-zona-03-arboleda-vereda-alta', 3),
  ['99-pantalla-final', 180, [4]],
];
for (const [clip, frames, samples] of clips) {
  for (const format of clip.startsWith('00') ? ['16x9'] : ['16x9', '9x16']) {
    const stem = clip + '-' + format;
    const file = join(out, stem + '.mp4');
    const [width, height] = format === '16x9' ? [1920, 1080] : [1080, 1920];
    const {
      streams: [stream],
    } = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-count_frames',
          '-show_entries',
          'stream=codec_name,pix_fmt,width,height,avg_frame_rate,r_frame_rate,nb_read_frames,duration',
          '-of',
          'json',
          file,
        ],
        { encoding: 'utf8' },
      ),
    );
    assert.deepEqual(
      stream,
      {
        codec_name: 'h264',
        pix_fmt: 'yuv420p',
        width,
        height,
        r_frame_rate: '30/1',
        avg_frame_rate: '30/1',
        nb_read_frames: String(frames),
        duration: (frames / 30).toFixed(6),
      },
      stem,
    );
    for (const [i, time] of samples.entries()) {
      const suffix = samples.length > 1 ? '-calle-0' + (i + 1) : '';
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-xerror',
        '-y',
        '-ss',
        String(time),
        '-i',
        file,
        '-frames:v',
        '1',
        join(previews, stem + suffix + '.png'),
      ]);
    }
    console.log(stem, width + 'x' + height, frames, frames / 30 + 's', (await stat(file)).size);
  }
}
