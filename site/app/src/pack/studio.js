// This exact script runs in the web studio and in the single-file offline edition.
(() => {
  const pristineHTML = '<!doctype html>\n' + document.documentElement.outerHTML;
  const pack = JSON.parse(document.getElementById('pack-data').textContent);
  const byId = id => document.getElementById(id);
  const local = (zh, en) => pack.lang === 'zh' ? zh : en;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sealed = byId('sealed'), collection = byId('collection'), inspector = byId('inspector'), workshop = byId('workshop');
  const packet = byId('pack'), tear = byId('tear'), notice = byId('notice');
  const filename = (pack.project || 'creditia').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  const prints = new Map();
  let current, state = 'sealed', opener, notification;
  let passportIndex = 0;

  const registerSvg = (obj, svg) => prints.set(obj, URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })));
  for (const item of [...pack.cards, ...pack.stickers]) registerSvg(item, item.svg);
  if (pack.vinyl?.discSvg) registerSvg(pack.vinyl, pack.vinyl.discSvg);
  if (pack.passport?.pages) {
    for (const page of pack.passport.pages) registerSvg(page, page.svg);
  }

  document.querySelectorAll('[data-zh]').forEach(el => { el.textContent = el.dataset[pack.lang]; });
  document.querySelectorAll('.pack-project').forEach(el => { el.textContent = pack.project; });
  byId('edition-name').textContent = pack.project + (pack.lang === 'zh' ? ' · 项目纪念卡包' : ' · CARD PACK');
  byId('foil-art').src = pack.foil;
  if (pack.passport?.pages?.length) {
    byId('pack-contents').textContent = local(
      '四张项目纪念卡、一本多项目年度护照年鉴，外加七枚可 DIY 拼贴的透明贴纸。',
      'Four project cards, a multi-project Annual Passport zine, and seven DIY peelable stickers.'
    );
    byId('pack-count').textContent = local(
      '5 张纪念卡（含年度护照）+ 7 枚贴纸',
      '5 CARDS (INCL. PASSPORT) + 7 STICKERS'
    );
  }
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
      state = 'open'; byId('collection-title').focus({ preventScroll: true });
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

  // ── Web Audio API Zero-Dependency Lo-Fi Ambient Synthesizer ──
  const lofi = (() => {
    let ctx = null, master = null, noiseNode = null, chordTimer = null, step = 0, running = false;
    const chords = [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [130.81, 164.81, 196.0, 246.94], // Cmaj7
    ];
    function ensureContext() {
      if (ctx) return ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);
      return ctx;
    }
    function startNoise() {
      if (!ctx || noiseNode) return;
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        const crackle = Math.random() < 0.0004 ? (Math.random() - 0.5) * 0.35 : 0;
        data[i] = (b0 + b1 + b2) * 0.12 + crackle;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
      const gain = ctx.createGain(); gain.gain.value = 0.28;
      src.connect(lp); lp.connect(hp); hp.connect(gain); gain.connect(master);
      src.start();
      noiseNode = src;
    }
    function playChord() {
      if (!ctx || !running) return;
      const now = ctx.currentTime;
      const notes = chords[step++ % chords.length];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 820;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.09, now + 0.35);
      env.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
      filter.connect(env); env.connect(master);
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime((i - 1.5) * 4, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + 2.6);
      });
    }
    return {
      start() {
        const c = ensureContext();
        if (!c) return false;
        if (c.state === 'suspended') c.resume();
        running = true;
        startNoise();
        master.gain.cancelScheduledValues(c.currentTime);
        master.gain.setTargetAtTime(0.42, c.currentTime, 0.15);
        if (!chordTimer) {
          playChord();
          chordTimer = setInterval(playChord, 2600);
        }
        return true;
      },
      stop() {
        running = false;
        clearInterval(chordTimer); chordTimer = null;
        if (ctx && master) {
          const now = ctx.currentTime;
          master.gain.cancelScheduledValues(now);
          master.gain.setTargetAtTime(0.0001, now, 0.08);
          setTimeout(() => {
            if (!running && ctx && ctx.state === 'running') ctx.suspend();
          }, 220);
        }
      },
      isActive: () => running,
    };
  })();

  // ── Interactive Vinyl Turntable ──
  let vinylPlaying = false, vinylFlipped = false, vinylAudioOn = false;
  const turntableEl = byId('vinyl-stage')?.querySelector('.turntable');
  const vinylFlipper = byId('vinyl-flipper');
  const vinylBack = byId('vinyl-back');
  const tonearmBtn = byId('tonearm-btn');
  const vinylPlayBtn = byId('vinyl-play');
  const vinylFlipBtn = byId('vinyl-flip');
  const vinylAudioBtn = byId('vinyl-audio');

  function populateVinyl() {
    if (!pack.vinyl) return;
    byId('vinyl-disc').src = prints.get(pack.vinyl);
    byId('vinyl-disc').alt = pack.vinyl.project + ' 33⅓ RPM';
    byId('vinyl-obi-text').textContent = local('限量压片 · SIDE B', 'LIMITED PRESSING · SIDE B');
    byId('vinyl-back-project').textContent = pack.vinyl.project;
    byId('vinyl-back-sub').textContent = pack.vinyl.subtitle;
    byId('vinyl-a-title').textContent = pack.vinyl.sideA.title;
    byId('vinyl-b-title').textContent = pack.vinyl.sideB.title;
    byId('vinyl-serial').textContent = pack.vinyl.serial;
    const fillList = (id, tracks) => {
      const ul = byId(id); ul.textContent = '';
      for (const tr of tracks) {
        const li = document.createElement('li');
        const idx = document.createElement('span'); idx.textContent = tr.index;
        const name = document.createElement('span'); name.textContent = tr.name;
        const val = document.createElement('strong'); val.textContent = tr.value;
        li.append(idx, name, val); ul.append(li);
      }
    };
    fillList('vinyl-a-list', pack.vinyl.sideA.tracks);
    fillList('vinyl-b-list', pack.vinyl.sideB.tracks);
    const notesEl = byId('vinyl-notes'); notesEl.textContent = '';
    for (const line of pack.vinyl.sideB.notes) {
      const p = document.createElement('div'); p.textContent = line; notesEl.append(p);
    }
  }
  populateVinyl();

  function syncVinylUI() {
    if (!turntableEl || !vinylFlipper || !vinylBack || !tonearmBtn || !vinylPlayBtn || !vinylFlipBtn || !vinylAudioBtn) return;
    turntableEl.classList.toggle('playing', vinylPlaying);
    vinylFlipper.classList.toggle('flipped', vinylFlipped);
    vinylBack.setAttribute('aria-hidden', String(!vinylFlipped));
    tonearmBtn.setAttribute('aria-pressed', String(vinylPlaying));
    tonearmBtn.title = tonearmBtn.ariaLabel = vinylPlaying ? local('抬起唱针', 'Lift needle') : local('落针播放', 'Drop needle');
    vinylPlayBtn.setAttribute('aria-pressed', String(vinylPlaying));
    vinylPlayBtn.textContent = vinylPlaying ? local('⏸ 抬起唱针', '⏸ Lift Needle') : local('▶ 落针播放', '▶ Drop Needle');
    vinylFlipBtn.setAttribute('aria-pressed', String(vinylFlipped));
    vinylFlipBtn.textContent = vinylFlipped ? local('↻ 翻回 A 面', '↻ Flip to Side A') : local('↻ 翻至 B 面', '↻ Flip to Side B');
    vinylAudioBtn.setAttribute('aria-pressed', String(vinylAudioOn));
    vinylAudioBtn.textContent = vinylAudioOn ? local('🔊 Lo-Fi 氛围音：开', '🔊 Lo-Fi Audio: On') : local('🔇 Lo-Fi 氛围音：关', '🔇 Lo-Fi Audio: Off');
    byId('vinyl-state-label').textContent = vinylPlaying ? local('33⅓ RPM · 播放中', '33⅓ RPM · SPINNING') : local('33⅓ RPM · 待机', '33⅓ RPM · STANDBY');
    if (vinylPlaying && vinylAudioOn && inspector.open && current?.id === 'vinyl') lofi.start();
    else lofi.stop();
  }
  function stopVinyl() {
    vinylPlaying = false;
    lofi.stop();
    syncVinylUI();
  }
  function toggleNeedle() {
    if (vinylFlipped) vinylFlipped = false;
    vinylPlaying = !vinylPlaying;
    syncVinylUI();
  }
  if (tonearmBtn) tonearmBtn.onclick = toggleNeedle;
  if (vinylPlayBtn) vinylPlayBtn.onclick = toggleNeedle;
  if (vinylFlipBtn) vinylFlipBtn.onclick = () => {
    vinylFlipped = !vinylFlipped;
    syncVinylUI();
  };
  if (vinylAudioBtn) vinylAudioBtn.onclick = () => {
    vinylAudioOn = !vinylAudioOn;
    if (vinylAudioOn && !vinylPlaying) vinylPlaying = true;
    syncVinylUI();
    if (vinylAudioOn) announce(local('已开启柔和 Lo-Fi 氛围音', 'Lo-Fi ambient audio enabled'));
  };
  document.addEventListener?.('visibilitychange', () => { if (document.hidden) lofi.stop(); });
  addEventListener('pagehide', () => lofi.stop());

  // ── Annual Passport Page Viewer ──
  function activeExportItem() {
    if (current?.id === 'passport' && pack.passport?.pages?.length) {
      return pack.passport.pages[passportIndex] || pack.passport.pages[0];
    }
    return current;
  }
  function renderPassportPage(index) {
    const pages = pack.passport?.pages;
    if (!pages?.length) return;
    passportIndex = Math.max(0, Math.min(pages.length - 1, index));
    const page = pages[passportIndex];
    byId('print').src = prints.get(page);
    byId('print').alt = page.name;
    byId('print-name').textContent = page.name;
    byId('print-size').textContent = page.w * 2 + ' × ' + page.h * 2 + ' PX / PNG';
    byId('passport-indicator').textContent = (passportIndex + 1) + ' / ' + pages.length;
    byId('passport-meta').textContent = local(
      '共 ' + pages.length + ' 页（封面 + ' + (pages.length - 1) + ' 页项目签证戳），可使用方向键或按钮翻页。',
      pages.length + ' pages (cover + ' + (pages.length - 1) + ' visa pages). Use arrow keys or buttons to turn pages.'
    );
    byId('passport-prev').disabled = passportIndex === 0;
    byId('passport-next').disabled = passportIndex === pages.length - 1;
    const pills = byId('passport-pills'); pills.textContent = '';
    pages.forEach((p, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'page-pill';
      btn.textContent = idx === 0 ? local('封面', 'Cover') : local('P.' + idx, 'P.' + idx);
      if (idx === passportIndex) btn.setAttribute('aria-current', 'page');
      btn.onclick = () => renderPassportPage(idx);
      pills.append(btn);
    });
  }
  const onClick = (id, fn) => { const el = byId(id); if (el) el.onclick = fn; };
  onClick('passport-prev', () => renderPassportPage(passportIndex - 1));
  onClick('passport-next', () => renderPassportPage(passportIndex + 1));
  inspector.addEventListener('keydown', e => {
    if (current?.id !== 'passport' || !pack.passport?.pages?.length) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); renderPassportPage(passportIndex - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); renderPassportPage(passportIndex + 1); }
  });

  // ── Inspector Modal ──
  function inspect(item, button) {
    current = item; opener = button;
    const isVinyl = item.id === 'vinyl' && !!pack.vinyl;
    const isPassport = item.id === 'passport' && !!pack.passport?.pages?.length;
    byId('print-tilt').hidden = isVinyl;
    byId('vinyl-stage').hidden = !isVinyl;
    byId('vinyl-controls').hidden = !isVinyl;
    byId('passport-nav').hidden = !isPassport;
    byId('peeler').hidden = item.id !== 'stickers';
    if (isPassport) {
      renderPassportPage(0);
    } else {
      byId('print').src = prints.get(item); byId('print').alt = item.name;
      byId('print-name').textContent = item.name;
      byId('print-size').textContent = item.w * 2 + ' × ' + item.h * 2 + ' PX / PNG';
    }
    if (isVinyl) {
      vinylFlipped = false; vinylPlaying = false;
      syncVinylUI();
    }
    inspector.append(notice);
    inspector.showModal(); inspector.scrollTop = 0; byId('close').focus({ preventScroll: true });
  }
  byId('close').onclick = () => inspector.close();
  inspector.addEventListener('close', () => {
    stopVinyl();
    notice.textContent = ''; document.body.append(notice); opener?.focus({ preventScroll: true });
  });

  const fan = byId('fan');
  fan.dataset.count = String(pack.cards.length);
  for (const [i, item] of pack.cards.entries()) {
    const button = document.createElement('button'), img = new Image(), caption = document.createElement('span');
    button.className = 'pull'; button.dataset.card = item.id;
    button.style.setProperty('--index', i); button.style.setProperty('--deal', ((pack.cards.length - 1) / 2 - i) * 70 + '%');
    img.src = prints.get(item); img.alt = ''; caption.textContent = item.name;
    button.append(img, caption); button.onclick = () => inspect(item, button); fan.append(button);
  }

  // ── Sticker DIY Studio ──
  const SURFACES = {
    laptop: { w: 880, h: 560, baseWidth: 0.24 },
    phone: { w: 460, h: 880, baseWidth: 0.42 },
  };
  const stickerMap = new Map(pack.stickers.map(s => [s.id, s]));
  const diy = {
    surface: pack.diyLayout?.surface === 'phone' ? 'phone' : 'laptop',
    items: [],
    selected: null,
    zCounter: 1,
  };
  if (Array.isArray(pack.diyLayout?.items)) {
    for (const raw of pack.diyLayout.items) {
      if (!stickerMap.has(raw.id)) continue;
      const z = Number(raw.z) || diy.zCounter++;
      diy.zCounter = Math.max(diy.zCounter, z + 1);
      diy.items.push({
        id: raw.id,
        x: Math.max(0.06, Math.min(0.94, Number(raw.x) || 0.5)),
        y: Math.max(0.06, Math.min(0.94, Number(raw.y) || 0.5)),
        scale: Math.max(0.4, Math.min(1.8, Number(raw.scale) || 1)),
        rot: Math.max(-180, Math.min(180, Number(raw.rot) || 0)),
        z,
      });
    }
    if (diy.items.length) diy.selected = diy.items[diy.items.length - 1].id;
  }

  function surfaceSvgMarkup(kind) {
    if (kind === 'phone') {
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 880">' +
        '<defs><linearGradient id="phbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#282538"/><stop offset="1" stop-color="#14131f"/></linearGradient></defs>' +
        '<rect x="10" y="10" width="440" height="860" rx="68" fill="url(#phbg)" stroke="#625c7a" stroke-width="5"/>' +
        '<rect x="22" y="22" width="416" height="836" rx="58" fill="none" stroke="#ffffff1c" stroke-width="1.5"/>' +
        '<rect x="46" y="46" width="166" height="172" rx="34" fill="#0d0c14" stroke="#4c4760" stroke-width="3"/>' +
        '<circle cx="96" cy="96" r="28" fill="#1b1929" stroke="#5c5674" stroke-width="3"/><circle cx="96" cy="96" r="13" fill="#0b0c14"/>' +
        '<circle cx="96" cy="168" r="28" fill="#1b1929" stroke="#5c5674" stroke-width="3"/><circle cx="96" cy="168" r="13" fill="#0b0c14"/>' +
        '<circle cx="164" cy="132" r="26" fill="#1b1929" stroke="#5c5674" stroke-width="3"/><circle cx="164" cy="132" r="11" fill="#0b0c14"/>' +
        '<circle cx="164" cy="82" r="9" fill="#f3e6b8" opacity=".85"/>' +
        '<circle cx="230" cy="460" r="88" fill="none" stroke="#ffffff1a" stroke-width="12"/>' +
        '<rect x="223" y="576" width="14" height="54" rx="7" fill="#ffffff1a"/>' +
        '</svg>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 560">' +
      '<defs><linearGradient id="lpbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#312e42"/><stop offset=".55" stop-color="#222030"/><stop offset="1" stop-color="#171622"/></linearGradient></defs>' +
      '<rect x="10" y="10" width="860" height="540" rx="28" fill="url(#lpbg)" stroke="#686280" stroke-width="4"/>' +
      '<rect x="24" y="24" width="832" height="512" rx="20" fill="none" stroke="#ffffff18" stroke-width="1.5"/>' +
      '<circle cx="440" cy="280" r="36" fill="#ffffff0d" stroke="#ffffff22" stroke-width="1.5"/>' +
      '<path d="M440 256 L444 276 L464 280 L444 284 L440 304 L436 284 L416 280 L436 276 Z" fill="#ffffff29"/>' +
      '<rect x="330" y="534" width="220" height="8" rx="4" fill="#0f0e16"/>' +
      '</svg>';
  }

  const diyBoard = byId('diy-board'), diyLayer = byId('diy-layer'), diyBaseSvg = byId('diy-base-svg'), diyTray = byId('diy-tray');
  const scaleInput = byId('diy-scale'), scaleVal = byId('diy-scale-val');
  const rotInput = byId('diy-rot'), rotVal = byId('diy-rot-val');
  const selectedNameEl = byId('diy-selected-name');

  function getSelectedItem() {
    return diy.items.find(it => it.id === diy.selected) || null;
  }
  function bringToFront(it) {
    it.z = ++diy.zCounter;
  }
  function renderDiySurface() {
    diyBoard.dataset.surface = diy.surface;
    diyBaseSvg.setAttribute('viewBox', diy.surface === 'phone' ? '0 0 460 880' : '0 0 880 560');
    const parser = new DOMParser();
    const doc = parser.parseFromString(surfaceSvgMarkup(diy.surface), 'image/svg+xml');
    diyBaseSvg.replaceChildren(...doc.documentElement.childNodes);
    document.querySelectorAll('.surface-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.surface === diy.surface));
    });
  }
  function renderDiyControls() {
    const it = getSelectedItem();
    const has = !!it;
    scaleInput.disabled = rotInput.disabled = !has;
    byId('diy-scale-down').disabled = byId('diy-scale-up').disabled = !has;
    byId('diy-rot-left').disabled = byId('diy-rot-right').disabled = !has;
    byId('diy-front').disabled = byId('diy-remove').disabled = !has;
    if (it) {
      const meta = stickerMap.get(it.id);
      selectedNameEl.textContent = local('已选中：', 'Selected: ') + (meta?.name || it.id);
      const pctScale = Math.round(it.scale * 100);
      scaleInput.value = String(pctScale); scaleVal.textContent = pctScale + '%';
      rotInput.value = String(Math.round(it.rot)); rotVal.textContent = Math.round(it.rot) + '°';
    } else {
      selectedNameEl.textContent = local('点击托盘或画布选择贴纸', 'Select a sticker to adjust');
      scaleInput.value = '100'; scaleVal.textContent = '100%';
      rotInput.value = '0'; rotVal.textContent = '0°';
    }
    diyTray.querySelectorAll('.tray-btn').forEach(btn => {
      btn.classList.toggle('placed', diy.items.some(x => x.id === btn.dataset.sticker));
    });
  }
  function renderDiyItems() {
    const spec = SURFACES[diy.surface];
    const sorted = [...diy.items].sort((a, b) => a.z - b.z);
    diyLayer.textContent = '';
    for (const it of sorted) {
      const meta = stickerMap.get(it.id);
      if (!meta) continue;
      const el = document.createElement('div');
      el.className = 'diy-item' + (it.id === diy.selected ? ' selected' : '');
      el.tabIndex = 0; el.role = 'button';
      el.dataset.sticker = it.id;
      el.ariaLabel = meta.name;
      const widthPct = spec.baseWidth * 100;
      const heightPct = (spec.baseWidth * spec.w * (meta.h / meta.w) / spec.h) * 100;
      el.style.width = widthPct + '%';
      el.style.height = heightPct + '%';
      el.style.left = (it.x * 100) + '%';
      el.style.top = (it.y * 100) + '%';
      el.style.zIndex = String(it.z);
      el.style.transform = `translate(-50%, -50%) rotate(${it.rot}deg) scale(${it.scale})`;
      const img = new Image(); img.src = prints.get(meta); img.alt = '';
      el.append(img);
      attachStickerPointer(el, it);
      el.addEventListener('focus', () => {
        if (diy.selected !== it.id) { diy.selected = it.id; renderDiyControls(); updateSelectedClass(); }
      });
      el.addEventListener('keydown', e => {
        const step = e.shiftKey ? 0.04 : 0.015;
        if (e.key === 'ArrowLeft') { e.preventDefault(); it.x = Math.max(0.06, it.x - step); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); it.x = Math.min(0.94, it.x + step); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); it.y = Math.max(0.06, it.y - step); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); it.y = Math.min(0.94, it.y + step); }
        else if (e.key === '[' || e.key === ',') { e.preventDefault(); it.rot = Math.max(-180, it.rot - 10); }
        else if (e.key === ']' || e.key === '.') { e.preventDefault(); it.rot = Math.min(180, it.rot + 10); }
        else if (e.key === '+' || e.key === '=') { e.preventDefault(); it.scale = Math.min(1.8, +(it.scale + 0.1).toFixed(2)); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); it.scale = Math.max(0.4, +(it.scale - 0.1).toFixed(2)); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeDiyItem(it.id); return; }
        else return;
        applyItemStyle(el, it); renderDiyControls();
      });
      diyLayer.append(el);
    }
    renderDiyControls();
  }
  function updateSelectedClass() {
    diyLayer.querySelectorAll('.diy-item').forEach(node => {
      node.classList.toggle('selected', node.dataset.sticker === diy.selected);
    });
  }
  function applyItemStyle(el, it) {
    el.style.left = (it.x * 100) + '%';
    el.style.top = (it.y * 100) + '%';
    el.style.zIndex = String(it.z);
    el.style.transform = `translate(-50%, -50%) rotate(${it.rot}deg) scale(${it.scale})`;
  }

  // Pointer drag + two-finger pinch zoom/rotate
  const activePointers = new Map();
  let pinchStart = null;
  function attachStickerPointer(el, it) {
    let startX = 0, startY = 0, origX = 0, origY = 0, dragging = false;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      diy.selected = it.id;
      bringToFront(it);
      updateSelectedClass();
      applyItemStyle(el, it);
      renderDiyControls();
      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        pinchStart = {
          id: it.id,
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
          angle: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI,
          scale: it.scale,
          rot: it.rot,
        };
        dragging = false;
      } else {
        dragging = true;
        startX = e.clientX; startY = e.clientY;
        origX = it.x; origY = it.y;
      }
    });
    el.addEventListener('pointermove', e => {
      if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2 && pinchStart?.id === it.id) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
        it.scale = Math.max(0.4, Math.min(1.8, pinchStart.scale * (dist / pinchStart.dist)));
        it.rot = Math.max(-180, Math.min(180, Math.round(pinchStart.rot + (angle - pinchStart.angle))));
        applyItemStyle(el, it); renderDiyControls();
        return;
      }
      if (!dragging) return;
      const b = diyBoard.getBoundingClientRect();
      it.x = Math.max(0.06, Math.min(0.94, origX + (e.clientX - startX) / b.width));
      it.y = Math.max(0.06, Math.min(0.94, origY + (e.clientY - startY) / b.height));
      applyItemStyle(el, it);
    });
    const end = e => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) pinchStart = null;
      dragging = false;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  function addOrSelectSticker(id) {
    const existing = diy.items.find(it => it.id === id);
    if (existing) {
      diy.selected = existing.id;
      bringToFront(existing);
      renderDiyItems();
      return;
    }
    const idx = diy.items.length;
    const isPhone = diy.surface === 'phone';
    const x = isPhone ? (idx % 2 ? 0.66 : 0.34) : 0.22 + (idx % 4) * 0.19;
    const y = isPhone ? Math.min(0.84, 0.36 + Math.floor(idx / 2) * 0.16) : (idx < 4 ? 0.34 : 0.66);
    const it = { id, x, y, scale: 1, rot: (idx % 2 ? 1 : -1) * (4 + (idx * 3) % 9), z: ++diy.zCounter };
    diy.items.push(it);
    diy.selected = id;
    renderDiyItems();
  }
  function removeDiyItem(id) {
    diy.items = diy.items.filter(it => it.id !== id);
    diy.selected = diy.items.length ? diy.items[diy.items.length - 1].id : null;
    renderDiyItems();
  }
  function shuffleDiyLayout() {
    const isPhone = diy.surface === 'phone';
    const slots = isPhone
      ? [[0.68, 0.22], [0.30, 0.37], [0.68, 0.42], [0.34, 0.57], [0.68, 0.62], [0.32, 0.77], [0.66, 0.81]]
      : [[0.20, 0.28], [0.50, 0.26], [0.80, 0.29], [0.22, 0.69], [0.46, 0.56], [0.66, 0.74], [0.83, 0.64]];
    const order = [...pack.stickers].sort(() => Math.random() - 0.5);
    diy.items = order.map((s, i) => {
      const [sx, sy] = slots[i % slots.length];
      const jitterX = (Math.random() - 0.5) * 0.05;
      const jitterY = (Math.random() - 0.5) * 0.05;
      return {
        id: s.id,
        x: Math.max(0.12, Math.min(0.88, +(sx + jitterX).toFixed(3))),
        y: Math.max(0.14, Math.min(0.86, +(sy + jitterY).toFixed(3))),
        scale: +(0.86 + Math.random() * 0.24).toFixed(2),
        rot: Math.round((Math.random() - 0.5) * 28),
        z: ++diy.zCounter,
      };
    });
    diy.selected = diy.items[diy.items.length - 1]?.id || null;
    renderDiyItems();
  }

  if (diyTray) {
    for (const item of pack.stickers) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'tray-btn'; btn.dataset.sticker = item.id;
      btn.title = btn.ariaLabel = item.name;
      const img = new Image(); img.src = prints.get(item); img.alt = '';
      btn.append(img);
      btn.onclick = () => addOrSelectSticker(item.id);
      diyTray.append(btn);
    }
  }
  document.querySelectorAll('.surface-btn').forEach(btn => {
    btn.onclick = () => {
      diy.surface = btn.dataset.surface === 'phone' ? 'phone' : 'laptop';
      renderDiySurface();
      renderDiyItems();
    };
  });
  if (scaleInput) scaleInput.oninput = () => {
    const it = getSelectedItem(); if (!it) return;
    it.scale = Number(scaleInput.value) / 100;
    const el = diyLayer.querySelector(`[data-sticker="${it.id}"]`);
    if (el) applyItemStyle(el, it);
    scaleVal.textContent = scaleInput.value + '%';
  };
  if (rotInput) rotInput.oninput = () => {
    const it = getSelectedItem(); if (!it) return;
    it.rot = Number(rotInput.value);
    const el = diyLayer.querySelector(`[data-sticker="${it.id}"]`);
    if (el) applyItemStyle(el, it);
    rotVal.textContent = rotInput.value + '°';
  };
  onClick('diy-scale-down', () => {
    const it = getSelectedItem(); if (!it) return;
    it.scale = Math.max(0.4, +(it.scale - 0.1).toFixed(2)); renderDiyItems();
  });
  onClick('diy-scale-up', () => {
    const it = getSelectedItem(); if (!it) return;
    it.scale = Math.min(1.8, +(it.scale + 0.1).toFixed(2)); renderDiyItems();
  });
  onClick('diy-rot-left', () => {
    const it = getSelectedItem(); if (!it) return;
    it.rot = Math.max(-180, it.rot - 15); renderDiyItems();
  });
  onClick('diy-rot-right', () => {
    const it = getSelectedItem(); if (!it) return;
    it.rot = Math.min(180, it.rot + 15); renderDiyItems();
  });
  onClick('diy-front', () => {
    const it = getSelectedItem(); if (!it) return;
    bringToFront(it); renderDiyItems();
  });
  onClick('diy-remove', () => {
    const it = getSelectedItem(); if (!it) return;
    removeDiyItem(it.id);
  });
  onClick('diy-shuffle', shuffleDiyLayout);
  onClick('diy-reset', () => { diy.items = []; diy.selected = null; renderDiyItems(); });

  let workshopOpener = null;
  function openWorkshop(trigger) {
    if (!workshop) return;
    workshopOpener = trigger;
    if (inspector.open) inspector.close();
    renderDiySurface();
    if (!diy.items.length) shuffleDiyLayout();
    else renderDiyItems();
    workshop.append(notice);
    workshop.showModal();
    workshop.scrollTop = 0;
    byId('workshop-close').focus({ preventScroll: true });
  }
  onClick('open-diy', () => openWorkshop(byId('open-diy')));
  onClick('peeler-open-diy', () => openWorkshop(byId('peeler-open-diy')));
  onClick('workshop-close', () => workshop?.close());
  workshop?.addEventListener('close', () => {
    notice.textContent = ''; document.body.append(notice); workshopOpener?.focus({ preventScroll: true });
  });

  async function renderDiyPng() {
    const spec = SURFACES[diy.surface];
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = spec.w * scale; canvas.height = spec.h * scale;
    const ctx = canvas.getContext('2d');
    const baseBlob = new Blob([surfaceSvgMarkup(diy.surface)], { type: 'image/svg+xml;charset=utf-8' });
    const baseUrl = URL.createObjectURL(baseBlob);
    try {
      const baseImg = new Image();
      baseImg.src = baseUrl;
      await baseImg.decode();
      ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);
      const sorted = [...diy.items].sort((a, b) => a.z - b.z);
      for (const it of sorted) {
        const meta = stickerMap.get(it.id); if (!meta) continue;
        const img = new Image(); img.src = prints.get(meta);
        await img.decode();
        const drawW = spec.w * spec.baseWidth * scale * it.scale;
        const drawH = drawW * (meta.h / meta.w);
        ctx.save();
        ctx.translate(it.x * canvas.width, it.y * canvas.height);
        ctx.rotate(it.rot * Math.PI / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
      return await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG encoding failed')), 'image/png'));
    } finally {
      URL.revokeObjectURL(baseUrl);
      canvas.width = canvas.height = 0;
    }
  }
  onClick('diy-export-png', () => run(byId('diy-export-png'), async () => {
    save(await renderDiyPng(), filename + '-diy-' + diy.surface + '.png');
    announce(local('已导出 2× 贴纸拼贴图', 'Exported 2× Sticker DIY PNG'));
  }));

  function buildOfflineHTML() {
    const updated = { ...pack };
    if (diy.items.length) {
      updated.diyLayout = {
        surface: diy.surface,
        items: diy.items.map(({ id, x, y, scale, rot, z }) => ({ id, x, y, scale, rot, z })),
      };
    } else {
      delete updated.diyLayout;
    }
    const serialized = JSON.stringify(updated)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    return pristineHTML.replace(
      /(<script id="pack-data" type="application\/json">)[\s\S]*?(<\/script>)/,
      (_, open, close) => open + serialized + close
    );
  }

  // ── File Saving & Exports ──
  function save(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name;
    const host = workshop.open ? workshop : inspector.open ? inspector : document.body;
    host.append(a); a.click(); a.remove();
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
    if (pack.passport?.pages?.length) {
      for (const page of pack.passport.pages) {
        files['passport/' + page.id + '.svg'] = new TextEncoder().encode(page.svg);
        files['passport/' + page.id + '.png'] = new Uint8Array(await (await png(page)).arrayBuffer());
      }
    }
    return new Blob([fflate.zipSync(files, { level: 0 })], { type: 'application/zip' });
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
  document.querySelectorAll('[data-export]').forEach(button => {
    button.onclick = () => run(button, async () => {
      const kind = button.dataset.export, item = activeExportItem();
      if (kind === 'zip') {
        announce(local('正在整理卡片和贴纸…', 'Packing cards and stickers…'));
        save(await exportAll(), filename + '-pack.zip');
      } else if (kind === 'html') {
        save(new Blob([buildOfflineHTML()], { type: 'text/html;charset=utf-8' }), filename + '-pack.html');
      } else if (kind === 'svg') {
        save(new Blob([item.svg], { type: 'image/svg+xml' }), filename + '-' + item.id + '.svg');
      } else {
        save(await png(item), filename + '-' + item.id + '.png');
      }
      announce(local('已开始下载', 'Download started'));
    });
  });
})();
