/* 作業台 D20（Claude 2026-11-29）：從背表已有的資料推定登記原因、標的、受理機關與文件清單，同仁確認後才寫入。
   只讀背表既有欄位（地址、地建號、總價、買賣方、收件勾選、備註）；推不出來就留空並說明原因，不猜。 */
(function (root) {
  'use strict';
  const F = root.HGFlow || (typeof require === 'function' ? require('./hg-flow.js') : null);
  const SEC = root.HGSections || (typeof require === 'function' ? require('./hg-sections.js') : null);
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const has = v => S(v) !== '';

  /* 地址 → 縣市、鄉鎮市區 */
  function place(address) {
    const a = S(address).normalize('NFKC').replace(/\s+/g, '').replace(/^台/, '臺'), rest = a.replace(/^臺南[市縣]?/, '');
    const town = SEC.towns.find(t => rest.startsWith(t));
    if (town && (rest !== a || !/^.{2}[縣市]/.test(a))) return { city: '臺南市', district: town };
    const m = a.match(/^(.{2}[縣市])(.{1,3}?[鄉鎮市區])?/);
    if (m && m[1] !== '臺南市') return { city: m[1], district: m[2] || '' };
    return { city: m ? m[1] : '', district: '' };
  }

  /* 背表「地建號」文字 → 標的。例：大豐段557、558地號、674建號 */
  function parseSeats(text, district) {
    const out = [], issues = [];
    const s = S(text).normalize('NFKC').replace(/\([^)]*\)/g, '').replace(/(\d)[.及和與](?=\d)/g, '$1、').replace(/[,;；]/g, '、').replace(/之(?=\d)/g, '-').replace(/\s+/g, '');
    if (!s) return { seats: out, issues };
    const re = /([^\d、]*)(\d+(?:-\d+)?(?:、\d+(?:-\d+)?)*)、?(地號|建號)?/g, toks = []; let m;
    while ((m = re.exec(s))) toks.push({ head: m[1].replace(/^(地號|建號|號)+/, ''), nums: m[2].split('、'), kind: m[3] || '' });
    let cur = null;
    toks.forEach((t, i) => {
      if (t.head) {
        const raw = t.head.replace(/^[台臺]南[市縣]/, ''), town = SEC.towns.find(x => raw.startsWith(x)), body = town ? raw.slice(town.length) : raw;
        const g = body.match(/^(.*?)段(?:(.+?)小段)?$/), name = g ? g[1] : body, sub = g ? S(g[2]) : '', d = town || district;
        const here = d ? SEC.find(name, sub, d) : [], any = here.length ? here : SEC.find(name, sub, '');
        if (here.length) cur = { district: d, section: here[0].section, subSection: here.length === 1 ? here[0].sub : sub };
        else if (g && d) { cur = { district: d, section: name, subSection: sub }; if (SEC.office(d)) issues.push(any.length ? `${d}查不到「${name}段」，同名地段在${[...new Set(any.map(x => x.district))].join('、')}，請核對。` : `${d}查不到「${name}段」，請核對段名。`); }
        else if (any.length && new Set(any.map(x => x.district)).size === 1) cur = { district: any[0].district, section: any[0].section, subSection: any.length === 1 ? any[0].sub : sub };
        else if (g) { cur = { district: '', section: name, subSection: sub }; issues.push(`「${name}段」所在的區還不能確定，請補鄉鎮市區。`); }
        else { cur = null; issues.push(`「${t.head}${t.nums.join('、')}」看不出是哪一段，沒有帶入。`); }
      }
      if (!t.kind) { const nx = toks[i + 1]; t.kind = nx && !nx.head ? nx.kind : ''; }
      if (!cur) { if (!t.head) issues.push(`${t.nums.join('、')}${t.kind} 沒有寫段名，沒有帶入。`); return; }
      if (!t.kind) { issues.push(`「${t.nums.join('、')}」沒有寫地號或建號，沒有帶入。`); return; }
      t.nums.forEach(n => { const x = { kind: t.kind === '地號' ? '土地' : '建物', ...cur, number: F.normNo(n) }; if (!out.some(o => F.propKey(o) === F.propKey(x))) out.push(x); });
    });
    if (!toks.length) issues.push('地建號欄沒有地號或建號。');
    return { seats: out, issues };
  }

  const SERVICE = [[/分割繼承/, '分割繼承'], [/繼承/, '繼承'], [/夫妻贈與|配偶贈與/, '夫妻贈與'], [/贈與/, '贈與'], [/塗銷信託|信託塗銷/, '塗銷信託'], [/信託/, '信託'], [/共有物分割/, '共有物分割'], [/抵押權塗銷|塗銷/, '抵押權塗銷'], [/抵押權設定|設定/, '抵押權設定'], [/買賣/, '買賣']];
  // 登記原因：已選 → 受託業務 → 案名寫明 → 有買賣雙方與總價者推定買賣
  function typeOf(row, f) {
    const reg = f.v50Reg || {}; if (has(reg.type)) return { type: S(reg.type), why: '' };
    const svc = S(f.ledgerService), a = SERVICE.find(x => x[0].test(svc)); if (svc && a) return { type: a[1], why: '受託業務' };
    const name = S(f.propertyName) + ' ' + S(row && row['案名']) + ' ' + S(row && row['地址']), b = SERVICE.filter(x => !/設定|塗銷/.test(x[1])).find(x => x[0].test(name)); if (b) return { type: b[1], why: '案名寫明' };
    if (F.people(f.sellers).length && F.people(f.buyers).length && F.num(f.totalPrice) > 0) return { type: '買賣', why: '背表有買賣雙方與成交總價' };
    return { type: '', why: '' };
  }
  const FLAGS = [['docSellerDeed', ['landDeed', 'buildDeed']], ['docSellerSeal', ['sealS']], ['docSellerID', ['idS']], ['docBuyerSeal', ['sealB']], ['docBuyerID', ['idB']]];
  const on = v => v === true || v === 'true';

  /* 只回報「目前空白、可以帶入」的項目 */
  function infer(row, f) {
    f = f || {}; const reg = f.v50Reg || {}, out = { type: '', why: '', office: '', officeWhy: '', props: [], docs: [], got: [], issues: [], n: 0 };
    const at = place(S(f.address) || S(row && row['地址'])), seats = parseSeats(S(f.landBuildNo) || S(row && row['地建號']), at.district);
    const t = typeOf(row, f);
    if (!has(reg.type) && t.type) { out.type = t.type; out.why = t.why; }
    const type = S(reg.type) || t.type;
    const own = Array.isArray(f.v50Props) && f.v50Props.length;
    const district = at.district || (d => d.length === 1 ? d[0] : '')([...new Set((own ? f.v50Props : seats.seats).map(p => S(p.district)).filter(Boolean))]);
    if (!has(f.ledgerAuthority)) { out.office = SEC.office(district); out.officeWhy = out.office ? district : ''; }
    if (!own) {
      out.props = seats.seats.map(x => ({ kind: x.kind, city: SEC.office(x.district) ? '臺南市' : at.city, district: x.district, section: x.section.replace(/段$/, '') + '段', subSection: x.subSection ? x.subSection.replace(/小段$/, '') + '小段' : '', number: x.number, transferShare: '', ...(x.kind === '土地' ? { area: '' } : { address: S(f.address) || S(row && row['地址']), mainArea: '', attachedArea: '' }) }));
      out.issues.push(...seats.issues);
    }
    if (!(Array.isArray(reg.docs) && reg.docs.length) && type) {
      const w = { ...f, v50Props: own ? f.v50Props : out.props };
      out.docs = F.defaultDocs(type, w);
      FLAGS.forEach(([k, ids]) => { if (on(f[k])) out.docs.filter(d => ids.includes(d.id)).forEach(d => { d.status = '已收'; d.date = S(f[k + 'Date']).slice(0, 10); out.got.push(d.name); }); });
    }
    out.n = (out.type ? 1 : 0) + (out.office ? 1 : 0) + (out.props.length ? 1 : 0) + (out.docs.length ? 1 : 0);
    return out;
  }
  // 寫入案件物件（只填空白）；回傳寫了什麼
  function apply(f, inf, agent) {
    const done = []; f.v50Reg = f.v50Reg || {};
    if (inf.type && !has(f.v50Reg.type)) { f.v50Reg.type = inf.type; done.push('登記原因'); }
    if (inf.office && !has(f.ledgerAuthority)) { f.ledgerAuthority = inf.office; done.push('受理機關'); }
    if (has(agent) && !has(f.ledgerRegistrationAgent) && !has(f.ledgerAgent)) { f.ledgerRegistrationAgent = S(agent); done.push('登記代理人'); }
    if (inf.props.length && !(Array.isArray(f.v50Props) && f.v50Props.length)) { f.v50Props = inf.props.map(p => ({ ...p })); done.push(`標的 ${inf.props.length} 筆`); }
    if (inf.docs.length && !(Array.isArray(f.v50Reg.docs) && f.v50Reg.docs.length)) { f.v50Reg.docs = inf.docs.map(d => ({ ...d })); done.push(`文件清單 ${inf.docs.length} 項`); }
    return done;
  }
  const seatText = props => {
    const g = new Map(); props.forEach(p => { const k = `${p.district}${S(p.section).replace(/段$/, '')}段${p.subSection ? S(p.subSection).replace(/小段$/, '') + '小段' : ''}`, o = g.get(k) || { 土地: [], 建物: [] }; o[p.kind].push(p.number); g.set(k, o); });
    return [...g].map(([k, o]) => `${k} ${[o.土地.length ? o.土地.join('、') + ' 地號' : '', o.建物.length ? o.建物.join('、') + ' 建號' : ''].filter(Boolean).join('、')}`).join('；');
  };

  /* 背表特約／備註裡會影響辦案的字眼（只提示，不判斷） */
  const TAGS = [[/自用住?宅?用?地?稅率|自用稅率|自用住宅/, '土增稅：自用稅率'], [/一般稅率/, '土增稅：一般稅率'], [/不課徵|農業用地作農業使用|農用證明/, '農地不課徵／農用證明'], [/鑑界/, '鑑界'], [/農舍/, '農舍'], [/信託/, '信託'], [/租約|出租|租賃/, '租約'], [/代償|塗銷/, '代償／塗銷'], [/假扣押|查封|預告登記|限制登記/, '限制登記'], [/搬遷|點交/, '搬遷／點交'], [/天然瓦斯|瓦斯/, '瓦斯分算'], [/管理費/, '管理費'], [/違建|增建|未保存/, '增建／未保存'], [/解除(契約|條件)|無條件解約|貸款.{0,12}(不足|未達|成)/, '貸款不足約定']];
  const noteTags = text => { const t = S(text); const tags = TAGS.filter(x => x[0].test(t)).map(x => x[1]); return /自用稅率|自用住宅/.test(t) && /一般稅率/.test(t) ? [...tags, '稅率寫了兩種，請確認'] : tags; };

  const api = { place, parseSeats, typeOf, infer, apply, seatText, noteTags };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HGInfer = api;
})(typeof window !== 'undefined' ? window : globalThis);
