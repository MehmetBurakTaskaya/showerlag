/**
 * Records the pictures and GIFs for the README from the production build.
 *
 *   npm run build && npm run capture
 *
 * Needs Chrome (CHROME_PATH, or /usr/bin/google-chrome, or whatever Playwright finds) and
 * ffmpeg (FFMPEG_PATH, or /usr/local/bin/ffmpeg, or the one on the PATH).
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const media = join(root, 'docs/media');
const scratch = join(tmpdir(), 'showerlag', 'capture');
const port = 4447;
const origin = `http://localhost:${port}/`;
const ffmpeg =
  process.env.FFMPEG_PATH ??
  (existsSync('/usr/local/bin/ffmpeg') ? '/usr/local/bin/ffmpeg' : 'ffmpeg');

const pageTitle = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function openBrowser() {
  const candidates = [
    process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH },
    existsSync('/usr/bin/google-chrome') && { executablePath: '/usr/bin/google-chrome' },
    { channel: 'chrome' },
    {},
  ].filter(Boolean);
  let failure;
  for (const options of candidates) {
    try {
      return await chromium.launch({ ...options, args: ['--no-sandbox'] });
    } catch (error) {
      failure = error;
    }
  }
  throw new Error(`No browser could be started. Set CHROME_PATH.\n${failure}`);
}

/** The title served on the port, or null if nothing answers. */
async function servedTitle() {
  try {
    const response = await fetch(origin);
    return pageTitle(await response.text());
  } catch {
    return null;
  }
}

function framesIn(name) {
  const dir = join(scratch, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let count = 0;
  return {
    dir,
    next: () => join(dir, `${String(count++).padStart(4, '0')}.png`),
    count: () => count,
  };
}

/** Grow the window so that the whole element is inside it: a clip outside the window is cut. */
async function fitViewport(page, selector, width) {
  const needed = await page.locator(selector).evaluate((node) => {
    const box = node.getBoundingClientRect();
    return Math.ceil(box.bottom + window.scrollY) + 48;
  });
  const { height } = page.viewportSize();
  if (needed > height) {
    await page.setViewportSize({ width, height: needed });
    await page.evaluate(() => document.fonts.ready);
  }
  return needed;
}

/** A fixed clip rectangle: ffmpeg needs every frame to have the same size. */
async function boxOf(locator) {
  const box = await locator.boundingBox();
  return {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.ceil(box.width),
    height: Math.ceil(box.height),
  };
}

function gif(dir, output, { fps, width, colours }) {
  const filter =
    `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=${colours}:stats_mode=full[p];` +
    `[b][p]paletteuse=dither=none:diff_mode=rectangle`;
  const made = spawnSync(
    ffmpeg,
    [
      '-y',
      '-framerate',
      String(fps),
      '-i',
      join(dir, '%04d.png'),
      '-vf',
      filter,
      '-loop',
      '0',
      output,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (made.status !== 0) throw new Error(`ffmpeg failed:\n${made.stderr}`);
  return `${(statSync(output).size / 1e6).toFixed(2)} MB`;
}

const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

const mapFinished = (page) =>
  page.evaluate(() => {
    const text = document.getElementById('map-summary').textContent;
    return text.length > 0 && !text.includes('Filling') && !text.includes('being measured');
  });

if (!existsSync(join(root, 'dist/index.html'))) {
  throw new Error('There is no dist/ folder. Run "npm run build" first.');
}
const expected = pageTitle(readFileSync(join(root, 'dist/index.html'), 'utf8'));

// Something already listening was not started here. It is left running, and nothing is
// recorded from it: it may be another project or a stale build.
const already = await servedTitle();
if (already !== null) {
  throw new Error(
    `Port ${port} is in use (it serves "${already}"). Stop that server and run the capture again.`,
  );
}

// Vite is started directly instead of through npm, so that kill() reaches the server itself.
const server = spawn(
  process.execPath,
  [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
let browser;
try {
  let title = null;
  for (let i = 0; i < 60 && title === null; i++) {
    await sleep(200);
    title = await servedTitle();
  }
  if (title !== expected) {
    throw new Error(`Port ${port} serves "${title}" instead of "${expected}".`);
  }
  browser = await openBrowser();
  mkdirSync(media, { recursive: true });

  // Hero: the default run, moved forward with the page's own half-second step so that each
  // frame covers the same stretch of simulated time. Below 62rem the settings are folded
  // away and the lanes get the full width.
  {
    const context = await browser.newContext({
      viewport: { width: 760, height: 1500 },
      deviceScaleFactor: 1,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    // With reduced motion the page opens on the finished run. Replay and the first step
    // are sent together, so no animation frame can run in between.
    await page.evaluate(() => {
      for (const key of [' ', '.']) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      }
    });
    await settle(page);
    const seconds = async () => parseFloat(await page.locator('#clock b').textContent());
    if ((await seconds()) !== 0.5) throw new Error('The run did not restart from zero.');

    const frames = framesIn('hero');
    // The three lanes are taller than the window, and a clip outside the window is cut off,
    // so grow the window until the whole stack fits before the first frame.
    await fitViewport(page, '#lanes', 760);
    const clip = await boxOf(page.locator('#lanes'));
    const shoot = () => page.screenshot({ path: frames.next(), clip });
    for (let i = 0; i < 3; i++) await shoot();
    while ((await seconds()) < 120) {
      await page.keyboard.press('.');
      await page.keyboard.press('.');
      await settle(page);
      await shoot();
    }
    for (let i = 0; i < 30; i++) await shoot();
    const size = gif(frames.dir, join(media, 'hero.gif'), { fps: 12, width: 720, colours: 48 });
    console.log(`hero.gif: ${frames.count()} frames, ${size}`);

    // The finished run with its verdict.
    await settle(page);
    const stage = await boxOf(page.locator('#stage'));
    const verdict = await boxOf(page.locator('#verdict'));
    await page.screenshot({
      path: join(media, 'run-light.png'),
      clip: { ...stage, height: verdict.y + verdict.height - stage.y },
    });
    console.log('run-light.png');
    await context.close();
  }

  // A flush in the middle of a run: the same pressure drop in three showers whose habits
  // all cope, each in its own way.
  {
    const context = await browser.newContext({
      viewport: { width: 760, height: 1500 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(`${origin}?lanes=patient:0.6,pi:1,smith:1`);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      for (const key of [' ', '.']) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      }
    });
    await settle(page);
    const seconds = async () => parseFloat(await page.locator('#clock b').textContent());
    if ((await seconds()) !== 0.5) throw new Error('The run did not restart from zero.');

    const frames = framesIn('flush');
    await fitViewport(page, '#lanes', 760);
    const clip = await boxOf(page.locator('#lanes'));
    const shoot = () => page.screenshot({ path: frames.next(), clip });
    let flushed = false;
    while ((await seconds()) < 120) {
      await page.keyboard.press('.');
      await page.keyboard.press('.');
      if (!flushed && (await seconds()) >= 55) {
        // The page's own Flush button, pressed while the run is under way.
        await page.locator('#flush-now').click();
        flushed = true;
      }
      await settle(page);
      // The first half minute is the same story as the hero.
      if ((await seconds()) >= 40) await shoot();
    }
    for (let i = 0; i < 30; i++) await shoot();
    const size = gif(frames.dir, join(media, 'flush.gif'), { fps: 12, width: 720, colours: 48 });
    console.log(`flush.gif: ${frames.count()} frames, ${size}`);
    await context.close();
  }

  // The stability map once the worker has finished.
  {
    const context = await browser.newContext({
      viewport: { width: 1120, height: 1000 },
      deviceScaleFactor: 2,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    // Scrolling to the panel is what starts the worker.
    await page.locator('#map').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    for (let i = 0; i < 600 && !(await mapFinished(page)); i++) await sleep(100);
    if (!(await mapFinished(page))) throw new Error('The stability map did not finish.');
    await settle(page);
    const from = await boxOf(page.locator('#map'));
    const to = await boxOf(page.locator('#map-note'));
    await page.screenshot({
      path: join(media, 'map-dark.png'),
      clip: { ...from, height: to.y + to.height - from.y + 8 },
    });
    console.log('map-dark.png');
    await context.close();
  }

  // The social preview is drawn by hand as an SVG and only rasterised here.
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 640 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(pathToFileURL(join(media, 'social-preview.svg')).href);
    await page.screenshot({ path: join(media, 'social-preview.png') });
    copyFileSync(join(media, 'social-preview.png'), join(root, 'public/social-preview.png'));
    console.log('social-preview.png');
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
