import type { Model } from '../packages/render/src/data.ts';

// 顺序对应代码地图的颜色和动画。工具与未确认行都沿用全部新增行作分母。
export const MAP_KEYS = ['claude-code', 'codex', 'cursor', 'kimi', 'grok', 'unattributed'];

export function mapShares(model: Model) {
  return MAP_KEYS.map((key) => {
    const row = model.all.find((r) => r.key === key);
    if (!row || !Number.isFinite(row.pct) || row.pct <= 0) {
      throw new Error('Missing or invalid code map share: ' + key + ' (' + model.lang + ')');
    }
    return { key, name: row.name, pct: Number(row.pct.toFixed(1)), model: row.models[0]?.name ?? '' };
  });
}
