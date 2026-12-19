/* 地方稅申報：一鍵產生官方「整批案件上傳（代書軟體）」檔案（D26，Claude 2026-11-29）；另保留逐欄複製與填報資料。
   產檔與檢查都在 hg-filing-tax.js，這裡只有畫面。所有資料只在這台電腦處理。 */
(function (root) {
  'use strict';
  const FT = root.HGFilingTax;
  const text = value => String(value ?? '').trim();
  const array = value => Array.isArray(value) ? value : [];
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  function people(list) {
    const identityFields = ['name','ledgerId','ledgerBirth','ledgerHome','taxMailAddress','phone','email','v50Share','representative'];
    return array(list).filter(p => object(p) && identityFields.some(k => text(p[k])));
  }
  function agencyFields(agency) {
    const key = agency.mode === 'dual' ? agency.roles?.tax : 'primary';
    if (!['primary','secondary'].includes(key) || !agency.verified?.tax) return null;
    const name = text(agency[key]), profile = agency.profiles?.[key] || {};
    if (!name) return null;
    return { AGENT_NM:name, AGENT_ADD:profile.address, AGENT_TEL:profile.phone, AGENT_TEL_NO:profile.phone, AGT_IDN:profile.id, AGENT_IDN_BAN:profile.id };
  }
  function propertyName(p) {
    return [p.city,p.district,p.section,p.subSection,p.number && p.number + (p.kind === '土地' ? '地號' : '建號'),p.address].map(text).filter(Boolean).join(' ');
  }
  function worksheetSections(work,agency) {
    const reg = work.v50Reg || {}, groups = [];
    function section(category,title,target,detail,pairs,refs=[]) {
      groups.push({category,title,target,detail:text(detail),refs,
        fields:pairs.map(([label,value])=>({label,value:text(value)}))});
    }
    section('本案','本案',work,'', [['案件／標的',work.propertyName || work.address],['登記原因',reg.type || work.ledgerService],['公契立約日期',reg.contractDate]]);
    const agent = agencyFields(agency);
    section('本案','本案報稅分工',agency,'', [['實際受任人',agent?.AGENT_NM],['身分編號',agent?.AGT_IDN],['地址',agent?.AGENT_ADD],['電話',agent?.AGENT_TEL]]);
    for (const [caption,list] of [['原所有權人側',people(work.sellers)],['新所有權人側',people(work.buyers)]]) {
      list.forEach((p,i) => section('當事人',caption + ' ' + (i+1),p,p.name, [['與本案關係',p.role],['姓名／名稱',p.name],['身分編號',p.ledgerId],
        ['出生日期',p.ledgerBirth],['戶籍／登記地址',p.ledgerHome],['通訊地址',p.taxMailAddress],['電話',p.phone],['電子郵件',p.email],['移轉持分',p.v50Share]]));
    }
    const properties = array(work.v50Props).filter(object);
    const singleParcel = properties.filter(p => p.kind === '土地').length === 1;
    for (const [i,p] of properties.entries()) {
      const kind = p.common ? '共有部分' : p.kind || '標的';
      const rows = [['坐落',propertyName(p)],['縣市',p.city],['鄉鎮市區',p.district],['段',p.section],['小段',p.subSection],
        [p.kind==='土地'?'地號':'建號',p.number],['移轉持分',p.transferShare],['登載面積（㎡）',p.kind === '建物' ? p.mainArea || p.area : p.area]];
      if (p.kind === '土地') {
        const d = p.landDraft || {};
        rows.push(['受理分局',d.branch ?? (singleParcel ? reg.taxDraft?.land?.branch : '')],['本次移轉原因',d.reason ?? (singleParcel ? reg.taxDraft?.land?.reason : '')],
          ['本筆契約金額（元）',d.contractAmount],['移轉面積（㎡）',d.transferArea],['前次移轉日期',d.previousDate],
          ['前次現值／原規定地價（元／㎡）',d.previousUnitValue],['申報移轉現值方式',d.declaredMode],['申報單價（元／㎡）',d.declaredUnitValue]);
      } else if (p.common) rows.push(['所屬主建號',p.commonOf]);
      else {
        const d = p.deedDraft || {};
        rows.push(['建物登記門牌',p.address],['附屬建物合計（㎡）',p.attachedArea],['稅籍編號',d.taxNo],['稅單所載門牌',d.houseAddress],['契稅契別',d.caseType],['契約移轉價格（元）',d.transferPrice],['申報日期',d.filingDate]);
      }
      const refs = root.HGDeskTax?.taxSources(work,p).refs || [];
      section(kind,kind + ' ' + (i+1),p,propertyName(p),rows,refs);
    }
    return groups;
  }
  function worksheet(work,agency) {
    const lines=['臺南不動產移轉｜地方稅人工填報資料','請依原件逐欄核對後，在官方入口填報。'];
    for(const group of worksheetSections(work,agency)){
      lines.push('',group.title,...group.fields.map(f=>f.label+'：'+(f.value||'待核對')));
      if(group.refs.length)lines.push('謄本核對資料',...group.refs);
    }
    return lines.join('\r\n') + '\r\n';
  }
  function download(content, filename, type) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const a = document.createElement('a');
    try {
      a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const OPEN = 'https://net.tax.nat.gov.tw/PLRX/Lrx200d01/index.html';
  const QUICK_START = 'https://net.tax.nat.gov.tw/PLRX/Lrx200d01/quickStart.html';
  const component = {
    props:{work:{type:Object,required:true},agency:{type:Object,required:true},confirmable:Boolean}, emits:['prepared','jump','confirm','agency','receipt'],
    setup(props,{emit}) {
      const templates = Vue.ref(FT.loadTemplates()), busy = Vue.ref(false), msg = Vue.ref(''), done = Vue.shallowRef(null);
      const result = Vue.computed(() => FT.plan(props.work,props.agency,{templates:templates.value}));
      const opt = Vue.computed(() => FT.options(props.work));
      const panel = Vue.ref(null), signed = Vue.ref(null), stamp = Vue.ref(0);
      const acked = Vue.computed(() => result.value.ok && signed.value === stamp.value);
      const setOpt = (k,v) => { const o = props.work.v50Reg.online, d = o.tax ||= {}; d.filing = {...(d.filing || {}),[k]:v}; };
      const lands = Vue.computed(() => array(props.work.v50Props).filter(p => object(p) && p.kind === '土地')), builds = Vue.computed(() => array(props.work.v50Props).filter(p => object(p) && p.kind === '建物' && !p.common));
      const owners = Vue.computed(() => people(props.work.sellers).filter(p => p.role !== '代理人').map(p => text(p.name)).filter(Boolean));
      const at = prefix => result.value.errors.filter(e => e.at === prefix || e.at.startsWith(prefix + '-'));
      const JUMP = {parties:['desk-parties','編輯當事人'],props:['desk-props','編輯標的明細'],type:['d14-type','核對登記原因'],reason:['d9-taxes','核對稅務資料'],contract:['desk-contract-date','填公契立約日']};
      const taxAgent = Vue.computed(() => props.agency[props.agency.mode === 'dual' ? props.agency.roles?.tax : 'primary']);
      // 開啟目標欄位以及包住它的摺疊區。只搜尋本元件，避免同名控制項跑到別案。
      async function go(id) {
        if (['agency','receipt'].includes(id)) { emit(id); return; }
        if (Object.values(JUMP).some(([target]) => target === id) || id === 'desk-kcku') { emit('jump',id); return; }
        await Vue.nextTick();
        const target = panel.value?.querySelector('[data-testid="' + id + '"]');
        if (!target) return;
        for (let item = target; item && item !== panel.value; item = item.parentElement) {
          if (item.tagName === 'DETAILS') item.open = true;
        }
        const control = target.matches('input,select,button,a,summary') ? target : target.querySelector('summary,input,select,button,a');
        (control || target).focus({preventScroll:true});
        target.scrollIntoView({block:'center'});
      }
      // D31：登記原因空白時，沿用背表帶入（HGInfer.typeOf）的推測；只建議申報檔支援的買賣、贈與
      function setHouse(b){const value=housePrice(b);if(!value||text(b.deedDraft?.transferPrice)||!FT.known(b,props.work.v50Props)||!confirm('確認本戶公契建物價為 '+value+' 元，與依持分換算的評定現值相符？'))return;deed(b,'transferPrice',value);}
      function inferType() {
        try {
          const I = typeof window !== 'undefined' ? window.HGInfer : null, w = props.work || {};
          if (!I || text(w.v50Reg?.type) || text(w.ledgerService)) return null;
          const t = I.typeOf(null, w);
          return t && t.type && /^(買賣|贈與|夫妻贈與)$/.test(t.type) && t.why ? t : null;
        } catch (e) { return null; }
      }
      // D32：公契立約日期的候選＝背表的用印日、簽約日（只列出，不猜哪一天）
      const roc = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(iso)); return m ? (Number(m[1]) - 1911) + '/' + m[2] + '/' + m[3] : ''; };
      function contractChoices() {
        const w = props.work || {}, out = [];
        for (const [label, v] of [['用印日', w.sealDate], ['簽約日', w.contractDate]]) { const iso = text(v); if (roc(iso) && !out.some(c => c.value === iso)) out.push({key:'contract',value:iso,label:'公契日期＝' + label + ' ' + roc(iso)}); }
        return out;
      }
      // D32：本案地政士候選（單一地政士、還沒選時才給）
      function agentChoices() {
        const a = props.work?.v50Reg?.online?.agency;
        if (!a || a.mode === 'dual' || text(a.primary)) return [];
        let names = []; try { names = typeof window !== 'undefined' && typeof window.HGDeskScriveners === 'function' ? window.HGDeskScriveners() : []; } catch (e) { names = []; }
        return names.slice(0, 4).map(n => ({key:'agent',value:n,label:'本案地政士：' + n}));
      }
      // 提示上的一鍵選擇：只改畫面上的案件資料，存檔後才生效
      function pick(c) {
        if (!c) return;
        if (c.key === 'zone' && FT.ZONES.includes(c.value)) setOpt('zone', c.value);
        if (c.key === 'type' && /^(買賣|贈與|夫妻贈與)$/.test(c.value) && props.work.v50Reg && !text(props.work.v50Reg.type)) props.work.v50Reg.type = c.value;
        if (c.key === 'contract' && /^\d{4}-\d{2}-\d{2}$/.test(c.value) && props.work.v50Reg && !text(props.work.v50Reg.contractDate)) props.work.v50Reg.contractDate = c.value;
        if (c.key === 'agent' && text(c.value)) { const a = props.work.v50Reg?.online?.agency; if (a && a.mode !== 'dual' && !text(a.primary)) { a.primary = text(c.value); a.roles ||= {}; a.roles.tax ||= 'primary'; } }
      }
      function actionFor(e) {
        if (!e) return ['d12-copy-panel','開啟逐筆填報資料'];
        if (JUMP[e.at]) return JUMP[e.at];
        if (e.at === 'agent') return ['agency','核對承辦與委任'];
        if (e.at === 'zone') return ['d27-zone','選土地類別'];
        if (e.at === 'annex') return ['d26-annex','核對契稅附聯'];
        if (e.at === 'template') return ['d26-calibrate','用已受理的同類 ZIP 校準'];
        const land = /^land(\d+)(?:-(unit|prior))?$/.exec(e.at);
        if (land) {
          if (land[2] === 'unit') return ['d26-unit-' + land[1],'填公告土地現值'];
          if (land[2] === 'prior') {
            const row = Number(/前次移轉第 (\d+) 列/.exec(e.text)?.[1] || 1) - 1;
            const field = /請選原所有權人/.test(e.text) ? 'owner' : /持分/.test(e.text) ? 'share' : /單價/.test(e.text) && !/年月/.test(e.text) ? 'prior' : 'ym';
            return ['d26-' + field + '-' + land[1] + '-' + row,'核對前次移轉'];
          }
          return JUMP.reason;
        }
        const b = /^build(\d+)-(tax|addr|price|floor|struct)$/.exec(e.at);
        if (b) {
          const fields = {tax:['taxno','填房屋稅籍編號'],addr:['address','核對房屋坐落'],price:['price','填公契建物價'],floor:['floor','核對各層面積'],struct:['struct','選建物構造']};
          const row = Number(/第 (\d+) 層/.exec(e.text)?.[1] || 1) - 1;
          return ['d26-' + fields[b[2]][0] + '-' + b[1] + (b[2] === 'floor' ? '-' + row : ''),fields[b[2]][1]];
        }
        return ['d12-copy-panel','開啟逐筆填報資料'];
      }
      // 前次移轉、各層面積：沒改過時顯示謄本帶入值，一改就把整組存進本案
      const priorView = p => { const own = p.landDraft?.prior; if (Array.isArray(own) && own.length) return own; const r = FT.priorRows(props.work,p); return r.length ? r : [{owner:owners.value.length === 1 ? owners.value[0] : '',ym:'',unit:'',share:''}]; };
      const priorSet = (p,i,k,v) => { const rows = priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})); rows[i][k] = v; (p.landDraft ||= {}).prior = rows; };
      const priorAdd = p => { (p.landDraft ||= {}).prior = [...priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})),{owner:'',ym:'',unit:'',share:''}]; };
      const priorDel = (p,i) => { const rows = priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})); rows.splice(i,1); (p.landDraft ||= {}).prior = rows; };
      const floorView = b => { const own = b.deedDraft?.floorRows; if (Array.isArray(own) && own.length) return own; const r = FT.floorRows(b); return r.length ? r : [{label:'',area:''}]; };
      const floorSet = (b,i,k,v) => { const rows = floorView(b).map(r => ({...r})); rows[i][k] = v; (b.deedDraft ||= {}).floorRows = rows; };
      const floorAdd = b => { (b.deedDraft ||= {}).floorRows = [...floorView(b).map(r => ({...r})),{label:'',area:''}]; };
      const floorDel = (b,i) => { const rows = floorView(b).map(r => ({...r})); rows.splice(i,1); (b.deedDraft ||= {}).floorRows = rows; };
      const deed = (b,k,v) => { (b.deedDraft ||= {})[k] = v; };
      // 公契建物價＝房屋評定現值×移轉持分（無條件捨去到元）；按了才帶
      const housePrice = b => { const f = FT.share(b.transferShare), v = text(b.houseValue).replace(/,/g,''); return f && /^\d+$/.test(v) && Number(v) ? String(BigInt(v) * f[0] / f[1]) : ''; };
      const rocYm = v => { const m = /^(\d{4})-(\d\d)/.exec(text(v)); return m ? (Number(m[1]) - 1911) + '年' + Number(m[2]) + '月' : text(v); };
      async function make() {
        if (busy.value || !acked.value) return;
        const version = stamp.value;
        busy.value = true; msg.value = '';
        try {
          const r = await FT.build(props.work,props.agency,{templates:templates.value,acknowledged:acked.value});
          for (let i = 0; i < r.packages.length; i++) {
            if (i) await new Promise(f => setTimeout(f,400));
            if (version !== stamp.value) return;
            const p = r.packages[i]; download(p.bytes,p.filename,'application/zip');
          }
          const names = r.packages.map(p => p.filename);
          done.value = r.packages; msg.value = '已產生 ' + names.join('、') + '。程式已讀回檔案，逐欄核對本案產出的內容。';
          emit('prepared',names.join('、'));
        } catch (e) { if (version === stamp.value) msg.value = '產檔未完成：' + e.message; } finally { busy.value = false; }
      }
      function downloadDistrict(index) {
        const p = done.value?.[index];
        if (p) download(p.bytes,p.filename,'application/zip');
      }
      function makeSheet() {
        try { download('\uFEFF' + worksheet(props.work,props.agency),'本案-地方稅填報資料.txt','text/plain;charset=utf-8'); msg.value = '已下載逐筆填報資料，用畢請刪除。'; } catch (e) { msg.value = e.message; }
      }
      // 校準
      const cal = Vue.reactive({report:null,error:'',busy:false,reason:'',use:'',annex:'',saved:'',accepted:false});
      const comparisonByDistrict = Vue.shallowReactive(new Map());
      const comparisons = Vue.computed(() => result.value.packages.map((p,index) => {
        const key = FT.districtKey(p);
        const state = comparisonByDistrict.get(key);
        return {key, index, label:p.town.city + p.town.town, report:state?.report, error:state?.error, busy:state?.busy};
      }));
      const comparedCount = Vue.computed(() => comparisons.value.filter(c => c.report?.same && !c.report.workbenchNaming).length);
      async function compareCase(event,key) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !result.value.ok) return;
        const state = Vue.reactive({report:null,error:'',busy:false});
        comparisonByDistrict.set(key,state);
        if (file.size > 10 * 1024 * 1024) { state.error = '請選 10 MB 以內的 ZIP。'; return; }
        state.busy = true;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (comparisonByDistrict.get(key) !== state) return;
          state.report = await FT.diffCase(bytes,props.work,props.agency,{templates:templates.value,districtKey:key});
        } catch (e) { state.error = e.message; }
        finally { state.busy = false; }
      }
      async function calibrate(event) {
        const file = event.target.files?.[0]; event.target.value = ''; Object.assign(cal,{report:null,error:'',saved:'',reason:'',use:'',annex:'',accepted:false}); if (!file) return;
        if (file.size > 10 * 1024 * 1024) { cal.error = '請選 10 MB 以內的 ZIP。'; return; }
        cal.busy = true; try { cal.report = await FT.learn(new Uint8Array(await file.arrayBuffer())); } catch (e) { cal.error = e.message; } finally { cal.busy = false; }
      }
      const diff = Vue.computed(() => cal.report && cal.reason && cal.use ? FT.compare(cal.report,cal.reason,cal.use) : null);
      const usable = Vue.computed(() => cal.report && cal.reason && cal.use ? FT.toTemplate(cal.report,cal.reason,cal.use,'').usable : false);
      function saveTemplate() {
        const d = new Date(), when = [d.getFullYear(),String(d.getMonth() + 1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'), t = FT.toTemplate(cal.report,cal.reason,cal.use,when), next = {...templates.value,[t.key]:t};
        if (cal.annex && cal.report.annexCode) next.annex = {...(next.annex || {}),[cal.annex]:cal.report.annexCode};
        const ok = FT.saveTemplates(next); templates.value = FT.cleanTemplates(next); cal.saved = (ok ? '已記在這台電腦：' : '這次先記住（瀏覽器不允許保存，關閉後要重選）：') + cal.reason + '・' + cal.use + (cal.annex && cal.report.annexCode ? '、附聯「' + cal.annex + '」' : '') + '。只保留代碼，沒有任何個人資料。'; cal.report = null;
      }
      function forget(k) { const next = {...templates.value}; delete next[k]; FT.saveTemplates(next); templates.value = FT.cleanTemplates(next); }
      const learned = Vue.computed(() => Object.keys(templates.value).filter(k => k !== 'annex'));
      // 逐欄複製（沿用）
      const sheet = Vue.computed(() => worksheetSections(props.work,props.agency)), categories = Vue.computed(() => [...new Set(sheet.value.map(g => g.category))]);
      const chosen = Vue.shallowRef(null), selected = Vue.computed(() => sheet.value.find(g => g.target === chosen.value) || null), copyMessage = Vue.ref(''), copyFallback = Vue.ref(''), copyInput = Vue.ref(null); let copyVersion = 0;
      function clearCopy() { copyVersion++; copyMessage.value = ''; copyFallback.value = ''; }
      function choose(index) { clearCopy(); chosen.value = sheet.value[index]?.target ?? null; }
      async function copyField(field) {
        const group = selected.value; if (!group?.fields.includes(field) || !field.value) return; clearCopy(); const version = copyVersion;
        try { await navigator.clipboard.writeText(field.value); if (version === copyVersion) copyMessage.value = '已複製' + field.label + '。'; }
        catch { if (version !== copyVersion) return; copyFallback.value = field.value; copyMessage.value = '已選取' + field.label + '，請按 Ctrl+C、⌘C 或長按複製。'; await Vue.nextTick(); if (version === copyVersion) { copyInput.value?.focus(); copyInput.value?.select(); } }
      }
      function invalidate() {
        stamp.value++; signed.value = null; done.value = null; msg.value = '';
        comparisonByDistrict.clear();
      }
      Vue.watch(result,invalidate,{flush:'sync'});
      Vue.watch(selected,clearCopy,{flush:'sync'}); Vue.onBeforeUnmount(() => { invalidate(); clearCopy(); });
      const contents = Vue.computed(() => [...new Set(result.value.packages.flatMap(p => p.files.map(f => f.kind)))].join('、'));
      const next = Vue.computed(() => {
        const r = result.value;
        const hard = r.errors.find(e => e.at === 'manual' || e.at === 'bug' ||
          (e.at === 'type' && (text(props.work.v50Reg?.type) || text(props.work.ledgerService))));
        if (hard) return {title:'本案請改在官網逐筆填報',info:hard.text,action:['d12-copy-panel','開啟本案逐筆填報資料']};
        if (!r.ok) {
          const issue = r.errors[0];
          if (issue?.at === 'type') { const t = inferType(); if (t) return {title:'先確認登記原因',info:'背表看起來是「' + t.type + '」（依據：' + t.why + '）。是的話按「用「' + t.type + '」」；不是的話按「核對登記原因」自己選。改完請存檔。',action:JUMP.type,choices:[{key:'type',value:t.type,label:'用「' + t.type + '」'}]}; }
          if (issue?.at === 'contract') { const cs = contractChoices(); if (cs.length) return {title:'先填公契立約日期',info:'公契立約日期要和公契上寫的一樣（土增稅、契稅的訂約日，也用來算申報期限）。請看公契，日期相同就按；都不是就按「填公契立約日」自己填。選完請存檔。',action:JUMP.contract,choices:cs}; }
          if (issue?.at === 'agent' && /確認報稅的地政士/.test(issue.text)) { const as = agentChoices(); if (as.length) return {title:'先選本案地政士',info:'選這件由哪位地政士申報。公司裡有人存過這位地政士的證號、住址、電話，會自動帶入；第一次請在「承辦與委任」填一次，之後全公司沿用。選完請存檔。',action:['agency','核對承辦與委任'],choices:as}; }
          if (issue?.at === 'zone') return {title:'先選土地類別',info:'看謄本土地標示部的「使用分區」：空白多為都市土地；寫特定農業區、一般農業區、鄉村區、山坡地保育區等，是非都市土地。不確定可申請土地使用分區證明。選完請存檔。',action:['d27-zone','到申報選項修改'],choices:FT.ZONES.map(z => ({key:'zone',value:z,label:z}))};
          return {title:issue?.at === 'template' ? '先核對本案類別的申報代碼' : '先補齊本案資料',info:issue?.text || '目前沒有可產生的申報檔。',action:actionFor(issue)};
        }
        const mismatch = comparisons.value.find(c => c.report && !c.report.same);
        if (mismatch) return {title:'先釐清同案 ZIP 的差異',info:mismatch.label + '的 ZIP 有差異。請確認選到同區同案檔，依差異核對原件。',action:['d27-compare','查看差異欄位']};
        if (!acked.value) return {title:'核對本案申報內容',info:'本案預計產生 ' + r.packages.length + ' 個 ZIP，包含' + contents.value + '。',action:['d28-review','查看內容並核對申報選項']};
        if (!done.value) return {title:'可以產生本案試用 ZIP',info:'已核對申報選項。下載前，程式會將產出的 ZIP 讀回並逐欄檢查。',action:['make','產生申報檔（ZIP）']};
        if (comparedCount.value < r.packages.length) return {title:'用顧代書的同案 ZIP 交叉核對',info:'已完成 ' + comparedCount.value + '／' + r.packages.length + ' 區。請在各行政區選顧代書另外匯出的同案 ZIP。',action:['d27-compare','選擇顧代書同案 ZIP']};
        return {title:'同案 ZIP 欄位相同，請承辦核對送件',info:'正式申報由承辦在官網操作。取得官方收件編號後，回來登記回執。',action:['d26-next','查看官網操作與回執']};
      });
      return {panel,go,pick,actionFor,next,contents,taxAgent,comparisons,comparedCount,compareCase,downloadDistrict,signed,stamp,acked,FT,OPEN,QUICK_START,templates,busy,msg,done,result,opt,setOpt,lands,builds,owners,at,priorView,priorSet,priorAdd,priorDel,floorView,floorSet,floorAdd,floorDel,deed,setHouse,housePrice,rocYm,make,makeSheet,cal,calibrate,diff,usable,saveTemplate,forget,learned,seat:FT.seat,unitOf:FT.unitOf,structureOf:FT.structureOf,
        sheet,categories,selected,choose,copyMessage,copyFallback,copyInput,copyField};
    },
    template: `
      <div ref="panel" class="d10-tax-online d26-tax">
        <div class="online-panel" data-testid="d26-tax">
          <section class="d28-tax-guide" aria-label="本案下一步" data-testid="d28-tax-guide">
            <h3 data-testid="d28-tax-next-title">{{next.title}}</h3>
            <p>{{next.info}}</p>
            <p class="d9-actions"><button v-for="c in (next.choices || [])" :key="c.key + c.value" type="button" class="btn primary" @click="pick(c)" :data-testid="'d31-choice-' + c.key + '-' + c.value">{{c.label}}</button><button type="button" :class="next.choices ? 'btn' : 'btn primary'" :disabled="next.action[0]==='make' && busy" @click="next.action[0]==='make' ? make() : go(next.action[0])" data-testid="d28-tax-next">{{next.action[0]==='make' && busy ? '產生中…' : next.action[1]}}</button>
              <button v-if="next.action[0]!=='d12-copy-panel'" type="button" class="btn" @click="go('d12-copy-panel')" data-testid="d28-tax-manual">沒有同案 ZIP？改逐筆填報</button>
              <button v-if="!result.ok && (result.errors.some(e=>e.at==='props'||e.at==='parties'))" type="button" class="mini" @click="go('desk-kcku')" data-testid="d28-tax-import">從顧代書匯入案件資料</button>
            </p>
          </section>
          <p class="note" data-testid="d27-trial">試用檔只在這台電腦產生。檔案自校與同案比對均在本機進行；機關收件以官網回執為準。</p>
          <details v-if="result.errors.length" class="d9-work" data-testid="d28-tax-issues"><summary>本案待處理事項（{{result.errors.length}}）</summary>
            <ul class="flow-auto" data-testid="d26-errors"><li v-for="e in result.errors" :key="e.text">{{e.text}} <button type="button" class="mini" @click="go(actionFor(e)[0])">{{actionFor(e)[1]}}</button></li></ul>
          </details>
          <details class="d9-work" data-testid="d28-tax-data"><summary>編輯申報選項、土地及建物資料</summary>
          <div class="grid2">
            <label>移轉原因<input :value="result.reason || '待確認'" readonly></label>
            <label>土地用途<select :value="opt.use" @change="setOpt('use',$event.target.value)" data-testid="d26-use"><option v-for="u in FT.USES" :key="u">{{u}}</option></select></label>
            <label v-if="lands.length">土地類別（看謄本使用分區）<select :value="opt.zone" @change="setOpt('zone',$event.target.value)" data-testid="d27-zone"><option value="">請選</option><option v-for="z in FT.ZONES" :key="z">{{z}}</option></select></label>
            <label>印花稅<select :value="opt.stamp" @change="setOpt('stamp',$event.target.value)" data-testid="d26-stamp"><option value="separate">隨檔申報（土地、建物分列）</option><option value="none">不隨檔（實貼或另行申報）</option></select></label>
            <label>契稅附聯（房屋使用情形）<select :value="opt.annex" @change="setOpt('annex',$event.target.value)" data-testid="d26-annex"><option value="none">不隨檔（另於官網或臨櫃申報）</option><option v-for="a in FT.ANNEX" :key="a" :value="a">{{a}}{{(templates.annex || {})[a] ? '' : '（要先校準）'}}</option></select></label>
          </div>
          <fieldset v-for="(p,i) in lands" :key="'l'+i" class="d26-item"><legend>土地　{{seat(p) || '未填地號'}}　<span class="flow-pill" :class="at('land'+i).length ? 'err' : 'ok'">{{at('land'+i).length ? '待補 ' + at('land'+i).length : '齊全'}}</span></legend>
            <div class="grid2"><label>公告土地現值（元／㎡）<input inputmode="decimal" :value="unitOf(p)" @input="p.announcedUnit=$event.target.value" :data-testid="'d26-unit-'+i"></label></div>
            <div class="scroll"><table class="d26-table"><caption>前次移轉（每位原所有權人、每次取得一列）</caption><thead><tr><th>原所有權人</th><th>年月</th><th>單價（元／㎡）</th><th>持分（一人一次取得可不填）</th><th></th></tr></thead>
              <tbody><tr v-for="(r,j) in priorView(p)" :key="j">
                <td><select :value="r.owner" aria-label="原所有權人" @change="priorSet(p,j,'owner',$event.target.value)" :data-testid="'d26-owner-'+i+'-'+j"><option value="">請選</option><option v-for="o in owners" :key="o">{{o}}</option></select></td>
                <td><input :value="rocYm(r.ym)" aria-label="前次移轉年月" placeholder="110年3月" @change="priorSet(p,j,'ym',$event.target.value)" :data-testid="'d26-ym-'+i+'-'+j"></td>
                <td><input :value="r.unit" inputmode="decimal" aria-label="前次移轉單價" @change="priorSet(p,j,'unit',$event.target.value)" :data-testid="'d26-prior-'+i+'-'+j"></td>
                <td><input :value="r.share" aria-label="前次取得持分" placeholder="1/2" @change="priorSet(p,j,'share',$event.target.value)" :data-testid="'d26-share-'+i+'-'+j"></td>
                <td><button type="button" class="mini" @click="priorDel(p,j)" :disabled="priorView(p).length < 2">移除</button></td></tr></tbody></table></div>
            <button type="button" class="mini" @click="priorAdd(p)" :data-testid="'d26-prior-add-'+i">＋加一列</button>
            <ul v-if="at('land'+i).length" class="flow-auto"><li v-for="e in at('land'+i)" :key="e.text" class="err">{{e.text}}</li></ul>
          </fieldset>
          <fieldset v-for="(b,i) in builds" :key="'b'+i" class="d26-item"><legend>建物　{{seat(b) || '未填建號'}}　<span class="flow-pill" :class="at('build'+i).length ? 'err' : 'ok'">{{at('build'+i).length ? '待補 ' + at('build'+i).length : '齊全'}}</span></legend>
            <div class="grid2">
              <label>房屋稅籍編號（11 碼）<input inputmode="numeric" :value="b.deedDraft?.taxNo" @input="deed(b,'taxNo',$event.target.value)" :data-testid="'d26-taxno-'+i"></label>
              <label>房屋坐落（同房屋稅單）<input :value="b.deedDraft?.houseAddress" :placeholder="b.address" @input="deed(b,'houseAddress',$event.target.value)" :data-testid="'d26-address-'+i"></label>
              <label>公契建物價（元）<span class="inline"><input inputmode="numeric" :value="b.deedDraft?.transferPrice" @input="deed(b,'transferPrice',$event.target.value)" :data-testid="'d26-price-'+i"><button v-if="housePrice(b) && !String(b.deedDraft?.transferPrice??'').trim()" type="button" class="mini" @click="setHouse(b)">帶評定現值 {{housePrice(b)}}</button></span></label>
              <label>構造（謄本主要建材）<select :value="structureOf(b)" @change="deed(b,'structure',$event.target.value)" :data-testid="'d26-struct-'+i"><option value="">請選</option><option v-for="s in FT.STRUCTURES" :key="s">{{s}}</option></select></label>
            </div>
            <div class="scroll"><table class="d26-table"><caption>各層與附屬建物面積</caption><thead><tr><th>層別／附屬用途</th><th>面積（㎡）</th><th></th></tr></thead><tbody><tr v-for="(r,j) in floorView(b)" :key="j">
              <td><input :value="r.label" aria-label="層別或附屬用途" placeholder="五層、陽台" @change="floorSet(b,j,'label',$event.target.value)" :data-testid="'d26-floor-'+i+'-'+j"></td><td><input :value="r.area" inputmode="decimal" aria-label="面積" @change="floorSet(b,j,'area',$event.target.value)" :data-testid="'d26-farea-'+i+'-'+j"></td><td><button type="button" class="mini" @click="floorDel(b,j)" :disabled="floorView(b).length < 2">移除</button></td></tr></tbody></table></div>
            <button type="button" class="mini" @click="floorAdd(b)">＋加一列</button>
            <ul v-if="at('build'+i).length" class="flow-auto"><li v-for="e in at('build'+i)" :key="e.text" class="err">{{e.text}}</li></ul>
          </fieldset>
          <label v-if="confirmable && !agency.verified?.tax" class="online-check" data-testid="d26-confirm"><input type="checkbox" :checked="false" @change="$emit('confirm',$event.target.checked)"> 已依委任文件核對本案報稅承辦人（{{taxAgent}}）及申報範圍</label>
          </details>
          <details class="d9-work" data-testid="d28-review"><summary>{{result.ok ? '核對本案申報內容並產生 ZIP' : '查看目前已整理的申報內容'}}</summary>
          <p v-if="!result.ok">本案還有 {{result.errors.length}} 項待處理。以下顯示目前已能整理的資料，補齊後才能核對與產檔。</p>
          <ul v-if="result.warnings.length" class="flow-auto"><li v-for="w in result.warnings" :key="w" class="warn">{{w}}</li></ul>
          <div v-if="result.packages.length" class="d26-item"><b>{{result.ok ? '預計' : '目前可整理'}} {{result.packages.length}} 個 ZIP，內含 {{result.packages.reduce((n,p)=>n+p.files.length,0)}} 個申報明細檔</b>
            <div v-for="p in result.packages" :key="p.town.town"><b>{{p.town.city}}{{p.town.town}}　機關代碼 {{p.town.org}}</b>
              <div v-for="f in p.files" :key="f.name">{{f.kind}}　{{f.label}}　<span v-for="s in f.show" :key="s[0]" class="muted">{{s[0]}} {{s[1]}}　</span></div></div></div>
          <div v-if="result.ok" class="d26-item" data-testid="d27-ack"><b>這份檔案會申報的選項</b><ul><li v-for="x in result.declares" :key="x">{{x}}</li></ul><b>推定的部分（舊申報檔沒有，請上傳前留意）</b><ul><li v-for="x in result.inferred" :key="x">{{x}}</li></ul>
            <label class="online-check"><input type="checkbox" :checked="acked" @change="signed=$event.target.checked?stamp:null" data-testid="d27-ack-box"> 我已核對申報選項與內容，知道格式尚未經機關受理驗證</label></div>
          <p class="d9-actions"><button type="button" class="btn primary" :disabled="!acked || busy" @click="make" data-testid="d26-make">{{busy ? '產生中…' : '產生申報檔（ZIP）'}}</button></p>
          </details>
          <p v-if="msg" role="status" data-testid="d26-msg">{{msg}}</p>
          <details v-if="done" class="d9-work" data-testid="d26-next"><summary>下載檔案及後續送件</summary>
            <ul><li v-for="(p,index) in done" :key="p.filename">{{p.town.city}}{{p.town.town}}　{{p.filename}}　<button class="mini" type="button" @click="downloadDistrict(index)">重新下載這一區</button></li></ul>
            <p>ZIP 含當事人個資，使用後請依事務所規定保管或清除。</p>
            <p v-if="comparedCount < comparisons.length">先核對顧代書同案 ZIP。缺少可比對檔案時，可改在官網逐筆填報。</p>
            <p>已核准的報稅代理人登入後，在「不動產移轉申報」選「整批案件上傳」，按「瀏覽」選本區 ZIP，再按「加入」。核對清單的縣市、案件及各稅目件數。「確定申報」會正式送件。一般申報人請選「新案件」逐筆填報。<a :href="QUICK_START" target="_blank" rel="noopener noreferrer">財政部新手上路</a></p>
            <p class="d9-actions"><a :href="OPEN" target="_blank" rel="noopener noreferrer">開啟地方稅網路申報</a><button class="btn" type="button" @click="go('receipt')" data-testid="d28-tax-receipt">登記官方收件編號</button></p>
          </details>
        </div>
        <details class="online-panel" data-testid="d27-compare"><summary>跟顧代書比對同一案的申報 ZIP</summary>
          <p>請選顧代書另外產生的同案「報稅用 ZIP」。在本機比對欄位、順序及內容，差異只顯示欄名。</p>
          <p v-if="!result.ok">本案還有 {{result.errors.length}} 項待處理。<button type="button" class="mini" @click="go(next.action[0])">{{next.action[1]}}</button></p>
          <div v-else>
            <p role="status" data-testid="d27-cmp-count">顧代書同案比對已完成 {{comparedCount}}／{{comparisons.length}} 區。</p>
            <div v-for="c in comparisons" :key="c.key" class="d26-item">
              <p><b>{{c.label}}</b><span v-if="done">　{{done[c.index].filename}}</span></p>
              <label>選擇{{c.label}}的顧代書同案 ZIP <input type="file" accept=".zip,application/zip" @change="compareCase($event,c.key)" :data-testid="c.index ? 'd27-cmp-file-' + c.index : 'd27-cmp-file'"></label>
              <p v-if="c.busy || c.error" role="status">{{c.error || '比對中…'}}</p>
              <p v-else-if="!c.report">待選顧代書同案檔。</p>
              <div v-if="c.report" :data-testid="c.index ? 'd27-cmp-result-' + c.index : 'd27-cmp-result'" role="status">
                <p><b>{{c.report.same ? '本區 ZIP 逐欄比對相同。' : '有差異，請先核對同區同案檔及原件。'}}</b></p>
                <p v-if="c.report.workbenchNaming">檔內使用作業台命名，只列作業台核對結果。請另選顧代書匯出的檔案，才能完成本區交叉核對。</p>
                <ul class="flow-auto"><li v-for="r in c.report.rows" :key="r.name" :class="r.state==='both' && !r.diff.length && !r.extra && !r.missing && r.order ? 'info' : 'warn'">{{r.name}}：{{r.state !== 'both' ? '所選檔案沒有或無法比對' : !r.diff.length && !r.extra && !r.missing && r.order ? '相同' : [r.diff.length ? '內容不同 ' + r.diff.join('、') : '', r.extra ? '所選檔案多 ' + r.extra + ' 欄' : '', r.missing ? '所選檔案少 ' + r.missing + ' 欄' : '', r.order ? '' : '順序不同'].filter(Boolean).join('；')}}</li><li v-if="c.report.only" class="warn">所選 ZIP 另有 {{c.report.only}} 個檔案，作業台沒有。</li></ul>
              </div>
            </div>
          </div>
          <button type="button" class="mini" @click="go('d12-copy-panel')">沒有同案 ZIP 或仍有差異，改用逐筆填報</button>
        </details>
        <details class="online-panel" data-testid="d26-calibrate"><summary>用受理過的申報檔校準（換年度、政府改版、贈與或自用時用）</summary>
          <p>選一份機關已受理的申報 ZIP（顧代書在 C:\\網路報稅）。程式在這台電腦比對格式有沒有改版，並學會這一類的代碼。<b>只記 1～2 個字的代碼，不記姓名、證號、地址、金額，檔案不會上傳。</b></p>
          <label>選擇申報 ZIP <input type="file" accept=".zip,application/zip" @change="calibrate" data-testid="d26-cal-file"></label>
          <p v-if="cal.busy || cal.error" role="status">{{cal.error || '比對中…'}}</p>
          <div v-if="cal.report" data-testid="d26-cal-report">
            <ul class="flow-auto"><li :class="cal.report.header.sameVersion ? 'info' : 'err'">標頭 {{cal.report.header.fields}} 欄，版本 {{cal.report.header.version || '無法判讀'}}（內建 {{FT.FORMAT.version}}）</li>
              <li v-if="cal.report.facts.avm" :class="cal.report.facts.avm.same ? 'info' : 'err'">土地增值稅檔 {{cal.report.files.AVM}} 份：{{cal.report.facts.avm.same ? '欄位與順序相同' : '多 ' + cal.report.facts.avm.extra + ' 欄、少 ' + cal.report.facts.avm.missing + ' 欄'}}；機關代碼{{cal.report.facts.org === null ? '不在內建清單' : cal.report.facts.org ? '相同' : '不同'}}；公契價算法{{cal.report.facts.priceRule ? '相同' : '不同，請核對'}}</li>
              <li v-if="cal.report.facts.cht" :class="cal.report.facts.cht.same ? 'info' : 'err'">契稅檔 {{cal.report.files.CHT}} 份：{{cal.report.facts.cht.same ? '欄位與順序相同' : '多 ' + cal.report.facts.cht.extra + ' 欄、少 ' + cal.report.facts.cht.missing + ' 欄'}}</li>
              <li v-for="x in cal.report.issues" :key="x" class="warn">{{x}}</li></ul>
            <div class="grid2"><label>這份檔案的移轉原因<select v-model="cal.reason" data-testid="d26-cal-reason"><option value="">請選</option><option v-for="r in FT.REASONS" :key="r">{{r}}</option></select></label>
              <label>這份檔案的土地用途<select v-model="cal.use" data-testid="d26-cal-use"><option value="">請選</option><option v-for="u in FT.USES" :key="u">{{u}}</option></select></label>
              <label v-if="cal.report.annexCode">這份檔案的附聯使用情形<select v-model="cal.annex" data-testid="d26-cal-annex"><option value="">不確定（不記）</option><option v-for="a in FT.ANNEX" :key="a">{{a}}</option></select></label></div>
            <p v-if="diff">{{diff.length ? '與內建不同 ' + diff.length + ' 處：' + diff.join('；') : '與內建的代碼完全相同。'}}</p>
            <label class="online-check"><input type="checkbox" v-model="cal.accepted" data-testid="d27-cal-accepted"> 這份檔案機關已受理（有收件編號）</label>
            <button type="button" class="btn" :disabled="!usable || !cal.accepted" @click="saveTemplate" data-testid="d26-cal-save">記住這一類的代碼</button> <span v-if="cal.reason && cal.use && !usable" class="muted">這份檔案的格式不同，不能拿來產檔。</span>
          </div>
          <p v-if="cal.saved" role="status" data-testid="d26-cal-saved">{{cal.saved}}</p>
          <p v-if="learned.length">這台電腦已校準：<span v-for="k in learned" :key="k">{{k.replace('|','・')}}（{{templates[k].when}}）<button type="button" class="mini" @click="forget(k)">移除</button>　</span></p>
          <p class="note">內建格式 {{FT.FORMAT.version}}，{{FT.FORMAT.checked}} 核對（{{FT.FORMAT.verified}}；{{FT.FORMAT.manual}}）。官方沒有公開完整的欄位代碼表；贈與、自用等類別要先校準才會開放產檔。</p>
        </details>
        <details class="online-panel" data-testid="d12-copy-panel"><summary>改在官網逐欄填：複製或下載填報資料</summary>
          <p>一般申報人登入官網後，請開新案件、依原件逐筆填報。批次上傳供已核准的報稅代理人使用。<a :href="QUICK_START" target="_blank" rel="noopener noreferrer">財政部新手上路</a></p>
          <p>取得機關收件編號後，<button type="button" class="mini" @click="go('receipt')" data-testid="d28-manual-receipt">回作業台登記回執</button>。</p>
          <p><button type="button" class="btn sm" @click="makeSheet" data-testid="d10-tax-worksheet">下載逐筆填報資料（文字）</button>　<a :href="OPEN" target="_blank" rel="noopener noreferrer">開啟地方稅網路申報</a></p>
          <label>選擇要填報的當事人或標的
            <select data-testid="d12-copy-group" :value="sheet.indexOf(selected)" @change="choose(Number($event.target.value))"><option value="-1">請選擇資料</option>
              <optgroup v-for="category in categories" :key="category" :label="category"><option v-for="g in sheet.filter(g=>g.category===category)" :key="sheet.indexOf(g)" :value="sheet.indexOf(g)">{{g.title}}{{g.detail?' · '+g.detail:''}}</option></optgroup></select></label>
          <div v-if="selected" data-testid="d12-copy-fields">
            <div v-for="f in selected.fields" :key="f.label" class="d9-actions" :data-copy-label="f.label"><span>{{f.label}}　{{f.value||'待核對'}}</span><button type="button" class="mini" :aria-label="'複製'+f.label" :disabled="!f.value" @click="copyField(f)">複製</button></div>
            <details v-if="selected.refs.length"><summary>謄本原載及試算參考</summary><div v-for="(line,i) in selected.refs" :key="i">{{line}}</div></details>
          </div>
          <p v-if="copyMessage" role="status" data-testid="d12-copy-status">{{copyMessage}}</p>
          <input v-if="copyFallback" ref="copyInput" :value="copyFallback" readonly aria-label="手動複製文字" data-testid="d12-copy-fallback" @focus="$event.target.select()">
        </details>
      </div>`
  };
  root.HGOnlineTax = Object.freeze({component, worksheet, worksheetSections});
})(typeof window === 'object' ? window : globalThis);
