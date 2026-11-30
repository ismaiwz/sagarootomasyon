(() => {
  'use strict';
  const VERSION = 'v7.6 · iaydinlik';
  if (window.__sagaProd) { try { window.__sagaProd.destroy(); } catch (e) {} }

  /* ================== AYARLAR ================== */
  const CFG = {
    sel: {
      // Productie (Validate)
      add:       '#toolbarCRUD_Productie > button.sg-type-button.sg-theme--heather.first-item__top.pull--left.buttonOperationAdd_Productie',
      save:      '#toolbarCRUD_Productie > button.sg-type-button.sg-theme--heather.pull--left.buttonOperationSave_Productie',
      code:      '#dropdownAlternateInput_CodArticol_Productie',
      qty:       '#inputBox_CANTITATE_Productie',
      validate:  '#extratoolbarValidez',
      warning:   '#textWarning',
      mainRow:   'tr.rowSelectable_Productie',
      detailTbl: '#tableMainDiv_ProductieDetalii',
      mainTbl:   '[id^="tableMainDiv_Productie"]:not([id*="Detalii"])',
      suggestion:'.ui-autocomplete li, .dropdown-menu li, [role="option"], .tt-suggestion, .autocomplete-suggestion, .dropdown-item',

      // IesiriDetalii (Ekle)
      iesDetAdd:    '#toolbarCRUD_IesiriDetalii button.buttonOperationAdd_IesiriDetalii',
      iesDetSave:   '#toolbarCRUD_IesiriDetalii button.buttonOperationSave_IesiriDetalii',
      iesDetCancel: '#toolbarCRUD_IesiriDetalii button.buttonOperationCancel_IesiriDetalii',
      iesDetTbl:    '#tableMain_IesiriDetalii',
      iesDetCod:    '#dropdownAlternateInput_CodArticol',
      iesDetArt:    '#dropdownAlternateInput_Articol',
      iesDetQty:    '#inputBox_Cantitate_IesiriDetalii',
    },
    urlRegex:       /Productie\/?([?#].*)?$/i,
    iesiriUrlRegex: /Iesiri\/?([?#].*)?$/i,
    ms: {
      afterAdd: 900, typeChar: 25, afterCode: 600, afterQty: 300,
      afterSave: 1200, saveWait: 5000, validateWait: 5000, validateWaitAfterDelete: 8000, step: 450, afterSelect: 500, afterChoiceWait: 15000,
    },
    maxValidateRounds: 100,
    clearNr: true,
    deletePosterior: true,
    priceAdjust: false,
    fixPrice: true,
    verifyLock: true,
    confirmValidateAll: true,
    pauseOnUnknown: true,
    bigJob: 100,
    maxConsecutiveFail: 5,
    unknownWaitMs: 20000,
    retries: 2,
    scanMs: 180000,
    stopOnError: false,
    decimalComma: false,
    warnRegex: /articolul\s+(.+)\s+\(([^()]+)\)/i,
    confirms: [
      { re: /prestabilit/i, btn: '#buttonChooseYes', label: 'Da (Enter)' },
      { re: /devalid/i, btn: '#buttonChooseYes', label: 'Da' },
      { re: /renun/i, btn: '#buttonChooseYes', label: 'Da' },
      { re: /actualizarea consumurilor/i, btn: '#buttonChooseYes', label: 'Da (tüketimler reçeteye göre güncellensin)' },
      { re: /posterioare datei/i, btn: ['#buttonChooseYesAll', '#buttonChooseYes'], label: 'Da (toate)', enter: false, collect: true },
    ],
    storeKey: '__sagaProdList',
  };

  /* ================== YARDIMCILAR ================== */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const isProductie = () => CFG.urlRegex.test(location.href);
  const isIesiri = () => CFG.iesiriUrlRegex.test(location.href);
  const activeSaveBtn = () => $(isIesiri() ? CFG.sel.iesDetSave : CFG.sel.save);
  const state = { list: [], running: false, stop: false, raw: [], seq: 1 };
  const checkStop = () => { if (state.stop) throw new Error('STOP'); };
  let host;

  const terr = msg => { const e = new Error(msg); e.transient = true; return e; };
  const skipErr = msg => { const e = new Error(msg); e.skip = true; return e; };
  const crit = msg => { const e = new Error(msg); e.critical = true; return e; };
  const isOnline = () => navigator.onLine !== false;
  async function waitOnline() {
    if (isOnline()) return;
    log('İnternet yok, bağlantı bekleniyor…', 'warn');
    while (!isOnline()) { checkStop(); await sleep(1500); }
    log('Bağlantı geri geldi, devam ediliyor', 'good');
    await sleep(1500);
  }

  async function waitFor(fn, timeout = 8000, step = 100) {
    let t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      checkStop();
      if (!isOnline()) { const p = Date.now(); await waitOnline(); t0 += Date.now() - p; }
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  const normName = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[()\[\],.;:\/\\\-+*'"]+/g, ' ').replace(/\s+/g, ' ').trim()
    .split(' ').filter(w => w && w !== 'OTOPENI').join(' ');

  const NAME_KEY = '__sagaProdNames';
  let nameMap = {};
  try { nameMap = JSON.parse(localStorage.getItem(NAME_KEY) || '{}'); } catch (e) {}
  const saveNames = () => { try { localStorage.setItem(NAME_KEY, JSON.stringify(nameMap)); } catch (e) {} };
  function learnName(name, code) {
    const k = normName(name);
    if (k && /^\d{4,}$/.test(String(code || '')) && nameMap[k] !== code) { nameMap[k] = code; saveNames(); }
  }
  function harvestNames() { try { mainRows().forEach(r => learnName(fieldText(r, 'DENUMIRE'), fieldText(r, 'COD'))); } catch (e) {} }

  const KEYS = { Enter: 13, Escape: 27, Delete: 46, Tab: 9, ArrowDown: 40 };
  const PUNCT = { '.': [190, 'Period'], ',': [188, 'Comma'], '-': [189, 'Minus'], '_': [189, 'Minus'], '/': [191, 'Slash'], ' ': [32, 'Space'], ':': [186, 'Semicolon'], ';': [186, 'Semicolon'], '+': [187, 'Equal'], '(': [57, 'Digit9'], ')': [48, 'Digit0'], '*': [56, 'Digit8'], "'": [222, 'Quote'], '"': [222, 'Quote'] };
  function key(k, opt = {}, target) {
    let t = target || document.activeElement || document.body;
    if (t === host || (host && host.contains(t))) t = document.body;
    let kc = 0, code = 'Unidentified';
    if (KEYS[k]) { kc = KEYS[k]; code = k; }
    else if (/^[a-z]$/i.test(k)) { kc = k.toUpperCase().charCodeAt(0); code = 'Key' + k.toUpperCase(); }
    else if (/^[0-9]$/.test(k)) { kc = k.charCodeAt(0); code = 'Digit' + k; }
    else if (PUNCT[k]) { kc = PUNCT[k][0]; code = PUNCT[k][1]; }
    ['keydown', 'keypress', 'keyup'].forEach(type => {
      const ev = new KeyboardEvent(type, { key: k, code, bubbles: true, cancelable: true, ...opt });
      Object.defineProperty(ev, 'keyCode', { get: () => kc });
      Object.defineProperty(ev, 'which', { get: () => kc });
      t.dispatchEvent(ev);
    });
  }

  function setVal(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function typeInto(el, text) {
    el.focus(); el.select && el.select();
    setVal(el, '');
    let cur = '';
    for (const ch of String(text)) {
      checkStop();
      cur += ch;
      key(ch, {}, el);
      setVal(el, cur);
      await sleep(CFG.ms.typeChar);
    }
    el.dispatchEvent(new Event('keyup', { bubbles: true }));
  }

  function clickEl(el) {
    ['mousedown', 'mouseup', 'click'].forEach(t =>
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
  }

  // Gerçek Tab tuşu gönderir; tarayıcı odağı kaydırmazsa satırdaki sıradaki aktif inputa geçer
  async function pressTab(el, waitMs = 200) {
    const cur = el || document.activeElement;
    if (!cur) return null;
    key('Tab', {}, cur);
    await sleep(waitMs);
    if (document.activeElement && document.activeElement !== cur && document.activeElement !== document.body) {
      return document.activeElement;
    }
    const row = cur.closest('tr.inEditRow') || cur.closest('tr');
    if (row) {
      const focusables = $$('input:not([type="hidden"]):not([disabled]):not([readonly]), button.custom-dd-btn:not([disabled]), select:not([disabled])', row)
        .filter(x => visible(x) && x.tabIndex !== -1);
      const idx = focusables.indexOf(cur);
      if (idx >= 0 && focusables[idx + 1]) {
        cur.dispatchEvent(new Event('change', { bubbles: true }));
        cur.blur();
        const nxt = focusables[idx + 1];
        nxt.focus();
        await sleep(120);
        return nxt;
      }
    }
    return document.activeElement;
  }

  const toQty = a => {
    let s = String(a ?? '').trim().replace(/\s/g, '');
    if (CFG.decimalComma) s = s.replace('.', ',');
    else if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.');
    return s;
  };

  function toDate(v) {
    if (v === '' || v == null) return '';
    const pad = n => String(n).padStart(2, '0');
    const fmt = (d, m, y) => (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2000 && y <= 2100) ? `${pad(d)}.${pad(m)}.${y}` : '';
    const t = String(v).trim();
    if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(t)) {
      const n = +v;
      if (!(n > 20000 && n < 80000)) return '';
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
      return fmt(d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear());
    }
    let m = t.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/);
    if (m) return fmt(+m[1], +m[2], +m[3]);
    m = t.match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/);
    if (m) return fmt(+m[3], +m[2], +m[1]);
    return '';
  }
  const defaultDate = () => { const v = (q('dd') && q('dd').value) || ''; const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };

  /* ================== SAYFA İŞLEMLERİ ================== */
  const cellsOf = r => $$('td, [role="gridcell"]', r).map(c => norm(c.textContent)).filter(Boolean);

  function gridRows(sel) {
    const tbl = $(sel);
    if (!tbl) return [];
    let rows = $$('tbody tr', tbl);
    if (!rows.length) rows = $$('[role="row"]', tbl);
    return rows.filter(visible);
  }
  const detailRows = () => gridRows(CFG.sel.detailTbl);
  const mainRows = () => $$(CFG.sel.mainRow).filter(visible);

  let postSeen = [];
  const choiceVisible = () => { const e = $('#textChoice'); return visible(e) ? e : null; };
  async function handleChoice() {
    const c = choiceVisible();
    if (!c) return false;
    const text = c.textContent.replace(/\s+/g, ' ').trim();
    if (/stergerea inregistrarii/i.test(text)) {
      const box0 = c.closest('.modal-content, .modal, [role="dialog"]') || document;
      const want = state.deleting ? /^\W*sterge\W*$/i : /^\W*(anuleaza|nu)\W*$/i;
      const b0 = $$('button, .btn, [role="button"]', box0).find(b => visible(b) && want.test(b.textContent.trim()));
      if (b0) { b0.click(); await waitFor(() => !visible(c), 1500, 100); }
      if (!state.deleting) throw terr('Beklenmeyen silme sorusu İPTAL edildi (kayıt silinmedi)');
      return true;
    }
    const rule = CFG.confirms.find(x => x.re.test(text));
    if (!rule) {
      if (!CFG.pauseOnUnknown) throw new Error('Bilinmeyen onay penceresi, dokunmadım: ' + text.slice(0, 160));
      log(`   BİLİNMEYEN SORU (istersen elle cevapla; ${Math.round(CFG.unknownWaitMs / 1000)} sn sonra Nu denecek): ` + text.slice(0, 200), 'err');
      const gone = await waitFor(() => !visible(c), CFG.unknownWaitMs, 300);
      if (gone) { log('   soru cevaplandı, devam ediliyor', 'good'); await sleep(500); return true; }
      const box1 = c.closest('.modal-content, .modal, [role="dialog"]') || document;
      const no = $('#buttonChooseNo') || $$('button, .btn', box1).find(b => visible(b) && /^\W*(nu|anuleaza)\W*$/i.test(b.textContent.trim()));
      if (no) { no.click(); await waitFor(() => !visible(c), 1500, 100); }
      throw new Error('Bilinmeyen soru cevaplanmadı, Nu denildi: ' + text.slice(0, 160));
    }
    const box = c.closest('.modal-content, .modal, [role="dialog"]') || document;
    let btn = null;
    if (rule.btnText) btn = $$('button, .btn, [role="button"]', box).find(b => visible(b) && rule.btnText.test(b.textContent.trim()));
    if (!btn) btn = [].concat(rule.btn || []).map(x => $(x)).find(b => b && visible(b));
    if (!btn) throw new Error('Onay butonu bulunamadı: ' + [].concat(rule.btn || []).join(' / '));
    log(`   onay: "${text.slice(0, 90)}" -> ${rule.label}`, 'warn');
    if (rule.enter !== false && !rule.btnText) key('Enter', {}, btn);
    if (rule.enter === false || rule.btnText || !(await waitFor(() => !visible(c), 800, 100))) {
      btn.click();
      await waitFor(() => !visible(c), 1500, 100);
    }
    await sleep(400);
    return true;
  }

  const isBtnOn = el => {
    if (!el || !visible(el) || el.disabled || el.hasAttribute('disabled') || /\bdisabled\b/i.test(el.className || '')) return false;
    const cs = getComputedStyle(el);
    return cs.pointerEvents !== 'none' && parseFloat(cs.opacity || '1') > 0.6;
  };
  function toolbarLock() {
    const v = $(CFG.sel.validate), d = findDevalidate();
    if (!v || !d) return 'unknown';
    const von = isBtnOn(v), don = isBtnOn(d);
    if (von && !don) return 'unlocked';
    if (don && !von) return 'locked';
    return 'unknown';
  }
  async function settleToolbar() {
    let st = 'unknown';
    const t0 = Date.now();
    while (Date.now() - t0 < 1000) { st = toolbarLock(); if (st !== 'unknown') return st; await sleep(150); }
    return st;
  }
  const stateDump = () => {
    const v = $(CFG.sel.validate), d = findDevalidate();
    return `sayfa=${isIesiri() ? 'Iesiri' : (isProductie() ? 'Productie' : 'Diğer')} · düzenleme=${isEnabled(activeSaveBtn()) ? 'AÇIK' : 'kapalı'} · Validez=${isBtnOn(v) ? 'aktif' : 'pasif'} · Devalidez=${d && isBtnOn(d) ? 'aktif' : 'pasif'} · kilit=${toolbarLock()}`;
  };

  const isEnabled = el => !!el && visible(el) && !el.disabled && !el.hasAttribute('disabled') && !/\bdisabled\b/i.test(el.className || '');

  async function handleStray() {
    if (state.deleting) return;
    const b = findDialogButton(/^\W*anuleaza\W*$/i);
    if (!b) return;
    const box = b.closest('.modal-content, .modal, [role="dialog"]');
    const text = box ? box.textContent.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    log('   BEKLENMEYEN pencere iptal ediliyor (Anuleaza): ' + text, 'err');
    b.click();
    await sleep(500);
  }

  async function saveRecord() {
    const b0 = activeSaveBtn();
    if (b0 && isEnabled(b0)) b0.click();
    key('s', { altKey: true }, document.body);
    const t0 = Date.now();
    let retried = false;
    while (Date.now() - t0 < CFG.ms.saveWait) {
      checkStop();
      await handleStray();
      if (await handleChoice()) continue;
      if (warnVisible()) return;
      if (!isEnabled(activeSaveBtn())) {
        await sleep(500);
        if (!choiceVisible() && !warnVisible()) return;
        continue;
      }
      if (!retried && Date.now() - t0 > 2500) {
        retried = true;
        log('   kayıt tamamlanmadı, Alt+S tekrar gönderiliyor', 'warn');
        key('s', { altKey: true }, document.body);
        const b = activeSaveBtn();
        if (b && isEnabled(b)) b.click();
      }
      await sleep(150);
    }
    log('   (kayıt bitti mi doğrulanamadı, devam ediliyor)', 'warn');
  }

  async function exitEdit(mode = 'save') {
    for (let i = 0; i < 4; i++) {
      if (!isEnabled(activeSaveBtn())) return true;
      try { const w = warnVisible(); if (w) await dismissModal(w); } catch (e) {}
      if (i === 2) { key('Escape', {}, document.body); await sleep(400); }
      else if ((mode === 'save') === (i % 2 === 0)) await saveRecord();
      else await cancelEdit();
    }
    return !isEnabled(activeSaveBtn());
  }

  async function cancelEdit() {
    const b = isIesiri()
      ? ($(CFG.sel.iesDetCancel) || $$('#toolbarCRUD_IesiriDetalii button').find(x => visible(x) && /renunt/i.test(x.textContent)))
      : $$('#toolbarCRUD_Productie button').find(x => visible(x) && /renunt/i.test(x.textContent));
    if (!b || !visible(b)) return false;
    b.click();
    const t0 = Date.now();
    while (Date.now() - t0 < 4000) {
      if (await handleChoice()) continue;
      if (!isEnabled(activeSaveBtn())) return true;
      await sleep(150);
    }
    return !isEnabled(activeSaveBtn());
  }

  /* ================== IESIRI DETALII EKLEME ================== */
  function findIesiriDetInput(sels) {
    for (const s of sels) {
      const el = $$(s).find(x => visible(x) && !x.disabled && !x.readOnly);
      if (el) return el;
    }
    return null;
  }

  async function addRecord(row) {
    if (!isIesiri()) throw crit('Iesiri sayfasında değilsin');
    if (!row.kod && !row.ad) throw skipErr('Kod ve ad boş');
    const code = row.kod || nameMap[normName(row.ad)] || '';

    if (isEnabled(activeSaveBtn())) {
      log('   açık detay düzenleme formu kapatılıyor (Renunt)', 'warn');
      await cancelEdit(); await sleep(400);
    }

    const addBtn = await waitFor(() => {
      const b = $(CFG.sel.iesDetAdd);
      return isEnabled(b) ? b : null;
    }, 6000);
    if (!addBtn) throw terr('IesiriDetalii Adaug butonu bulunamadı veya pasif (üstte bir müşteri/fiş seçili olmalı)');
    addBtn.click();
    await sleep(CFG.ms.afterAdd);

    const codEl = await waitFor(() => findIesiriDetInput([
      CFG.sel.iesDetCod,
      '#tableMain_IesiriDetalii tr.inEditRow td.rowCell_Cod input.alternateInput',
      '#tableMain_IesiriDetalii tr.inEditRow td.rowCell_Cod input',
    ]), 1000, 100);

    const artEl = await waitFor(() => findIesiriDetInput([
      CFG.sel.iesDetArt,
      '#tableMain_IesiriDetalii tr.inEditRow td.rowCell_DenumireArticolServiciu input.alternateInput',
      '#tableMain_IesiriDetalii tr.inEditRow td.rowCell_DenumireArticolServiciu input',
    ]), 6000, 100);

    if (!codEl && !artEl) throw terr('IesiriDetalii ürün/kod giriş alanı açılmadı');

    // 1) Adı veya kodu yaz (Enter YOK, direkt Tab basılacak)
    let curEl = null;
    if (code && codEl) {
      curEl = codEl;
      await typeInto(codEl, code);
    } else if (row.ad && artEl) {
      curEl = artEl;
      await typeInto(artEl, row.ad);
    } else if (code && artEl) {
      curEl = artEl;
      await typeInto(artEl, code);
    } else {
      await cancelEdit();
      throw skipErr('Ürün/kod alanı eşleşmedi');
    }

    await sleep(400);

    // 2) Direkt Tab bas (ürünü onaylar ve ilerler)
    curEl = await pressTab(curEl, CFG.ms.afterCode);

    const qtyEl = await waitFor(() => findIesiriDetInput([
      CFG.sel.iesDetQty,
      '#tableMain_IesiriDetalii tr.inEditRow td.rowCell_Cantitate input',
      'input[id*="Cantitate" i][id*="IesiriDetalii"]',
    ]), 5000, 100);
    if (!qtyEl) throw terr('IesiriDetalii Cantitate alanı bulunamadı');

    // 3) Cantitate'e kadar Tab ile git
    for (let step = 0; step < 10 && document.activeElement !== qtyEl; step++) {
      checkStop();
      curEl = await pressTab(document.activeElement || curEl, 180);
    }
    if (document.activeElement !== qtyEl) qtyEl.focus();

    // 4) Cantitate'i düzenle ve en son Enter bas
    await typeInto(qtyEl, toQty(row.adet));
    qtyEl.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(CFG.ms.afterQty);

    key('Enter', {}, qtyEl);
    await sleep(600);

    // Enter tek başına kaydetmediyse Save ile tamamla
    if (isEnabled(activeSaveBtn())) await saveRecord();

    const sw = await waitFor(warnVisible, 1200, 100);
    if (sw) {
      const t = (sw.innerText || sw.textContent || '').replace(/\s+/g, ' ').trim();
      await dismissModal(sw);
      throw new Error('Kayıt başarısız: ' + t);
    }
  }

  /* ---- Validate + hata modalları (Productie) ---- */
  const warnVisible = () => { const e = $(CFG.sel.warning); return visible(e) && e.textContent.trim() ? e : null; };

  async function runValidate(wait = CFG.ms.validateWait, okFn = null) {
    await handleChoice();
    const btn = $(CFG.sel.validate);
    if (btn) btn.click(); else key('v', { altKey: true }, document.body);
    let t0 = Date.now();
    while (Date.now() - t0 < wait) {
      checkStop();
      await handleStray();
      const w = warnVisible();
      if (w) return w;
      if (await handleChoice()) { t0 = Date.now(); wait = Math.max(wait, CFG.ms.afterChoiceWait); continue; }
      if (okFn && okFn()) return true;
      await sleep(150);
    }
    return null;
  }

  function parseWarn(text) {
    const raw = String(text).replace(/\s+/g, ' ').trim();
    const m = String(text).match(CFG.warnRegex);
    return { code: m ? m[2].trim() : '', name: m ? m[1].trim() : '', raw };
  }

  async function dismissModal(w) {
    const prev = norm(w.textContent);
    const closed = () => !visible(w) || norm(w.textContent) !== prev;
    const box = w.closest('.modal, [role="dialog"], .sg-modal') || w;
    key('Enter', {}, box);
    if (await waitFor(closed, 900, 100)) return;
    const btns = $$('button', box.parentElement || document).filter(visible);
    const ok = btns.find(b => /\bok\b/i.test(b.textContent)) || btns[0];
    if (ok) ok.click();
    await waitFor(closed, 1500, 100);
  }

  async function collectWarnings(first) {
    const items = [];
    let w = first;
    while (w && items.length < 100) {
      const text = w.innerText || w.textContent || '';
      const p = parseWarn(text);
      log('   uyarı: ' + p.raw.slice(0, 150), 'warn');
      items.push(p);
      await dismissModal(w);
      const prev = norm(text);
      w = await waitFor(() => { const e = warnVisible(); return e && norm(e.textContent) !== prev ? e : null; }, 1000, 100);
    }
    return items;
  }

  function fuzzyMatch(rawText) {
    const w = norm(rawText);
    const data = detailRows().map(row => ({ row, cells: cellsOf(row) }));
    const freq = {};
    data.forEach(d => d.cells.forEach(c => { freq[c] = (freq[c] || 0) + 1; }));
    return data.find(d => d.cells.some(c =>
      c.length >= 3 && !(data.length > 1 && freq[c] > 1) && !(/^[\d.,:\/\-\s]+$/.test(c) && c.length < 5) && w.includes(c)));
  }

  function matchRow(item) {
    const data = detailRows().map(row => ({ row, cells: cellsOf(row) }));
    const c = norm(item.code), n = norm(item.name);
    let hit = c && data.find(d => d.cells.includes(c));
    if (!hit && n) hit = data.find(d => d.cells.includes(n));
    if (!hit && n) hit = data.find(d => d.cells.some(x => x.length >= 4 && (x.includes(n) || n.includes(x))));
    if (!hit && !c && !n) hit = fuzzyMatch(item.raw);
    return hit;
  }

  const findDialogButton = rx => $$('button, .btn, [role="button"]').find(b => visible(b) && !host.contains(b) && rx.test(b.textContent.trim()));

  async function deleteDetailRow(hit) {
    if (isEnabled($(CFG.sel.save))) {
      await cancelEdit();
      if (isEnabled($(CFG.sel.save))) throw terr('Ana kayıt düzenleme modunda: silme yapılmadı');
    }
    const before = detailRows().length;
    const cell = $$('td, [role="gridcell"]', hit.row)[2] || $('td, [role="gridcell"]', hit.row) || hit.row;
    state.deleting = true;
    try {
      clickEl(cell);
      await sleep(300);
      key('Delete', {}, cell);
      await sleep(CFG.ms.step);
      const dlg = await waitFor(() => findDialogButton(/^\W*sterge\W*$/i), 2500, 100);
      if (dlg) { dlg.click(); await sleep(300); }
      else key('Enter', {}, document.body);
      const done = await waitFor(() => detailRows().length < before, 2500, 100);
      if (!done) throw new Error('Silme çalışmadı (satır sayısı azalmadı)');
    } finally { state.deleting = false; }
  }

  async function findInDetail(item) {
    let hit = matchRow(item);
    if (hit) return hit;
    const sp = scrollParent($(CFG.sel.detailTbl));
    if (!sp) return null;
    const max = sp.scrollHeight - sp.clientHeight;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      sp.scrollTop = max * f;
      await sleep(250);
      hit = matchRow(item);
      if (hit) return hit;
    }
    return null;
  }

  async function removeMissing(items) {
    let removed = 0;
    const seen = new Set();
    for (const it of items) {
      const k = (it.code || it.name || it.raw);
      if (seen.has(k)) continue;
      seen.add(k);
      const hit = await findInDetail(it);
      if (!hit) { log('   tabloda bulunamadı: ' + (it.name || it.code || it.raw.slice(0, 50)), 'warn'); continue; }
      if (detailRows().length <= 1) throw new Error('Son kalem silinecekti, durdum: ' + (it.name || it.code));
      const label = hit.row.innerText.replace(/\s+/g, ' ').trim().slice(0, 60);
      await deleteDetailRow(hit);
      removed++;
      log('   silindi: ' + label, 'warn');
    }
    if (!removed) throw new Error('Eksik kalem tabloda bulunamadı: ' + items.map(i => i.name || i.code).join(', '));
    return removed;
  }

  async function validateCycle(ctx = null) {
    const okFn = ctx ? () => rowLocked(ctx) : null;
    let wait = CFG.ms.validateWait;
    let savedAfterSilentFailure = false;
    for (let n = 1; n <= CFG.maxValidateRounds; n++) {
      checkStop();
      if (isEnabled($(CFG.sel.save))) await exitEdit();
      postSeen = [];
      const w = await runValidate(wait, okFn);
      if (w === true) return n;
      if (!w) {
        if (!okFn) return n;
        const md = $$('.modal, [role="dialog"]').filter(visible).map(x => x.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)[0];
        log('   Validate kilitlemedi ve uyarı vermedi' + (md ? '; ekranda pencere var: ' + md.slice(0, 120) : ''), 'warn');
        if (!savedAfterSilentFailure) {
          savedAfterSilentFailure = true;
          log('   sessiz Validate başarısız; önce kayıt yapılıyor, ardından aynı satırda bir kez daha Validate denenecek', 'warn');
          await saveRecord();
          const saveWarning = await waitFor(warnVisible, 1200, 100);
          if (saveWarning) {
            const saveText = (saveWarning.innerText || saveWarning.textContent || '').replace(/\s+/g, ' ').trim();
            await dismissModal(saveWarning);
            throw skipErr('Validate sonrası kayıt da başarısız; bu satır atlanıyor: ' + saveText);
          }
          await sleep(CFG.ms.afterSave);
          continue;
        }
        if (CFG.deletePosterior && postSeen.length) {
          log('   Onay sorusundaki kalem(ler) detaydan siliniyor: ' + postSeen.map(x => x.name || x.code || '?').join(', '), 'warn');
          const removed = await removeMissing(postSeen.map(x => ({ ...x })));
          log(`   tur ${n}: ${removed} kalem silindi, ${detailRows().length} kaldı`);
          await saveRecord();
          wait = CFG.ms.validateWaitAfterDelete;
          continue;
        }
        if (savedAfterSilentFailure) throw skipErr('Save sonrası Validate yine kilitlemedi; sonraki satıra geçiliyor');
        return n;
      }
      const items = await collectWarnings(w);
      log(`   tur ${n}: ${items.length} uyarı, tabloda ${detailRows().length} kalem`);
      const other = items.find(i => !i.code && !i.name);
      if (other) throw new Error('Beklenmeyen uyarı, hiçbir şey silinmedi: ' + other.raw.slice(0, 150));
      key('Escape', {}, document.body);
      await sleep(CFG.ms.step);
      const removed = await removeMissing(items);
      log(`   tur ${n}: ${removed} kalem silindi, ${detailRows().length} kaldı`);
      await saveRecord();
      wait = CFG.ms.validateWaitAfterDelete;
    }
    throw new Error(`${CFG.maxValidateRounds} turda Validate temizlenmedi`);
  }

  function scrollParent(el) {
    let hidden = null;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      if (p.scrollHeight <= p.clientHeight + 5) continue;
      const oy = getComputedStyle(p).overflowY;
      if (/(auto|scroll)/.test(oy)) return p;
      if (oy === 'hidden' && !hidden) hidden = p;
    }
    return hidden;
  }
  async function selectRecord(kod) {
    const nk = norm(kod);
    const find = () => {
      const rows = mainRows();
      for (let i = rows.length - 1; i >= 0; i--) if (cellsOf(rows[i]).includes(nk)) return rows[i];
      return null;
    };
    let row = find();
    if (!row) {
      const first = $(CFG.sel.mainRow);
      const sp = first && scrollParent(first);
      if (sp) { sp.scrollTop = sp.scrollHeight; await sleep(700); row = find(); }
    }
    if (!row) throw new Error(`Ana listede ${kod} kodlu kayıt bulunamadı`);
    clickEl($('td, [role="gridcell"]', row) || row);
    await sleep(CFG.ms.afterSelect);
    return row;
  }

  const rowSig = r => r.dataset.rowid || cellsOf(r).join('|');
  const fieldText = (r, f) => { const e = r.querySelector('.rowFieldText_' + f); return e ? e.textContent.trim() : ''; };
  const rowLabel = r => ['DATA', 'COD', 'DENUMIRE', 'CANTITATE'].map(f => fieldText(r, f)).filter(Boolean).join(' / ');

  function isUnlocked(r) {
    const cell = r.querySelector('td.rowCell_VALIDAT');
    return !!cell && !!cell.querySelector('i.fa-unlock-alt') && !cell.querySelector('i.fa-lock');
  }

  const ymdOf = t => { const m = String(t).match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? +(m[3] + m[2] + m[1]) : 0; };
  const ymdInput = v => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? +(m[1] + m[2] + m[3]) : 0; };
  const showDate = v => v ? v.split('-').reverse().join('.') : '';
  function getFilter() {
    const mode = (root.querySelector('input[name="vm"]:checked') || {}).value || 'all';
    const v1 = q('v1').value, v2 = q('v2').value, v3 = q('v3').value;
    if (mode === 'one') {
      if (!v1) throw new Error('Tek tarih seçilmedi');
      return { mode, from: ymdInput(v1), to: ymdInput(v1), text: showDate(v1) + ' tarihli' };
    }
    if (mode === 'range') {
      if (!v2 && !v3) throw new Error('Tarih aralığı seçilmedi');
      return { mode, from: ymdInput(v2), to: ymdInput(v3), text: `${showDate(v2) || '…'} – ${showDate(v3) || '…'} arası` };
    }
    return { mode: 'all', from: 0, to: 0, text: 'tüm tarihler' };
  }
  const rowYmd = r => ymdOf(toDate(fieldText(r, 'DATA')));
  const inFilter = (r, f) => {
    if (f.mode === 'all') return true;
    const d = rowYmd(r);
    return !!d && (!f.from || d >= f.from) && (!f.to || d <= f.to);
  };
  function listStats(f) {
    const rows = mainRows(), un = rows.filter(isUnlocked);
    const locked = rows.filter(r => r.querySelector('td.rowCell_VALIDAT') && !isUnlocked(r));
    return { rows, un, locked, match: un.filter(r => inFilter(r, f)) };
  }

  const SELECT_CLS = /select|active|current|focus|highlight|marked/i;
  async function selectMainRow(row) {
    await exitEdit();
    const id = rowSig(row);
    const find = () => mainRows().find(r => rowSig(r) === id) || row;
    for (let i = 0; i < 3; i++) {
      const r = find();
      try { r.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      clickEl(r.querySelector('td.rowCell_DENUMIRE') || r.querySelector('td.rowCell_COD') || r);
      await sleep(CFG.ms.afterSelect);
      const sels = mainRows().filter(x => SELECT_CLS.test(x.className.replace(/rowSelectable_Productie/g, '')));
      if (!sels.length) {
        if (i === 0) log('   (seçili satır sınıfı tanınmadı; yeniden denenecek)', 'warn');
      } else if (sels.some(x => rowSig(x) === id)) return;
      log('   satır seçilemedi, tekrar deneniyor', 'warn');
      await exitEdit();
    }
    key('Escape', {}, document.body);
    await sleep(300);
    throw terr('Satır seçilemedi; Escape gönderildi, yanlış kayda Validate basılmadı');
  }

  const ctxOf = r => ({ id: r.dataset.rowid || '', el: r });
  const getRow = c => c.id ? mainRows().find(x => x.dataset.rowid === c.id) : (c.el && c.el.isConnected && visible(c.el) ? c.el : null);

  async function verifyLocked(ctx) {
    if (!CFG.verifyLock) return;
    let r = null;
    const ok = await waitFor(() => { r = getRow(ctx); return !r || !isUnlocked(r) || toolbarLock() === 'locked'; }, 8000, 200);
    if (!ok) throw terr('Validate bitti ama satırın kilidi kapanmadı');
    if (!r) log('   (satır ekranda değil, kilit kontrol edilemedi)', 'warn');
  }

  const parseNum = t => {
    let x = String(t).replace(/\s/g, '');
    if (!x) return NaN;
    if (x.includes(',') && x.includes('.')) x = x.replace(/,/g, '');
    else if (x.includes(',')) x = x.replace(',', '.');
    return parseFloat(x);
  };

  async function setPriceField(price) {
    const editBtn = $$('#toolbarCRUD_Productie button').find(b => visible(b) && /modific/i.test(b.textContent));
    if (!editBtn) throw new Error('Modific butonu bulunamadı');
    if (!isEnabled(editBtn)) throw new Error('Modific pasif (kayıt kilitli)');
    editBtn.click();
    const sels = ['#inputBox_PRET_Productie', 'input[id$="_PRET_Productie"]', 'input[id*="PRET" i][id*="Productie"]', 'td.rowCell_PRET input'];
    const el = await waitFor(() => sels.map(x => $$(x).find(i => visible(i) && i.type !== 'hidden')).find(Boolean), 6000);
    if (!el) throw new Error('Pret prestabilit alanı bulunamadı');
    if (el.readOnly || el.disabled) throw new Error('Pret prestabilit alanı salt okunur');
    await sleep(400);
    await typeInto(el, CFG.decimalComma ? price.replace('.', ',') : price);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(CFG.ms.afterQty);
    const got = parseNum(el.value);
    if (Number.isNaN(got) || Math.abs(got - Number(price)) > 0.00015)
      throw new Error(`Fiyat alanı girilen değeri değiştirdi: istenen ${price}, alanda "${el.value}"`);
    await saveRecord();
    const sw = await waitFor(warnVisible, 1200, 100);
    if (sw) {
      const t = (sw.innerText || sw.textContent || '').replace(/\s+/g, ' ').trim();
      await dismissModal(sw);
      throw terr('Fiyat kaydedilemedi: ' + t);
    }
  }

  function bestPrice(cons, qty) {
    const r2 = x => Math.round(x * 100) / 100;
    const base = Math.round(cons / qty * 10000);
    let best = base, bestErr = Infinity;
    for (let k = base - 3; k <= base + 3; k++) {
      if (k < 0) continue;
      const err = Math.abs(r2(qty * k / 10000) - r2(cons));
      if (err < bestErr - 1e-9 || (Math.abs(err - bestErr) < 1e-9 && Math.abs(k - base) < Math.abs(best - base))) { best = k; bestErr = err; }
    }
    return { price: (best / 10000).toFixed(4), err: bestErr };
  }

  const findDevalidate = () => $('#extratoolbarDevalidez')
    || $$('[id^="extratoolbar"], button, a').find(el => visible(el) && el.textContent.trim().length < 30 && /devalidez/i.test(el.textContent));

  async function devalidate(ctx) {
    const btn = findDevalidate();
    if (!btn) throw new Error('Devalidez butonu bulunamadı');
    btn.click();
    const t0 = Date.now();
    while (Date.now() - t0 < 10000) {
      checkStop();
      if (await handleChoice()) continue;
      const w = warnVisible();
      if (w) {
        const t = (w.innerText || w.textContent || '').replace(/\s+/g, ' ').trim();
        await dismissModal(w);
        throw new Error('Devalidare uyarı verdi: ' + t);
      }
      const r = getRow(ctx);
      if ((r && isUnlocked(r)) || toolbarLock() === 'unlocked') return;
      await sleep(150);
    }
    throw terr('Devalidare olmadı (kilit açılmadı)');
  }

  async function finalizePrice(ctx) {
    if (!CFG.fixPrice || !ctx) return;
    const read = () => {
      const row = getRow(ctx);
      if (!row) return null;
      const n = f => parseNum(fieldText(row, f));
      return { row, cons: n('CONSUMURI'), val: n('VALOARE'), qty: n('CANTITATE'), pret: fieldText(row, 'PRET') };
    };
    const settle = async () => {
      let d = null, prev = '', same = 0;
      for (let i = 0; i < 16; i++) {
        d = read();
        const k = d ? [d.cons, d.val, d.qty, d.pret].join('|') : '';
        same = (d && k === prev) ? same + 1 : 0;
        if (same >= 2) break;
        prev = k;
        await sleep(500);
      }
      return d;
    };
    const d = await settle();
    if (!d) return log('   (satır ekranda yok, fiyat kontrolü atlandı)', 'warn');
    if ([d.cons, d.val, d.qty].some(Number.isNaN)) return log('   (CONSUMURI/VALOARE/CANTITATE okunamadı)', 'warn');
    if (Math.abs(d.cons - d.val) < 0.005) return log(`   fiyat tamam: VALOARE ${d.val} = CONSUMURI ${d.cons}`, 'good');
    if (!d.qty) return log('   CANTITATE 0, fiyat hesaplanamadı', 'warn');
    const price = CFG.priceAdjust ? bestPrice(d.cons, d.qty).price : (d.cons / d.qty).toFixed(4);
    log(`   VALOARE ${d.val} ≠ CONSUMURI ${d.cons} -> PRET ${d.pret} -> ${price}`, 'warn');
    await selectMainRow(d.row);
    await devalidate(ctx);
    await selectMainRow(getRow(ctx) || d.row);
    await setPriceField(price);
    await validateCycle(ctx);
    await verifyLocked(ctx);
    const d2 = await settle();
    if (d2) log(`   sonuç: PRET ${d2.pret}, VALOARE ${d2.val}, CONSUMURI ${d2.cons}`, Math.abs(d2.cons - d2.val) < 0.005 ? 'good' : 'warn');
  }

  function bumpQty(str, step) {
    const m = String(str).trim().match(/^(\d+)(?:([.,])(\d+))?$/);
    if (!m) throw new Error('Adet okunamadı: "' + str + '"');
    const dec = m[3] ? m[3].length : 0;
    const out = (parseFloat(m[1] + '.' + (m[3] || '0')) + step).toFixed(dec);
    return m[2] === ',' ? out.replace('.', ',') : out;
  }

  const BUMP_KEY = '__sagaProdBumped_v6_1';
  const loadBumped = () => { try { return new Set(JSON.parse(localStorage.getItem(BUMP_KEY) || '[]')); } catch (e) { return new Set(); } };
  const saveBumped = set => { try { localStorage.setItem(BUMP_KEY, JSON.stringify([...set])); } catch (e) {} };

  async function bumpQuantity(step, ctx = null) {
    if (ctx && (await settleToolbar()) === 'locked') {
      log('   sistem kaydı kilitli gösteriyor: önce Devalidez', 'warn');
      await devalidate(ctx);
    }
    const editBtn = $$('#toolbarCRUD_Productie button').find(b => visible(b) && /modific/i.test(b.textContent));
    if (!editBtn) throw new Error('Modific butonu bulunamadı');
    if (!isEnabled(editBtn)) throw new Error('Modific pasif (kayıt kilitli)');
    editBtn.click();
    const qtyEl = await waitFor(() => { const x = $(CFG.sel.qty); return visible(x) ? x : null; }, 6000);
    if (!qtyEl) throw terr('Düzenleme açılmadı');
    await sleep(400);
    const old = String(qtyEl.value).trim();
    const nu = bumpQty(old, step);
    qtyEl.focus(); qtyEl.select && qtyEl.select();
    setVal(qtyEl, nu);
    qtyEl.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(CFG.ms.afterQty);
    log(`   adet ${old} -> ${nu}`);
    await saveRecord();
    const sw = await waitFor(warnVisible, 1200, 100);
    if (sw) {
      const t = (sw.innerText || sw.textContent || '').replace(/\s+/g, ' ').trim();
      await dismissModal(sw);
      if (/nu puteti modifica un document validat/i.test(norm(t))) {
        if (!ctx) throw new Error('Doğrulanmış belge uyarısı: satır bağlamı yok');
        await exitEdit('cancel');
        let row = getRow(ctx);
        if (!row) throw terr('Satır artık bulunamıyor');
        await selectMainRow(row);
        row = getRow(ctx);
        if (isUnlocked(row) && (await settleToolbar()) !== 'locked') {
          const validated = await runValidate(CFG.ms.validateWait, () => rowLocked(ctx));
          if (!validated) throw terr('Kurtarma için Validate tamamlanmadı');
          await verifyLocked(ctx);
        }
        await devalidate(ctx);
        row = getRow(ctx);
        await selectMainRow(row);
        const editAgain = $$('#toolbarCRUD_Productie button').find(b => visible(b) && /modific/i.test(b.textContent));
        if (!editAgain || !isEnabled(editAgain)) throw terr('Devalide sonrası Modific açılamadı');
        editAgain.click();
        const retryQty = await waitFor(() => { const x = $(CFG.sel.qty); return visible(x) ? x : null; }, 6000);
        if (!retryQty) throw terr('Devalide sonrası Adet alanı açılmadı');
        retryQty.focus(); retryQty.select && retryQty.select();
        setVal(retryQty, nu);
        retryQty.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(CFG.ms.afterQty);
        await saveRecord();
        const retryWarning = await waitFor(warnVisible, 1200, 100);
        if (retryWarning) {
          const retryText = (retryWarning.innerText || retryWarning.textContent || '').replace(/\s+/g, ' ').trim();
          await dismissModal(retryWarning);
          throw new Error('Kurtarma sonrası adet kaydedilemedi: ' + retryText);
        }
        return;
      }
      throw terr('Adet kaydedilemedi: ' + t);
    }
  }

  const rowLocked = c => { const r = getRow(c); return (!!r && !!r.querySelector('td.rowCell_VALIDAT') && !isUnlocked(r)) || toolbarLock() === 'locked'; };
  const sigOfList = () => { const r = mainRows(); return r.length ? r.length + '|' + rowSig(r[0]) + '|' + rowSig(r[r.length - 1]) : '0'; };

  async function scrollDown(patient = false) {
    const rows = mainRows();
    if (!rows.length) return false;
    const before = sigOfList();
    for (let k = 0; k < (patient ? 2 : 1); k++) {
      rows[rows.length - 1].scrollIntoView({ block: 'start' });
      if (await waitFor(() => sigOfList() !== before, patient ? 2000 : 1200, 60)) return true;
      const sp = scrollParent(rows[0]);
      if (sp && sp.scrollTop + sp.clientHeight < sp.scrollHeight - 2) {
        sp.scrollTop += Math.max(60, sp.clientHeight * 0.5);
        if (await waitFor(() => sigOfList() !== before, 1500, 60)) return true;
      }
    }
    return false;
  }

  async function seekDate(f, budget = 30000) {
    if (f.mode === 'all' || !f.from) return;
    const t0 = Date.now(), over = () => Date.now() - t0 > budget;
    const first = mainRows()[0];
    const sp = first && scrollParent(first);
    if (!sp) return;
    const settle = async () => { const b = sigOfList(); await sleep(60); await waitFor(() => sigOfList() !== b, 450, 40); };
    const span = () => { const ds = mainRows().map(rowYmd).filter(Boolean); return ds.length ? [Math.min(...ds), Math.max(...ds)] : null; };
    log('   tarihe gidiliyor…');
    sp.scrollTop = 0; await settle();
    const top = span();
    if (!top) return;
    if (f.to && top[0] > f.to) { log('   aralık listenin başından önce kalıyor: kayıt yok', 'warn'); return; }
    if (top[0] >= f.from) return;
    sp.scrollTop = sp.scrollHeight; await settle();
    const bottom = span();
    if (!bottom || top[0] > bottom[1]) { sp.scrollTop = 0; await settle(); return; }
    if (bottom[1] < f.from) return;
    let lo = 0, hi = sp.scrollHeight, straddled = false;
    for (let i = 0; i < 16 && hi - lo > 4 && !over(); i++) {
      checkStop();
      const mid = Math.floor((lo + hi) / 2);
      sp.scrollTop = mid; await settle();
      const s2 = span();
      if (!s2) break;
      if (s2[1] < f.from) lo = mid;
      else if (s2[0] >= f.from) hi = mid;
      else { straddled = true; break; }
    }
    if (!straddled) { sp.scrollTop = lo; await settle(); }
  }

  const isLockedRow = r => { const c = r.querySelector('td.rowCell_VALIDAT'); return !!c && !c.querySelector('i.fa-unlock-alt'); };

  async function collectRows(f, locked = false) {
    const t0 = Date.now();
    if (f.mode === 'all') {
      const first = mainRows()[0], sp0 = first && scrollParent(first);
      if (sp0) { sp0.scrollTop = 0; await sleep(300); }
    } else {
      await seekDate(f);
    }
    const items = [], seen = new Set();
    for (let step = 0; step < 6000; step++) {
      checkStop();
      if (Date.now() - t0 > CFG.scanMs) { log('   tarama süre sınırına ulaştı', 'warn'); break; }
      const rows = mainRows();
      const sp = rows[0] && scrollParent(rows[0]);
      const pos = sp ? sp.scrollTop : 0;
      let minD = Infinity;
      for (const r of rows) {
        const id = rowSig(r), d = rowYmd(r);
        if (d) minD = Math.min(minD, d);
        if (seen.has(id)) continue;
        seen.add(id);
        learnName(fieldText(r, 'DENUMIRE'), fieldText(r, 'COD'));
        if ((locked ? isLockedRow(r) : isUnlocked(r)) && inFilter(r, f)) items.push({ id, label: rowLabel(r), pos });
      }
      if (f.mode !== 'all' && f.to && minD !== Infinity && minD > f.to) break;
      if (!(await scrollDown(true))) break;
    }
    return items;
  }

  async function locateRow(it) {
    const find = () => mainRows().find(r => rowSig(r) === it.id);
    let row = find();
    if (row) return row;
    const first = mainRows()[0], sp = first && scrollParent(first);
    if (!sp) return null;
    for (const d of [0, -0.5, 0.5, -1, 1, -2, 2]) {
      sp.scrollTop = Math.max(0, it.pos + d * sp.clientHeight);
      row = await waitFor(find, 900, 60);
      if (row) return row;
    }
    sp.scrollTop = 0; await sleep(400);
    for (let i = 0; i < 400; i++) {
      row = find();
      if (row) return row;
      if (!(await scrollDown(true))) break;
    }
    return find() || null;
  }

  const JOB_KEY = '__sagaProdJob';
  const loadJob = () => { try { return JSON.parse(localStorage.getItem(JOB_KEY) || 'null'); } catch (e) { return null; } };
  const saveJob = j => { try { localStorage.setItem(JOB_KEY, JSON.stringify(j)); } catch (e) {} };
  const clearJob = () => { try { localStorage.removeItem(JOB_KEY); } catch (e) {} };

  async function batchRun({ kind, fkey, f, locked, title, processItem }) {
    await recover().catch(() => {});
    let job = loadJob(), resumeList = null;
    if (job && job.fkey === fkey) {
      const remain = job.items.filter(it => !job.done.includes(it.id));
      if (remain.length && confirm(`Yarım kalan iş var (${f.text}): ${job.done.length}/${job.items.length} tamamlanmış.\nKaldığı yerden devam edilsin mi?`)) {
        resumeList = remain;
      }
    }
    if (!resumeList) job = { fkey, kind, items: [], done: [], at: Date.now() };
    const failed = new Set();
    let ok = 0, fail = 0, consec = 0;
    const failures = [];
    outer:
    for (let round = 1; round <= 2; round++) {
      let list;
      if (round === 1 && resumeList) list = resumeList;
      else {
        log(round === 1 ? 'Kayıtlar taranıyor…' : 'Kalan var mı diye tekrar taranıyor…');
        list = (await collectRows(f, locked)).filter(it => !failed.has(it.id) && !job.done.includes(it.id));
        const known = new Set(job.items.map(it => it.id));
        list.forEach(it => { if (!known.has(it.id)) job.items.push(it); });
        saveJob(job);
      }
      if (!list.length) { log(round === 1 ? 'Filtreye uyan kayıt yok' : 'Kalan kayıt yok', 'good'); break; }
      if (round === 1 && !resumeList && list.length > CFG.bigJob && !confirm(`${list.length} kayıt bulundu. Devam edilsin mi?`)) return;
      log(`${list.length} kayıt bulundu:`, 'good');
      for (let i = 0; i < list.length; i++) {
        checkStop();
        q('pb').style.width = (i / list.length * 100) + '%';
        const it = list[i];
        log(`> [${i + 1}/${list.length}] ${it.label}`);
        try {
          await waitOnline();
          const res = await withRetry(() => processItem(it, i, list.length));
          if (res !== 'skip') ok++;
          consec = 0;
          job.done.push(it.id); saveJob(job);
        } catch (err) {
          if (err.message === 'STOP') throw err;
          fail++; failed.add(it.id); consec++;
          failures.push(`${it.label}: ${err.message}`);
          log(`[HATA] [${i + 1}/${list.length}] ${it.label}: ${err.message}`, 'err');
          try { await recover(); } catch (e2) {}
          if (CFG.stopOnError || err.critical || consec >= CFG.maxConsecutiveFail) break outer;
        }
      }
    }
    q('pb').style.width = '100%';
    if (!fail) clearJob();
    log(`${title} bitti: ${ok} başarılı, ${fail} hatalı`, fail ? 'warn' : 'good');
  }

  async function unlockAllPage() {
    let f;
    try { f = getFilter(); } catch (e) { return log('[HATA] ' + e.message, 'err'); }
    if (f.mode === 'all') return log('[HATA] Kilit açmak için tarih seç', 'err');
    if (!mainRows().length) return log('Ana listede satır bulunamadı', 'err');
    if (!confirm(`${f.text} KİLİTLİ kayıtların kilidi açılacak. Başlatılsın mı?`)) return;
    await batchRun({
      kind: 'unlock', fkey: 'unlock|' + f.text, f, locked: true, title: 'Kilit açma',
      processItem: async (it, i, total) => {
        await exitEdit();
        const row = await locateRow(it);
        if (!row) throw terr('Satır ekranda bulunamadı');
        await selectMainRow(row);
        const cur = getRow(ctxOf(row)) || row;
        const tl = await settleToolbar();
        if (tl === 'unlocked' || (tl === 'unknown' && isUnlocked(cur))) return 'skip';
        await devalidate(ctxOf(cur));
        log(`[OK] [${i + 1}/${total}] kilit açıldı`, 'good');
      },
    });
  }

  async function validateAllPage() {
    let f;
    try { f = getFilter(); } catch (e) { return log('[HATA] ' + e.message, 'err'); }
    if (!mainRows().length) return log('Ana listede satır bulunamadı', 'err');
    const bumpOn = q('vbump').checked;
    const bump = bumpOn ? parseFloat(String(q('vstep').value).replace(',', '.')) : 0;
    if (bumpOn && !bump) return log('[HATA] Artış miktarı geçersiz', 'err');
    if (bumpOn && f.mode === 'all') return log('[HATA] Adet artırmak için tarih seç', 'err');
    const bumped = loadBumped();
    if (CFG.confirmValidateAll && !confirm(`Validate All başlatılsın mı? (${f.text})`)) return;
    await batchRun({
      kind: 'validate', fkey: `validate|${f.text}|b${bump}`, f, locked: false, title: 'Validate All',
      processItem: async (it, i, total) => {
        await exitEdit();
        const row = await locateRow(it);
        if (!row) throw terr('Satır ekranda bulunamadı');
        if (!isUnlocked(row)) return 'skip';
        await selectMainRow(row);
        const cur = getRow(ctxOf(row)) || row;
        const tl = await settleToolbar();
        if (tl === 'locked') {
          if (!bump) return 'skip';
          await devalidate(ctxOf(cur));
        } else if (!isUnlocked(cur) && tl !== 'unlocked') return 'skip';
        if (bump && !bumped.has(it.id)) {
          const cur2 = parseNum(fieldText(getRow(ctxOf(row)) || row, 'CANTITATE'));
          if (it.bumpFrom === undefined) it.bumpFrom = cur2;
          if (Math.abs(cur2 - (it.bumpFrom + bump)) >= 1e-6) await bumpQuantity(bump, ctxOf(getRow(ctxOf(row)) || row));
          bumped.add(it.id); saveBumped(bumped);
        }
        await exitEdit();
        const ctx = ctxOf(getRow(ctxOf(row)) || row);
        const t = await validateCycle(ctx);
        await verifyLocked(ctx);
        await finalizePrice(ctx);
        await exitEdit();
        log(`[OK] [${i + 1}/${total}] doğrulandı (${t} tur)`, 'good');
      },
    });
  }

  /* ================== SATIR İŞ AKIŞLARI ================== */
  async function addOne(r) {
    let added = false;
    r.saved = false;
    setState(r, 'calisiyor');
    try {
      await addRecord(r);
      added = true; r.saved = true;
      setState(r, 'eklendi', 'IesiriDetalii kaydedildi');
      log(`[OK] ${r.kod || r.ad} x ${r.adet} eklendi`, 'good');
    } catch (err) {
      if (err.skip) setState(r, 'atlandi', err.message);
      else setState(r, added ? 'eklendi' : 'hata', err.message === 'STOP' ? 'durduruldu' : err.message);
      throw err;
    }
  }

  async function validateOne(r) {
    const prev = r.state;
    setState(r, 'calisiyor');
    try {
      const code = r.kod || nameMap[normName(r.ad)];
      if (!code) throw new Error('Kod bilinmiyor');
      const row = await selectRecord(code);
      if (!isUnlocked(row)) { setState(r, prev, 'kilitli, atlandı'); return; }
      const ctx = ctxOf(row);
      const t = await validateCycle(ctx);
      await verifyLocked(ctx);
      await finalizePrice(ctx);
      setState(r, 'dogrulandi', `${t}. turda temiz`);
      log(`[OK] ${code} doğrulandı (${t} tur)`, 'good');
    } catch (err) {
      setState(r, prev, err.message === 'STOP' ? 'durduruldu' : err.message);
      throw err;
    }
  }

  async function guarded(fn, page = 'productie') {
    if (state.running) return;
    if (page === 'iesiri' && !isIesiri()) return log('Iesiri sayfasında değilsin', 'err');
    if (page === 'productie' && !isProductie()) return log('Productie sayfasında değilsin', 'err');
    if (root.activeElement) root.activeElement.blur();
    state.running = true; state.stop = false; updateButtons();
    try { await fn(); }
    catch (e) { if (!(e && e.message === 'STOP')) log('[BEKLENMEYEN HATA] ' + ((e && (e.stack || e.message)) || e), 'err'); }
    finally { state.running = false; updateButtons(); }
  }

  async function recover() {
    await waitOnline();
    try { await handleStray(); } catch (e) {}
    try { const w = warnVisible(); if (w) await dismissModal(w); } catch (e) {}
    try { await exitEdit('cancel'); } catch (e) {}
    await sleep(1000);
  }

  async function withRetry(fn, canRetry = () => true) {
    for (let attempt = 0; ; attempt++) {
      try { return await fn(); }
      catch (err) {
        if (err.message === 'STOP' || !err.transient || !canRetry() || attempt >= CFG.retries) throw err;
        log(`   geçici hata (${err.message}); ${attempt + 1}. yeniden deneme…`, 'warn');
        await recover();
      }
    }
  }

  async function loop(todo, fn, title) {
    if (!todo.length) return log('İşlenecek satır yok', 'warn');
    log(`${title}: ${todo.length} satır`);
    let ok = 0, skipped = 0, consec = 0;
    if (isProductie()) harvestNames();
    for (let i = 0; i < todo.length; i++) {
      q('pb').style.width = (i / todo.length * 100) + '%';
      const r = todo[i], lab = r.kod || r.ad || ('#' + (i + 1));
      try {
        await waitOnline();
        await withRetry(() => fn(r), () => !(fn === addOne && r.saved));
        ok++; consec = 0;
      } catch (err) {
        if (err.message === 'STOP') { log('Durduruldu', 'warn'); break; }
        if (err.skip) { skipped++; consec = 0; log(`[ATLANDI] ${lab}: ${err.message}`, 'warn'); continue; }
        consec++;
        log(`[HATA] ${lab}: ${err.message}`, 'err');
        try { await recover(); } catch (e2) {}
        if (CFG.stopOnError || err.critical || consec >= CFG.maxConsecutiveFail) break;
      }
    }
    q('pb').style.width = '100%';
    log(`Bitti: ${ok}/${todo.length} başarılı` + (skipped ? `, ${skipped} atlandı` : ''), ok + skipped === todo.length ? 'good' : 'warn');
  }

  /* ================== VERİ / TABLO ================== */
  const LABEL = { bekliyor: 'Bekliyor', calisiyor: 'Çalışıyor…', eklendi: 'Eklendi', dogrulandi: 'Doğrulandı', hata: 'Hata', atlandi: 'Atlandı' };
  const newRow = (kod, adet, tarih = '', ad = '') => ({ id: state.seq++, kod, ad, adet, tarih, state: 'bekliyor', note: '', sel: false, saved: false });

  function persist() {
    try {
      localStorage.setItem(CFG.storeKey, JSON.stringify(state.list.map(({ id, kod, ad, adet, tarih, state: s, note, saved }) => ({ id, kod, ad, adet, tarih, state: s, note, saved }))));
    } catch (e) {}
  }
  function restore() {
    try {
      const d = JSON.parse(localStorage.getItem(CFG.storeKey) || '[]');
      state.list = d.map(x => {
        const r = { ad: '', saved: false, ...x, sel: false };
        if (x.state === 'calisiyor') { r.state = x.saved ? 'eklendi' : 'bekliyor'; }
        return r;
      });
      state.seq = Math.max(0, ...state.list.map(x => x.id)) + 1;
    } catch (e) {}
  }

  function setState(r, st, note = '') {
    r.state = st; r.note = note;
    const tr = root.querySelector(`tr[data-id="${r.id}"]`);
    if (tr) paintRow(tr, r);
    persist(); updateCounts(); updateButtons();
  }
  function paintRow(tr, r) {
    tr.className = 'st-' + r.state;
    const c = tr.querySelector('.stc');
    c.textContent = LABEL[r.state];
    c.title = r.note || '';
    tr.querySelector('.nt').textContent = r.note && (r.state === 'hata' || r.state === 'atlandi') ? '(!)' : '';
  }

  function buildRow(r, idx) {
    const tr = document.createElement('tr');
    tr.dataset.id = r.id;
    tr.innerHTML = `<td><input type="checkbox" class="ck"></td><td class="ix">${idx + 1}</td>
      <td><input class="k" spellcheck="false"></td><td><input class="a2" spellcheck="false"></td><td><input class="n" spellcheck="false"></td><td><input class="t" spellcheck="false"></td>
      <td><span class="stc"></span><span class="nt"></span></td>
      <td class="act"><button class="run">Ekle</button><button class="val">Validate</button><button class="del">Sil</button></td>`;
    const k = tr.querySelector('.k'), a2 = tr.querySelector('.a2'), n = tr.querySelector('.n'), t = tr.querySelector('.t'), ck = tr.querySelector('.ck');
    k.value = r.kod; a2.value = r.ad || ''; n.value = r.adet; t.value = r.tarih || ''; ck.checked = r.sel;
    t.placeholder = defaultDate() || 'sistem';
    t.oninput = () => { r.tarih = t.value.trim(); persist(); };
    k.oninput = () => { r.kod = k.value.trim(); persist(); updateButtons(); };
    a2.oninput = () => { r.ad = a2.value.trim(); persist(); updateButtons(); };
    n.oninput = () => { r.adet = n.value.trim(); persist(); updateButtons(); };
    ck.onchange = () => { r.sel = ck.checked; };
    tr.querySelector('.del').onclick = () => { if (state.running) return; state.list = state.list.filter(x => x !== r); renderTable(); };
    tr.querySelector('.run').onclick = () => guarded(() => loop([r], addOne, 'Tek satır IesiriDetalii ekleme'), 'iesiri');
    tr.querySelector('.val').onclick = () => guarded(() => loop([r], validateOne, 'Tek satır Productie validate'), 'productie');
    paintRow(tr, r);
    return tr;
  }

  function renderTable() {
    const tb = q('tb');
    tb.innerHTML = '';
    state.list.forEach((r, i) => tb.appendChild(buildRow(r, i)));
    persist(); updateCounts(); updateButtons();
  }

  function updateCounts() {
    const c = s => state.list.filter(r => r.state === s).length;
    q('cnt').textContent = `Toplam ${state.list.length} · Bekleyen ${c('bekliyor')} · Eklendi ${c('eklendi')} · Doğrulandı ${c('dogrulandi')} · Hata ${c('hata')} · Atlandı ${c('atlandi')}`;
  }
  function updateStatus() {
    const prod = isProductie(), ies = isIesiri(), s = q('st');
    s.className = 'st ' + (prod || ies ? 'ok' : 'no');
    s.textContent = ies ? 'Iesiri sayfasında (Detay Ekle hazır)' : (prod ? 'Productie sayfasında (Validate hazır)' : 'Iesiri veya Productie sayfasında değil');
    updateButtons();
  }
  function updateButtons() {
    const onIes = isIesiri() && !state.running;
    const onProd = isProductie() && !state.running;
    q('go').disabled = !onIes || !state.list.some(r => r.state === 'bekliyor' && (r.kod || r.ad) && r.adet);
    q('vall').disabled = !onProd;
    q('vunlock').disabled = !onProd;
    q('stop').disabled = !state.running;
    root.querySelectorAll('.run').forEach(b => { b.disabled = !onIes; });
    root.querySelectorAll('.val').forEach(b => { b.disabled = !onProd; });
    root.querySelectorAll('.del,#addrow,#delsel,#clr,#clrdone,#imp').forEach(b => { b.disabled = state.running; });
  }

  /* ================== DOSYA OKUMA ================== */
  function loadXLSX() {
    const urls = ['https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'];
    const tryLoad = u => new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = u;
      el.onload = () => window.XLSX ? res() : rej(new Error('XLSX yok'));
      el.onerror = () => rej(new Error('SheetJS yüklenemedi'));
      document.head.appendChild(el);
    });
    return (async () => {
      if (window.XLSX) return;
      let last = null;
      for (const u of urls) { try { await tryLoad(u); return; } catch (e) { last = e; } }
      throw last || new Error('SheetJS yüklenemedi');
    })();
  }
  function parseText(txt) {
    const lines = txt.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return [];
    const cnt = ch => lines.reduce((n, l) => n + (l.includes(ch) ? 1 : 0), 0);
    const d = cnt('\t') ? '\t' : ((cnt(';') && cnt(';') >= cnt(',')) ? ';' : ',');
    return lines.map(l => l.split(d).map(c => c.trim().replace(/^"|"$/g, '')));
  }

  function detectReport(rows) {
    const low = x => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const cells = rows[i].map(low);
      const nameCol = cells.indexOf('denumire produs'), qtyCol = cells.indexOf('cantitate');
      if (nameCol < 0 || qtyCol < 0) continue;
      let from = '', to = '';
      for (let j = 0; j < i; j++) {
        const m = rows[j].join(' ').match(/de la\W*(\d{1,2}[./]\d{1,2}[./]\d{4})\W+pana la\W*(\d{1,2}[./]\d{1,2}[./]\d{4})/i);
        if (m) { from = toDate(m[1]); to = toDate(m[2]); break; }
      }
      const data = rows.slice(i + 1).filter(r => String(r[nameCol] ?? '').trim() && parseNum(r[qtyCol]) > 0);
      return { rows: data, nameCol, qtyCol, from, to };
    }
    return null;
  }

  /* ================== ARAYÜZ ================== */
  host = document.createElement('div');
  host.id = '__saga_prod_host';
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  ['keydown', 'keypress', 'keyup'].forEach(t => host.addEventListener(t, e => e.stopPropagation()));
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
  const opts = sel => letters.map((l, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${l}</option>`).join('');

  root.innerHTML = `
  <style>
    *{box-sizing:border-box;font-family:"Segoe UI",Tahoma,Arial,sans-serif}
    .p{width:660px;background:#efefef;color:#1a1a1a;border:1px solid #5a5a5a;box-shadow:3px 3px 0 rgba(0,0,0,.28);font-size:12px}
    .h{display:flex;align-items:center;gap:6px;padding:6px 10px;background:#2f3b45;color:#fff;font-weight:600;font-size:12.5px;cursor:move;user-select:none}
    .h span{flex:1}.h button{background:none;border:0;color:#fff;font-size:15px;cursor:pointer;padding:0 5px}
    .b{padding:8px 10px;display:flex;flex-direction:column;gap:7px;max-height:calc(100vh - 90px);overflow:auto}
    .st{padding:4px 8px;border:1px solid #b0b0b0;border-left-width:4px;background:#fafafa;font-weight:600}
    .ok{border-left-color:#2e6b3a}.no{border-left-color:#a12622;background:#f7ecec}
    details{border:1px solid #b0b0b0;background:#f7f7f7;padding:5px 8px}summary{cursor:pointer;font-weight:600}
    .row{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.row>.g{flex:1}
    label{display:flex;align-items:center;gap:4px}
    select,textarea,input[type=file],input[type=date]{font-size:12px;border:1px solid #9a9a9a;background:#fff}
    textarea{width:100%;height:48px;resize:vertical;margin-top:5px;padding:3px 5px}
    button.a,button.s{border:1px solid #7d7d7d;background:#e3e3e3;color:#1a1a1a;cursor:pointer;font-size:12px}
    button.a{padding:5px 14px;font-weight:600}button.s{padding:2px 8px}
    #go{background:#2e6b3a;border-color:#1f4a28;color:#fff}#vall{background:#1f4e79;border-color:#16385a;color:#fff}
    #vunlock{background:#7a4a00;border-color:#523100;color:#fff}#stop{background:#a12622;border-color:#741a17;color:#fff}
    button:disabled{opacity:.45;cursor:not-allowed}
    .tw{max-height:250px;overflow:auto;border:1px solid #8f8f8f;background:#fff}
    table{border-collapse:collapse;width:100%;font-size:12px}
    th{position:sticky;top:0;background:#d9d9d9;text-align:left;padding:3px 5px;border:1px solid #a8a8a8;font-weight:600;z-index:1}
    td{border:1px solid #d0d0d0;padding:1px 3px}
    td input.k,td input.a2,td input.n,td input.t{width:100%;border:1px solid transparent;background:transparent;padding:2px 4px;font-size:12px;font-family:Consolas,monospace}
    th.tt{width:92px}td.ix{color:#7a7a7a;width:26px;text-align:right}td.act{white-space:nowrap;width:1%}
    td.act button{border:0;background:none;cursor:pointer;font-size:11.5px;padding:1px 5px;color:#1f4e79;text-decoration:underline}
    td.act button.del{color:#a12622}.stc{font-size:11.5px;font-weight:600;color:#666}
    tr.st-calisiyor{background:#fff6d6}tr.st-eklendi .stc{color:#1f4e79}tr.st-dogrulandi .stc{color:#2e6b3a}
    tr.st-hata{background:#f8eeee}tr.st-hata .stc{color:#a12622}.nt{margin-left:4px;color:#a12622;font-weight:700}
    .cnt{color:#505050;font-size:11.5px}.bar{height:6px;background:#c9c9c9}.bar i{display:block;height:100%;width:0;background:#2e6b3a}
    #log{height:130px;overflow:auto;background:#1e1e1e;color:#d4d4d4;padding:5px 7px;border:1px solid #555;font:11px/1.5 Consolas,monospace}
    .err{color:#f48771}.warn{color:#e5c07b}.good{color:#8fd18f}
    .tabs{display:flex;border-bottom:1px solid #8f8f8f}
    .tab{padding:5px 18px;border:1px solid #8f8f8f;border-bottom:0;background:#dcdcdc;cursor:pointer;font-size:12px;margin-bottom:-1px;margin-right:2px}
    .tab.on{background:#efefef;font-weight:600;border-bottom:1px solid #efefef}
    .pane{display:flex;flex-direction:column;gap:7px}.off{display:none!important}
    .fs{border:1px solid #b0b0b0;background:#f7f7f7;padding:7px 9px;display:flex;flex-direction:column;gap:7px}
    .min .b{display:none}
  </style>
  <div class="p" id="p">
    <div class="h" id="dragbar"><span>SAGA Otomasyon  <small style="font-weight:400;opacity:.7">${VERSION}</small></span><button id="mn">–</button><button id="cl">×</button></div>
    <div class="b">
      <div class="st" id="st"></div>
      <div class="tabs"><button class="tab on" id="tabA">Ekle (IesiriDetalii)</button><button class="tab" id="tabV">Validate (Productie)</button></div>
      <div class="pane" id="paneA">
      <details open><summary>1) Veri yükle</summary>
        <div class="row" style="margin-top:6px"><input type="file" id="f" accept=".xlsx,.xls,.csv,.txt" class="g"></div>
        <textarea id="paste" placeholder="Excel'den (Kod/Ad + Adet) ya da Satış raporunu yapıştır"></textarea>
        <div class="row" style="margin-top:6px">
          <label>Kod <select id="cc"><option value="-1">yok</option>${opts(0)}</select></label>
          <label>Ad <select id="nc"><option value="-1" selected>yok</option>${opts(-1)}</select></label>
          <label>Adet <select id="ac">${opts(1)}</select></label>
          <label>Tarih <select id="dc"><option value="-1">yok</option>${opts(2)}</select></label>
          <button class="s" id="swap" type="button">Yer değiştir</button>
          <label><input type="checkbox" id="hdr" checked> İlk satır başlık</label>
          <span class="g"></span>
          <button class="s" id="imp" type="button"><b>Tabloya aktar</b></button>
        </div>
        <div class="row" style="margin-top:5px"><label>Varsayılan tarih <input type="date" id="dd"></label></div>
        <div class="cnt" id="rawinfo"></div>
        <div class="row" style="margin-top:4px"><button class="s" id="nameclr" type="button">Ad önbelleğini temizle</button><span class="cnt" id="nameinfo"></span></div>
      </details>
      <div class="row">
        <b>2) Tablo</b><span class="g"></span>
        <button class="s" id="addrow">Satır ekle</button>
        <button class="s" id="delsel">Seçilileri sil</button>
        <button class="s" id="clrdone">Eklenenleri temizle</button>
        <button class="s" id="clr">Tümünü temizle</button>
      </div>
      <div class="tw"><table><thead><tr><th><input type="checkbox" id="all"></th><th>#</th><th>Kod</th><th>Ad</th><th>Adet</th><th class="tt">Tarih</th><th>Durum</th><th></th></tr></thead><tbody id="tb"></tbody></table></div>
      <div class="cnt" id="cnt"></div>
      <div class="row"><button class="a" id="go">Başlat (Detaya Ekle)</button></div>
      </div>
      <div class="pane off" id="paneV">
        <div class="fs">
          <b>Hangi kayıtlar validate edilsin? (Productie)</b>
          <label><input type="radio" name="vm" value="all" checked> Kilidi açık tümü</label>
          <label><input type="radio" name="vm" value="one"> Tek tarih <input type="date" id="v1"></label>
          <label><input type="radio" name="vm" value="range"> Tarih aralığı <input type="date" id="v2"> <span>–</span> <input type="date" id="v3"></label>
          <label><input type="checkbox" id="vbump"> Önce Adet'i artır: <input type="number" id="vstep" value="1" step="any" style="width:56px"></label>
          <span class="cnt"><button class="s" id="vbumpclr" type="button">Artış kaydını sıfırla</button> <button class="s" id="vjobclr" type="button">Yarım işi sıfırla</button></span>
        </div>
        <div class="row">
          <button class="a" id="vall">Validate All</button>
          <button class="s" id="vcount">Say</button>
          <button class="a" id="vunlock">Kilitleri aç</button>
        </div>
        <div class="cnt" id="vinfo"></div>
      </div>
      <div class="bar"><i id="pb"></i></div>
      <div class="row">
        <button class="a" id="stop" disabled>Durdur</button>
        <span class="g"></span><button class="s" id="clogcopy">Tanıyı kopyala</button> <button class="s" id="clog">Logu temizle</button>
      </div>
      <div id="log"></div>
    </div>
  </div>`;
  document.body.appendChild(host);
  const q = id => root.getElementById(id);
  const logBox = q('log');

  function log(m, c = '') {
    const d = document.createElement('div');
    if (c) d.className = c;
    d.textContent = new Date().toLocaleTimeString('tr-TR') + '  ' + m;
    logBox.appendChild(d);
    while (logBox.childNodes.length > 1500) logBox.removeChild(logBox.firstChild);
    logBox.scrollTop = logBox.scrollHeight;
    console.log('[SAGA]', m);
  }

  function applyRaw() {
    const rep = detectReport(state.raw);
    if (!rep) { q('rawinfo').textContent = state.raw.length ? `${state.raw.length} ham satır hazır` : ''; return; }
    state.raw = rep.rows;
    q('cc').value = '-1'; q('nc').value = String(rep.nameCol); q('ac').value = String(rep.qtyCol); q('dc').value = '-1';
    q('hdr').checked = false;
    const single = rep.from && rep.from === rep.to;
    if (single) { const [d, m, y] = rep.from.split('.'); q('dd').value = `${y}-${m}-${d}`; q('dd').onchange && q('dd').onchange(); }
    q('rawinfo').textContent = `Satış raporu algılandı: ${rep.rows.length} ürün`;
  }

  async function readFile(file) {
    try {
      if (/\.(csv|txt)$/i.test(file.name)) state.raw = parseText(await file.text());
      else {
        await loadXLSX();
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        state.raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      }
      log(`${file.name} okundu: ${state.raw.length} satır`, 'good');
      applyRaw();
    } catch (err) { log('Dosya okunamadı: ' + err.message, 'err'); }
  }

  q('f').addEventListener('change', e => e.target.files[0] && readFile(e.target.files[0]));
  q('paste').addEventListener('input', () => { state.raw = parseText(q('paste').value); applyRaw(); });
  q('swap').onclick = () => { const a = q('cc').value; q('cc').value = q('ac').value; q('ac').value = a; };
  q('imp').onclick = () => {
    const ci = +q('cc').value, ni = +q('nc').value, ai = +q('ac').value, di = +q('dc').value;
    if (ci < 0 && ni < 0) return log('[HATA] Kod veya Ad sütunu seç', 'err');
    if (ai < 0) return log('[HATA] Adet sütunu seç', 'err');
    let n = 0;
    state.raw.slice(q('hdr').checked ? 1 : 0).forEach(r => {
      const kod = ci >= 0 ? String(r[ci] ?? '').trim() : '';
      const ad = ni >= 0 ? String(r[ni] ?? '').replace(/\s+/g, ' ').trim() : '';
      let a = r[ai];
      if (typeof a === 'number') a = String(Math.round(a * 10000) / 10000);
      a = String(a ?? '').trim();
      if (!(kod || ad) || !(parseNum(a) > 0)) return;
      const t = (di >= 0 && r[di] !== '' && r[di] != null) ? (toDate(r[di]) || String(r[di]).trim()) : '';
      state.list.push(newRow(kod, a, t, ad)); n++;
    });
    renderTable();
    log(`${n} satır tabloya eklendi`, 'good');
  };
  const refreshNameInfo = () => { q('nameinfo').textContent = `Önbellekte ${Object.keys(nameMap).length} ürün adı`; };
  q('nameclr').onclick = () => { nameMap = {}; saveNames(); refreshNameInfo(); };

  q('addrow').onclick = () => { state.list.push(newRow('', '')); renderTable(); };
  q('delsel').onclick = () => { state.list = state.list.filter(r => !r.sel); renderTable(); };
  q('clrdone').onclick = () => { state.list = state.list.filter(r => r.state !== 'dogrulandi' && r.state !== 'eklendi'); renderTable(); };
  q('clr').onclick = () => { if (!state.list.length || confirm('Tüm tablo silinsin mi?')) { state.list = []; renderTable(); } };
  q('all').onchange = e => { state.list.forEach(r => { r.sel = e.target.checked; }); root.querySelectorAll('.ck').forEach(c => { c.checked = e.target.checked; }); };
  q('clog').onclick = () => { logBox.innerHTML = ''; };
  q('dd').onchange = () => root.querySelectorAll('.t').forEach(x => { x.placeholder = defaultDate() || 'sistem'; });
  const showTab = t => {
    q('paneA').classList.toggle('off', t !== 'A'); q('paneV').classList.toggle('off', t !== 'V');
    q('tabA').classList.toggle('on', t === 'A'); q('tabV').classList.toggle('on', t === 'V');
  };
  q('tabA').onclick = () => showTab('A');
  q('tabV').onclick = () => showTab('V');
  const pickMode = v => { root.querySelector(`input[name="vm"][value="${v}"]`).checked = true; };
  q('v1').onchange = () => pickMode('one');
  q('v2').onchange = q('v3').onchange = () => pickMode('range');
  q('vunlock').onclick = () => guarded(() => unlockAllPage(), 'productie');
  q('vcount').onclick = () => {
    try { const st = listStats(getFilter()); q('vinfo').textContent = `Görünen ${st.rows.length} · açık ${st.un.length} · kilitli ${st.locked.length} · uyan ${st.match.length}`; }
    catch (e) { q('vinfo').textContent = e.message; }
  };
  q('vjobclr').onclick = () => { clearJob(); log('Yarım iş sıfırlandı', 'warn'); };
  q('vbumpclr').onclick = () => { try { localStorage.removeItem(BUMP_KEY); } catch (e) {} log('Artış kaydı sıfırlandı', 'warn'); };
  q('mn').onclick = () => q('p').classList.toggle('min');
  q('stop').onclick = () => { state.stop = true; log('Durdurma istendi…', 'warn'); };
  q('go').onclick = () => guarded(() => loop(state.list.filter(r => r.state === 'bekliyor' && (r.kod || r.ad) && r.adet), addOne, 'IesiriDetalii Ekleme'), 'iesiri');
  q('vall').onclick = () => guarded(() => validateAllPage(), 'productie');

  q('dragbar').onmousedown = e => {
    if (e.target.tagName === 'BUTTON') return;
    const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    host.style.right = 'auto'; host.style.bottom = 'auto'; host.style.left = r.left + 'px'; host.style.top = r.top + 'px';
    const mv = ev => { host.style.left = Math.max(0, ev.clientX - dx) + 'px'; host.style.top = Math.max(0, ev.clientY - dy) + 'px'; };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  };

  q('clogcopy').onclick = async () => {
    const txt = [`SÜRÜM ${VERSION}`, `URL ${location.href}`, `DURUM ${stateDump()}`, '--- LOG ---', logBox.innerText].join('\n');
    try { await navigator.clipboard.writeText(txt); } catch (e) {}
    log('Tanı kopyalandı', 'good');
  };

  const timer = setInterval(updateStatus, 1000);
  function destroy() { clearInterval(timer); state.stop = true; host.remove(); delete window.__sagaProd; }
  q('cl').onclick = destroy;
  window.__sagaProd = { destroy, CFG, state };

  restore(); renderTable(); updateStatus(); refreshNameInfo();
  if (isProductie()) showTab('V');
  log('Sürüm ' + VERSION + ' yüklendi.', 'good');
})();
