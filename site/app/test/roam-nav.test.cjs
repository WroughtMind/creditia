const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadRoamNav() {
  const source = fs.readFileSync(require.resolve('../src/roam-nav.ts'), 'utf8').replace(/^export /gm, '');
  const ctx = vm.createContext({});
  vm.runInContext(
    ts.transpile(source, { target: ts.ScriptTarget.ES2022 }) +
      '\nglobalThis.roamNavSnapshot = roamNavSnapshot; globalThis.mapPointToWorld = mapPointToWorld; globalThis.pieceJumpTarget = pieceJumpTarget;',
    ctx,
  );
  return ctx;
}

test('roamNavSnapshot projects origin, viewport, and rendered columns within 0-100% bounds', () => {
  const { roamNavSnapshot } = loadRoamNav();
  const snap = roamNavSnapshot({
    x: 400,
    y: 200,
    vw: 1200,
    vh: 800,
    originX: -100,
    originY: -96,
    pitch: 500,
    colWidth: 444,
    columns: [
      { col: -1, top: 0, bottom: 900 },
      { col: 0, top: 120, bottom: 1100 },
      { col: 1, top: -200, bottom: 850 },
    ],
  });
  assert.deepEqual([...snap.colRange], [-1, 1]);
  assert.equal(snap.dx, 1);
  assert.equal(snap.dy, 0);
  assert.equal(snap.columns.length, 3);
  assert.ok(snap.viewport.left >= 0 && snap.viewport.left <= 100);
  assert.ok(snap.viewport.top >= 0 && snap.viewport.top <= 100);
  assert.ok(snap.origin.left >= 0 && snap.origin.left <= 100);
  assert.ok(snap.origin.top >= 0 && snap.origin.top <= 100);
});

test('mapPointToWorld inverts minimap coordinates to center the viewport at the clicked world point', () => {
  const { mapPointToWorld } = loadRoamNav();
  const bounds = { minX: -1000, maxX: 3000, minY: -500, maxY: 1500 };
  const [tx, ty] = mapPointToWorld(0.5, 0.5, bounds, 1200, 800);
  // Center of bounds is (1000, 500); top-left of 1200x800 viewport centered there is (400, 100)
  assert.equal(tx, 400);
  assert.equal(ty, 100);

  // Clamps out-of-range clicks
  const [minTx, minTy] = mapPointToWorld(-0.5, 2, bounds, 1200, 800);
  assert.equal(minTx, -1000 - 600);
  assert.equal(minTy, 1500 - 400);
});

test('pieceJumpTarget centers the target column horizontally and leaves top-bar clearance vertically', () => {
  const { pieceJumpTarget } = loadRoamNav();
  const [tx, ty] = pieceJumpTarget(2, 500, 444, 180, 1200);
  // Column 2 center = 2 * 500 + 222 = 1222; tx = 1222 - 600 = 622; ty = 180 - 96 = 84
  assert.equal(tx, 622);
  assert.equal(ty, 84);
});
