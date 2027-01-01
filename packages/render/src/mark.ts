// creditia 的标志：一个五瓣的星号 *。排版里 * 就是「出处在这儿」，也是各家 AI 标志共同的形。
// 每瓣一个工具色；给了份额，瓣的长短就是各家写了多少，每个项目长出自己的 *。
// App、官网、README、App 图标和作品角落的小章都从这里画。

/** 标准星号的五瓣：Claude Code、Codex、Cursor、Kimi、Grok，从正上方顺时针 */
export const MARK_COLORS = ['#D97757', '#10A37F', '#4C8DF6', '#8C7CFF', '#E8B730'];
const TOOL_COLOR: Record<string, string> = { 'claude-code': '#D97757', codex: '#10A37F', cursor: '#4C8DF6', kimi: '#8C7CFF', grok: '#E8B730' };
/** 未确认和其余工具 */
export const MARK_GREY = '#8A8478';

export interface Petal {
  color: string; /** 相对长度 0–1，默认 1 */ len?: number; /** 0–1，默认 1 */ opacity?: number;
  /** 这一瓣的方向，按圈算（0 是正上方，顺时针）；默认按瓣数等分。App 里两个项目的 * 互相形变时用 */
  at?: number;
}

const f = (n: number) => +n.toFixed(3);

/** 一瓣：尖从中心附近伸出，两条切线收进末端那颗圆 */
function petal(cx: number, cy: number, a: number, len: number, rb: number, gap: number): string {
  const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
  const ox = cx + ux * gap, oy = cy + uy * gap, d = len - gap - rb;
  const bx = ox + ux * d, by = oy + uy * d;
  const th = Math.PI / 2 + Math.asin(Math.min(0.99, rb / d)), pts: number[][] = [[ox, oy]];
  for (let k = 0; k <= 24; k++) { const t = th - (2 * th * k) / 24; pts.push([bx + rb * (Math.cos(t) * ux + Math.sin(t) * px), by + rb * (Math.cos(t) * uy + Math.sin(t) * py)]); }
  return 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z';
}

export interface MarkOpts {
  /** 瓣，默认标准五色 */
  petals?: Petal[];
  /** 单色：每瓣都用 ink，瓣在中心连成一个实心的 * */
  ink?: string;
  cx?: number; cy?: number;
  /** 最长一瓣的长度（24 的画布上） */
  R?: number;
  /** 小尺寸（20px 上下）的光学修正：中心空隙小一点、瓣头圆一点，缩小了不糊 */
  optical?: boolean;
}

/** 只要路径，放进别人的 <svg> / <g> 里 */
export function markPaths(o: MarkOpts = {}): string {
  const { cx = 12, cy = 12, R = 10.7, ink, optical } = o;
  const petals: Petal[] = o.petals ?? MARK_COLORS.map((color) => ({ color }));
  const n = petals.length, gap = ink ? 0 : R * (optical ? 0.035 : 0.07), head = optical ? 0.25 : 0.224;
  // 每瓣占自己的扇区；工具变多时收窄圆头，不合并工具或让相邻瓣盖住彼此。
  const spread = Math.sin(Math.PI / Math.max(2, n));
  return petals.map((p, i) => {
    const len = R * (p.len ?? 1);
    if (len <= gap || p.opacity === 0) return '';
    // 生长动画中圆头也要跟着缩小，让尖端始终处于圆外，切线才有实数解。
    const rb = Math.min(R * head * Math.sqrt(p.len ?? 1), (len - gap) * spread / (1 + spread));
    const op = p.opacity != null && p.opacity < 1 ? ` fill-opacity="${+p.opacity.toFixed(3)}"` : '';
    const a = -Math.PI / 2 + 2 * Math.PI * (p.at ?? i / n);
    return `<path d="${petal(cx, cy, a, len, rb, gap)}" fill="${ink ?? p.color}"${op}/>`;
  }).join('');
}

export function markSvg(o: MarkOpts & { size?: number } = {}): string {
  const s = o.size ? ` width="${o.size}" height="${o.size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${s}>${markPaths(o)}</svg>`;
}

export const toolColor = (tool: string) => TOOL_COLOR[tool] ?? MARK_GREY;

/**
 * 一个项目自己的 *：各工具按行数排，最多的在正上方，顺时针递减；
 * 每个有贡献的工具都保留一瓣；瓣长按相对行数开方，再留出短瓣的可见长度。
 * 不到五个工具时补几瓣淡灰的短瓣，形还是一个 *。
 * 作品里用这个风格自己的颜色（color），App 里用工具色。
 */
export function sharePetals(tools: { tool: string; lines: number; color?: string }[], grey = MARK_GREY): Petal[] {
  const by = new Map<string, { lines: number; color?: string }>();
  for (const t of tools) if (t.lines > 0) { const e = by.get(t.tool); by.set(t.tool, { lines: (e?.lines ?? 0) + t.lines, color: e?.color ?? t.color }); }
  const list = [...by].sort((a, b) => b[1].lines - a[1].lines);
  const max = list[0]?.[1].lines ?? 0;
  const out: Petal[] = list.map(([k, v]) => ({ color: v.color ?? toolColor(k), len: 0.46 + 0.54 * Math.sqrt(v.lines / max) }));
  while (out.length < 5) out.push({ color: grey, len: 0.42, opacity: 0.35 });
  return out;
}

/** 极简 Inter 500 字标 "creditia" 的矢量路径（16px 字号，基线 y=18，宽约 69px），不依赖运行时字体 */
const WORDMARK_PATH = 'M4.83 18.18Q3.59 18.18 2.68 17.62 1.77 17.05 1.26 16.04 .75 15.02 .75 13.68 .75 12.32 1.26 11.3 1.77 10.28 2.68 9.72 3.59 9.16 4.83 9.16 5.51 9.16 6.1 9.33 6.7 9.51 7.18 9.84 7.66 10.17 7.99 10.65 8.32 11.13 8.48 11.73L6.85 12.13Q6.77 11.79 6.59 11.51 6.41 11.23 6.15 11.03 5.9 10.83 5.57 10.72 5.23 10.61 4.84 10.61 4.05 10.61 3.53 11.03 3.01 11.45 2.75 12.14 2.5 12.84 2.5 13.68 2.5 14.52 2.75 15.21 3.01 15.9 3.53 16.31 4.05 16.73 4.84 16.73 5.24 16.73 5.58 16.61 5.91 16.5 6.18 16.29 6.45 16.09 6.62 15.79 6.8 15.5 6.88 15.15L8.51 15.54Q8.35 16.16 8.02 16.64 7.68 17.13 7.2 17.48 6.72 17.82 6.12 18 5.52 18.18 4.83 18.18ZM12.19 18V9.27H13.85V10.67H13.95Q14.19 9.95 14.79 9.55 15.39 9.14 16.16 9.14 16.32 9.14 16.53 9.15 16.75 9.16 16.89 9.19V10.83Q16.79 10.8 16.53 10.77 16.26 10.73 15.99 10.73 15.39 10.73 14.92 10.98 14.44 11.23 14.18 11.68 13.91 12.12 13.91 12.7V18H12.19ZM23.64 18.18Q22.35 18.18 21.41 17.63 20.48 17.07 19.97 16.06 19.47 15.05 19.47 13.7 19.47 12.35 19.96 11.33 20.46 10.3 21.37 9.73 22.27 9.16 23.49 9.16 24.24 9.16 24.94 9.4 25.63 9.65 26.19 10.17 26.74 10.7 27.06 11.53 27.39 12.36 27.39 13.55V14.16H20.43V12.88H26.51L25.7 13.3Q25.7 12.49 25.45 11.88 25.2 11.27 24.71 10.92 24.23 10.58 23.49 10.58 22.76 10.58 22.25 10.93 21.73 11.28 21.46 11.86 21.19 12.43 21.19 13.11V13.98Q21.19 14.88 21.5 15.5 21.81 16.13 22.37 16.44 22.92 16.76 23.65 16.76 24.14 16.76 24.53 16.62 24.92 16.48 25.21 16.21 25.49 15.93 25.64 15.52L27.26 15.91Q27.05 16.58 26.55 17.09 26.05 17.61 25.31 17.89 24.58 18.18 23.64 18.18ZM34.32 18.17Q33.26 18.17 32.43 17.63 31.6 17.09 31.13 16.07 30.67 15.06 30.67 13.66 30.67 12.23 31.14 11.23 31.62 10.22 32.45 9.69 33.28 9.16 34.32 9.16 35.13 9.16 35.63 9.43 36.13 9.7 36.41 10.05 36.69 10.41 36.84 10.69H36.93V6.36H38.65V18H36.98V16.63H36.84Q36.69 16.91 36.4 17.27 36.11 17.63 35.61 17.9 35.11 18.17 34.32 18.17ZM34.7 16.71Q35.43 16.71 35.94 16.32 36.44 15.93 36.7 15.24 36.96 14.55 36.96 13.64 36.96 12.73 36.7 12.05 36.45 11.38 35.94 11 35.44 10.62 34.7 10.62 33.94 10.62 33.44 11.02 32.93 11.41 32.68 12.1 32.42 12.78 32.42 13.64 32.42 14.51 32.68 15.2 32.94 15.9 33.45 16.3 33.95 16.71 34.7 16.71ZM42.76 18V9.27H44.48V18H42.76ZM43.63 7.93Q43.18 7.93 42.87 7.63 42.55 7.34 42.55 6.91 42.55 6.48 42.87 6.19 43.18 5.89 43.63 5.89 44.08 5.89 44.4 6.19 44.72 6.48 44.72 6.91 44.72 7.34 44.4 7.63 44.08 7.93 43.63 7.93ZM52.33 9.27V10.66H47.59V9.27H52.33ZM48.87 7.19H50.59V15.64Q50.59 16.16 50.81 16.41 51.03 16.66 51.54 16.66 51.67 16.66 51.89 16.63 52.11 16.59 52.27 16.56L52.57 17.94Q52.3 18.03 51.98 18.07 51.67 18.12 51.37 18.12 50.18 18.12 49.52 17.5 48.87 16.89 48.87 15.78V7.19ZM55.84 18V9.27H57.56V18H55.84ZM56.71 7.93Q56.26 7.93 55.94 7.63 55.63 7.34 55.63 6.91 55.63 6.48 55.94 6.19 56.26 5.89 56.71 5.89 57.15 5.89 57.47 6.19 57.79 6.48 57.79 6.91 57.79 7.34 57.47 7.63 57.15 7.93 56.71 7.93ZM64.12 18.2Q63.29 18.2 62.62 17.89 61.94 17.58 61.55 16.98 61.16 16.39 61.16 15.53 61.16 14.79 61.45 14.31 61.73 13.84 62.22 13.55 62.71 13.27 63.31 13.13 63.9 12.99 64.52 12.92 65.3 12.83 65.78 12.77 66.26 12.71 66.49 12.57 66.73 12.44 66.73 12.13V12.09Q66.73 11.59 66.54 11.26 66.35 10.92 65.98 10.74 65.61 10.55 65.05 10.55 64.48 10.55 64.07 10.73 63.66 10.91 63.41 11.18 63.15 11.45 63.03 11.75L61.41 11.33Q61.71 10.55 62.26 10.07 62.82 9.59 63.54 9.38 64.26 9.16 65.02 9.16 65.55 9.16 66.15 9.28 66.74 9.41 67.26 9.73 67.79 10.06 68.12 10.66 68.44 11.25 68.44 12.2V18H66.78V16.8H66.69Q66.52 17.14 66.19 17.46 65.85 17.78 65.34 17.99 64.83 18.2 64.12 18.2ZM64.5 16.81Q65.2 16.81 65.7 16.54 66.2 16.27 66.47 15.81 66.73 15.36 66.73 14.85V13.73Q66.64 13.83 66.38 13.9 66.12 13.98 65.78 14.04 65.44 14.09 65.13 14.13 64.82 14.17 64.62 14.2 64.13 14.26 63.73 14.41 63.33 14.55 63.09 14.83 62.85 15.1 62.85 15.55 62.85 15.97 63.06 16.25 63.28 16.53 63.65 16.67 64.01 16.81 64.5 16.81Z';

/** 导出装裱层右下角统一品牌落款：复用星号路径与 creditia 极简字标，自动适配深浅底色 */
export function watermarkSvg(W: number, H: number, ink: string, opacity: number): string {
  const scale = Math.max(0.72, Math.min(1.35, Math.min(W, H) / 1080));
  const wordW = 69 * scale, wordH = 18 * scale;
  const markSize = 15.5 * scale, gap = 6 * scale;
  const padX = Math.max(18, Math.round(W * 0.026));
  const padY = Math.max(12, Math.round(H * 0.018));
  const right = W - padX, bottom = H - padY;
  const wordX = right - wordW, wordY = bottom - wordH;
  const markX = wordX - gap - markSize, markY = wordY + 3.2 * scale;
  return `<g data-creditia-watermark="true" opacity="${+opacity.toFixed(2)}"><g transform="translate(${f(markX)} ${f(markY)}) scale(${f(markSize / 24)})">${markPaths({ ink, optical: true })}</g><g transform="translate(${f(wordX)} ${f(wordY)}) scale(${f(scale)})"><path d="${WORDMARK_PATH}" fill="${ink}"/></g></g>`;
}
