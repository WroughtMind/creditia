import { families, familyOf, identifyModel, modelDetail, modelGesture, type Lang } from '../../../../packages/render/src/imprint/model-families.ts';
import { markSvg } from '../../../../packages/render/src/mark.ts';
import { logoSvg } from '../../../../packages/render/src/vibe/models.ts';
import { esc } from '../../../../packages/render/src/svg.ts';
import { modelLettering } from './model-lettering.ts';
import { standaloneSvg, retinaPng, download } from './export.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const field = $<HTMLInputElement>('name');
const studio = $('studio'), matrix = $('matrix');
const examples = new Map(families.flatMap(f => f.models.map(m => [m.id, m] as const)));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const copy = {
  title: ['模型字样与动作', 'Model Typefaces'],
  intro: ['挑一个模型，看看它的字形、材质和出场动作。', 'Pick a model to explore its lettering, material and motion.'],
  wall: ['作品墙', 'Gallery'], recap: ['项目回顾', 'Project Recap'], browse: ['浏览字样', 'Browse specimens'],
  field: ['试排模型', 'Try a model'], catalog: ['厂商字样册', 'Specimen collection'],
  png: ['保存透明 PNG ↓', 'Save 2x PNG ↓'], still: ['静态 SVG ↓', 'Static SVG ↓'],
  animated: ['动效 SVG ↓', 'Animated SVG ↓'], editable: ['可改字 SVG', 'Editable Text SVG'], source: ['型号出处 ↗', 'Model source ↗'],
} as const;

function initialLanguage(): Lang {
  let value = new URLSearchParams(location.search).get('lang');
  if (value !== 'zh' && value !== 'en') {
    try { value = localStorage.getItem('creditia.lang'); } catch { /* Isolated browsing can disable storage. */ }
  }
  return value === 'en' ? 'en' : 'zh';
}
let lang = initialLanguage();
const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
const maker = (f: ReturnType<typeof familyOf>) => (lang === 'en' ? f.makerEn ?? f.maker : f.maker) || t('自定义模型','Custom model');
let raw = '';
let hint = new URLSearchParams(location.search).get('family');
const current = () => identifyModel(raw, hint);

function localize() {
  document.documentElement.lang = t('zh-CN', 'en');
  document.title = t(...copy.title) + ' · Creditia';
  document.querySelectorAll<HTMLElement>('[data-copy]').forEach(el => {
    const [zh, en] = copy[el.dataset.copy as keyof typeof copy];
    el.textContent = t(zh, en);
  });
  document.querySelectorAll('[data-lang]').forEach(el => el.setAttribute('aria-pressed', String(el.getAttribute('data-lang') === lang)));
  field.placeholder = t('输入任意模型名称试排', 'Type any model ID or name');
  $('variants').setAttribute('aria-label', t('同厂商型号','Models by this maker'));
  $('count').textContent = t(families.length+' 家厂商 / '+examples.size+' 款字样', families.length+' makers / '+examples.size+' specimens');
  $<HTMLAnchorElement>('recap').href = './vibe.html?lang='+lang;
  for (const family of families) {
    matrix.querySelector('[data-family="'+family.brand+'"] .maker span')!.textContent = maker(family);
  }
}

function buildMatrix() {
  matrix.innerHTML = families.map(family => {
    const tiles = family.models.map(sample => {
      const art = modelLettering(sample.name, family.brand, {instance: 'sample-'+sample.id, flushEdges: true});
      return '<button type="button" class="tile" data-sample="'+esc(sample.id)+'"><span class="display" aria-hidden="true">'+art.svg+
        '</span><span class="model-label">'+esc(sample.name)+'</span></button>';
    }).join('');
    return '<section class="family" data-family="'+family.brand+'" style="--paper:'+family.paper+'">'+
      '<h3 class="maker">'+logoSvg(family.logo)+'<span>'+esc(maker(family))+'</span></h3><div class="samples">'+tiles+'</div></section>';
  }).join('');
}

function play() {
  const {full, brand} = current();
  $('live').innerHTML = full ? modelLettering(full, brand, {lang, motion: !reduced.matches, instance: 'stage', lineWidth: 1070}).svg :
    '<span class="empty">'+esc(field.placeholder)+'</span>';
}

function update() {
  const {full, brand, key} = current(), family = familyOf(brand), sample = examples.get(key);
  studio.style.setProperty('--paper', full ? family.paper : '#f3f3f6');
  $('brand-label').innerHTML = logoSvg(family.logo) + esc(maker(family));
  $('raw-id').textContent = sample && raw === sample.name ? sample.id : raw;
  $('material').textContent = full ? modelDetail(full, brand, lang) : '';
  $('gesture').textContent = full ? modelGesture(full, brand, lang) : '';
  const variants = $('variants');
  if (variants.dataset.brand !== brand) {
    variants.innerHTML = family.models.map(m => '<button type="button" data-variant="'+esc(m.id)+'">'+esc(m.name)+'</button>').join('');
    variants.dataset.brand = brand;
  }
  variants.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.variant === sample?.id)));
  matrix.querySelectorAll<HTMLButtonElement>('[data-sample]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sample === sample?.id)));
  const origin = $<HTMLAnchorElement>('origin');
  origin.hidden = !sample;
  if (sample) origin.href = sample.source;
  else origin.removeAttribute('href');
  for (const id of ['png','still','animated','editable']) $<HTMLButtonElement>(id).disabled = !full;
  $<HTMLButtonElement>('replay').disabled = !full || reduced.matches;
  $('replay').textContent = reduced.matches ? t('已减少动态效果', 'Reduced motion') : t('↻ 重播动作', '↻ Replay Motion');
  $('status').textContent = '';
  play();
}

function fromHash() {
  let name = '';
  try { name = decodeURIComponent(location.hash.slice(1)); } catch { /* A partial URL opens the default specimen. */ }
  raw = name && name !== 'catalog' ? name : 'gpt-6.2-astra';
  field.value = examples.get(current().key)?.name ?? raw;
  update();
}

function writeUrl() {
  const url = new URL(location.href);
  url.searchParams.set('lang', lang);
  if (!hint) url.searchParams.delete('family');
  url.hash = raw ? encodeURIComponent(raw) : '';
  history.replaceState(null, '', url);
}

document.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!target) return;
  const nextLang = target.dataset.lang;
  if (nextLang === 'zh' || nextLang === 'en') {
    lang = nextLang;
    try { localStorage.setItem('creditia.lang', lang); } catch { /* The URL still carries the language. */ }
    writeUrl(); localize(); update(); return;
  }
  const id = target.dataset.sample ?? target.dataset.variant;
  if (!id) return;
  raw = id; hint = null;
  field.value = examples.get(id)!.name;
  writeUrl(); update();
  if (target.dataset.sample) { studio.scrollIntoView({block:'start'}); studio.focus({preventScroll:true}); }
});
document.querySelector('.browse')!.addEventListener('click', event => {
  event.preventDefault(); $('catalog').scrollIntoView({block:'start'});
});
field.addEventListener('input', () => { raw = field.value.trim(); hint = null; writeUrl(); update(); });
$('replay').onclick = play;
reduced.addEventListener('change', update);

type Format = 'png'|'still'|'animated'|'editable';
async function save(mode: Format) {
  const {full, brand} = current();
  if (!full) return;
  const art = modelLettering(full, brand, {lang, motion: mode === 'animated', editable: mode === 'editable', lineWidth: 1070});
  const svg = await standaloneSvg(art);
  const blob = mode === 'png' ? await retinaPng(svg, art.width, art.height) : svg;
  const suffix = mode === 'animated' ? '-animated' : mode === 'editable' ? '-editable' : '';
  const file = full.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-');
  download(blob, file + suffix + (mode === 'png' ? '.png' : '.svg'));
}
for (const mode of ['png','still','animated','editable'] as const) {
  $(mode).onclick = () => { save(mode).catch(() => {
    $('status').textContent = t('导出失败，请重试。','Export failed. Please try again.');
  }); };
}
$('brand-mark').innerHTML = markSvg({size:24});
buildMatrix();
localize();
window.addEventListener('hashchange', fromHash);
fromHash();
