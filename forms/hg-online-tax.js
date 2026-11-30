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
  const component = {
    props:{work:{type:Object,required:true},agency:{type:Object,required:true},confirmable:Boolean}, emits:['prepared','jump','confirm'],
    setup(props,{emit}) {
      const templates = Vue.ref(FT.loadTemplates()), busy = Vue.ref(false), msg = Vue.ref(''), done = Vue.shallowRef(null);
      const result = Vue.computed(() => FT.plan(props.work,props.agency,{templates:templates.value}));
      const opt = Vue.computed(() => FT.options(props.work));
      const signed = Vue.ref(''), stamp = Vue.computed(() => JSON.stringify([result.value.packages.map(p => [p.header,p.files.map(f => f.values)]),result.value.inferred,result.value.declares])), acked = Vue.computed(() => result.value.ok && signed.value === stamp.value);
      const setOpt = (k,v) => { const o = props.work.v50Reg.online, d = o.tax ||= {}; d.filing = {...(d.filing || {}),[k]:v}; };
      const lands = Vue.computed(() => array(props.work.v50Props).filter(p => object(p) && p.kind === '土地')), builds = Vue.computed(() => array(props.work.v50Props).filter(p => object(p) && p.kind === '建物' && !p.common));
      const owners = Vue.computed(() => people(props.work.sellers).filter(p => p.role !== '代理人').map(p => text(p.name)).filter(Boolean));
      const at = prefix => result.value.errors.filter(e => e.at === prefix || e.at.startsWith(prefix + '-'));
      const other = Vue.computed(() => result.value.errors.filter(e => !/^(land|build)\d+/.test(e.at)));
      const JUMP = {parties:['desk-parties','去補當事人'],props:['desk-props','去補標的'],type:['d14-type','去選登記原因'],reason:['d9-taxes','去核對稅務資料'],contract:['desk-contract-date','去補公契立約日']};
      // 前次移轉、各層面積：沒改過時顯示謄本帶入值，一改就把整組存進本案
      const prior = p => FT.priorRows(props.work,p), priorView = p => { const r = prior(p); return r.length ? r : [{owner:owners.value.length === 1 ? owners.value[0] : '',ym:'',unit:'',share:''}]; };
      const priorSet = (p,i,k,v) => { const rows = priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})); rows[i][k] = v; (p.landDraft ||= {}).prior = rows; };
      const priorAdd = p => { (p.landDraft ||= {}).prior = [...priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})),{owner:'',ym:'',unit:'',share:''}]; };
      const priorDel = (p,i) => { const rows = priorView(p).map(r => ({owner:r.owner,ym:r.ym,unit:r.unit,share:r.share})); rows.splice(i,1); (p.landDraft ||= {}).prior = rows; };
      const floorView = b => { const r = FT.floorRows(b); return r.length ? r : [{label:'',area:''}]; };
      const floorSet = (b,i,k,v) => { const rows = floorView(b).map(r => ({...r})); rows[i][k] = v; (b.deedDraft ||= {}).floorRows = rows; };
      const floorAdd = b => { (b.deedDraft ||= {}).floorRows = [...floorView(b).map(r => ({...r})),{label:'',area:''}]; };
      const floorDel = (b,i) => { const rows = floorView(b).map(r => ({...r})); rows.splice(i,1); (b.deedDraft ||= {}).floorRows = rows; };
      const deed = (b,k,v) => { (b.deedDraft ||= {})[k] = v; };
      // 公契建物價＝房屋評定現值×移轉持分（無條件捨去到元）；按了才帶
      const housePrice = b => { const f = FT.share(b.transferShare), v = text(b.houseValue).replace(/,/g,''); return f && /^\d+$/.test(v) && Number(v) ? String(BigInt(v) * f[0] / f[1]) : ''; };
      const rocYm = v => { const m = /^(\d{4})-(\d\d)/.exec(text(v)); return m ? (Number(m[1]) - 1911) + '年' + Number(m[2]) + '月' : text(v); };
      Vue.watch(result,() => { done.value = null; msg.value = ''; });
      async function make() {
        busy.value = true; msg.value = '';
        try {
          const r = await FT.build(props.work,props.agency,{templates:templates.value,acknowledged:acked.value});
          for (const p of r.packages) { download(p.bytes,p.filename,'application/zip'); await new Promise(f => setTimeout(f,400)); }
          const names = r.packages.map(p => p.filename); emit('prepared',names.join('、')); await Vue.nextTick(); done.value = r.packages;
          msg.value = '已產生 ' + names.join('、') + '，並已讀回逐欄比對一致。';
        } catch (e) { msg.value = '沒有產生檔案：' + e.message; } finally { busy.value = false; }
      }
      function makeSheet() {
        try { download('\uFEFF' + worksheet(props.work,props.agency),'本案-地方稅填報資料.txt','text/plain;charset=utf-8'); msg.value = '已下載逐筆填報資料，用畢請刪除。'; } catch (e) { msg.value = e.message; }
      }
      // 校準
      const cal = Vue.reactive({report:null,error:'',busy:false,reason:'',use:'',annex:'',saved:'',accepted:false});
      const cmp = Vue.reactive({result:null,error:'',busy:false});
      async function compareCase(event) {
        const file = event.target.files?.[0]; event.target.value = ''; Object.assign(cmp,{result:null,error:''}); if (!file) return; if (file.size > 10 * 1024 * 1024) { cmp.error = '請選 10 MB 以內的 ZIP。'; return; }
        cmp.busy = true; try { cmp.result = await FT.diffCase(new Uint8Array(await file.arrayBuffer()),props.work,props.agency,{templates:templates.value}); } catch (e) { cmp.error = e.message; } finally { cmp.busy = false; }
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
      Vue.watch(selected,clearCopy,{flush:'sync'}); Vue.onBeforeUnmount(clearCopy);
      Vue.watch(result,() => { cmp.result = null; cmp.error = ''; });
      return {cmp,compareCase,signed,stamp,acked,FT,OPEN,JUMP,templates,busy,msg,done,result,opt,setOpt,lands,builds,owners,at,other,priorView,priorSet,priorAdd,priorDel,floorView,floorSet,floorAdd,floorDel,deed,housePrice,rocYm,make,makeSheet,cal,calibrate,diff,usable,saveTemplate,forget,learned,seat:FT.seat,unitOf:FT.unitOf,structureOf:FT.structureOf,
        sheet,categories,selected,choose,copyMessage,copyFallback,copyInput,copyField};
    },
    template: `
      <div class="d10-tax-online d26-tax">
        <div class="online-panel" data-testid="d26-tax">
          <h3>一鍵產生地方稅申報檔</h3>
          <p class="alert warn" data-testid="d27-trial"><b>試用：這個檔案的格式還沒有機關受理過的紀錄。</b>第一次請先用下方「跟顧代書同一案的檔案比一比」，確認相同再上傳。官網按「確定申報」就是正式申報，上傳前沒有預覽。</p>
          <p>土地增值稅、契稅、印花稅產成一個檔，供官網「整批案件上傳（代書軟體）」使用。代碼、段碼、金額由程式算；檔案只在這台電腦產生，不經過網路。</p>
          <div class="grid2">
            <label>移轉原因<input :value="result.reason || '待確認'" readonly></label>
            <label>土地用途<select :value="opt.use" @change="setOpt('use',$event.target.value)" data-testid="d26-use"><option v-for="u in FT.USES" :key="u">{{u}}</option></select></label>
            <label v-if="lands.length">土地類別（看謄本使用分區）<select :value="opt.zone" @change="setOpt('zone',$event.target.value)" data-testid="d27-zone"><option value="">請選</option><option v-for="z in FT.ZONES" :key="z">{{z}}</option></select></label>
            <label>印花稅<select :value="opt.stamp" @change="setOpt('stamp',$event.target.value)" data-testid="d26-stamp"><option value="separate">一起申報（土地、建物各一張）</option><option value="none">不隨檔（實貼或另行申報）</option></select></label>
            <label>契稅附聯（房屋使用情形）<select :value="opt.annex" @change="setOpt('annex',$event.target.value)" data-testid="d26-annex"><option value="none">不隨檔（另於官網或臨櫃申報）</option><option v-for="a in FT.ANNEX" :key="a" :value="a">{{a}}{{(templates.annex || {})[a] ? '' : '（要先校準）'}}</option></select></label>
          </div>
          <fieldset v-for="(p,i) in lands" :key="'l'+i" class="d26-item"><legend>土地　{{seat(p) || '未填地號'}}　<span class="flow-pill" :class="at('land'+i).length ? 'err' : 'ok'">{{at('land'+i).length ? '待補 ' + at('land'+i).length : '齊全'}}</span></legend>
            <div class="grid2"><label>公告土地現值（元／㎡）<input inputmode="decimal" :value="unitOf(p)" @input="p.announcedUnit=$event.target.value" :data-testid="'d26-unit-'+i"></label></div>
            <div class="scroll"><table class="d26-table"><caption>前次移轉（每位原所有權人、每次取得一列）</caption><thead><tr><th>原所有權人</th><th>年月</th><th>單價（元／㎡）</th><th>持分（一人一次取得可不填）</th><th></th></tr></thead>
              <tbody><tr v-for="(r,j) in priorView(p)" :key="j">
                <td><select :value="r.owner" aria-label="原所有權人" @change="priorSet(p,j,'owner',$event.target.value)"><option value="">請選</option><option v-for="o in owners" :key="o">{{o}}</option></select></td>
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
              <label>房屋坐落（同房屋稅單）<input :value="b.deedDraft?.houseAddress" :placeholder="b.address" @input="deed(b,'houseAddress',$event.target.value)"></label>
              <label>公契建物價（元）<span class="inline"><input inputmode="numeric" :value="b.deedDraft?.transferPrice" @input="deed(b,'transferPrice',$event.target.value)" :data-testid="'d26-price-'+i"><button v-if="housePrice(b) && housePrice(b) !== b.deedDraft?.transferPrice" type="button" class="mini" @click="deed(b,'transferPrice',housePrice(b))">帶評定現值 {{housePrice(b)}}</button></span></label>
              <label>構造（謄本主要建材）<select :value="structureOf(b)" @change="deed(b,'structure',$event.target.value)" :data-testid="'d26-struct-'+i"><option value="">請選</option><option v-for="s in FT.STRUCTURES" :key="s">{{s}}</option></select></label>
            </div>
            <div class="scroll"><table class="d26-table"><caption>各層與附屬建物面積</caption><thead><tr><th>層別／附屬用途</th><th>面積（㎡）</th><th></th></tr></thead><tbody><tr v-for="(r,j) in floorView(b)" :key="j">
              <td><input :value="r.label" aria-label="層別或附屬用途" placeholder="五層、陽台" @change="floorSet(b,j,'label',$event.target.value)" :data-testid="'d26-floor-'+i+'-'+j"></td><td><input :value="r.area" inputmode="decimal" aria-label="面積" @change="floorSet(b,j,'area',$event.target.value)" :data-testid="'d26-farea-'+i+'-'+j"></td><td><button type="button" class="mini" @click="floorDel(b,j)" :disabled="floorView(b).length < 2">移除</button></td></tr></tbody></table></div>
            <button type="button" class="mini" @click="floorAdd(b)">＋加一列</button>
            <ul v-if="at('build'+i).length" class="flow-auto"><li v-for="e in at('build'+i)" :key="e.text" class="err">{{e.text}}</li></ul>
          </fieldset>
          <label v-if="confirmable && !agency.verified?.tax" class="online-check" data-testid="d26-confirm"><input type="checkbox" :checked="false" @change="$emit('confirm',$event.target.checked)"> 已核對本案報稅委任（{{agency.primary}}地政士受雙方委任申報）</label>
          <ul v-if="other.length" class="flow-auto" data-testid="d26-errors"><li v-for="e in other" :key="e.text" class="err">{{e.text}} <button v-if="JUMP[e.at]" type="button" class="mini" @click="$emit('jump',JUMP[e.at][0])">{{JUMP[e.at][1]}}</button></li></ul>
          <ul v-if="result.warnings.length" class="flow-auto"><li v-for="w in result.warnings" :key="w" class="warn">{{w}}</li></ul>
          <details v-if="result.packages.length" class="d9-work"><summary>看這次會產生的內容（{{result.packages.reduce((n,p)=>n+p.files.length,0)}} 個申報檔）</summary>
            <div v-for="p in result.packages" :key="p.town.town"><b>{{p.town.city}}{{p.town.town}}　機關代碼 {{p.town.org}}</b>
              <div v-for="f in p.files" :key="f.name">{{f.kind}}　{{f.label}}　<span v-for="s in f.show" :key="s[0]" class="muted">{{s[0]}} {{s[1]}}　</span></div></div></details>
          <div v-if="result.ok" class="d26-item" data-testid="d27-ack"><b>這份檔案會申報的選項</b><ul><li v-for="x in result.declares" :key="x">{{x}}</li></ul><b>推定的部分（舊申報檔沒有，請上傳前留意）</b><ul><li v-for="x in result.inferred" :key="x">{{x}}</li></ul>
            <label class="online-check"><input type="checkbox" :checked="acked" @change="signed=$event.target.checked?stamp:''" data-testid="d27-ack-box"> 我已核對申報選項與內容，知道格式尚未經機關受理驗證</label></div>
          <p class="d9-actions"><button type="button" class="btn primary" :disabled="!acked || busy" @click="make" data-testid="d26-make">{{busy ? '產生中…' : '產生申報檔（ZIP）'}}</button><span v-if="!result.ok" class="muted">還有 {{result.errors.length}} 項待補</span></p>
          <p v-if="msg" role="status" data-testid="d26-msg">{{msg}}</p>
          <ol v-if="done" class="d26-next" data-testid="d26-next"><li>開啟 <a :href="OPEN" target="_blank" rel="noopener noreferrer">地方稅網路申報</a>，以地政士憑證登入。</li><li>選「整批案件上傳（代書軟體）」，選剛下載的 <b>{{done.map(p=>p.filename).join('、')}}</b>，按確定申報。</li><li>官網會給各稅收件編號：記到下方「機關回執與補正追蹤」，再按作業台「存檔」。</li><li><b>檔案內有身分證字號與地址，申報完請從「下載」資料夾刪除。</b></li></ol>
          <p class="note">按「確定申報」就是正式申報。請先核對上面的內容；若官網顯示格式錯誤，請保留訊息，不要改檔案內容重送。</p>
        </div>
        <details class="online-panel" data-testid="d27-compare"><summary>跟顧代書同一案的檔案比一比（不必送件就能驗證）</summary>
          <p>同一案先用顧代書產生申報 ZIP，再選進來。程式在這台電腦逐欄比對，只顯示哪一欄不同，不顯示內容，檔案不會上傳。</p>
          <label>選擇顧代書產生的同一案 ZIP <input type="file" accept=".zip,application/zip" @change="compareCase" data-testid="d27-cmp-file"></label>
          <p v-if="cmp.busy || cmp.error" role="status">{{cmp.error || '比對中…'}}</p>
          <div v-if="cmp.result" data-testid="d27-cmp-result"><p><b>{{cmp.result.same ? '完全相同。' : '有不同，請先確認再上傳。'}}</b></p><ul class="flow-auto"><li v-for="r in cmp.result.rows" :key="r.name" :class="r.state==='both' && !r.diff.length && !r.extra && !r.missing && r.order ? 'info' : 'warn'">{{r.name}}：{{r.state !== 'both' ? '顧代書的檔案沒有或無法比對' : !r.diff.length && !r.extra && !r.missing && r.order ? '相同' : [r.diff.length ? '內容不同 ' + r.diff.join('、') : '', r.extra ? '顧代書多 ' + r.extra + ' 欄' : '', r.missing ? '顧代書少 ' + r.missing + ' 欄' : '', r.order ? '' : '順序不同'].filter(Boolean).join('；')}}</li><li v-if="cmp.result.only" class="warn">顧代書另有 {{cmp.result.only}} 個檔案，作業台沒有。</li></ul></div>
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
