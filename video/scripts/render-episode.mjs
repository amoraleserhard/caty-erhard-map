import { bundle } from '@remotion/bundler';
import { openBrowser, renderMedia, selectComposition } from '@remotion/renderer';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(root, '../deliverables/para-caty/videos');
const { zones } = JSON.parse(
  await readFile(resolve(root, '../data/san-pedro-map-data.json'), 'utf8'),
);
const { values } = parseArgs({
  options: {
    episode: { type: 'string' },
    zone: { type: 'string' },
    'all-zones': { type: 'boolean' },
    'talking-head': { type: 'string' },
    'talking-head-preview': { type: 'boolean' },
    reveal: { type: 'string', default: 'deck' },
    format: { type: 'string' },
  },
});
const episode = Number(values.episode);
const single = values.zone !== undefined;
const all = values['all-zones'];
const source = values['talking-head'];
const preview = values['talking-head-preview'];
const camera = Boolean(source || preview);
const local = source && !/^https?:\/\//i.test(source) ? resolve(source) : undefined;
const talkingHeadSrc = local ? 'caty-toma' + extname(local) : source;
const selected = zones.filter(
  (z) => all || (single ? z.zone === Number(values.zone) : z.episode === episode),
);
if (
  !selected.length ||
  [single, values.episode !== undefined, all].filter(Boolean).length !== 1 ||
  !['deck', 'classic'].includes(values.reveal) ||
  (source !== undefined && (!source || preview)) ||
  (values.format !== undefined && !['16x9', '9x16'].includes(values.format))
) {
  throw new Error(
    'Uso: node video/scripts/render-episode.mjs (--episode N | --zone N | --all-zones) [--format 16x9|9x16] [--reveal deck|classic] [--talking-head ruta | --talking-head-preview]',
  );
}
const formats = values.format ? [values.format] : ['16x9', '9x16'];
const jobs = [];
if (!single && !all && formats.includes('16x9')) {
  jobs.push(['Overview15Zones-16x9', { episode }, '00-mapa-15-zonas-16x9']);
}
for (const { zone, shortName } of selected) {
  const number = String(zone).padStart(2, '0');
  const slug = shortName
    .split(' / Ant. Camino')[0]
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+$/, '');
  for (const format of formats) {
    jobs.push([
      (camera ? 'TalkingHeadZone-' : 'ZoneReveal-') + format,
      { zoneId: zone, revealStyle: values.reveal, ...(source ? { talkingHeadSrc } : {}) },
      `${number}-zona-${number}-${slug}${preview ? '-guia' : source ? '-camara' : ''}-${format}`,
    ]);
  }
}
if (!single && !all)
  for (const format of formats) {
    jobs.push(['EndCard-' + format, {}, '99-pantalla-final-' + format]);
  }

const shell = join(
  homedir(),
  'Library/Caches/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-mac-arm64/chrome-headless-shell',
);
const browserExecutable =
  process.env.REMOTION_BROWSER_EXECUTABLE || (existsSync(shell) ? shell : undefined);
process.chdir(root);
await mkdir(out, { recursive: true });
const serveUrl = await bundle({
  entryPoint: join(root, 'src/index.ts'),
  publicDir: join(root, 'public'),
});
try {
  if (local) await copyFile(local, join(serveUrl, 'public', talkingHeadSrc));
  const puppeteerInstance = await openBrowser('chrome', { browserExecutable });
  try {
    for (const [id, inputProps, name] of jobs) {
      const options = { serveUrl, puppeteerInstance, inputProps, browserExecutable };
      const composition = await selectComposition({ ...options, id });
      const outputLocation = join(out, `.${name}.${process.pid}.mp4`);
      console.time(name);
      try {
        await renderMedia({
          ...options,
          composition,
          outputLocation,
          codec: 'h264',
          pixelFormat: 'yuv420p',
          crf: 16,
          imageFormat: 'png',
          muted: !source || !id.startsWith('TalkingHeadZone-'),
          concurrency: 5,
        });
        await rename(outputLocation, join(out, name + '.mp4'));
      } finally {
        await rm(outputLocation, { force: true });
      }
      console.timeEnd(name);
    }
  } finally {
    await puppeteerInstance.close({ silent: true });
  }
} finally {
  await rm(serveUrl, { recursive: true, force: true });
}
