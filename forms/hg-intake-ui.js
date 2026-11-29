/* 作業台 D24（Claude 2026-11-29）：身分證／印鑑證明影本辨識、既有案件資料夾帶入的畫面。規則在 hg-idcard.js、hg-kcku.js。
   影像只在這台電腦辨識，不上傳、不儲存；逐欄附截圖，核對後才寫入空白欄。 */
(function (root) {
  'use strict';
  const { ref, reactive, computed, watch, onMounted, onBeforeUnmount } = root.Vue;
  const F = root.HGFlow, I = root.HGIdCard, K = root.HGKcku;
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const SIDE = 2400, isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''), isImg = f => /^image\/(jpeg|png|webp)$/.test(f.type || '') || /\.(jpe?g|png|webp)$/i.test(f.name || '');
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return { c, g }; };
  const free = c => { if (c) c.width = c.height = 0; };
  function crop(src, r) { const x = Math.max(0, r.x - 8), y = Math.max(0, r.y - 6), w = Math.min(src.width - x, r.w + 16), h = Math.min(src.height - y, r.h + 12); if (w < 4 || h < 4) return ''; const k = Math.min(1, 420 / w, 64 / h), { c, g } = mk(w * k, h * k); g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', .85); free(c); return u; }
  async function* pagesOf(file, tools) {
    if (!isPdf(file)) {
      const img = await new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); no(new Error('照片無法讀取（iPhone 的 HEIC 檔請先改存成 JPG）')); }; im.src = u; });
      const big = Math.max(img.naturalWidth, img.naturalHeight), k = big > SIDE ? SIDE / big : big < 1200 ? Math.min(2.5, 1600 / big) : 1, { c, g } = mk(img.naturalWidth * k, img.naturalHeight * k); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); yield c; return;
    }
    const pdfjs = await tools.pdfjs(), doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...tools.pdfOpts(), cMapPacked: true, isEvalSupported: false, enableXfa: false }).promise;
    try { if (doc.numPages > 12) throw new Error('PDF 超過 12 頁，請只選身分證或印鑑證明那幾頁。'); for (let n = 1; n <= doc.numPages; n++) { const p = await doc.getPage(n), v1 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: SIDE / Math.max(v1.width, v1.height) }), { c, g } = mk(v.width, v.height); await p.render({ canvasContext: g, viewport: v, intent: 'print' }).promise; yield c; } } finally { try { await doc.destroy(); } catch (e) {} }
  }

  const IdCard = {
    components: { RocDate: root.HGFlowUI.RocDate }, props: ['work', 'parties', 'tools', 'locked'], emits: ['applied'],
    setup(p, { emit }) {
      const st = reactive({ busy: false, msg: '', pct: 0, cards: [], seal: null, sealOn: false, warnings: [], reviewed: false, open: false }); let gen = 0;
      onBeforeUnmount(() => { gen++; });
      const people = () => (p.parties || []).filter(r => r.person && r.person.role !== '代理人');
      // 用物件本身辨識當事人：辨識後再新增、移除當事人，也不會帶到別人
      const keys = new WeakMap(); let seq = 0; const keyOf = person => { const o = root.Vue.toRaw(person); if (!keys.has(o)) keys.set(o, 'p' + (++seq)); return keys.get(o); }, byKey = k => { const r = people().find(x => keyOf(x.person) === k); return r ? r.person : null; };
      const refresh = c => { const row = /^p\d+$/.test(c.target) ? { person: byKey(c.target) } : null, isNew = c.target === '賣方' || c.target === '買方'; c.fields = (row && row.person) || isNew ? I.compare(c.found, row ? row.person : {}).map(f => ({ ...f, crop: c.crops[f.k] || '', on: f.state === 'fill' && f.ok && !f.weak && f.score >= .85 })) : I.compare(c.found, {}).map(f => ({ ...f, crop: c.crops[f.k] || '', on: false })); };
      const clear = () => { gen++; Object.assign(st, { busy: false, msg: '', pct: 0, cards: [], seal: null, sealOn: false, warnings: [], reviewed: false }); };
      const read = async files => {
        const list = [...files]; if (!list.length || st.busy || p.locked) return; clear(); const my = ++gen, live = () => gen === my; st.busy = true; st.open = true;
        try {
          const pages = [], crops = new Map(); let no = 0; st.msg = '準備辨識…';
          await p.tools.prepare(t => { if (live()) st.msg = t; }, v => { if (live()) st.pct = v; });
          for (const f of list) {
            if (!isPdf(f) && !isImg(f)) { st.warnings.push(`「${f.name}」格式無法讀取，請選 PDF、JPG、PNG 或 WebP。`); continue; } if (f.size > 30 * 1024 * 1024) { st.warnings.push(`「${f.name}」超過 30 MB，請縮小後再選。`); continue; }
            try { for await (const c of pagesOf(f, p.tools)) { if (!live()) { free(c); return; } no++; st.msg = `辨識第 ${no} 頁（${f.name}）…`; const opt = { onStatus: t => { if (live()) st.msg = t; }, onBox: (d, t) => { if (live()) st.pct = Math.round(d / Math.max(1, t) * 100); } }, hits = x => { const q = I.parse([{ page: 1, boxes: x.lines.flatMap(l => l.boxes || []) }], []); return q.people.length * 2 + q.loose.length + (q.seal ? 1 : 0); };
              let r = await root.HGTranscriptOcr.readCanvas(c, opt); for (const deg of [90, -90, 180]) { if (!live() || hits(r)) break; st.msg = `第 ${no} 頁可能橫放或顛倒，轉向再試…`; const t = root.HGTranscriptOcr.rotate(c, deg), r2 = await root.HGTranscriptOcr.readCanvas(t, opt); if (hits(r2)) { if (r.canvas !== c) free(r.canvas); r = r2; } else { if (r2.canvas !== t) free(r2.canvas); free(t); } } if (!live()) { free(c); return; } pages.push({ page: no, boxes: r.lines.flatMap(l => l.boxes || []) }); const one = I.parse([pages[pages.length - 1]], people().map(x => x.person.name)), keep = {}; [...one.people, ...one.loose].forEach(x => ['id', 'name', 'birth', 'address'].forEach(k => { if (x[k]) keep[JSON.stringify(x[k].box)] = crop(r.canvas, x[k].box); })); if (one.seal) keep[JSON.stringify(one.seal.box)] = crop(r.canvas, one.seal.box); crops.set(no, keep); if (r.canvas !== c) free(r.canvas); free(c); } }
            catch (e) { st.warnings.push(`「${f.name}」：${e && e.message || e}`); }
          }
          const res = I.parse(pages, people().map(x => x.person.name)), cut = x => x ? (crops.get(x.page) || {})[JSON.stringify(x.box)] || '' : '';
          st.warnings.push(...res.warnings);
          st.cards = [...res.people, ...res.loose].map((found, i) => { const m = I.match(found, people()), c = { key: i, found, why: m.why, bad: !!m.bad, target: m.row && !m.bad && !m.weak ? keyOf(m.row.person) : '', crops: Object.fromEntries(['id', 'name', 'birth', 'address'].map(k => [k, cut(found[k])])), review: found.review || [], fields: [] }; refresh(c); return c; });
          if (res.seal) { st.seal = { value: res.seal.value, crop: cut(res.seal) }; st.sealOn = res.seal.score >= .85; }
          st.msg = st.cards.length ? `讀到 ${st.cards.length} 位。請對照截圖，勾選要帶入的欄位。` : st.seal ? '讀到印鑑證明核發日期。' : '沒有讀到身分證或印鑑證明的資料。請確認影本清楚、沒有反光，或改用較清楚的照片。';
        } catch (e) { if (live()) st.msg = '辨識失敗：' + (e && e.message || e); } finally { if (live()) { st.busy = false; st.pct = 0; } }
      };
      const onFiles = e => { const l = [...e.target.files]; e.target.value = ''; read(l); };
      const picked = computed(() => st.cards.filter(c => c.target && c.fields.some(f => f.on)).length + (st.seal && st.sealOn ? 1 : 0));
      const apply = () => {
        if (!st.reviewed || !picked.value || p.locked) return; let n = 0; const used = [];
        st.cards.forEach(c => { if (!c.target || !c.fields.some(f => f.on)) return; let person; if (/^p\d+$/.test(c.target)) { person = byKey(c.target); if (!person) return; } else { const arr = c.target === '買方' ? p.work.buyers : p.work.sellers, blank = arr.find(x => !S(x.name) && !S(x.ledgerId) && !S(x.phone) && !S(x.email)); if (blank) person = blank; else { arr.push({ name: '', role: '本人', phone: '' }); person = arr[arr.length - 1]; } } c.fields.forEach(f => { if (f.on) { person[f.key] = f.value; n++; } }); used.push(root.Vue.toRaw(person)); });
        const docs = p.work.v50Reg.docs || [], today = F.isoOf(new Date()), mark = [];
        [['sellers', 'idS'], ['buyers', 'idB']].forEach(([k, id]) => { const l = F.people(p.work[k]); if (l.length && l.every(x => S(x.ledgerId) && S(x.ledgerBirth)) && p.work[k].some(x => used.includes(root.Vue.toRaw(x)))) docs.filter(d => d.id === id && d.status === '未收').forEach(d => { d.status = '已收'; d.date = today; mark.push(d.name); }); });
        if (st.seal && st.sealOn) { const d = docs.filter(x => x.track); d.forEach(x => { x.issued = st.seal.value; if (x.status === '未收') { x.status = '已收'; x.date = today; mark.push(x.name); } }); if (d.length) n++; }
        const text = `已帶入 ${n} 欄${mark.length ? '，並在收件清單勾收：' + [...new Set(mark)].join('、') : ''}。請按上方存檔。`; clear(); st.msg = text; st.open = true; emit('applied');
      };
      return { st, people, keyOf, refresh, onFiles, apply, clear, picked, roc: F.roc, read };
    },
    template: `<div class="flow-infer intake" data-testid="idcard"><b>身分證、印鑑證明影本辨識</b>　<span class="muted">可一次選多張照片或 PDF；只在這台電腦辨識，不上傳、不保存影像</span>
      <div class="flow-bar"><span class="btn filebtn" :class="{primary: !st.cards.length}">{{ st.busy ? '辨識中…' : '選擇影本' }}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple :disabled="st.busy || locked" @change="onFiles" data-testid="idcard-file"></span><button v-if="st.cards.length || st.seal" type="button" class="btn sm" @click="clear">清除</button><span role="status" data-testid="idcard-msg">{{ st.msg }}<template v-if="st.busy && st.pct">　{{ st.pct }}%</template></span></div>
      <p v-for="x in st.warnings" :key="x" class="flow-sm badc">{{ x }}</p>
      <div v-for="c in st.cards" :key="c.key" class="intake-card" :data-testid="'idcard-card-' + c.key">
        <div class="flow-bar"><label class="flow-inline">這是 <select v-model="c.target" @change="refresh(c)" :disabled="locked" :data-testid="'idcard-target-' + c.key"><option value="">請指定</option><option v-for="r in people()" :key="keyOf(r.person)" :value="keyOf(r.person)">{{ r.side }}　{{ r.person.name || '（未填姓名）' }}</option><option value="賣方">新增一位賣方</option><option value="買方">新增一位買方</option></select></label><span :class="c.bad ? 'badc' : 'muted'">{{ c.why }}</span><span v-for="x in c.review" :key="x" class="flow-pill warn">{{ x }}</span></div>
        <div class="tw"><table class="props" style="min-width:620px"><thead><tr><th>帶入</th><th>欄位</th><th>辨識結果（可改）</th><th>影本截圖</th><th>目前</th></tr></thead><tbody><tr v-for="f in c.fields" :key="f.k" :class="f.state === 'diff' ? 'intake-diff' : ''"><td><input type="checkbox" v-model="f.on" :disabled="!c.target || f.state === 'same' || locked" style="width:18px;min-width:18px" :aria-label="'帶入' + f.label" :data-testid="'idcard-on-' + c.key + '-' + f.k"></td><td>{{ f.label }}<span v-if="f.k === 'id'" :class="f.ok ? 'okc' : 'badc'">{{ f.ok ? ' ✓' : ' 檢查碼不符' }}</span></td><td><roc-date v-if="f.k === 'birth'" v-model="f.value" :disabled="locked" :aria-label="f.label" :data-testid="'idcard-val-' + c.key + '-' + f.k"></roc-date><input v-else v-model="f.value" :disabled="locked" :aria-label="f.label" :data-testid="'idcard-val-' + c.key + '-' + f.k"></td><td><img v-if="f.crop" :src="f.crop" :alt="f.label + '截圖'" style="max-width:260px;max-height:56px"></td><td>{{ f.k === 'birth' && f.now ? roc(f.now) : f.now || '（空白）' }}<span v-if="f.state === 'same'" class="okc"> 相同</span><span v-if="f.state === 'diff'" class="badc"> 不同，勾了才會改</span></td></tr></tbody></table></div></div>
      <label v-if="st.seal" class="flow-inline"><input type="checkbox" v-model="st.sealOn" :disabled="locked" data-testid="idcard-seal"> 印鑑證明核發日 {{ roc(st.seal.value) }}，寫入收件清單 <img v-if="st.seal.crop" :src="st.seal.crop" alt="核發日期截圖" style="max-height:40px"></label>
      <div v-if="(st.cards.length || st.seal) && !st.busy" class="flow-bar"><label class="flow-inline"><input type="checkbox" v-model="st.reviewed" :disabled="locked" data-testid="idcard-reviewed"> 我已對照影本</label><button type="button" class="btn primary" :disabled="!st.reviewed || !picked || locked" @click="apply" data-testid="idcard-apply">帶入勾選的欄位</button></div></div>`
  };

  const idb = { open: () => new Promise((ok, no) => { const r = indexedDB.open('hg-desk-flow', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), get: async k => { try { const d = await idb.open(); return await new Promise(ok => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } }, set: async (k, v) => { try { const d = await idb.open(); d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) {} } };
  const Kcku = {
    props: ['work', 'cases', 'locked'], emits: ['loaded', 'applied'],
    setup(p, { emit }) {
      const msg = ref(''), busy = ref(false), dir = ref(null), canDir = !!window.showDirectoryPicker, sel = ref(-1), items = ref([]);
      const NAME = /^(KUMAIN|BIDNO|SIDNO|KUTP1|KUTPA)\.DBF$/i;
      const take = async files => { busy.value = true; msg.value = '讀取中…'; try { const got = {}; for (const f of files) { const m = f.name.match(NAME); if (m) got[m[1].toUpperCase()] = await f.arrayBuffer(); } const list = K.load(got); emit('loaded', list); const last = list.map(c => c.date).filter(Boolean).sort().pop(); msg.value = `已讀取 ${list.length} 件${last ? '，最近一件 ' + F.roc(last) : ''}。`; } catch (e) { msg.value = '讀取失敗：' + (e && e.message || e); } finally { busy.value = false; } };
      const fromDir = async () => { const out = []; for await (const [name, h] of dir.value.entries()) if (h.kind === 'file' && NAME.test(name)) out.push(await h.getFile()); await take(out); };
      const pick = async () => { try { dir.value = await window.showDirectoryPicker({ id: 'hgkcku', mode: 'read' }); await idb.set('kckuDir', dir.value); await fromDir(); } catch (e) { if (e && e.name !== 'AbortError') msg.value = '無法開啟資料夾：' + (e.message || e) + '。可改用「選檔案」。'; } };
      const again = async () => { try { if (await dir.value.requestPermission({ mode: 'read' }) === 'granted') await fromDir(); } catch (e) { msg.value = '無法讀取資料夾，請重新選擇。'; } };
      const onFiles = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) take(l); };
      onMounted(async () => { if (!canDir || (p.cases && p.cases.length)) return; const d = await idb.get('kckuDir'); if (!d) return; dir.value = d; try { if (await d.queryPermission({ mode: 'read' }) === 'granted') await fromDir(); } catch (e) {} });
      const found = computed(() => p.cases && p.cases.length ? K.match(p.work, p.cases) : []);
      const open = i => { sel.value = i; items.value = i < 0 ? [] : K.plan(p.work, found.value[i].c); };
      watch(() => p.work, () => open(-1)); watch(() => p.cases, () => open(found.value.length === 1 ? 0 : -1));
      const picked = computed(() => items.value.filter(x => x.on && x.state !== 'stop').length), STATE = { fill: '空白，可帶入', diff: '與目前不同', add: '新增', stop: '不帶入' };
      const apply = () => { const n = K.apply(items.value); open(-1); msg.value = `已帶入 ${n} 項，請核對後按上方存檔。`; emit('applied'); };
      return { msg, busy, dir, canDir, pick, again, onFiles, found, sel, open, items, picked, apply, STATE, roc: F.roc, names: l => l.map(x => x.name).join('、') };
    },
    template: `<details class="flow-infer intake" data-testid="kcku" :open="!!(cases && cases.length)"><summary><b>從顧代書帶入</b>　<span class="muted">已在顧代書打過的證號、出生、住址、面積、持分、前次移轉，選它的資料夾就能帶進來（只讀，不改顧代書）</span></summary>
      <div class="flow-bar"><button v-if="canDir" type="button" class="btn" :class="{primary: !(cases && cases.length)}" :disabled="busy || locked" @click="pick" data-testid="kcku-dir">{{ dir ? '換資料夾' : '選擇顧代書資料夾（C:\\\\KCKU）' }}</button><button v-if="dir && !(cases && cases.length)" type="button" class="btn" :disabled="busy" @click="again">讀取「{{ dir.name }}」</button><span class="btn filebtn">選檔案（5 個 DBF）<input type="file" accept=".dbf,.DBF" multiple :disabled="busy || locked" @change="onFiles" data-testid="kcku-file"></span><span role="status" data-testid="kcku-msg">{{ msg }}</span></div>
      <template v-if="cases && cases.length"><p v-if="!found.length" class="muted">顧代書裡沒有找到地建號或買賣雙方相同的案件。</p>
      <div v-for="(m, i) in found" :key="m.c.key + i" class="flow-bar"><button type="button" class="btn sm" :class="{primary: sel === i}" :disabled="locked" @click="open(i)" :data-testid="'kcku-pick-' + i">{{ sel === i ? '已選' : '看內容' }}</button><span>{{ m.c.type || m.c.event }}　{{ roc(m.c.date) }}　{{ names(m.c.sellers) }} → {{ names(m.c.buyers) }}　<b class="okc">{{ m.why }}</b></span></div>
      <div v-if="sel >= 0"><p v-if="!items.length" class="okc">本案資料已齊，沒有可帶入的項目。</p><div v-else class="tw"><table class="props" style="min-width:680px" data-testid="kcku-items"><thead><tr><th>帶入</th><th>對象</th><th>欄位</th><th>顧代書</th><th>目前</th><th>狀態</th></tr></thead><tbody><tr v-for="x in items" :key="x.id" :class="x.state === 'diff' || x.state === 'stop' ? 'intake-diff' : ''"><td><input type="checkbox" v-model="x.on" :disabled="x.state === 'stop' || locked" style="width:18px;min-width:18px" :aria-label="'帶入 ' + x.group + x.label"></td><td>{{ x.group }}</td><td>{{ x.label }}</td><td>{{ /日$|日期$/.test(x.label) ? roc(x.value) : x.value }}</td><td>{{ /日$|日期$/.test(x.label) && x.now ? roc(x.now) : x.now || '（空白）' }}</td><td>{{ STATE[x.state] }}</td></tr></tbody></table></div>
      <div v-if="items.length" class="flow-bar"><button type="button" class="btn primary" :disabled="!picked || locked" @click="apply" data-testid="kcku-apply">帶入勾選的 {{ picked }} 項</button><span class="muted">「不同」與「新增」預設不勾，請確認後再勾。面積、持分請對照最新謄本。</span></div></div></template></details>`
  };
  root.HGIntakeUI = { IdCard, Kcku };
})(window);
