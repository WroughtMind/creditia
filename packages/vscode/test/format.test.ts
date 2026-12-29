import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harnessColor, harnessDisplayName } from '../src/brands.ts';
import {
  createGutterSvgDataUri,
  formatHoverMarkdown,
  formatInlineLabel,
  formatUnsavedHoverMarkdown,
  isAiAttributed,
} from '../src/format.ts';
import type { LineBlame } from '../src/types.ts';

const baseLine: LineBlame = {
  line: 12,
  contributor: 'a:claude-code/claude-opus-4-6',
  harness: 'claude-code',
  model: 'claude-opus-4-6',
  name: null,
  evidence: 'verified',
  commit: 'abcdef1234',
  date: '2026-06-01',
  subject: 'Add whole-file blame',
  unit: 'pr:42',
  unitTitle: 'VS Code extension',
  session: 'sess-99',
  sessionTime: 1780315200,
};

test('formatHoverMarkdown renders all provenance fields when present', () => {
  const md = formatHoverMarkdown(baseLine, 0);
  assert.match(md, /Claude Code/);
  assert.match(md, /`claude-code`/);
  assert.match(md, /`claude-opus-4-6`/);
  assert.match(md, /Verified/);
  assert.match(md, /`abcdef1234` \(2026-06-01\)/);
  assert.match(md, /Add whole\\-file blame/);
  assert.match(md, /`pr:42` — VS Code extension/);
  assert.match(md, /`sess-99`/);
});

test('formatHoverMarkdown omits hidden subject and unitTitle when hide_titles produces empty strings', () => {
  const hidden: LineBlame = {
    ...baseLine,
    subject: '',
    unitTitle: '',
  };
  const md = formatHoverMarkdown(hidden, 0);
  assert.doesNotMatch(md, /\*\*Subject:\*\*/);
  assert.match(md, /- \*\*Unit:\*\* `pr:42`$/m);
});

test('formatInlineLabel and isAiAttributed handle AI, human, and unattributed lines', () => {
  assert.equal(isAiAttributed(baseLine), true);
  assert.equal(
    formatInlineLabel(baseLine, false),
    '  ✦ Claude Code · claude-opus-4-6 · verified · abcdef1234',
  );

  const unattr: LineBlame = {
    ...baseLine,
    contributor: 'unattributed',
    harness: null,
    model: null,
    evidence: 'unattributed',
  };
  assert.equal(isAiAttributed(unattr), false);
  assert.equal(formatInlineLabel(unattr, false), null);
  assert.equal(formatInlineLabel(unattr, true), '  Unattributed · abcdef1234');
  assert.match(formatUnsavedHoverMarkdown(), /Unsaved edits/);
});

test('brands and gutter SVG data URI work for known, overridden, and unknown harnesses', () => {
  assert.equal(harnessDisplayName('claude-code'), 'Claude Code');
  assert.equal(harnessDisplayName('custom-bot'), 'custom-bot');
  assert.equal(harnessColor('claude-code'), '#D97757');
  assert.equal(harnessColor('claude-code', { 'claude-code': '#112233' }), '#112233');
  assert.match(harnessColor('unknown-agent-xyz'), /^#[0-9A-Fa-f]{6}$/);

  const uri = createGutterSvgDataUri('#10A37F');
  assert.ok(uri.startsWith('data:image/svg+xml;base64,'));
  const decoded = Buffer.from(uri.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
  assert.ok(decoded.includes('fill="#10A37F"'));
});
