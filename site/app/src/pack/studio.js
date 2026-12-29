// This exact script runs in the web studio and in the single-file offline edition.
(() => {
  const offlineHTML = '<!doctype html>\n' + document.documentElement.outerHTML;
  const pack = JSON.parse(document.getElementById('pack-data').textContent);
  const byId = id => document.getElementById(id);
  const local = (zh, en) => pack.lang === 'zh' ? zh : en;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sealed = byId('sealed'), collection = byId('collection'), inspector = byId('inspector');
  const packet = byId('pack'), tear = byId('tear'), notice = byId('notice');
  const filename = (pack.project || 'creditia').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  const prints = new Map();
  let current, state = 'sealed', opener, notification;
  for (const item of [...pack.cards, ...pack.stickers]) {
    prints.set(item, URL.createObjectURL(new Blob([item.svg], {type: 'image/svg+xml;charset=utf-8'})));
  }
  document.querySelectorAll('[data-zh]').forEach(el => { el.textContent = el.dataset[pack.lang]; });
  document.querySelectorAll('.pack-project').forEach(el => { el.textContent = pack.project; });
  byId('edition-name').textContent = pack.project + (pack.lang === 'zh' ? ' · 项目纪念卡包' : ' · CARD PACK');
  byId('foil-art').src = pack.foil;
  if (location.href === 'about:srcdoc') byId('back').hidden = false;

  function announce(message) {
    clearTimeout(notification);
    notice.textContent = message;
    notification = setTimeout(() => { notice.textContent = ''; }, 4000);
  }
  function tilt(el, surface = el) {
    const reset = () => {
      for (const name of ['--rx', '--ry', '--x', '--y', '--glint']) el.style.removeProperty(name);
    };
    surface.addEventListener('pointermove', event => {
      if (reduced.matches || event.pointerType === 'touch') return;
      const b = surface.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - b.left) / b.width));
      const y = Math.max(0, Math.min(1, (event.clientY - b.top) / b.height));
      el.style.setProperty('--rx', (0.5 - y) * 19 + 'deg');
      el.style.setProperty('--ry', (x - 0.5) * 24 + 'deg');
      el.style.setProperty('--x', x * 100 + '%'); el.style.setProperty('--y', y * 100 + '%');
      el.style.setProperty('--glint', '.6');
    });
    surface.addEventListener('pointerleave', reset);
    surface.addEventListener('pointercancel', reset);
  }
  tilt(packet, packet.parentElement); tilt(byId('print-tilt'));

  function rip() {
    if (state !== 'sealed') return;
    state = 'ripping'; sealed.classList.add('ripping'); byId('rip').disabled = true;
    setTimeout(() => {
      sealed.hidden = true; collection.hidden = false; collection.classList.add('revealed');
      state = 'open'; byId('collection-title').focus({preventScroll: true});
    }, reduced.matches ? 0 : 620);
  }
  const ripButton = byId('rip');
  ripButton.addEventListener('click', rip);
  addEventListener('keydown', e => {
    if (state !== 'sealed' || e.defaultPrevented || e.code !== 'Space' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const active = document.activeElement;
    if (active !== packet && active !== ripButton && active !== document.body && active !== document.documentElement) return;
    e.preventDefault();
    rip();
  });
  let drag = null;
  tear.addEventListener('pointerdown', e => {
    if (state !== 'sealed' || !e.isPrimary || e.button !== 0) return;
    tear.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, width: tear.getBoundingClientRect().width };
  });
  tear.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const travel = Math.min(1, Math.abs(e.clientX - drag.x) / drag.width);
    packet.style.setProperty('--tear', travel * 100 + '%');
    if (travel >= .65) { drag = null; rip(); }
  });
  const release = () => { drag = null; packet.style.removeProperty('--tear'); };
  tear.addEventListener('lostpointercapture', release);
  tear.addEventListener('pointercancel', release);

  function inspect(item, button) {
    current = item; opener = button;
    byId('print').src = prints.get(item); byId('print').alt = item.name;
    byId('print-name').textContent = item.name;
    byId('print-size').textContent = item.w * 2 + ' × ' + item.h * 2 + ' PX / PNG';
    byId('peeler').hidden = item.id !== 'stickers';
    inspector.append(notice);
    inspector.showModal(); inspector.scrollTop = 0; byId('close').focus({preventScroll: true});
  }
  byId('close').onclick = () => inspector.close();
  inspector.addEventListener('close', () => { notice.textContent = ''; document.body.append(notice); opener?.focus({preventScroll: true}); });
  for (const [i, item] of pack.cards.entries()) {
    const button = document.createElement('button'), img = new Image(), caption = document.createElement('span');
    button.className = 'pull'; button.dataset.card = item.id;
    button.style.setProperty('--index', i); button.style.setProperty('--deal', (1.5 - i) * 70 + '%');
    img.src = prints.get(item); img.alt = ''; caption.textContent = item.name;
    button.append(img, caption); button.onclick = () => inspect(item, button); byId('fan').append(button);
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; (inspector.open ? inspector : document.body).append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function png(item) {
    const canvas = document.createElement('canvas'), img = new Image();
    canvas.width = item.w * 2; canvas.height = item.h * 2; img.src = prints.get(item);
    try {
      await img.decode();
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
    } finally { canvas.width = canvas.height = 0; }
  }
  async function exportAll() {
    const files = {};
    for (const item of pack.cards) {
      files['cards/' + item.id + '.svg'] = new TextEncoder().encode(item.svg);
      files['cards/' + item.id + '.png'] = new Uint8Array(await (await png(item)).arrayBuffer());
    }
    for (const item of pack.stickers) files['stickers/' + item.id + '.png'] = new Uint8Array(await (await png(item)).arrayBuffer());
    return new Blob([fflate.zipSync(files, { level: 0 })], {type: 'application/zip'});
  }
  async function run(button, action) {
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try { await action(); }
    catch (error) { announce(local('导出失败：', 'Export failed: ') + error.message); }
    finally { button.disabled = false; button.removeAttribute('aria-busy'); }
  }
  for (const item of pack.stickers) {
    const button = document.createElement('button'), img = new Image();
    button.className = 'die'; button.dataset.sticker = item.id;
    button.title = button.ariaLabel = local('撕下', 'Peel ') + item.name + ' (PNG)';
    img.src = prints.get(item); img.alt = ''; button.append(img); byId('dies').append(button);
    button.onclick = () => run(button, async () => {
      button.classList.remove('peeling'); void button.offsetWidth; button.classList.add('peeling');
      save(await png(item), filename + '-sticker-' + item.id + '.png');
      announce(local('已撕下：', 'Peeled: ') + item.name);
    });
  }
  function canCopyImage() {
    return typeof navigator !== 'undefined' && typeof navigator.clipboard?.write === 'function' && typeof ClipboardItem === 'function';
  }
  function canShareImage() {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File !== 'function') return false;
    try { return Boolean(navigator.canShare({ files: [new File([new Uint8Array(1)], 'creditia.png', { type: 'image/png' })] })); }
    catch { return false; }
  }
  const shareButton = document.querySelector('[data-export="share-png"]');
  if (shareButton) shareButton.hidden = !canShareImage();
  async function copyPngItem(item) {
    const outName = filename + '-' + item.id + '.png';
    const pngPromise = png(item);
    if (!canCopyImage()) {
      save(await pngPromise, outName);
      announce(local('剪贴板不可用，已改为下载 PNG', 'Clipboard unavailable — downloaded PNG instead'));
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
      announce(local('图片已复制到剪贴板', 'Image copied to clipboard'));
      return;
    } catch {
      const blob = await pngPromise;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        announce(local('图片已复制到剪贴板', 'Image copied to clipboard'));
      } catch {
        save(blob, outName);
        announce(local('剪贴板不可用，已改为下载 PNG', 'Clipboard unavailable — downloaded PNG instead'));
      }
    }
  }
  async function sharePngItem(item) {
    const outName = filename + '-' + item.id + '.png';
    const blob = await png(item);
    if (!canShareImage()) {
      save(blob, outName);
      announce(local('系统分享不可用，已改为下载 PNG', 'Native share unavailable — downloaded PNG instead'));
      return;
    }
    const file = new File([blob], outName, { type: 'image/png' });
    try {
      if (!navigator.canShare({ files: [file] })) {
        save(blob, outName);
        announce(local('系统分享不可用，已改为下载 PNG', 'Native share unavailable — downloaded PNG instead'));
        return;
      }
      await navigator.share({ files: [file], title: pack.project + ' · ' + item.name });
      announce(local('已打开系统分享', 'Shared image'));
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      save(blob, outName);
      announce(local('系统分享不可用，已改为下载 PNG', 'Native share unavailable — downloaded PNG instead'));
    }
  }
  document.querySelectorAll('[data-export]').forEach(button => {
    button.onclick = () => run(button, async () => {
      const kind = button.dataset.export, item = current;
      if (kind === 'copy-png') return copyPngItem(item);
      if (kind === 'share-png') return sharePngItem(item);
      if (kind === 'zip') {
        announce(local('正在整理卡片和贴纸…', 'Packing cards and stickers…'));
        save(await exportAll(), filename + '-pack.zip');
      } else if (kind === 'html') save(new Blob([offlineHTML], {type: 'text/html;charset=utf-8'}), filename + '-pack.html');
      else if (kind === 'svg') save(new Blob([item.svg], {type: 'image/svg+xml'}), filename + '-' + item.id + '.svg');
      else save(await png(item), filename + '-' + item.id + '.png');
      announce(local('已开始下载', 'Download started'));
    });
  });
})();
