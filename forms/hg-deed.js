/* 背表 D35（Claude 2026-12-24，楊總核准）：在背表用印那一步填公契立約日。
   日期只存一份，就是作業台的 v50Reg.contractDate；背表其他情況一律不動作業台欄位。
   放行條件：同仁在背表親手改了這個日期、雲端原值沒有被別人改過、作業台其他欄位一字不差。
   整項停用：拿掉 index.html 載入本檔的那一行即可，已填的日期會留著。本檔只有計算，不連網、不寫瀏覽器儲存。 */
(function (root) {
  'use strict';
  const F = root.HGFlow || (typeof require === 'function' ? require('./hg-flow.js') : null);
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // 案件快照裡的公契立約日。raw＝雲端原字；value＝輸入框用的日期；locked＝登記資料格式異常，不讓背表改
  const read = form => {
    const reg = form && form.v50Reg; if (reg !== undefined && reg !== null && !obj(reg)) return { raw: '', value: '', locked: true };
    const raw = S(reg && reg.contractDate), d = raw ? F.toDate(raw) || F.toDate(F.parseDate ? F.parseDate(raw) : '') : null;
    return { raw, value: d ? F.isoOf(d) : '', locked: false };
  };
  // 哪些案型要問：繼承、抵押權、信託、複丈等沒有買賣或贈與公契，不出現；還沒選案型的照常出現
  const asks = form => { const t = S(form && form.v50Reg && form.v50Reg.type) || S(form && form.ledgerService); return !t || (!/繼承|信託/.test(t) && /買賣|贈與|交換|共有物分割|整批移轉/.test(t)); };
  // 存檔前核對：回傳空字串＝可以存
  const issue = (value, today) => {
    const v = S(value); if (!v) return ''; const d = F.toDate(v), t = day(today || new Date());
    if (!d || d.getFullYear() < 1990) return '公契立約日的年份不對，請用西元年（例如 2026）。';
    return F.dayDiff(t, d) > 366 ? '公契立約日超過一年以後，請核對年份。' : '';
  };
  // 期限與作業台「跑機關」同一算法：起算日算第 1 天的保守算法
  const due = value => { const d = F.toDate(value); return d ? { tax: F.isoOf(F.addDays(d, 29)), land: F.isoOf(F.addDays(F.addMonths(d, 1), -1)) } : null; };
  const hint = (st, form, today) => {
    const t = day(today || new Date()), v = S(st.value), seal = F.toDate(form && form.sealDate), sign = F.toDate(form && form.contractDate);
    if (st.locked) return { tone: 'warn', text: '作業台的登記資料格式異常，請到作業台核對後再填。' };
    if (v) {
      const bad = issue(v, t); if (bad) return { tone: 'warn', text: bad };
      const x = due(v), d = F.toDate(v), notes = [];
      if (sign && d < sign) notes.push('比簽約日早，請核對公契');
      if (d > t) notes.push('日期還沒到，用印後請再核對');
      return { tone: notes.length ? 'warn' : 'ok', text: `報稅最晚 ${F.roc(x.tax)}，送件最晚 ${F.roc(x.land)}。${notes.length ? notes.join('；') + '。' : '作業台會直接沿用。'}` };
    }
    if (S(st.raw)) return { tone: 'warn', text: '作業台原本填的內容看不出日期，請核對公契後重填。' };
    if (seal && seal > t) return { tone: '', text: '用印當天填公契上的日期，報稅、送件期限從這天算起。' };
    return { tone: seal ? 'warn' : '', text: (seal ? '用印日已到，' : '') + '請填公契上的日期，報稅、送件期限從這天算起。' };
  };
  // 「同用印日」：只在用印日已到、還沒填時出現
  const same = (st, form, today) => { const d = F.toDate(form && form.sealDate); return !st.locked && !S(st.value) && !!d && d <= day(today || new Date()) ? F.isoOf(d) : ''; };

  // 寫進表單（只動這一個欄位）
  const write = (form, value) => { if (!obj(form)) return false; const reg = form.v50Reg; if (reg !== undefined && reg !== null && !obj(reg)) return false; if (!S(value) && !obj(reg)) return true; form.v50Reg = { ...(reg || {}), contractDate: S(value) }; return true; };
  // 記下「從什麼改成什麼」；同一案連改兩次，起點仍是雲端那份
  const note = (edits, id, from, to) => { const old = edits.get(id); edits.set(id, { from: old ? old.from : S(from), to: S(to) }); };
  // 存檔確認後：雲端已是我的日期就結案；存檔途中又改過，起點換成剛存上去的那份。
  // doneOnly＝只是取回最新資料：不換起點，否則會蓋掉作業台剛改的日期。
  const settle = (edits, rows, doneOnly) => { const by = new Map((rows || []).filter(r => r && r._caseId).map(r => [r._caseId, r])); for (const [id, e] of [...edits]) { const r = by.get(id); if (!r) continue; let sent = ''; try { sent = read(JSON.parse(r._form_json || '{}')).raw; } catch (x) { continue; } if (sent === e.to) edits.delete(id); else if (!doneOnly) edits.set(id, { from: sent, to: e.to }); } };
  // 同步前比對用：符合放行條件時，把這一個日期還原成雲端原樣再比，其他任何差異照樣擋下
  const back = (prior, next, edit) => {
    if (!edit || !obj(next) || !obj(next.v50Reg) || read(prior).locked || read(prior).raw !== edit.from || S(next.v50Reg.contractDate) !== edit.to) return next;
    const reg = { ...next.v50Reg }, was = prior && prior.v50Reg, out = { ...next, v50Reg: reg };
    if (obj(was) && own(was, 'contractDate')) reg.contractDate = was.contractDate; else delete reg.contractDate;
    if (!obj(was) && !Object.keys(reg).length) { if (prior && own(prior, 'v50Reg')) out.v50Reg = was; else delete out.v50Reg; }
    return out;
  };
  // 衝突時選「用我的」：雲端公契日沒被改過才帶上我的，否則以作業台為準
  const carry = (row, cloudRow, edit) => {
    if (!edit) return true; try { const f = JSON.parse(row._form_json || '{}'); if (read(JSON.parse(cloudRow._form_json || '{}')).raw !== edit.from || !write(f, edit.to)) return false; row._form_json = JSON.stringify(f); return true; } catch (e) { return false; }
  };
  const audit = (from, to) => `公契立約日：${F.roc(from) || S(from) || '未填'} → ${F.roc(to) || '清空'}`;

  const api = { read, asks, issue, due, hint, same, write, note, settle, back, carry, audit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HGDeed = api;
})(typeof window !== 'undefined' ? window : globalThis);
