// Run against a built dist directory. Playwright may come from the development
// runtime via NODE_PATH; no network requests are needed by the tested page.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { resolve, extname, sep } from 'node:path';
import { strict as assert } from 'node:assert';
const require = createRequire(import.meta.url);
const playwrightPath = require.resolve('playwright', {
  paths: [
    process.env.CREDITIA_PLAYWRIGHT_MODULES || '',
    process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || '',
    process.cwd(),
  ],
});
const { chromium } = require(playwrightPath);
const root = resolve(process.argv[2] || resolve(import.meta.dirname, '../dist'));
const output = resolve(process.argv[3] || resolve(root, '../browser-evidence'));
await mkdir(output, { recursive: true });
const document =
  '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:40px;background:#eee}creditia-card{max-width:960px;margin:auto}</style></head><body><script type="module" src="/creditia-card.js"></script></body></html>';
let flakyAttempts = 0;
let releaseSlow = null;
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(document);
      return;
    }
    if (pathname === '/__acceptance/slow.json') {
      await new Promise((done) => {
        releaseSlow = done;
      });
      res.setHeader('Content-Type', 'application/json');
      res.end(await readFile(resolve(root, 'acceptance/fixture.json')));
      return;
    }
    if (pathname === '/__acceptance/flaky.json') {
      flakyAttempts++;
      if (flakyAttempts === 1) {
        res.writeHead(404).end('not found');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(await readFile(resolve(root, 'acceptance/fixture.json')));
      return;
    }
    if (pathname === '/__acceptance/invalid.json') {
      res.setHeader('Content-Type', 'application/json');
      res.end('{not-valid-json');
      return;
    }
    if (pathname === '/__acceptance/empty.json') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ project: 'empty' }));
      return;
    }
    const path = resolve(root, '.' + pathname);
    if (!path.startsWith(root + sep) || !(await stat(path)).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      'Content-Type',
      { '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.ttf': 'font/ttf' }[
        extname(path)
      ] || 'application/octet-stream',
    );
    res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const requests = [];
page.on('request', (request) => requests.push(request.url()));
function normalize(svg) {
  let n = 0;
  const ids = new Map();
  for (const match of svg.matchAll(/\bid="([^"]+)"/g)) if (!ids.has(match[1])) ids.set(match[1], `id${n++}`);
  return svg
    .replace(/\bid="([^"]+)"/g, (_, id) => `id="${ids.get(id)}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${ids.get(id) ?? id})`)
    .replace(/(href|xlink:href)="#([^"]+)"/g, (_, attr, id) => `${attr}="#${ids.get(id) ?? id}"`);
}
const report = {
  fixtureKind: 'synthetic_render_sample',
  candidateSha: process.env.GITHUB_SHA || null,
  bundleSha256: createHash('sha256')
    .update(await readFile(resolve(root, 'creditia-card.js')))
    .digest('hex'),
  cases: [],
  screenshots: [],
  errors,
};
try {
  await page.goto(base);
  await page.waitForFunction(() => !!customElements.get('creditia-card'));
  const fixture = JSON.parse(await readFile(resolve(root, 'acceptance/cases.json'), 'utf8'));
  report.fixtureHash = fixture.fixtureHash;
  let source = null;
  try {
    source = JSON.parse(await readFile(resolve(root, 'acceptance/source.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (source)
    await page.evaluate((value) => {
      window.creditiaAcceptanceSource = value;
    }, source);
  const catalogMeta = source ? JSON.parse(await readFile(resolve(root, 'acceptance/catalog-meta.json'), 'utf8')) : null;
  if (source)
    assert.equal(
      createHash('sha256')
        .update(await readFile(resolve(root, 'acceptance/source.json')))
        .digest('hex'),
      catalogMeta.sourceSha256,
    );
  let catalogRows = 0;
  const catalogDigest = createHash('sha256');
  async function* cases() {
    yield* fixture.cases;
    if (source)
      for await (const line of createInterface({
        input: createReadStream(resolve(root, 'acceptance/catalog.jsonl')),
        crlfDelay: Infinity,
      })) {
        if (line) {
          catalogRows++;
          catalogDigest.update(line + '\n');
          yield JSON.parse(line);
        }
      }
  }
  for await (const item of cases()) {
    const { art, painted } = await page.evaluate(
      ({ selection, context }) =>
        new Promise((resolve, reject) => {
          document.querySelector('creditia-card')?.remove();
          const card = document.createElement('creditia-card');
          for (const [key, value] of Object.entries({
            src: '/acceptance/fixture.json',
            theme: selection.style,
            renderer: selection.renderer,
            piece: selection.piece,
            lang: selection.lang,
            group: selection.group,
            named: String(selection.named),
            sign: selection.sign || '',
            variant: selection.variant || '',
            transparent: String(!!selection.transparent),
          }))
            card.setAttribute(key, value);
          if (context) card.data = window.creditiaAcceptanceSource;
          const timer = setTimeout(() => reject(new Error(`Timed out: ${selection.style}`)), 60000);
          card.addEventListener(
            'creditia-ready',
            (event) => {
              clearTimeout(timer);
              const svg = card.querySelector('svg'),
                rect = svg?.getBoundingClientRect();
              resolve({
                art: event.detail.art,
                painted: rect
                  ? { width: rect.width, height: rect.height, hits: card.querySelectorAll('.ct-hit').length }
                  : null,
              });
            },
            { once: true },
          );
          card.addEventListener(
            'creditia-error',
            (event) => {
              clearTimeout(timer);
              reject(new Error(String(event.detail)));
            },
            { once: true },
          );
          document.body.appendChild(card);
        }),
      { selection: item.selection, context: item.context },
    );
    if (!item.art) assert.equal(art, null, `Expected empty artwork: ${item.selection.id}`);
    else {
      assert(art, `Expected visible artwork: ${item.selection.id}`);
      assert.equal(art.w, item.art.w);
      assert.equal(art.h, item.art.h);
      // The native transport is JSON; an optional undefined key has the same
      // wire representation as an absent key. Compare that actual contract.
      assert.deepEqual(JSON.parse(JSON.stringify(art.hits)), item.art.hits, `Hover regions: ${item.selection.id}`);
      assert.equal(art.title, item.art.title);
      assert.equal(art.bg, item.art.bg);
      assert.deepEqual(art.crop, item.art.crop, `Crop: ${item.selection.id}`);
      assert.equal(normalize(art.svg), normalize(item.art.svg), `Native/web SVG mismatch: ${item.selection.id}`);
      assert(
        painted?.width > 0 && painted.height > 0,
        `Artwork did not occupy the browser layout: ${item.selection.id}`,
      );
      assert(
        Math.abs(painted.height - (painted.width * art.h) / art.w) < 0.1,
        `Browser aspect ratio: ${item.selection.id}`,
      );
      assert.equal(painted.hits, art.hits.length, `Mounted hover regions: ${item.selection.id}`);
    }
    report.cases.push({
      id: item.selection.id,
      status: 'passed',
      rendered: !!art,
      catalog: !!item.context,
      row: {
        renderer: item.selection.renderer,
        style: item.selection.style,
        piece: item.selection.piece,
        variant: item.selection.variant || 'default',
      },
      checks: [
        'canonical-svg',
        'dimensions',
        'title',
        'background',
        'crop',
        'hover-data',
        'actual-dom-bounds',
        'mounted-hover-regions',
      ].map((name) => ({ name, passed: true })),
    });
    if (item.selection.lang === 'zh' && !item.context) {
      const file = `${item.selection.id}.png`;
      await page.locator('creditia-card').screenshot({ path: resolve(output, file) });
      report.screenshots.push(file);
    }
    if (report.cases.length % 100 === 0) console.log(`Browser catalog: ${report.cases.length} passed`);
  }
  if (catalogMeta) {
    assert.equal(catalogRows, catalogMeta.rows, 'Incomplete browser catalog');
    assert.equal(catalogDigest.digest('hex'), catalogMeta.sha256, 'Catalog fixture bytes changed');
    report.catalog = { ...catalogMeta, checkedRows: catalogRows };
  }
  // Exercise the public animation controls and the OS motion preference in the
  // actual custom element; timer mocks would miss its visibility/RAF lifecycle.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const motion = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        document.querySelector('creditia-card')?.remove();
        const card = document.createElement('creditia-card');
        Object.entries({
          src: '/acceptance/fixture.json',
          theme: 'ink',
          renderer: 'svg',
          piece: 'asterisk',
          animated: '',
        }).forEach(([key, value]) => {
          card.setAttribute(key, value);
        });
        const timer = setTimeout(() => reject(new Error('Animated web artwork timed out')), 60000);
        card.addEventListener(
          'creditia-animation-ready',
          (event) => {
            clearTimeout(timer);
            resolve(event.detail);
          },
          { once: true },
        );
        card.addEventListener(
          'creditia-animation-error',
          (event) => {
            clearTimeout(timer);
            reject(new Error(String(event.detail)));
          },
          { once: true },
        );
        document.body.appendChild(card);
      }),
  );
  assert(motion.frameCount > 1 && motion.timeline.durationMs > 0);
  const svg = () => page.locator('creditia-card .ct-art').innerHTML();
  await page.evaluate(() => document.querySelector('creditia-card').pause());
  const paused = await svg();
  await page.waitForTimeout(150);
  assert.equal(await svg(), paused);
  await page.evaluate(() => document.querySelector('creditia-card').replay());
  await page.waitForTimeout(400);
  const playing = await svg();
  await page.waitForTimeout(400);
  assert.notEqual(await svg(), playing, 'Replay must advance the artwork');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(80);
  const reduced = await svg();
  await page.waitForTimeout(200);
  assert.equal(await svg(), reduced, 'Reduced motion must show a stable final frame');
  assert.equal(await page.locator('creditia-card .ct-play').isVisible(), false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(400);
  assert.notEqual(await svg(), reduced, 'Animation must recover when reduced motion is disabled');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const initialReduced = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const card = document.querySelector('creditia-card');
        const timeout = setTimeout(() => reject(new Error('Reduced initial playback timed out')), 60000);
        card.addEventListener(
          'creditia-animation-ready',
          (event) => {
            clearTimeout(timeout);
            resolve(event.detail);
          },
          { once: true },
        );
        // Consecutive attribute changes must discard intermediate paint results.
        card.setAttribute('theme', 'minimal-light');
        card.setAttribute('renderer', 'classic');
      }),
  );
  assert.equal(initialReduced.frameCount, 1);
  assert.equal(initialReduced.timeline.durationMs, 0);
  await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    window.creditiaResumed = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Playback did not resume after reduced motion')), 60000);
      card.addEventListener(
        'creditia-animation-ready',
        (event) => {
          clearTimeout(timeout);
          resolve(event.detail);
        },
        { once: true },
      );
    });
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const resumed = await page.evaluate(() => window.creditiaResumed);
  assert(resumed.frameCount > 1 && resumed.timeline.durationMs > 0);
  report.motion = {
    controls: 'passed',
    reducedMotion: 'passed',
    frameCount: motion.frameCount,
    timeline: motion.timeline,
  };

  // Lifecycle shell checks: skeleton reserved height, error recovery, empty state,
  // defensive host-CSS button styling, and non-looping timeline replay.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    document.querySelector('creditia-card')?.remove();
    document.getElementById('creditia-interact')?.remove();
    const card = document.createElement('creditia-card');
    card.setAttribute('src', '/__acceptance/slow.json');
    card.setAttribute('theme', 'ink');
    card.setAttribute('renderer', 'svg');
    card.setAttribute('piece', 'share');
    window.creditiaSlowReady = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Slow card timed out')), 60000);
      card.addEventListener(
        'creditia-ready',
        (event) => {
          clearTimeout(timeout);
          resolve(event.detail);
        },
        { once: true },
      );
      card.addEventListener(
        'creditia-error',
        (event) => {
          clearTimeout(timeout);
          reject(new Error(String(event.detail)));
        },
        { once: true },
      );
    });
    document.body.appendChild(card);
  });
  await page.waitForSelector('creditia-card > .ct-skeleton');
  const skeletonState = await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    const skel = card.querySelector('.ct-skeleton');
    const rect = skel.getBoundingClientRect();
    const style = getComputedStyle(skel);
    return {
      styleInjected: !!document.getElementById('creditia-interact'),
      ariaBusy: card.getAttribute('aria-busy'),
      width: rect.width,
      height: rect.height,
      animationName: style.animationName,
    };
  });
  assert.equal(skeletonState.styleInjected, true, 'Stylesheet must be injected before fetch completes');
  assert.equal(skeletonState.ariaBusy, 'true', 'Card must have aria-busy="true" while loading');
  assert(skeletonState.width > 0 && skeletonState.height > 0, 'Skeleton must reserve positive height');
  assert(
    Math.abs(skeletonState.height - (skeletonState.width * 630) / 1200) < 2,
    'Share skeleton should use 1200/630 aspect ratio',
  );
  assert.notEqual(skeletonState.animationName, 'none', 'Skeleton shimmer should animate by default');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedSkeleton = await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    card.style.setProperty('--creditia-aspect-ratio', '2 / 1');
    const skel = card.querySelector('.ct-skeleton');
    const rect = skel.getBoundingClientRect();
    return { width: rect.width, height: rect.height, animationName: getComputedStyle(skel).animationName };
  });
  assert.equal(reducedSkeleton.animationName, 'none', 'Reduced motion must disable skeleton shimmer');
  assert(
    Math.abs(reducedSkeleton.height - reducedSkeleton.width / 2) < 2,
    '--creditia-aspect-ratio must override skeleton height',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  releaseSlow?.();
  releaseSlow = null;
  const slowReady = await page.evaluate(() => window.creditiaSlowReady);
  assert(slowReady?.art, 'Slow card must render after archive arrives');

  // Error recovery: HTTP 404 -> styled .ct-state -> .ct-retry recovers with HTTP 200.
  const error404 = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        document.querySelector('creditia-card')?.remove();
        const card = document.createElement('creditia-card');
        card.setAttribute('src', '/__acceptance/flaky.json');
        card.setAttribute('theme', 'ink');
        card.setAttribute('renderer', 'svg');
        card.setAttribute('piece', 'tier');
        card.setAttribute('lang', 'en');
        const timeout = setTimeout(() => reject(new Error('404 error card timed out')), 30000);
        card.addEventListener(
          'creditia-error',
          () => {
            clearTimeout(timeout);
            const state = card.querySelector('.ct-state');
            const retry = card.querySelector('.ct-retry');
            const status = card.querySelector('.ct-status');
            resolve({
              ariaBusy: card.getAttribute('aria-busy'),
              role: card.getAttribute('role'),
              statusRole: status?.getAttribute('role'),
              statusText: status?.textContent,
              kind: state?.dataset.kind,
              title: state?.querySelector('.ct-state-title')?.textContent,
              detail: state?.querySelector('.ct-state-detail')?.textContent,
              retryText: retry?.textContent,
              hasStack: /\bat\s+\S+\s*\(/.test(state?.textContent || ''),
            });
          },
          { once: true },
        );
        document.body.appendChild(card);
      }),
  );
  assert.equal(error404.ariaBusy, 'false');
  assert.equal(error404.role, null);
  assert.equal(error404.statusRole, 'status');
  assert(error404.statusText.includes('Unable to load artwork'), 'Child live region should announce error status');
  assert.equal(error404.kind, 'error');
  assert.equal(error404.title, 'Unable to load artwork');
  assert(error404.detail.includes('404'), 'Error detail should surface HTTP status safely');
  assert.equal(error404.retryText, 'Retry');
  assert.equal(error404.hasStack, false, 'Error card must not leak raw stack traces');
  await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    window.creditiaRetryReady = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Retry recovery timed out')), 30000);
      card.addEventListener(
        'creditia-ready',
        (event) => {
          clearTimeout(timeout);
          resolve(event.detail);
        },
        { once: true },
      );
      card.addEventListener(
        'creditia-error',
        (event) => {
          clearTimeout(timeout);
          reject(new Error(String(event.detail)));
        },
        { once: true },
      );
    });
  });
  await page.locator('creditia-card .ct-retry').click();
  const retried = await page.evaluate(() => window.creditiaRetryReady);
  assert(retried?.art, 'Clicking .ct-retry must recover and render artwork');
  assert(await page.locator('creditia-card svg').isVisible(), 'Recovered artwork SVG must be visible');

  // Invalid JSON error state.
  const invalidJson = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        document.querySelector('creditia-card')?.remove();
        const card = document.createElement('creditia-card');
        card.setAttribute('src', '/__acceptance/invalid.json');
        card.setAttribute('theme', 'ink');
        card.setAttribute('renderer', 'svg');
        card.setAttribute('piece', 'tier');
        card.setAttribute('lang', 'zh');
        const timeout = setTimeout(() => reject(new Error('Invalid JSON card timed out')), 30000);
        card.addEventListener(
          'creditia-error',
          () => {
            clearTimeout(timeout);
            const state = card.querySelector('.ct-state');
            resolve({
              title: state?.querySelector('.ct-state-title')?.textContent,
              detail: state?.querySelector('.ct-state-detail')?.textContent,
              hasRetry: !!card.querySelector('.ct-retry'),
            });
          },
          { once: true },
        );
        document.body.appendChild(card);
      }),
  );
  assert.equal(invalidJson.title, '作品加载失败');
  assert(invalidJson.detail.includes('JSON'), 'Invalid JSON detail should mention JSON');
  assert.equal(invalidJson.hasRetry, true);

  // Empty archive state: styled .ct-state without retry button and art === null.
  const emptyState = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        document.querySelector('creditia-card')?.remove();
        const card = document.createElement('creditia-card');
        card.setAttribute('src', '/__acceptance/empty.json');
        card.setAttribute('theme', 'ink');
        card.setAttribute('renderer', 'svg');
        card.setAttribute('piece', 'tier');
        card.setAttribute('lang', 'en');
        const timeout = setTimeout(() => reject(new Error('Empty archive card timed out')), 30000);
        card.addEventListener(
          'creditia-ready',
          (event) => {
            clearTimeout(timeout);
            const state = card.querySelector('.ct-state');
            resolve({
              art: event.detail.art,
              ariaBusy: card.getAttribute('aria-busy'),
              kind: state?.dataset.kind,
              hasRetry: !!card.querySelector('.ct-retry'),
              text: state?.textContent,
            });
          },
          { once: true },
        );
        card.addEventListener(
          'creditia-error',
          (event) => {
            clearTimeout(timeout);
            reject(new Error(String(event.detail)));
          },
          { once: true },
        );
        document.body.appendChild(card);
      }),
  );
  assert.equal(emptyState.art, null);
  assert.equal(emptyState.ariaBusy, 'false');
  assert.equal(emptyState.kind, 'empty');
  assert.equal(emptyState.hasRetry, false, 'Empty state must not render a retry button');
  assert(emptyState.text.includes('no data'), 'Empty state must display localized empty message');

  // Defensive .ct-play styling under aggressive host CSS + non-looping timeline replay.
  await page.addStyleTag({
    content: 'button { background: red; border: 4px solid yellow; color: lime; border-radius: 0; }',
  });
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        document.querySelector('creditia-card')?.remove();
        const card = document.createElement('creditia-card');
        Object.entries({
          src: '/acceptance/fixture.json',
          theme: 'ink',
          renderer: 'svg',
          piece: 'asterisk',
          lang: 'en',
          animated: '',
        }).forEach(([key, value]) => {
          card.setAttribute(key, value);
        });
        const timeout = setTimeout(() => reject(new Error('Non-looping replay card timed out')), 60000);
        card.addEventListener(
          'creditia-animation-ready',
          () => {
            clearTimeout(timeout);
            resolve();
          },
          { once: true },
        );
        card.addEventListener(
          'creditia-animation-error',
          (event) => {
            clearTimeout(timeout);
            reject(new Error(String(event.detail)));
          },
          { once: true },
        );
        document.body.appendChild(card);
      }),
  );
  const playStyle = await page.evaluate(() => {
    const btn = document.querySelector('creditia-card .ct-play');
    const style = getComputedStyle(btn);
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderTopWidth: style.borderTopWidth,
      borderRadius: style.borderRadius,
    };
  });
  assert.notEqual(playStyle.backgroundColor, 'rgb(255, 0, 0)', '.ct-play must resist host button background');
  assert.notEqual(playStyle.color, 'rgb(0, 255, 0)', '.ct-play must resist host button color');
  assert.equal(playStyle.borderTopWidth, '1px', '.ct-play must resist host button border width');
  assert.equal(playStyle.borderRadius, '999px', '.ct-play must keep pill border-radius');

  await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    card.animation.timeline = { ...card.animation.timeline, loop: false, durationMs: 800, holdMs: 0 };
    card.replay();
  });
  await page.waitForFunction(() => document.querySelector('creditia-card .ct-play')?.textContent === 'Replay', {
    timeout: 5000,
  });
  const endedLabelEn = await page.locator('creditia-card .ct-play').textContent();
  assert.equal(endedLabelEn, 'Replay', 'Ended non-looping timeline must show Replay in English');
  const endedSvg = await page.locator('creditia-card .ct-art').innerHTML();
  await page.locator('creditia-card .ct-play').click();
  await page.waitForTimeout(70);
  const replayingState = await page.evaluate(() => {
    const card = document.querySelector('creditia-card');
    return {
      elapsed: card.elapsed,
      paused: card.paused,
      label: card.querySelector('.ct-play')?.textContent,
      svg: card.querySelector('.ct-art')?.innerHTML,
    };
  });
  assert.equal(replayingState.paused, false, 'Clicking Replay must resume playback');
  assert.equal(replayingState.label, 'Pause', 'Replaying timeline must show Pause');
  assert(replayingState.elapsed < 800, 'Clicking Replay must reset elapsed time');
  assert.notEqual(replayingState.svg, endedSvg, 'Clicking Replay must advance frames from the start');
  await page.waitForFunction(() => document.querySelector('creditia-card .ct-play')?.textContent === 'Replay', {
    timeout: 5000,
  });
  report.lifecycle = {
    skeleton: 'passed',
    errorRetry: 'passed',
    emptyState: 'passed',
    defensiveButton: 'passed',
    nonLoopingReplay: 'passed',
  };

  // Privacy regression for legacy embeds: omitting `named` must hide contributor
  // names across visible text, SVG, hits, and interactive hover tooltips just like
  // explicit `named="false"`, while `named="true"` displays them.
  const inspectNamedMode = async (namedAttr) => {
    const rendered = await page.evaluate(
      (attr) =>
        new Promise((resolve, reject) => {
          document.querySelector('creditia-card')?.remove();
          const card = document.createElement('creditia-card');
          card.setAttribute('src', '/acceptance/fixture.json');
          card.setAttribute('theme', 'ink');
          card.setAttribute('renderer', 'svg');
          card.setAttribute('piece', 'people');
          card.setAttribute('lang', 'en');
          if (attr !== undefined) card.setAttribute('named', attr);
          const timeout = setTimeout(() => reject(new Error(`Named privacy check timed out (${String(attr)})`)), 60000);
          card.addEventListener(
            'creditia-ready',
            (event) => {
              clearTimeout(timeout);
              resolve({
                art: event.detail.art,
                visibleText: card.textContent || '',
                svgTexts: Array.from(card.querySelectorAll('svg text'), (el) => (el.textContent || '').trim()),
                svgHtml: card.querySelector('svg')?.outerHTML || '',
                hitCount: card.querySelectorAll('.ct-hit').length,
              });
            },
            { once: true },
          );
          card.addEventListener(
            'creditia-error',
            (event) => {
              clearTimeout(timeout);
              reject(new Error(String(event.detail)));
            },
            { once: true },
          );
          document.body.appendChild(card);
        }),
      namedAttr,
    );
    assert(rendered.art, `Expected people artwork for named=${String(namedAttr)}`);
    assert(rendered.hitCount > 0, `Expected interactive hits for named=${String(namedAttr)}`);
    const tooltips = [];
    for (let i = 0; i < rendered.hitCount; i++) {
      await page.locator('creditia-card .ct-hit').nth(i).hover();
      const tipText = await page.evaluate(() => {
        const tip = document.querySelector('.ct-tip');
        return {
          active: !!tip?.classList.contains('on'),
          heading: tip?.querySelector('b')?.textContent?.trim() || '',
          text: tip?.textContent || '',
        };
      });
      assert.equal(tipText.active, true, `Tooltip must activate on hover (${String(namedAttr)} #${i})`);
      tooltips.push(tipText);
    }
    return { ...rendered, tooltips };
  };

  const namedOmitted = await inspectNamedMode(undefined);
  const namedFalse = await inspectNamedMode('false');
  const namedTrue = await inspectNamedMode('true');
  const hasName = (texts) => texts.some((t) => t === 'Lin' || t.includes('Mara Okafor'));

  for (const [label, result] of [
    ['omitted', namedOmitted],
    ['false', namedFalse],
  ]) {
    assert.equal(
      hasName(result.svgTexts),
      false,
      `Visible SVG text must hide contributor names when named is ${label}`,
    );
    assert.equal(
      result.visibleText.includes('Mara Okafor'),
      false,
      `Visible text must hide Mara Okafor when named is ${label}`,
    );
    assert.equal(
      result.svgHtml.includes('Mara Okafor') || result.svgHtml.includes('>Lin<'),
      false,
      `SVG must hide contributor names when named is ${label}`,
    );
    assert.equal(
      hasName(result.art.hits.map((h) => h.t)),
      false,
      `Hits must hide contributor names when named is ${label}`,
    );
    assert.equal(
      JSON.stringify(result.art.hits).includes('Mara Okafor'),
      false,
      `Hits payload must hide Mara Okafor when named is ${label}`,
    );
    assert.equal(
      hasName(result.tooltips.map((t) => t.heading)),
      false,
      `Hover tooltip headings must hide contributor names when named is ${label}`,
    );
    assert.equal(
      result.tooltips.some((t) => t.text.includes('Mara Okafor')),
      false,
      `Hover tooltips must hide Mara Okafor when named is ${label}`,
    );
    assert(
      result.svgTexts.includes('Maintainer'),
      `Visible SVG text should show anonymized Maintainer label when named is ${label}`,
    );
    assert(
      result.tooltips.some((t) => t.heading === 'Maintainer'),
      `Hover tooltip should show anonymized Maintainer label when named is ${label}`,
    );
  }
  assert.equal(
    normalize(namedOmitted.art.svg),
    normalize(namedFalse.art.svg),
    'Omitting named must render identically to named="false"',
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(namedOmitted.art.hits)),
    JSON.parse(JSON.stringify(namedFalse.art.hits)),
    'Omitting named must produce identical hits to named="false"',
  );

  assert(
    namedTrue.svgTexts.includes('Lin') && namedTrue.svgTexts.includes('Mara Okafor'),
    'Visible SVG text must show contributor names when named="true"',
  );
  assert(
    namedTrue.visibleText.includes('Lin') && namedTrue.visibleText.includes('Mara Okafor'),
    'Visible text must show contributor names when named="true"',
  );
  assert(
    namedTrue.svgHtml.includes('>Lin<') && namedTrue.svgHtml.includes('Mara Okafor'),
    'SVG must show contributor names when named="true"',
  );
  const namedTrueHitTitles = namedTrue.art.hits.map((h) => h.t);
  assert(
    namedTrueHitTitles.includes('Lin') && namedTrueHitTitles.includes('Mara Okafor'),
    'Hits must show contributor names when named="true"',
  );
  assert(
    namedTrue.tooltips.some((t) => t.heading === 'Lin'),
    'Hover tooltip must show Lin when named="true"',
  );
  assert(
    namedTrue.tooltips.some((t) => t.heading === 'Mara Okafor'),
    'Hover tooltip must show Mara Okafor when named="true"',
  );
  report.privacy = { omitted: 'passed', false: 'passed', true: 'passed' };

  assert.deepEqual(errors, []);
  assert(
    requests.every((url) => url.startsWith(base)),
    'Web renderer requested an external asset',
  );
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack;
  throw error;
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
console.log(`${report.cases.length} browser/native parity cases passed.`);
