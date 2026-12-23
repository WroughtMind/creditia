import html from './studio.html?raw';
import css from './studio.css?raw';
import script from './studio.js?raw';
import zipLibrary from '../../node_modules/fflate/umd/index.js?raw';
import zipLicense from '../../node_modules/fflate/LICENSE?raw';
import { buildModel } from '../../../../packages/render/src/data.ts';
import { mergeCredits } from '../../../../packages/render/src/merge.ts';
import { collectorPack, packDocument } from '../../../../packages/render/src/pack.ts';
import { isWindowActive, parseDateWindow, sliceCredits, type DateWindow } from '../../../../packages/render/src/slice.ts';
import { KITS } from '../kits.ts';

const params = new URLSearchParams(location.search);
const lang = params.get('lang') === 'en' ? 'en' : 'zh';
const status = document.getElementById('status')!;
document.documentElement.lang = lang;
if (lang === 'en') { status.textContent = 'Packing project artwork…'; document.getElementById('return')!.textContent = 'Back to wall'; }

function requestedWindow(): DateWindow | null {
  const year = params.get('year') ?? undefined;
  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  if (!year && !from && !to) return null;
  return parseDateWindow({ year, from, to }, lang);
}

async function archive(dateWindow: DateWindow | null) {
  const id = params.get('project') ?? 'catnap';
  const demo = (window as any).__CREDITIA_DEMO__;
  const get = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.status + ' ' + response.statusText);
    return response.json();
  };
  const credits = (key: string) => demo ? Promise.resolve(demo.credits[key]) : get('/__dev/credits?id=' + encodeURIComponent(key));
  if (id !== '__all__') {
    const raw = await credits(id);
    return raw && dateWindow ? sliceCredits(raw, dateWindow) : raw;
  }
  const projects: { id: string; name: string }[] = demo?.projects ?? await get('/__dev/projects');
  const selected = params.getAll('member');
  const parts = await Promise.allSettled(projects.filter(p => !selected.length || selected.includes(p.id)).map(async p => ({ name: p.name, raw: await credits(p.id) })));
  const archives = parts.flatMap(p => p.status === 'fulfilled' && p.value.raw ? [p.value] : []);
  if (archives.length) return mergeCredits(archives, lang, dateWindow);
}

async function open() {
  const kit = KITS.find(k => k.id === (params.get('style') ?? 'manga'));
  if (!kit?.style) throw new Error(lang === 'zh' ? '找不到所选风格' : 'Selected style is unavailable');
  const dateWindow = requestedWindow();
  const raw = await archive(dateWindow);
  if (!raw) throw new Error(lang === 'zh' ? '找不到这份档案' : 'Project archive is unavailable');
  const model = buildModel(raw, { lang, named: params.get('named') !== 'false', group: params.get('group') === 'model' ? 'model' : 'tool' });
  if (isWindowActive(dateWindow) && !model.linesAdded && !model.commits && !model.activeDays) {
    throw new Error(lang === 'zh' ? '所选时间范围内无活动记录' : 'No activity in the selected date range');
  }
  const pack = collectorPack(model, kit.style);
  for (const item of [...pack.cards, ...pack.stickers]) {
    const portable = await kit.preview({ svg: item.svg, w: item.w, h: item.h, title: item.name, bg: 'transparent', hits: [] });
    item.svg = await portable.text();
  }
  const frame = document.createElement('iframe');
  frame.title = document.title = pack.project + (lang === 'zh' ? ' · 纪念卡包' : ' · Card Pack');
  frame.srcdoc = packDocument(pack, { html, css, script, zip: '/*' + zipLicense + '*/\n' + zipLibrary });
  document.body.replaceChildren(frame);
}
open().catch(error => { status.textContent = (lang === 'zh' ? '卡包未能打开。' : 'Unable to open this pack. ') + error.message; });
