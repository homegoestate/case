/* 宏國背表｜地政士官方表單套填（Claude 2026-11-16）
 * 移植自 Codex operations2 lib/documents.mjs（內政部空白原表＋座標套填，產出可編輯 PDF 草稿）。
 * 在瀏覽器執行：需要 PDFLib（pdf-lib）、fontkit、原表 PDF 與思源黑體字型位元組，由呼叫端載入後傳入。
 * 產出只是待覆核草稿：簽名、印章、機關處理欄不代填；PDF 內手改不會回寫案件。
 */
(function (root) {
  'use strict';
  const SOURCE_PAGE = 'https://www.land.moi.gov.tw/chhtml/downlist/77';
  const TEMPLATES = {
    'registration-application': {
      id: 'registration-application', name: '土地登記申請書', file: 'paper-land-registration-application.pdf',
      sourceUrl: 'https://www.land.moi.gov.tw/chhtml/addcount?cupid=409&tmptype=d1-20180621095900.pdf', sourcePage: SOURCE_PAGE,
      versionNote: '2026-10-28 從內政部現行下載頁取得；紙本格式，非數位櫃臺交換檔。',
      sha256: '6c912319af081085b37eb1ca9ddbb5b497394121d4fd1a5165b6113797deaf70'
    },
    'sale-contract': {
      id: 'sale-contract', name: '土地建築改良物所有權買賣移轉契約書', file: 'paper-sale-contract.pdf',
      sourceUrl: 'https://www.land.moi.gov.tw/chhtml/addcount?cupid=413&tmptype=d1-20180621100203.pdf', sourcePage: SOURCE_PAGE,
      versionNote: '2026-10-28 從內政部現行下載頁取得；紙本格式，非數位櫃臺交換檔。',
      sha256: '7e5bc11fb6184e48b7f155cb2df4065a05cc16b15a6797b7c41d391659d96fd3'
    },
    // D16（Claude 2026-11-25）：贈與公契。格子座標由原表框線量得（第1頁土地4欄、建物4欄；第2頁當事人4列）。
    'gift-contract': {
      id: 'gift-contract', name: '土地建築改良物所有權贈與移轉契約書', file: 'paper-gift-contract.pdf',
      sourceUrl: 'https://www.land.moi.gov.tw/chhtml/addcount?cupid=406&tmptype=d1-20180619114327.pdf', sourcePage: SOURCE_PAGE,
      versionNote: '2026-11-25 從內政部現行下載頁取得；紙本格式，非數位櫃臺交換檔。',
      sha256: 'd5d66d5c4f9e315bcb0b9ecbb960d939da760f41b8d79294084da6d6f8ef0ece'
    },
    // D19（Claude 2026-11-29）：抵押權設定契約書（座標移植自 Codex operations2，原檔 2026-10-28 取得）、登記清冊（原檔 2026-11-25 取得，座標由框線量得）
    'mortgage-contract': {
      id: 'mortgage-contract', name: '土地建築改良物抵押權設定契約書', file: 'paper-mortgage-contract.pdf',
      sourceUrl: 'https://www.land.moi.gov.tw/chhtml/addcount?cupid=350&tmptype=d1-20180615163955.pdf', sourcePage: SOURCE_PAGE,
      versionNote: '2026-10-28 從內政部現行下載頁取得；紙本格式，非數位櫃臺交換檔。',
      sha256: '3460828193aeacc0712d78c2e226189c88625aaa1c66443fc0da5846263c00b3'
    },
    'register-list': {
      id: 'register-list', name: '登記清冊', file: 'paper-register-list.pdf',
      sourceUrl: 'https://www.land.moi.gov.tw/chhtml/addcount?cupid=399&tmptype=d1-20180619112417.pdf', sourcePage: SOURCE_PAGE,
      versionNote: '2026-11-25 從內政部現行下載頁取得；紙本格式，非數位櫃臺交換檔。',
      sha256: 'b463f42bf675fcfec7c9a140245f6d0719efa68e89739ad6529b75276d0664c2'
    }
  };

  class FormError extends Error { constructor(message) { super(message); this.name = 'FormError'; } }

  const roc = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return y ? `${y - 1911}/${m}/${d}` : ''; };
  const dateParts = s => s ? String(s).slice(0, 10).split('-').map(Number).map((v, i) => String(i === 0 ? v - 1911 : v)) : ['', '', ''];
  const chunks = (items, size) => Array.from({ length: Math.max(1, Math.ceil(items.length / size)) }, (_, i) => items.slice(i * size, (i + 1) * size));
  const isBuyer = p => p.role === '買方';
  const isSeller = p => p.role === '賣方';
  const buyers = c => c.parties.filter(isBuyer);
  const sellers = c => c.parties.filter(isSeller);
  const safeFilename = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120);

  function splitAddress(value) {
    let s = String(value || '').trim().replace(/^\d{3,6}\s*/, '');
    const out = Array(10).fill('');
    const patterns = [/^(.{2,3}?[縣市])/, /^(.{1,4}?(?:[市鎮鄉]區|[鄉鎮市區]))/, /^(.{1,6}[村里])(?![路街道段巷])/, /^(\d+鄰)/, /^([^\d]{1,20}?(?:大道|路|街)(?![路街])|[^\d]{1,20}[路街道])/, /^([^\d巷弄號]{1,5}段|\d{1,2}段)/, /^(.{1,12}?巷)/, /^(.{1,12}?弄)/, /^(.{1,15}?號(?:之\d+)?)/, /^(.{1,15}(?:樓|層)(?:之?[\d一二三四五六七八九十]+)?室?)$/];
    patterns.forEach((r, i) => { const m = s.match(r); if (m) { out[i] = m[1]; s = s.slice(m[1].length); } });
    return { parts: out, remainder: s };
  }
  // 電話欄常寫兩支以上：表上只放第一支，完整內容列在覆核單
  function firstPhone(value) {
    const s = String(value || '').normalize('NFKC').trim(), m = s.match(/0\d{1,3}[-\s]?\d{3,4}[-\s]?\d{3,4}(?:\s*(?:#|轉|分機)\s*\d+)?/);
    return m ? m[0].trim() : s;
  }
  const LABEL = { number: '地建號', district: '鄉鎮市區', street: '街路', lane: '段巷弄', addressno: '門牌號樓', no: '門牌號樓', section: '段', subsection: '小段', base: '基地地號', mainArea: '面積', attachedPurpose: '附屬建物用途', attachedArea: '附屬建物面積', share: '權利範圍', name: '姓名', role: '身分', birth: '出生日期', id: '統一編號', phone: '電話' };
  function wrap(text, font, size, width) {
    const lines = [];
    for (const part of String(text).split('\n')) { let line = ''; for (const ch of [...part]) { if (line && font.widthOfTextAtSize(line + ch, size) > width) { lines.push(line); line = ch; } else line += ch; } lines.push(line); }
    return lines;
  }
  function maker(L, pdf, font, warnings) {
    const { rgb } = L, ops = L;
    const form = pdf.getForm(); let seq = 0;
    const f = (page, name, box, value = '', opts = {}) => {
      const scale = page.getWidth() / 1300, [x, y, w, h] = box.map(v => v * scale);
      let str = String(value ?? ''), padding = opts.padding ?? 2, lineSpacing = opts.lineSpacing ?? 1.2;
      let width = w - padding * 2, height = h - padding * 2, effectiveWidth = width - 2;
      const singleLine = !str.includes('\n') && /^[A-Za-z0-9 .:/-]*$/.test(str);
      let size = opts.size || 10;
      const tooBig = s => wrap(str, font, s, effectiveWidth).length * s * lineSpacing > height || (singleLine && font.widthOfTextAtSize(str, s) > effectiveWidth);
      while (size > 6.5 && tooBig(size)) size -= .5;
      // D21：真實案件常有長門牌、兩支電話。先縮邊距與行距，再縮到 5 點；仍放不下就留空並列入覆核單，不截斷、也不讓整張表產不出來。
      if (tooBig(size)) { padding = Math.min(padding, .5); lineSpacing = Math.min(lineSpacing, 1.04); width = w - padding * 2; height = h - padding * 2; effectiveWidth = width - 1; while (size > 5 && tooBig(size)) size -= .25; }
      if (tooBig(size)) { warnings.add(`放不下原表格子，已留空請手寫或另附：${opts.label || LABEL[(name.match(/_([A-Za-z]+)$/) || [])[1]] || name}＝${str}`); str = ''; size = opts.size || 10; }
      const field = form.createTextField(`${name}_${++seq}`); field.enableMultiline(); field.disableSpellChecking(); field.disableScrolling();
      field.setAlignment(opts.align ?? 1); field.setText(str);
      field.addToPage(page, { x: x + padding, y: page.getHeight() - y - h + padding, width, height, borderWidth: 0, font, textColor: rgb(.04, .08, .12) });
      field.setFontSize(size);
      field.updateAppearances(font, () => {
        const lines = wrap(str, font, size, effectiveWidth), lineHeight = size * lineSpacing;
        const baseline = opts.align === 0 && height > 40 ? height - size * 1.1 : (height + (lines.length - 1) * lineHeight - size) / 2 + size * .1;
        const commands = [ops.pushGraphicsState(), ops.beginText(), ops.setFillingColor(rgb(.04, .08, .12)), ops.setFontAndSize(font.name, size)];
        lines.forEach((line, i) => { const left = (opts.align ?? 1) === 0 ? 1 : Math.max(1, (width - font.widthOfTextAtSize(line, size)) / 2); commands.push(ops.setTextMatrix(1, 0, 0, 1, left, baseline - i * lineHeight), ops.showText(font.encodeText(line))); });
        commands.push(ops.endText(), ops.popGraphicsState()); return commands;
      });
      return field;
    };
    const check = (page, name, x, y, value) => {
      const s = page.getWidth() / 1300, field = form.createCheckBox(`${name}_${++seq}`);
      field.addToPage(page, { x: (x + 2) * s, y: page.getHeight() - (y + 14) * s, width: 12 * s, height: 12 * s, borderWidth: 0 }); if (value) field.check(); return field;
    };
    const address = (page, name, value, xs, y, h, opts = {}) => {
      const result = splitAddress(value);
      if (result.remainder) warnings.add('有地址無法自動拆成縣市／鄉鎮市區／街路欄；覆核單附完整地址，請於送件前補填對應空格。');
      const { merge79, ...boxOpts } = opts;
      let parts = result.parts;
      if (merge79) { parts = [...parts.slice(0, 6), parts[6] + parts[7], parts[8], parts[9], '']; }
      parts.forEach((part, i) => f(page, `${name}_${i}`, [xs[i], y, xs[i + 1] - xs[i], h], part, { size: 8, label: '住所', ...boxOpts }));
    };
    return { f, check, address, form };
  }
  async function pagesFrom(pdf, source, indices) { return Promise.all((await pdf.copyPages(source, indices)).map(p => pdf.addPage(p))); }
  async function normalizeSource(L, source) {
    if (source.getPages().every(p => p.getRotation().angle % 360 === 0)) return source;
    const normalized = await L.PDFDocument.create();
    for (const page of source.getPages()) {
      const angle = ((page.getRotation().angle % 360) + 360) % 360, w = page.getWidth(), h = page.getHeight();
      const embedded = await normalized.embedPage(page), out = normalized.addPage(angle % 180 ? [h, w] : [w, h]);
      const placement = angle === 90 ? { x: 0, y: w, rotate: L.degrees(-90) } : angle === 270 ? { x: h, y: 0, rotate: L.degrees(90) } : angle === 180 ? { x: w, y: h, rotate: L.degrees(180) } : { x: 0, y: 0 };
      out.drawPage(embedded, placement);
    }
    return normalized;
  }
  function footer(L, page, font, c, index, total) {
    page.drawText(`填表草稿・請覆核  |  ${c.caseNumber || '未編號'} ${c.title || ''}  |  ${index + 1}/${total}`, { x: 40, y: 13, size: 7, font, color: L.rgb(.4, .4, .4) });
  }
  function propertyWarnings(properties, warnings) {
    if (properties.some(p => !p.city || !p.district || !p.section || !p.number || !p.area)) warnings.add('部分標的缺少完整坐落、地建號或面積，請補齊。');
    if (properties.some(p => !p.transferShare)) warnings.add('移轉權利範圍尚有空白；未以謄本原權利範圍代替。');
  }
  function partyWarnings(parties, warnings) {
    if (parties.some(p => !p.identityNo || /[*＊○●]|[Xx]{2,}/.test(p.identityNo))) warnings.add('當事人統一編號空白或含遮罩，請以合法取得的資料核對補齊。');
    if (parties.some(p => !p.address)) warnings.add('部分當事人住所（戶籍地址）未填。');
    if (parties.some(p => !p.birthDate && !/^\d{8}$/.test(p.identityNo || ''))) warnings.add('部分自然人出生日期未填。');
  }

  // 產生前的檢查（不需要字型與原表，可即時顯示在畫面上）
  function preflight(templateId, c) {
    const w = new Set(), r = c.registration || {};
    if (!c.properties.length) w.add('尚未填寫任何土地或建物標的。');
    propertyWarnings(c.properties, w);
    if (templateId === 'sale-contract') {
      if (c.type && c.type !== '買賣') w.add(`本案登記原因為「${c.type}」，買賣移轉契約書只適用買賣。`);
      if (!buyers(c).length || !sellers(c).length) w.add('買賣契約書至少需要一位買方與一位賣方（身分為本人或共有人）。');
      partyWarnings([...buyers(c), ...sellers(c)], w);
      if (c.properties.some(p => p.transferShare) && [...buyers(c)].some(p => !p.share)) w.add('買方持分尚有空白。');
      if (!r.priceTotal) w.add('買賣價款總金額未填。');
      if (!r.contractDate) w.add('公契立約日期未填。');
    } else if (templateId === 'gift-contract') {
      if (c.type && !/贈與/.test(c.type)) w.add(`本案登記原因為「${c.type}」，贈與移轉契約書只適用贈與。`);
      if (!buyers(c).length || !sellers(c).length) w.add('贈與契約書至少需要一位受贈人與一位贈與人（身分為本人或共有人）。');
      partyWarnings([...buyers(c), ...sellers(c)], w);
      if (c.properties.some(p => p.transferShare) && [...buyers(c)].some(p => !p.share)) w.add('受贈人持分尚有空白。');
      if (!r.priceTotal) w.add('贈與權利價值未填（土地公告現值與房屋評定現值合計）。');
      if (!r.contractDate) w.add('公契立約日期未填。');
    } else if (templateId === 'mortgage-contract') {
      const m = c.mortgage || {};
      if (!m.bank || !m.bank.name) w.add('抵押權人（銀行）未填。');
      if (!m.amount) w.add('擔保債權總金額未填。');
      if (!m.scope) w.add('擔保債權種類及範圍未填。');
      if (m.kind !== '普通' && !m.determineDate) w.add('最高限額抵押權的擔保債權確定期日未填。');
      if (!r.contractDate) w.add('設定契約立約日期未填。');
      const rows = c.applicants || [];
      if (!rows.some(p => /義務人/.test(p.role))) w.add('義務人（提供擔保者）未填。');
      partyWarnings(rows.filter(p => !p.org && !p.rep), w);
      w.add('限定擔保金額、流抵約定與債權債務比例請依銀行契約逐項核對；有銀行制式契約者以銀行契約為準。');
    } else if (templateId === 'register-list') {
      w.add('清冊騎縫處請蓋申請人或代理人章（公文程式條例第11條）。');
    } else {
      if (!c.type) w.add('登記原因未選擇（買賣／贈與等）。');
      if (!r.office) w.add('受理地政事務所未填。');
      if (!r.causeDate) w.add('原因發生日期未填，未以申請日或契約日推定。');
      partyWarnings((c.applicants || (c.type === '買賣' ? [...buyers(c), ...sellers(c)] : c.parties)).filter(p => !p.org && !p.rep), w);
      if (r.dual) {
        if (!r.dual.note) w.add('請填妥買方及賣方各自委任的兩位地政士。');
        for (const p of r.dual.people) if (!p.birthDate || !p.address || !p.identityNo) w.add(p.role + '尚有出生日期、住所或統一編號待核對補填。');
        w.add('雙方地政士應依委任範圍核對並簽章。如由一人主辦，請核對協議文件或備註及簽章。');
      } else if (!r.agentName) w.add('代理人（地政士）未填，請於業務紀錄簿選擇登記代理地政士。');
    }
    if (c.agentsOmitted) w.add('本案有身分為「代理人」的當事人，未列入表單，請人工核對代理授權及填寫方式。');
    return [...w];
  }

  function buildingDetails(b) {
    const result = {base:'', section:'', subSection:'', floors:[], purpose:'', notes:[]};
    if (b.common) return result;
    const facts = b.transcriptBuilding, source = facts?.sourceProperty;
    const same = source && ['kind','city','district','section','subSection','number'].every(k => String(source[k] || '').trim() === String(b[k] || '').trim());
    const missing = [];
    const refs = same && Array.isArray(facts.landRefs) ? facts.landRefs : [];
    if (refs.length && refs.every(ref => ref.section && ref.number && ref.section === refs[0].section && ref.subSection === refs[0].subSection)) {
      result.section = refs[0].section; result.subSection = refs[0].subSection || '';
      result.base = refs.map(ref => ref.number).join('、');
    } else missing.push(refs.length ? '基地跨段，請核對附表' : '基地段及地號');
    function reconciles(rows, total) {
      const units = v => /^\d+(?:\.\d{1,6})?$/.test(String(v)) ? Math.round(Number(v)*1e6) : NaN;
      return Array.isArray(rows) && rows.length && rows.every(x => x.label && units(x.area)>0) &&
        rows.reduce((sum,x) => sum+units(x.area),0)===units(total);
    }
    if (same && reconciles(facts.floorAreas, b.mainArea) && facts.floorAreas.length<=5) {
      result.floors = facts.floorAreas.map(row => row.label + ' ' + row.area);
    } else missing.push(same && facts.floorAreas?.length>5 ? '分層面積超出原表五列，請另附明細' : '分層面積');
    if (same && reconciles(facts.accessories, b.attachedArea)) result.purpose = [...new Set(facts.accessories.map(x=>x.label))].join('、');
    else if (b.attachedArea) missing.push('附屬建物用途');
    if (missing.length) result.notes.push((b.number || '未編號') + ' 建號待核：' + missing.join('、') + '。');
    return result;
  }
  async function sale(L, pdf, source, c, font, warnings) {
    const { f, address } = maker(L, pdf, font, warnings);
    const lands = c.properties.filter(p => p.kind === '土地'), buildings = c.properties.filter(p => p.kind === '建物');
    const parties = [...buyers(c), ...sellers(c)], r = c.registration || {};
    if (!buyers(c).length || !sellers(c).length) throw new FormError('買賣契約書至少需要一位買方與一位賣方，請先填寫當事人。');
    const lchunks = chunks(lands, 4), bchunks = chunks(buildings, 5);
    for (let batch = 0; batch < Math.max(lchunks.length, bchunks.length); batch++) {
      const [p] = await pagesFrom(pdf, source, [0]);
      (lchunks[batch] || []).forEach((land, i) => {
        const x = 273 + i * 60.5, w = 60.5;
        for (const [key, y, h, val] of [['district', 216, 85, land.district], ['section', 302, 57, land.section], ['subsection', 360, 56, land.subSection], ['number', 417, 78, land.number], ['area', 496, 98, land.area], ['share', 595, 132, land.transferShare]])
          f(p, `land${batch * 4 + i}_${key}`, [x, y, w, h], val, { size: 9, label: '土地' + (batch * 4 + i + 1) + key });
      });
      (bchunks[batch] || []).forEach((b, i) => {
        const x = 760 + i * 91.1, w = 91.1, addr = splitAddress(b.address), n = batch * 5 + i;
        const detail = buildingDetails(b);
        detail.notes.forEach(note => warnings.add(note));
        if (addr.remainder) warnings.add(`${b.number || ''} 建號門牌無法完整拆欄，請核對補填：${b.address}`);
        f(p, `building${n}_number`, [x, 215, w, 28], b.number);
        f(p, `building${n}_district`, [x, 244, w, 28], b.district);
        f(p, `building${n}_street`, [x, 273, w, 28], addr.parts[4]);
        f(p, `building${n}_lane`, [x, 302, w, 28], [addr.parts[5], addr.parts[6], addr.parts[7]].join(''));
        f(p, `building${n}_addressno`, [x, 331, w, 28], [addr.parts[8], addr.parts[9], addr.remainder].join(''));
        f(p, `building${n}_section`, [x, 360, w, 28], detail.section);
        f(p, `building${n}_subsection`, [x, 389, w, 27], detail.subSection);
        f(p, `building${n}_base`, [x, 417, w, 28], detail.base);
        for (let j = 0; j < 5; j++) f(p, `building${n}_floor${j}`, [x, 446 + j * 25, w, 24], detail.floors[j] || '', {label:'建物分層面積'});
        f(p, `building${n}_mainArea`, [x, 571, w, 23], b.mainArea);
        f(p, `building${n}_attachedPurpose`, [x, 595, w, 46], detail.purpose);
        f(p, `building${n}_attachedArea`, [x, 642, w, 56], b.attachedArea);
        f(p, `building${n}_share`, [x, 699, w, 28], b.transferShare);
      });
      f(p, `price_${batch}`, [397, 730, 812, 59], r.priceTotal ? `${r.priceTotal} 元` : '', { align: 0, size: 13 });
    }
    for (const [batch, list] of chunks(parties, 4).entries()) {
      const [p] = await pagesFrom(pdf, source, [1]);
      f(p, `other_rights_${batch}`, [315, 118, 280, 62], r.otherRights || '', { align: 0, label: '他項權利情形' });
      f(p, `agreements_${batch}`, [158, 183, 440, 233], r.remarks || '', { align: 0, size: 10, label: '買賣其他約定' });
      list.forEach((party, i) => {
        const y = 541 + i * 57.5, base = `party${batch * 4 + i}`;
        f(p, `${base}_role`, [122, y, 63, 56], isBuyer(party) ? '買受人' : '出賣人', { size: 9 });
        f(p, `${base}_name`, [187, y, 140, 56], party.name, { size: 10 });
        f(p, `${base}_buyerShare`, [329, y, 54, 56], isBuyer(party) ? party.share : '', { size: 8 });
        f(p, `${base}_sellerShare`, [384, y, 52, 56], isSeller(party) ? party.share : '', { size: 8 });
        f(p, `${base}_birth`, [438, y, 64, 56], roc(party.birthDate), { size: 8 });
        f(p, `${base}_id`, [504, y, 98, 56], party.identityNo, { size: 9 });
        address(p, `${base}_address`, party.address, [604, 679, 733, 788, 821, 897, 941, 1007, 1051, 1094, 1131], y, 56, { merge79: true });
      });
      const d = dateParts(r.contractDate);
      f(p, `year_${batch}`, [489, 773, 125, 36], d[0]); f(p, `month_${batch}`, [667, 773, 170, 36], d[1]); f(p, `day_${batch}`, [906, 773, 172, 36], d[2]);
    }
  }

  async function gift(L, pdf, source, c, font, warnings) {
    const { f, address } = maker(L, pdf, font, warnings);
    const lands = c.properties.filter(p => p.kind === '土地'), buildings = c.properties.filter(p => p.kind === '建物');
    const parties = [...buyers(c), ...sellers(c)], r = c.registration || {};
    if (!buyers(c).length || !sellers(c).length) throw new FormError('贈與契約書至少需要一位受贈人（權利人）與一位贈與人（義務人），請先填寫當事人。');
    const lchunks = chunks(lands, 4), bchunks = chunks(buildings, 4);
    for (let batch = 0; batch < Math.max(lchunks.length, bchunks.length); batch++) {
      const [p] = await pagesFrom(pdf, source, [0]);
      (lchunks[batch] || []).forEach((land, i) => {
        const x = 262 + i * 80, w = 80, n = batch * 4 + i;
        for (const [key, y, h, val] of [['district', 235, 84, land.district], ['section', 321, 56, land.section], ['subsection', 379, 56, land.subSection], ['number', 437, 85, land.number], ['area', 524, 113, land.area], ['share', 639, 180, land.transferShare]])
          f(p, `gland${n}_${key}`, [x, y, w, h], val, { size: 9, label: '土地' + (n + 1) + key });
      });
      (bchunks[batch] || []).forEach((b, i) => {
        const x = 814 + i * 104.25, w = 104.25, addr = splitAddress(b.address), n = batch * 4 + i;
        const detail = buildingDetails(b);
        detail.notes.forEach(note => warnings.add(note));
        if (addr.remainder) warnings.add(`${b.number || ''} 建號門牌無法完整拆欄，請核對補填：${b.address}`);
        f(p, `gbuilding${n}_number`, [x, 235, w, 27], b.number);
        f(p, `gbuilding${n}_district`, [x, 264, w, 26], b.district);
        f(p, `gbuilding${n}_street`, [x, 292, w, 27], addr.parts[4]);
        f(p, `gbuilding${n}_lane`, [x, 321, w, 27], [addr.parts[5], addr.parts[6], addr.parts[7]].join(''));
        f(p, `gbuilding${n}_addressno`, [x, 350, w, 27], [addr.parts[8], addr.parts[9], addr.remainder].join(''));
        f(p, `gbuilding${n}_section`, [x, 379, w, 27], detail.section);
        f(p, `gbuilding${n}_subsection`, [x, 408, w, 27], detail.subSection);
        f(p, `gbuilding${n}_base`, [x, 437, w, 27], detail.base);
        [466, 495, 524, 552, 581].forEach((y, j) => f(p, `gbuilding${n}_floor${j}`, [x, y, w, 27], detail.floors[j] || '', { label: '建物分層面積' }));
        f(p, `gbuilding${n}_mainArea`, [x, 610, w, 27], b.mainArea);
        f(p, `gbuilding${n}_attachedPurpose`, [x, 639, w, 43], detail.purpose);
        f(p, `gbuilding${n}_attachedArea`, [x, 684, w, 82], b.attachedArea);
        f(p, `gbuilding${n}_share`, [x, 768, w, 51], b.transferShare);
      });
    }
    for (const [batch, list] of chunks(parties, 4).entries()) {
      const [p] = await pagesFrom(pdf, source, [1]);
      f(p, `g_other_rights_${batch}`, [315, 150, 315, 54], r.otherRights || '', { align: 0, label: '他項權利情形' });
      f(p, `g_value_${batch}`, [314, 208, 316, 52], r.priceTotal ? `新臺幣 ${r.priceTotal} 元` : '', { align: 0, size: 12, label: '贈與權利價值' });
      f(p, `g_agreements_${batch}`, [158, 263, 472, 186], r.remarks || '', { align: 0, size: 10, label: '贈與其他約定' });
      list.forEach((party, i) => {
        const y = 568 + i * 49, base = `gparty${batch * 4 + i}`;
        f(p, `${base}_role`, [121, y, 68, 48], isBuyer(party) ? '受贈人' : '贈與人', { size: 9 });
        f(p, `${base}_name`, [191, y, 160, 48], party.name, { size: 10 });
        f(p, `${base}_buyerShare`, [353, y, 62, 48], isBuyer(party) ? party.share : '', { size: 8 });
        f(p, `${base}_sellerShare`, [417, y, 54, 48], isSeller(party) ? party.share : '', { size: 8 });
        f(p, `${base}_birth`, [473, y, 62, 48], roc(party.birthDate), { size: 8 });
        f(p, `${base}_id`, [537, y, 96, 48], party.identityNo, { size: 9 });
        address(p, `${base}_address`, party.address, [634, 700, 766, 820, 853, 919, 963, 1028, 1072, 1116, 1149], y, 48);
      });
      const d = dateParts(r.contractDate);
      f(p, `g_year_${batch}`, [508, 766, 134, 36], d[0]); f(p, `g_month_${batch}`, [668, 766, 212, 36], d[1]); f(p, `g_day_${batch}`, [907, 766, 212, 36], d[2]);
    }
  }

  const EVENT_ROWS = {
    transfer: { y: 374, boxes: [['買賣', 465], ['贈與', 549], ['繼承', 632], ['分割繼承', 715], ['拍賣', 836], ['共有物分割', 919]], blank: 1058, blankW: 120 },
    mortgage: { y: 399, boxes: [['設定', 465], ['法定', 549]], blank: 632, blankW: 520 },
    release: { y: 424, boxes: [['清償', 465], ['拋棄', 549], ['混同', 632], ['判決塗銷', 715]], blank: 836, blankW: 320 },
    change: { y: 448, boxes: [['權利價值變更', 465], ['權利內容等變更', 632]], blank: 808, blankW: 350 },
    other: { y: 498, boxes: [], blank: 465, blankW: 600, eventText: true }
  };
  const EVENT_OF = { 買賣: 'transfer', 贈與: 'transfer', 繼承: 'transfer', 分割繼承: 'transfer', 共有物分割: 'transfer', 抵押權設定: 'mortgage', 抵押權塗銷: 'release' };
  const CAUSE_NAME = { 抵押權設定: '設定', 抵押權塗銷: '清償', 塗銷信託: '塗銷信託', 塗銷預告登記: '塗銷' };
  // 「土地所有權狀×2」「身分證影本 2份」→ 名稱與份數分欄
  function splitCopies(line) {
    const g = line.match(/^(.*?)[\s　]*[×xX*＊][\s　]*(\d{1,3})[\s　]*份?$/) || line.match(/^(.*?)[\s　]+(\d{1,3})[\s　]*份$/) || line.match(/^(.*?[^\d])(\d{1,3})份$/);
    return g ? { name: g[1].trim(), copies: g[2] } : { name: line, copies: '' };
  }
  async function mortgage(L, pdf, source, c, font, warnings) {
    const { f, check, address } = maker(L, pdf, font, warnings), m = c.mortgage || {}, r = c.registration || {};
    if (!m.bank || !m.bank.name) throw new FormError('請先在「連件 → 抵押權設定資料」填抵押權人（銀行）。');
    const rows = c.applicants || [];
    if (!rows.some(p => /義務人/.test(p.role))) throw new FormError('請先填義務人（提供擔保者）。');
    const lands = chunks(c.properties.filter(p => p.kind === '土地'), 4), buildings = chunks(c.properties.filter(p => p.kind === '建物'), 4);
    for (let batch = 0; batch < Math.max(lands.length, buildings.length); batch++) {
      const [p] = await pagesFrom(pdf, source, [0]);
      check(p, `ordinary${batch}`, 567, 134, m.kind === '普通'); check(p, `max${batch}`, 567, 164, m.kind === '最高限額');
      (lands[batch] || []).forEach((land, i) => { const x = 279 + i * 89.5, w = 88.5, n = batch * 4 + i;
        for (const [key, y, h, val] of [['district', 189, 55, land.district], ['section', 247, 54, land.section], ['subSection', 303, 56, land.subSection], ['number', 361, 106, land.number], ['area', 470, 69, land.area], ['share', 541, 85, land.transferShare], ['limited', 628, 111, m.limited], ['foreclose', 742, 107, m.foreclose]]) f(p, `mortLand${n}_${key}`, [x, y, w, h], val || '', { size: 9, label: '土地標示' });
      });
      (buildings[batch] || []).forEach((b, i) => { const x = 870 + i * 84.8, w = i === 3 ? 70 : 83.8, addr = splitAddress(b.address), n = batch * 4 + i, detail = buildingDetails(b);
        for (const [key, y, h, val] of [['number', 189, 27, b.number], ['district', 217, 27, b.district], ['street', 247, 26, addr.parts[4]], ['lane', 275, 27, addr.parts.slice(5, 8).join('')], ['addressno', 304, 27, addr.parts.slice(8).join('') + addr.remainder], ['section', 333, 27, detail.section || b.section], ['subsection', 362, 27, detail.subSection || b.subSection], ['base', 390, 27, detail.base], ['area', 420, 47, b.area], ['attachedPurpose', 470, 40, detail.purpose], ['attachedArea', 512, 56, b.attachedArea], ['share', 570, 56, b.transferShare], ['limited', 628, 111, m.limited], ['foreclose', 742, 107, m.foreclose]]) f(p, `mortBuilding${n}_${key}`, [x, y, w, h], val || '', { size: 9, label: '建物標示' });
        if (!detail.base) warnings.add((b.number || '') + ' 建號的基地坐落未能由謄本確認，請核對補填。');
      });
    }
    const debtors = rows.filter(p => /債務人/.test(p.role));
    for (const [batch, list] of chunks(rows, 4).entries()) {
      const [p] = await pagesFrom(pdf, source, [1]);
      const amount = m.amount ? `新臺幣 ${m.amount} 元` : '';
      [m.rightType, amount, m.scope, m.determineDate ? '民國 ' + roc(m.determineDate).replace('/', ' 年 ').replace('/', ' 月 ') + ' 日' : '', m.repayDate, m.interest, m.lateInterest, m.penalty, m.otherScope].forEach((value, i) => f(p, `mortgage_term${batch}_${i}`, [414, 88 + i * 37.9, 794, 36.5], value || '', { align: 0, size: 10, label: '抵押權約定' }));
      f(p, `mortgage_agreements${batch}`, [185, 430, 1022, 121], m.other || '', { align: 0, size: 10, label: '申請登記以外之約定事項' });
      list.forEach((person, i) => { const y = 667 + i * 35.8, base = `mortParty${batch * 4 + i}`;
        f(p, `${base}_role`, [162, y, 71, 34.5], person.role === '義務人兼債務人' ? '義務人兼\n債務人' : person.role, { size: 8, padding: 1, lineSpacing: 1.05 }); f(p, `${base}_name`, [236, y, 141, 34.5], person.name, { size: 9, padding: 1, lineSpacing: 1.05 });
        f(p, `${base}_creditRatio`, [379, y, 45, 34.5], person.role === '權利人' ? '全部' : '', { size: 8 }); f(p, `${base}_debtRatio`, [426, y, 39, 34.5], /債務人/.test(person.role) && debtors.length === 1 ? '全部' : '', { size: 8 });
        f(p, `${base}_birth`, [467, y, 74, 34.5], roc(person.birthDate), { size: 8 }); f(p, `${base}_id`, [544, y, 88, 34.5], person.identityNo, { size: 8 });
        address(p, `${base}_address`, person.address, [635, 691, 748, 800, 837, 910, 954, 1009, 1060, 1098, 1126], y, 34.5, { padding: .7, lineSpacing: 1.05, merge79: true });
      });
      const d = dateParts(r.contractDate); f(p, `mort_year${batch}`, [451, 812, 194, 26], d[0]); f(p, `mort_month${batch}`, [711, 812, 167, 26], d[1]); f(p, `mort_day${batch}`, [958, 812, 172, 26], d[2]);
    }
    if (debtors.length > 1) warnings.add('債務人有 ' + debtors.length + ' 人，債務額比例請依銀行契約填寫。');
  }
  async function registerList(L, pdf, source, c, font, warnings) {
    const { f } = maker(L, pdf, font, warnings);
    const lands = c.properties.filter(p => p.kind === '土地'), buildings = c.properties.filter(p => p.kind === '建物');
    const names = [...new Set((c.applicants || c.parties).filter(p => /^(權利人|買方)$/.test(p.role)).map(p => p.name).filter(Boolean))].join('、');
    const owners = (c.applicants || c.parties).filter(p => /^(權利人|買方)$/.test(p.role) && p.share), note = owners.length > 1 ? owners.map(p => p.name + ' ' + p.share).join('、') : '';
    for (const [batch, list] of chunks(lands, 7).entries()) {
      if (!lands.length && buildings.length) break;
      const [p] = await pagesFrom(pdf, source, [0]);
      f(p, `list_name${batch}`, [814, 141, 97, 47], names, { size: 9, padding: 1, lineSpacing: 1.05, label: '申請人' });
      list.forEach((land, i) => { const x = 353 + i * 115, w = 113, n = batch * 7 + i;
        for (const [key, y, h, val] of [['district', 192, 68, land.district], ['section', 263, 69, land.section], ['sub', 335, 69, land.subSection], ['number', 406, 69, land.number], ['area', 478, 69, land.area], ['share', 549, 105, land.transferShare], ['note', 657, 108, note]]) f(p, `list_land${n}_${key}`, [x, y, w, h], val || '', { size: 10, label: '清冊土地' });
      });
    }
    if (!buildings.length) return;
    for (const [batch, list] of chunks(buildings, 4).entries()) {
      const [p] = await pagesFrom(pdf, source, [1]);
      list.forEach((b, i) => { const x = 529 + i * 157.6, w = 155, n = batch * 4 + i, addr = splitAddress(b.address), detail = buildingDetails(b);
        detail.notes.forEach(t => warnings.add(t));
        for (const [key, y, h, val] of [['number', 141, 27, b.number], ['district', 170, 27, b.district], ['street', 200, 27, addr.parts[4]], ['lane', 229, 27, addr.parts.slice(5, 8).join('')], ['no', 259, 27, addr.parts.slice(8).join('') + addr.remainder], ['section', 289, 26, detail.section], ['sub', 318, 27, detail.subSection], ['base', 347, 27, detail.base], ['floor0', 377, 26, detail.floors[0]], ['floor1', 406, 27, detail.floors[1]], ['floor2', 436, 26, detail.floors[2]], ['floor3', 465, 27, detail.floors[3]], ['floor4', 494, 27, detail.floors[4]], ['total', 524, 49, b.area], ['purpose', 575, 27, detail.purpose], ['attached', 605, 55, b.attachedArea], ['share', 662, 46, b.transferShare], ['note', 711, 54, [b.common ? '共有部分' : '', note].filter(Boolean).join(' ')]]) f(p, `list_b${n}_${key}`, [x, y, w, h], val || '', { size: 9, label: '清冊建物' });
      });
    }
  }
  async function application(L, pdf, source, c, font, warnings) {
    const { f, check, address } = maker(L, pdf, font, warnings), r = c.registration || {};
    const [p] = await pagesFrom(pdf, source, [0]);
    const office = (r.office || '').match(/^(.+?[縣市])(.+?)(?:地政事務所)?$/);
    f(p, 'office_city', [205, 250, 95, 69], office ? office[1].replace(/[縣市]$/, '') : '', { size: 10 });
    f(p, 'office_name', [332, 249, 54, 29], office ? office[2] : (r.office || '').replace(/地政事務所$/, ''), { size: 9 });
    const cause = dateParts(r.causeDate);
    f(p, 'cause_year', [995, 270, 29, 30], r.causeDate ? cause[0] : '', { size: 9 });
    f(p, 'cause_month', [1058, 270, 27, 30], r.causeDate ? cause[1] : '', { size: 9 });
    f(p, 'cause_day', [1117, 270, 27, 30], r.causeDate ? cause[2] : '', { size: 9 });
    // D19：各列勾選框與空白欄位置由原表量得；表上沒有印的登記原因，勾空白框並填文字
    const row = EVENT_ROWS[(c.typeInfo && c.typeInfo.ev) || EVENT_OF[c.type]];
    if (row) {
      check(p, 'registration_event', 112, row.y - 1, true);
      const causeName = CAUSE_NAME[c.type] || c.type, known = row.boxes.find(b => b[0] === causeName);
      for (const [kind, x] of row.boxes) check(p, `reason_${kind}`, x, row.y, causeName === kind);
      if (!known) { check(p, 'reason_other', row.blank, row.y, true); f(p, 'reason_other_text', [row.blank + 22, row.y + 1, row.blankW, 22], causeName, { align: 0, size: 9, label: '登記原因' }); }
      if (row.eventText) f(p, 'event_other_text', [137, row.y + 1, 322, 22], (c.typeInfo && c.typeInfo.event) || '', { align: 0, size: 10, label: '登記事由' });
    }
    const refDoc = r.refDoc || (c.typeInfo && c.typeInfo.ref) || (['買賣', '抵押權設定'].includes(c.type) ? '契約書' : '');
    check(p, 'contract_enclosed', 391, 525, refDoc === '契約書');
    check(p, 'list_enclosed', 493, 525, refDoc === '登記清冊');
    if (r.linkTotal > 1) { f(p, 'link_total', [648, 126, 22, 24], String(r.linkTotal), { size: 11, padding: 0, label: '連件序別' }); f(p, 'link_index', [728, 126, 22, 24], String(r.linkIndex), { size: 11, padding: 0, label: '連件序別' }); }
    if (r.jurisdiction && r.jurisdiction !== r.office) {
      const j = r.jurisdiction.match(/^(.+?[縣市])(.+?)(?:地政事務所)?$/);
      check(p, 'cross_office', 388, 298, true);
      f(p, 'jurisdiction_city', [640, 250, 118, 45], j ? j[1].replace(/[縣市]$/, '') : '', { size: 10 });
      f(p, 'jurisdiction_name', [576, 297, 108, 23], j ? j[2] : r.jurisdiction.replace(/地政事務所$/, ''), { size: 9 });
    }
    const attach = String(r.attachments || '').split('\n').map(s => s.trim()).filter(Boolean).map(splitCopies);
    if (attach.length > 9) throw new FormError('申請書附繳證件最多先填 9 項，請合併同類項目或另以清冊附表處理。');
    attach.forEach((item, i) => { const col = Math.floor(i / 3), x = [190, 532, 879][col], y = 546 + (i % 3) * 24; f(p, `attachment${i}`, [x, y, [216, 214, 216][col], 23], item.name, { align: 0, size: 9, label: '附繳證件' }); if (item.copies) f(p, `attachment_copies${i}`, [[407, 748, 1096][col], y, 25, 23], item.copies, { size: 9, padding: 0, label: '附繳證件份數' }); });
    if (r.agentName) f(p, 'agent_delegation', [465, 620, 78, 28], r.agentName, { size: 9 });
    const rightP = c.applicants ? c.applicants.find(x => x.role === '權利人') : buyers(c)[0], dutyP = c.applicants ? c.applicants.find(x => /義務人/.test(x.role)) : sellers(c)[0];
    f(p, 'buyer_phone', [1054, 621, 146, 30], firstPhone(rightP?.phone), { size: 9, label: '權利人電話' });
    f(p, 'seller_phone', [1054, 654, 146, 30], firstPhone(dutyP?.phone), { size: 9, label: '義務人電話' });
    f(p, 'agent_phone', [1054, 688, 146, 30], firstPhone(r.agentPhone), { size: 9, label: '代理人電話' });
    f(p, 'notes', [167, 722, 692, 143], [r.applicationNotes, r.dual?.note].filter(Boolean).join('\n'), { align: 0, size: 10, label: '備註' });
    const agentRow = !r.dual && r.agentPerson && r.agentPerson.name && (r.agentPerson.identityNo || r.agentPerson.address) ? [{ ...r.agentPerson, role: '代理人' }] : [];
    const parties = [...(c.applicants || (c.type === '買賣' ? [...buyers(c), ...sellers(c)] : c.parties)), ...(r.dual?.people || []), ...agentRow];
    if (!r.dual && !agentRow.length) warnings.add('代理人（地政士）的出生日期、統一編號、住所未自動列入申請人欄：在「線上申報 → 承辦與委任」填一次後，本所各案都會自動帶入。');
    for (const [batch, list] of chunks(parties, 6).entries()) {
      const [page] = await pagesFrom(pdf, source, [1]);
      list.forEach((person, i) => {
        const y = 200 + i * 28.5, base = `applicant${batch * 6 + i}`;
        const role = isBuyer(person) ? '權利人' : isSeller(person) ? (/繼承/.test(c.type || '') ? '被繼承人' : '義務人') : (person.role || '');
        f(page, `${base}_role`, [158, y, 90, 27.5], role, { size: 8 }); f(page, `${base}_name`, [250, y, 90, 27.5], person.name, { size: 8, padding: .7, lineSpacing: 1.05, label: '申請人姓名或名稱' });
        f(page, `${base}_birth`, [342, y, 137, 27.5], roc(person.birthDate), { size: 8 }); f(page, `${base}_id`, [481, y, 115, 27.5], person.identityNo, { size: 8 });
        address(page, `${base}_address`, person.address, [598, 662, 727, 792, 829, 900, 937, 974, 1011, 1048, 1085], y, 27.5, { padding: .7, lineSpacing: 1.05 });
      });
    }
  }

  function addReview(L, pdf, font, c, t, warnings) {
    const rows = [`案件：${c.caseNumber || '未編號'}　${c.title || ''}`, `來源表格：${t.name}`, `來源：${t.sourceUrl}`, `表格說明：${t.versionNote}`,
      '本頁為宏國填表覆核單，非地政機關原表的一部分。送件前請確認應使用的表格、全部空欄與簽章，並移除此覆核單。PDF 內修改不會回寫背表。',
      ...[...warnings].map(s => '待覆核：' + s), '完整當事人與標的資料（用於核對欄位拆分）：',
      ...(c.applicants || c.parties).map(p => `${p.role}｜${p.name}｜${p.address || '住所未填'}｜${p.identityNo || '統一編號未填'}｜持分 ${p.share || '未填'}`),
      ...c.properties.map(p => `${p.kind}｜${p.city || ''}${p.district || ''}${p.section || ''}${p.subSection || ''} ${p.number || ''}${p.kind === '建物' ? '建號｜' + (p.address || '門牌未填') : '地號'}｜面積 ${p.area || '未填'} ㎡｜移轉範圍 ${p.transferShare || '未填'}`)
    ];
    let page, y; const fresh = () => { page = pdf.addPage([595.28, 841.89]); y = 790; page.drawText('填表覆核單', { x: 42, y, font, size: 17 }); y -= 34; }; fresh();
    for (const row of rows) { for (const line of wrap(row, font, 9, 510)) { if (y < 55) fresh(); page.drawText(line, { x: 42, y, font, size: 9 }); y -= 15; } y -= 5; }
  }

  // assets: { PDFLib, fontkit, templateBytes, fontBytes }
  async function generate(templateId, record, assets) {
    const t = TEMPLATES[templateId]; if (!t) throw new FormError('找不到此表單範本。');
    const L = assets.PDFLib;
    const c = { ...record, parties: record.parties || [], properties: record.properties || [] };
    if (!c.properties.length) throw new FormError('請先新增至少一筆土地或建物標的。');
    if (templateId === 'sale-contract' && c.type && c.type !== '買賣') throw new FormError(`本案登記原因為「${c.type}」，買賣移轉契約書只適用買賣。`);
    if (templateId === 'gift-contract' && c.type && !/贈與/.test(c.type)) throw new FormError(`本案登記原因為「${c.type}」，贈與移轉契約書只適用贈與。`);
    const source = await normalizeSource(L, await L.PDFDocument.load(assets.templateBytes));
    const pdf = await L.PDFDocument.create();
    pdf.registerFontkit(assets.fontkit);
    const font = await pdf.embedFont(assets.fontBytes, { subset: false, features: { palt: false, kern: false, liga: false, locl: false }, customName: 'HomeGoNotoSansTC' });
    const warnings = new Set(['本文件為可編輯套表草稿；簽名、印章及機關處理欄未代填。', ...preflight(templateId, c)]);
    if (templateId === 'sale-contract') await sale(L, pdf, source, c, font, warnings);
    else if (templateId === 'gift-contract') await gift(L, pdf, source, c, font, warnings);
    else if (templateId === 'mortgage-contract') await mortgage(L, pdf, source, c, font, warnings);
    else if (templateId === 'register-list') await registerList(L, pdf, source, c, font, warnings);
    else await application(L, pdf, source, c, font, warnings);
    addReview(L, pdf, font, c, t, warnings);
    const pages = pdf.getPages(); pages.forEach((p, i) => footer(L, p, font, c, i, pages.length));
    pdf.setTitle(`${t.name} - ${c.caseNumber || '未編號'} - 待覆核草稿`); pdf.setAuthor('宏國地政｜易丞地政'); pdf.setSubject(`來源 ${t.sourceUrl}`);
    pdf.getForm().updateFieldAppearances(font);
    const bytes = await pdf.save();
    return { bytes, filename: safeFilename(`${c.caseNumber || '未編號'}-${c.title || '案件'}-${t.name}${c.fileTag ? '（' + c.fileTag + '）' : ''}-草稿.pdf`), warnings: [...warnings] };
  }

  const api = { TEMPLATES, FormError, preflight, generate, splitAddress, splitCopies, firstPhone, EVENT_ROWS };
  root.HGForms = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
