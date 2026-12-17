#!/usr/bin/env node
/**
 * Automated Google Flow batch interior walkthrough generator (Mac Mini Brave).
 * Uses the signed-in Brave profile on Mac Mini to generate 3 architectural
 * steadicam shots per listing, download the resulting 1080p MP4 clips, and
 * stitch them via scripts/stitch_walkthrough.py.
 *
 * Usage:
 *   node scripts/flow_batch_walkthroughs.mjs                 # all 8 remaining tower listings
 *   node scripts/flow_batch_walkthroughs.mjs torre-dana-caty # single listing
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/atina/.npm/_npx/9833c18b2d85bc59/node_modules/playwright');

const ROOT = '/Users/atina/dev/caty-erhard-map';
const BRAVE_PROFILE = '/Users/atina/Library/Application Support/BraveSoftware/Brave-Browser';
const BRAVE_EXE = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const TMP_FRAMES = '/tmp/flow_frames';

const ALL_JOBS = [
  {
    id: 'torre-dana-caty',
    existingProjectUrl: 'https://flow.google.com/project/b9a54194-34dc-44dc-a28a-ab6a8f51c918',
    shots: [
      {
        src: 'public/assets/listings/torre-dana-caty/01.webp',
        prompt: 'Ultra-smooth architectural steadicam slow forward glide across this luxury apartment living room toward the floor-to-ceiling balcony doors overlooking San Pedro Garza García towers. Strictly preserve exact gray sofa, framed wall art, curtains, marble tile floor, and balcony railing. Zero morphing, zero added furniture, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-dana-caty/03.webp',
        prompt: 'Silky architectural gimbal lateral pan gliding smoothly across this modern luxury residence interior and kitchen with stone countertops and crisp recessed lighting. Strictly preserve exact walls, cabinetry, lighting fixtures, and floor reflections. Zero warping, zero invented objects, zero people, 24mm architectural digest cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-dana-caty/05.webp',
        prompt: 'Slow graceful architectural steadicam push-in across this sunlit luxury primary bedroom suite toward the large glass window with soft natural daylight. Strictly preserve exact bed, wall paneling, curtains, and flooring geometry. Zero morphing, zero people, crisp photorealistic real estate cinema.',
      },
    ],
  },
  {
    id: 'torre-dana-47',
    shots: [
      {
        src: 'public/assets/listings/torre-dana-47/01.webp',
        prompt: 'Ultra-smooth architectural steadicam glide forward through this bright modern turnkey apartment interior with warm contemporary finishes. Strictly preserve exact furniture, walls, windows, and lighting. Zero geometry warping, zero added objects, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-dana-47/03.webp',
        prompt: 'Silky architectural gimbal lateral pan across this contemporary apartment kitchen and dining area with sleek cabinetry and clean countertops. Strictly preserve exact cabinets, appliances, walls, and reflections. Zero morphing, zero people, crisp photorealistic real estate film.',
      },
      {
        src: 'public/assets/listings/torre-dana-47/05.webp',
        prompt: 'Slow smooth architectural steadicam push-in across this tranquil high-floor bedroom toward the sunlit window overlooking the mountains. Strictly preserve exact bed, walls, curtains, and floor reflections. Zero warping, zero people, 24mm cinema lens.',
      },
    ],
  },
  {
    id: 'torre-la-nube-venta',
    shots: [
      {
        src: 'public/assets/listings/torre-la-nube-venta/01.webp',
        prompt: 'Ultra-smooth architectural steadicam forward glide along this spacious private stone garden terrace surrounded by lush trees and modern Arboleda towers in San Pedro Garza García. Subtle gentle breeze in the leaves, strictly preserve exact curved facade, stone low wall, black planters, and skyline towers. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-la-nube-venta/03.webp',
        prompt: 'Silky architectural gimbal pan gliding slowly across this expansive luxury residence living gallery with floor-to-ceiling glass walls and natural daylight. Strictly preserve exact walls, flooring, ceiling lighting, and exterior views. Zero warping, zero invented furniture, zero people, photorealistic real estate film.',
      },
      {
        src: 'public/assets/listings/torre-la-nube-venta/05.webp',
        prompt: 'Slow graceful architectural steadicam dolly through this refined residential interior with warm stone, wood accents, and crisp architectural lines. Strictly preserve exact geometry, cabinetry, and daylight reflections. Zero morphing, zero people, 24mm tilt-shift cinema lens.',
      },
    ],
  },
  {
    id: 'torre-la-nube-renta',
    shots: [
      {
        src: 'public/assets/listings/torre-la-nube-renta/01.webp',
        prompt: 'Ultra-smooth architectural steadicam glide forward through this sunlit 18th-floor luxury apartment social area opening toward the private terrace. Strictly preserve exact walls, flooring, glass doors, and natural daylight. Zero geometry warping, zero added objects, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-la-nube-renta/03.webp',
        prompt: 'Silky architectural gimbal lateral glide across this modern luxury kitchen and dining space with clean architectural cabinetry and warm lighting. Strictly preserve exact counters, walls, lighting, and reflections. Zero morphing, zero people, photorealistic real estate cinema.',
      },
      {
        src: 'public/assets/listings/torre-la-nube-renta/05.webp',
        prompt: 'Slow steady architectural steadicam push-in across this contemporary residence bedroom suite with bright natural window light. Strictly preserve exact geometry, finishes, and vertical lines. Zero warping, zero people, 24mm architectural cinema lens.',
      },
    ],
  },
  {
    id: 'torre-dahlia-residence',
    shots: [
      {
        src: 'public/assets/listings/torre-dahlia/01.jpg',
        prompt: 'Ultra-smooth architectural steadicam glide across this designer-furnished luxury living room with backlit wood shelving, leather seating, and warm architectural cove lighting. Strictly preserve exact bookshelf items, sofas, marble coffee table, and ceiling lighting. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/torre-dahlia/03.jpg',
        prompt: 'Silky architectural gimbal lateral pan through this refined turnkey dining and social space with warm wood paneling and bespoke finishes. Strictly preserve exact table, chairs, lighting fixtures, and floor reflections. Zero warping, zero invented objects, zero people, photorealistic real estate film.',
      },
      {
        src: 'public/assets/listings/torre-dahlia/06.jpg',
        prompt: 'Slow graceful architectural steadicam dolly into this serene luxury primary bedroom suite with tailored textiles and soft natural daylight. Strictly preserve exact bed, headboard, walls, and window framing. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
    ],
  },
  {
    id: 'punto-central-ventum',
    shots: [
      {
        src: 'public/assets/listings/punto-central-ventum/01.jpg',
        prompt: 'Ultra-smooth architectural steadicam glide forward through this monumental luxury residence great room with tall floor-to-ceiling windows overlooking San Pedro Garza García. Strictly preserve exact oak floors, furniture, columns, and glass facade. Zero geometry warping, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/punto-central-ventum/04.jpg',
        prompt: 'Silky architectural gimbal pan across this double-height luxury lounge and dining room with warm wood-paneled walls, plush seating, and floor-to-ceiling terrace glass. Strictly preserve exact chairs, tables, wall paneling, and daylight reflections. Zero morphing, zero people, architectural digest film.',
      },
      {
        src: 'public/assets/listings/punto-central-ventum/07.jpg',
        prompt: 'Slow graceful architectural steadicam dolly across this luxury suite and terrace zone with crisp natural daylight and refined architectural finishes. Strictly preserve exact walls, flooring, and straight vertical lines. Zero warping, zero people, 24mm cinema lens.',
      },
    ],
  },
  {
    id: 'punto-central-430-venta',
    shots: [
      {
        src: 'public/assets/listings/punto-central-430-venta/01.webp',
        prompt: 'Ultra-smooth architectural steadicam forward glide through this full-floor luxury residence in Punto Central with sweeping glass walls and warm contemporary finishes. Strictly preserve exact walls, windows, lighting, and floor reflections. Zero geometry warping, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/punto-central-430-venta/03.webp',
        prompt: 'Silky architectural gimbal lateral pan across this bright luxury living and terrace outlook overlooking San Pedro Garza García and the Sierra Madre. Strictly preserve exact railings, glass panels, ceilings, and skyline view. Zero morphing, zero people, photorealistic real estate cinema.',
      },
      {
        src: 'public/assets/listings/punto-central-430-venta/05.webp',
        prompt: 'Slow graceful architectural steadicam dolly across this luxury residential amenity lounge and terrace space with warm wood and stone materials. Strictly preserve exact furniture, architectural columns, and natural light. Zero warping, zero people, 24mm cinema lens.',
      },
    ],
  },
  {
    id: 'punto-central-218',
    shots: [
      {
        src: 'public/assets/listings/punto-central-218/01.jpg',
        prompt: 'Ultra-smooth architectural steadicam forward glide across this sunlit luxury apartment living and dining room with crisp natural light and modern flooring. Strictly preserve exact walls, windows, ceilings, and floor reflections. Zero geometry warping, zero added objects, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/punto-central-218/03.jpg',
        prompt: 'Silky architectural gimbal pan smoothly gliding out toward the spacious private terrace overlooking the landscaped green courtyard of Punto Central. Strictly preserve exact balcony railings, glass doors, and garden trees. Zero morphing, zero people, photorealistic real estate film.',
      },
      {
        src: 'public/assets/listings/punto-central-218/05.webp',
        prompt: 'Slow steady architectural steadicam push-in across this tranquil luxury bedroom suite with warm refined finishes and natural daylight. Strictly preserve exact walls, cabinetry, windows, and vertical lines. Zero warping, zero people, 24mm architectural cinema lens.',
      },
    ],
  },
  {
    id: 'casa-palo-blanco',
    shots: [
      {
        src: 'public/assets/listings/casa-palo-blanco/01.webp',
        prompt: 'Ultra-smooth architectural steadicam glide across the private garden toward this contemporary two-story stone and wood-slat residence and pool in Palo Blanco, San Pedro Garza García. Subtle breeze in the mature tree leaves, strictly preserve exact facade, black-framed glass doors, pool coping, and perimeter walls. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/casa-palo-blanco/02.webp',
        prompt: 'Silky architectural gimbal forward glide through this sunlit marble-floored living room looking out through tall black-framed sliding glass doors toward the turquoise courtyard pool and canopy trees. Strictly preserve exact walls, recessed ceiling lighting, marble tiles, and glass framing. Zero warping, zero added furniture, zero people, photorealistic real estate film.',
      },
      {
        src: 'public/assets/listings/casa-palo-blanco/06.webp',
        prompt: 'Slow graceful architectural steadicam lateral glide past this serene modern backyard pool with stone water-feature wall and lush green tree canopy overhead. Gentle natural shimmer on the water surface, strictly preserve exact coping, stone wall, and surrounding walls. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
    ],
  },
  {
    id: 'casa-olinala',
    shots: [
      {
        src: 'public/assets/listings/casa-olinala/01.webp',
        prompt: 'Ultra-smooth architectural steadicam lateral glide past this stately stone-arched mountain residence nestled under mature oak trees in Olinalá, San Pedro Garza García. Gentle dappled sunlight and subtle breeze in the tree canopy, strictly preserve exact stone arches, wrought-iron gates, stone walls, and greenery. Zero morphing, zero people, 24mm architectural cinema lens.',
      },
      {
        src: 'public/assets/listings/casa-olinala/03.webp',
        prompt: 'Silky architectural gimbal forward glide along this shaded wooden deck terrace bordered by natural stone walls, large windows, and lush mountain woodland greenery. Subtle natural daylight shifting through leaves, strictly preserve exact stone masonry, deck planks, patio seating, and trees. Zero warping, zero people, photorealistic real estate cinema.',
      },
      {
        src: 'public/assets/listings/casa-olinala/04.webp',
        prompt: 'Slow graceful architectural steadicam push-in across this warm double-height living room with exposed stone wall, wood ceiling beams, tall draped windows, and classic furnishings. Strictly preserve exact stonework, sofas, fireplace mantel, curtains, and chandeliers. Zero morphing, zero invented objects, zero people, 24mm architectural cinema lens.',
      },
    ],
  },
];

function prepareJpgFrames(job) {
  const dir = path.join(TMP_FRAMES, job.id);
  fs.mkdirSync(dir, { recursive: true });
  return job.shots.map((shot, idx) => {
    const absSrc = path.join(ROOT, shot.src);
    const fname = `${job.id}_s${idx + 1}.jpg`;
    const dst = path.join(dir, fname);
    execFileSync('ffmpeg', [
      '-y', '-v', 'error', '-i', absSrc,
      '-vf', 'scale=min(1600\\,iw):-2',
      '-q:v', '3', dst,
    ]);
    return { ...shot, absJpg: dst, fname };
  });
}

async function dismissOverlays(page) {
  for (let i = 0; i < 6; i++) {
    const dismiss = page.locator(
      '.cdk-overlay-container button[aria-label*="Close" i], .cdk-overlay-container button[aria-label*="Skip" i], .cdk-overlay-container button, [popover] button',
      { hasText: /Skip|Close|Done|Got it|Dismiss|Next|Ok/i }
    ).first();
    if (await dismiss.isVisible({ timeout: 400 }).catch(() => false)) {
      await dismiss.click({ timeout: 2500 }).catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    const closeIcon = page.locator('.cdk-overlay-container button[aria-label*="Close" i], [popover] button[aria-label*="Close" i]').first();
    if (await closeIcon.isVisible({ timeout: 300 }).catch(() => false)) {
      await closeIcon.click({ timeout: 2500 }).catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    if ((await page.locator('.walkthrough-click-shield').count()) > 0) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // Click any remaining popover button directly
      await page.evaluate(() => {
        const b = document.querySelector('.cdk-overlay-container button, [popover] button');
        if (b) b.click();
        else document.querySelectorAll('.walkthrough-click-shield').forEach((el) => el.remove());
      });
      await page.waitForTimeout(300);
      continue;
    }
    break;
  }
}

async function openNewProject(page) {
  await page.goto('https://flow.google.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3500);
  await dismissOverlays(page);

  const projectsBtn = page.locator('button', { hasText: /Projects/i }).first();
  if (await projectsBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
    await projectsBtn.click();
    await page.waitForTimeout(2200);
  }
  const newProj = page.locator('button', { hasText: /New project/i }).first();
  await newProj.click({ timeout: 6000 });
  await page.waitForTimeout(3500);
  await dismissOverlays(page);
}

async function uploadSingleFile(page, absJpg) {
  await dismissOverlays(page);
  // Look for Upload media button in project sidebar/toolbar or Add ingredients button
  const addBtn = page.locator(
    'button[aria-label="Upload"], button[aria-label="Add ingredients to the prompt box"], button[aria-label*="Upload"]'
  ).first();
  if (await addBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    const fcPromise = page.waitForEvent('filechooser', { timeout: 2500 }).catch(() => null);
    await addBtn.click();
    const fc = await fcPromise;
    if (fc) {
      await fc.setFiles(absJpg);
      await page.waitForTimeout(3000);
      return true;
    }
    const upItem = page.locator('.cdk-overlay-container button, [role="menuitem"]', { hasText: /Upload/i }).first();
    if (await upItem.isVisible({ timeout: 2500 }).catch(() => false)) {
      const fc2P = page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null);
      await upItem.click();
      const fc2 = await fc2P;
      if (fc2) {
        await fc2.setFiles(absJpg);
        await page.waitForTimeout(3000);
        // Close overlay if still open
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        return true;
      }
    }
  }
  return false;
}

async function uploadFramesToProject(page, frames) {
  let okCount = 0;
  for (const f of frames) {
    if (await uploadSingleFile(page, f.absJpg)) okCount++;
  }
  return okCount === frames.length;
}

async function submitShot(page, frame) {
  await dismissOverlays(page);
  const box = page.locator('[role="textbox"]').first();
  await box.click({ timeout: 8000 });
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);

  // Activate /animate if Start chip isn't already showing
  const startChip = page.locator('button.empty-chip', { hasText: /^\s*Start\s*$/ }).first();
  if (!(await startChip.isVisible({ timeout: 1000 }).catch(() => false))) {
    await page.keyboard.type('/animate');
    await page.waitForTimeout(700);
    const opt = page.locator('.direct-command-option, [role="option"]').first();
    if (await opt.isVisible({ timeout: 2500 }).catch(() => false)) {
      await opt.click();
    } else {
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(900);
  }

  // Click Start chip and pick our exact uploaded image (or upload directly if picker has Upload)
  const chipNow = page.locator('button.empty-chip', { hasText: /^\s*Start\s*$/ }).first();
  if (await chipNow.isVisible({ timeout: 3500 }).catch(() => false)) {
    await chipNow.click();
    await page.waitForTimeout(1000);
    const picked = await page.evaluate((name) => {
      const ov = document.querySelector('.cdk-overlay-container');
      if (!ov) return false;
      const leaf = Array.from(ov.querySelectorAll('*')).find(
        (el) => el.childElementCount === 0 && (el.textContent || '').trim() === name
      );
      if (!leaf) return false;
      let t = leaf;
      for (let i = 0; i < 4 && t.parentElement; i++) {
        if (t.tagName === 'BUTTON' || t.getAttribute('role') === 'button' || t.getAttribute('role') === 'option') break;
        t = t.parentElement;
      }
      t.click();
      return true;
    }, frame.fname);

    if (!picked) {
      // Upload directly inside the Start frame overlay!
      const upBtn = page.locator('.cdk-overlay-container button', { hasText: /Upload/i }).first();
      const fcP = page.waitForEvent('filechooser', { timeout: 6000 }).catch(() => null);
      if (await upBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await upBtn.click();
      }
      const fc = await fcP;
      if (fc) {
        await fc.setFiles([frame.absJpg]);
        await page.waitForTimeout(3500);
      }
    } else {
      await page.waitForTimeout(600);
      const addBtn = page.locator('.cdk-overlay-container button', { hasText: /Add to prompt/i }).first();
      if (await addBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await addBtn.click();
        await page.waitForTimeout(600);
      }
    }
  } else {
    // Fallback for quick-flow "Add your image" button
    const addImg = page.locator('button', { hasText: /Add your image/i }).first();
    if (await addImg.isVisible({ timeout: 2000 }).catch(() => false)) {
      const fcP = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
      await addImg.click();
      const fc = await fcP;
      if (fc) {
        await fc.setFiles([frame.absJpg]);
        await page.waitForTimeout(3500);
      }
    }
  }

  // Insert architectural steadicam prompt
  await box.click({ timeout: 5000 });
  await page.keyboard.insertText(frame.prompt);
  await page.waitForTimeout(500);

  // Submit generation
  const goBtn = page.locator('button[aria-label="Start generation"], button[aria-label="Create"]').first();
  await goBtn.click({ timeout: 8000 });
  await page.waitForTimeout(2200);
}

async function waitAndDownloadVideos(page, jobId, expectedMinShots = 3) {
  const rawDir = path.join(ROOT, 'scripts', 'walkthrough_clips', jobId, 'raw');
  const stitchDir = path.join(ROOT, 'scripts', 'walkthrough_clips', jobId);
  fs.mkdirSync(rawDir, { recursive: true });

  // Navigate from /project/<id>/chat/new to the project media gallery /project/<id>
  const projMatch = page.url().match(/^(https:\/\/flow\.google\.com\/project\/[^/?#]+)/);
  if (projMatch && page.url() !== projMatch[1]) {
    await page.goto(projMatch[1], { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3500);
  }
  await dismissOverlays(page);

  // Switch to Videos filter tab so only generated videos appear
  const videosTab = page.locator('button[aria-label="Videos"]').first();
  if (await videosTab.isVisible({ timeout: 5000 }).catch(() => false)) {
    await videosTab.click({ force: true });
    await page.waitForTimeout(1500);
  }

  // Poll up to 4 minutes for generations to finish
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const footers = Array.from(document.querySelectorAll('button.footer-left')).map((b) =>
        (b.getAttribute('aria-label') || b.innerText || '').trim()
      );
      const pending = Array.from(document.querySelectorAll('span, div, p'))
        .filter((el) => el.childElementCount === 0 && /^\d+%$|^Generating|^Queued/i.test((el.textContent || '').trim()))
        .map((el) => (el.textContent || '').trim());
      return { footerCount: footers.length, pendingCount: pending.length, pending: pending.slice(0, 6) };
    });
    console.log(`  [${jobId}] poll -> videos=${state.footerCount}, pending=${state.pendingCount} ${JSON.stringify(state.pending)}`);
    if (state.footerCount >= expectedMinShots && state.pendingCount === 0) break;
    await page.waitForTimeout(8_000);
  }

  // Hover each tile to load its video src and download
  const titles = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button.footer-left')).map((b, i) => ({
      i,
      title: (b.getAttribute('aria-label') || b.innerText || '').trim(),
    }))
  );

  const seenSrcs = new Set();
  const downloaded = [];
  for (let i = 0; i < titles.length; i++) {
    const footerBtn = page.locator('button.footer-left').nth(i);
    const box = await footerBtn.boundingBox();
    if (!box) continue;
    await page.mouse.move(box.x + box.width / 2, Math.max(10, box.y - 80));
    await page.waitForTimeout(950);

    const srcs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('video'))
        .map((v) => v.src || v.querySelector('source')?.src || '')
        .filter(Boolean)
    );
    let picked = srcs.find((s) => !seenSrcs.has(s)) || null;
    if (!picked && srcs.length > 0) picked = srcs[srcs.length - 1];
    if (!picked || seenSrcs.has(picked)) continue;
    seenSrcs.add(picked);

    const resp = await page.request.get(picked);
    if (!resp.ok()) continue;
    const buf = await resp.body();
    if (buf.length < 100_000) continue;

    const slug = titles[i].title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28);
    const fname = `clip_${String(i).padStart(2, '0')}_${slug || 'shot'}.mp4`;
    const absOut = path.join(rawDir, fname);
    fs.writeFileSync(absOut, buf);
    downloaded.push({ i, title: titles[i].title, fname, bytes: buf.length, absOut });
    console.log(`  [${jobId}] downloaded ${fname} (${(buf.length / 1e6).toFixed(2)} MB)`);
  }

  // Pick 1 clip per distinct prompt/title (up to 3 shots, in chronological order — Flow lists newest first, so reverse!)
  const byTitle = new Map();
  for (const d of [...downloaded].reverse()) {
    const key = d.title || d.fname;
    if (!byTitle.has(key)) byTitle.set(key, d);
  }
  const chosen = [...byTitle.values()].slice(0, 3);
  // Clean old stitched inputs and copy chosen clips as 01_.mp4, 02_.mp4, 03_.mp4
  for (const old of fs.readdirSync(stitchDir)) {
    if (old.endsWith('.mp4')) fs.unlinkSync(path.join(stitchDir, old));
  }
  chosen.forEach((c, idx) => {
    fs.copyFileSync(c.absOut, path.join(stitchDir, `0${idx + 1}_shot.mp4`));
  });

  if (chosen.length > 0) {
    execFileSync('python3', [path.join(ROOT, 'scripts', 'stitch_walkthrough.py'), jobId], { stdio: 'inherit' });
    fs.writeFileSync(path.join(rawDir, 'done.json'), JSON.stringify({ jobId, downloaded, chosen }, null, 2));
  }
  return { downloaded: downloaded.length, chosen: chosen.length };
}

async function main() {
  const filter = process.argv.slice(2);
  const jobs = filter.length
    ? ALL_JOBS.filter((j) => filter.includes(j.id))
    : ALL_JOBS;

  const ctx = await chromium.launchPersistentContext(BRAVE_PROFILE, {
    executablePath: BRAVE_EXE,
    headless: false,
    ignoreDefaultArgs: ['--use-mock-keychain', '--enable-automation', '--password-store=basic'],
    viewport: { width: 1440, height: 900 },
    args: ['--window-position=2600,0', '--disable-component-update'],
  });

  const page = await ctx.newPage();
  const summary = [];

  for (const job of jobs) {
    const finalMp4 = path.join(ROOT, 'public', 'assets', 'walkthroughs', `${job.id}.mp4`);
    if (fs.existsSync(finalMp4) && fs.statSync(finalMp4).size > 500_000) {
      console.log(`[${job.id}] already exists (${(fs.statSync(finalMp4).size / 1e6).toFixed(2)} MB) — skipping`);
      summary.push({ id: job.id, skipped: true });
      continue;
    }

    console.log(`\n=== Starting Flow walkthrough: ${job.id} ===`);
    const frames = prepareJpgFrames(job);
    if (job.existingProjectUrl) {
      await page.goto(job.existingProjectUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(3500);
      console.log(`  [${job.id}] reusing existing project ${job.existingProjectUrl}`);
    } else {
      await openNewProject(page);
      const uploaded = await uploadFramesToProject(page, frames);
      console.log(`  [${job.id}] project url=${page.url()} pre-uploaded=${uploaded}`);

      for (const frame of frames) {
        console.log(`  [${job.id}] submitting ${frame.fname}...`);
        await submitShot(page, frame);
      }
    }

    const res = await waitAndDownloadVideos(page, job.id, frames.length);
    summary.push({ id: job.id, ...res });
  }

  console.log('\n=== FLOW BATCH SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));
  await ctx.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
