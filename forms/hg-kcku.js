/* 作業台 D24（Claude 2026-11-29）：讀取同仁電腦上既有的案件資料檔（顧代書資料夾的 KUMAIN、BIDNO、SIDNO、KUTP1、KUTPA），
   對應到本案後只填空白欄位。只讀檔、不寫回、不上傳；欄位結構由檔頭取得，未使用該軟體的程式或表單。 */
(function (root) {
  'use strict';
  const F = root.HGFlow || (typeof require === 'function' ? require('./hg-flow.js') : null);
  const SEC = root.HGSections || (typeof require === 'function' ? require('./hg-sections.js') : null);
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const FILES = ['KUMAIN', 'BIDNO', 'SIDNO', 'KUTP1', 'KUTPA'];

  /* DBF：檔頭欄位、逐列文字；big5；略過已刪除列 */
  function parseDbf(buf) {
    const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength); if (u.length < 64) throw new Error('檔案太小，不是資料檔。');
    const n = v.getUint32(4, true), hl = v.getUint16(8, true), rl = v.getUint16(10, true), big5 = new TextDecoder('big5'), fields = []; let pos = 1;
    if (hl < 65 || rl < 2 || n > 2e6) throw new Error('資料檔結構無法辨識。');
    for (let off = 32; off + 32 <= hl && u[off] !== 0x0d; off += 32) { let e = off; while (e < off + 11 && u[e]) e++; const w = u[off + 16]; fields.push({ name: big5.decode(u.slice(off, e)), type: String.fromCharCode(u[off + 11]), pos, w }); pos += w; }
    const rows = [];
    for (let i = 0; i < n; i++) { const b = hl + i * rl; if (b + rl > u.length) break; if (u[b] === 0x2a) continue; const r = {}; fields.forEach(f => { if (f.type === 'C' || f.type === 'N' || f.type === 'D' || f.type === 'F') r[f.name] = big5.decode(u.subarray(b + f.pos, b + f.pos + f.w)).replace(/\0/g, '').trim(); }); rows.push(r); }
    return { fields: fields.map(f => f.name), rows };
  }
  const iso = d => { const g = S(d).match(/^(\d{4})(\d{2})(\d{2})$/); return g && +g[1] > 1800 && F.toDate(`${g[1]}-${g[2]}-${g[3]}`) ? `${g[1]}-${g[2]}-${g[3]}` : ''; };
  const numText = v => { const n = Number(S(v).replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? S(v).replace(/,/g, '').replace(/^\./, '0.') : ''; };
  const CITY = v => { const s = S(v).replace(/^台/, '臺'); return !s ? '' : /[縣市]$/.test(s) ? s : s + '市'; };
  const town = v => { const s = S(v).replace(/\s/g, ''); if (!s || /[鄉鎮市區]$/.test(s)) return s; return SEC && SEC.towns.includes(s + '區') ? s + '區' : s; };
  const seg = (v, w) => { const s = S(v).replace(/\s/g, ''); return !s ? '' : s.endsWith(w) ? s : s + w; };
  const share = v => { const s = S(v).normalize('NFKC').replace(/\s+/g, ''); return /^(全部|全|1\/1|1分之1)$/.test(s) ? '全部' : s; };
  const BUY = /權利人|買受|承買|受贈|繼承人|受託|所有權人|債權/, SELL = /義務人|出賣|贈與人|委託|被繼承|債務/, SKIP = /代理/;
  const side = (role, table) => /被繼承/.test(role) ? 'sellers' : SELL.test(role) && !/受贈/.test(role) ? 'sellers' : BUY.test(role) ? 'buyers' : table;
  const person = r => ({ name: S(r.NONAME).replace(/\s+/g, ''), role: S(r['NO身份']), ledgerId: /^[A-Z][1289]\d{8}$|^\d{8}$/i.test(S(r.NOIDNO)) ? S(r.NOIDNO).toUpperCase() : '', ledgerBirth: iso(r.NOBIRTH), ledgerHome: S(r['NO戶籍']).replace(/\s+/g, ''), phone: [r.NOTEL2, r.NOTEL, r.NOTELH].map(S).find(Boolean) || '', taxMailAddress: S(r['NO通訊']).replace(/\s+/g, ''), v50Share: share(r['NO地持分'] || r['NO建持分']) });
  const land = r => ({ kind: '土地', city: CITY(r['P縣市']), district: town(r['P鄉鎮區']), section: seg(r['P地段'], '段'), subSection: seg(r['P小段'], '小段'), number: F.normNo(r['P地號']), area: numText(r['P面積']), transferShare: share(r['P權利範圍2'] || r['P權利範圍1']), announcedUnit: numText(r['P現值']), declaredUnit: numText(r['P申M']), previousDate: iso(r['P前移轉日']), previousUnitValue: numText(r['P前移轉價']) });
  function build(r) {
    const floors = [], acc = [], refs = []; for (let i = 1; i <= 8; i++) { const a = numText(r['A面積' + i]); if (S(r['A層' + i]) && a) floors.push({ label: S(r['A層' + i]), area: a }); } for (let i = 1; i <= 5; i++) { const a = numText(r['A附面積' + i]); if (S(r['A附用途' + i]) && a) acc.push({ label: S(r['A附用途' + i]), area: a }); }
    for (let i = 1; i <= 4; i++) if (S(r['A地號' + i])) refs.push({ section: seg(r['A地段'], '段'), subSection: seg(r['A小段'], '小段'), number: F.normNo(r['A地號' + i]) });
    const sum = l => { const c = l.reduce((t, x) => t + Math.round(Number(x.area) * 100), 0); return c ? (c / 100).toFixed(2) : ''; };
    return { kind: '建物', city: CITY(r['A縣市']), district: town(r['A鄉鎮區']), section: seg(r['A地段'], '段'), subSection: seg(r['A小段'], '小段'), number: F.normNo(r['A建號']), address: S(r['A房屋門牌']).replace(/\s+/g, ''), mainArea: numText(r['A共計']) || sum(floors), attachedArea: sum(acc), transferShare: share(r['A移轉範圍'] || r['A權利範圍']), floorAreas: floors, accessories: acc, landRefs: refs, structure: /造$/.test(S(r['A構造1'])) ? S(r['A構造1']).replace(/\s+/g, '') : '', taxNo: /^\d{11}$/.test(S(r['A稅籍號'])) ? S(r['A稅籍號']) : '' };
  }
  /* files：{ KUMAIN: ArrayBuffer, … }；KUMAIN、BIDNO、SIDNO 必要 */
  function load(files) {
    const miss = FILES.slice(0, 3).filter(k => !files[k]); if (miss.length) throw new Error('資料夾裡找不到 ' + miss.join('、') + '.DBF，請選顧代書的資料夾（通常是 C:\\KCKU）。');
    const t = {}; FILES.forEach(k => { t[k] = files[k] ? parseDbf(files[k]).rows : []; });
    if (!t.KUMAIN.length || t.KUMAIN[0].DATE === undefined) throw new Error('KUMAIN.DBF 的欄位和預期不同，沒有讀取。');
    const group = (rows, key) => { const m = new Map(); rows.forEach(r => { const k = S(r[key]); if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };
    const b = group(t.BIDNO, 'NODATE'), s = group(t.SIDNO, 'NODATE'), l = group(t.KUTP1, 'P日期'), a = group(t.KUTPA, 'A日期'), of = (m, r) => m.get(S(r.DATE)) || m.get(S(r.DATE_N)) || [];
    return t.KUMAIN.map(r => {
      const c = { key: S(r.DATE), type: S(r['TP原因']), event: S(r['TP事由']), date: iso(r['TP發生日']) || iso(r['TP接案日']), receipt: S(r['TP收件字']), sellers: [], buyers: [], lands: of(l, r).map(land).filter(x => x.section && x.number), builds: of(a, r).map(build).filter(x => x.section && x.number) };
      of(b, r).forEach(x => { const p = person(x); if (p.name && !SKIP.test(p.role)) c[side(p.role, 'buyers')].push(p); }); of(s, r).forEach(x => { const p = person(x); if (p.name && !SKIP.test(p.role)) c[side(p.role, 'sellers')].push(p); });
      return c;
    }).filter(c => c.sellers.length || c.buyers.length || c.lands.length || c.builds.length);
  }
  const nm = v => S(v).normalize('NFKC').replace(/\s+/g, '').replace(/台/g, '臺');
  const pk = p => [p.kind, nm(p.section).replace(/段$/, ''), nm(p.subSection).replace(/小段$/, ''), F.normNo(p.number)].join('|');
  const sameTown = (a, b) => !S(a.district) || !S(b.district) || nm(a.district).replace(/[鄉鎮市區]$/, '') === nm(b.district).replace(/[鄉鎮市區]$/, '');
  /* 找出可能是同一案的資料：地建號相同最可靠，其次買賣雙方姓名 */
  function match(w, cases) {
    const props = (w.v50Props || []).filter(p => S(p.section) && S(p.number)), mine = [...F.people(w.sellers), ...F.people(w.buyers)].map(p => nm(p.name));
    return (cases || []).map(c => {
      const theirs = [...c.lands, ...c.builds], ph = theirs.filter(x => props.some(p => pk(p) === pk(x) && sameTown(p, x))).length, names = [...new Set([...c.sellers, ...c.buyers].map(p => nm(p.name)))], nh = names.filter(n => mine.includes(n)).length;
      const why = [ph ? `地建號相同 ${ph} 筆` : '', nh ? `姓名相同 ${nh} 位` : ''].filter(Boolean).join('、');
      return { c, ph, nh, score: ph * 3 + nh * 2 + (ph && nh ? 3 : 0), why };
    }).filter(x => x.ph || x.nh >= 2 || (x.nh && mine.length <= 1)).sort((a, b) => b.score - a.score || (a.c.date < b.c.date ? 1 : -1)).slice(0, 8);
  }
  const PK = [['ledgerId', '統一編號'], ['ledgerBirth', '出生日期'], ['ledgerHome', '住所'], ['phone', '電話'], ['taxMailAddress', '通訊地址'], ['v50Share', '持分']];
  const LK = [['area', '面積'], ['transferShare', '移轉權利範圍'], ['announcedUnit', '公告現值'], ['declaredUnit', '申報地價']], BK = [['address', '門牌'], ['mainArea', '面積'], ['attachedArea', '附屬建物面積'], ['transferShare', '移轉權利範圍']];
  const eq = (k, a, b) => k === 'ledgerHome' || k === 'taxMailAddress' || k === 'address' ? nm(a) === nm(b) : k === 'phone' ? S(a).replace(/\D/g, '') === S(b).replace(/\D/g, '') : /area|Unit/i.test(k) ? Number(S(a).replace(/,/g, '')) === Number(b) : k === 'transferShare' || k === 'v50Share' ? (x => x && x[0] === x[1])([F.share(a), F.share(b)].map(f => f ? f.join('/') : null)) || S(a) === S(b) : S(a).toUpperCase() === S(b).toUpperCase();
  /* 逐欄比較：fill 空白可帶入、diff 不同（預設不帶）、add 本案沒有這個人或這筆標的 */
  function plan(w, c) {
    const items = []; let id = 0; const put = (o, target, key, label, value, group) => { if (!S(value)) return; const now = S(target[key]); if (now && eq(key, now, value)) return; items.push({ id: ++id, group, label, now, value: S(value), state: now ? 'diff' : 'fill', on: !now, set: () => { target[key] = S(value); } }); void o; };
    [['sellers', '賣方'], ['buyers', '買方']].forEach(([k, name]) => c[k].forEach(p => {
      const hit = F.people(w[k]).filter(x => nm(x.name) === nm(p.name)), other = !hit.length && F.people(w[k === 'sellers' ? 'buyers' : 'sellers']).some(x => nm(x.name) === nm(p.name));
      if (hit.length === 1) { if (hit[0].ledgerId && p.ledgerId && S(hit[0].ledgerId).toUpperCase() !== p.ledgerId) { items.push({ id: ++id, group: `${name} ${p.name}`, label: '同名但統一編號不同，未帶入', now: S(hit[0].ledgerId), value: p.ledgerId, state: 'stop', on: false }); return; } PK.forEach(([key, label]) => put(p, hit[0], key, label, p[key], `${name} ${p.name}`)); }
      else if (!hit.length && !other) items.push({ id: ++id, group: `${name} ${p.name}`, label: '本案沒有這個人：新增', now: '', value: [p.ledgerId, p.ledgerHome].filter(Boolean).join('　') || p.name, state: 'add', on: false, set: () => { const { role, ...rest } = p; void role; const list = w[k], blank = list.find(x => !S(x.name) && !S(x.ledgerId) && !S(x.phone)); if (blank) Object.assign(blank, rest, { role: blank.role || '本人' }); else list.push({ ...rest, role: '本人' }); } });
    }));
    [...c.lands, ...c.builds].forEach(x => {
      const seat = `${x.district}${x.section}${x.subSection}${x.number}${x.kind === '土地' ? '地號' : '建號'}`, hit = (w.v50Props || []).filter(p => !p.common && pk(p) === pk(x) && sameTown(p, x));
      if (hit.length === 1) { const p = hit[0]; (x.kind === '土地' ? LK : BK).forEach(([key, label]) => put(x, p, key, label, x[key], seat));
        if (x.kind === '土地') { [['previousDate', '前次移轉日'], ['previousUnitValue', '前次移轉現值']].forEach(([key, label]) => { if (!S(x[key])) return; const now = S(p.landDraft && p.landDraft[key]); if (now && eq(/Value/.test(key) ? 'Unit' : key, now, x[key])) return; items.push({ id: ++id, group: seat, label, now, value: x[key], state: now ? 'diff' : 'fill', on: !now, set: () => { (p.landDraft = p.landDraft || {})[key] = x[key]; } }); }); }
        else { if (x.taxNo) { const now = S(p.deedDraft && p.deedDraft.taxNo); if (now !== x.taxNo) items.push({ id: ++id, group: seat, label: '房屋稅籍編號', now, value: x.taxNo, state: now ? 'diff' : 'fill', on: !now, set: () => { (p.deedDraft = p.deedDraft || {}).taxNo = x.taxNo; } }); }
          if (!p.transcriptBuilding && (x.floorAreas.length || x.landRefs.length)) items.push({ id: ++id, group: seat, label: '公契建物明細（分層、附屬、基地）', now: '', value: [x.floorAreas.map(f => f.label + ' ' + f.area).join('、'), x.accessories.map(f => f.label + ' ' + f.area).join('、'), x.landRefs.map(f => f.number).join('、') + ' 地號'].filter(Boolean).join('；'), state: 'fill', on: true, set: () => { p.transcriptBuilding = { sourceProperty: { kind: p.kind, city: p.city, district: p.district, section: p.section, subSection: p.subSection, number: p.number }, floorAreas: x.floorAreas.map(f => ({ ...f })), accessories: x.accessories.map(f => ({ ...f })), landRefs: x.landRefs.map(f => ({ ...f, section: p.section, subSection: p.subSection })), ...(x.structure ? { structure: x.structure } : {}) }; } }); } }
      else if (!hit.length) items.push({ id: ++id, group: seat, label: '本案沒有這筆標的：新增', now: '', value: `面積 ${x.area || x.mainArea || '—'}，權利範圍 ${x.transferShare || '—'}`, state: 'add', on: false, set: () => { const { floorAreas, accessories, landRefs, structure, taxNo, previousDate, previousUnitValue, ...rest } = x; void accessories; const p = { ...rest }; if (x.kind === '土地' && (previousDate || previousUnitValue)) p.landDraft = { previousDate, previousUnitValue }; if (taxNo) p.deedDraft = { taxNo }; if (floorAreas && floorAreas.length) p.transcriptBuilding = { sourceProperty: { kind: p.kind, city: p.city, district: p.district, section: p.section, subSection: p.subSection, number: p.number }, floorAreas, accessories: x.accessories, landRefs, ...(structure ? { structure } : {}) }; w.v50Props.push(p); } });
    });
    return items;
  }
  function apply(items) { let n = 0; items.filter(x => x.on && x.set && x.state !== 'stop').forEach(x => { x.set(); n++; }); return n; }
  // 併入「辦過的客戶」索引，讓當事人欄出現帶入提示
  function extend(idx, cases) {
    (cases || []).forEach(c => [...c.sellers, ...c.buyers].forEach(p => { if (!p.ledgerId && !p.ledgerHome) return; const rec = { name: p.name, ledgerId: p.ledgerId, ledgerBirth: p.ledgerBirth, ledgerHome: p.ledgerHome, phone: p.phone, email: '', taxMailAddress: p.taxMailAddress, no: '顧代書' + (c.date ? ' ' + F.roc(c.date) : ''), when: '' }; if (p.ledgerId && !idx.byId.has(p.ledgerId)) idx.byId.set(p.ledgerId, rec); const l = idx.byName.get(p.name) || []; if (!l.some(x => x.ledgerId === rec.ledgerId && x.ledgerHome === rec.ledgerHome)) l.push(rec); idx.byName.set(p.name, l); }));
    return idx;
  }
  const api = { FILES, parseDbf, load, match, plan, apply, extend, pk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HGKcku = api;
})(typeof window !== 'undefined' ? window : globalThis);
