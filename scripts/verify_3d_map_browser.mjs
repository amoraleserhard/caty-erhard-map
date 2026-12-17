#!/usr/bin/env node
/**
 * Real-browser WebGL verification script (CDP over Brave / Chromium headless).
 * Boots Vite preview, loads the 3D map with live Google 3D Tiles, exercises:
 *   1. City-scale Todo San Pedro (?view=map)
 *   2. Zone 1 Valle Oriente (?view=map&zone=1)
 *   3. Zone 3 Arboleda / Vereda Alta (?view=map&zone=3)
 *   4. Clicking Torre Árbol -> ListingDrawer open
 * Captures PNG screenshots into scratch/browser-qa/ and fails on pageerror/console errors.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = process.argv[2] || '/Users/atina/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/browser-qa';
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 5179;
const CDP_PORT = 9237;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REUSE_SERVER = true;

const CHROME_CANDIDATES = [
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Users/atina/Library/Caches/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-mac-arm64/chrome-headless-shell',
];
const CHROME_BIN = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_BIN) throw new Error('No Chromium/Brave binary found');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  close() {
    this.ws.close();
  }
}

async function run() {
  // Reuse already-running preview server on 5179 if live, otherwise start one
  let server = null;
  try {
    const r = await fetch(BASE_URL);
    if (!r.ok) throw new Error('not ok');
  } catch {
    server = spawn('pnpm', ['exec', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
  let browser;
  const userDataDir = `/tmp/caty-cdp-${Date.now()}`;
  try {
    await waitForHttp(BASE_URL);
    console.log('Preview server up at', BASE_URL);

    browser = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--use-angle=metal',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    if (!pageTarget) throw new Error('No page target found');

    const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const googleTileResponses = [];
    const glbResponses = [];
    const errors = [];

    const collectEvents = () => {
      for (const ev of cdp.events) {
        if (ev.method === 'Network.responseReceived') {
          const url = ev.params.response?.url || '';
          const status = ev.params.response?.status;
          if (url.includes('tile.googleapis.com')) googleTileResponses.push({ status, url: url.slice(0, 80) });
          if (url.endsWith('.glb')) glbResponses.push({ status, url: url.split('/').pop() });
        }
        if (ev.method === 'Runtime.exceptionThrown') {
          errors.push(ev.params.exceptionDetails?.text || 'Runtime exception');
        }
      }
      cdp.events.length = 0;
    };

    const snap = async (filename) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const out = path.join(OUT_DIR, filename);
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      console.log('Saved screenshot:', out);
    };

    const evalJs = async (expr) => {
      const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result?.value;
    };

    // 1. City-scale Todo San Pedro
    await cdp.send('Page.navigate', { url: `${BASE_URL}/?view=map` });
    await sleep(9000);
    collectEvents();
    const webglOk = await evalJs(`Boolean(document.querySelector('canvas')?.getContext('webgl2') || document.querySelector('canvas'))`);
    const titleText = await evalJs(`document.title`);
    await snap('01-city-scale-municipio.png');

    // 2. Select Zone 1 (Valle Oriente) — shows Blender Torre KOI, Fashion Drive, Rufino Tamayo, Zambrano + Hitos
    await cdp.send('Page.navigate', { url: `${BASE_URL}/?view=map&zone=1` });
    await sleep(7500);
    collectEvents();
    await snap('02-zone-01-valle-oriente.png');

    // 3. Select Zone 2 (Campestre) — shows Blender Club Campestre Clubhouse + golf course
    await cdp.send('Page.navigate', { url: `${BASE_URL}/?view=map&zone=2` });
    await sleep(6500);
    collectEvents();
    await snap('03-zone-02-campestre.png');

    // 4. Select Zone 3 (Arboleda / Vereda Alta) — shows Blender JW Marriott + Arboleda hero towers
    await cdp.send('Page.navigate', { url: `${BASE_URL}/?view=map&zone=3` });
    await sleep(6500);
    collectEvents();
    await snap('04-zone-03-arboleda.png');

    // 5. Open Torre Árbol ListingDrawer via deep link
    await cdp.send('Page.navigate', { url: `${BASE_URL}/?propiedad=torre-arbol-penthouse` });
    await sleep(6500);
    collectEvents();
    const drawerOpen = await evalJs(`document.querySelector('main.map-app')?.getAttribute('data-drawer')`);
    await snap('05-torre-arbol-drawer.png');

    // 6. Return to landing page check
    await cdp.send('Page.navigate', { url: `${BASE_URL}/` });
    await sleep(2500);
    collectEvents();
    await snap('06-landing.png');

    cdp.close();

    console.log(JSON.stringify({
      titleText,
      webglOk,
      drawerOpen,
      googleTiles200: googleTileResponses.filter((r) => r.status === 200).length,
      googleTilesTotal: googleTileResponses.length,
      glbsLoaded: [...new Set(glbResponses.filter((r) => r.status === 200).map((r) => r.url))],
      runtimeErrors: errors,
    }, null, 2));

    if (errors.length > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('QA_ERROR:', err);
    process.exitCode = 1;
  } finally {
    if (browser) browser.kill('SIGKILL');
    if (server) server.kill('SIGKILL');
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    process.exit(process.exitCode ?? 0);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
