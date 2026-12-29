// 共享无障碍原语：供导出 HTML、嵌入卡片与 App 复用，零外部依赖。

export type A11yLang = 'zh' | 'en';

export interface A11yLabels {
  replay: string;
  creditsRegion: string;
  play: string;
  pause: string;
  emptyArchive: string;
  loadError: string;
}

export const A11Y_LABELS: Record<A11yLang, A11yLabels> = {
  zh: {
    replay: '重播动画',
    creditsRegion: '演职员表卷轴',
    play: '播放',
    pause: '暂停',
    emptyArchive: '这份档案没有该作品所需的数据',
    loadError: '作品加载失败',
  },
  en: {
    replay: 'Replay animation',
    creditsRegion: 'Credits reel',
    play: 'Play',
    pause: 'Pause',
    emptyArchive: 'This archive has no data for this artwork',
    loadError: 'Unable to load artwork',
  },
};

export function resolveA11yLang(lang?: string | null): A11yLang {
  return lang?.trim().toLowerCase().startsWith('en') ? 'en' : 'zh';
}

export function a11yLabels(lang?: string | null): A11yLabels {
  return A11Y_LABELS[resolveA11yLang(lang)];
}

export const SR_ONLY_CSS =
  '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0}';

export interface StatusRegionOptions {
  className?: string;
  role?: 'status' | 'alert';
  live?: 'polite' | 'assertive';
  atomic?: boolean;
}

/** 创建可预先挂载的实时区域节点，使用 <span> 避免干扰宿主的 > div 选择器。 */
export function createStatusRegion(
  doc: Pick<Document, 'createElement'> = document,
  options: StatusRegionOptions = {},
): HTMLElement {
  const role = options.role ?? 'status';
  const live = options.live ?? (role === 'alert' ? 'assertive' : 'polite');
  const node = doc.createElement('span');
  node.className = options.className ?? 'ct-status';
  node.setAttribute('role', role);
  node.setAttribute('aria-live', live);
  node.setAttribute('aria-atomic', String(options.atomic ?? true));
  return node;
}
