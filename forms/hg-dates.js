/* 背表 D36（Claude 2026-12-25，楊總核准）：補日期清單。把缺用印日、公契立約日的進行中案件列在一起，一次補完。
   用印日寫在背表原本的 sealDate；公契立約日寫在作業台原本的 v50Reg.contractDate（規則沿用 hg-deed.js）。
   只補、可改，不能在這裡清空。整項停用：拿掉 index.html 載入本檔的那一行即可，已填的日期會留著。
   本檔不連網、不寫瀏覽器儲存；讀雲端與存檔都由背表原本的流程負責。 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const F = node ? require('./hg-flow.js') : root.HGFlow, D = node ? require('./hg-deed.js') : root.HGDeed;
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const OLD = 120;                                                     // 簽約超過幾天、還沒填用印日，就先請同仁確認是否已辦完
  const iso = text => { const p = S(text) ? F.parseDate(S(text)) : ''; return p ? S(p) : ''; };
  const roc = v => F.roc(v) || '';
  const closed = c => !!(S(c['結案時間']) || c._archived);

  const build = (cases, today) => {
    const t = day(today || new Date()), out = { now: [], todo: [], old: [], wait: [], fix: [], done: 0, skip: 0 }, seen = new Map();
    const rows = Array.isArray(cases) ? cases : []; rows.forEach(c => { if (c && c._caseId) seen.set(c._caseId, (seen.get(c._caseId) || 0) + 1); });
    rows.forEach((c, idx) => {
      if (!c || closed(c)) return;
      const x = { id: S(c._caseId), idx, no: S(c['編號']), name: S(c['案名']) || S(c['地址']) || '未命名案件', addr: S(c['案名']) ? S(c['地址']) : '', staff: S(c['承辦']).split('、').map(S).filter(Boolean), sign: iso(c['簽約日']), seal: '', sealRaw: '', deed: '', deedRaw: '', why: '' };
      const fix = why => { x.why = why; out.fix.push(x); };
      if (!c._form_json) return fix('舊格式，打開後存檔一次，就會列進來');
      if (!x.id) return fix('還沒有識別碼，打開後存檔一次，就會列進來');
      if (seen.get(x.id) > 1) return fix('案件識別碼重複，請先核對是不是同一件');
      let f; try { f = JSON.parse(c._form_json); } catch (e) { f = null; } if (!f || typeof f !== 'object' || Array.isArray(f)) return fix('案件內容讀不出來，請打開核對');
      const reg = D.read(f); if (reg.locked) return fix('作業台的登記資料格式異常，請到作業台核對');
      if (!D.asks(f)) { out.skip++; return; }
      x.sign = iso(f.contractDate) || x.sign; x.sealRaw = S(f.sealDate); x.seal = iso(f.sealDate); x.deedRaw = reg.raw; x.deed = reg.value;
      if (x.seal && x.deed) { out.done++; return; }
      if (x.seal) return void (F.toDate(x.seal) > t ? out.wait : out.now).push(x);
      (x.sign && F.dayDiff(F.toDate(x.sign), t) > OLD ? out.old : out.todo).push(x);
    });
    const by = k => (a, b) => (a[k] || '9999').localeCompare(b[k] || '9999') || a.idx - b.idx;
    out.now.sort(by('seal')); out.todo.sort(by('sign')); out.old.sort(by('sign')); out.wait.sort(by('seal')); return out;
  };
  const count = (cases, today) => { const b = build(cases, today); return b.now.length + b.todo.length; };

  // 一列填的內容 → 要存什麼、哪裡要改、期限是哪天
  const check = (x, seal, deed, today) => {
    const t = day(today || new Date()), errors = [], warns = [], out = { seal: iso(seal), deed: iso(deed), errors, warns, changes: {}, changed: false, due: null, same: '' };
    const one = (label, text, value, was) => {
      if (!S(text)) { if (was) errors.push(`${label}不能在這裡清空，請打開案件處理`); return false; }
      if (!value) { errors.push(`${label}看不出日期，請打 1151222 或 115/12/22`); return false; }
      const d = F.toDate(value); if (d.getFullYear() < 1990 || F.dayDiff(t, d) > 366) { errors.push(`${label}的年份請再核對`); return false; }
      if (x.sign && value < x.sign) warns.push(`${label}比簽約日早，請核對`); return value !== was;
    };
    if (one('用印日', seal, out.seal, x.seal)) out.changes.seal = { from: x.sealRaw, to: out.seal };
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

  const api = { OLD, build, count, check, apply, iso, roc };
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
.hd-bar select,.hd-bar input{border:1px solid #c3d0d9;border-radius:8px;min-height:40px;padding:6px 10px;font-size:15px;background:#fff;color:inherit;min-width:0}.hd-bar input{flex:1 1 180px;max-width:300px}.hd-bar span{font-size:14px;color:#53697b}
.hd-main{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px 20px 20px}
.hd-sec{margin-bottom:16px}.hd-sec h3{margin:0;font-size:16px;font-weight:800;display:flex;gap:8px;align-items:center}.hd-sec h3 b{font-size:14px;color:#086f67}.hd-sec>p{margin:3px 0 8px;font-size:14px;line-height:1.6;color:#53697b}
.hd-fold{width:100%;text-align:left;border:1px solid #cfdbe2;background:#fff;border-radius:10px;padding:11px 14px;display:flex;justify-content:space-between;gap:10px;font-weight:700;color:#294558;margin-bottom:8px}
.hd-row{display:grid;grid-template-columns:minmax(0,1fr) 150px 150px 116px;gap:4px 12px;align-items:end;background:#fff;border:1px solid #d9e3e9;border-radius:10px;padding:11px 14px;margin-bottom:8px}
.hd-row[data-state=edit]{border-color:#0b7f76;box-shadow:inset 3px 0 #0b7f76}.hd-row[data-state=bad]{border-color:#b3402f;box-shadow:inset 3px 0 #b3402f}
.hd-case{align-self:center;min-width:0}.hd-case b{display:block;font-size:15px;overflow-wrap:anywhere}.hd-case small{display:block;font-size:13px;line-height:1.5;color:#53697b;overflow-wrap:anywhere}
.hd-row label{display:block;font-size:13px;color:#53697b;min-width:0}.hd-row input{display:block;width:100%;box-sizing:border-box;margin-top:3px;border:1px solid #b9c8d2;border-radius:8px;min-height:42px;padding:6px 10px;font-size:16px;color:#19354b;background:#fff;font-variant-numeric:tabular-nums}.hd-row input:focus,.hd-bar :focus{outline:2px solid #0b7f76;outline-offset:1px}
.hd-acts{display:flex;flex-direction:column;gap:2px;align-items:stretch}.hd-link{border:0;background:none;color:#086f67;font-weight:700;font-size:14px!important;min-height:34px;padding:2px 4px;text-align:left}.hd-same{border:1px solid #0b7f76;background:#eef8f6;color:#075a55;border-radius:8px;font-weight:700;font-size:14px!important;min-height:36px;padding:3px 8px}
.hd-hint{grid-column:1/-1;margin:3px 0 0;font-size:14px;line-height:1.6;color:#116a59}.hd-hint[data-tone=warn]{color:#875117}.hd-hint[data-tone=bad]{color:#a03324;font-weight:700}
.hd-foot{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 20px;background:#fff;border-top:1px solid #d9e3e9}.hd-foot p{margin:0;font-size:14px;line-height:1.5}.hd-foot p[data-tone=bad]{color:#a03324;font-weight:700}.hd-foot p[data-tone=ok]{color:#116a59;font-weight:700}
.hd-save{flex:none;border:0;border-radius:9px;background:#086f67;color:#fff;font-weight:800;font-size:16px!important;min-height:46px;padding:8px 22px}
@media(max-width:700px){.hd{width:100vw;height:100dvh;border-radius:0}.hd-top,.hd-bar,.hd-foot{padding-inline:14px}.hd-main{padding:12px 10px 20px}.hd-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 10px;padding:12px}.hd-case,.hd-acts{grid-column:1/-1}.hd-acts{flex-direction:row;justify-content:space-between}.hd-acts button{min-height:42px}.hd-bar input{max-width:none}}
@media print{.hd{display:none!important}}`;

  const Panel = {
    props: { rows: Array, me: String, save: Function, state: Object }, emits: ['open', 'close'],
    data() { return { draft: {}, told: {}, who: '', q: '', openOld: false, openWait: false, openFix: false, busy: false, msg: '', tone: '', left: null }; },
    computed: {
      all() { return build(this.rows); },
      names() { const m = new Map(); for (const k of ['now', 'todo', 'old', 'wait', 'fix']) this.all[k].forEach(x => x.staff.forEach(n => m.set(n, (m.get(n) || 0) + (k === 'now' || k === 'todo' ? 1 : 0)))); return [...m].sort((a, b) => a[0].localeCompare(b[0], 'zh-TW')); },
      view() { const q = S(this.q).normalize('NFKC').toLowerCase(), ok = x => (!this.who || x.staff.includes(this.who)) && (!q || [x.no, x.name, x.addr, ...x.staff].join(' ').normalize('NFKC').toLowerCase().includes(q)), o = {}; for (const k of ['now', 'todo', 'old', 'wait', 'fix']) o[k] = this.all[k].filter(ok); return o; },
      groups() { const v = this.view; return [
        { key: 'now', title: '用印日已到，缺公契立約日', note: '最優先。報稅 30 日、送件 1 個月從公契立約日起算。', list: v.now, open: true },
        { key: 'todo', title: '缺用印日', note: '對照公契補用印日；已經用印的，公契立約日一起填。還沒約用印的先跳過。', list: v.todo, open: true },
        { key: 'old', title: `簽約超過 ${OLD} 天，先確認是不是已經辦完`, note: '已經辦完的不用補日期，請到案件總庫按「結案」。還在辦的再補。', list: v.old, open: this.openOld, fold: 'openOld' }].filter(g => g.list.length); },
      edits() { const a = this.all, out = []; for (const k of ['now', 'todo', 'old']) for (const x of a[k]) { if (!this.draft[x.id]) continue; const c = this.look(x); if (c.changed || c.errors.length) out.push({ x, c, group: k }); } return out; },
      bad() { return this.edits.filter(e => e.c.errors.length); }, good() { return this.edits.filter(e => !e.c.errors.length); }
    },
    watch: { edits: { handler(v) { if (this.state) this.state.dirty = v.length > 0; }, immediate: true } },
    mounted() { if (this.me && this.names.some(n => n[0] === this.me)) this.who = this.me; this.$refs.box.showModal(); this.$nextTick(() => { const e = this.$refs.box.querySelector('.hd-row input'); if (e && matchMedia('(min-width:701px)').matches) e.focus(); }); },
    beforeUnmount() { if (this.state) this.state.dirty = false; },
    methods: {
      roc,
      text(x, k) { const d = this.draft[x.id]; return d ? d[k] : roc(x[k]); },
      put(x, k, v) { this.draft[x.id] = { seal: this.text(x, 'seal'), deed: this.text(x, 'deed'), [k]: v }; delete this.told[x.id]; this.msg = ''; },
      tidy(x, k) { const v = iso(this.text(x, k)); if (v && this.draft[x.id]) this.draft[x.id][k] = roc(v); },
      look(x) { return check(x, this.text(x, 'seal'), this.text(x, 'deed')); },
      mood(x) { const c = this.look(x); return c.errors.length ? 'bad' : c.changed ? 'edit' : ''; },
      hint(x) { const c = this.look(x); if (this.told[x.id]) return { tone: 'bad', text: this.told[x.id] }; if (c.errors.length) return { tone: 'bad', text: c.errors.join('；') + '。' }; const due = c.due ? `報稅最晚 ${roc(c.due.tax)}，送件最晚 ${roc(c.due.land)}。` : ''; if (c.warns.length) return { tone: 'warn', text: due + c.warns.join('；') + '。' }; return due ? { tone: '', text: due } : x.sealRaw && !x.seal || x.deedRaw && !x.deed ? { tone: 'warn', text: '原本填的內容看不出日期，請核對後重填。' } : null; },
      next(e) { const a = [...this.$refs.box.querySelectorAll('.hd-row input:not(:disabled)')], i = a.indexOf(e.target); if (a[i + 1]) { a[i + 1].focus(); a[i + 1].select(); } else e.target.blur(); },
      keys(e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) this.commit(); } },
      leave() { if (this.busy) return; if (this.edits.length && !confirm(`有 ${this.edits.length} 件填了還沒存檔，確定不存就關閉？`)) return; this.$refs.box.close(); this.$emit('close'); },
      pick(x) { if (this.busy) return; if (this.edits.length && !confirm(`有 ${this.edits.length} 件填了還沒存檔，打開案件會放棄。確定打開？`)) return; this.$refs.box.close(); this.$emit('open', x); },
      async commit() {
        if (this.busy || !this.edits.length) return;
        if (this.bad.length) { const b = this.bad[0]; this.who = ''; this.q = ''; if (b.group === 'old') this.openOld = true; this.tone = 'bad'; this.msg = `有 ${this.bad.length} 件日期要先改好，還沒存檔。`; await this.$nextTick(); const el = this.$refs.box.querySelector(`[data-case="${CSS.escape(b.x.id)}"] input`); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } return; }
        const list = this.good.map(e => ({ id: e.x.id, changes: JSON.parse(JSON.stringify(e.c.changes)) })); this.busy = true; this.tone = ''; this.msg = '存檔中，請稍候…';
        let r; try { r = await this.save(list); } catch (e) { r = { ok: false, saved: [], failed: [], msg: '這次沒有存到，請再按一次存檔。' }; }
        this.told = {}; (r.saved || []).forEach(id => delete this.draft[id]); (r.failed || []).forEach(f => { delete this.draft[f.id]; this.told[f.id] = f.why + '。'; });
        const n = (r.saved || []).length, m = (r.failed || []).length; this.busy = false; this.tone = r.ok && !m ? 'ok' : 'bad'; this.msg = r.ok ? `已存檔 ${n} 件，作業台會直接沿用。${m ? `另有 ${m} 件同仁剛改過，已換成最新內容，請核對。` : ''}` : r.msg || '這次沒有存到，請再按一次存檔。';
      }
    },
    template: `<dialog class="hd no-print" ref="box" aria-labelledby="hd-title" data-testid="dates-panel" @cancel.prevent="leave" @keydown="keys">
  <header class="hd-top"><div><h2 id="hd-title">補日期清單</h2><p>對照公契填，直接打 1151222 就可以，按 Enter 跳下一格。存檔後作業台會自己算出報稅、送件期限。</p></div><button type="button" class="hd-x" @click="leave" :disabled="busy" data-testid="dates-close">關閉</button></header>
  <div class="hd-bar"><select v-model="who" aria-label="承辦" data-testid="dates-who"><option value="">全部承辦</option><option v-for="n in names" :key="n[0]" :value="n[0]">{{n[0]}}（{{n[1]}}）</option></select><input v-model="q" type="search" placeholder="找案名、地址" aria-label="找案名或地址" autocomplete="off"><span data-testid="dates-count">要補 {{view.now.length + view.todo.length}} 件</span></div>
  <main class="hd-main">
    <p v-if="!groups.length" data-testid="dates-empty">{{ q || who ? '這個條件下沒有要補日期的案件。' : '日期都補齊了。' }}</p>
    <section v-for="g in groups" :key="g.key" class="hd-sec" :data-testid="'dates-' + g.key">
      <button v-if="g.fold" type="button" class="hd-fold" :aria-expanded="g.open" @click="openOld=!openOld" data-testid="dates-old-toggle"><span>{{g.title}}（{{g.list.length}} 件）</span><span>{{g.open ? '收起' : '展開'}}</span></button>
      <h3 v-else>{{g.title}} <b>{{g.list.length}} 件</b></h3><p>{{g.note}}</p>
      <template v-if="g.open"><div v-for="x in g.list" :key="x.id" class="hd-row" :data-state="mood(x)" :data-case="x.id">
        <div class="hd-case"><b>{{x.name}}</b><small>{{x.addr}}</small><small>{{x.staff.join('、') || '沒有承辦'}}｜簽約 {{roc(x.sign) || '未填'}}</small></div>
        <label>用印日<input type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="1151222" :value="text(x,'seal')" :disabled="busy" :aria-label="'用印日，' + x.name" @input="put(x,'seal',$event.target.value)" @blur="tidy(x,'seal')" @keydown.enter.prevent="next"></label>
        <label>公契立約日<input type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="1151222" :value="text(x,'deed')" :disabled="busy" :aria-label="'公契立約日，' + x.name" @input="put(x,'deed',$event.target.value)" @blur="tidy(x,'deed')" @keydown.enter.prevent="next"></label>
        <div class="hd-acts"><button v-if="look(x).same" type="button" class="hd-same" :disabled="busy" @click="put(x,'deed',roc(look(x).same))">同用印日</button><button type="button" class="hd-link" :disabled="busy" @click="pick(x)">打開案件</button></div>
        <p v-if="hint(x)" class="hd-hint" :data-tone="hint(x).tone" role="status">{{hint(x).text}}</p>
      </div></template>
    </section>
    <section v-if="view.wait.length" class="hd-sec" data-testid="dates-wait"><button type="button" class="hd-fold" :aria-expanded="openWait" @click="openWait=!openWait"><span>用印日還沒到（{{view.wait.length}} 件），當天再填</span><span>{{openWait ? '收起' : '展開'}}</span></button><template v-if="openWait"><div v-for="x in view.wait" :key="x.id" class="hd-row"><div class="hd-case"><b>{{x.name}}</b><small>用印 {{roc(x.seal)}}</small></div><div class="hd-acts"><button type="button" class="hd-link" @click="pick(x)">打開案件</button></div></div></template></section>
    <section v-if="view.fix.length" class="hd-sec" data-testid="dates-fix"><button type="button" class="hd-fold" :aria-expanded="openFix" @click="openFix=!openFix"><span>要先打開核對的案件（{{view.fix.length}} 件）</span><span>{{openFix ? '收起' : '展開'}}</span></button><template v-if="openFix"><div v-for="x in view.fix" :key="x.idx" class="hd-row"><div class="hd-case"><b>{{x.name}}</b><small>{{x.why}}</small></div><div class="hd-acts"><button type="button" class="hd-link" @click="pick(x)">打開案件</button></div></div></template></section>
  </main>
  <footer class="hd-foot"><p :data-tone="tone" role="status" aria-live="polite" data-testid="dates-msg">{{ msg || (edits.length ? '已填 ' + edits.length + ' 件，還沒存檔。' : '填好後一次存檔。') }}</p><button type="button" class="hd-save" :disabled="busy || !edits.length" @click="commit" data-testid="dates-save">{{ busy ? '存檔中' : edits.length ? '存檔 ' + edits.length + ' 件' : '存檔' }}</button></footer>
</dialog>`
  };
  if (!document.getElementById('hg-dates-css')) { const st = document.createElement('style'); st.id = 'hg-dates-css'; st.textContent = css; document.head.appendChild(st); }
  root.HGDatesUI = { Panel };
})(typeof window !== 'undefined' ? window : globalThis);
