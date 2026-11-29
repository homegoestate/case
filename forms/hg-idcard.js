/* 作業台 D24（Claude 2026-11-29）：身分證正反面、印鑑證明影本的文字整理（規則，不含畫面與辨識模型）。
   輸入是辨識出的文字方框 [{text,x,y,w,h,score}]；輸出姓名、統一編號、出生、住址與印鑑證明核發日。
   只整理讀到的字，檢查碼不符、可信度低、多人並列時標示待核對；不補猜、不存影像。 */
(function (root) {
  'use strict';
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const flat = v => S(v).normalize('NFKC').replace(/[\s·•‧．.]+/g, '').replace(/台(?=[北中南東灣])/g, '臺');
  const cx = b => b.x + b.w / 2, cy = b => b.y + b.h / 2, right = b => b.x + b.w;

  /* 統一編號檢查碼：身分證、新式居留證（第 2 碼 8、9） */
  const LETTER = 'ABCDEFGHJKLMNPQRSTUVXYWZIO';
  function idOk(id) {
    const s = S(id).toUpperCase(); if (!/^[A-Z][1289]\d{8}$/.test(s)) return false;
    const n = LETTER.indexOf(s[0]) + 10, d = [Math.floor(n / 10), n % 10, ...s.slice(1).split('').map(Number)], w = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
    return d.reduce((t, v, i) => t + v * w[i], 0) % 10 === 0;
  }
  // 常見的數字誤認（O→0、I→1…）只有改完檢查碼相符才採用，並標示曾校正
  const FIX = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', Z: '2', S: '5', B: '8', G: '6' };
  function findIds(text) {
    const t = S(text).normalize('NFKC').replace(/[\s\-_.]+/g, '').toUpperCase(), out = []; let m;
    const strict = /[A-Z][1289]\d{8}/g; while ((m = strict.exec(t))) out.push({ id: m[0], ok: idOk(m[0]), fixed: false });
    if (out.some(x => x.ok)) return out;
    const loose = /[A-Z0-9][A-Z0-9|]{9}/g; let k = 0;
    while (k < t.length - 9) { loose.lastIndex = k; const g = loose.exec(t); if (!g) break; k = g.index + 1; const head = g[0][0], body = g[0].slice(1).split('').map(c => FIX[c] || c).join(''), heads = /[A-Z]/.test(head) ? [head] : ({ 0: ['O', 'D', 'Q'], 1: ['I'], 2: ['Z'], 5: ['S'], 8: ['B'], 6: ['G'] }[head] || []); const hit = heads.map(h => h + body).find(idOk); if (hit && /^[A-Z][1289]\d{8}$/.test(hit)) { out.length = 0; out.push({ id: hit, ok: true, fixed: hit !== g[0] }); break; } }
    return out;
  }
  /* 日期：民國 75 年 1 月 1 日、75.01.01（有民國或年月日字樣才算） */
  const pad = n => String(n).padStart(2, '0');
  function findDate(text) {
    const t = flat(text).replace(/[OＯ]/g, '0'), g = t.match(/(?:民國|民国|國)?前?(\d{1,3})年(\d{1,2})月(\d{1,2})日/); if (!g) return null;
    const y = +g[1] + 1911, m = +g[2], d = +g[3], x = new Date(y, m - 1, d); if (/國前|前\d/.test(t) || x.getMonth() !== m - 1 || x.getDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  const ISSUE = /發證|換發|補發|初發|核發|列印|申請日期/;
  const ANY = /姓名|出生|年月日|性別|發證|統一編號|身分證|住址|戶籍地|住所|配偶|役別|父|母|空白|印鑑|中華民國|國民身分證/;
  const CITY = /^(?:臺灣省|福建省)?(?:臺北|新北|桃園|臺中|臺南|高雄|基隆|新竹|嘉義|苗栗|彰化|南投|雲林|屏東|宜蘭|花蓮|臺東|澎湖|金門|連江)[市縣]/;
  const ADDR = /[鄉鎮市區村里鄰路街道段巷弄號樓]/;

  const sameRow = (a, b) => Math.abs(cy(a) - cy(b)) < Math.max(a.h, b.h) * .6;
  // 標籤右側同一列、間隔不太大的方框
  function rightOf(label, boxes, gapK) {
    const row = boxes.filter(b => b !== label && b.x > label.x + label.w * .5 && sameRow(label, b)).sort((a, b) => a.x - b.x), out = []; let end = right(label), h = label.h;
    for (const b of row) { if (b.x - end > Math.max(h, b.h) * gapK) break; out.push(b); end = right(b); h = Math.max(h, b.h); }
    return out;
  }
  const dist = (a, b) => Math.hypot(cx(a) - cx(b), (cy(a) - cy(b)) * 1.2);
  const score = list => list.length ? Math.min(...list.map(b => b.score === undefined ? 1 : b.score)) : 0;
  const area = list => { const x = Math.min(...list.map(b => b.x)), y = Math.min(...list.map(b => b.y)); return { x, y, w: Math.max(...list.map(right)) - x, h: Math.max(...list.map(b => b.y + b.h)) - y }; };
  const field = (value, list, extra) => ({ value, score: score(list), box: area(list), page: list[0].page, ...(extra || {}) });

  const cleanName = t => flat(t).replace(/^姓名[:：]?/, '').replace(/[^一-鿿㐀-䶿A-Za-z．·]/g, '').replace(/(性別|出生|統一|發證|男|女)$/, '');
  function names(boxes) {
    const out = [];
    boxes.forEach(b => {
      const t = flat(b.text), i = t.indexOf('姓名'); if (i < 0) return;
      const own = cleanName(t.slice(i + 2)); if (own.length >= 2) { out.push(field(own, [b])); return; }
      const r = rightOf(b, boxes, 4).filter(x => !ANY.test(flat(x.text))), v = cleanName(own + r.map(x => x.text).join('')); if (v.length >= 2 && r.length) out.push(field(v, [b, ...r]));
      else if (!r.length || v.length < 2) { const below = boxes.filter(x => x !== b && x.y > b.y && x.y - (b.y + b.h) < b.h * 1.5 && Math.abs(cx(x) - cx(b)) < b.w * 2 && !ANY.test(flat(x.text)) && /^[一-鿿㐀-䶿．·]{2,12}$/.test(flat(x.text))).sort((p, q) => p.y - q.y)[0]; if (below) out.push(field(cleanName(below.text), [b, below], { weak: true })); }
    });
    return out;
  }
  function births(boxes) {
    const out = [];
    boxes.forEach(b => {
      let list = [b], d = findDate(b.text);
      if (!d && /民國|^\d{1,3}年/.test(flat(b.text))) { const r = rightOf(b, boxes, 2); for (let i = 1; i <= r.length && !d; i++) { list = [b, ...r.slice(0, i)]; d = findDate(list.map(x => x.text).join('')); } }
      if (!d) return; const row = boxes.filter(x => sameRow(x, b) && Math.abs(cx(x) - cx(b)) < b.w * 2.2).map(x => flat(x.text)).join('');
      const own = list.map(x => flat(x.text)).join(''), issue = ISSUE.test(own) || (ISSUE.test(row) && !/出生/.test(own));
      if (!out.some(o => Math.abs(o.box.y - area(list).y) < 4 && Math.abs(o.box.x - area(list).x) < 4)) out.push(field(d, list, { issue, born: /出生/.test(own) || /出生/.test(row) }));
    });
    return out;
  }
  function addresses(boxes) {
    const out = [], used = new Set();
    const finish = (start, list, text) => {
      let last = list[list.length - 1], t = text, rows = 0;
      for (;;) {
        const base = area(list), next = boxes.filter(b => !list.includes(b) && b.y > cy(last) && b.y - (last.y + last.h) < last.h * 1.3 && b.x < right({ x: base.x, w: base.w }) && right(b) > base.x - last.h && !/^\d{6,}$/.test(flat(b.text)) && !findIds(b.text).length).sort((a, b) => a.y - b.y || a.x - b.x);
        if (!next.length || rows >= 3) break; const n0 = next[0], rowBoxes = next.filter(b => sameRow(b, n0)), s = rowBoxes.map(b => flat(b.text)).join('');
        if (!ADDR.test(s) || /^(父|母|配偶|役別|出生地|姓名|住址|統一|發證|中華)/.test(s) || findDate(s)) break;
        list = [...list, ...rowBoxes]; t += s; last = rowBoxes[rowBoxes.length - 1]; rows++;
        if (/[號樓]$|之\d+$/.test(t) && !/^\d|之/.test(s) && rows >= 2) break;
      }
      t = t.replace(/^[:：]/, '').replace(/^(臺灣省|福建省)/, ''); const end = Math.max(t.lastIndexOf('號'), t.lastIndexOf('樓'), t.search(/(號|樓)之\d+[^\d]*$/)); const tail = t.match(/^(.*(?:號|樓|室)(?:之\d+)?)/); const v = tail ? tail[1] : t; void end;
      if (v.length >= 6 && ADDR.test(v)) { list.forEach(b => used.add(b)); out.push(field(v, list, { weak: !/[號]/.test(v) || !CITY.test(v) })); }
    };
    boxes.forEach(b => {
      const t = flat(b.text), m = t.match(/(?:住址|戶籍地址|戶籍地|住所)[:：]?(.*)$/); if (!m || /出生地/.test(t)) return;
      const r = rightOf(b, boxes, 3.5).filter(x => !/^(父|母|配偶|役別|統一編號)/.test(flat(x.text))); const text = m[1] + r.map(x => flat(x.text)).join('');
      if (text) finish(b, [b, ...r], text); else { const below = boxes.filter(x => x.y > b.y && x.y - (b.y + b.h) < b.h * 1.5 && CITY.test(flat(x.text)))[0]; if (below) finish(below, [below], flat(below.text)); }
    });
    boxes.forEach(b => { if (used.has(b)) return; const t = flat(b.text); if (!CITY.test(t) || !ADDR.test(t.slice(3)) || t.length < 6) return; const row = boxes.filter(x => sameRow(x, b) && right(x) < b.x + 2 && b.x - right(x) < b.h * 4).map(x => flat(x.text)).join(''); if (/出生地|籍貫|公所|事務所|機關/.test(row + t)) return; finish(b, [b, ...rightOf(b, boxes, 1.5)], t + rightOf(b, boxes, 1.5).map(x => flat(x.text)).join('')); });
    return out;
  }

  /* pages：[{ page, boxes }]；known：本案當事人姓名（輔助辨認姓名，不會自動改字） */
  function parse(pages, known, villages) {
    const V = villages || root.HGVillages;
    known = (known || []).map(flat).filter(x => x.length >= 2);
    const people = [], loose = [], warnings = []; let seal = null;
    pages.forEach(p => {
      const boxes = p.boxes.filter(b => S(b.text)).map(b => ({ ...b, page: p.page })), text = boxes.map(b => flat(b.text)).join('|');
      const ids = []; boxes.forEach(b => findIds(b.text).forEach(x => { if (!ids.some(i => i.value === x.id && i.page === p.page)) ids.push(field(x.id, [b], { ok: x.ok, fixed: x.fixed })); }));
      const ns = names(boxes), ds = births(boxes), as = addresses(boxes);
      // 標籤沒讀到時：畫面上剛好有本案當事人的姓名
      known.forEach(k => { if (!ns.some(n => n.value === k)) { const b = boxes.find(x => flat(x.text) === k); if (b && !ns.some(n => dist(n.box, b) < b.h * 2)) ns.push(field(k, [b], { weak: true })); } });
      if (/印鑑證明/.test(text)) { const all = ds.filter(d => !d.born).sort((a, b) => a.value < b.value ? 1 : -1)[0]; if (all) seal = { ...all }; else warnings.push(`第 ${p.page} 頁是印鑑證明，但沒有讀到核發日期。`); }
      const multi = ids.length > 1;
      const bornOf = list => { const c = list.filter(d => !d.issue); return (c.length ? c : list.length === 1 && list[0].born ? list : []).sort((a, b) => (b.born - a.born) || (a.value < b.value ? -1 : 1))[0] || null; };
      if (!ids.length) { const n = ns[0], d = bornOf(ds), a = as[0]; if (n || a) loose.push({ name: n || null, birth: d, address: a || null, page: p.page }); return; }
      const order = (a, b) => Math.abs(a.box.y - b.box.y) < Math.max(a.box.h, b.box.h) * 2 ? a.box.x - b.box.x : a.box.y - b.box.y; ids.sort(order);
      const near = (list, id) => list.slice().sort((a, b) => dist(a.box, id.box) - dist(b.box, id.box));
      const owner = item => ids.slice().sort((a, b) => dist(a.box, item.box) - dist(b.box, item.box))[0];
      const sortedA = as.slice().sort(order);
      ids.forEach((id, i) => {
        const myN = multi ? near(ns.filter(n => owner(n) === id), id)[0] : near(ns, id)[0], myD = bornOf(multi ? ds.filter(d => owner(d) === id) : ds);
        const myA = !multi ? as[0] : sortedA.length === ids.length ? sortedA[i] : near(as.filter(a => owner(a) === id), id)[0];
        people.push({ id, name: myN || null, birth: myD || null, address: myA || null, page: p.page, multi });
      });
    });
    // 同一人的正反面分在不同頁：只有一位缺住址、也只有一張沒有證號的頁面時才合併
    const lack = people.filter(x => !x.address), back = loose.filter(x => x.address && !x.name);
    if (lack.length === 1 && back.length === 1) { lack[0].address = { ...back[0].address, weak: true }; loose.splice(loose.indexOf(back[0]), 1); }
    const merged = []; people.forEach(x => { const o = merged.find(m => m.id.value === x.id.value); if (!o) merged.push(x); else ['name', 'birth', 'address'].forEach(k => { if (!o[k] && x[k]) o[k] = x[k]; }); });
    // 官方行政區、村里清單把關：只差一字且唯一時改正並標示，其餘說明
    [...merged, ...loose].forEach(x => { if (!x.address || !V) return; const r = V.check(x.address.value); x.address = { ...x.address, value: r.fixed.length ? r.value : x.address.value, weak: x.address.weak || !!(r.fixed.length || r.issues.length), note: [...r.fixed.map(([a, b]) => `「${a}」已改為「${b}」，請對照`), ...r.issues].join('；') }; });
    merged.forEach(x => { x.review = [!x.id.ok && '統一編號檢查碼不符', x.id.fixed && '統一編號曾校正易混字', !x.name && '沒有讀到姓名', x.name && (x.name.weak || x.name.score < .85) && '姓名請核對', !x.birth && '沒有讀到出生日期', x.birth && x.birth.score < .85 && '出生日期請核對', !x.address && '沒有讀到住址', x.address && (x.address.note || ((x.address.weak || x.address.score < .8) && '住址請核對')), x.multi && '同一頁有多人，請確認各欄是同一個人'].filter(Boolean); });
    loose.forEach(x => { x.review = ['這一頁沒有統一編號，請指定是哪一位', x.address && x.address.note].filter(Boolean); });
    return { people: merged, loose, seal, warnings };
  }
  /* 對應本案當事人：證號相同 → 姓名相同 → 姓名只差一字（請核對） */
  const diff1 = (a, b) => a.length === b.length && a.length >= 2 && [...a].filter((c, i) => c !== b[i]).length === 1;
  function match(found, parties) {
    const id = found.id ? found.id.value : '', n = found.name ? found.name.value : '', list = (parties || []).filter(p => p.person && p.person.role !== '代理人');
    let i = id ? list.findIndex(p => S(p.person.ledgerId).toUpperCase() === id) : -1; if (i >= 0) return { row: list[i], why: '統一編號相同' };
    const same = list.filter(p => n && flat(p.person.name) === n); if (same.length === 1) return S(same[0].person.ledgerId) && id && S(same[0].person.ledgerId).toUpperCase() !== id ? { row: same[0], why: '姓名相同，但統一編號不同', bad: true } : { row: same[0], why: '姓名相同' };
    const close = list.filter(p => n && diff1(flat(p.person.name), n)); if (close.length === 1) return { row: close[0], why: `姓名只差一字（本案為「${S(close[0].person.name)}」）`, weak: true };
    return { row: null, why: same.length > 1 ? '本案有同名當事人，請指定' : '本案沒有這個姓名，請指定' };
  }
  const KEYS = [['name', 'name', '姓名'], ['id', 'ledgerId', '統一編號'], ['birth', 'ledgerBirth', '出生日期'], ['address', 'ledgerHome', '住所']];
  // 逐欄比較：空白可帶入、相同、不同
  function compare(found, person) { return KEYS.filter(([k]) => found[k]).map(([k, key, label]) => { const now = S(person && person[key]), v = found[k].value, same = key === 'ledgerHome' || key === 'name' ? flat(now) === flat(v) : now.toUpperCase() === v.toUpperCase(); return { k, key, label, value: v, now, state: !now ? 'fill' : same ? 'same' : 'diff', score: found[k].score, ok: k === 'id' ? !!found[k].ok : true, weak: !!found[k].weak || !!found[k].fixed }; }); }

  const api = { idOk, findIds, findDate, parse, match, compare, names, births, addresses, flat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HGIdCard = api;
})(typeof window !== 'undefined' ? window : globalThis);
