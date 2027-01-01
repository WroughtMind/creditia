// Browser embedding shares the desktop artwork, layout and animation requests.
import { DEFAULT_STYLE, resolveStyle } from '../../render/src/style-resolver.ts';
import { INTERACT_CSS, mountHits, placeTip } from '../../render/src/interact.ts';
import { a11yLabels, createStatusRegion, SR_ONLY_CSS } from '../../render/src/a11y.ts';
import type { Art } from '../../render/src/export.ts';
import { timeAt, type Animation } from '../../render/src/timeline.ts';
import { renderWeb } from './backend.ts';

const PIECE_ASPECT_RATIOS: Record<string, string> = {
  share: '1200 / 630',
  badge: '4 / 1',
  byline: '5 / 1',
  ribbon: '3 / 1',
  vinyl: '16 / 9',
  codemap: '16 / 10',
  calendar: '2 / 1',
  asterisk: '1 / 1',
  donut: '1 / 1',
  waffle: '1 / 1',
  receipt: '4 / 5',
  roll: '4 / 5',
  tcg: '5 / 7',
};
const DEFAULT_ASPECT_RATIO = '4 / 3';

const CARD_CSS = `
:host{display:block;box-sizing:border-box;font-family:Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;color:#17161b}
*{box-sizing:border-box}
.ct-skeleton{
  display:block;box-sizing:border-box;width:100%;
  aspect-ratio:var(--creditia-aspect-ratio,var(--ct-aspect-ratio,4 / 3));
  border-radius:12px;
  background:linear-gradient(110deg,rgba(128,128,128,.12) 25%,rgba(128,128,128,.22) 37%,rgba(128,128,128,.12) 63%);
  background-size:200% 100%;
  box-shadow:inset 0 0 0 1px rgba(128,128,128,.16);
  animation:ct-shimmer 1.4s ease-in-out infinite;
}
@keyframes ct-shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
.ct-state{
  box-sizing:border-box;width:100%;padding:20px 22px;border-radius:14px;
  display:flex;flex-direction:column;align-items:flex-start;gap:8px;text-align:left;
  font:400 13px/1.5 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;
  color:#F5F5F4;background:rgba(18,18,18,.82);
  border:1px solid rgba(255,255,255,.14);
  box-shadow:0 10px 28px rgba(0,0,0,.2),inset 0 0 0 1px rgba(255,255,255,.06);
  backdrop-filter:blur(14px) saturate(1.4);-webkit-backdrop-filter:blur(14px) saturate(1.4);
}
.ct-state-title{
  margin:0;padding:0;border:0;background:transparent;
  font:600 14px/1.4 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;
  line-height:1.4;color:#F5F5F4;
}
.ct-state-detail{
  margin:0;padding:0;border:0;background:transparent;
  font:400 12.5px/1.5 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;
  line-height:1.5;color:rgba(245,245,244,.76);
}
.ct-retry{
  appearance:none;-webkit-appearance:none;box-sizing:border-box;
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  min-height:32px;padding:6px 14px;margin:4px 0 0;
  border:1px solid rgba(255,255,255,.22);border-radius:999px;
  background:rgba(255,255,255,.14);color:#F5F5F4;
  font:500 12.5px/1.2 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;
  line-height:1.2;letter-spacing:.01em;text-decoration:none;text-transform:none;text-shadow:none;
  box-shadow:0 4px 14px rgba(0,0,0,.18),inset 0 0 0 1px rgba(255,255,255,.08);
  cursor:pointer;transition:background-color .16s ease,transform .14s ease,box-shadow .16s ease;
}
.ct-retry:hover:not(:disabled){background:rgba(255,255,255,.22)}
.ct-retry:active:not(:disabled){transform:translateY(1px)}
.ct-retry:focus-visible{outline:2px solid #2563EB;outline-offset:2px}
.ct-shell{display:inline-flex;flex-direction:column;align-items:stretch;width:100%}
.ct-frame{padding:12px;border-radius:16px;background:rgba(255,255,255,.88);border:1px solid rgba(15,23,42,.12);box-shadow:0 16px 42px rgba(15,23,42,.12),0 2px 8px rgba(15,23,42,.06)}
.ct-frame.dark{background:rgba(22,24,32,.9);border-color:rgba(255,255,255,.14);box-shadow:0 20px 50px rgba(0,0,0,.42),0 2px 10px rgba(0,0,0,.24);color:#f4f4f6}
.ct-frame.unframed{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}
.ct-card{perspective:1200px}
.ct-flipper{position:relative;transform-style:preserve-3d;transition:transform .55s cubic-bezier(.22,.82,.28,1)}
.ct-frame.flipped .ct-flipper{transform:rotateY(180deg)}
.ct-face{backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:8px}
.ct-front{position:relative;z-index:2}
.ct-frame.flipped .ct-front{pointer-events:none}
.ct-art{width:100%;border-radius:6px;overflow:hidden}
.ct-frame.unframed .ct-art{border-radius:0}
.ct-back{position:absolute;inset:0;transform:rotateY(180deg);background:rgba(255,255,255,.97);color:#17161b;border:1px solid rgba(15,23,42,.1);padding:18px 20px;display:flex;flex-direction:column;gap:10px;overflow:auto}
.ct-frame.dark .ct-back{background:rgba(20,22,30,.97);color:#f4f4f6;border-color:rgba(255,255,255,.14)}
.ct-back h2{margin:0;font-size:14px;font-weight:700;letter-spacing:-.01em}
.ct-back-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.ct-back-list li{padding:9px 11px;border-radius:9px;border:1px solid rgba(15,23,42,.1);background:rgba(15,23,42,.025)}
.ct-frame.dark .ct-back-list li{border-color:rgba(255,255,255,.12);background:rgba(255,255,255,.04)}
.ct-back-list strong{display:block;font-size:12.5px;font-weight:650;margin-bottom:2px}
.ct-back-list span{display:block;font-size:11.5px;line-height:1.45;color:#5c5b66}
.ct-frame.dark .ct-back-list span{color:#a8a8b8}
.ct-back-empty{margin:0;font-size:12.5px;color:#5c5b66}
.ct-frame.dark .ct-back-empty{color:#a8a8b8}
.ct-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px}
.ct-btn,.ct-play{appearance:none;border:1px solid rgba(15,23,42,.14);background:rgba(255,255,255,.9);color:#17161b;font:600 12px/1 Inter,-apple-system,"PingFang SC","Noto Sans SC",sans-serif;padding:6px 12px;border-radius:999px;cursor:pointer;white-space:nowrap}
.ct-btn:hover,.ct-play:hover{background:rgba(15,23,42,.06)}
.ct-btn[data-flipped="true"]{background:#17161b;border-color:#17161b;color:#fff}
.ct-btn:focus-visible,.ct-play:focus-visible{outline:2px solid #245bff;outline-offset:2px}
.ct-btn[hidden],.ct-play[hidden]{display:none}
@media(prefers-reduced-motion:reduce){
  .ct-skeleton{animation:none;background:rgba(128,128,128,.14)}
  .ct-retry{transition:none}
  .ct-flipper,.ct-hit,.ct-tip{transition:none!important}
  .ct-flipper{transform:none!important}
  .ct-back{transform:none!important;display:none}
  .ct-frame.flipped .ct-front{display:none}
  .ct-frame.flipped .ct-back{display:flex;position:relative}
}
`;

function errorReason(error: unknown, lang: 'zh' | 'en'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const firstLine = raw.split(/\r?\n/)[0]?.trim() || '';
  const httpMatch = /^Archive:\s*HTTP\s+(\d+)/i.exec(firstLine);
  if (httpMatch) {
    return lang === 'zh' ? `档案请求失败（HTTP ${httpMatch[1]}）` : `Archive request failed (HTTP ${httpMatch[1]})`;
  }
  if (/^Archive exceeds/i.test(firstLine)) {
    return lang === 'zh' ? '档案文件过大，超出 8 MiB 限制' : 'Archive file exceeds the 8 MiB limit';
  }
  if (error instanceof SyntaxError || /^Invalid credits archive/i.test(firstLine) || /json|unexpected token|unexpected end/i.test(firstLine)) {
    return lang === 'zh' ? '档案格式无效，无法解析 JSON 数据' : 'Invalid archive format; could not parse JSON';
  }
  if (/^(Font|Missing packaged font|Missing display font)/i.test(firstLine)) {
    return lang === 'zh' ? '字体资源加载失败，请稍后重试' : 'Failed to load font assets; please try again';
  }
  if (/^Layout engine:/i.test(firstLine)) {
    return lang === 'zh' ? '排版引擎加载失败，请稍后重试' : 'Failed to load layout engine; please try again';
  }
  if (/failed to fetch|networkerror|load failed/i.test(firstLine)) {
    return lang === 'zh' ? '网络请求失败，请检查连接后重试' : 'Network request failed; check your connection and try again';
  }
  return lang === 'zh' ? '加载或渲染作品时发生错误，请重试' : 'An error occurred while loading or rendering the artwork';
}

const styleName = (value: string | null) => {
  const trimmed = value?.trim();
  return trimmed && !trimmed.includes(':') && !trimmed.includes(';') ? trimmed : undefined;
};

/** The same immutable archive and optional context accepted by the shared renderer. */
export interface ArtworkSource { raw: unknown; projects?: unknown[]; person?: string; blame?: unknown }

function isDarkColor(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.48;
}

class CreditiaCard extends HTMLElement {
  static observedAttributes = ['src', 'piece', 'form', 'style', 'theme', 'renderer', 'variant', 'lang', 'group', 'named', 'sign', 'transparent', 'animated', 'framed'];
  private root: ShadowRoot;
  private raw: unknown;
  private source: ArtworkSource | null = null;
  private generation = 0;
  private loading: AbortController | null = null;
  private off: (() => void) | null = null;
  private animation: Animation | null = null;
  private elapsed = 0;
  private lastTick = 0;
  private raf = 0;
  private index = -1;
  private paused = false;
  private visible = true;
  private flipped = false;
  private observer: IntersectionObserver | null = null;
  private media = matchMedia('(prefers-reduced-motion: reduce)');
  private frameEl: HTMLDivElement | null = null;
  private frontEl: HTMLDivElement | null = null;
  private backEl: HTMLDivElement | null = null;
  private artRoot: HTMLDivElement | null = null;
  private barEl: HTMLDivElement | null = null;
  private flipBtn: HTMLButtonElement | null = null;
  private control: HTMLButtonElement | null = null;
  private copyTimer = 0;
  private statusRegion: HTMLElement | null = null;
  private activity = () => { this.lastTick = 0; this.schedule(); };
  private reduced = () => {
    this.lastTick = 0;
    this.stop(); this.index = -1;
    if (this.media.matches) {
      if (this.animation?.frames.length) this.show(this.animation.frames.at(-1)!);
      this.updateControl();
    } else if (this.animation?.timeline.durationMs === 0 && this.hasAttribute('animated')) {
      void this.paint();
    } else { this.updateControl(); this.schedule(); }
  };
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }
  connectedCallback() {
    this.ensureStyle();
    this.ensureStatusRegion();
    this.observer = new IntersectionObserver(entries => {
      this.visible = entries[0]?.isIntersecting ?? false; this.activity();
    });
    this.observer.observe(this);
    document.addEventListener('visibilitychange', this.activity);
    this.media.addEventListener('change', this.reduced);
    if (this.source) void this.paint(); else void this.load();
  }
  disconnectedCallback() {
    this.generation++; this.loading?.abort(); this.stop(); this.off?.();
    clearTimeout(this.copyTimer);
    this.observer?.disconnect(); this.observer = null;
    document.removeEventListener('visibilitychange', this.activity);
    this.media.removeEventListener('change', this.reduced);
  }
  attributeChangedCallback(name: string, previous: string | null, next: string | null) {
    if (!this.isConnected || previous === next) return;
    if (name === 'framed') {
      if (this.frameEl) this.frameEl.classList.toggle('unframed', !this.isFramed());
      return;
    }
    if (name === 'style' && styleName(previous) === styleName(next)) return;
    if (name === 'src') void this.load(); else void this.paint();
  }
  private language(): 'zh' | 'en' { return this.getAttribute('lang') === 'en' ? 'en' : 'zh'; }
  private isFramed() { return this.getAttribute('framed') !== 'false'; }
  private pieceId() { return this.getAttribute('piece') || this.getAttribute('form') || 'tier'; }
  private aspectRatio() { return PIECE_ASPECT_RATIOS[this.pieceId()] ?? DEFAULT_ASPECT_RATIO; }
  private ensureStyle() {
    let style = this.root.querySelector('style[data-creditia]');
    if (!style) {
      style = this.ownerDocument.createElement('style');
      style.setAttribute('data-creditia', '');
      style.textContent = INTERACT_CSS + '\n' + SR_ONLY_CSS + '\n' + CARD_CSS;
      this.root.prepend(style);
    }
    return style;
  }
  private ensureStatusRegion(): HTMLElement {
    if (!this.statusRegion) this.statusRegion = createStatusRegion(this.ownerDocument, { className: 'ct-status sr-only' });
    if (this.statusRegion.parentNode !== this.root) this.root.appendChild(this.statusRegion);
    return this.statusRegion;
  }
  private clearContent() {
    this.off?.(); this.off = null;
    this.frameEl = null; this.frontEl = null; this.backEl = null;
    this.artRoot = null; this.barEl = null; this.flipBtn = null; this.control = null;
    this.flipped = false;
    const style = this.ensureStyle();
    for (const node of [...this.root.childNodes]) {
      if (node !== this.statusRegion && node !== style) node.remove();
    }
  }
  private showSkeleton() {
    this.ensureStyle();
    const status = this.ensureStatusRegion();
    const existing = this.root.querySelector('.ct-skeleton');
    if (existing instanceof HTMLDivElement && this.root.childElementCount === 3 && existing.nextElementSibling === status) {
      existing.style.setProperty('--ct-aspect-ratio', this.aspectRatio());
      return;
    }
    this.clearContent();
    const skeleton = this.ownerDocument.createElement('div');
    skeleton.className = 'ct-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    skeleton.style.setProperty('--ct-aspect-ratio', this.aspectRatio());
    this.root.insertBefore(skeleton, status);
  }
  private showState(kind: 'error' | 'empty', titleText: string, detailText: string, retryable: boolean) {
    this.ensureStyle();
    const status = this.ensureStatusRegion();
    this.clearContent();
    const doc = this.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'ct-state';
    box.dataset.kind = kind;
    const title = doc.createElement('p');
    title.className = 'ct-state-title';
    title.textContent = titleText;
    const detail = doc.createElement('p');
    detail.className = 'ct-state-detail';
    detail.textContent = detailText;
    box.append(title, detail);
    if (retryable) {
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.className = 'ct-retry';
      retry.textContent = this.language() === 'zh' ? '重试' : 'Retry';
      retry.onclick = () => { if (this.source) void this.paint(); else void this.load(); };
      box.appendChild(retry);
    }
    this.root.insertBefore(box, status);
    status.textContent = detailText ? `${titleText}: ${detailText}` : titleText;
  }
  /** Assign data before connecting, or replace it while the card is displayed. */
  set data(value: ArtworkSource | null) {
    let source: ArtworkSource | null = null;
    if (value !== null) {
      const encoded = JSON.stringify(value);
      if (!encoded || new TextEncoder().encode(encoded).byteLength > 32 * 1024 * 1024) throw new Error('Artwork source exceeds 32 MiB');
      source = JSON.parse(encoded);
      if (!source?.raw || typeof source.raw !== 'object' || Array.isArray(source.raw)) throw new Error('Invalid credits archive');
      if (source.projects !== undefined && !Array.isArray(source.projects)) throw new Error('Invalid project archives');
    }
    this.generation++; this.loading?.abort(); this.stop();
    this.source = source; this.raw = source?.raw;
    if (this.isConnected) { if (source) void this.paint(); else void this.load(); }
  }
  private selection() {
    const explicitStyle = styleName(this.getAttribute('style')) || this.getAttribute('theme') || undefined;
    const explicitRenderer = this.getAttribute('renderer');
    const rendererHint = explicitRenderer === 'classic' || explicitRenderer === 'svg' ? explicitRenderer : undefined;
    const resolved = resolveStyle(explicitStyle, rendererHint);
    const group = this.getAttribute('group');
    return {
      raw: this.raw, ...(this.source?.projects ? { projects: this.source.projects } : {}),
      ...(this.source?.person ? { person: this.source.person } : {}),
      ...(this.source?.blame ? { blame: this.source.blame } : {}),
      style: resolved?.id ?? explicitStyle ?? DEFAULT_STYLE,
      ...(resolved ? { renderer: resolved.renderer } : explicitRenderer ? { renderer: explicitRenderer } : {}),
      piece: this.pieceId(),
      ...(this.getAttribute('variant') ? { variant: this.getAttribute('variant') } : {}),
      lang: this.language(), group: group === 'tool' || group === 'model' ? group : 'auto',
      transparent: this.hasAttribute('transparent') && this.getAttribute('transparent') !== 'false',
      named: this.hasAttribute('named') && this.getAttribute('named') !== 'false', sign: this.getAttribute('sign') || '',
    };
  }
  private renderBack(art: Art) {
    if (!this.backEl) return;
    const isEn = this.language() === 'en';
    this.backEl.replaceChildren();
    const h = document.createElement('h2');
    h.textContent = art.title ? `${art.title} · ${isEn ? 'Attribution details' : '归因明细'}` : (isEn ? 'Attribution details' : '归因明细');
    this.backEl.appendChild(h);
    const groups = new Map<string, { title: string; lines: Set<string> }>();
    for (const hit of art.hits ?? []) {
      const key = hit.k || hit.t;
      if (!key) continue;
      let item = groups.get(key);
      if (!item) { item = { title: hit.t, lines: new Set() }; groups.set(key, item); }
      for (const line of hit.d ?? []) if (line) item.lines.add(line);
    }
    if (!groups.size) {
      const empty = document.createElement('p');
      empty.className = 'ct-back-empty';
      empty.textContent = isEn ? 'No attribution details recorded.' : '暂无归因明细。';
      this.backEl.appendChild(empty);
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'ct-back-list';
    for (const item of groups.values()) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = item.title;
      li.appendChild(strong);
      for (const line of item.lines) {
        const span = document.createElement('span');
        span.textContent = line;
        li.appendChild(span);
      }
      ul.appendChild(li);
    }
    this.backEl.appendChild(ul);
  }
  private setFlipped(next: boolean) {
    this.flipped = next;
    const isEn = this.language() === 'en';
    this.frameEl?.classList.toggle('flipped', next);
    this.frontEl?.setAttribute('aria-hidden', String(next));
    this.backEl?.setAttribute('aria-hidden', String(!next));
    this.root.querySelector('.ct-tip')?.classList.remove('on');
    if (this.flipBtn) {
      this.flipBtn.dataset.flipped = String(next);
      this.flipBtn.textContent = next ? (isEn ? 'Back to artwork' : '返回作品') : (isEn ? 'Flip details' : '翻转明细');
    }
  }
  private async load() {
    const version = ++this.generation;
    this.loading?.abort(); this.stop(); this.raw = null; this.source = null;
    this.ensureStatusRegion().textContent = '';
    const abort = this.loading = new AbortController();
    this.setAttribute('aria-busy', 'true');
    this.showSkeleton();
    try {
      const response = await fetch(this.getAttribute('src') || '/.creditia/credits.json', { signal: abort.signal });
      if (!response.ok) throw new Error(`Archive: HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > 8 * 1024 * 1024) throw new Error('Archive exceeds 8 MiB');
      const raw = JSON.parse(new TextDecoder().decode(bytes));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid credits archive');
      if (version !== this.generation || !this.isConnected) return;
      this.raw = raw; await this.paint();
    } catch (error) { if (version === this.generation && !abort.signal.aborted) this.fail(error); }
  }
  private async paint() {
    if (!this.raw || !this.isConnected) return;
    const version = ++this.generation;
    const status = this.ensureStatusRegion();
    status.textContent = '';
    this.stop(); this.animation = null; this.elapsed = 0; this.index = -1;
    this.setAttribute('aria-busy', 'true');
    this.showSkeleton();
    const request = this.selection();
    try {
      const result = await renderWeb({ ...request, op: 'render' });
      if (version !== this.generation || !this.isConnected) return;
      if (!result.art) {
        const lang = this.language();
        this.showState(
          'empty',
          lang === 'zh' ? '暂无该作品数据' : 'Artwork unavailable',
          a11yLabels(lang).emptyArchive,
          false,
        );
        this.setAttribute('aria-busy', 'false');
        this.dispatchEvent(new CustomEvent('creditia-ready', { detail: { art: null } })); return;
      }
      this.ensureStyle();
      this.clearContent();
      const displayArt = result.displayArt ?? result.art;
      const isEn = this.language() === 'en';
      const shell = document.createElement('div');
      shell.className = 'ct-shell';
      shell.style.maxWidth = `${displayArt.w + (this.isFramed() ? 24 : 0)}px`;
      const frame = this.frameEl = document.createElement('div');
      frame.className = 'ct-frame' + (isDarkColor(displayArt.bg) ? ' dark' : '') + (this.isFramed() ? '' : ' unframed');
      const card = document.createElement('div'); card.className = 'ct-card';
      const flipper = document.createElement('div'); flipper.className = 'ct-flipper';
      const front = this.frontEl = document.createElement('div'); front.className = 'ct-face ct-front';
      this.artRoot = document.createElement('div'); this.artRoot.className = 'ct-art';
      this.artRoot.style.width = '100%';
      front.appendChild(this.artRoot);
      const back = this.backEl = document.createElement('div');
      back.className = 'ct-face ct-back'; back.setAttribute('aria-hidden', 'true');
      flipper.append(front, back);
      card.appendChild(flipper);
      frame.appendChild(card);
      const bar = this.barEl = document.createElement('div');
      bar.className = 'ct-bar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', isEn ? 'Card actions' : '卡片操作');
      const flipBtn = this.flipBtn = document.createElement('button');
      flipBtn.type = 'button'; flipBtn.className = 'ct-btn'; flipBtn.dataset.act = 'flip';
      flipBtn.dataset.flipped = 'false';
      flipBtn.textContent = isEn ? 'Flip details' : '翻转明细';
      flipBtn.onclick = () => this.setFlipped(!this.flipped);
      bar.appendChild(flipBtn);
      if (location.protocol !== 'file:') {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button'; copyBtn.className = 'ct-btn'; copyBtn.dataset.act = 'copy-link';
        const copyLabel = isEn ? 'Copy link' : '复制链接';
        const copiedLabel = isEn ? 'Link copied' : '已复制链接';
        copyBtn.textContent = copyLabel;
        copyBtn.onclick = async () => {
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(location.href);
            else {
              const ta = document.createElement('textarea');
              ta.value = location.href; ta.style.position = 'fixed'; ta.style.opacity = '0';
              document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
            }
            copyBtn.textContent = copiedLabel;
            clearTimeout(this.copyTimer);
            this.copyTimer = window.setTimeout(() => { copyBtn.textContent = copyLabel; }, 2200);
          } catch {}
        };
        bar.appendChild(copyBtn);
      }
      shell.append(frame, bar);
      this.root.insertBefore(shell, status);
      this.control = null; this.show(displayArt); this.renderBack(result.art);
      this.setAttribute('aria-busy', 'false');
      this.dispatchEvent(new CustomEvent('creditia-ready', { detail: { art: result.art } }));
      if (this.hasAttribute('animated')) {
        try {
          const sequence = await renderWeb({ ...request, op: 'frames', frameCount: 48, reducedMotion: this.media.matches });
          if (version !== this.generation || !this.isConnected) return;
          this.animation = {...sequence,frames:sequence.displayFrames ?? sequence.frames}; this.paused = false;
          this.control = document.createElement('button'); this.control.className = 'ct-play'; this.control.type = 'button';
          this.control.onclick = () => this.paused ? this.play() : this.pause();
          this.barEl?.appendChild(this.control); this.updateControl(); this.schedule();
          this.dispatchEvent(new CustomEvent('creditia-animation-ready', { detail: {
            timeline: sequence.timeline, frameCount: sequence.frames.length } }));
        } catch (error) { this.dispatchEvent(new CustomEvent('creditia-animation-error', { detail: error })); }
      }
    } catch (error) { if (version === this.generation) this.fail(error); }
  }
  private show(art: Art) {
    if (!this.artRoot) return;
    this.off?.(); this.artRoot.style.maxWidth = `${art.w}px`; this.artRoot.innerHTML = art.svg;
    this.artRoot.setAttribute('role', 'img'); this.artRoot.setAttribute('aria-label', art.title);
    this.off = mountHits(this.artRoot, art.hits, art.w, art.h, placeTip, this.root);
  }
  private fail(error: unknown) {
    const lang = this.language();
    this.setAttribute('aria-busy', 'false');
    this.showState(
      'error',
      a11yLabels(lang).loadError,
      errorReason(error, lang),
      true,
    );
    this.dispatchEvent(new CustomEvent('creditia-error', { detail: error }));
  }
  private isEnded() {
    return !!this.animation && !this.animation.timeline.loop && timeAt(this.elapsed, this.animation.timeline) >= 1;
  }
  private stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.lastTick = 0; }
  private schedule() {
    if (this.raf || !this.animation || this.paused || !this.visible || document.hidden || !this.isConnected) return;
    if (this.media.matches) { this.reduced(); return; }
    this.raf = requestAnimationFrame(now => {
      this.raf = 0;
      if (this.media.matches) { this.reduced(); return; }
      if (!this.animation || this.paused || !this.visible || document.hidden) { this.lastTick = 0; return; }
      if (this.lastTick) this.elapsed += Math.max(0, now - this.lastTick);
      this.lastTick = now; const time = timeAt(this.elapsed, this.animation.timeline); let index = 0;
      for (let i = 0; i < this.animation.times.length; i++) if (this.animation.times[i] <= time) index = i;
      if (index !== this.index && this.animation.frames[index]) { this.index = index; this.show(this.animation.frames[index]); }
      if (!this.animation.timeline.loop && time >= 1) this.pause(); else this.schedule();
    });
  }
  private updateControl() {
    if (!this.control) return;
    this.control.disabled = this.media.matches || !this.animation || this.animation.frames.length < 2;
    this.control.hidden = this.control.disabled;
    const lang = this.language();
    const labels = a11yLabels(lang);
    this.control.textContent = this.paused
      ? (this.isEnded() ? (lang === 'zh' ? '重播' : 'Replay') : labels.play)
      : labels.pause;
  }
  play() {
    if (this.isEnded()) { this.elapsed = 0; this.index = -1; }
    this.paused = false; this.lastTick = 0; this.updateControl(); this.schedule();
  }
  pause() { this.paused = true; this.stop(); this.updateControl(); }
  replay() { this.elapsed = 0; this.index = -1; this.play(); }
}
if (!customElements.get('creditia-card')) customElements.define('creditia-card', CreditiaCard);
