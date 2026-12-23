// Automated WCAG 2.2 Level A & AA accessibility audit using Playwright + axe-core.
// Audits Web App (wall + project switcher), Card Pack (sealed + opened), Replay (upload + all 9 views),
// and Landing Page (pre-JS initial HTML + rendered page).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname, sep, join } from 'node:path';
import { strict as assert } from 'node:assert';

const require = createRequire(import.meta.url);
const searchPaths = [
  process.env.CREDITIA_PLAYWRIGHT_MODULES || '',
  process.env.CREDITIA_A11Y_MODULES || '',
  process.cwd(),
].filter(Boolean);

const { chromium } = require(require.resolve('playwright', { paths: searchPaths }));
const axeSource = await readFile(require.resolve('axe-core/axe.min.js', { paths: searchPaths }), 'utf8');

const ROOT = resolve(import.meta.dirname, '../../..');
const DIST = resolve(ROOT, 'site/app/dist');
const SITE_INDEX = resolve(ROOT, 'site/index.html');
const LOGO_SVG = (await readFile(resolve(ROOT, 'packages/render/assets/creditia/logo-star.svg'), 'utf8'))
  .trim()
  .replace('<svg ', '<svg aria-hidden="true" focusable="false" ');

const args = process.argv.slice(2);
const ssIdx = args.indexOf('--screenshots');
const screenshotDir = ssIdx >= 0 && args[ssIdx + 1] ? resolve(args[ssIdx + 1]) : null;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

const catnap = JSON.parse(await readFile(resolve(ROOT, 'packages/render/fixtures/catnap.json'), 'utf8'));
const own = JSON.parse(await readFile(resolve(ROOT, 'credits.json'), 'utf8'));
const demo = {
  projects: [
    { id: 'catnap', name: 'catnap', path: '~/code/catnap', paths: ['~/code/catnap'], lastAnalyzed: Math.floor(Date.now() / 1000), evidence: 18234, exists: true, hasCredits: true },
    { id: 'creditia', name: 'creditia', path: '~/code/creditia', paths: ['~/code/creditia'], lastAnalyzed: Math.floor(Date.now() / 1000), evidence: 9412, exists: true, hasCredits: true },
  ],
  credits: { catnap, creditia: own },
  doctor: [{ id: 'claude-code', ok: true }, { id: 'codex', ok: true }, { id: 'cursor', ok: true }],
};

const { buildReplay } = await import(resolve(ROOT, 'packages/render/src/vibe/archive.ts'));
const { fillReplay } = await import(resolve(ROOT, 'packages/render/src/vibe/document.ts'));
const replayData = { replay: buildReplay(catnap, true), lang: 'en', named: true };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const demoScript = `<script>window.__CREDITIA_DEMO__ = ${JSON.stringify(demo).replace(/</g, '\\u003c')};</script>`;
const injectDemo = (html) => html.replace('<head>', () => `<head>\n${demoScript}`);

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    if (p === '/__landing.html' || p === '/__landing-static.html') {
      let html = (await readFile(SITE_INDEX, 'utf8')).replaceAll('<!--__LOGO__-->', LOGO_SVG);
      if (p === '/__landing-static.html') html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
      res.setHeader('Content-Type', MIME['.html']);
      res.end(html);
      return;
    }
    if (p === '/vibe-loaded.html') {
      const shell = await readFile(resolve(DIST, 'vibe.html'), 'utf8');
      res.setHeader('Content-Type', MIME['.html']);
      res.end(fillReplay(shell, replayData));
      return;
    }
    const rel = p === '/' ? 'index.html' : p.slice(1);
    const file = resolve(DIST, rel);
    if (file.startsWith(DIST + sep) && existsSync(file) && (await stat(file)).isFile()) {
      const ext = extname(file);
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
      if (rel === 'index.html' || rel === 'pack.html') {
        res.end(injectDemo(await readFile(file, 'utf8')));
      } else {
        res.end(await readFile(file));
      }
      return;
    }
    if (p.startsWith('/assets/')) {
      const name = p.slice('/assets/'.length);
      const candidates = [resolve(ROOT, 'site', name), resolve(ROOT, 'site/assets', name)];
      for (const candidate of candidates) {
        if (existsSync(candidate) && (await stat(candidate)).isFile()) {
          res.setHeader('Content-Type', MIME[extname(candidate)] || 'application/octet-stream');
          res.end(await readFile(candidate));
          return;
        }
      }
    }
    res.writeHead(404).end();
  } catch (err) {
    res.writeHead(500).end(String(err));
  }
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const launchOpts = { headless: true, args: ['--no-sandbox'] };
if (process.env.CREDITIA_CHROME_EXECUTABLE) {
  launchOpts.executablePath = process.env.CREDITIA_CHROME_EXECUTABLE;
} else if (!process.env.CI && existsSync('/usr/bin/google-chrome')) {
  try {
    if (!existsSync(chromium.executablePath())) launchOpts.executablePath = '/usr/bin/google-chrome';
  } catch {
    launchOpts.executablePath = '/usr/bin/google-chrome';
  }
}

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
// Color contrast is explicitly out of scope for this ARIA/semantics audit (handled separately).
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_TAGS },
  rules: { 'color-contrast': { enabled: false } },
};

const browser = await chromium.launch(launchOpts);
const failures = [];

async function runAxe(frameOrPage, label) {
  await frameOrPage.addScriptTag({ content: axeSource });
  const results = await frameOrPage.evaluate(async (opts) => {
    return window.axe.run(document, opts);
  }, AXE_OPTIONS);
  const count = results.violations.length;
  console.log(`${count === 0 ? '✓' : '✗'} ${label}: ${count} violation(s) (${results.passes.length} rules passed)`);
  for (const v of results.violations) {
    console.error(`  [${v.impact}] ${v.id}: ${v.help}`);
    for (const node of v.nodes) {
      console.error(`    target: ${node.target.join(', ')}`);
      console.error(`    html:   ${node.html.slice(0, 180)}`);
      console.error(`    summary: ${node.failureSummary}`);
    }
    failures.push({ label, id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length });
  }
}

try {
  // 1. Web App (wall + project switcher)
  const appCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const appPage = await appCtx.newPage();
  await appPage.goto(`${base}/index.html`, { waitUntil: 'networkidle' });
  await appPage.waitForSelector('#board .tile', { timeout: 20000 });
  const appChecks = await appPage.evaluate(() => ({
    h1Count: document.querySelectorAll('h1').length,
    projectAriaLabel: document.querySelector('#project')?.getAttribute('aria-label'),
    viewPressed: [...document.querySelectorAll('#view button')].map((b) => b.getAttribute('aria-pressed')),
    toastRole: document.querySelector('#toast')?.getAttribute('role'),
    toastHidden: document.querySelector('#toast')?.hasAttribute('hidden'),
  }));
  assert.ok(appChecks.h1Count >= 1, 'Web App must expose an <h1>');
  assert.equal(appChecks.projectAriaLabel, null, '#project must not override visible name with aria-label');
  assert.deepEqual(appChecks.viewPressed, ['true', 'false'], '#view buttons must maintain aria-pressed');
  assert.equal(appChecks.toastRole, 'status', '#toast must have role="status"');
  assert.equal(appChecks.toastHidden, false, '#toast must remain mounted without hidden attribute');
  await runAxe(appPage, 'Web App (wall)');
  if (screenshotDir) await appPage.screenshot({ path: join(screenshotDir, 'web-app-wall.png') });

  // Open project switcher and verify combobox + listbox semantics
  await appPage.click('#project');
  await appPage.waitForSelector('#q');
  await appPage.keyboard.press('ArrowDown');
  const menuChecks = await appPage.evaluate(() => {
    const q = document.querySelector('#q');
    const ad = q?.getAttribute('aria-activedescendant');
    const nestedInteractive = document.querySelectorAll('#plist [role="option"] button, #plist [role="option"] a, #plist [role="option"] input').length;
    const moreCount = document.querySelectorAll('#pacts button.more').length;
    return {
      role: q?.getAttribute('role'),
      controls: q?.getAttribute('aria-controls'),
      expanded: q?.getAttribute('aria-expanded'),
      label: q?.getAttribute('aria-label'),
      activeDescendant: ad,
      activeExists: ad ? !!document.getElementById(ad) : false,
      nestedInteractive,
      moreCount,
    };
  });
  assert.equal(menuChecks.role, 'combobox', '#q must have role="combobox"');
  assert.equal(menuChecks.controls, 'plist', '#q must have aria-controls="plist"');
  assert.equal(menuChecks.expanded, 'true', '#q must have aria-expanded="true"');
  assert.ok(menuChecks.label, '#q must have an accessible label');
  assert.ok(menuChecks.activeDescendant && menuChecks.activeExists, 'ArrowDown must update aria-activedescendant to a valid option id');
  assert.equal(menuChecks.nestedInteractive, 0, 'role="option" must not contain nested interactive elements');
  assert.ok(menuChecks.moreCount >= 2, 'Row action buttons must be rendered as siblings outside role="option"');
  await runAxe(appPage, 'Web App (project switcher open)');
  if (screenshotDir) await appPage.screenshot({ path: join(screenshotDir, 'web-app-menu.png') });
  await appCtx.close();

  // 2. Card Pack (sealed + opened)
  const packCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const packPage = await packCtx.newPage();
  await packPage.goto(`${base}/pack.html?project=catnap&style=manga&lang=en`, { waitUntil: 'networkidle' });
  await packPage.waitForSelector('iframe', { timeout: 20000 });
  const packFrame = packPage.frames().find((f) => f !== packPage.mainFrame());
  assert.ok(packFrame, 'Card Pack iframe must mount');
  await packFrame.waitForSelector('#rip', { timeout: 15000 });
  const packChecks = await packFrame.evaluate(() => {
    const notice = document.querySelector('#notice');
    const svgs = [...document.querySelectorAll('.wordmark svg, .pack-brand svg')];
    return {
      noticeDisplay: notice ? getComputedStyle(notice).display : null,
      decorativeSvgs: svgs.every((s) => s.getAttribute('aria-hidden') === 'true' && s.getAttribute('focusable') === 'false'),
    };
  });
  assert.notEqual(packChecks.noticeDisplay, 'none', 'Card Pack #notice must not use display: none');
  assert.equal(packChecks.decorativeSvgs, true, 'Card Pack brand SVGs must be aria-hidden and focusable="false"');
  await runAxe(packFrame, 'Card Pack (sealed)');
  if (screenshotDir) await packPage.screenshot({ path: join(screenshotDir, 'card-pack-sealed.png') });

  await packFrame.click('#rip');
  await packFrame.waitForSelector('#collection:not([hidden])', { timeout: 10000 });
  await runAxe(packFrame, 'Card Pack (opened)');
  if (screenshotDir) await packPage.screenshot({ path: join(screenshotDir, 'card-pack-opened.png') });
  await packCtx.close();

  // 3. Replay (upload view + all 9 loaded scenes)
  const vibeCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const vibePage = await vibeCtx.newPage();
  await vibePage.goto(`${base}/vibe.html`, { waitUntil: 'networkidle' });
  await vibePage.waitForSelector('.upload-view h1', { timeout: 10000 });
  const vibeUploadChecks = await vibePage.evaluate(() => {
    const notice = document.querySelector('#notice');
    const mark = document.querySelector('#creditia-mark svg');
    return {
      noticeDisplay: notice ? getComputedStyle(notice).display : null,
      markHidden: mark?.getAttribute('aria-hidden'),
      markFocusable: mark?.getAttribute('focusable'),
    };
  });
  assert.notEqual(vibeUploadChecks.noticeDisplay, 'none', 'Replay #notice must not use display: none');
  assert.equal(vibeUploadChecks.markHidden, 'true', 'Replay brand SVG must have aria-hidden="true"');
  assert.equal(vibeUploadChecks.markFocusable, 'false', 'Replay brand SVG must have focusable="false"');
  await runAxe(vibePage, 'Replay (upload view)');

  await vibePage.goto(`${base}/vibe-loaded.html`, { waitUntil: 'networkidle' });
  for (let step = 0; step < 9; step++) {
    const label = step < 8 ? `Replay (scene ${step + 1})` : 'Replay (sharing deck)';
    const h1Count = await vibePage.evaluate(() => document.querySelectorAll('h1').length);
    assert.ok(h1Count >= 1, `${label} must expose an <h1>`);
    await runAxe(vibePage, label);
    if (screenshotDir && step === 0) await vibePage.screenshot({ path: join(screenshotDir, 'replay-scene-1.png') });
    if (step < 8) await vibePage.click('footer [data-act="next"]');
  }
  await vibeCtx.close();

  // 4. Landing Page (pre-JS initial HTML + rendered)
  const preJsCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const preJsPage = await preJsCtx.newPage();
  await preJsPage.goto(`${base}/__landing-static.html`, { waitUntil: 'domcontentloaded' });
  await runAxe(preJsPage, 'Landing Page (pre-JS initial HTML)');
  await preJsCtx.close();

  const landCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const landPage = await landCtx.newPage();
  await landPage.goto(`${base}/__landing.html`, { waitUntil: 'domcontentloaded' });
  await landPage.waitForTimeout(300);
  const landChecks = await landPage.evaluate(() => ({
    herodlText: document.querySelector('#herodl')?.textContent?.trim(),
    toastRole: document.querySelector('#toast')?.getAttribute('role'),
    h5Count: document.querySelectorAll('h5').length,
    tabs: [...document.querySelectorAll('#upick [role="tab"]')].map((b) => ({
      id: b.id,
      controls: b.getAttribute('aria-controls'),
      panelRole: document.getElementById(b.getAttribute('aria-controls') || '')?.getAttribute('role'),
      panelLabelledBy: document.getElementById(b.getAttribute('aria-controls') || '')?.getAttribute('aria-labelledby'),
    })),
  }));
  assert.ok(landChecks.herodlText, '#herodl must have discernible link text');
  assert.equal(landChecks.toastRole, 'status', 'Landing page #toast must have role="status"');
  assert.equal(landChecks.h5Count, 0, 'Landing page must not contain skipped <h5> headings');
  for (const tab of landChecks.tabs) {
    assert.ok(tab.id && tab.controls, 'Each #upick tab must have id and aria-controls');
    assert.equal(tab.panelRole, 'tabpanel', `Panel ${tab.controls} must have role="tabpanel"`);
    assert.equal(tab.panelLabelledBy, tab.id, `Panel ${tab.controls} must have aria-labelledby="${tab.id}"`);
  }
  await runAxe(landPage, 'Landing Page (rendered)');
  if (screenshotDir) await landPage.screenshot({ path: join(screenshotDir, 'landing-page.png') });
  await landCtx.close();
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}

if (failures.length > 0) {
  console.error(`\nAccessibility audit failed with ${failures.length} violation group(s).`);
  process.exit(1);
}
console.log('\nAll accessibility audits passed with 0 WCAG 2.2 A/AA violations.');
