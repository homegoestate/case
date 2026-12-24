/* 作業台 D19（Claude 2026-11-29）：辦案流程畫面元件。規則在 hg-flow.js；元件只改傳入的案件物件，存檔仍由作業台統一處理。 */
(function (root) {
  'use strict';
  const { ref, computed, watch, onMounted, nextTick } = root.Vue;
  const F = root.HGFlow, G = () => root.HGDeskDocs;
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const todayIso = () => F.isoOf(new Date());
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const dl = (bytes, name, type) => { const url = URL.createObjectURL(new Blob([bytes], { type: type || DOCX })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); };
  const openHtml = (blocks, title) => { const win = window.open('', '_blank'); if (!win) { alert('瀏覽器擋住了新分頁，請允許此網站開啟新分頁後再按一次。'); return; } win.document.open(); win.document.write(G().html(blocks, title)); win.document.close(); };
  const copyText = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const x = document.createElement('textarea'); x.value = t; document.body.appendChild(x); x.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} x.remove(); return ok; } };
  const safe = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100);

  /* 民國日期輸入：可打 1151129、115/11/29、115.11.29；存 ISO（與原本相同格式） */
  const RocDate = {
    inheritAttrs: false, props: { modelValue: {}, disabled: Boolean }, emits: ['update:modelValue', 'change'],
    setup(p, { emit }) {
      const show = v => F.toDate(v) ? F.roc(v) : S(v), text = ref(show(p.modelValue)), bad = ref(false), pick = ref(null);
      watch(() => p.modelValue, v => { text.value = show(v); bad.value = !!S(v) && !F.toDate(v); });
      const put = iso => { bad.value = false; if (iso !== S(p.modelValue)) { emit('update:modelValue', iso); emit('change', iso); } text.value = show(iso); };
      const commit = () => { const iso = F.parseDate(text.value); if (iso === null) { bad.value = text.value !== show(p.modelValue) || !F.toDate(p.modelValue); return; } put(iso); };
      const openPick = () => { const el = pick.value; if (!el || p.disabled) return; try { el.showPicker(); } catch (e) { el.focus(); el.click(); } };
      return { text, bad, pick, commit, put, openPick, native: computed(() => F.toDate(p.modelValue) ? S(p.modelValue).slice(0, 10) : '') };
    },
    template: `<span class="roc" :class="{bad}"><input type="text" inputmode="numeric" autocomplete="off" v-bind="$attrs" v-model="text" :disabled="disabled" placeholder="民國 1151129" :title="bad ? '看不懂這個日期，請打成 115/11/29 或 1151129' : ''" :aria-invalid="bad" @blur="commit" @keydown.enter.prevent="commit"><button type="button" class="roc-btn" tabindex="-1" :disabled="disabled" title="用月曆選" aria-label="用月曆選日期" @click.prevent="openPick">▾</button><input ref="pick" class="roc-native" type="date" tabindex="-1" aria-hidden="true" :value="native" @change="put($event.target.value)"></span>`
  };

  /* 沿用舊案：當事人、標的 */
  const PersonHint = {
    props: ['person', 'index', 'no', 'locked'],
    setup(p) {
      const m = computed(() => F.personMatch(p.index, p.person, p.no));
      const NAME = { name: '姓名', ledgerId: '證號', ledgerBirth: '出生', ledgerHome: '住所', phone: '電話', email: 'Email', taxMailAddress: '通訊地址' };
      return { m, label: computed(() => m.value ? m.value.fill.map(k => NAME[k]).join('、') : ''), apply: () => { const x = m.value; if (!x) return; x.fill.forEach(k => { p.person[k] = x.hit[k]; }); } };
    },
    template: `<div v-if="m" class="flow-hint" data-testid="flow-person-hint">以前辦過這位客戶（{{ m.hit.no || '舊案' }}{{ m.hit.ledgerBirth ? '，' + m.hit.ledgerBirth.slice(0, 4) + ' 年生' : '' }}{{ m.byName ? '，證號末三碼 ' + m.hit.ledgerId.slice(-3) : '' }}）。<button type="button" class="mini" :disabled="locked" @click="apply">{{ m.byName ? '確認是同一人，帶入' : '帶入' }}空白的{{ label }}</button></div>`
  };
  const PropHint = {
    props: ['prop', 'index', 'no', 'locked'],
    setup(p) {
      const m = computed(() => F.propMatch(p.index, p.prop, p.no));
      const NAME = { city: '縣市', area: '面積', address: '門牌', mainArea: '面積', attachedArea: '附屬面積', transcriptBuilding: '公契建物明細', houseValue: '評定現值' };
      return { m, label: computed(() => m.value ? m.value.fill.map(k => NAME[k]).join('、') : ''), apply: () => { const x = m.value; if (!x) return; x.fill.forEach(k => { p.prop[k] = typeof x.p[k] === 'object' ? JSON.parse(JSON.stringify(x.p[k])) : x.p[k]; }); } };
    },
    template: `<div v-if="m" class="flow-hint" data-testid="flow-prop-hint">{{ m.no || '舊案' }} 辦過這筆。<button type="button" class="mini" :disabled="locked" @click="apply">帶入空白的{{ label }}</button>　面積可能異動，請對照最新謄本。</div>`
  };

  /* 收件檢核：文件清單、自動檢核、人工檢核、補正經驗 */
  const CasePanel = {
    components: { RocDate }, props: ['work', 'type', 'env', 'locked'], emits: ['jump', 'tab'],
    setup(p) {
      const reg = computed(() => p.work.v50Reg), msg = ref(''), showDone = ref(false), askSide = ref(''), ask = ref(''), fixText = ref('');
      const info = computed(() => F.typeInfo(p.type));
      const docs = computed(() => reg.value.docs);
      const sides = computed(() => [...new Set(docs.value.filter(F.docOpen).map(d => S(d.side)).filter(x => x && !['自備', '機關'].includes(x)))]);
      const build = () => { const before = reg.value.docs.length; reg.value.docs = F.mergeDocs(reg.value.docs, p.type, p.work); const n = reg.value.docs.length - before; msg.value = n ? `已加入 ${n} 項；已登錄的收件狀態不變。` : '清單已完整，沒有新增。'; };
      const addDoc = () => reg.value.docs.push({ id: 'x' + Date.now().toString(36), name: '', side: sides.value[0] || '賣方', copies: '1', attach: false, status: '未收', date: '', issued: '', note: '', track: false });
      const setStatus = (d, v) => { d.status = v; if (v === '已收' && !S(d.date)) d.date = todayIso(); };
      const toggle = d => setStatus(d, d.status === '已收' ? '未收' : '已收');
      const writeAttach = () => {
        const lines = F.attachLines(docs.value); if (!lines.length) { msg.value = '清單裡沒有要列入附繳證件的文件。'; return; }
        if (S(reg.value.attachments) && reg.value.attachments.trim() !== lines.join('\n') && !confirm('申請書「附繳證件」已有內容：\n' + reg.value.attachments + '\n\n要改成：\n' + lines.join('\n') + '？')) return;
        reg.value.attachments = lines.join('\n'); msg.value = `已寫入申請書附繳證件 ${lines.length} 項` + (lines.length > 9 ? '（超過 9 格，請合併同類項目）' : '') + '。';
      };
      const env = () => p.env || {};
      const auto = computed(() => F.autoChecks(p.work, { type: p.type, idCheck: env().idCheck, dual: env().dual, dualOk: env().dualOk, officeOf: d => F.officeOf(env().index, d) }));
      const count = l => auto.value.filter(x => x.level === l).length;
      const manual = computed(() => F.manualChecks(p.work, p.type));
      const history = computed(() => F.fixHistory(env().index, p.type, S(p.work.ledgerAuthority)));
      const hid = x => 'fix:' + x.text.replace(/\s+/g, '').slice(0, 60);
      const done = id => !!(reg.value.checks && reg.value.checks[id]);
      const tick = (id, on) => { const c = { ...(reg.value.checks || {}) }; if (on) c[id] = { by: env().operator || '', at: new Date().toISOString() }; else delete c[id]; reg.value.checks = c; };
      const all = computed(() => [...manual.value.map(m => m.id), ...history.value.map(hid)]);
      const doneN = computed(() => all.value.filter(done).length);
      const makeAsk = side => { askSide.value = side; ask.value = F.askText(p.work, side, { sign: env().sign }) || '這一方的文件都收齊了。'; };
      const copyAsk = async () => { msg.value = await copyText(ask.value) ? '已複製，可貼到 LINE。' : '複製失敗，請直接選取文字複製。'; };
      const addFix = () => { const t = fixText.value.trim(); if (!t) return; t.split(/\n+/).map(S).filter(Boolean).forEach(x => reg.value.fixLog.push({ text: x.slice(0, 200), date: todayIso(), type: p.type, office: S(p.work.ledgerAuthority), by: env().operator || '' })); fixText.value = ''; msg.value = '已記錄。存檔後，之後同案型或同一所的案件都會提醒。'; };
      const receiptDoc = () => openHtml(F.LETTERS.find(l => l.id === 'receipt').build(p.work, { no: env().no, date: todayIso(), firm: env().firm }), env().no + ' 證件收付單');
      const issuedBad = d => { const x = F.toDate(d.issued), b = F.toDate(reg.value.causeDate) || F.toDate(reg.value.contractDate); return !!(x && b && x < F.addMonths(b, -12)); };
      const visible = computed(() => showDone.value ? docs.value : docs.value.filter(d => d.status !== '免附'));
      return { reg, info, docs, visible, sides, build, addDoc, setStatus, toggle, writeAttach, auto, count, manual, history, hid, done, tick, all, doneN, msg, askSide, ask, makeAsk, copyAsk, fixText, addFix, receiptDoc, showDone, issuedBad, hint: d => F.docHint(p.type, d.id), DOC_STATUS: F.DOC_STATUS, open: computed(() => docs.value.filter(F.docOpen).length), got: computed(() => docs.value.filter(d => d.status === '已收').length), roc: F.roc };
    },
    template: `<div class="flow">
      <div class="flow-cols">
        <section class="flow-box" data-testid="flow-docs">
          <h3>1. 文件清單 <span class="muted">已收 {{ got }}／未收 {{ open }}</span></h3>
          <div class="flow-bar">
            <button type="button" class="btn" :class="{primary: !docs.length}" @click="build" :disabled="!type || locked" data-testid="flow-docs-build">{{ docs.length ? '補上缺的項目' : '依「' + (type || '登記原因') + '」建立清單' }}</button>
            <button type="button" class="btn" @click="addDoc" :disabled="locked">＋自訂一項</button>
            <button type="button" class="btn" @click="writeAttach" :disabled="!docs.length || locked" data-testid="flow-docs-attach">寫入申請書附繳證件</button>
            <button type="button" class="btn" @click="receiptDoc" :disabled="!got" data-testid="flow-docs-receipt">印證件收付單</button>
          </div>
          <p v-if="!type" class="alert warn">請先選登記原因，才能帶出應備文件。</p>
          <div class="tw" v-if="docs.length"><table class="props flow-docs-table" data-testid="flow-docs-table">
            <thead><tr><th>收到</th><th>文件</th><th>誰提供</th><th>份數</th><th>狀態</th><th>收件日</th><th title="列入申請書第6欄">附繳</th><th></th></tr></thead>
            <tbody><tr v-for="(d, i) in visible" :key="d.id" :class="'st-' + d.status">
              <td class="c"><input type="checkbox" :checked="d.status === '已收'" :disabled="locked" @change="toggle(d)" :aria-label="'收到 ' + d.name" :data-testid="'flow-doc-got-' + d.id"></td>
              <td><input v-model="d.name" :disabled="locked" :title="hint(d)"><div v-if="hint(d)" class="muted flow-sm">{{ hint(d) }}</div>
                <label v-if="d.track" class="flow-sm flow-inline">核發日 <roc-date v-model="d.issued" :disabled="locked" :data-testid="'flow-doc-issued-' + d.id"></roc-date><b v-if="issuedBad(d)" class="badc">超過 1 年，須重新申請</b></label></td>
              <td><input v-model="d.side" list="flow-sides" :disabled="locked" style="width:62px"></td><td><input v-model="d.copies" inputmode="numeric" :disabled="locked" style="width:34px"></td>
              <td><select :value="d.status" :disabled="locked" @change="setStatus(d, $event.target.value)"><option v-for="s in DOC_STATUS" :key="s">{{ s }}</option></select></td>
              <td><roc-date v-model="d.date" :disabled="locked"></roc-date></td>
              <td class="c"><input type="checkbox" v-model="d.attach" :disabled="locked" :aria-label="d.name + ' 列入附繳證件'"></td>
              <td><button type="button" class="mini" :disabled="locked" @click="docs.splice(docs.indexOf(d), 1)" :aria-label="'移除 ' + d.name">✕</button></td></tr></tbody>
          </table></div>
          <datalist id="flow-sides"><option v-for="s in ['賣方','買方','贈與人','受贈人','繼承人','義務人','銀行','自備','機關']" :key="s" :value="s"></option></datalist>
          <label v-if="docs.some(d => d.status === '免附')" class="flow-sm"><input type="checkbox" v-model="showDone"> 顯示免附的項目</label>
          <div v-if="open" class="flow-bar"><b>補件通知：</b><button v-for="s in sides" :key="s" type="button" class="mini" @click="makeAsk(s)" :data-testid="'flow-ask-' + s">給{{ s }}</button></div>
          <div v-if="ask"><textarea v-model="ask" rows="7" style="width:100%" aria-label="補件通知內容" data-testid="flow-ask-text"></textarea><button type="button" class="btn" @click="copyAsk">複製（貼到 LINE）</button> <button type="button" class="btn" @click="ask = ''">收起</button></div>
          <p class="status" role="status">{{ msg }}</p>
          <p class="note">背表「過戶文件」已勾：{{ [['docSellerDeed','權狀'],['docSellerSeal','印鑑'],['docSellerOrdSeal','便章'],['docSellerID','賣方身分證'],['docBuyerSeal','買方印章'],['docBuyerID','買方身分證']].filter(x => work[x[0]]).map(x => x[1]).join('、') || '無' }}。這裡的清單較細，存檔後一起保留，不會改動背表的勾選。</p>
        </section>
        <section class="flow-box" data-testid="flow-checks">
          <h3>2. 送件前檢核 <span class="flow-pill" :class="count('err') ? 'err' : 'ok'">{{ count('err') ? '必改 ' + count('err') : '無必改' }}</span> <span class="flow-pill" :class="count('warn') ? 'warn' : 'ok'">{{ count('warn') ? '請確認 ' + count('warn') : '無待確認' }}</span></h3>
          <ul class="flow-auto" data-testid="flow-auto"><li v-for="(x, i) in auto" :key="i" :class="x.level"><span>{{ x.text }}</span> <button v-if="x.jump && !x.jump.startsWith('flow-docs')" type="button" class="mini" @click="$emit('jump', x.jump, x.field)">去修正</button></li></ul>
          <p v-if="!auto.length" class="okc">資料面沒有發現問題，請繼續核對下方紙本項目。</p>
          <h4>紙本核對 <span class="muted">{{ doneN }}／{{ all.length }}</span></h4>
          <div v-if="history.length" class="flow-hist" data-testid="flow-history"><b>本所以前在這類案件被補正過</b>
            <label v-for="x in history" :key="x.text"><input type="checkbox" :checked="done(hid(x))" :disabled="locked" @change="tick(hid(x), $event.target.checked)"> {{ x.text }} <span class="muted">{{ x.n }} 次，最近 {{ roc(x.last) || x.last.slice(0, 10) }}</span></label></div>
          <label v-for="m in manual" :key="m.id" class="flow-chk"><input type="checkbox" :checked="done(m.id)" :disabled="locked" @change="tick(m.id, $event.target.checked)" :data-testid="'flow-m-' + m.id"><span>{{ m.text }}<small v-if="m.law || m.src">{{ [m.law, m.src].filter(Boolean).join('；') }}</small></span></label>
          <p class="note">紙本項目整理自臺中市地政局、新北市新莊地政事務所公布的常見補正事項；臺南各所要求可能不同，以受理機關為準。</p>
        </section>
      </div>
      <section class="flow-box" data-testid="flow-fixlog">
        <h3>3. 補正紀錄 <span class="muted">記一次，之後同案型、同一所的案件都會提醒</span></h3>
        <div class="flow-bar"><textarea v-model="fixText" rows="2" :disabled="locked" placeholder="照補正通知書寫，一行一項，例：契約書漏蓋騎縫章" style="flex:1;min-width:260px" data-testid="flow-fix-text"></textarea><button type="button" class="btn" @click="addFix" :disabled="locked || !fixText.trim()" data-testid="flow-fix-add">加入</button></div>
        <ul class="flow-fixes"><li v-for="(x, i) in reg.fixLog" :key="i">{{ roc(x.date) }}　{{ x.text }} <span class="muted">{{ [x.type, x.office, x.by].filter(Boolean).join('／') }}</span> <button type="button" class="mini" :disabled="locked" @click="reg.fixLog.splice(i, 1)">移除</button></li></ul>
        <p v-if="!reg.fixLog.length" class="muted">本案沒有補正紀錄。請不要寫客戶姓名或證號，只寫補正的事項。</p>
      </section></div>`
  };

  /* 連件、抵押權設定、塗銷 */
  const BankFields = {
    props: ['bank', 'index', 'locked', 'id'], emits: ['picked'], components: { RocDate },
    setup(p, { emit }) {
      const list = computed(() => p.index ? [...p.index.banks.values()].sort((a, b) => a.when < b.when ? 1 : -1) : []);
      const pick = k => { const x = list.value[Number(k)]; if (!x) return; Object.keys(F.bankInfo()).forEach(f => { p.bank[f] = S(x.bank[f]); }); emit('picked', x); };
      return { list, pick };
    },
    template: `<div><label v-if="list.length" class="flow-inline">沿用本所辦過的銀行 <select :disabled="locked" @change="pick($event.target.value); $event.target.value = ''" :data-testid="id + '-pick'"><option value="">請選擇（{{ list.length }} 家）</option><option v-for="(x, i) in list" :key="i" :value="i">{{ x.bank.name }}{{ x.bank.branch }}（{{ x.no }}）</option></select></label>
      <div class="grid"><label>銀行全名（法人名稱）<input v-model.trim="bank.name" :disabled="locked" placeholder="例 ○○商業銀行股份有限公司" :data-testid="id + '-name'"></label><label>統一編號<input v-model.trim="bank.id" :disabled="locked" inputmode="numeric"></label><label>法人地址（總行）<input v-model="bank.address" :disabled="locked"></label><label>法定代理人<input v-model.trim="bank.rep" :disabled="locked"></label><label>法定代理人統一編號<input v-model.trim="bank.repId" :disabled="locked"></label><label>法定代理人住所（空白＝同法人地址）<input v-model="bank.repAddress" :disabled="locked"></label><label>分行／承辦窗口（內部備註，不列印）<input v-model="bank.agent" :disabled="locked"></label><label>聯絡電話<input v-model="bank.phone" :disabled="locked"></label></div></div>`
  };
  const LinkedPanel = {
    components: { RocDate, BankFields }, props: ['work', 'type', 'env', 'locked'], emits: ['generate'],
    setup(p) {
      const reg = computed(() => p.work.v50Reg), seq = computed(() => F.linkSequence(p.work, p.type)), msg = ref('');
      const has = t => seq.value.some(x => x.type === t), m = computed(() => reg.value.mortgage);
      const add = (type, pos) => { const l = F.newLink(type, pos); l.causeDate = type === '抵押權塗銷' ? '' : S(reg.value.causeDate); l.attachments = F.attachLines(F.defaultDocs(type, p.work).filter(d => !(type === '抵押權設定' && F.typeInfo(p.type).ev === 'transfer' && /所有權狀/.test(d.name)))).join('\n'); reg.value.linked.push(l); };
      const preset = k => { if (k.includes('塗銷') && !has('抵押權塗銷')) add('抵押權塗銷', 'before'); if (k.includes('設定') && !has('抵押權設定')) add('抵押權設定', 'after'); };
      const remove = l => { if (confirm(`移除連件「${l.type}」？`)) reg.value.linked.splice(reg.value.linked.indexOf(l), 1); };
      const move = (l, d) => { const a = reg.value.linked, i = a.indexOf(l), same = a.map((x, j) => [x, j]).filter(([x]) => (x.pos === 'before') === (l.pos === 'before')), k = same.findIndex(([x]) => x === l), to = k + d; if (to < 0) { if (l.pos !== 'before') l.pos = 'before'; return; } if (to >= same.length) { if (l.pos === 'before') l.pos = 'after'; return; } const j = same[to][1]; [a[i], a[j]] = [a[j], a[i]]; };
      const picked = x => { if (x.terms) { const keep = ['kind', 'rightType', 'scope', 'interest', 'lateInterest', 'penalty', 'otherScope', 'other', 'repayDate']; let n = 0; keep.forEach(k => { if (!S(m.value[k]) && S(x.terms[k])) { m.value[k] = x.terms[k]; n++; } }); msg.value = n ? `已帶入 ${x.no} 的銀行與 ${n} 項約定條款，請依本件銀行契約核對。` : '已帶入銀行資料。'; } };
      const loanFill = () => { const n = F.num(p.work.loanPrice) * 10000; if (!n) return alert('背表「銀行貸款金額」未填。'); m.value.amount = Math.round(n * 1.2).toLocaleString('en-US'); msg.value = '已用貸款金額 × 1.2 帶入（最高限額常見作法），請依銀行契約核對。'; };
      const y30 = () => { const d = F.toDate(reg.value.contractDate) || F.toDate(reg.value.causeDate) || new Date(); m.value.determineDate = F.isoOf(F.addDays(F.addMonths(d, 360), -1)); };
      const links = computed(() => reg.value.linked), issue = computed(() => F.linkOrderIssue(seq.value));
      return { reg, seq, links, add, preset, remove, move, m, has, picked, loanFill, y30, msg, issue, TYPES: F.TYPES, main: computed(() => F.typeInfo(p.type)), info: F.typeInfo, roc: F.roc };
    },
    template: `<section class="flow-box" data-testid="flow-linked">
      <h3 style="margin-top:0">連件 <span class="muted">{{ seq.length > 1 ? seq.map(x => x.type || '（未選）').join(' → ') + '，共 ' + seq.length + ' 件' : '只有主件；買賣加貸款請在這裡加連件，標的與當事人不必重填' }}</span></h3>
      <div class="flow-bar"><button type="button" class="btn" :disabled="locked || has('抵押權設定')" @click="preset('設定')" data-testid="flow-add-mort">＋抵押權設定（買方貸款）</button><button type="button" class="btn" :disabled="locked || has('抵押權塗銷')" @click="preset('塗銷')" data-testid="flow-add-release">＋抵押權塗銷（賣方清償）</button>
        <select :disabled="locked" aria-label="加入其他連件" @change="add($event.target.value, 'after'); $event.target.value = ''"><option value="">＋其他登記…</option><option v-for="t in TYPES" :key="t" :value="t">{{ t }}</option></select></div>
      <p v-if="issue" class="alert warn">{{ issue }}</p>
      <div v-for="x in seq" :key="x.id" class="flow-link" :class="{main: x.main}"><b>第 {{ x.index }} 件　{{ x.type || '（主件未選登記原因）' }}</b><span v-if="x.main" class="muted">主件，用上方登記資料</span>
        <template v-else><button type="button" class="mini" :disabled="locked" @click="move(x.link, -1)" aria-label="往前">▲</button><button type="button" class="mini" :disabled="locked" @click="move(x.link, 1)" aria-label="往後">▼</button><button type="button" class="mini" :disabled="locked" @click="remove(x.link)">移除</button>
          <div class="grid"><label>原因發生日期<roc-date v-model="x.link.causeDate" :disabled="locked"></roc-date></label><label>附繳證件（每行一項，可寫「名稱×份數」）<textarea v-model="x.link.attachments" rows="3" :disabled="locked"></textarea></label><label>申請書備註<textarea v-model="x.link.applicationNotes" rows="3" :disabled="locked"></textarea></label></div></template></div>
      <div v-if="seq.some(x => info(x.type).ev === 'mortgage')" class="flow-sub" data-testid="flow-mortgage"><h4>抵押權設定資料 <span class="muted">設定契約書、設定申請書共用</span></h4>
        <bank-fields :bank="m.bank" :index="env.index" :locked="locked" id="flow-mb" @picked="picked"></bank-fields>
        <div class="grid"><label>種類<select v-model="m.kind" :disabled="locked"><option>最高限額</option><option>普通</option></select></label>
          <label>擔保債權總金額（元）<span class="inline"><input v-model="m.amount" inputmode="numeric" :disabled="locked" data-testid="flow-mort-amount"><button type="button" class="mini" :disabled="locked" @click="loanFill" title="背表貸款金額 × 1.2">貸款×1.2</button></span></label>
          <label>義務人（提供擔保）<select v-model="m.obligor" :disabled="locked"><option value="買方">買方（過戶後的所有權人）</option><option value="賣方">賣方</option></select></label>
          <label>債務人（空白＝同義務人；多人用頓號）<input v-model="m.debtors" :disabled="locked"></label>
          <label>提供擔保權利種類<input v-model="m.rightType" :disabled="locked"></label>
          <label>擔保債權確定期日<span class="inline"><roc-date v-model="m.determineDate" :disabled="locked" data-testid="flow-mort-determine"></roc-date><button type="button" class="mini" :disabled="locked" @click="y30">滿 30 年</button></span></label>
          <label>擔保債權種類及範圍<textarea v-model="m.scope" rows="2" :disabled="locked"></textarea></label><label>債務清償日期<input v-model="m.repayDate" :disabled="locked" placeholder="例 依照各個債務契約所約定之清償日期"></label>
          <label>利息（率）<input v-model="m.interest" :disabled="locked"></label><label>遲延利息（率）<input v-model="m.lateInterest" :disabled="locked"></label><label>違約金<input v-model="m.penalty" :disabled="locked"></label><label>其他擔保範圍約定<textarea v-model="m.otherScope" rows="2" :disabled="locked"></textarea></label><label>申請登記以外之約定事項<textarea v-model="m.other" rows="2" :disabled="locked"></textarea></label><label>流抵約定（無則留空）<input v-model="m.foreclose" :disabled="locked"></label></div>
        <p class="note">銀行提供制式契約者，以銀行契約為準。選過的銀行下次會出現在「沿用本所辦過的銀行」，約定條款一併帶入空白欄。</p></div>
      <div v-if="has('抵押權塗銷')" class="flow-sub" data-testid="flow-release"><h4>抵押權塗銷資料</h4><label class="flow-inline">申請人（權利人） <select v-model="reg.release.owner" :disabled="locked"><option value="賣方">賣方（原所有權人）</option><option value="買方">買方（過戶後）</option></select></label><bank-fields :bank="reg.release.bank" :index="env.index" :locked="locked" id="flow-rb"></bank-fields></div>
      <p class="status" role="status">{{ msg }}</p></section>`
  };

  /* 規費、交屋分算、文件範本 */
  const idb = { open: () => new Promise((ok, no) => { const r = indexedDB.open('hg-desk-flow', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), get: async k => { try { const d = await idb.open(); return await new Promise(ok => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } }, set: async (k, v) => { try { const d = await idb.open(); d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) {} } };
  const MoneyPanel = {
    components: { RocDate }, props: ['work', 'type', 'env', 'locked'],
    setup(p) {
      const reg = computed(() => p.work.v50Reg), msg = ref(''), tmsg = ref(''), busy = ref(false);
      const fee = computed(() => F.fees(p.work, p.type)), L = computed(() => F.lands(p.work)), B = computed(() => F.builds(p.work));
      const usePrice = () => {
        const ft=window.HGFilingTax,b=ft?.breakdown(p.work);
        if(p.locked||String(reg.value.priceTotal??'').trim()){msg.value='原公契價款已保留。';return;}
        if(!b?.sum||p.work.v50Reg.type!=='買賣'){msg.value='請逐筆核對土地及房屋契約價與案型。試算金額未寫入公契。';return;}
        if(!confirm('已核對逐筆契約價合計 '+b.sum+' 元與公契相符？此處使用各筆契約價，並非規費試算值。'))return;
        reg.value.priceTotal=Number(b.sum).toLocaleString('en-US');msg.value='已帶入逐筆契約價合計，請核對後存檔。';
      };
      const h = computed(() => reg.value.handover), hc = computed(() => F.handoverCalc(h.value));
      const resetDates = () => { const x = F.handoverInit({ handoverDate: h.value.date }); ['房屋稅', '地價稅'].forEach(n => { const a = h.value.rows.find(r => r.name === n), b = x.rows.find(r => r.name === n); if (a && b) { a.from = b.from; a.to = b.to; } }); };
      watch(() => h.value && h.value.date, (v, o) => { if (v !== o && F.toDate(v) && h.value.rows.every(r => !S(r.amount))) resetDates(); });
      const hBlocks = () => F.handoverBlocks(p.work, h.value, { no: p.env.no }), hPrint = () => openHtml(hBlocks(), p.env.no + ' 交屋稅費分算表'), hWord = () => dl(G().docx(hBlocks()), safe(p.env.no + '_交屋稅費分算表') + '.docx');
      const letters = F.LETTERS, letter = ref('mandate'), reason = ref(''), cur = computed(() => letters.find(l => l.id === letter.value));
      const lctx = () => ({ no: p.env.no, staff: p.env.staff, type: p.type, date: todayIso(), firm: p.env.firm, reason: reason.value });
      const lPrint = () => openHtml(cur.value.build(p.work, lctx()), p.env.no + ' ' + cur.value.name), lWord = () => dl(G().docx(cur.value.build(p.work, lctx())), safe(p.env.no + '_' + cur.value.name) + '.docx');
      const data = () => F.mergeFields(p.work, lctx());
      const merge = async files => { if (!files.length) return; busy.value = true; tmsg.value = '套印中…'; const done = [], bad = [];
        for (const f of files) { try { const r = await F.mergeDocx(await f.arrayBuffer(), data(), G().zip); dl(r.bytes, safe(p.env.no + '_' + f.name.replace(/\.docx$/i, '')) + '.docx'); done.push(f.name + (r.unknown.length ? `（看不懂的欄位：${r.unknown.join('、')}，原樣保留）` : '') + (!r.used ? '（這份範本沒有 {{欄位}}，內容未變動）' : '')); } catch (e) { bad.push(f.name + '：' + (e && e.message || e)); } }
        tmsg.value = (done.length ? '已下載：' + done.join('；') : '') + (bad.length ? '　未完成：' + bad.join('；') : ''); busy.value = false; };
      const onFiles = e => { const l = [...e.target.files]; e.target.value = ''; merge(l); };
      const dir = ref(null), dirFiles = ref([]), canDir = !!window.showDirectoryPicker;
      const readDir = async () => { const out = []; for await (const [name, hd] of dir.value.entries()) if (hd.kind === 'file' && /\.docx$/i.test(name) && !name.startsWith('~$')) out.push({ name, hd }); dirFiles.value = out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')); };
      const pickDir = async () => { try { dir.value = await window.showDirectoryPicker({ id: 'hgdesk', mode: 'read' }); await idb.set('tplDir', dir.value); await readDir(); tmsg.value = `已記住資料夾「${dir.value.name}」，找到 ${dirFiles.value.length} 份範本。`; } catch (e) { if (e && e.name !== 'AbortError') tmsg.value = '無法開啟資料夾：' + (e.message || e); } };
      const askDir = async () => { try { const ok = await dir.value.requestPermission({ mode: 'read' }); if (ok === 'granted') await readDir(); } catch (e) { tmsg.value = '無法讀取資料夾，請重新選擇。'; } };
      const useFile = async f => { try { await merge([await f.hd.getFile()]); } catch (e) { tmsg.value = '讀取範本失敗：' + (e.message || e); } };
      onMounted(async () => { if (!canDir) return; const d = await idb.get('tplDir'); if (!d) return; dir.value = d; try { if (await d.queryPermission({ mode: 'read' }) === 'granted') await readDir(); } catch (e) {} });
      const showFields = ref(false), fields = computed(() => { const d = data(); return [...Object.keys(d.fields).filter(k => !/^[賣買]方\d/.test(k)), '賣方1姓名', '賣方1統一編號', '買方1姓名', '買方1住所']; }), listFields = computed(() => { const d = data(); return Object.keys(d.lists).map(k => ({ k, f: Object.keys(d.lists[k][0] || {}) })).filter(x => x.f.length); });
      const copyField = async k => { tmsg.value = await copyText('{{' + k + '}}') ? `已複製 {{${k}}}，貼到 Word 範本要填的位置。` : ''; };
      return { reg, fee, L, B, usePrice, msg, h, hc, resetDates, hPrint, hWord, letters, letter, reason, cur, lPrint, lWord, onFiles, tmsg, busy, dir, dirFiles, canDir, pickDir, askDir, useFile, showFields, fields, listFields, copyField, money: F.money, declared: F.declared, announced: F.announced, seat: p2 => S(p2.section) + S(p2.number) };
    },
    template: `<div class="flow"><section class="flow-box" data-testid="flow-fee"><h3>1. 規費、印花稅試算</h3>
      <div class="tw"><table class="props" style="min-width:640px"><thead><tr><th>標的</th><th>權利範圍</th><th>申報地價（元／㎡）</th><th>公告土地現值（元／㎡）</th><th>房屋評定現值（元）</th></tr></thead><tbody>
        <tr v-for="(x, i) in L" :key="'L' + i"><td>{{ seat(x) || '土地' }}　{{ x.area }} ㎡</td><td>{{ x.transferShare || '—' }}</td><td><input v-model="x.declaredUnit" inputmode="decimal" :placeholder="declared(x) ? '謄本 ' + declared(x) : '請填'" :disabled="locked" :data-testid="'flow-declared-' + i"></td><td><input v-model="x.announcedUnit" inputmode="decimal" :placeholder="announced(x) ? '謄本 ' + announced(x) : '請填'" :disabled="locked" :data-testid="'flow-announced-' + i"></td><td></td></tr>
        <tr v-for="(x, i) in B" :key="'B' + i"><td>{{ seat(x) || '建物' }} 建號</td><td>{{ x.transferShare || '—' }}</td><td></td><td></td><td><input v-model="x.houseValue" inputmode="numeric" placeholder="房屋稅單或契稅單" :disabled="locked" :data-testid="'flow-house-' + i"></td></tr>
        <tr v-if="!L.length && !B.length"><td colspan="5" class="muted">請先填標的明細。</td></tr></tbody></table></div>
      <div class="tw" style="margin-top:8px"><table class="d13-table"><thead><tr><th>登記</th><th>權利價值</th><th>登記費</th><th>書狀費</th><th>說明</th></tr></thead><tbody><tr v-for="(r, i) in fee.rows" :key="i"><td>{{ r.type || '未選' }}</td><td>{{ money(r.base) }}</td><td>{{ money(r.reg) }}</td><td>{{ money(r.cert) }}（{{ r.certs }} 張）</td><td style="white-space:normal;text-align:left">{{ r.note }}</td></tr>
        <tr><td><b>規費合計</b></td><td></td><td colspan="2"><b data-testid="flow-fee-total">{{ money(fee.total) }} 元</b></td><td></td></tr><tr v-if="fee.stampBase !== undefined"><td><b>印花稅</b></td><td>{{ money(fee.stampBase) }}</td><td colspan="2"><b data-testid="flow-stamp">{{ money(fee.stamp) }} 元</b></td><td style="white-space:normal;text-align:left">契據金額千分之一</td></tr></tbody></table></div>
      <div v-if="fee.deedPrice" class="flow-bar"><span>公告現值 {{ money(fee.landAnnounced) }} ＋ 評定現值 {{ money(fee.house) }} ＝ <b>{{ money(fee.deedPrice) }}</b> 元</span><button type="button" class="mini" :disabled="locked" @click="usePrice">核對逐筆契約價後帶入公契</button><span class="muted">{{ msg }}</span></div>
      <ul class="note"><li v-for="n in fee.notes" :key="n">{{ n }}</li></ul></section>
      <section class="flow-box" data-testid="flow-handover"><h3>2. 交屋稅費分算</h3><p class="note" style="margin-top:0">過戶時稅捐機關通常已「即予開徵」房屋稅到某個月底、由賣方繳清：請照那張稅單填金額與迄日，再另加一列算剩餘期間。</p>
        <div class="grid"><label>交屋日<span class="inline"><roc-date v-model="h.date" :disabled="locked" data-testid="flow-ho-date"></roc-date><button type="button" class="mini" :disabled="locked || !work.handoverDate" @click="h.date = work.handoverDate">同背表</button></span></label><label>交屋當天的費用由誰負擔<select v-model="h.dayOwner" :disabled="locked"><option>買方</option><option>賣方</option></select></label></div>
        <div class="tw" style="margin-top:8px"><table class="props" style="min-width:860px"><thead><tr><th>項目</th><th>整期金額</th><th>計費起日</th><th>計費迄日</th><th>由誰繳納</th><th>賣方負擔</th><th>買方負擔</th><th></th></tr></thead><tbody>
          <tr v-for="(r, i) in h.rows" :key="i"><td><input v-model="r.name" :disabled="locked"></td><td><input v-model="r.amount" inputmode="numeric" :disabled="locked" :data-testid="'flow-ho-amt-' + i"></td><td><roc-date v-model="r.from" :disabled="locked"></roc-date></td><td><roc-date v-model="r.to" :disabled="locked"></roc-date></td><td><select v-model="r.paidBy" :disabled="locked"><option>賣方</option><option>買方</option></select></td>
            <td>{{ (x => !x ? '' : x.err ? x.err : money(x.seller) + '（' + x.sellerDays + '日）')(hc.rows.find(z => z.name === r.name && !z.extra)) }}</td><td>{{ (x => !x || x.err ? '' : money(x.buyer) + '（' + x.buyerDays + '日）')(hc.rows.find(z => z.name === r.name && !z.extra)) }}</td><td><button type="button" class="mini" :disabled="locked" @click="h.rows.splice(i, 1)" aria-label="移除">✕</button></td></tr>
          <tr v-for="(x, i) in h.extra" :key="'e' + i"><td><input v-model="x.name" placeholder="其他找補" :disabled="locked"></td><td><input v-model="x.amount" inputmode="numeric" :disabled="locked"></td><td colspan="3"><select v-model="x.dir" :disabled="locked"><option>買方補賣方</option><option>賣方補買方</option></select></td><td colspan="2"></td><td><button type="button" class="mini" :disabled="locked" @click="h.extra.splice(i, 1)" aria-label="移除">✕</button></td></tr></tbody></table></div>
        <div class="flow-bar"><button type="button" class="btn" :disabled="locked" @click="h.rows.push({ name: '', amount: '', from: '', to: '', paidBy: '買方' })">＋按日分算項目</button><button type="button" class="btn" :disabled="locked" @click="h.extra.push({ name: '', amount: '', dir: '買方補賣方' })">＋固定金額找補</button><button type="button" class="btn" :disabled="locked" @click="resetDates">稅單期間改為交屋日所在年度</button>
          <b data-testid="flow-ho-net" :class="hc.net ? 'badc' : ''">{{ !hc.ok ? '' : !hc.net ? '互不找補' : hc.net > 0 ? '買方應補賣方 ' + money(hc.net) + ' 元' : '賣方應補買方 ' + money(-hc.net) + ' 元' }}</b><span class="muted" v-for="n in hc.notes" :key="n">{{ n }}</span>
          <span style="flex:1"></span><button type="button" class="btn" :disabled="!hc.ok" @click="hPrint" data-testid="flow-ho-print">預覽／列印</button><button type="button" class="btn primary" :disabled="!hc.ok" @click="hWord" data-testid="flow-ho-word">下載 Word</button></div></section>
      <section class="flow-box" data-testid="flow-letters"><h3>3. 常用文件</h3><div class="flow-bar"><select v-model="letter" aria-label="選擇文件" data-testid="flow-letter"><option v-for="l in letters" :key="l.id" :value="l.id">{{ l.name }}</option></select><input v-if="cur.ask" v-model="reason" :placeholder="cur.ask" style="flex:1;min-width:220px"><button type="button" class="btn" @click="lPrint" data-testid="flow-letter-print">預覽／列印</button><button type="button" class="btn primary" @click="lWord" data-testid="flow-letter-word">下載 Word</button></div></section>
      <section class="flow-box" data-testid="flow-template"><h3>4. 公司自己的 Word 範本套印</h3>
        <p class="note" style="margin-top:0">任何 Word 檔，在要填資料的地方打 <b v-text="'{{賣方姓名}}'"></b> 這類欄位，選檔就會填好下載。表格的一列放 <b v-text="'{{買方.姓名}}'"></b>、<b v-text="'{{土地.地號}}'"></b>，會依人數、筆數自動加列。檔案只在這台電腦處理，不上傳。</p>
        <div class="flow-bar"><span class="btn filebtn primary">{{ busy ? '套印中…' : '選擇 Word 範本（可多選）' }}<input type="file" accept=".docx" multiple :disabled="busy" @change="onFiles" data-testid="flow-tpl-file"></span><button v-if="canDir" type="button" class="btn" @click="pickDir" data-testid="flow-tpl-dir">{{ dir ? '更換範本資料夾' : '記住 NAS 範本資料夾' }}</button><button v-if="dir && !dirFiles.length" type="button" class="btn" @click="askDir">讀取「{{ dir.name }}」</button><button type="button" class="btn" @click="showFields = !showFields" data-testid="flow-tpl-fields">{{ showFields ? '收起欄位表' : '有哪些欄位可用' }}</button></div>
        <div v-if="dirFiles.length" class="flow-bar"><button v-for="f in dirFiles" :key="f.name" type="button" class="mini" :disabled="busy" @click="useFile(f)">{{ f.name.replace(/\\.docx$/i, '') }}</button></div>
        <div v-if="showFields" class="flow-fields"><button v-for="k in fields" :key="k" type="button" class="mini" @click="copyField(k)">{{ k }}</button><div v-for="x in listFields" :key="x.k"><b>{{ x.k }}（可重複列）</b> <button v-for="k in x.f" :key="k" type="button" class="mini" @click="copyField(x.k + '.' + k)">{{ x.k }}.{{ k }}</button></div></div>
        <p class="status" role="status" data-testid="flow-tpl-msg">{{ tmsg }}</p></section></div>`
  };

  /* D20：背表已有的資料一鍵帶入 */
  const Infer = {
    props: ['inf', 'agents', 'agent', 'needAgent', 'locked', 'busy'], emits: ['fill', 'agent'],
    setup(p) { return { seats: computed(() => root.HGInfer.seatText(p.inf.props)) }; },
    template: `<div class="flow-infer" data-testid="flow-infer"><b>背表已經有這些資料，按一下就帶進來，不用打字</b>
      <ul><li v-if="inf.type">登記原因：<b>{{ inf.type }}</b><span class="muted">（{{ inf.why }}，不對請改選）</span></li><li v-if="inf.office">受理機關：<b>{{ inf.office }}</b><span class="muted">（{{ inf.officeWhy }}）</span></li>
      <li v-if="inf.props.length">標的 {{ inf.props.length }} 筆：<b>{{ seats }}</b><span class="muted">　面積與權利範圍請用「從謄本帶入」</span></li><li v-if="inf.docs.length">收件文件清單 {{ inf.docs.length }} 項<span v-if="inf.got.length" class="muted">（背表已勾收到：{{ inf.got.join('、') }}）</span></li></ul>
      <p v-for="x in inf.issues" :key="x" class="flow-sm badc">{{ x }}</p>
      <div class="flow-bar"><label v-if="needAgent" class="flow-inline">登記代理人 <select :value="agent" :disabled="locked" @change="$emit('agent', $event.target.value)" data-testid="flow-infer-agent"><option value="">先不選</option><option v-for="a in agents" :key="a" :value="a">{{ a }}</option></select></label>
      <button type="button" class="btn primary" :disabled="locked || busy" @click="$emit('fill', true)" data-testid="flow-infer-save">{{ busy ? '存檔中…' : '帶入並存檔' }}</button><button type="button" class="btn" :disabled="locked || busy" @click="$emit('fill', false)" data-testid="flow-infer-only">只帶入，我先看看</button></div></div>`
  };

  /* 今日工作台（未選案件時） */
  const Today = {
    props: ['rows', 'getForm', 'track', 'isMine', 'name', 'loading', 'busy', 'msg', 'agents', 'agent'], emits: ['open', 'fill', 'agent'],
    setup(p) {
      const mine = ref(false); const d = computed(() => F.dashboard(p.rows, p.getForm, p.track, new Date(new Date().setHours(0, 0, 0, 0)), mine.value ? p.isMine : null));
      const all = computed(() => [['due', '法定期限 14 天內與已逾期', d.value.due], ['fixing', '補正中', d.value.fixing], ['closing', '尾款日 14 天內', d.value.closing], ['waiting', '等客戶補文件（尾款 45 天內或已開始收件）', d.value.waiting], ['sent', '已送件、還沒登錄辦結', d.value.sent], ['todo', '還沒建作業資料：按「帶入」就好', d.value.todo], ['past', '尾款日已過、背表還沒結案', d.value.past]]);
      const boxes = computed(() => all.value.filter(b => b[2].length)), empty = computed(() => all.value.filter(b => !b[2].length && !['todo', 'past'].includes(b[0])).map(b => b[1].replace(/ 14 天內.*/, '快到').replace(/（.*/, '')));
      const more = ref({}), cache = new WeakMap();
      const inf = r => { const h = cache.get(r); if (h && h.s === r._form_json) return h.x; const x = root.HGInfer ? root.HGInfer.infer(r, p.getForm(r) || {}) : { n: 0 }; cache.set(r, { s: r._form_json, x }); return x; };
      const can = r => { const x = inf(r); return [x.type, x.office && x.office.replace(/^臺南市|地政事務所$/g, '') + '所', x.props && x.props.length && '標的 ' + x.props.length + ' 筆', x.docs && x.docs.length && '文件清單'].filter(Boolean).join('、'); };
      return { mine, d, boxes, empty, more, inf, can, title: r => `${S(r['編號'])} ${S(r['案名']) || S(r['地址'])}`, errand: r => { try { return root.HGErrand ? root.HGErrand.brief(p.getForm(r)) : ''; } catch (e) { return ''; } } };
    },
    template: `<div class="card flow" data-testid="flow-today"><div class="head"><h2 style="margin:0">今天要處理的案件</h2><div class="actions"><label><input type="checkbox" v-model="mine" data-testid="flow-today-mine"> 只看我的（{{ name || '承辦' }}）</label></div></div>
      <p v-if="loading" class="muted">案件載入中…</p>
      <p v-if="msg" class="status" role="status" data-testid="flow-today-msg">{{ msg }}</p>
      <p v-if="!loading && empty.length" class="muted">目前沒有：{{ empty.join('、') }}</p>
      <div class="flow-today"><section v-for="b in boxes" :key="b[0]" class="flow-box" :class="'tb-' + b[0]" :data-testid="'flow-today-' + b[0]"><h3>{{ b[1] }} <span class="flow-pill" :class="b[2].length ? (b[0] === 'due' || b[0] === 'fixing' ? 'err' : 'warn') : 'ok'">{{ b[2].length }}</span></h3>
        <label v-if="b[0] === 'todo'" class="flow-inline">登記代理人 <select :value="agent" @change="$emit('agent', $event.target.value)" data-testid="flow-today-agent"><option value="">先不選</option><option v-for="a in agents" :key="a" :value="a">{{ a }}</option></select></label>
        <div v-for="(x, i) in b[2].slice(0, more[b[0]] ? 200 : 6)" :key="i" class="flow-rowwrap"><button type="button" class="flow-row" @click="$emit('open', x.row, b[0])"><b>{{ title(x.row) }}</b><span v-if="b[0] === 'todo' && can(x.row)" class="okc">可帶入：{{ can(x.row) }}</span><span v-else>{{ x.text }}</span><span v-if="b[0] === 'past' && errand(x.row)" class="okc" data-testid="flow-today-errand">{{ errand(x.row) }}</span><small>{{ x.row['承辦'] }}</small></button>
          <button v-if="b[0] === 'todo' && can(x.row)" type="button" class="btn sm" :disabled="!!busy" @click="$emit('fill', x.row)" :data-testid="'flow-today-fill-' + i">{{ busy === x.row ? '存檔中' : '帶入' }}</button></div>
        <p v-if="b[0] === 'closing' || b[0] === 'waiting'" class="note">點案件會直接開到「收件檢核」，可一鍵產生給客戶的補件通知。</p><p v-if="b[0] === 'past'" class="note">點案件會列出還要跑的機關與要帶的文件；都辦完再到背表按結案，尾款延後的請更新尾款日。</p><button v-if="b[2].length > 6" type="button" class="mini" @click="more = { ...more, [b[0]]: !more[b[0]] }">{{ more[b[0]] ? '收合' : '看全部 ' + b[2].length + ' 件' }}</button></section></div>
      <section class="flow-box" data-testid="flow-stat"><h3>辦案品質</h3><div class="kv"><div><b>本月送件</b>{{ d.stat.monthFiled }} 件</div><div><b>本月辦結</b>{{ d.stat.monthDone }} 件</div><div><b>累計登錄送件</b>{{ d.stat.filed }} 件</div><div><b>有補正紀錄的案件</b>{{ d.stat.fix }} 件</div></div>
        <template v-if="d.fixTop.length"><h4>最常被補正</h4><ol><li v-for="x in d.fixTop" :key="x.text">{{ x.text }}（{{ x.n }} 次）</li></ol></template><p v-else class="note">還沒有補正紀錄。收到補正通知時，到該案「收件檢核 → 補正紀錄」照抄一行，之後同類案件送件前就會提醒。</p></section>
      <p class="muted">從左側選案件也可以直接開始。作業台只會修改您選定的那一件，存檔時會先確認沒有人同時改過。</p></div>`
  };
  root.HGFlowUI = { RocDate, PersonHint, PropHint, CasePanel, LinkedPanel, MoneyPanel, Infer, Today };
})(window);
