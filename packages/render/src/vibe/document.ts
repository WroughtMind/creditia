import type { Lang, Replay } from './archive.ts';

export interface ReplayFile {
  replay: Replay;
  lang: Lang;
  named?: boolean;
}
// JSON sits in an inert script element. Escape HTML delimiters even in commit titles and project names.
export const scriptJson = (data: unknown) =>
  JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
export function fillReplay(shell: string, file: ReplayFile) {
  return shell.replace(
    /(<script id="vibe-data" type="application\/json">)[^<]*(<\/script>)/,
    (_, start, end) => start + scriptJson(file) + end,
  );
}
