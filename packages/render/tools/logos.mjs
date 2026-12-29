// 把 assets/logos/* 收成 src/logos.ts（纯内存数据），这样 Node、浏览器、打包 CLI 都不用读文件。
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '../assets/logos');

// Official agent marks integrated from site/assets/agents/ (28 SVGs + 9 rasters).
// Original unmodified source files stay intact in assets/logos/; provenance in SOURCES.md.
const NORMALIZED_ASSETS = {
  warp: { file: 'warp.svg' },
  augment: { file: 'augment.svg', viewBox: '0 0 512 512' },
  droid: { file: 'droid-mono.svg' },
  'aider-desk': { file: 'aider-desk.png', mask: 'light' },
  deepagents: { file: 'deepagents-mono.svg' },
  dexto: { file: 'dexto.svg' },
  forgecode: { file: 'forgecode.svg' },
  jazz: { file: 'jazz.svg' },
  pochi: { file: 'pochi.svg' },
  astrbot: { file: 'astrbot.svg' },
  reasonix: { file: 'reasonix.svg' },
  'posit-assistant': { file: 'posit-assistant.svg' },
  tinycloud: { file: 'tinycloud.svg' },
  codestudio: { file: 'codestudio.ico', mask: 'alpha' },
  'sarvam-code': { file: 'sarvam-code.svg' },
  autohand: { file: 'autohand.svg' },
  bob: { file: 'bob.svg' },
  'codearts-agent': { file: 'codearts-agent.svg', mask: 'alpha' },
  'cortex-code': { file: 'cortex-code.svg' },
  fx: { file: 'fx.png', mask: 'light' },
  iflow: { file: 'iflow.png', mask: 'dark' },
  kimchi: { file: 'kimchi.svg' },
  mux: { file: 'mux.svg' },
  tabnine: { file: 'tabnine.svg', viewBox: '0 0 25 25' },
  terramind: { file: 'terramind.webp', mask: 'dark' },
  zcode: { file: 'zcode.png', mask: 'light' },
  zenflow: { file: 'zenflow.svg' },
  neovate: { file: 'neovate.png', mask: 'alpha' },
  adal: { file: 'adal.svg' },
  firebender: { file: 'firebender.svg' },
  moxby: { file: 'moxby.png', mask: 'alpha' },
  lingma: { file: 'lingma.svg', mask: 'alpha' },
  rovodev: { file: 'rovodev.svg' },
  kode: { file: 'kode-header.png', mask: 'white', viewBox: '40 50 94 100' },
  eve: { file: 'eve.svg' },
  'inference-sh': { file: 'inference.svg' },
  mcpjam: { file: 'mcpjam.svg', viewBox: '170 270 740 550' },
};

const normalizedFiles = new Set(Object.values(NORMALIZED_ASSETS).map((s) => s.file));
const raw = {};

for (const f of readdirSync(dir)
  .filter((x) => x.endsWith('.svg') && !normalizedFiles.has(x))
  .sort()) {
  const s = readFileSync(path.join(dir, f), 'utf8');
  const ds = [...s.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
  const vb = /viewBox="([^"]+)"/.exec(s)?.[1] ?? '0 0 24 24';
  // 有的图标（lobehub、potrace 转出来的）靠 evenodd 挖空，合成一条 path 时要把规则带上
  const rule = /fill-rule="evenodd"|clip-rule="evenodd"/.test(s) ? 'evenodd' : undefined;
  if (ds.length) raw[f.replace('.svg', '')] = rule ? { vb, d: ds.join(' '), rule } : { vb, d: ds.join(' ') };
}

const py = spawnSync('python3', [path.join(import.meta.dirname, 'normalize-logos.py')], {
  input: JSON.stringify(NORMALIZED_ASSETS),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});
if (py.status !== 0) {
  throw new Error(`normalize-logos.py failed: ${py.stderr || py.error}`);
}
Object.assign(raw, JSON.parse(py.stdout));

const out = Object.fromEntries(
  Object.keys(raw)
    .sort()
    .map((k) => [k, raw[k]]),
);
const header = [
  '// 由 tools/logos.mjs 从 assets/logos 生成，勿手改。来源见 assets/logos/SOURCES.md',
  'export type LogoEntry = { vb: string; d: string; rule?: "evenodd" } | { vb: string; svg: string };',
  'export const LOGOS: Record<string, LogoEntry> = ',
].join('\n');

writeFileSync(
  path.join(import.meta.dirname, '../src/logos.ts'),
  header + JSON.stringify(out, null, 0).replace(/},"/g, '},\n  "') + ';\n',
);
console.log(`${Object.keys(out).length} logos: ${Object.keys(out).join(' ')}`);
