/* 背表 D36、D37（Claude 2026-12-25，楊總核准）：補日期清單。把缺用印日、公契立約日的進行中案件列在一起，一次補完。
   用印日寫在背表原本的 sealDate；公契立約日寫在作業台原本的 v50Reg.contractDate（規則沿用 hg-deed.js）。
   只補、可改，不能在這裡清空。整項停用：拿掉 index.html 載入本檔的那一行即可，已填的日期會留著。
   本檔不連網、不寫瀏覽器儲存；讀雲端與存檔都由背表原本的流程負責。
   D37：依約定完稅、尾款日排先後；可只打月日；存好的留在原位可再改；期限已過會提醒。 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const F = node ? require('./hg-flow.js') : root.HGFlow, D = node ? require('./hg-deed.js') : root.HGDeed;
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const OLD = 120;                                                     // 簽約超過幾天、還沒填用印日，又沒有未到的約定日，就先請同仁確認是否已辦完
  const NEW = 14;                                                      // 剛簽約幾天內、約定日也還早，本來就還沒用印：先收起來，不算要補
  const KEYS = ['now', 'todo', 'fresh', 'old', 'wait'];
  const iso = text => { const p = S(text) ? F.parseDate(S(text)) : ''; return p ? S(p) : ''; };
  const roc = v => F.roc(v) || '';
  const closed = c => !!(S(c['結案時間']) || c._archived);
  // 只打月日（1222、12/22）：年份依簽約日帶，取簽約前 60 天起算一年內的那一天；沒有簽約日就不猜
  const short = (text, sign) => {
    const g = S(text).normalize('NFKC').replace(/\s+/g, '').match(/^(?:(\d{1,2})[\/.\-月](\d{1,2})日?|(\d{2})(\d{2}))$/), from = g && F.toDate(sign) ? F.addDays(F.toDate(sign), -60) : null; if (!from) return '';
    const p = n => String(n).padStart(2, '0'), m = +(g[1] || g[3]), d = +(g[2] || g[4]);
    for (const y of [from.getFullYear(), from.getFullYear() + 1]) { const v = `${y}-${p(m)}-${p(d)}`, at = F.toDate(v); if (at && at >= from && F.dayDiff(from, at) < 366) return v; } return '';
  };
  const read = (text, sign) => iso(text) || short(text, sign);
  // 期限文字：快到或已過要講出來
  const dueText = (due, today) => {
    const t = day(today || new Date()), n = F.dayDiff(t, F.toDate(due.tax)), part = (name, v) => { const k = F.dayDiff(t, F.toDate(v)); return `${name}最晚 ${roc(v)}${k < 0 ? `，已過 ${-k} 天` : k === 0 ? '，就是今天' : k <= 7 ? `，剩 ${k} 天` : ''}`; };
    return { text: `${part('報稅', due.tax)}；${part('送件', due.land)}。${n < 0 ? '已經申報的沒關係，還沒申報請先處理。' : ''}`, warn: n <= 7 };
  };

  const build = (cases, today) => {
    const t = day(today || new Date()), out = { now: [], todo: [], fresh: [], old: [], wait: [], fix: [], done: [], skip: 0 }, seen = new Map();
    const rows = Array.isArray(cases) ? cases : []; rows.forEach(c => { if (c && c._caseId) seen.set(c._caseId, (seen.get(c._caseId) || 0) + 1); });
    rows.forEach((c, idx) => {
      if (!c || closed(c)) return;
      const x = { id: S(c._caseId), idx, no: S(c['編號']), name: S(c['案名']) || S(c['地址']) || '未命名案件', addr: S(c['案名']) ? S(c['地址']) : '', staff: S(c['承辦']).split('、').map(S).filter(Boolean), sign: iso(c['簽約日']), seal: '', sealRaw: '', deed: '', deedRaw: '', marks: [], mile: '', tip: '', why: '', k: '' };
      const go = k => { x.k = k; out[k].push(x); }, fix = why => { x.why = why; go('fix'); };
      if (!c._form_json) return fix('舊格式，打開後存檔一次，就會列進來');
      if (!x.id) return fix('還沒有識別碼，打開後存檔一次，就會列進來');
      if (seen.get(x.id) > 1) return fix('案件識別碼重複，請先核對是不是同一件');
      let f; try { f = JSON.parse(c._form_json); } catch (e) { f = null; } if (!f || typeof f !== 'object' || Array.isArray(f)) return fix('案件內容讀不出來，請打開核對');
      const reg = D.read(f); if (reg.locked) return fix('作業台的登記資料格式異常，請到作業台核對');
      if (!D.asks(f)) { out.skip++; return; }
      x.sign = iso(f.contractDate) || x.sign; x.sealRaw = S(f.sealDate); x.seal = iso(f.sealDate); x.deedRaw = reg.raw; x.deed = reg.value;
      // 用印一定在約定完稅、尾款、交屋之前：最早的那一天就是這件的急迫程度
      x.marks = [['完稅', iso(f.taxDate)], ['尾款', iso(f.closingDate)], ['交屋', iso(f.handoverDate)]].filter(m => m[1]); const first = x.marks.slice().sort((a, b) => a[1].localeCompare(b[1]))[0]; x.mile = first ? first[1] : '';
      if (x.seal && x.deed) return go('done');
      if (x.seal) { const n = F.dayDiff(F.toDate(x.seal), t); if (n < 0) return go('wait'); if (n >= 30) x.tip = `用印已過 ${n} 天，報稅期限可能已過。請先補這一件，並確認有沒有申報。`; else if (n >= 20) x.tip = `用印已過 ${n} 天，快到報稅期限，請先補這一件。`; return go('now'); }
      const left = x.mile ? F.dayDiff(t, F.toDate(x.mile)) : null, ahead = x.marks.some(m => F.toDate(m[1]) >= t), soon = left !== null && left <= 14, age = x.sign ? F.dayDiff(F.toDate(x.sign), t) : null;
      if (left !== null && left < 0) x.tip = `約定${first[0]}日 ${roc(x.mile)} 已過 ${-left} 天，應該用過印了。已經辦完的不用補，請到案件總庫按「結案」。`; else if (soon) x.tip = `約定${first[0]}日 ${roc(x.mile)}，${left ? '剩 ' + left + ' 天' : '就是今天'}，請先確認用印日。`; else if (age > 30 && (age <= OLD || ahead)) x.tip = `簽約已過 ${age} 天，請確認是不是已經用過印。`;
      if (!soon) x.mile = ''; // 約定日還早的，照簽約先後排
      go(age !== null && age > OLD && !ahead ? 'old' : age !== null && age <= NEW && !soon ? 'fresh' : 'todo');
    });
    const by = (...ks) => (a, b) => { for (const k of ks) { const n = (a[k] || '9999').localeCompare(b[k] || '9999'); if (n) return n; } return a.idx - b.idx; };
    out.now.sort(by('seal')); out.todo.sort(by('mile', 'sign')); out.fresh.sort(by('sign')); out.old.sort(by('sign')); out.wait.sort(by('seal')); return out;
  };
  const count = (cases, today) => { const b = build(cases, today); return b.now.length + b.todo.length; };

  // 一列填的內容 → 要存什麼、哪裡要改、期限是哪天
  const check = (x, seal, deed, today) => {
    const t = day(today || new Date()), errors = [], warns = [], out = { seal: read(seal, x.sign), deed: read(deed, x.sign), errors, warns, changes: {}, changed: false, due: null, same: '' };
    const one = (label, text, value, was) => {
      if (!S(text)) { if (was) errors.push(`${label}不能在這裡清空，請打開案件處理`); return false; }
      if (!value) { errors.push(!x.sign && /^\d{4}$|^\d{1,2}[\/.\-]\d{1,2}$/.test(S(text)) ? `這一案沒有簽約日，${label}請連年份一起打，例如 1151222` : `${label}看不出日期，請打 1222 或 1151222`); return false; }
      const d = F.toDate(value); if (d.getFullYear() < 1990 || F.dayDiff(t, d) > 366) { errors.push(`${label}的年份請再核對`); return false; }
      if (x.sign && value < x.sign) warns.push(`${label}比簽約日早，請核對`); return value !== was;
    };
    if (one('用印日', seal, out.seal, x.seal)) { out.changes.seal = { from: x.sealRaw, to: out.seal }; const late = (x.marks || []).find(m => m[1] < out.seal); if (late) warns.push(`用印日比約定${late[0]}日 ${roc(late[1])} 晚，請核對`); if (F.dayDiff(t, F.toDate(out.seal)) > 120) warns.push('用印日在四個月以後，請核對年份'); if (F.dayDiff(F.toDate(out.seal), t) > 180) warns.push('用印日在半年以前，請核對年份'); }
    if (one('公契立約日', deed, out.deed, x.deed)) { out.changes.deed = { from: x.deedRaw, to: out.deed }; if (F.toDate(out.deed) > t) warns.push('公契立約日還沒到，用印後請再核對'); }
    out.changed = !!(out.changes.seal || out.changes.deed); if (!errors.length && out.deed) out.due = D.due(out.deed);
    if (!S(deed) && out.seal && F.toDate(out.seal) <= t && F.toDate(out.seal).getFullYear() >= 1990) out.same = out.seal; return out;
  };

  // 套到最新的雲端資料：原值被別人改過就不寫；只動這兩個日期，其他一字不動
  const apply = (row, changes) => {
    let f; try { f = JSON.parse(row._form_json); } catch (e) { return { error: '案件內容讀不出來，請打開核對' }; } if (!f || typeof f !== 'object') return { error: '案件內容讀不出來，請打開核對' };
    const note = [], { seal, deed } = changes || {};
    if (seal) { if (S(f.sealDate) !== seal.from) return { error: `用印日剛被同仁改成 ${roc(iso(f.sealDate)) || '空白'}，請核對` }; if (iso(seal.to) !== seal.to) return { error: '用印日看不出日期' }; note.push(`用印日：${roc(iso(seal.from)) || seal.from || '未填'} → ${roc(seal.to)}`); f.sealDate = seal.to; }
    if (deed) { const now = D.read(f); if (now.locked) return { error: '作業台的登記資料格式異常' }; if (now.raw !== deed.from) return { error: `公契立約日剛被同仁改成 ${roc(now.value) || '空白'}，請核對` }; if (!deed.to || D.issue(deed.to)) return { error: '公契立約日的年份請再核對' }; note.push(D.audit(deed.from, deed.to)); D.write(f, deed.to); }
    return note.length ? { json: JSON.stringify(f), note: note.join('；') } : { error: '沒有要存的日期' };
  };

  const api = { OLD, NEW, build, count, check, apply, iso, short, dueText, roc };
  if (node) { module.exports = api; return; }
  root.HGDates = api;

  const css = `
.hd{width:min(1080px,calc(100vw - 24px));max-width:none;height:min(900px,calc(100dvh - 24px));max-height:none;margin:auto;padding:0;border:0;border-radius:14px;background:#f1f5f7;color:#19354b;box-shadow:0 24px 70px #10283b55;overflow:hidden;font-size:15px}
.hd[open]{display:flex;flex-direction:column}.hd::backdrop{background:#12293caa}
.hd-top{display:flex;gap:14px;align-items:flex-start;justify-content:space-between;padding:16px 20px 12px;background:#fff;border-bottom:1px solid #d9e3e9}
.hd-top h2{margin:0;font-size:19px;font-weight:800}.hd-top p{margin:4px 0 0;font-size:14px;line-height:1.6;color:#53697b}
.hd button{font:inherit;cursor:pointer}.hd button:disabled{opacity:.55;cursor:default}
.hd-x{flex:none;border:1px solid #cfdbe2;background:#fff;border-radius:8px;min-height:40px;padding:6px 14px;font-weight:700;color:#294558}
.hd-bar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:10px 20px;background:#fff;border-bottom:1px solid #d9e3e9}
.hd-bar select,.hd-bar input{border:1px solid #c3d0d9;border-radius:8px;min-height:40px;padding:6px 10px;font-size:16px;background:#fff;color:inherit;min-width:0}.hd-bar input{flex:1 1 180px;max-width:300px}.hd-bar span{font-size:14px;color:#53697b}
.hd-main{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px 20px 20px}
.hd-sec{margin-bottom:16px}.hd-sec h3{margin:0;font-size:16px;font-weight:800;display:flex;gap:8px;align-items:center}.hd-sec h3 b{font-size:14px;color:#086f67}.hd-sec>p{margin:3px 0 8px;font-size:14px;line-height:1.6;color:#53697b}
.hd-fold{width:100%;text-align:left;border:1px solid #cfdbe2;background:#fff;border-radius:10px;padding:11px 14px;display:flex;justify-content:space-between;gap:10px;font-weight:700;color:#294558;margin-bottom:8px}.hd-fold span:last-child{flex:none}.hd-fold i{font-style:normal;white-space:nowrap}
.hd-row{display:grid;grid-template-columns:minmax(0,1fr) 150px 150px 132px;gap:4px 12px;align-items:end;background:#fff;border:1px solid #d9e3e9;border-radius:10px;padding:11px 14px;margin-bottom:8px;scroll-margin:12px}
.hd-row[data-state=edit]{border-color:#0b7f76;box-shadow:inset 3px 0 #0b7f76}.hd-row[data-state=bad]{border-color:#b3402f;box-shadow:inset 3px 0 #b3402f}.hd-row[data-state=saved]{background:#f3faf8;border-color:#b7d9d3}
.hd-case{align-self:center;min-width:0}.hd-case b{display:block;font-size:15px;overflow-wrap:anywhere}.hd-case small{display:block;font-size:13px;line-height:1.5;color:#53697b;overflow-wrap:anywhere}
.hd-row label{display:block;font-size:13px;color:#53697b;min-width:0}.hd-row input{display:block;width:100%;box-sizing:border-box;margin-top:3px;border:1px solid #b9c8d2;border-radius:8px;min-height:42px;padding:6px 10px;font-size:16px;color:#19354b;background:#fff;font-variant-numeric:tabular-nums}.hd-row input::placeholder{color:#8195a3}.hd-row input:focus,.hd-bar :focus{outline:2px solid #0b7f76;outline-offset:1px}
.hd-acts{display:flex;flex-direction:column;gap:2px;align-items:stretch}.hd-link{display:flex;align-items:center;border:0;background:none;color:#086f67;font-weight:700;font-size:14px!important;min-height:34px;padding:2px 4px;text-align:left;text-decoration:none}.hd-link:hover{text-decoration:underline}.hd-same{border:1px solid #0b7f76;background:#eef8f6;color:#075a55;border-radius:8px;font-weight:700;font-size:14px!important;min-height:36px;padding:3px 8px}
.hd-hint{grid-column:1/-1;margin:3px 0 0;font-size:14px;line-height:1.6;color:#116a59}.hd-hint[data-tone=ok]{font-weight:700}.hd-hint[data-tone=warn]{color:#875117}.hd-hint[data-tone=bad]{color:#a03324;font-weight:700}
.hd-foot{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 20px;background:#fff;border-top:1px solid #d9e3e9}.hd-foot p{margin:0;font-size:14px;line-height:1.5}.hd-foot p[data-tone=bad]{color:#a03324;font-weight:700}.hd-foot p[data-tone=ok]{color:#116a59;font-weight:700}
.hd-save{flex:none;border:0;border-radius:9px;background:#086f67;color:#fff;font-weight:800;font-size:16px!important;min-height:46px;padding:8px 22px}
@media(max-width:700px){.hd{width:100vw;height:100dvh;border-radius:0}.hd-top,.hd-bar,.hd-foot{padding-inline:14px}.hd-top{padding-block:12px 10px}.hd-wide{display:none}.hd-main{padding:12px 10px 20px}.hd-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 10px;padding:12px}.hd-case,.hd-acts{grid-column:1/-1}.hd-acts{flex-direction:row;justify-content:space-between}.hd-acts button,.hd-acts a{min-height:42px}.hd-bar input{max-width:none}}
@media print{.hd{display:none!important}}`;

  const Panel = {
    props: { rows: Array, me: String, save: Function, state: Object }, emits: ['open', 'close'],
    data() { return { draft: {}, told: {}, place: {}, who: '', q: '', unfold: { fresh: false, old: false, wait: false, fix: false }, busy: false, msg: '', tone: '' }; },
    computed: {
      all() { return build(this.rows); },
      names() { const m = new Map(); for (const k of [...KEYS, 'fix']) this.all[k].forEach(x => x.staff.forEach(n => m.set(n, (m.get(n) || 0) + (k === 'now' || k === 'todo' ? 1 : 0)))); return [...m].sort((a, b) => a[0].localeCompare(b[0], 'zh-TW')); },
      // 開清單時排好的位置固定住：存好的留在原位，不會整頁跳動，打錯也能馬上改
      view() {
        const q = S(this.q).normalize('NFKC').toLowerCase(), ok = x => (!this.who || x.staff.includes(this.who)) && (!q || [x.no, x.name, x.addr, ...x.staff].join(' ').normalize('NFKC').toLowerCase().includes(q)), a = this.all, o = { now: [], todo: [], fresh: [], old: [], wait: [], fix: a.fix.filter(ok) }, n = x => this.place[x.id] ? this.place[x.id].n : 1e9;
        for (const k of [...KEYS, 'done']) a[k].forEach(x => { const p = this.place[x.id]; if (p) o[p.k].push(x); else if (k !== 'done') o[k].push(x); });
        KEYS.forEach(k => { o[k] = o[k].filter(ok).sort((x, y) => n(x) - n(y)); }); return o;
      },
      left() { return KEYS.reduce((n, k) => n + this.view[k].filter(x => x.k === 'now' || x.k === 'todo').length, 0); },
      groups() { const v = this.view, need = l => l.filter(x => !this.saved(x)).length; return [
        { key: 'now', title: '用印日已到，缺公契立約日', note: '最優先。報稅 30 日、送件 1 個月從公契立約日起算。', list: v.now },
        { key: 'todo', title: '缺用印日', note: '用過印的，兩個日期一起填。約好還沒用印的，先填約定日，到那天會自動排到最上面。還沒約的先跳過。', list: v.todo },
        { key: 'fresh', title: `簽約 ${NEW} 天內，約好用印再填`, note: '約好了就先填約定的用印日，到那天會自動排到最上面。', list: v.fresh, fold: true },
        { key: 'old', title: `簽約超過 ${OLD} 天，先確認是不是已經辦完`, note: '已經辦完的不用補日期，請到案件總庫按「結案」。還在辦的再補。', list: v.old, fold: true },
        { key: 'wait', title: '用印日還沒到，當天再填公契立約日', note: '改期的話，直接改用印日。', list: v.wait, fold: true }].filter(g => g.list.length).map(g => ({ ...g, n: need(g.list), open: !g.fold || this.unfold[g.key] })); },
      edits() { const a = this.all, out = []; for (const k of [...KEYS, 'done']) for (const x of a[k]) { if (!this.draft[x.id]) continue; const c = this.look(x); if (c.changed || c.errors.length) out.push({ x, c, group: (this.place[x.id] || { k }).k }); } return out; },
      bad() { return this.edits.filter(e => e.c.errors.length); }, good() { return this.edits.filter(e => !e.c.errors.length); }
    },
    watch: { edits: { handler(v) { if (this.state) this.state.dirty = v.length > 0; }, immediate: true } },
    created() { let n = 0; KEYS.forEach(k => this.all[k].forEach(x => { this.place[x.id] = { k, n: n++ }; })); },
    mounted() { if (this.me && this.names.some(n => n[0] === this.me)) this.who = this.me; this.$refs.box.showModal(); this.$nextTick(() => { const e = this.$refs.box.querySelector('.hd-row input'); if (e && this.wide()) e.focus(); }); },
    beforeUnmount() { if (this.state) this.state.dirty = false; },
    methods: {
      roc, wide: () => matchMedia('(min-width:701px)').matches,
      text(x, k) { const d = this.draft[x.id]; return d ? d[k] : roc(x[k]); },
      put(x, k, v) { this.draft[x.id] = { seal: this.text(x, 'seal'), deed: this.text(x, 'deed'), [k]: v }; delete this.told[x.id]; this.msg = ''; },
      tidy(x, k) { const v = read(this.text(x, k), x.sign); if (v && this.draft[x.id]) this.draft[x.id][k] = roc(v); },
      look(x) { return check(x, this.text(x, 'seal'), this.text(x, 'deed')); },
      // 這次補好的：兩個日期都有了，或填了還沒到的約定用印日
      saved(x) { const p = this.place[x.id]; return x.k === 'done' || (x.k === 'wait' && !!p && p.k !== 'wait'); },
      mood(x) { const c = this.look(x); return c.errors.length ? 'bad' : c.changed ? 'edit' : this.saved(x) ? 'saved' : ''; },
      hint(x) {
        const c = this.look(x), due = c.due ? dueText(c.due) : null, warns = c.warns.length ? c.warns.join('；') + '。' : ''; if (this.told[x.id]) return { tone: 'bad', text: this.told[x.id] }; if (c.errors.length) return { tone: 'bad', text: c.errors.join('；') + '。' };
        if (c.changed) { const text = (due ? due.text : '') + warns; return text ? { tone: warns || (due && due.warn) ? 'warn' : '', text } : null; }
        if (x.k === 'done') return { tone: due && due.warn ? 'warn' : 'ok', text: '已存好。' + (due ? due.text : '') }; if (this.saved(x)) return { tone: 'ok', text: `已存好。到了 ${roc(x.seal)} 會自動排到最上面，提醒補公契立約日。` };
        if (x.sealRaw && !x.seal || x.deedRaw && !x.deed) return { tone: 'warn', text: '原本填的內容看不出日期，請核對後重填。' }; return x.tip || warns ? { tone: 'warn', text: x.tip + warns } : null;
      },
      cells() { return [...this.$refs.box.querySelectorAll('.hd-row input:not(:disabled)')]; },
      next(e) { const a = this.cells(), i = a.indexOf(e.target); if (a[i + 1]) { a[i + 1].focus(); a[i + 1].select(); } else e.target.blur(); },
      move(e, n) { const a = this.cells(), to = a[a.indexOf(e.target) + n * 2]; if (to) { to.focus(); to.select(); } },
      keys(e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) this.commit(); } },
      leave() { if (this.busy) return; if (this.edits.length && !confirm(`有 ${this.edits.length} 件填了還沒存檔，確定不存就關閉？`)) return; this.shut('close'); },
      shut(name, x) { this.gone = true; this.$refs.box.close(); this.$emit(name, x); },
      // 連按兩次 Esc 或手機返回鍵，瀏覽器會不問就關：有沒存的就重新打開再問，存檔中就留著
      closed() { if (this.gone) return; if (!this.busy && !this.edits.length) { this.gone = true; this.$emit('close'); return; } this.$refs.box.showModal(); this.leave(); },
      pick(x) { if (this.busy) return; if (this.edits.length && !confirm(`有 ${this.edits.length} 件填了還沒存檔，打開案件會放棄。確定打開？`)) return; this.shut('open', x); },
      desk: x => 'desk.html?case=' + encodeURIComponent(x.id) + '&tab=errand',
      row(id) { return this.$refs.box.querySelector(`[data-case="${CSS.escape(id)}"]`); },
      async commit() {
        if (this.busy || !this.edits.length) return;
        if (this.bad.length) { const b = this.bad[0]; if (b.group in this.unfold) this.unfold[b.group] = true; this.tone = 'bad'; this.msg = `有 ${this.bad.length} 件日期要先改好，還沒存檔。`; await this.$nextTick(); if (!this.row(b.x.id)) { this.who = ''; this.q = ''; await this.$nextTick(); } const el = this.row(b.x.id), at = el && el.querySelectorAll('input')[/^用印日|，用印日/.test(b.c.errors[0]) ? 0 : 1]; if (at) { at.scrollIntoView({ block: 'center' }); at.focus(); } return; }
        const list = this.good.map(e => ({ id: e.x.id, changes: JSON.parse(JSON.stringify(e.c.changes)) })), at = document.activeElement; this.busy = true; this.tone = ''; this.msg = '存檔中，請稍候…';
        let r; try { r = await this.save(list); } catch (e) { r = { ok: false, saved: [], failed: [], msg: '這次沒有存到，請再按一次存檔。' }; }
        this.told = {}; (r.saved || []).forEach(id => delete this.draft[id]); (r.failed || []).forEach(f => { delete this.draft[f.id]; this.told[f.id] = f.why + '。'; });
        const n = (r.saved || []).length, m = (r.failed || []).length; this.busy = false; this.tone = r.ok && !m ? 'ok' : 'bad'; this.msg = r.ok ? `已存檔 ${n} 件，作業台會直接沿用。${m ? `另有 ${m} 件同仁剛改過，已換成最新內容，請核對。` : ''}` : r.msg || '這次沒有存到，請再按一次存檔。';
        await this.$nextTick(); if (!this.wide()) return; if (!r.ok || m) { if (at && at.isConnected) at.focus(); return; } // 沒存成功：回到原處，可以直接再按一次。存好了：停在後面第一個現在該填的空格
        const a = [...this.$refs.box.querySelectorAll('.hd-row[data-case]')], last = Math.max(...r.saved.map(id => a.indexOf(this.row(id)))), to = a.slice(last + 1).filter(e => e.dataset.state !== 'saved' && !e.closest('[data-testid=dates-wait]')).map(e => [...e.querySelectorAll('input')].find(i => !i.value)).find(Boolean); if (to) to.focus();
      }
    },
    template: `<dialog class="hd no-print" ref="box" aria-labelledby="hd-title" data-testid="dates-panel" @cancel.prevent="leave" @close="closed" @keydown="keys">
  <header class="hd-top"><div><h2 id="hd-title">補日期清單</h2><p>對照公契填，打 1222 或 1151222 都可以<span class="hd-wide">，按 Enter 跳下一格。存檔後作業台會自己算出報稅、送件期限</span>。</p></div><button type="button" class="hd-x" @click="leave" :disabled="busy" data-testid="dates-close">關閉</button></header>
  <div class="hd-bar"><select v-model="who" aria-label="承辦" data-testid="dates-who"><option value="">全部承辦</option><option v-for="n in names" :key="n[0]" :value="n[0]">{{n[0]}}（{{n[1]}}）</option></select><input v-model="q" type="search" placeholder="找案名、地址" aria-label="找案名或地址" autocomplete="off"><span data-testid="dates-count">{{ left ? '要補 ' + left + ' 件' : '都補齊了' }}</span></div>
  <main class="hd-main">
    <p v-if="!groups.length" data-testid="dates-empty">{{ q || who ? '這個條件下沒有要補日期的案件。' : '日期都補齊了。' }}</p>
    <section v-for="g in groups" :key="g.key" class="hd-sec" :data-testid="'dates-' + g.key">
      <button v-if="g.fold" type="button" class="hd-fold" :aria-expanded="g.open" @click="unfold[g.key]=!unfold[g.key]" :data-testid="'dates-' + g.key + '-toggle'"><span>{{g.title}}<i>（{{g.key === 'wait' ? g.list.length + ' 件' : g.n ? g.n + ' 件' : '都補好了'}}）</i></span><span>{{g.open ? '收起' : '展開'}}</span></button>
      <h3 v-else>{{g.title}} <b>{{ g.n ? g.n + ' 件' : '都補好了' }}</b></h3><p v-if="g.open || g.key === 'old'">{{g.note}}</p>
      <template v-if="g.open"><div v-for="x in g.list" :key="x.id" class="hd-row" :data-state="mood(x)" :data-case="x.id">
        <div class="hd-case"><b>{{x.name}}</b><small>{{x.addr}}</small><small>{{x.staff.join('、') || '沒有承辦'}}｜簽約 {{roc(x.sign) || '未填'}}<template v-for="m in x.marks" :key="m[0]">｜{{m[0]}} {{roc(m[1])}}</template></small></div>
        <label>用印日<input type="text" inputmode="numeric" autocomplete="off" maxlength="14" :placeholder="x.sign ? '例 1222' : '例 1151222'" :value="text(x,'seal')" :disabled="busy" :aria-label="'用印日，' + x.name" @input="put(x,'seal',$event.target.value)" @blur="tidy(x,'seal')" @keydown.enter.prevent="next" @keydown.down.prevent="move($event,1)" @keydown.up.prevent="move($event,-1)"></label>
        <label>公契立約日<input type="text" inputmode="numeric" autocomplete="off" maxlength="14" :placeholder="x.sign ? '例 1222' : '例 1151222'" :value="text(x,'deed')" :disabled="busy" :aria-label="'公契立約日，' + x.name" @input="put(x,'deed',$event.target.value)" @blur="tidy(x,'deed')" @keydown.enter.prevent="next" @keydown.down.prevent="move($event,1)" @keydown.up.prevent="move($event,-1)"></label>
        <div class="hd-acts"><button v-if="look(x).same" type="button" class="hd-same" :disabled="busy" @click="put(x,'deed',roc(look(x).same))">同用印日</button><a v-if="mood(x) === 'saved' && x.k === 'done'" class="hd-link" :href="desk(x)" target="_blank" rel="noopener" data-testid="dates-errand">看要跑的機關</a><button type="button" class="hd-link" :disabled="busy" @click="pick(x)">打開案件</button></div>
        <p v-if="hint(x)" class="hd-hint" :data-tone="hint(x).tone" role="status">{{hint(x).text}}</p>
      </div></template>
    </section>
    <section v-if="view.fix.length" class="hd-sec" data-testid="dates-fix"><button type="button" class="hd-fold" :aria-expanded="unfold.fix" @click="unfold.fix=!unfold.fix"><span>要先打開核對的案件<i>（{{view.fix.length}} 件）</i></span><span>{{unfold.fix ? '收起' : '展開'}}</span></button><template v-if="unfold.fix"><div v-for="x in view.fix" :key="x.idx" class="hd-row"><div class="hd-case"><b>{{x.name}}</b><small>{{x.why}}</small></div><div class="hd-acts"><button type="button" class="hd-link" @click="pick(x)">打開案件</button></div></div></template></section>
  </main>
  <footer class="hd-foot"><p :data-tone="tone" role="status" aria-live="polite" data-testid="dates-msg">{{ msg || (edits.length ? '已填 ' + edits.length + ' 件，還沒存檔。' : '填好後一次存檔。') }}</p><button type="button" class="hd-save" :disabled="busy || !edits.length" @click="commit" data-testid="dates-save">{{ busy ? '存檔中' : edits.length ? '存檔 ' + edits.length + ' 件' : '存檔' }}</button></footer>
</dialog>`
  };
  if (!document.getElementById('hg-dates-css')) { const st = document.createElement('style'); st.id = 'hg-dates-css'; st.textContent = css; document.head.appendChild(st); }
  root.HGDatesUI = { Panel };
})(typeof window !== 'undefined' ? window : globalThis);
