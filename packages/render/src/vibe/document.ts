import type { Lang, Replay } from './archive.ts';
import { defaultOgImage, injectSocialMeta, type SocialMetaOptions } from '../social-meta.ts';

export interface ReplayFile { replay: Replay; lang: Lang; named?: boolean }
export type ReplayMeta = Partial<SocialMetaOptions>;
// JSON sits in an inert script element. Escape HTML delimiters even in commit titles and project names.
export const scriptJson = (data: unknown) => JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
export function fillReplay(shell: string, file: ReplayFile, meta: ReplayMeta = {}) {
  const filled = shell.replace(/(<script id="vibe-data" type="application\/json">)[^<]*(<\/script>)/, (_, start, end) => start + scriptJson(file) + end);
  const name = file.replay.name?.trim();
  const title = meta.title ?? [name, file.lang === 'zh' ? '项目回顾' : 'Replay', 'Creditia'].filter(Boolean).join(' · ');
  const description = meta.description ?? (file.lang === 'zh'
    ? (name ? `查看 ${name} 的 AI 编程协作回顾与代码归因统计。` : '查看项目的 AI 编程协作回顾与代码归因统计。')
    : (name ? `Explore ${name}'s AI coding attribution replay and highlights.` : 'Explore this project’s AI coding attribution replay and highlights.'));
  return injectSocialMeta(filled, {
    ...meta,
    title,
    description,
    image: meta.image ?? defaultOgImage(file.lang, meta.baseUrl),
  });
}
