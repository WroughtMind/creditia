import html from './studio.html?raw';
import css from './studio.css?raw';
import script from './studio.js?raw';
import zipLibrary from '../../node_modules/fflate/umd/index.js?raw';
import zipLicense from '../../node_modules/fflate/LICENSE?raw';
import { buildModel } from '../../../../packages/render/src/data.ts';
import { mergeCredits } from '../../../../packages/render/src/merge.ts';
import { collectorPack, packDocument } from '../../../../packages/render/src/pack.ts';
import { KITS } from '../kits.ts';

const params = new URLSearchParams(location.search);
const lang = params.get('lang') === 'en' ? 'en' : 'zh';
const status = document.getElementById('status')!;
document.documentElement.lang = lang;
if (lang === 'en') { status.textContent = 'Packing project artwork…'; document.getElementById('return')!.textContent = 'Back to wall'; }

async function archive() {
  const id = params.get('project') ?? 'catnap';
  const demo = (window as any).__CREDITIA_DEMO__;
  const get = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.status + ' ' + response.statusText);
    return response.json();
  };
  const credits = (key: string) => demo ? Promise.resolve(demo.credits[key]) : get('/__dev/credits?id=' + encodeURIComponent(key));
  if (id !== '__all__') return credits(id);
  const projects: { id: string; name: string }[] = demo?.projects ?? await get('/__dev/projects');
  const selected = params.getAll('member');
  const parts = await Promise.allSettled(projects.filter(p => !selected.length || selected.includes(p.id)).map(async p => ({ name: p.name, raw: await credits(p.id) })));
  const archives = parts.flatMap(p => p.status === 'fulfilled' && p.value.raw ? [p.value] : []);
  if (archives.length) return mergeCredits(archives, lang);
}

async function open() {
  const kit = KITS.find(k => k.id === (params.get('style') ?? 'manga'));
  if (!kit?.style) throw new Error(lang === 'zh' ? '找不到所选风格' : 'Selected style is unavailable');
  const raw = await archive();
  if (!raw) throw new Error(lang === 'zh' ? '找不到这份档案' : 'Project archive is unavailable');
  const model = buildModel(raw, { lang, named: params.get('named') !== 'false', group: params.get('group') === 'model' ? 'model' : 'tool' });
  const pack = collectorPack(model, kit.style);
  const portableSvg = async (item: { svg: string; w: number; h: number; name: string }) => {
    const portable = await kit.preview({ svg: item.svg, w: item.w, h: item.h, title: item.name, bg: 'transparent', hits: [] });
    return portable.text();
  };
  for (const item of [...pack.cards, ...pack.stickers]) {
    if (item.id === 'passport' && pack.passport?.pages.length) continue;
    item.svg = await portableSvg(item);
  }
  if (pack.vinyl) {
    pack.vinyl.discSvg = await portableSvg({ svg: pack.vinyl.discSvg, w: pack.vinyl.w, h: pack.vinyl.h, name: pack.vinyl.project });
  }
  if (pack.passport?.pages.length) {
    for (const page of pack.passport.pages) page.svg = await portableSvg(page);
    const coverCard = pack.cards.find(c => c.id === 'passport');
    if (coverCard) coverCard.svg = pack.passport.pages[0]!.svg;
  }
  const frame = document.createElement('iframe');
  frame.title = document.title = pack.project + (lang === 'zh' ? ' · 纪念卡包' : ' · Card Pack');
  frame.srcdoc = packDocument(pack, { html, css, script, zip: '/*' + zipLicense + '*/\n' + zipLibrary });
  document.body.replaceChildren(frame);
}
open().catch(error => { status.textContent = (lang === 'zh' ? '卡包未能打开。' : 'Unable to open this pack. ') + error.message; });
