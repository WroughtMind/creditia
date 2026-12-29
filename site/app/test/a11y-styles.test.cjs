const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const css = readFileSync(resolve(__dirname, '../src/style.css'), 'utf8');

test('style.css defines forced-colors borders and Highlight selection states for custom controls', () => {
  const match = css.match(/@media\s*\(forced-colors:\s*active\)\s*\{([\s\S]*)\}\s*$/);
  assert.ok(match, 'expected @media (forced-colors: active) block in site/app/src/style.css');
  const block = match[1];

  assert.match(block, /\.sw button,\s*#sheet \.switch\s*\{[^}]*border:[^}]*ButtonBorder/);
  assert.match(block, /\.sw\.on button,\s*#sheet \.switch\[aria-checked="true"\]\s*\{[^}]*Highlight/);
  assert.match(block, /#welcome input\[type=checkbox\]\s*\{[^}]*border:[^}]*ButtonBorder/);
  assert.match(block, /#welcome input\[type=checkbox\]:checked\s*\{[^}]*Highlight/);
  assert.match(block, /#sheet \.logos button\s*\{[^}]*border:[^}]*ButtonBorder/);
  assert.match(block, /#sheet \.logos button\[aria-checked="true"\]\s*\{[^}]*Highlight/);
});
