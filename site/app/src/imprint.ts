import { buildModel, type GroupOpt, type Lang } from '../../../packages/render/src/data.ts';
import { composeEdition, editionPage, type EditionImage } from '../../../packages/render/src/imprint/edition.ts';
import { kitById } from './kits.ts';

const asDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Compose against one captured project and one set of preferences, even if the underlying wall changes. */
export async function openImprint(readArchive: () => unknown, lang: Lang, group: GroupOpt, named: boolean, returnTo: HTMLElement) {
  const zh = lang === 'zh',
    label = zh ? '立体手记' : 'Imprint';
  const dialog = document.createElement('dialog'),
    bar = document.createElement('div'),
    close = document.createElement('button');
  const status = document.createElement('output'),
    save = document.createElement('a');
  dialog.className = 'imprint-viewer';
  dialog.setAttribute('aria-label', label);
  bar.className = 'imprint-actions';
  close.textContent = zh ? '← 回到作品墙' : '← Back to the wall';
  close.onclick = () => dialog.close();
  save.textContent = zh ? '保存整本 HTML' : 'Save offline edition';
  save.hidden = true;
  status.setAttribute('role', 'status');
  status.textContent = zh ? '正在读取项目档案…' : 'Reading the archive…';
  bar.append(close, save);
  dialog.append(bar, status);
  document.body.append(dialog);
  let url = '';
  dialog.addEventListener(
    'close',
    () => {
      if (url) URL.revokeObjectURL(url);
      dialog.remove();
      returnTo.focus();
    },
    { once: true },
  );
  dialog.showModal();
  try {
    const archive = await readArchive();
    if (!dialog.open) return;
    const m = buildModel(archive, { lang, group, named, sign: '' }),
      kit = kitById('imprint')!;
    const edition = await composeEdition(m, (id) => {
      if (!dialog.open) throw new DOMException('Closed', 'AbortError');
      return kit.render(archive, lang, id, undefined, { group, named });
    });
    if (!edition.prints.length) {
      status.textContent = zh ? '档案里还没有可制成作品的记录。' : 'This archive has no printable records.';
      return;
    }
    const images: EditionImage[] = [];
    for (const { id, name, art } of edition.prints) {
      if (!dialog.open) return;
      status.textContent =
        (zh ? '正在排印 ' : 'Printing ') + name + '  ·  ' + (images.length + 1) + ' / ' + edition.prints.length;
      images.push({ id, name, width: art.w, height: art.h, svg: await asDataUrl(await kit.preview(art)) });
    }
    if (!dialog.open) return;
    const html = editionPage(edition, images);
    url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    save.href = url;
    save.download = (m.project.replace(/[^\p{L}\p{N}_.-]/gu, '-') || 'creditia') + (zh ? '-立体手记.html' : '-imprint.html');
    save.hidden = false;
    const frame = document.createElement('iframe');
    frame.title = label;
    frame.setAttribute('sandbox', 'allow-scripts allow-downloads');
    frame.srcdoc = html;
    status.replaceWith(frame);
  } catch (error) {
    if (dialog.open) status.textContent = error instanceof Error ? error.message : String(error);
  }
}
