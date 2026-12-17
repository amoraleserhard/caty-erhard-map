// Node 22+, local Brave. No remote requests or interactive browser profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'deliverables/para-caty/mapa-maestro-san-pedro-caty-erhard');
const { meta, zones, streets } = JSON.parse(
  readFileSync(join(root, 'data/san-pedro-map-data.json'), 'utf8'),
);
assert.deepEqual(meta.aerialSizePx, [3840, 2160]);
for (const [items, key, count] of [
  [zones, 'zone', 15],
  [streets, 'number', 38],
]) {
  assert.deepEqual(
    items.map((item) => item[key]),
    Array.from({ length: count }, (_, i) => i + 1),
  );
}
const ink = '#1F2A44',
  paper = '#F7F3EC',
  gold = '#A88B5C';
const asset = (path) => readFileSync(join(root, 'video', path)).toString('base64');
const fonts = [500, 600, 700]
  .map(
    (weight) =>
      `@font-face{font-family:Montserrat;font-weight:${weight};src:url(data:font/woff2;base64,${asset('node_modules/@fontsource/montserrat/files/montserrat-latin-' + weight + '-normal.woff2')}) format('woff2')}`,
  )
  .join('');
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const line = (p) => 'M' + p.map((a) => a.join(',')).join(' ');
const contours = zones.map((z) => line(z.polygonAerialPx) + 'Z').join('');
const roads = streets
  .map(
    (s) =>
      `<path d="${s.pathsAerialPx.map(line).join('')}" ${s.osmMatched ? '' : 'stroke-dasharray="13 12"'}/>`,
  )
  .join('');

// Typeset in plate coordinates. Callout anchors fan into the mountains so
// that the dense street network in the middle stays unobstructed.
const callouts = [
  [3120, 765, 386],
  [3108, 1896, 477, 2, 4],
  [2356, 1615, 352, 1],
  [2010, 2022, 490, 2],
  [1750, 1850, 400, 1],
  [2605, 258, 480, 3, 5],
  [1794, 268, 337, 2],
  [1450, 1540, 419, 1],
  [928, 1750, 354, 1],
  [867, 1179, 340, 1],
  [954, 1432, 350, 2],
  [1430, 140, 360, 1],
  [595, 953, 386, 2],
  [647, 381, 480],
  [270, 1245, 405, 2],
];
const leaders = [],
  labels = [];
for (const { zone, name, centerAerialPx } of zones) {
  // Keep the eastern leader away from the Diego Rivera shield.
  const [cx, cy] = zone === 1 ? [2954, 1013] : centerAerialPx;
  const [x, y, width, ...breaks] = callouts[zone - 1];
  const words = name.split(' ');
  const lines = [0, ...breaks].map((start, i) =>
    words
      .slice(start, breaks[i])
      .join(' ')
      .replace(/ [-\/]$/, ''),
  );
  const h = lines.length * 45 + 34;
  leaders.push(
    `<path d="M${x} ${y} L${cx} ${cy}"/><circle cx="${cx}" cy="${cy}" r="8" fill="${paper}"/>`,
  );
  labels.push(`<g class="label" transform="translate(${x} ${y})">
    <rect x="${-width / 2}" y="${-h / 2}" width="${width}" height="${h}" rx="22" fill="${ink}" fill-opacity=".98" stroke="${paper}" stroke-width="2"/>
    <circle cx="${46 - width / 2}" r="30" fill="${paper}"/>
    <text x="${46 - width / 2}" y="13" font-size="37" font-weight="700" fill="${ink}">${zone}</text>
    <text class="name" font-size="39" font-weight="600" letter-spacing="-1.1" fill="${paper}">${lines.map((l, i) => `<tspan x="39" y="${13 + 45 * (i - (lines.length - 1) / 2)}">${escape(l)}</tspan>`).join('')}</text>
    </g>`);
}
// Snap every shield to an actual vertex of its own road. These targets
// choose which part of a long road can carry a marker at this print scale.
const targets = [
  [3235, 1280],
  [3040, 1220],
  [2734, 1182],
  [1858, 1010],
  [2854, 1704],
  [2706, 1834],
  [2760, 1570],
  [2557, 1525],
  [648, 837],
  [2415, 1210],
  [2270, 1435],
  [2105, 1778],
  [2335, 808],
  [2030, 1340],
  [1905, 1270],
  [2210, 710],
  [2065, 499],
  [2110, 907],
  [1721, 728],
  [1755, 1240],
  [1527, 691],
  [1335, 912],
  [1194, 858],
  [1210, 670],
  [1375, 610],
  [1600, 775],
  [2294, 481],
  [1091, 667],
  [1517, 494],
  [1598, 1056],
  [1550, 959],
  [2845, 1017],
  [1950, 1590],
  [2945, 1130],
  [792, 655],
  [312, 850],
  [516, 500],
  [713, 208],
];
const shields = streets.map(({ number, pathsAerialPx, osmMatched }) => {
  const [tx, ty] = targets[number - 1];
  const dist = ([x, y]) => Math.hypot(tx - x, ty - y);
  const [x, y] = pathsAerialPx.flat().reduce((a, b) => (dist(a) < dist(b) ? a : b));
  return `<g class="marker" transform="translate(${x} ${y})"><rect x="-30" y="-26" width="60" height="52" rx="11" fill="${paper}" stroke="${ink}" stroke-width="4" ${osmMatched ? '' : 'stroke-dasharray="9 5"'}/><text font-weight="700" font-size="35" y="12" fill="${ink}">${number}</text></g>`;
});
const avenues = [
  [38, 1014, 242, 13],
  [27, 700, 617, -10],
  [9, 900, 769, 6],
  [4, 2518, 921, -3],
  [1, 3110, 1125, 35],
  [11, 1812, 1421, 15],
  [10, 2496, 1182, -90],
  [13, 2205, 1127, -74],
]
  .map(
    ([n, x, y, a]) =>
      `<text class="artery" transform="translate(${x} ${y}) rotate(${a})" font-size="32" font-weight="600" fill="${paper}" stroke="${ink}" stroke-width="10" paint-order="stroke" stroke-linejoin="round">${escape(streets[n - 1].name)}</text>`,
  )
  .join('');
const directory = (items) =>
  items
    .map(
      (s) =>
        `<div class="entry"><b>${s.zone || s.number}</b><span>${escape(s.name)}${s.osmMatched === false ? ' *' : ''}</span></div>`,
    )
    .join('');
const html = `<!doctype html><html lang="es-MX"><meta charset="utf-8"><style>
${fonts}
*{box-sizing:border-box;margin:0}
@page{size:16in 9in;margin:0}
@media print{body{zoom:.4;print-color-adjust:exact;-webkit-print-color-adjust:exact}}
body{font:500 32px Montserrat;background:${paper};color:${ink};width:3840px;height:2160px;overflow:hidden}
header,footer,.key,.entry,h2{display:flex;align-items:center}
header{height:192px;padding:0 60px;gap:40px;border-bottom:1.5px solid ${gold}}
.seal{display:grid;place-items:center;flex:none;border:2px solid ${gold};border-radius:50%;width:122px;height:122px;font:500 55px Montserrat;letter-spacing:-3px;color:${gold}}
h1{font-size:56px;letter-spacing:-1.4px;font-weight:600}
header aside{margin-left:auto;text-align:right;font-size:33px;line-height:1.35}
strong{font-weight:600}
main{display:grid;grid-template-columns:2768px 1fr;height:1840px}
figure{background:${ink};color:${paper}}
svg{display:block;text-anchor:middle}
.key{height:112px;justify-content:space-evenly;font-size:31px}
.key span{display:flex;align-items:center;gap:19px}
.key i{width:76px;border-top:5px solid ${paper}}
.key .dash{border-top-style:dashed}
section{padding:18px 43px 0}
h2{font-weight:600;letter-spacing:-1px;font-size:44px;height:80px;border-bottom:1.5px solid ${gold};margin-bottom:10px;gap:30px}
h2 small{font-weight:500;font-size:28px;letter-spacing:0;margin-left:auto}
.entry{gap:16px;font-size:31px;line-height:1.14;letter-spacing:-.8px;color:#2E2A27}
b{display:grid;place-items:center;width:40px;height:40px;flex:none;font-size:26px;background:${ink};color:${paper};border-radius:50%}
.zones .entry{height:44px}
.zones{margin-bottom:10px}
.columns{display:grid;grid-template-columns:1fr 1fr;gap:32px}
.columns>div{display:flex;flex-direction:column;justify-content:space-between;height:954px}
.columns b{background:#E6D9C6;color:${ink};border-radius:7px}
.columns .entry{font-size:29px;gap:13px;letter-spacing:-.7px}
footer{border-top:1.5px solid ${gold};height:128px;flex-direction:column;justify-content:center;gap:6px;text-align:center}
footer .sig{font-size:32px;letter-spacing:-.4px;color:${ink}}
footer .note{font-size:17px;font-weight:400;opacity:.68;letter-spacing:0;color:#2E2A27}
</style>
<header><div class="seal">CE</div><h1>MAPA MAESTRO · LAS 15 ZONAS Y 38 CALLES PRINCIPALES DE SAN PEDRO GARZA GARCÍA</h1>
<aside><strong>Caty Erhard</strong> · Asesora inmobiliaria certificada</aside></header>
<main><figure>
<svg width="2768" height="1728" viewBox="0 0 3460 2160">
<image width="3840" height="2160" href="data:image/jpeg;base64,${asset('public/san-pedro-aerial-4k.jpg')}"/>
<path d="M0 0H3460V2160H0Z${contours}" fill-rule="evenodd" fill="${ink}" opacity=".54"/>
<g fill="none" stroke-linejoin="round" stroke-linecap="round">
<path d="${contours}" stroke="${ink}" stroke-width="10" opacity=".72"/>
<path d="${contours}" stroke="${paper}" stroke-width="5"/>
<path d="${contours}" stroke="${gold}" stroke-width="2"/>
<g stroke="${ink}" stroke-width="10" opacity=".85">${roads}</g>
<g stroke="${paper}" stroke-width="4.5">${roads}</g>
<g stroke="${ink}" stroke-width="7">${leaders.join('')}</g>
<g stroke="${paper}" stroke-width="2.5">${leaders.join('')}</g>
</g>
${avenues}${shields.join('')}${labels.join('')}
<g transform="translate(1730 1080) rotate(-14)" pointer-events="none">
<text y="0" fill="${paper}" opacity=".25" font-size="168" font-weight="600" letter-spacing="28" stroke="${ink}" stroke-width="6" paint-order="stroke">CATY ERHARD</text>
<text y="74" fill="${paper}" opacity=".21" font-size="48" font-weight="500" letter-spacing="14" stroke="${ink}" stroke-width="3.5" paint-order="stroke">SAN PEDRO GARZA GARCÍA · @CATYERHARD</text>
</g>
<g transform="translate(158 160)"><circle r="83" fill="${ink}" stroke="${paper}" stroke-width="2"/>
<text y="-25" fill="${paper}" font-size="37" font-weight="600">N</text>
<path d="M0 -10L-30 54L0 34L30 54Z" fill="${paper}"/><path d="M0 -10V34L30 54Z" fill="#E6D9C6"/></g>
</svg>
<div class="key"><span><i></i>Avenida principal</span><span><i class="dash"></i>* Trazo aproximado</span><span>Datos viales © OpenStreetMap</span></div></figure>
<section><h2>Las 15 zonas <small>Oriente → Poniente</small></h2>
<div class="zones">${directory(zones)}</div>
<h2>Las 38 avenidas principales</h2>
<div class="columns"><div>${directory(streets.slice(0, 19))}</div><div>${directory(streets.slice(19))}</div></div></section></main>
<footer><div class="sig"><strong>${meta.credit}</strong> · Clasificación de 15 zonas y 38 calles</div><div class="note">Representación propia creada por Caty Erhard para facilitar tu búsqueda (división oficial municipal: 6 sectores) · Imágenes satelitales © Google</div></footer></html>`;
async function printMap(dir) {
  const browser = spawn(
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      '--remote-debugging-pipe',
      '--user-data-dir=' + join(dir, 'profile'),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const pending = new Map();
  const closed = new Promise((resolve) => browser.once('exit', resolve));
  let id = 0,
    buffer = '';
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message);
      const job = pending.get(id);
      if (!job) continue;
      if (error) job.reject(new Error(error.message));
      else job.resolve(result);
      pending.delete(id);
    }
  });
  const timer = setTimeout(() => browser.kill('SIGKILL'), 45000);
  closed.then(() => {
    for (const job of pending.values()) job.reject(new Error('Brave stopped before printing'));
  });
  try {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => call(method, params, sessionId);
    const { frameTree } = await page('Page.getFrameTree');
    await page('Emulation.setDeviceMetricsOverride', {
      width: 3840,
      height: 2160,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    const { result, exceptionDetails } = await page('Runtime.evaluate', {
      expression: `(async()=>{
      await Promise.all([...document.fonts].map(f=>f.load()));
      const img=new Image();img.src=document.querySelector('image').href.baseVal;await img.decode();
      const nodes=sel=>[...document.querySelectorAll(sel)];
      const items=nodes('.marker,.label,.artery');
      const warnings=[];
      items.forEach((el,i)=>{
        // Use the four rotated corners, not an axis-aligned envelope,
        // when testing slanted avenue lettering.
        function corners(node) {
          const {x,y,width:w,height:h}=node.getBBox(),m=node.getScreenCTM();
          return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));
        }
        const a=corners(el);
        for(const other of items.slice(0,i)){
          const b=corners(other);
          const separate=poly=>poly.some((p,j)=>{
            const q=poly[(j+1)%4], project=v=>v.x*(q.y-p.y)-v.y*(q.x-p.x);
            const u=a.map(project),v=b.map(project);
            return Math.max(...u)<Math.min(...v)||Math.max(...v)<Math.min(...u);
          });
          if(!separate(a)&&!separate(b))warnings.push([el.textContent.trim(),other.textContent.trim()]);
        }
      });
      for(const e of nodes('.name')) {
        const group=e.parentNode.getBBox(),text=e.getBBox();
        if(text.width>group.width-94)warnings.push([e.textContent,text.width,group.width]);
      }
      return {warnings,entries:nodes('.entry').length,labels:nodes('.label').length,markers:nodes('.marker').length,
      bottom:document.querySelector('section').getBoundingClientRect().bottom,
      footer:document.querySelector('footer').scrollWidth,body:document.body.scrollHeight};
    })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    assert(!exceptionDetails, JSON.stringify(exceptionDetails));
    const { warnings, entries, labels, markers, bottom, footer, body } = result.value;
    assert.deepEqual(warnings, [], 'Revisar rótulos: ' + JSON.stringify(warnings));
    assert.deepEqual(
      { entries, labels, markers, bottom, footer, body },
      { entries: 53, labels: 15, markers: 38, bottom: 2032, footer: 3840, body: 2160 },
    );
    console.log(result.value);
    const shot = await page('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const png = Buffer.from(shot.data, 'base64');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3840, 2160]);
    const { data } = await page('Page.printToPDF', {
      printBackground: true,
      displayHeaderFooter: false,
      preferCSSPageSize: true,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
    });
    writeFileSync(out + '.png', png);
    writeFileSync(out + '.pdf', Buffer.from(data, 'base64'));
  } finally {
    browser.kill();
    await closed;
    clearTimeout(timer);
  }
}
const dir = mkdtempSync(join(tmpdir(), 'caty-map-'));
try {
  await printMap(dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
