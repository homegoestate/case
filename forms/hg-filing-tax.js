/* 地方稅網路申報「整批案件上傳（代書軟體）」產檔（Claude 2026-11-29，D26）。
   來源：財政部地方稅網路申報手冊 M035 第 1.8 節、離線版手冊 M020 第 3.9 節與官方離線版 3.1.07 隨附說明文件（每筆土地、每棟建物各一檔，
   每檔列全部原、新所有權人與持分；印花稅可分開 2 張；HEADER 檔數不含本身），加上一份公司舊申報檔的結構（一土一建一買一賣、有附聯；
   只取欄位與代碼，不含任何個人資料）。那份舊檔沒有機關受理紀錄，所以本程式的格式「尚未經機關受理驗證」：
   樣本裡沒有的情形分兩種：代碼不知道的擋下（errors）；只是筆數、人數等排列推定的列在 inferred，承辦確認後才給檔。
   三個原則：
   1. 個資：全部在這台電腦的記憶體處理，不上傳、不寫入瀏覽器儲存區、不寫紀錄；校準只留下最多 2 個字的代碼。
   2. 穩定：沒有依據的代碼不猜，直接擋下並說明；推定的排列要承辦確認；產檔後立刻把檔案讀回來逐欄比對，不一致就不給檔。
   3. 更新：格式版本集中在 FORMAT；用機關受理過的申報檔可核對格式有沒有改版，也可學會其他類別的代碼。 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const SEC = root.HGSecCodes || (node ? require('./hg-seccodes.js') : null);
  if (node && !root.HGOnlineTaxFormat) require('./hg-online-tax-format.js');
  const FMT = root.HGOnlineTaxFormat;
  const FORMAT = { version: 'V1.05', checked: '2026-11-29', verified: '只對照過 1 份公司舊申報檔，沒有機關受理紀錄', manual: 'M035 第 1.8 節、M020 第 3.9 節' };
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const arr = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
  const nf = v => S(v).normalize('NFKC').replace(/\s+/g, '');
  const pad = (v, n) => String(v).padStart(n, '0');

  /* ---------- 精確數字 ---------- */
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
  const red = (n, d) => { const k = gcd(n, d) || 1n; return [n / k, d / k]; };
  function share(text) {
    const s = nf(text);
    if (/^(全部|全筆|全|1\/1|1分之1)$/.test(s)) return [1n, 1n];
    const g = s.match(/^(\d{1,12})\/(\d{1,12})$/) || (m => m && [m[0], m[2], m[1]])(s.match(/^(\d{1,12})分之(\d{1,12})$/));
    if (!g) return null; const n = BigInt(g[1]), d = BigInt(g[2]); return n && d && n <= d ? [n, d] : null;
  }
  const add = (a, b) => red(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
  const mul = (a, b) => red(a[0] * b[0], a[1] * b[1]);
  const same = (a, b) => !!a && !!b && a[0] * b[1] === b[0] * a[1];
  function dec(v) { const s = nf(v).replace(/,/g, ''); const m = /^(\d{1,14})(?:\.(\d{1,8}))?$/.exec(s); return m ? [BigInt(m[1] + (m[2] || '')), 10n ** BigInt((m[2] || '').length)] : null; }
  const floor = x => x[0] / x[1];
  const round2 = x => { const n = (x[0] * 200n + x[1]) / (x[1] * 2n); return fix(n, 2); };
  const fix = (n, k) => { const s = pad(n, k + 1); return s.slice(0, -k) + '.' + s.slice(-k); };
  const fixed = (x, k) => { const p = 10n ** BigInt(k); return x[0] * p % x[1] === 0n ? fix(x[0] * p / x[1], k) : null; };

  /* ---------- 欄位格式 ---------- */
  function roc7(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(S(v)); if (!m) return ''; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return +m[1] > 1911 && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? pad(+m[1] - 1911, 3) + m[2] + m[3] : ''; }
  function ym5(v) {
    const s = nf(v).replace(/^(中華民國|民國)/, ''); let m;
    if ((m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(s))) return +m[1] > 1911 && +m[2] >= 1 && +m[2] <= 12 ? pad(+m[1] - 1911, 3) + m[2] : '';
    if ((m = /^(\d{1,3})(?:年|\.|\/|-)(\d{1,2})(?:月|(?:\.|\/|-)\d{1,2})?(?:\d{1,2}日)?$/.exec(s))) return +m[1] > 0 && +m[2] >= 1 && +m[2] <= 12 ? pad(+m[1], 3) + pad(+m[2], 2) : '';
    if ((m = /^(\d{3})(\d{2})(?:\d{2})?$/.exec(s))) return +m[2] >= 1 && +m[2] <= 12 ? m[1] + m[2] : '';
    return '';
  }
  // 地號、建號 8 碼：母號 4＋子號 4（建號母號 5＋子號 3）
  function no8(v, land) { const m = /^(\d{1,5})(?:[-之](\d{1,4}))?$/.exec(nf(v).replace(/[地建]?號$/, '')); if (!m) return ''; const a = land ? 4 : 5, b = 8 - a, r = pad(+m[1], a) + pad(+(m[2] || 0), b); return +m[1] && r.length === 8 ? r : ''; }
  // 申報檔電話欄寬 10：只留數字、去分機，取第一支；手機另用於印花稅的手機欄
  const phones = v => nf(v).split(/[、,，;；\/]+/).map(x => x.replace(/(?:#|轉|分機).*$/, '').replace(/\D/g, '')).filter(x => x.length >= 7 && x.length <= 10);
  const firstPhone = v => phones(v)[0] || '';
  const isPerson = v => /^[A-Z][12]\d{8}$/.test(v);
  function idOk(v) { const n = { A: 10, B: 11, C: 12, D: 13, E: 14, F: 15, G: 16, H: 17, I: 34, J: 18, K: 19, L: 20, M: 21, N: 22, O: 35, P: 23, Q: 24, R: 25, S: 26, T: 27, U: 28, V: 29, W: 32, X: 30, Y: 31, Z: 33 }[v[0]]; return (Math.floor(n / 10) + (n % 10) * 9 + [...v.slice(1)].reduce((s, d, i) => s + d * [8, 7, 6, 5, 4, 3, 2, 1, 1][i], 0)) % 10 === 0; }

  /* ---------- 欄位配置（與公司申報檔同順序；人數、筆數可變） ---------- */
  function avmKeys(o, n, p) {
    const k = FMT.keys.AVM001, at = x => k.indexOf(x), out = k.slice(0, at('PRES') + 1), seg = (a, b, i) => k.slice(at(a), at(b)).map(x => x.replace(/_1$/, '_' + i));
    for (let i = 1; i <= p; i++) out.push('PRE_' + i);
    out.push('O_HOLDERS'); for (let i = 1; i <= o; i++) out.push(...seg('OIDN_BAN_1', 'N_HOLDERS', i));
    out.push('N_HOLDERS'); for (let i = 1; i <= n; i++) out.push(...seg('NIDN_BAN_1', 'LND_PAY_DOCU_ADDR_1', i));
    for (let i = 1; i <= n; i++) out.push('LND_PAY_DOCU_ADDR_' + i);
    return out.concat(k.slice(at('AGT_IDN')));
  }
  function chtKeys(o, n, pub, fl, annex) {
    const k = FMT.keys.CHT001, at = x => k.indexOf(x), out = k.slice(0, at('PUB_FAC_SHR_NMRT_1')), seg = (a, b, i) => k.slice(at(a), at(b)).map(x => x.replace(/_1$/, '_' + i));
    for (let i = 1; i <= pub; i++) out.push(...seg('PUB_FAC_SHR_NMRT_1', 'PUB_FACs', i));
    out.push('PUB_FACs');
    for (let i = 1; i <= fl; i++) out.push(...seg('HOU_FLOOR_NO_1', annex ? 'HOU_FLOOR_NO_2' : 'SUB_FLOOR_NO_1', i));
    out.push(...k.slice(at('T459S'), at('O_HOLDERS') + 1));
    for (let i = 1; i <= o; i++) out.push(...seg('O_HOLDER_IDN_BAN_1', 'N_HOLDERS', i));
    out.push('N_HOLDERS'); if (annex) for (let i = 1; i <= fl; i++) out.push('SUB_HOU_IDN_BAN_' + i, 'OTH_PRVLG_MK_' + i);
    for (let i = 1; i <= n; i++) out.push(...seg('N_HOLDER_IDN_BAN_1', 'AGENT_IDN_BAN', i));
    return out.concat(k.slice(at('AGENT_IDN_BAN')));
  }
  const SMI = 'IDN_BAN BAN_NM BAN_ADDR ZIP_CD TEL_NO MOBILEPHONE EMAIL AGT_IDN_BAN AGT_NM AGT_ADDR AGT_ZIP_CD AGT_TEL_NO AGT_MOBIL_NO AGT_EMAIL VOUCH_APP_DATE VOUCH_AMT TAX'.split(' ');
  const smiKeys = land => (land ? ['VOUCH_TARGET', 'VOUCH_NM_CD'] : ['VOUCH_NM_CD', 'VOUCH_TARGET']).concat(SMI);

  /* ---------- 類別代碼：只有「一般買賣」有依據；其他類別要先用受理過的檔案校準 ---------- */
  const REASONS = ['買賣', '二親等間買賣', '贈與', '配偶贈與'], USES = ['一般用地', '自用住宅用地', '農業用地', '公共設施保留地'];
  const AVM_FLAGS = 'CASE_TP TRAN_REAS CITY_TP LND2 ANNO_PR_VAL LND_PRVLG_MK CHK11 CHK12 CHK13 CHK14 SLF_NTF CHK2 LEGAL8 CHK241 F CHKS CHK21 CHK22 CHK23 CHK24 CHK26 CHK31 CHK32 CHK41 CHK51 CHK61 O_PUB_HAVE_1 N_PUB_HAVE_1'.split(' ');
  const CHT_FLAGS = 'CONTRCT_TP LEVY_MODE HOU_ATT_YN_MK UN_STR_MK F O_PUB_HAVE_1 N_PUB_HAVE_1 O_HOLDER_ID_CD_1 O_HOLDER_OWNER_TP_1 N_HOLDER_ID_CD_1 N_HOLDER_OWNER_TP_1'.split(' ');
  const pick = text => Object.fromEntries(text.split(' ').map(x => x.split('=')));
  const BUILTIN = {
    '買賣|一般用地': { avm: pick('CASE_TP=1 TRAN_REAS=21 CITY_TP=1 LND2= ANNO_PR_VAL=1 LND_PRVLG_MK=N CHK11=0 CHK12=0 CHK13=0 CHK14=0 SLF_NTF=0 CHK2=false LEGAL8=無 CHK241=N F=N CHKS= CHK21= CHK22=0 CHK23=0 CHK24=N CHK26= CHK31=0 CHK32=N CHK41=0 CHK51=0 CHK61=0 O_PUB_HAVE_1=N N_PUB_HAVE_1=N'),
      cht: pick('CONTRCT_TP=64 LEVY_MODE=1 UN_STR_MK=FALSE F=Y O_PUB_HAVE_1=N N_PUB_HAVE_1=N O_HOLDER_ID_CD_1= O_HOLDER_OWNER_TP_1=B N_HOLDER_ID_CD_1= N_HOLDER_OWNER_TP_1=B'), smi: { VOUCH_NM_CD: '02' }, from: '內建' }
  };
  const SHORT = /^(?:[A-Z0-9]{0,2}|true|false|TRUE|FALSE|無)$/;
  // 校準檔可能只有土地或沒有印花稅：缺的部分用內建的同類代碼補，內建也沒有就留空（之後會擋下）
  function templateOf(key, learned) { const own = learned && learned[key] && learned[key].usable ? learned[key] : null, base = BUILTIN[key]; return own ? { ...own, cht: own.cht && CHT_FLAGS.every(k => k === 'HOU_ATT_YN_MK' || k in own.cht) ? own.cht : base && base.cht, smi: own.smi || (base && base.smi) } : base || null; }

  /* ---------- 前次移轉：每位原所有權人、每次取得一列 ---------- */
  const people = list => arr(list).filter(p => p.role !== '代理人' && ['name', 'ledgerId'].some(k => S(p[k])));
  // 金額以整數元運算。公契分項只取逐筆確認的契約價，不反推、不按成交總價分攤。
  const mark = v => nf(v).replace(/^台/,'臺');
  const originMatches = (p,t) => !!t?.sourceProperty &&
    ['kind','city','district','section','subSection','number'].every(k=>(k==='subSection'||mark(p[k]))&&mark(p[k])===mark(t.sourceProperty[k]));
  const cash = v => {
    const a=S(v).normalize('NFKC');
    if(!/^(?:\d{1,14}|\d{1,3}(?:,\d{3}){1,4})(?:\.0{1,4})?$/.test(a))return '';
    const n=BigInt(a.split('.')[0].replaceAll(',',''));
    return n>0n&&n<100000000000000n?String(n):'';
  };
  function landBasis(p){
    const a=S(p.area),v=S(unitOf(p)),r=share(p.transferShare);
    if(!r||/\d\s+\d/.test(S(p.transferShare))||![a,v].every(x=>/^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,6})?$/.test(x)))return '';
    const [x,y]=mul(mul(dec(a),r),dec(v));return x&&!(x%y)?cash(x/y):'';
  }
  function sameMark(p,q){
    const isLand=p.kind==='土地',n=no8(p.number,isLand);
    return !!n&&n===no8(q.number,isLand)&&p.kind===q.kind&&['city','district','section','subSection'].every(k=>mark(p[k]).replace(/段$/,'')===mark(q[k]).replace(/段$/,''));
  }
  function known(p,props){
    return !p.common&&['土地','建物'].includes(p.kind)&&['city','district','section','number'].every(k=>nf(p[k]))&&props.filter(q=>sameMark(q,p)).length===1;
  }
  function breakdown(w){
    const props=arr(w.v50Props),main=props.filter(p=>!p.common),reg=w.v50Reg||{};
    const items=main.map(p=>({p,amount:cash(p.kind==='土地'?p.landDraft?.contractAmount:p.deedDraft?.transferPrice),valid:known(p,props)}));
    const commonOK=props.filter(p=>p.common).every(p=>p.kind==='建物'&&main.filter(q=>sameMark(q,{...p,number:p.commonOf})).length===1);
    const consistent=items.every(({p})=>{const t=S(p.kind==='土地'?p.landDraft?.reason:p.deedDraft?.caseType);return !t||['買賣','二親等間買賣'].includes(t)});
    const complete=!!main.length&&commonOK&&consistent&&items.every(x=>x.valid&&x.amount);
    const sum=complete?cash(items.reduce((n,x)=>n+BigInt(x.amount),0n)):'';
    const stated=cash(reg.priceTotal);
    return {items,sum,stated,mismatch:!!(sum&&S(reg.priceTotal)&&sum!==stated),commonOK};
  }

  function priorRows(work, land) {
    const d = land.landDraft || {}, sellers = people(work.sellers), own = arr(d.prior).filter(r => ['owner', 'ym', 'unit', 'share'].some(k => S(r[k])));
    if (own.length) return own.map(r => ({ owner: S(r.owner) || (sellers.length === 1 ? S(sellers[0].name) : ''), ym: S(r.ym), unit: S(r.unit), share: S(r.share) }));
    if (sellers.length === 1 && (S(d.previousDate) || S(d.previousUnitValue))) return [{ owner: S(sellers[0].name), ym: S(d.previousDate).slice(0, 7), unit: S(d.previousUnitValue), share: '' }];
    const t = land.transcriptTax, sp = t && t.sourceProperty, ok = sp && ['kind', 'city', 'district', 'section', 'subSection', 'number'].every(k => nf(sp[k]).replace(/^台/, '臺') === nf(land[k]).replace(/^台/, '臺'));
    if (ok && originMatches(land,t) && known(land,arr(work.v50Props)) && arr(t.previousTransfers).length && !t.previousTransfersIncomplete) return arr(t.previousTransfers).map(r => ({ owner: sellers.length === 1 ? S(sellers[0].name) : '', ym: S(r.period), unit: S(r.unitValue), share: t.previousTransfers.length === 1 && sellers.length === 1 ? '' : S(r.share), seq: S(r.ownerSequence) }));
    return [];
  }
  // 建物各層與附屬：優先用人工修正，其次謄本或顧代書帶入
  function floorRows(b) {
    const own = arr((b.deedDraft || {}).floorRows).filter(r => S(r.label) || S(r.area)); if (own.length) return own.map(r => ({ label: S(r.label), area: S(r.area) }));
    const t = b.transcriptBuilding, sp = t && t.sourceProperty; if (!originMatches(b,t)) return [];
    return [...arr(t.floorAreas), ...arr(t.accessories)].map(r => ({ label: S(r.label), area: S(r.area) }));
  }
  const structureOf = b => S((b.deedDraft || {}).structure) || (originMatches(b,b.transcriptBuilding) ? S(b.transcriptBuilding.structure) : "");
  const unitOf = p => S(p.announcedUnit) || (originMatches(p,p.transcriptTax) ? S(p.transcriptTax.announcedLandValue?.unitValue) : "");
  const seat = p => [p.district, p.section, p.subSection].map(S).join('') + S(p.number) + (p.kind === '土地' ? '地號' : '建號');
  const ANNEX = ['供住家自住', '供住家非自住', '供營業使用', '非住家非營業'], NO_ANNEX = '契稅附聯不隨檔：這種檔案的寫法依官方說明推定，第一次上傳請看官網檢核結果；房屋使用情形另於官網或臨櫃申報。';
  const STRUCTURES = ['鋼筋混凝土造', '鋼骨鋼筋混凝土造', '鋼骨造', '鋼構造', '加強磚造', '磚造', '木造', '混合構造'];
  const ZONES = ['都市土地', '非都市土地'];
  const options = work => ({ stamp: 'separate', use: '一般用地', zone: '', annex: 'none', ...(((((work || {}).v50Reg || {}).online || {}).tax || {}).filing || {}) });

  /* 全部檢查都在這裡；errors 有任何一項就不產檔。每項錯誤帶 at（要補的位置），畫面直接給輸入格。 */
  function plan(work, agency, env = {}) {
    const reg = work.v50Reg || {}, opt = options(work), errors = [], warnings = [], packages = [], err = (text, at) => errors.push({ text, at: at || '' });
    const props = arr(work.v50Props), lands = props.filter(p => p.kind === '土地'), builds = props.filter(p => p.kind === '建物' && !p.common), commons = props.filter(p => p.kind === '建物' && p.common);
    const type = S(reg.type) || S(work.ledgerService), sale = /買賣/.test(type) && !/贈與|交換|拍賣/.test(type), gift = /贈與/.test(type) && !/買賣/.test(type);
    const reasons = new Set([...lands.map(p => S((p.landDraft || {}).reason)), ...builds.map(p => S((p.deedDraft || {}).caseType))].filter(Boolean));
    const reason = reasons.size === 1 ? [...reasons][0] : reasons.size ? '' : sale ? '買賣' : gift ? '' : '';
    if (!sale && !gift) err('申報檔目前支援買賣與贈與；本案登記原因是「' + (type || '未填') + '」。', 'type');
    else if (!reason) err(reasons.size ? '土地的移轉原因與房屋的契別不一致，請到「登記與稅務表單 → 4. 稅務資料」核對。' : '請在「4. 稅務資料」選本次移轉原因（一般贈與或配偶贈與）。', 'reason');
    const key = reason + '|' + opt.use, tpl = reason ? templateOf(key, env.templates) : null, chtTpl = reason ? (templateOf(reason + '|一般用地', env.templates) || tpl) : null;
    if (reason && !tpl) err(`「${reason}・${opt.use}」的申報代碼還沒有依據，不猜代碼。請用下方「用受理過的申報檔校準」選一份同類案件，或改在官網逐欄填報。`, 'template');
    if (tpl && builds.length && !(chtTpl && chtTpl.cht)) err(`「${reason}」的契稅代碼還沒有依據，請選一份有房屋的同類申報檔校準。`, 'template');
    if (lands.length && opt.zone !== '都市土地') err(opt.zone ? '非都市土地的類別代碼還沒有依據（舊申報檔是都市土地），請在官網填報。' : '請選都市土地或非都市土地（請依使用分區資料核對；若空白，請另查使用分區後再選）。', opt.zone ? 'manual' : 'zone');
    if (!lands.length && !builds.length) err('標的明細沒有土地或建物。', 'props');
    if (builds.some(b => !S(b.number))) err('未辦保存登記的房屋請在官網填報（建號欄有特別規定）。', 'props');
    commons.forEach(c => { const m = builds.filter(b => S(c.commonOf) === S(b.number) && ['city', 'district', 'section', 'subSection'].every(k => nf(c[k]) === nf(b[k]))); if (m.length !== 1) err(`共有部分 ${S(c.number) || '（未填建號）'} 對不到唯一的主建物，請在標的明細填「所屬主建號」。`, 'props'); });

    const checkPrice = breakdown(work);
    if (checkPrice.items.some(x=>!x.valid)) err('地號或建號重複或坐落不完整，請先在本案標的明細核對。','props');
    if (sale && reason && !/買賣/.test(reason) || gift && reason && !/贈與/.test(reason)) err('本案登記原因與稅務移轉原因不一致，請逐筆核對。','reason');
    if (sale && S(reg.priceTotal) && !checkPrice.stated) err('公契價款格式待確認，請依整數元輸入。','reason');
    const contract = roc7(reg.contractDate); if (!contract) err('公契立約日期未填（申報檔的訂約日）。', 'contract');
    const agent = agentOf(agency); if (!agent.name) err('請在「承辦與委任」確認報稅的地政士，並勾選已核對委任。', 'agent');
    else { if (!isPerson(agent.id) || !idOk(agent.id)) err('地政士的統一編號未填或檢查碼不符。', 'agent'); if (!agent.address) err('地政士的住所（事務所地址）未填。', 'agent'); if (!agent.phone) err('地政士的電話未填。', 'agent'); if (!agent.verified) err('請勾選地方稅申報的委任核對：「已依本項委任文件核對申報人、範圍及代理人」。', 'agent'); }

    const sides = [['O', '原所有權人', people(work.sellers), arr(work.sellers)], ['N', '新所有權人', people(work.buyers), arr(work.buyers)]];
    const who = {};
    sides.forEach(([s, title, list, all]) => {
      if (!list.length) err(title + '沒有資料。', 'parties');
      if (all.some(p => p.role === '代理人' && S(p.name))) warnings.push(title + '另有代理人：申報檔只列所有權人與報稅地政士，代理授權請另附文件。');
      who[s] = list.map((p, i) => {
        const id = nf(p.ledgerId).toUpperCase(), name = S(p.name).replace(/\s+/g, ''), n = title + (list.length > 1 ? (i + 1) : '') + (name ? '「' + name + '」' : ''), home = S(p.ledgerHome).replace(/\s+/g, ''), mail = S(p.taxMailAddress).replace(/\s+/g, '') || home, birth = roc7(p.ledgerBirth);
        if (!name) err(n + '姓名未填。', 'parties');
        if (!id) err(n + '統一編號未填。', 'parties'); else if (/^\d{8}$/.test(id) || S(p.representative)) err(n + '是法人：申報檔的身分別代碼還沒有依據，請在官網填報。', 'manual'); else if (/^[A-Z][89A-D]\d{8}$/.test(id)) err(n + '是外來人口：申報檔的身分別代碼還沒有依據，請在官網填報。', 'manual'); else if (!isPerson(id) || !idOk(id)) err(n + '統一編號格式或檢查碼不符。', 'parties');
        if (!birth) err(n + '出生日期未填。', 'parties'); else if (contract && Number(birth.slice(0, 3)) + 18 + birth.slice(3) / 10000 > Number(contract.slice(0, 3)) + contract.slice(3) / 10000) err(n + '未滿 18 歲，要列法定代理人：這個欄位還沒有依據，請在官網填報。', 'manual');
        if (p.role && p.role !== '本人') err(n + `的身分是「${S(p.role)}」，申報檔的對應欄位還沒有依據，請在官網填報。`, 'manual');
        if (!home) err(n + '戶籍地址未填。', 'parties'); else if (!/^.{2}[縣市]/.test(home.replace(/^\d{3,6}/, ''))) err(n + '戶籍地址請從縣市開始填。', 'parties');
        return { id, name, birth, home, mail, phone: firstPhone(p.phone), email: S(p.email), shareText: S(p.v50Share), title: n };
      });
    });
    if (new Set([...(who.O || []), ...(who.N || [])].map(p => p.id).filter(Boolean)).size !== [...(who.O || []), ...(who.N || [])].filter(p => p.id).length) err('買賣雙方有相同的統一編號，請核對當事人。', 'parties');
    if ([...sides[0][2], ...sides[1][2]].some(p => /公同共有/.test(S(p.v50Share)))) err('公同共有要另外註記，欄位還沒有依據，請在官網填報。', 'manual');

    // 各人取得（移轉）的持分：各人持分加總為 1 時視為「本次移轉部分的比例」，加總等於本筆移轉持分時視為「佔整筆的持分」
    function portions(side, title, rate, label) {
      const list = who[side]; if (list.length === 1) { const f = share(list[0].shareText); if (S(list[0].shareText) && !f) { err(`${list[0].title}的持分「${list[0].shareText}」無法判讀。`, 'parties'); return null; } if (f && !same(f, [1n, 1n]) && !same(f, rate)) { err(`${label}：${list[0].title}的持分與本筆移轉持分不同，請核對。`, 'parties'); return null; } return [rate]; }
      const fs = list.map(p => share(p.shareText)); if (fs.some(f => !f)) { err(title + '有 ' + list.length + ' 人，請填各人持分。', 'parties'); return null; }
      const sum = fs.reduce(add); if (same(sum, [1n, 1n])) return fs.map(f => mul(f, rate)); if (same(sum, rate)) return fs;
      err(`${label}：${title}各人持分加總是 ${sum[0]}/${sum[1]}，應為全部或本筆移轉持分。`, 'parties'); return null;
    }
    const groups = new Map();
    const groupOf = t => { const k = t.cityCode + t.townCode; if (!groups.has(k)) groups.set(k, { town: t, lands: [], builds: [] }); return groups.get(k); };
    function locate(p) {
      const label = seat(p), t = SEC.town(p.city, p.district);
      if (!S(p.city) || !S(p.district)) { const maybe = S(p.city) ? SEC.where(p.city, p.section, p.subSection) : []; err(label + '：縣市或鄉鎮市區未填' + (maybe.length && maybe.length < 4 ? `（「${S(p.section)}」在${maybe.join('、')}）` : '') + '。', 'props'); return null; }
      if (!t) { err(`${label}：${S(p.city)}${S(p.district)}不在內建代碼（目前為臺南、高雄、嘉義），請在官網填報。`, 'manual'); return null; }
      const hits = SEC.find(p.city, p.district, p.section, p.subSection);
      if (hits.length !== 1) { err(hits.length ? `${label}：「${S(p.section)}」有 ${hits.length} 個小段（${hits.map(x => x.sub).join('、')}），請補小段。` : `${label}：${S(p.district)}查不到「${S(p.section)}${S(p.subSection)}」，請核對段名。`, 'props'); return null; }
      if (!t.verified) warnings.push(`${S(p.city)}${S(p.district)}的機關代碼 ${t.org} 取自申報軟體設定表，還沒有實際申報檔可核對，上傳前請看官網顯示的受理機關。`);
      return { ...t, sec: hits[0].code, secName: hits[0].section + '段' + (hits[0].sub ? hits[0].sub + '小段' : '') };
    }
    lands.forEach((p, i) => {
      const label = seat(p), at = 'land' + i, d = p.landDraft || {}, loc = locate(p), no = no8(p.number, true), area = dec(p.area), rate = share(p.transferShare), unit = dec(unitOf(p));
      if (!no) err(label + '：地號格式不符。', 'props'); if (!area || !area[0]) err(label + '：土地面積未填。', 'props'); else if (fixed(area, 2) === null) err(label + '：土地面積最多 2 位小數。', 'props');
      if (!rate) err(label + '：移轉權利範圍未填或無法判讀。', 'props'); if (!unit || !unit[0]) err(label + '：公告土地現值未填。', at + '-unit');
      if (S(d.declaredMode) === '每平方公尺') err(label + '：另按每平方公尺申報的代碼還沒有依據，請在官網填報。', 'manual');
      const O = rate && who.O.length ? portions('O', '原所有權人', rate, label) : null, N = rate && who.N.length ? portions('N', '新所有權人', rate, label) : null;
      const prior = priorRows(work, p); if (!prior.length) err(label + '：前次移轉年月與單價未填。', at + '-prior');
      const rows = prior.map((r, j) => {
        const who1 = who.O.filter(x => x.name === S(r.owner).replace(/\s+/g, '')), ym = ym5(r.ym), u = dec(r.unit), f = S(r.share) ? share(r.share) : null, n = label + '：前次移轉第 ' + (j + 1) + ' 列';
        if (who1.length !== 1) err(n + '請選原所有權人。', at + '-prior'); if (!ym) err(n + '年月未填或格式不符（例如 110年3月）。', at + '-prior'); if (!u || !u[0]) err(n + '單價未填。', at + '-prior'); else if (fixed(u, 1) === null) err(n + '單價最多 1 位小數。', at + '-prior');
        if (S(r.share) && !f) err(n + '持分無法判讀。', at + '-prior'); if (ym && contract && ym > contract.slice(0, 5)) err(n + '年月晚於本次立約日。', at + '-prior');
        return { who: who1[0], ym, unit: u, share: f };
      });
      const single = who.O.length === 1 && rows.length === 1;
      if (rows.length && !single) { if (rows.some(r => !r.share)) {
        rows.forEach((row, index) => {
          if (!row.share) err(label + '：前次移轉第 ' + (index + 1) + ' 列缺有效持分，請依取得資料補填。', at + '-prior');
        });
      } else if (rate && !same(rows.map(r => r.share).reduce(add), rate)) err(label + '：前次移轉各列持分加總與本筆移轉持分不同。', at + '-prior'); who.O.filter(x => x.name && !rows.some(r => r.who === x)).forEach(x => err(`${label}：${x.title}沒有前次移轉資料。`, at + '-prior')); }
      if (!loc || !no || !area || !rate || !unit || !tpl || !agent.name || !contract) return;
      const exact = mul(area, rate), price = floor(mul(unit, exact)), tArea = round2(exact), u1 = fixed(unit, 1) || S(unitOf(p)).replace(/,/g, '');
      const given = dec(d.transferArea); if (given && given[0] * 100n / given[1] !== dec(tArea)[0] && Math.abs(Number(given[0]) / Number(given[1]) - Number(tArea)) > 0.011) err(`${label}：稅務資料填的移轉面積 ${S(d.transferArea)} 與面積×持分 ${tArea} 不同，請核對。`, at);
      if (S(d.contractAmount) && cash(d.contractAmount)!==String(price)) err(label+'：本筆契約金額與公告現值計算的 '+price+' 元不同，請核對是否需到官網另行填報。',at);
      if (!O || !N || rows.some(r => !r.who || !r.ym || !r.unit || (!single && !r.share) || fixed(r.unit, 1) === null)) return;
      const REF = '詳見標示權利範圍欄', v = { ...tpl.avm, HSN: loc.cityCode, ORG: loc.org, TOWN: loc.townCode, TRAN_AREA: tArea, LUMP_LND_AREA: fixed(area, 2), FLG_DATE: contract, NTC_SURDOCU_DATE: contract, TRD_DATE: contract, LND_MARK: loc.townCode + loc.sec + no, LOC_NM: loc.town + loc.secName + no,
        TRAN_RATE_NMRT: String(rate[0]), TRAN_RATE_DNT: String(rate[1]), TRAN_PRC: String(price), ANNO_PR_VAL_PRC: u1, PRES: String(rows.length), O_HOLDERS: String(who.O.length), N_HOLDERS: String(who.N.length), AGT_IDN: agent.id, AGENT_NM: agent.name, AGENT_ADD: agent.address, AGENT_TEL: agent.phone };
      rows.forEach((r, j) => { v['PRE_' + (j + 1)] = [r.who.id, no, r.ym, fixed(r.unit, 1), single ? '' : String(r.share[0]), single ? REF : String(r.share[1])].join('_'); });
      [['O', O], ['N', N]].forEach(([s, f]) => who[s].forEach((x, j) => { const n = '_' + (j + 1), ref = s === 'O' && single; Object.assign(v, { [s + 'IDN_BAN' + n]: x.id, [s + 'IDN_NM' + n]: x.name, [s + 'BORN_DATE' + n]: x.birth, [s + '_HOLDER_TRAN_NMRT' + n]: ref ? '' : String(f[j][0]), [s + '_HOLDER_TRAN_DNT' + n]: ref ? REF : String(f[j][1]), [s + '_PUB_HAVE' + n]: tpl.avm[s + '_PUB_HAVE_1'] ?? 'N', [s + '_HOLDER_TEL' + n]: x.phone, [s + '_HOLDER_HADDR' + n]: x.home, [s + '_HOLDER_HZIP' + n]: '', [s + '_EMAIL_ADDR' + n]: x.email, [s + '_FAX' + n]: '', [s + '_HOLDER_CADDR' + n]: x.mail, [s + '_HOLDER_CZIP' + n]: '' }); if (s === 'N') v['LND_PAY_DOCU_ADDR' + n] = x.mail; }));
      groupOf(loc).lands.push({ label, price, mark: loc.city + loc.town + loc.secName + '  ' + no + '地號', keys: avmKeys(who.O.length, who.N.length, rows.length), values: v, show: [['機關', loc.org], ['土地標示', v.LND_MARK], ['移轉面積', tArea + ' ㎡'], ['公契土地價', price], ['前次', rows.map(r => r.ym + '／' + fixed(r.unit, 1)).join('、')]] });
    });
    builds.forEach((p, i) => {
      const label = seat(p), at = 'build' + i, d = p.deedDraft || {}, loc = locate(p), no = no8(p.number, false), rate = share(p.transferShare), tax = nf(d.taxNo).replace(/-/g, ''), addr = (S(d.houseAddress) || S(p.address)).replace(/\s+/g, ''), price = dec(d.transferPrice), fl = floorRows(p), st = structureOf(p);
      if (!no) err(label + '：建號格式不符。', 'props'); if (!rate) err(label + '：移轉權利範圍未填或無法判讀。', 'props');
      if (!/^\d{11}$/.test(tax)) err(label + '：房屋稅籍編號 11 碼未填。', at + '-tax'); else if (loc && loc.verified && loc.taxCode && tax.slice(0, 2) !== loc.taxCode) err(`${label}：稅籍編號前 2 碼是 ${tax.slice(0, 2)}，${loc.town}應為 ${loc.taxCode}，請對照稅單。`, at + '-tax');
      if (!addr) err(label + '：房屋坐落未填。', at + '-addr'); else if (!/^.{2}[縣市]/.test(addr)) err(label + '：房屋坐落請從縣市開始填。', at + '-addr');
      if (!price || !price[0] || price[0] % price[1]) err(label + '：房屋契約移轉價格（公契建物價，整數元）未填。', at + '-price');
      if (!fl.length) err(label + '：各層面積未填，可從建物謄本或顧代書帶入。', at + '-floor'); fl.forEach((r, j) => { const a = dec(r.area); if (!r.label || !a || !a[0] || fixed(a, 2) === null) err(`${label}：第 ${j + 1} 層的層別或面積不符（最多 2 位小數）。`, at + '-floor'); });
      const total = fl.map(r => dec(r.area)).filter(Boolean).reduce(add, [0n, 1n]), want = [dec(p.mainArea), dec(p.attachedArea)].filter(Boolean).reduce(add, [0n, 1n]); if (fl.length && want[0] && !same(total, want)) err(`${label}：各層與附屬合計 ${fixed(total, 2) || ''} 與標的明細面積 ${fixed(want, 2) || ''} 不同。`, at + '-floor');
      if (!st) err(label + '：構造未填（依建物謄本「主要建材」）。', at + '-struct');
      const pubs = commons.filter(c => S(c.commonOf) === S(p.number) && ['city', 'district', 'section', 'subSection'].every(k => nf(c[k]) === nf(p[k]))).map(c => ({ no: no8(c.number, false), f: share(c.transferShare), a: dec(c.mainArea || c.area), label: S(c.number) }));
      pubs.forEach(c => { if (!c.no || !c.f || !c.a || fixed(c.a, 2) === null) err(`${label}：共有部分 ${c.label} 的建號、權利範圍或面積未填齊。`, 'props'); });
      const annex = opt.annex !== 'none', sub = S(((env.templates || {}).annex || {})[opt.annex]);
      if (annex && !sub) err('契稅附聯「' + opt.annex + '」的代碼還沒有依據。請先用受理過、且有填附聯的申報檔校準，或選「不隨檔」另於官網或臨櫃申報。', 'annex'); if (!annex && !warnings.includes(NO_ANNEX)) warnings.push(NO_ANNEX); if (annex && who.N.length > 1) err('新所有權人有多位時，附聯的填法還沒有依據，請選「不隨檔」。', 'annex');
      const O = rate && who.O.length ? portions('O', '原所有權人', rate, label) : null, N = rate && who.N.length ? portions('N', '新所有權人', rate, label) : null;
      if (!loc || !no || !rate || !chtTpl || !chtTpl.cht || !agent.name || !contract || !O || !N || !price || !fl.length || !addr) return;
      if (pubs.some(c => !c.no || !c.f || !c.a || fixed(c.a, 2) === null) || fl.some(r => !dec(r.area) || fixed(dec(r.area), 2) === null)) return;
      const t = chtTpl.cht, v = { ...t, HSN: loc.cityCode, REF_UNIT_CD: loc.org, HOU_LOSN: tax, HOU_LOC: addr, CONTRCT_DATE: contract, TRAN_PRC: String(price[0] / price[1]), ABATE_CLAUSE_CD: '', HOU_CNSTRT_NO: loc.townCode + loc.sec + no, MAIN_BUILD_NO: no, SEC_CHI_NM: loc.secName.split('段')[0], SSC_CHI_NM: S(p.subSection).replace(/小段$/, ''), HOU_PAY_DOCU_ADDR: '', PUB_FACs: String(pubs.length),
        T459S: String(annex ? fl.length : 0), HOU_ATT_YN_MK: annex ? 'Y' : 'N', HOU_FLOORs: String(fl.length), UN_STR_MK: t.UN_STR_MK, F: t.F, O_HOLDERS: String(who.O.length), N_HOLDERS: String(who.N.length), AGENT_IDN_BAN: agent.id, AGENT_NM: agent.name, AGENT_ADD: agent.address, AGENT_TEL_NO: agent.phone };
      pubs.forEach((c, j) => Object.assign(v, { ['PUB_FAC_SHR_NMRT_' + (j + 1)]: String(c.f[0]), ['PUB_FAC_SHR_DNT_' + (j + 1)]: String(c.f[1]), ['PUB_FAC_CNSTRT_NO_' + (j + 1)]: c.no, ['PUB_FAC_AREA_' + (j + 1)]: fixed(c.a, 2) }));
      fl.forEach((r, j) => { const n = '_' + (j + 1), a = fixed(dec(r.area), 2); Object.assign(v, { ['HOU_FLOOR_NO' + n]: r.label, ['HOU_AREA' + n]: a, ['STRUC_CD' + n]: st }, annex ? { ['SUB_FLOOR_NO' + n]: r.label, ['SUB_AREA' + n]: a, ['SUB_USE_CD' + n]: sub, ['SUB_HOU_IDN_BAN' + n]: who.N[0].id, ['OTH_PRVLG_MK' + n]: 'N' } : {}); });
      [['O', O], ['N', N]].forEach(([s, f]) => who[s].forEach((x, j) => { const n = '_' + (j + 1); Object.assign(v, { [s + '_HOLDER_IDN_BAN' + n]: x.id, [s + '_HOLDER_NM' + n]: x.name, [s + 'BORN_DATE' + n]: x.birth, [s + '_HOLDER_TRAN_NMRT' + n]: String(f[j][0]), [s + '_HOLDER_TRAN_DNT' + n]: String(f[j][1]), [s + '_PUB_HAVE' + n]: t[s + '_PUB_HAVE_1'] ?? 'N', [s + '_HOLDER_TEL' + n]: x.phone, [s + '_HOLDER_HADDR' + n]: x.home, [s + '_HOLDER_CADDR' + n]: x.mail, [s + '_EMAIL_ADDR' + n]: x.email, [s + '_FAX' + n]: '', [s + '_HOLDER_ID_CD' + n]: t[s + '_HOLDER_ID_CD_1'] ?? '', [s + '_HOLDER_OWNER_TP' + n]: t[s + '_HOLDER_OWNER_TP_1'] ?? 'B' }); }));
      groupOf(loc).builds.push({ label, price: price[0] / price[1], mark: addr, keys: chtKeys(who.O.length, who.N.length, pubs.length, fl.length, annex), values: v, show: [['機關', loc.org], ['建物標示', v.HOU_CNSTRT_NO], ['稅籍編號', tax], ['公契建物價', v.TRAN_PRC], ['層數', fl.length + ' 列'], ['共有部分', pubs.length + ' 筆']] });
    });
    const stampSide = opt.stamp === 'separate';
    [...groups.values()].forEach((g, gi) => {
      const files = [], base = packageId(contract, env.now, gi);
      g.lands.forEach((x, i) => files.push({ name: 'AVM' + pad(i + 1, 3), kind: '土地增值稅', ...x })); g.builds.forEach((x, i) => files.push({ name: 'CHT' + pad(i + 1, 3), kind: '契稅', ...x }));
      if (stampSide && tpl && !tpl.smi) warnings.push('校準用的檔案沒有印花稅，這次不產生印花稅申報檔。');
      if (stampSide && tpl && tpl.smi && agent.name && who.N.length) [[g.lands, true], [g.builds, false]].forEach(([list, land]) => {
        if (!list.length) return; const amt = list.reduce((s, x) => s + x.price, 0n), n = who.N[0], target = list[0].mark + (list.length > 1 ? '等' + list.length + (land ? '筆' : '戶') : ''), tax = amt / 1000n;
        if (!tax) { warnings.push((land ? '土地' : '建物') + '印花稅不足 1 元，未產生印花稅申報檔。'); return; }
        const values = { VOUCH_TARGET: target, VOUCH_NM_CD: tpl.smi.VOUCH_NM_CD, IDN_BAN: n.id, BAN_NM: n.name, BAN_ADDR: n.home, ZIP_CD: '', TEL_NO: '', MOBILEPHONE: '', EMAIL: '', AGT_IDN_BAN: agent.id, AGT_NM: agent.name, AGT_ADDR: agent.address, AGT_ZIP_CD: '', AGT_TEL_NO: agent.phone, AGT_MOBIL_NO: agent.mobile, AGT_EMAIL: agent.email || '', VOUCH_APP_DATE: contract, VOUCH_AMT: String(amt), TAX: String(tax) };
        files.push({ name: 'SMI' + pad(files.filter(x => x.name.startsWith('SMI')).length + 1, 2), kind: '印花稅', label: land ? '土地' : '建物', keys: smiKeys(land), values, show: [['憑證金額', amt], ['應納印花稅', tax], ['納稅義務人', n.name]] });
        if (list.length > 1) warnings.push(`${land ? '土地' : '建物'}有 ${list.length} 筆，印花稅合併一張，憑證標的寫「${target}」。`);
        if (who.N.length > 1) warnings.push(`印花稅納稅義務人以第一位新所有權人「${n.name}」申報。`);
      });
      if (files.length > 30) err('同一機關超過 30 個申報檔，請分批辦理。', 'manual');
      const header = [g.town.org, g.town.taxCode, agent.id, agent.id, 'null', 'null', 'null', 'null', String(files.length), (tpl && tpl.header && tpl.header.version) || FORMAT.version, g.town.cityCode];
      if (tpl) packages.push({ id: base, town: g.town, header, files });
    });
    packages.forEach(p => p.files.forEach(f => f.keys.forEach(k => { const v = f.values[k]; if (v === undefined) { err(`內部錯誤：${f.kind}缺少欄位 ${k}，請回報。`, 'bug'); return; } const bad = badChar(v); if (bad) err(`${f.kind}「${f.label}」的${/NM/.test(k) ? '姓名' : /ADD/.test(k) ? '地址' : k}有申報檔不能表示的字「${bad}」，請在官網填報。`, 'manual'); })));
    if (packages.length > 1) warnings.push(`標的分屬 ${packages.length} 個行政區，會產生 ${packages.length} 個申報檔，請逐一上傳。`);
    // 樣本沒有、靠排列規則推定的部分：逐項列給承辦看，確認後才給檔
    const inferred = [], more = (cond, text) => { if (cond && !inferred.includes(text)) inferred.push(text); }, calibrated = !!(tpl && /^校準/.test(tpl.from)), all = packages.flatMap(p => p.files), L1 = all.filter(f => f.name.startsWith('AVM')), B1 = all.filter(f => f.name.startsWith('CHT'));
    if (sale && checkPrice.stated && L1.length===lands.length && B1.length===builds.length && L1.length+B1.length && [...L1,...B1].every(f=>cash(f.values.TRAN_PRC)) &&
      [...L1,...B1].reduce((n,f)=>n+BigInt(f.values.TRAN_PRC),0n)!==BigInt(checkPrice.stated))
      err('地方稅申報檔各筆價款合計與公契總額不同，請核對分件與契約內容，勿直接送出。','reason');
    if (packages.length) {
      more(!calibrated, '整體格式只對照過 1 份公司舊申報檔，沒有機關受理紀錄。');
      more(true, '「申報日」欄填公契立約日（舊申報檔兩者相同，官方未公開欄位定義）。');
      more(L1.length > 1 || B1.length > 1, '多筆土地或多戶：檔案編號依序排列是推定。'); more((who.O || []).length > 1 || (who.N || []).length > 1, '多位所有權人：欄名依序編號是推定。'); more(L1.some(f => Number(f.values.PRES) > 1), '前次移轉多列：欄名與持分寫法是推定。');
      more(!L1.length || !B1.length, '只有土地或只有建物：舊申報檔兩者都有。'); more(B1.some(f => f.values.PUB_FACs !== '1'), '共有部分不是 1 筆：欄位增減是推定。'); more(B1.some(f => f.values.HOU_ATT_YN_MK === 'N'), '契稅附聯不隨檔：舊申報檔有附聯，不隨檔的寫法是推定。');
      more(packages.length > 1, '跨行政區分檔：分法是推定。'); more(packages.some(p => p.town.org !== '74'), '受理機關不是新化分局：機關代碼取自申報軟體設定表，沒有實際申報檔可核對。'); more(all.filter(f => f.name.startsWith('SMI')).some(f => /等\d+[筆戶]$/.test(f.values.VOUCH_TARGET)), '印花稅多筆合併一張：憑證標的文字是推定。');
    }
    const declares = [];
    if (L1.length) {
      declares.push(calibrated ? '土地增值稅依「' + reason + '・' + opt.use + '」校準檔帶入代碼，請與本案核對。' : '土地增值稅採一般稅率，未申請自用住宅、不課徵或減免。');
      declares.push('土地類別已選「' + opt.zone + '」，請核對申報移轉現值。');
    }
    if (B1.length) {
      declares.push(/^校準/.test(chtTpl.from) ? '契稅核課方式與房屋註記依校準檔，請核對適用本案。' : '契稅採評定標準價格核課，未申請減免。請核對房屋有無未辦保存登記部分。');
      declares.push(opt.annex === 'none' ? '契稅附聯不隨檔。' : '契稅附聯已選「' + opt.annex + '」。');
    }
    if (packages.length) {
      const stamps = all.filter(f => f.kind === '印花稅');
      declares.push(stamps.length ? '隨檔含 ' + stamps.length + ' 份印花稅資料，請核對憑證及納稅義務人。' : '本次申報檔未包含印花稅資料。');
    }
    const seen = new Set(), dedupe = list => list.filter(x => { const t = x.text || x; if (seen.has(t)) return false; seen.add(t); return true; });
    return { reason, key, template: tpl ? tpl.from : '', options: opt, errors: dedupe(errors), warnings: dedupe(warnings), inferred, declares, packages, ok: !errors.length && packages.length > 0 };
  }
  function agentOf(a) {
    a = a || {}; const key = a.mode === 'dual' ? (a.roles || {}).tax : 'primary'; if (!['primary', 'secondary'].includes(key)) return { name: '' };
    const p = (a.profiles || {})[key] || {}; return { name: S(a[key]).replace(/\s+/g, ''), id: nf(p.id).toUpperCase(), address: S(p.address).replace(/\s+/g, ''), phone: firstPhone(p.phone), mobile: phones(p.phone).find(x => /^09\d{8}$/.test(x)) || '', email: S(p.email), verified: !!(a.verified && a.verified.tax) };
  }
  // 官方要求資料匣以英文命名；只用日期與時間，不含姓名、證號
  function packageId(contract, now, i) {
    const d = now instanceof Date ? now : new Date();
    let suffix = '';
    for (let n = i; n > 0; n = Math.floor((n - 1) / 26)) suffix = String.fromCharCode(65 + (n - 1) % 26) + suffix;
    return 'HG' + pad(d.getFullYear() - 1911, 3) + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) + pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + suffix;
  }
  function badChar(v) { const s = String(v); if (/[\r\n\x00-\x1f\x7f]/.test(s)) return '換行'; for (const c of s) { let b; try { b = FMT.encodeBig5Strict(c); } catch (e) { return c; } if (!common(b)) return c; } return ''; }
  // 瀏覽器的 Big5 含香港增補字，機關系統（CP950）讀不到；只放行 CP950 共同範圍，罕用字一律擋下改在官網填
  const common = b => b.length === 1 || (b.length === 2 && b[0] >= 0xa1 && b[0] <= 0xf9 && !(b[0] === 0xc6 && b[1] >= 0xa1) && b[0] !== 0xc7 && b[0] !== 0xc8);
  const body = f => f.keys.map(k => k + '=' + f.values[k]).join('\r\n');
  const headerText = p => p.header.map(v => ' ' + v + ' ').join(',') + '\r\n';
  // 產檔後立刻讀回：檔名、欄位順序、每一格內容、檔數都要一致，否則不給檔
  async function build(work, agency, env = {}) {
    const r = plan(work, agency, env); if (!r.ok) throw new Error(r.errors.length ? r.errors.map(x => x.text).join('\n') : '沒有可產生的申報檔。');
    if (env.acknowledged !== true) throw new Error('請先看過「會申報的選項」與「推定的部分」並勾選確認。');
    const out = []; for (const p of r.packages) {
      const path = n => `${p.id}/${n}_${p.id}.csv`, entries = [{ name: path('HEADER'), bytes: FMT.encodeBig5Strict(headerText(p)) }, ...p.files.map(f => ({ name: path(f.name), bytes: FMT.encodeBig5Strict(body(f)) }))];
      const bytes = FMT.writeFilingArchive(entries); await verify(bytes, p); out.push({ filename: p.id + '.zip', bytes, id: p.id, town: p.town, files: p.files.map(f => ({ name: f.name, kind: f.kind, label: f.label, show: f.show })) });
    }
    return { packages: out, warnings: r.warnings };
  }
  async function verify(bytes, p) {
    const entries = await FMT.readFilingArchive(bytes), dec5 = new TextDecoder('big5', { fatal: true }), by = new Map(entries.map(e => [e.name, dec5.decode(e.bytes)])), bad = m => { throw new Error('產檔自我檢查不通過（' + m + '），沒有輸出檔案。'); };
    if (by.size !== p.files.length + 1) bad('檔數');
    const h = FMT.parseHeader(by.get(`${p.id}/HEADER_${p.id}.csv`) || '').map(x => x.trim()); if (h.length !== 11 || h.some((v, i) => v !== p.header[i]) || Number(h[8]) !== p.files.length) bad('標頭');
    for (const f of p.files) { const t = by.get(`${p.id}/${f.name}_${p.id}.csv`); if (!t) bad(f.name); const lines = t.split('\r\n'); if (lines.length !== f.keys.length) bad(f.name + ' 欄數'); lines.forEach((l, i) => { const at = l.indexOf('='); if (l.slice(0, at) !== f.keys[i] || l.slice(at + 1) !== f.values[f.keys[i]]) bad(f.name + ' ' + f.keys[i]); }); }
    return true;
  }
  /* ---------- 校準：讀一份機關受理過的申報檔，只留代碼 ----------
     回傳物件只含白名單欄名與最多 2 字的代碼、欄位數量與是非題，不含檔名、姓名、證號、地址、金額。 */
  async function learn(input) {
    let entries; try { entries = await FMT.readFilingArchive(input); } catch (e) { throw new Error('讀不到這個 ZIP，請確認是申報用的壓縮檔。'); }
    const docs = { AVM: [], CHT: [], SMI: [] }; let header = null, encoding = true;
    for (const e of entries) { const m = /(?:^|\/)(HEADER|AVM|CHT|SMI)\d*_[^/]*\.csv$/i.exec(e.name); if (!m) continue; let t; try { t = new TextDecoder('big5', { fatal: true }).decode(e.bytes); } catch (x) { encoding = false; continue; } const k = m[1].toUpperCase(); if (k === 'HEADER') { try { header = FMT.parseHeader(t, null).map(x => x.trim()); } catch (x) { header = []; } } else docs[k].push(t.split(/\r\n|\n|\r/).filter(Boolean).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; })); }
    if (!docs.AVM.length && !docs.CHT.length) throw new Error('這個 ZIP 裡沒有土地增值稅（AVM）或契稅（CHT）的申報檔。');
    const report = { encoding, files: { AVM: docs.AVM.length, CHT: docs.CHT.length, SMI: docs.SMI.length }, header: { fields: header ? header.length : 0, version: header && /^V\d{1,2}\.\d{1,3}$/.test(header[9] || '') ? header[9] : '', sameVersion: !!header && header[9] === FORMAT.version }, avm: {}, cht: {}, smi: {}, issues: [], facts: {} };
    const num = (o, k) => /^\d{1,2}$/.test(o[k] || '') ? Number(o[k]) : 0;
    const read = (list, kind, flags, layout) => {
      const out = {}; let extra = 0, missing = 0, order = true, varied = false;
      list.forEach(rows => {
        const o = Object.fromEntries(rows), want = layout(o), keys = rows.map(r => r[0]), set = new Set(want); extra += keys.filter(k => !set.has(k)).length; missing += want.filter(k => !(k in o)).length; if (keys.join() !== want.join()) order = false;
        flags.forEach(k => { const v = o[k]; if (v === undefined || !SHORT.test(v)) { if (v !== undefined && v !== '') report.issues.push(`${kind} 的 ${k} 不是短代碼，沒有學習。`); return; } if (k in out && out[k] !== v) varied = true; out[k] = v; });
      });
      return { out, extra, missing, order, varied };
    };
    if (docs.AVM.length) {
      const a = read(docs.AVM, '土地增值稅', AVM_FLAGS, o => avmKeys(num(o, 'O_HOLDERS'), num(o, 'N_HOLDERS'), num(o, 'PRES'))); report.avm = a.out; report.facts.avm = { same: !a.extra && !a.missing && a.order, extra: a.extra, missing: a.missing };
      if (a.extra || a.missing) report.issues.push(`土地增值稅檔比目前格式多 ${a.extra} 欄、少 ${a.missing} 欄，這一類還不能產檔。`); if (a.varied) report.issues.push('同一份檔案裡各筆土地的代碼不同，請改選只有一種用地的申報檔。');
      const o = Object.fromEntries(docs.AVM[0]), ar = dec(o.LUMP_LND_AREA), un = dec(o.ANNO_PR_VAL_PRC), rt = share((o.TRAN_RATE_NMRT || '') + '/' + (o.TRAN_RATE_DNT || '')); report.facts.priceRule = !!(ar && un && rt && String(floor(mul(un, mul(ar, rt)))) === o.TRAN_PRC); report.facts.flagDate = o.FLG_DATE === o.TRD_DATE; report.facts.single = num(o, 'O_HOLDERS') === 1; const t = SEC.byCode(o.HSN, o.TOWN); report.facts.org = t ? t.org === o.ORG : null;
    }
    if (docs.CHT.length) {
      const c = read(docs.CHT, '契稅', CHT_FLAGS, o => chtKeys(num(o, 'O_HOLDERS'), num(o, 'N_HOLDERS'), num(o, 'PUB_FACs'), num(o, 'HOU_FLOORs'), o.HOU_ATT_YN_MK === 'Y')); report.cht = c.out; report.facts.cht = { same: !c.extra && !c.missing && c.order, extra: c.extra, missing: c.missing };
      if (c.extra || c.missing) report.issues.push(`契稅檔比目前格式多 ${c.extra} 欄、少 ${c.missing} 欄，這一類還不能產檔。`); if (c.varied) report.issues.push('同一份檔案裡各戶的代碼不同，請改選只有一種契別的申報檔。');
      const uses = new Set(docs.CHT.flatMap(rows => rows.filter(([k]) => /^SUB_USE_CD_\d+$/.test(k)).map(([, v]) => v))); report.annexCode = uses.size === 1 && /^[A-Z0-9]{1,2}$/.test([...uses][0]) ? [...uses][0] : ''; delete report.cht.HOU_ATT_YN_MK;
    }
    if (docs.SMI.length) { const v = new Set(docs.SMI.map(r => (r.find(x => x[0] === 'VOUCH_NM_CD') || [])[1])); if (v.size === 1 && /^[A-Z0-9]{1,2}$/.test([...v][0])) report.smi = { VOUCH_NM_CD: [...v][0] }; }
    if (!encoding) report.issues.push('檔案不是 Big5 編碼，格式可能已改版。'); if (report.header.fields !== 11) report.issues.push('標頭不是 11 欄，格式可能已改版。'); else if (!report.header.sameVersion) report.issues.push(`標頭版本是 ${report.header.version || '無法判讀'}，目前內建 ${FORMAT.version}，請先回報再使用。`);
    return report;
  }
  const districtKey = p => p.town.cityCode + '/' + p.town.townCode;
  /* 比對單一行政區。跨區各包的 AVM001 等編號會重複，每次只拿該區的欄位與標頭。 */
  async function diffCase(input, work, agency, env = {}) {
    const r = plan(work, agency, env); if (!r.ok) throw new Error('本案還有 ' + r.errors.length + ' 項待補，補齊後再比。');
    const selected = env.districtKey === undefined && r.packages.length === 1
      ? r.packages[0] : r.packages.find(p => districtKey(p) === env.districtKey);
    if (!selected) throw new Error('請先指定本案要比對的行政區，再選該區的同案 ZIP。');
    let entries; try { entries = await FMT.readFilingArchive(input); } catch (e) { throw new Error('讀不到這個 ZIP，請確認是申報用的壓縮檔。'); }
    const theirs = new Map(), rows = [], folders = new Set();
    let unknownCsv = 0, workbenchNaming = false;
    for (const entry of entries) {
      const match = /(?:^|\/)((?:HEADER|AVM|CHT|SMI)\d*)_[^/]*\.csv$/i.exec(entry.name);
      if (!match) {
        if (/\.csv$/i.test(entry.name)) unknownCsv++;
        continue;
      }
      const key = match[1].toUpperCase();
      folders.add(entry.name.slice(0,entry.name.lastIndexOf('/') + 1));
      if (key === 'HEADER') workbenchNaming = /(?:^|\/)(HG\d{11}[A-Z]*)\/HEADER_\1\.csv$/i.test(entry.name);
      if (theirs.has(key)) throw new Error('這份 ZIP 有兩份 ' + key + '，無法確認屬於哪一案。請選顧代書匯出的單一案件 ZIP。');
      try {
        theirs.set(key, new TextDecoder('big5', { fatal: true }).decode(entry.bytes));
      } catch {
        theirs.set(key, null);
      }
    }
    if (folders.size > 1) throw new Error('這份 ZIP 的報表分散在多個案件目錄。請選該區單一案件的 ZIP。');
    if (![...theirs.keys()].some(k => /^(AVM|CHT)/.test(k))) throw new Error('這個 ZIP 裡沒有土地增值稅（AVM）或契稅（CHT）的申報檔。');
    const mine = selected.files, head = theirs.get('HEADER'); let h = null; try { h = FMT.parseHeader(head || '', null).map(x => x.trim()); } catch (e) { h = []; }
    rows.push({ name: 'HEADER', state: h.length === 11 ? 'both' : 'missing', diff: h.length === 11 ? h.map((v, i) => v === selected.header[i] ? '' : '第 ' + (i + 1) + ' 欄').filter(Boolean) : [], extra: 0, missing: 0, order: true });
    mine.forEach(f => { const t = theirs.get(f.name); if (!t) { rows.push({ name: f.name, state: 'mine', diff: [], extra: 0, missing: 0, order: true }); return; } const kv = t.split(/\r\n|\n|\r/).filter(Boolean).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }), o = Object.fromEntries(kv), set = new Set(f.keys);
      rows.push({ name: f.name, state: 'both', diff: f.keys.filter(k => k in o && o[k] !== f.values[k]), extra: kv.filter(([k]) => !set.has(k)).length, missing: f.keys.filter(k => !(k in o)).length, order: kv.map(x => x[0]).join() === f.keys.join() }); });
    const only = unknownCsv + [...theirs.keys()].filter(k => k !== 'HEADER' && !mine.some(f => f.name === k)).length;
    return { rows, only, workbenchNaming, same: !only && rows.every(x => x.state === 'both' && !x.diff.length && !x.extra && !x.missing && x.order) };
  }
  // 把校準結果存成樣板：reason、use 由同仁指定；只有格式完全相同才可用來產檔
  function toTemplate(report, reason, use, when) {
    const usable = !report.issues.length && (!report.facts.avm || report.facts.avm.same) && (!report.facts.cht || report.facts.cht.same) && Object.keys(report.avm).length === AVM_FLAGS.length;
    return { key: reason + '|' + use, usable, avm: { ...report.avm }, cht: Object.keys(report.cht).length ? { ...report.cht } : undefined, smi: Object.keys(report.smi).length ? { ...report.smi } : undefined, header: { version: report.header.version }, from: '校準 ' + when, when };
  }
  // 與內建（一般買賣）逐項比對，給同仁看「跟公司現在受理的檔案一不一樣」
  function compare(report, reason, use) { const t = BUILTIN[reason + '|' + use]; if (!t) return null; const diff = []; AVM_FLAGS.forEach(k => { if (k in report.avm && report.avm[k] !== t.avm[k]) diff.push(`${k}：內建 ${t.avm[k] || '空白'}，檔案 ${report.avm[k] || '空白'}`); }); CHT_FLAGS.forEach(k => { if (k in report.cht && k in t.cht && report.cht[k] !== t.cht[k]) diff.push(`${k}：內建 ${t.cht[k] || '空白'}，檔案 ${report.cht[k] || '空白'}`); }); if (report.smi.VOUCH_NM_CD && report.smi.VOUCH_NM_CD !== t.smi.VOUCH_NM_CD) diff.push('印花稅憑證代碼不同'); return diff; }
  // 樣板只放在這台電腦；內容經白名單過濾，不含個人資料
  const KEY = 'hgFilingTemplates';
  function cleanTemplates(raw) { const out = {}; Object.entries(raw && typeof raw === 'object' ? raw : {}).forEach(([k, t]) => { const [reason, use] = k.split('|'); if (!REASONS.includes(reason) || !USES.includes(use) || !t || typeof t !== 'object') return; const only = (o, list) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([n, v]) => list.includes(n) && typeof v === 'string' && SHORT.test(v))); out[k] = { key: k, usable: t.usable === true, avm: only(t.avm, AVM_FLAGS), cht: only(t.cht, CHT_FLAGS), smi: only(t.smi, ['VOUCH_NM_CD']), header: { version: /^V\d{1,2}\.\d{1,3}$/.test(S(t.header && t.header.version)) ? t.header.version : FORMAT.version }, from: '校準 ' + (/^\d{4}-\d\d-\d\d$/.test(S(t.when)) ? t.when : ''), when: /^\d{4}-\d\d-\d\d$/.test(S(t.when)) ? t.when : '' }; if (!Object.keys(out[k].cht).length) out[k].cht = undefined; if (!Object.keys(out[k].smi).length) out[k].smi = undefined; }); const ax = (raw || {}).annex; out.annex = Object.fromEntries(ANNEX.map(a => [a, S(ax && ax[a])]).filter(([, v]) => /^[A-Z0-9]{1,2}$/.test(v))); return out; }
  const loadTemplates = () => { try { return cleanTemplates(JSON.parse(root.localStorage.getItem(KEY) || '{}')); } catch (e) { return {}; } };
  const saveTemplates = t => { try { root.localStorage.setItem(KEY, JSON.stringify(cleanTemplates(t))); return true; } catch (e) { return false; } };
  const api = { breakdown, cash, known, landBasis, originMatches, FORMAT, REASONS, USES, ZONES, ANNEX, STRUCTURES, plan, build, verify, diffCase, districtKey, learn, toTemplate, compare, loadTemplates, saveTemplates, cleanTemplates, priorRows, floorRows, structureOf, unitOf, seat, options, avmKeys, chtKeys, smiKeys, share, no8, ym5, roc7, AVM_FLAGS, CHT_FLAGS, BUILTIN };
  if (node) module.exports = api; root.HGFilingTax = api;
})(typeof window !== 'undefined' ? window : globalThis);
