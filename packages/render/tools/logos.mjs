// 把 assets/logos/*.svg 收成 src/logos.ts（只留 path 数据），这样 Node 与浏览器都不用读文件。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const MAX_PATH_BYTES = 4096;
const normalizePath = (d) =>
  d
    .replace(/-?(?:\d+\.\d+|\.\d+)/g, (m) => {
      const n = Math.round(Number(m) * 100) / 100;
      return Object.is(n, -0) ? '0' : String(n);
    })
    .replace(/\s+/g, ' ')
    .trim();

const dir = path.join(import.meta.dirname, '../assets/logos');
const out = {};
for (const f of readdirSync(dir)
  .filter((x) => x.endsWith('.svg'))
  .sort()) {
  const s = readFileSync(path.join(dir, f), 'utf8');
  const ds = [...s.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => normalizePath(m[1]));
  const vb = /viewBox="([^"]+)"/.exec(s)?.[1] ?? '0 0 24 24';
  // 有的图标（lobehub、potrace 转出来的）靠 evenodd 挖空，合成一条 path 时要把规则带上
  const rule = /fill-rule="evenodd"|clip-rule="evenodd"/.test(s) ? 'evenodd' : undefined;
  if (ds.length) {
    const d = ds.join(' ');
    const bytes = Buffer.byteLength(d, 'utf8');
    if (bytes > MAX_PATH_BYTES) {
      throw new Error(`Logo path too large: ${f} (${bytes} bytes > ${MAX_PATH_BYTES} bytes)`);
    }
    out[f.replace('.svg', '')] = rule ? { vb, d, rule } : { vb, d };
  }
}
writeFileSync(
  path.join(import.meta.dirname, '../src/logos.ts'),
  '// 由 tools/logos.mjs 从 assets/logos 生成，勿手改。来源见 assets/logos/SOURCES.md\nexport const LOGOS: Record<string, { vb: string; d: string; rule?: "evenodd" }> = ' +
    JSON.stringify(out, null, 0).replace(/},"/g, '},\n  "') +
    ';\n',
);
console.log(Object.keys(out).join(' '));
