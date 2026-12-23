/* HG Case 26. The read-only view never instantiates the write-capable application.
   Access belongs to the authenticated session, never a URL parameter or stored role. */
(function(){
 'use strict';
 const config=(endpoint,key)=>{
   const url=new URL(endpoint);
   if(url.protocol!=='https:'||!url.pathname.startsWith('/rest/v1/')||url.username||url.password||!key)throw Error('invalid case endpoint');
   return {base:url.origin+'/rest/v1/',key};
 };
 async function request(config,user,path,check=false){
   const auth=window.firebase?.apps.find(a=>a.name==='hg-shared')?.auth();
   if(!user?.uid||auth?.currentUser!==user)throw Error('account changed');
   const token=await user.getIdToken();
   if(!token||auth.currentUser!==user)throw Error('account changed');
   const headers={apikey:config.key,Authorization:'Bearer '+token,Accept:'application/json'};
   if(check)headers['Content-Type']='application/json';
   const r=await fetch(config.base+path,{method:check?'POST':'GET',headers,...(check?{body:'{}'}:{}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('read failed');
   const data=await r.json();
   if(auth.currentUser!==user||!(check?typeof data==='boolean':Array.isArray(data)))throw Error('invalid response');
   return data;
 }
 const check=(endpoint,key,user)=>request(config(endpoint,key),user,'rpc/hg_case_readonly26',true);
 async function verifyOriginal(shared,user,portalConfig,lock){
   const writers=['CEO','MANAGER','SENIOR','ACCOUNTING','OPS'];
   const access=shared.database().ref('access/'+user.uid);
   const details=(await access.get()).val();
   if(details?.active!==true||details.roleCode!=null&&!writers.includes(details.roleCode))throw Error('no case role');
   let portal=firebase.apps.find(a=>a.name==='[DEFAULT]');
   if(!portal)portal=firebase.initializeApp(portalConfig);
   if(portal.options?.projectId!==portalConfig.projectId)throw Error('unexpected portal identity');
   const person=await new Promise((ok,bad)=>{const off=portal.auth().onAuthStateChanged(x=>{ok(x);queueMicrotask(()=>off())},bad)});
   const stop=()=>lock('登入或職級已變更，請重新確認案件權限。');
   if(!person){
     // Original stand-alone sign-in has no portal session. Its pre-existing shared
     // access check and server-side case roster still apply. Never use an operator name from URL/localStorage.
     portal.auth().onAuthStateChanged(next=>{if(next)stop()});
     return;
   }
   if(!user.email||!person.email||user.email.toLowerCase()!==person.email.toLowerCase())throw Error('mismatched sign-in');
   const left=portal.database().ref('access/'+person.uid),a=(await left.get()).val();
   const name=a?.employee;
   if(a?.active!==true||!a.account||typeof name!=='string'||!name||/[.#$\[\]\/]/.test(name)||details.employee&&details.employee!==name)throw Error('portal access');
   const profile=portal.database().ref('employees/'+name),record=(await profile.get()).val();
   if(record?.isActive!==true||record.name&&record.name!==name||!writers.includes(record.roleCode)||portal.auth().currentUser!==person)throw Error('unavailable case role');
   portal.auth().onAuthStateChanged(next=>{if(next?.uid!==person.uid)stop()});
   left.on('value',s=>{const a=s.val();if(a?.active!==true||a.employee!==name)stop()},stop);
   profile.on('value',s=>{const next=s.val();if(next?.isActive!==true||next.roleCode!==record.roleCode)stop()},stop);
 }
 async function open({host,endpoint,key,desk=false,start,portalConfig}){
   const root=document.querySelector(host);
   if(!root)return;
   const notice=document.createElement('div');notice.setAttribute('role','status');notice.style.cssText='margin:20px auto;max-width:680px;background:white;color:#17453f;border:1px solid #cfdfdb;border-radius:14px;padding:20px;font:16px/1.7 system-ui';
   document.getElementById('startup-notice')?.remove();root.before(notice);
   notice.textContent='正在核對登入身分與案件權限…';
   let stopped=false,unmount=null;
   function lock(msg){
     if(stopped)return;stopped=true;
     if(unmount)unmount();
     root.replaceChildren();root.inert=true;root.hidden=true;
     if(!notice.isConnected)root.before(notice);
     notice.textContent=msg+' ';
     const retry=document.createElement('button');retry.type='button';retry.textContent='重新確認';retry.style.cssText='font:inherit;padding:8px 14px;color:white;background:#10675b;border-radius:9px;cursor:pointer';retry.onclick=()=>location.reload();notice.append(retry);const portal=document.createElement('a');portal.href='/mainmanagement/';portal.target='_top';portal.style.cssText='margin-left:12px;text-decoration:underline';portal.textContent='返回 ERP 登入';notice.append(portal);
   }
   let user,shared,cfg,readOnly;
   try{
     cfg=config(endpoint,key);shared=firebase.apps.find(a=>a.name==='hg-shared');
     await window.hgCaseToken();
     user=shared.auth().currentUser;
     if(!user?.uid)throw Error();
     readOnly=await check(endpoint,key,user);
     if(!readOnly)await verifyOriginal(shared,user,portalConfig,lock);
     if(shared.auth().currentUser!==user)throw Error();
     shared.auth().onAuthStateChanged(u=>{if(!u||u.uid!==user.uid)lock('登入身分已變更，請重新開啟案件。')});
     {
       const access=shared.database().ref('access/'+user.uid);
       access.on('value',s=>{if(s.val()?.active!==true||!readOnly&&s.val()?.roleCode!=null&&!['CEO','MANAGER','SENIOR','ACCOUNTING','OPS'].includes(s.val().roleCode))lock('目前無法確認帳號仍有使用權限。')},()=>lock('無法確認帳號狀態，請重新連線。'));
     }
   }catch{lock('無法確認案件權限，尚未載入案件。請確認網路與登入狀態。');return}
   if(stopped)return;
   const badge=document.getElementById('hg-case-badge');
   if(badge)document.body.append(badge);
   notice.remove();
   if(!readOnly){
     start();
     if(badge&&document.getElementById('ce-login-slot'))document.getElementById('ce-login-slot').append(badge);
     return;
   }
   const live=()=>!stopped&&shared.auth().currentUser===user;
   const get=async path=>{if(!live())throw Error();const rows=await request(cfg,user,path);if(!live())throw Error();return rows};
   try{
     root.replaceChildren();root.removeAttribute('class');root.removeAttribute('v-cloak');root.setAttribute('data-hg-readonly26','true');
     const wrap=document.createElement('div');root.append(wrap);
     const shadow=wrap.attachShadow({mode:'open'}),style=document.createElement('style'),main=document.createElement('main');style.textContent=css;shadow.append(style,main);
     const app=Vue.createApp({template,setup:()=>provide(get,desk,live)});
     app.mount(main);unmount=()=>app.unmount();
   }catch{lock('查閱畫面無法啟動，請重新載入。')}
 }
 function provide(get,desk,live){
   const {ref,computed,shallowRef,onMounted,nextTick}=Vue;
   const C=window.HGProgress,params=new URLSearchParams(location.search);
   const rows=shallowRef([]),selected=shallowRef(null),q=ref(''),scope=ref('在辦'),tab=ref('案件資料'),page=ref(0),busy=ref(true),error=ref(''),notice=ref(''),stamp=ref('');
   const list=x=>Array.isArray(x)?x.filter(r=>r&&typeof r==='object'&&!Array.isArray(r)):[];
   const text=x=>typeof x==='string'||typeof x==='number'?String(x).trim():'';
   const norm=x=>text(x).normalize('NFKC').toLowerCase().replace(/臺/g,'台').replace(/\s+/g,'');
   const money=x=>/^\d+(\.\d+)?$/.test(text(x))?Number(x).toLocaleString('zh-TW')+' 元':'未核實';
   const scopes=['在辦','已結案',...(desk?[]:['封存']),'全部'];
   const tabs=['案件資料','作業台','日期與送件','報價','收據'];
   const counts=computed(()=>Object.fromEntries(scopes.map(s=>[s,s==='全部'?rows.value.length:rows.value.filter(x=>x.state===s).length])));
   const filter=computed(()=>{const terms=norm(q.value);return rows.value.filter(r=>(scope.value==='全部'||r.state===scope.value)&&(!terms||r.search.includes(terms)))});
   const visible=computed(()=>filter.value.slice(page.value*30,page.value*30+30));
   const reset=()=>{page.value=0;selected.value=null;notice.value='';clearBills()};
   const head=ref(null),search=ref(null);
   const bills=shallowRef([]),billState=ref('');
   let seq=0;
   function clearBills(){++seq;bills.value=[];billState.value=''}
   const fields=computed(()=>{
     const c=selected.value;if(!c)return [];
     const {row:r,form:f,reg}=c;
     const info=tab.value==='案件資料'?[['案件編號',r['編號']],['承辦',r['承辦']],['案型',reg.type||f.ledgerService],['地址',r['地址']],['地建號',r['地建號']||r['地號/建號']],['買賣雙方',r['客戶姓名(買/賣方)']],['總價（萬）',r['總價(萬)']],['履保銀行',r['履保銀行']],['備註',r['備註']]]:
      tab.value==='作業台'?[['登記原因',reg.type],['管轄地政事務所',reg.jurisdiction],['收件目標',r._hgWork?.due],['交付附件',reg.attachments],['作業備註',reg.remarks]]:
      [['簽約日',r['簽約日']||f.contractDate],['公契立約日',reg.contractDate],['原因發生日',reg.causeDate],['約定用印',f.sealDate],['過戶送件',f.transferDate],['預定交屋',f.closingDate],['結案時間',r['結案時間']]];
     return info.map(([k,v])=>[k,text(v)||'—']);
   });
   function choose(x,t=desk?'作業台':'案件資料'){
     selected.value=x;notice.value='';switchTab(t);
     nextTick(()=>{head.value?.focus({preventScroll:true});head.value?.scrollIntoView({block:'start',behavior:'instant'})});
   }
   function switchTab(t){
     tab.value=t;clearBills();
     if(t==='收據'||t==='報價')loadBills(selected.value,t,seq);
   }
   async function loadBills(c,t,n){
     if(!c?.unique){billState.value='本案缺少唯一識別碼，無法安全對應單據。';return}
     const id=encodeURIComponent(c.row._caseId),rid=c.row._caseId;
     billState.value='正在核對同案單據…';
     const present=[],notes=[];
     async function fetchItems(path,source,decode){
       try{
         const data=await get(path+'&limit=101'),seen=new Set(),valid=[];
         let skip=0;
         for(const item of data.slice(0,100)){
           const result=item?.case_id===rid&&decode(item);
           if(!result||seen.has(result.key)){skip++;continue}
           seen.add(result.key);valid.push(result);
         }
         if(skip)notes.push(source+'有 '+skip+' 筆關聯或狀態待核對，未列入。');
         if(data.length>100)notes.push(source+'僅列前 100 筆。');
         present.push(...valid);
       }catch{notes.push(source+'讀取失敗，請重新整理。')}
     }
     if(t==='收據'){
       await fetchItems('case_receipts?test=eq.false&case_id=eq.'+id+'&status=in.(draft,final)&select=receipt_id,case_id,status,test,latest_version,linked:data->extra->>caseId,receipt_date,side,received,total,firm&order=updated_at.desc,receipt_id.asc','收據',r=>{
         const final=r.status==='final'&&Number.isSafeInteger(r.latest_version)&&r.latest_version>0;
         if(r.test!==false||r.linked!==rid||!validId(r.receipt_id,true)||!(final||r.status==='draft'&&r.latest_version===0))return;
         return {key:r.receipt_id,title:r.receipt_id,info:[r.firm,r.receipt_date,({buyer:'買方',seller:'賣方'})[r.side]||r.side,final?'定稿 · 第 '+r.latest_version+' 版':'草稿'].filter(Boolean).join(' · '),note:'合計 '+money(r.total)+(final?'　實收 '+money(r.received):'　草稿未計入實收')};
       });
     }else{
       await fetchItems('office_records?kind=eq.quotation&test=eq.false&data->meta->>caseId=eq.'+id+'&data->>archived=is.null&select=id,test,version,case_id:data->meta->>caseId,quote_id:data->meta->>quoteId,quote_date:data->>quoteDate&order=updated_at.desc,id.asc','正式報價',r=>{
         if(r.test!==false||r.id!==r.quote_id||!validId(r.id,false)||!Number.isSafeInteger(r.version)||r.version<=0)return;
         return {key:r.id,title:'報價 '+r.id,info:[r.quote_date,'第 '+r.version+' 版'].filter(Boolean).join(' · '),note:'同案報價紀錄'};
       });
       if(n!==seq||!live())return;
       await fetchItems('case_quotes?case_id=eq.'+id+'&deleted=eq.false&select=id,quote_no,case_id,status,quote_date,service,items,deleted&order=quote_no.desc','轉案報價',r=>{
         if(r.deleted!==false||!C.idOK(r.id)||!r.quote_no)return;
         return {key:r.id,title:'轉案報價 Q'+String(r.quote_no).padStart(4,'0'),info:[r.quote_date,r.service,({draft:'草稿',sent:'已報價',won:'客戶接受',lost:'未成交'})[r.status]||'狀態待核'].filter(Boolean).join(' · '),lines:list(r.items).map(i=>[i.name,i.payer,money(i.amount)].filter(Boolean).join('　'))};
       });
     }
     if(n!==seq||!live())return;
     bills.value=present;billState.value=notes.join(' ')||(!present.length?'目前沒有可確認的同案'+t+'。':'');
   }
   const validId=(id,receipt)=>typeof id==='string'&&(receipt?/^[a-zA-Z0-9-]{10,80}$/:/^[a-zA-Z0-9-]{4,60}$/).test(id)&&!/^TEST-/i.test(id);
   async function load(){
     busy.value=true;error.value='';reset();rows.value=[];
     try{
       const data=await get('nexus_data?id=eq.1&select=id,payload,hg_revision:xmin');
       if(data.length!==1||data[0]?.id!==1||!C.uuid(data[0].hg_revision)||!Array.isArray(data[0].payload)||list(data[0].payload).length!==data[0].payload.length)throw Error();
       const raw=data[0].payload,ids=new Map();
       for(const c of raw)if(C.idOK(c._caseId))ids.set(c._caseId,(ids.get(c._caseId)||0)+1);
       let groups=new Map();
       try{
         const flow=typeof withBuilderGuide==='function'?withBuilderGuide(window.HGFlow):window.HGFlow;
         groups=new Map(C.snapshot(raw,[],C.today(),flow).groups.map(g=>[g.idx,g]));
       }catch{notice.value='部分進度無法計算，請依作業台原始紀錄核對。'}
       rows.value=raw.map((r,i)=>{
         const f=C.meta(r)||{},reg=f.v50Reg||r._hgWork?.builderBundle||{},g=groups.get(i);
         const state=r._archived?'封存':r['結案時間']?'已結案':'在辦';
         const title=text(r['案名'])||text(r['地址'])||'未命名案件',unique=C.idOK(r._caseId)&&ids.get(r._caseId)===1;
         const docs=list(reg.docs),filings=list(f.v44Filings);
         const stage=state!=='在辦'?state:g?.block?'待核對':g?.stage||'進度待核';
         const search=norm([title,r['編號'],r['承辦'],r['地址'],r['地建號'],r['客戶姓名(買/賣方)'],reg.type,f.ledgerService,stage].join(' '));
         return {i,row:r,form:f,reg,docs,filings,title,state,stage,search,unique,warning:!unique?'缺少唯一識別碼，不連結單據。':!r._form_json?'舊案缺少表單快照，僅列已載入資料。':g?.block||''};
       }).filter(r=>!desk||r.state!=='封存');
       stamp.value=new Date().toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit'});
       if(params.has('case')){
         const x=params.getAll('case').length===1&&rows.value.find(x=>x.unique&&x.row._caseId===params.get('case'));
         if(!x)notice.value='指定案件無法唯一對應，請從清單重新選擇。';
         else{scope.value=x.state;choose(x,({receipts:'收據',quotation:'報價',flow:'作業台'})[params.get('tab')]||undefined)}
       }
     }catch{error.value='無法確認雲端案件或讀取權限，請重新整理。'}
     finally{busy.value=false}
   }
   onMounted(load);
   const leave=()=>{selected.value=null;clearBills();nextTick(()=>{search.value?.focus({preventScroll:true});search.value?.scrollIntoView({block:'center'})})};
   return {busy,load,desk,error,scope,scopes,counts,reset,filter,visible,selected,choose,leave,page,q,notice,tab,switchTab,tabs,fields,billState,bills,stamp,head,search,signout:window.hgCaseSignOut};
 }
 const template=`
  <header>
    <div><small>宏國地政　／　易丞地政</small><h1>{{desk?'地政士作業台':'案件管理'}} <span>唯讀</span></h1></div>
    <nav><a href="./index.html?hgTool9=summary" target="_blank" rel="noopener noreferrer">日期盤點 ↗</a><a href="./index.html?hgTool9=guide" target="_blank" rel="noopener noreferrer">辦案助手 ↗</a><button v-if="desk" @click="signout">登出</button></nav>
    <p>可查閱案件、作業台與同案單據。此帳號無法新增、修改、刪除或送件。</p>
  </header>
  <div class="bar"><input ref="search" type="search" aria-label="搜尋案件" placeholder="案號、案名、地址、客戶或承辦" v-model="q" @input="reset" autocomplete="off"><button @click="load" :disabled="busy">重新整理</button></div>
  <p v-if="busy" role="status">正在讀取案件…</p><p v-if="error" class="alert" role="alert">{{error}}</p>
  <template v-if="!busy&&!error">
   <nav><button v-for="s in scopes" :key="s" :aria-pressed="scope===s" @click="scope=s;reset()">{{s}} {{counts[s]}}</button></nav>
   <p class="hint" role="status">找到 {{filter.length}} 件　·　{{stamp}} 載入</p>
   <p v-if="notice" class="alert">{{notice}}</p>
   <div class="grid">
    <section class="cases" aria-label="案件清單">
     <p v-if="!visible.length">此條件沒有符合的案件。</p>
     <button class="item" v-for="x in visible" :key="x.i" :aria-pressed="selected===x" @click="choose(x)">
      <small>{{x.row['編號']||'未編號'}}　·　{{x.stage}}</small>
      <strong>{{x.title}}</strong><small>{{x.reg.type||'案型待核'}}　·　{{x.row['承辦']||'承辦待核'}}</small>
     </button>
     <nav v-if="filter.length>30"><button :disabled="!page" @click="page--;selected=null">上一頁</button><small>{{page+1}} / {{Math.ceil(filter.length/30)}}</small><button :disabled="(page+1)*30>=filter.length" @click="page++;selected=null">下一頁</button></nav>
    </section>
    <article v-if="selected" ref="head" tabindex="-1">
     <div class="title"><small>{{selected.row['編號']}}　·　{{selected.stage}}</small><button @click="leave">回清單</button></div>
     <h2>{{selected.title}}</h2><p v-if="selected.warning" class="alert">{{selected.warning}}</p>
     <nav><button v-for="s in tabs" :key="s" :aria-pressed="tab===s" @click="switchTab(s)">{{s}}</button></nav>
     <template v-if="tab==='報價'||tab==='收據'">
       <p class="hint">依同一案件識別碼查詢。未關聯、作廢及測試單據不列入。</p>
       <p role="status" v-if="billState" class="alert">{{billState}}</p>
       <div class="entry" v-for="(b,i) in bills" :key="i"><strong>{{b.title}}</strong><p>{{b.info}}</p><p v-if="b.note">{{b.note}}</p><p v-for="l in b.lines">{{l}}</p></div>
     </template>
     <template v-else>
       <dl><div v-for="[k,v] in fields" :key="k"><dt>{{k}}</dt><dd>{{v}}</dd></div></dl>
       <template v-if="tab==='作業台'">
        <h3>收件清單</h3><p class="hint" v-if="!selected.docs.length">尚無已記錄的收件清單。</p>
        <div v-for="(d,i) in selected.docs" :key="i" class="entry"><strong>{{d.name||'待核對'}}</strong><p>{{d.side}}　{{d.status||'狀態待核'}}　{{d.copies}}</p></div>
       </template>
       <template v-if="tab==='日期與送件'">
        <h3>送件紀錄</h3><p class="hint" v-if="!selected.filings.length">尚無已記錄的送件資料。</p>
        <div v-for="(f,i) in selected.filings" :key="i" class="entry"><strong>{{f.kind==='其他'?f.customKind:f.kind}}　{{f.status}}</strong><p>{{f.filedDate}}　{{f.agency==='其他機關'?f.customAgency:f.agency}}　{{f.receipt}}</p></div>
       </template>
     </template>
    </article>
    <aside v-else>從案件清單選擇一案，查看進度、文件、報價及收據。</aside>
   </div>
  </template>
 `;
 const css=`
 :host{display:block;background:#f4f7f6;min-height:100vh;color:#173934;font:16px/1.55 system-ui,"Microsoft JhengHei",sans-serif;overflow-wrap:anywhere}*{box-sizing:border-box}main{width:min(100%,1180px);margin:auto;padding:18px 18px 72px}header,nav,.bar,.title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header,.title{justify-content:space-between}header{padding:20px;border-radius:16px;background:#113e39;color:white;margin-bottom:16px}h1,h2,h3,p,dl,dd{margin:0}header small{color:#c9e4db}h1{font-size:24px}h2{font-size:21px;margin:10px 0 15px}h3{font-size:17px;margin:20px 0 8px}h1 span{font-size:14px;vertical-align:middle;border-radius:6px;background:#f9dd9c;color:#603f13;padding:3px 8px}header p{width:100%;font-size:14px;color:#edf8f4}button,a,input{font:inherit;line-height:1.45;min-height:44px;border:1px solid #b8cec6;border-radius:10px;background:white;color:#145c52;padding:9px 13px;cursor:pointer;touch-action:manipulation;text-decoration:none}button,a{font-size:14px;font-weight:650}button[aria-pressed=true]{background:#0c6155;color:white;border-color:#0c6155}button:disabled{opacity:.6;cursor:default}input{min-width:0;flex:1;color:#163b36;cursor:text}.bar{flex-wrap:nowrap;margin-bottom:12px}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #ce8a24;outline-offset:2px}.grid{display:grid;grid-template-columns:minmax(235px,33%) minmax(0,1fr);gap:18px;align-items:start}.cases{display:grid;gap:8px;max-height:66vh;overflow:auto;overscroll-behavior:contain;padding:4px}.item{text-align:left;display:grid;gap:3px;width:100%;font-weight:450}.item strong{font-size:16px}.item small,.hint,small,dt,aside{color:#4e6962;font-size:14px}.item[aria-pressed=true] small{color:#d5ede7}article,aside{background:white;border:1px solid #d8e3df;padding:18px;border-radius:16px;min-width:0;scroll-margin:10px}.hint,p{margin:8px 0}.alert{background:#fff4dc;color:#784914;border-radius:8px;padding:10px 13px}dl{margin-top:14px}dl>div,.entry{border-top:1px solid #dfebe7;padding:11px 0}dl>div{display:grid;grid-template-columns:minmax(86px,27%) 1fr;gap:10px}.entry p{margin:3px 0;font-size:15px}.title small{flex:1}
 @media(max-width:720px){main{padding:10px 10px 70px}.grid{grid-template-columns:minmax(0,1fr);gap:12px}.cases{max-height:40vh;overscroll-behavior:auto}header,article,aside{padding:14px}nav{gap:6px}button,a{padding:8px 10px}h1{font-size:22px}.hint{font-size:13px}.bar input{padding:8px}header nav a{font-size:14px}dl>div{grid-template-columns:85px 1fr}}
 `;
 window.HGCaseEntry26=Object.freeze({check,open});
})();

