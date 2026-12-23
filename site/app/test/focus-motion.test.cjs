const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const source = fs.readFileSync(require.resolve('../src/focus-motion.ts'), 'utf8').replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const scrollSource = fs.readFileSync(require.resolve('../../../packages/render/src/scroll-motion.ts'), 'utf8').replace(/^export /gm, '');
const art = { w: 100, h: 100, bg: '#000' };
function scene({ reduced = false, decode = async () => {} } = {}) {
  const classes = new Set(), children = [], urls = new Set(), revoked = [], tasks = new Map(), errors = [], placed = [], animations = [];
  const listeners = new Set(), media = { matches: reduced, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f) };
  let seq = 0;
  const root = { parentElement: { scrollTop: 0, scrollHeight: 500 }, classList: { add: (...xs) => xs.forEach(x => classes.add(x)), remove: (...xs) => xs.forEach(x => classes.delete(x)) }, appendChild(e) { children.push(e); e.parent = this; } };
  const element = () => ({ style: {}, appendChild(e) { this.image = e; }, remove() { const at = children.indexOf(this); if (at !== -1) children.splice(at, 1); } });
  const ctx = vm.createContext({ AbortController, Error, matchMedia: () => media,
    URL: { createObjectURL: () => { const u = 'blob:' + ++seq; urls.add(u); return u; }, revokeObjectURL: u => { revoked.push(u); urls.delete(u); } },
    Image: class { constructor() { Object.assign(this, element()); } decode() { return decode(); } animate(keys, options) { const a = { keys, options, cancelled: false, paused: false, cancel() { this.cancelled = true; }, pause() { this.paused = true; }, play() { this.paused = false; } }; animations.push(a); return a; } },
    document: { createElement: element },
    requestAnimationFrame: f => { const id = ++seq; tasks.set(id, f); return id; }, cancelAnimationFrame: id => tasks.delete(id),
  });
  vm.runInContext(ts.transpile(scrollSource + '\n' + source, { target: ts.ScriptTarget.ES2022 }), ctx);
  return { ctx, root, classes, children, urls, revoked, errors, listeners, media, animations, placed,
    play: (frames, a = art, scrollPreview) => ctx.playFocusMotion(root, a, {}, frames, 1600, size => placed.push(size), e => errors.push(e), scrollPreview),
    frame(now) { const entries = [...tasks.values()]; tasks.clear(); entries.forEach(f => f(now)); },
  };
}

test('focus stays static until frames are decoded, plays once, then frees every animation URL', async () => {
  const s = scene(), ready = deferred();
  s.play(() => ready.promise);
  assert.equal(s.children.length, 0);
  ready.resolve([{}, {}, {}]); await tick();
  assert.equal(s.children.length, 0);
  s.frame(100); assert.equal(s.children.length, 1); assert(s.classes.has('motion-playing'));
  s.frame(1000); assert.equal(s.children.length, 1);
  s.frame(1700); assert.equal(s.children.length, 0); assert.equal(s.urls.size, 0);
  assert.equal(s.revoked.length, 3); assert.equal(s.listeners.size, 0);
  assert.equal(s.errors.length, 0); assert.equal(s.placed.at(-1), art);
});

test('cancelling a pending animation aborts its renderer and ignores its late result', async () => {
  const s = scene(), ready = deferred(); let signal;
  const stop = s.play(input => { signal = input; return ready.promise; });
  stop(); assert(signal.aborted);
  ready.resolve([{}, {}]); await tick(); s.frame(1);
  assert.equal(s.urls.size, 0); assert.equal(s.children.length, 0); assert.equal(s.errors.length, 0);
});

test('cancelling while images decode releases their URLs once and never starts playback', async () => {
  const decoding = deferred(), s = scene({ decode: () => decoding.promise });
  const stop = s.play(async () => [{}, {}]); await tick();
  assert.equal(s.urls.size, 2); stop(); stop();
  assert.equal(s.urls.size, 0); assert.equal(s.revoked.length, 2);
  decoding.resolve(); await tick(); s.frame(1);
  assert.equal(s.children.length, 0); assert.equal(s.errors.length, 0);
});

test('decode and renderer errors retain static content and reach the error handler', async () => {
  for (const decode of [false, true]) {
    const error = new Error(decode ? 'decode failed' : 'render failed');
    const s = scene({ decode: async () => { if (decode) throw error; } });
    s.play(async () => { if (!decode) throw error; return [{}, {}]; }); await tick();
    assert.equal(s.errors[0], error); assert.equal(s.urls.size, 0); assert.equal(s.children.length, 0); assert.equal(s.listeners.size, 0);
  }
});

test('reduced motion never requests frames and changing the preference stops an active animation', async () => {
  const reduced = scene({ reduced: true });
  reduced.play(() => { throw new Error('must not generate'); });
  assert.equal(reduced.listeners.size, 0); assert.equal(reduced.urls.size, 0);
  const s = scene(); s.play(async () => [{}, {}]); await tick(); s.frame(1);
  s.media.matches = true; [...s.listeners].forEach(f => f());
  assert.equal(s.children.length, 0); assert.equal(s.urls.size, 0);
});

test('scrolling credits use the existing long image and authored duration without generating frames', async () => {
  const s = scene(), scroll = { ...art, h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 150, secs: 12, keys: [{ offset: 0, y: 0 }, { offset: 0.3, y: 100 }, { offset: 0.5, y: 100 }, { offset: 1, y: 350 }] } };
  s.play(() => { throw new Error('scroll must not generate frames'); }, scroll); await tick();
  assert.equal(s.animations[0].options.duration, 12000);
  assert.equal(s.animations[0].keys.at(-1).transform, 'translateY(-70%)');
  assert.equal(s.animations[0].keys[1].transform, s.animations[0].keys[2].transform);
  assert.equal(s.animations[0].keys[2].offset, 0.5);
  assert(s.classes.has('motion-scroll')); assert.equal(s.urls.size, 1);
  s.animations[0].onfinish();
  assert.equal(s.urls.size, 0); assert.equal(s.children.length, 0); assert.equal(s.placed.at(-1), scroll);
  assert.equal(s.root.parentElement.scrollTop, 500);
});

test('a queued scroll finish cannot move a replacement artwork after cancellation', async () => {
  const s = scene(), scroll = { ...art, h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 150, secs: 12, keys: [{ offset: 0, y: 0 }, { offset: 0.3, y: 100 }, { offset: 0.5, y: 100 }, { offset: 1, y: 350 }] } };
  const stop = s.play(async () => [], scroll); await tick();
  const finish = s.animations[0].onfinish;
  stop(); finish();
  assert.equal(s.root.parentElement.scrollTop, 0);
  assert.equal(s.revoked.length, 1);
});

test('animation workers are isolated, cancellable, and preserve their request preferences', async () => {
  const kits = fs.readFileSync(require.resolve('../src/kits.ts'), 'utf8');
  const part = kits.slice(kits.indexOf('function framesAway'), kits.indexOf('const classicKits')).replace('import.meta.url', JSON.stringify('file:///kits.ts'));
  const workers = [];
  const ctx = vm.createContext({ AbortController, DOMException, Error, URL, Worker: class {
    constructor() { workers.push(this); } postMessage(job) { this.job = structuredClone(job); } terminate() { this.stopped = true; }
  } });
  vm.runInContext(ts.transpile(part, { target: ts.ScriptTarget.ES2022 }), ctx);
  const abort = new AbortController(), prefs = { group: 'model', named: false }, raw = { project: { name: 'original' } };
  const first = ctx.framesAway(raw, 'minimal-light', 'zh', 'share', 'bars', true, prefs, true, abort.signal);
  const exportFrames = ctx.framesAway(raw, 'minimal-light', 'en', 'share', 'bars', true, prefs, false);
  raw.project.name = 'changed'; prefs.named = true;
  assert.equal(workers[0].job.raw.project.name, 'original'); assert.equal(workers[0].job.named, false);
  const cancelled = assert.rejects(first, { name: 'AbortError' }); abort.abort(); await cancelled;
  assert(workers[0].stopped); assert(!workers[1].stopped);
  workers[1].onmessage({ data: { frames: [art] } }); assert.equal((await exportFrames)[0], art); assert(workers[1].stopped);
});


test('material scroll uses actual display width and releases a late prepared canvas on cancellation', async () => {
  const s = scene(), preparing = deferred(), calls = []; let destroyed = 0;
  s.root.clientWidth = 800; s.ctx.devicePixelRatio = 2;
  s.ctx.scrollAtlas = () => ({ svg: 'atlas', originalW: 100, originalH: 500, layers: [] });
  s.ctx.prepareScrollCanvas = (blob, atlas, motion, width, signal) => { calls.push({ width, signal }); return preparing.promise; };
  const a = { ...art, svg: '<svg/>', h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 60, secs: 12, keys: [], material: { style: 'cutout', layers: [] } } };
  const stop = s.play(() => { throw Error('material scroll must not generate per-frame SVG'); }, a, async svg => { assert.equal(svg, 'atlas'); return {}; });
  await tick(); assert.equal(calls[0].width, 1600, 'no arbitrary 960px cap on a visible HiDPI artwork');
  stop(); assert.equal(calls[0].signal.aborted, true);
  preparing.resolve({ canvas: {}, destroy() { destroyed++; } }); await tick(); s.frame(1);
  assert.equal(destroyed, 1); assert.equal(s.children.length, 0); assert.equal(s.errors.length, 0);
  assert.equal(s.root.parentElement.scrollTop, 0, 'a cancelled late result must not scroll its replacement');
});

test('material scroll paints the shared timeline once and restores the static long artwork at completion', async () => {
  const s = scene(), progress = []; let destroyed = 0, layouts = 0;
  s.root.clientWidth = 700;
  s.ctx.scrollAtlas = () => ({ svg: 'atlas', originalW: 100, originalH: 500, layers: [] });
  s.ctx.prepareScrollCanvas = async () => ({ canvas: {}, paint(p) { progress.push(p); }, destroy() { destroyed++; } });
  const a = { ...art, svg: '<svg/>', h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 60, secs: 2, keys: [], material: { style: 'cutout', layers: [] } } };
  s.play(() => { throw Error('must not generate frames'); }, a, async () => { layouts++; return {}; }); await tick();
  s.frame(100); s.frame(1100); s.frame(2100);
  assert.deepEqual(progress, [0, .5, 1]); assert.equal(layouts, 1); assert.equal(destroyed, 1);
  assert.equal(s.children.length, 0); assert.equal(s.placed.at(-1), a); assert.equal(s.root.parentElement.scrollTop, 500);
});

test('playFocusMotion controller pauses and resumes frame sequence without timer drift', async () => {
  const s = scene();
  const ctrl = s.play(async () => [{}, {}, {}, {}]);
  await tick();
  s.frame(100);
  s.frame(500); // elapsed = 400ms (frame 1)
  const shownBeforePause = s.children[0];
  ctrl.pause();
  assert.equal(ctrl.paused, true);
  assert.equal(ctrl.stopped, false);
  // While paused, no rAF is scheduled
  s.frame(5000);
  assert.equal(s.children[0], shownBeforePause);
  // Resume after a long pause; elapsed should remain 400ms, not jump past 1600ms
  ctrl.resume();
  assert.equal(ctrl.paused, false);
  s.frame(5000); // sets lastNow=5000, elapsed still 400ms
  assert.equal(ctrl.stopped, false);
  assert.equal(s.children.length, 1);
  s.frame(5800); // elapsed = 1200ms
  assert.equal(ctrl.stopped, false);
  s.frame(6200); // elapsed = 1600ms -> completes
  assert.equal(ctrl.stopped, true);
});

test('playFocusMotion controller pauses and resumes WAAPI scroll and material scroll without drift', async () => {
  const s1 = scene(), scroll = { ...art, h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 150, secs: 12, keys: [{ offset: 0, y: 0 }, { offset: 1, y: 350 }] } };
  const c1 = s1.play(async () => [], scroll);
  await tick();
  assert.equal(c1.toggle(), true);
  assert.equal(s1.animations[0].paused, true);
  assert.equal(c1.toggle(), false);
  assert.equal(s1.animations[0].paused, false);
  c1.stop();
  assert.equal(c1.stopped, true);

  const s2 = scene(), progress = [];
  s2.root.clientWidth = 500;
  s2.ctx.scrollAtlas = () => ({ svg: 'atlas', originalW: 100, originalH: 500, layers: [] });
  s2.ctx.prepareScrollCanvas = async () => ({ canvas: {}, paint(p) { progress.push(p); }, destroy() {} });
  const mat = { ...art, svg: '<svg/>', h: 500, motion: { kind: 'scroll', viewW: 100, viewH: 60, secs: 2, keys: [], material: { style: 'cutout', layers: [] } } };
  const c2 = s2.play(async () => [], mat, async () => ({}));
  await tick();
  s2.frame(100);  // elapsed = 0 -> p = 0
  s2.frame(1100); // elapsed = 1000 -> p = 0.5
  c2.pause();
  s2.frame(9000); // paused: ignored
  c2.resume();
  s2.frame(9000); // lastNow = 9000, elapsed still 1000 -> p = 0.5
  s2.frame(10000); // elapsed = 2000 -> p = 1
  assert.deepEqual(progress, [0, 0.5, 0.5, 1]);
  assert.equal(c2.stopped, true);
});
