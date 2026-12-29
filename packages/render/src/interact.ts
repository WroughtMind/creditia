// 作品上的悬停交互：App 和导出的 HTML 用同一份代码。
// 画面是一张 SVG；交互层是盖在上面的一层透明区域（hits），悬停时显示提示、同一贡献方的区域一起亮起。

export interface HitLike { x: number; y: number; w: number; h: number; k?: string; t: string; d?: string[] }

export const INTERACT_CSS = `
.ct-art{position:relative;display:inline-block;line-height:0}
.ct-art>svg{display:block;width:100%;height:auto}
.ct-hits{position:absolute;inset:0}
.ct-hit{position:absolute;appearance:none;-webkit-appearance:none;border:0;margin:0;padding:0;background:transparent;font:inherit;color:inherit;border-radius:10px;transition:box-shadow .18s ease,background-color .18s ease;cursor:default}
.ct-hit:focus{outline:none}
.ct-hit.on{box-shadow:0 0 0 1.5px rgba(255,255,255,.95),0 0 0 3px rgba(0,0,0,.35);background:rgba(255,255,255,.06)}
.ct-hit:focus-visible{outline:none;box-shadow:0 0 0 2px rgba(255,255,255,.95),0 0 0 4px rgba(0,0,0,.65);background:rgba(255,255,255,.08)}
.ct-hit.kin{box-shadow:0 0 0 1px rgba(255,255,255,.55),0 0 0 2px rgba(0,0,0,.18)}
.ct-tip{position:fixed;z-index:50;pointer-events:none;min-width:180px;max-width:320px;padding:10px 12px 11px;border-radius:14px;
  font:12.5px/1.5 Inter,-apple-system,"PingFang SC","Noto Sans SC",sans-serif;color:#F5F5F4;
  background:rgba(18,18,18,.92);backdrop-filter:blur(18px) saturate(1.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);
  box-shadow:0 10px 30px rgba(0,0,0,.28),inset 0 0 0 1px rgba(255,255,255,.14);opacity:0;transform:translateY(4px);transition:opacity .14s,transform .14s}
@supports (backdrop-filter:blur(18px)) or (-webkit-backdrop-filter:blur(18px)){.ct-tip{background:rgba(18,18,18,.78)}}
.ct-tip.on{opacity:1;transform:none;pointer-events:auto}
.ct-tip b{display:block;font-weight:600;font-size:13px;margin-bottom:3px}
.ct-tip span{display:block;color:rgba(245,245,244,.72)}
@media (forced-colors: active){.ct-hit.on{outline:2px solid Highlight}.ct-hit.kin{outline:1px dashed CanvasText}.ct-tip{border:1px solid CanvasText}}
`;

export interface TipController {
  timer: ReturnType<typeof setTimeout> | null;
  hovered: boolean;
  focused: HTMLElement | null;
  owner: unknown;
  cleanup: (() => void) | null;
  clear: () => void;
  hide: () => void;
  scheduleHide: (fn?: () => void) => void;
}

/** 提示框跟着指针或焦点元素，靠近窗口边缘时翻到另一侧 */
export function placeTip(tip: HTMLElement, x: number, y: number) {
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let tx = x + 16, ty = y + 18;
  if (tx + tw > innerWidth - 8) tx = x - tw - 16;
  if (ty + th > innerHeight - 8) ty = y - th - 18;
  if (tx < 8) tx = 8;
  if (ty < 8) ty = 8;
  tip.style.left = tx + 'px'; tip.style.top = ty + 'px';
}

/** 获取或创建共享 .ct-tip，并绑定悬停保持与 Escape 关闭能力（供 App 顶栏等外部触发器复用） */
export function ensureTip(): HTMLElement & { _ct: TipController } {
  let tip = document.querySelector('.ct-tip') as (HTMLElement & { _ct?: TipController }) | null;
  if (!tip) {
    tip = document.createElement('div') as HTMLElement & { _ct?: TipController };
    tip.className = 'ct-tip';
    document.body.appendChild(tip);
  }
  if (!tip.id) tip.id = 'ct-tip';
  tip.setAttribute('role', 'tooltip');
  if (!tip.classList.contains('on')) tip.setAttribute('aria-hidden', 'true');
  if (!tip._ct) {
    const t = tip;
    const ct: TipController = {
      timer: null,
      hovered: false,
      focused: null,
      owner: null,
      cleanup: null,
      clear() { if (ct.timer !== null) { clearTimeout(ct.timer); ct.timer = null; } },
      hide() {
        ct.clear();
        ct.hovered = false;
        ct.focused = null;
        ct.owner = null;
        t.classList.remove('on');
        t.setAttribute('aria-hidden', 'true');
        const fn = ct.cleanup; ct.cleanup = null; fn?.();
      },
      scheduleHide(fn) {
        ct.clear();
        ct.timer = setTimeout(() => {
          ct.timer = null;
          if (!ct.hovered) (fn ?? ct.hide)();
        }, 150);
      },
    };
    t.addEventListener('mouseenter', () => { ct.hovered = true; ct.clear(); });
    t.addEventListener('mouseleave', () => {
      ct.hovered = false;
      ct.scheduleHide(() => { if (!ct.focused) ct.hide(); });
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && t.classList.contains('on')) {
        ev.stopPropagation();
        ct.hide();
      }
    }, true);
    t._ct = ct;
  }
  return tip as HTMLElement & { _ct: TipController };
}

/** 在 root（包着 SVG 的元素）上挂交互层。w、h 是作品的原始尺寸，区域按比例摆放 */
export function mountHits(root: HTMLElement, hits: HitLike[], w: number, h: number, positionTip = placeTip): () => void {
  const layer = document.createElement('div');
  layer.className = 'ct-hits';
  let tip = document.querySelector('.ct-tip') as any;
  if (!tip) { tip = document.createElement('div'); tip.className = 'ct-tip'; document.body.appendChild(tip); }
  if (!tip.id) tip.id = 'ct-tip';
  tip.setAttribute('role', 'tooltip');
  if (!tip.classList.contains('on')) tip.setAttribute('aria-hidden', 'true');
  if (!tip._ct) {
    const t = tip;
    const ct: any = {
      timer: null,
      hovered: false,
      focused: null,
      owner: null,
      cleanup: null,
      clear() { if (ct.timer !== null) { clearTimeout(ct.timer); ct.timer = null; } },
      hide() {
        ct.clear();
        ct.hovered = false;
        ct.focused = null;
        ct.owner = null;
        t.classList.remove('on');
        t.setAttribute('aria-hidden', 'true');
        const fn = ct.cleanup; ct.cleanup = null; if (fn) fn();
      },
      scheduleHide(fn?: () => void) {
        ct.clear();
        ct.timer = setTimeout(() => {
          ct.timer = null;
          if (!ct.hovered) (fn || ct.hide)();
        }, 150);
      },
    };
    t.addEventListener('mouseenter', () => { ct.hovered = true; ct.clear(); });
    t.addEventListener('mouseleave', () => {
      ct.hovered = false;
      ct.scheduleHide(() => { if (!ct.focused) ct.hide(); });
    });
    document.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && t.classList.contains('on')) {
        ev.stopPropagation();
        ct.hide();
      }
    }, true);
    t._ct = ct;
  }
  const ct = tip._ct;
  const els: HTMLButtonElement[] = [];
  const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const clearVisuals = () => { for (const o of els) { o.classList.remove('on'); o.classList.remove('kin'); } };
  for (const x of hits) {
    const e = document.createElement('button');
    e.type = 'button';
    e.className = 'ct-hit';
    const details = (x.d ?? []).filter(Boolean);
    const label = x.t ? (details.length ? `${x.t} — ${details.slice(0, 2).join(', ')}` : x.t) : (details.join(', ') || 'Details');
    e.setAttribute('aria-label', label);
    e.setAttribute('aria-describedby', tip.id);
    e.style.left = (x.x / w) * 100 + '%';
    e.style.top = (x.y / h) * 100 + '%';
    e.style.width = (x.w / w) * 100 + '%';
    e.style.height = (x.h / h) * 100 + '%';
    const show = (px: number, py: number, isFocus: boolean) => {
      ct.clear();
      if (ct.cleanup && ct.cleanup !== clearVisuals) { const prev = ct.cleanup; ct.cleanup = null; prev(); }
      clearVisuals();
      for (const o of els) o.classList.toggle('kin', !!x.k && (o as any)._k === x.k && o !== e);
      e.classList.add('on');
      if (isFocus) ct.focused = e;
      ct.owner = layer;
      ct.cleanup = clearVisuals;
      tip.innerHTML = `<b>${esc(x.t)}</b>${(x.d ?? []).map((l) => `<span>${esc(l)}</span>`).join('')}`;
      tip.removeAttribute('aria-hidden');
      positionTip(tip, px, py);
      tip.classList.add('on');
    };
    // 进入时先定好位置再显示：热区可能是在静止的指针下面才挂上的，且不随 mousemove 逃离指针以便悬停提示框
    e.onmouseenter = (ev) => show(ev.clientX, ev.clientY, false);
    e.onmouseleave = () => {
      if (ct.focused === e) return;
      ct.scheduleHide(() => { if (ct.owner === layer && ct.focused !== e) ct.hide(); });
    };
    e.onfocus = () => {
      const r = e.getBoundingClientRect();
      show(r.left + r.width / 2, r.bottom, true);
    };
    e.onblur = () => {
      if (ct.focused === e) ct.focused = null;
      if (!ct.hovered && ct.owner === layer) ct.hide();
    };
    (e as any)._k = x.k;
    els.push(e);
    layer.appendChild(e);
  }
  root.appendChild(layer);
  return () => { layer.remove(); if (ct.owner === layer) ct.hide(); };
}
