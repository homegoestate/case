/* 作業台 D19（Claude 2026-11-29）：辦案流程規則（不含畫面，可單元測試）。
   登記原因設定、應備文件、送件前檢核、規費印花試算、交屋稅費分算、沿用舊案資料、Word 範本套印、民國日期。
   資料只存在本案 v50Reg（docs／checks／fixLog／linked／mortgage／release／handover），不新增資料表。
   檢核項目整理自：臺中市政府地政局「土地登記申請案件常見補正事項」、新北市新莊地政事務所「登記案件常見補正駁回事項」（111.05）與各條文，
   他縣市整理，臺南各所要求可能不同；產出均為草稿，須經地政士核對。 */
(function (root) {
  'use strict';
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const has = v => S(v) !== '';
  const num = v => { const n = Number(S(v).normalize('NFKC').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
  const money = n => Math.round(Number(n) || 0).toLocaleString('zh-TW');
  const arr = v => Array.isArray(v) ? v : [];
  const BLANK = '＿＿＿＿';
  const pad = n => String(n).padStart(2, '0');

  /* ---------- 民國日期 ---------- */
  const validYmd = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; };
  // 接受 1151129、115/11/29、115.11.29、115年11月29日、民國115年…、2026-11-29、20261129；回傳 ISO，無法判讀回傳 null，空白回傳 ''
  function parseDate(text) {
    let s = S(text).normalize('NFKC').replace(/中華民國|民國/g, '').replace(/\s+/g, '');
    if (!s) return '';
    let y, m, d, g;
    if ((g = s.match(/^(\d{2,4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})日?$/))) { [y, m, d] = [+g[1], +g[2], +g[3]]; }
    else if (/^\d{8}$/.test(s)) { [y, m, d] = [+s.slice(0, 4), +s.slice(4, 6), +s.slice(6)]; }
    else if (/^\d{7}$/.test(s)) { [y, m, d] = [+s.slice(0, 3), +s.slice(3, 5), +s.slice(5)]; }
    else if (/^\d{6}$/.test(s)) { [y, m, d] = [+s.slice(0, 2), +s.slice(2, 4), +s.slice(4)]; }
    else return null;
    if (y < 1000) y += 1911;
    if (y < 1800 || y > 2200 || !validYmd(y, m, d)) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  const toDate = iso => { const g = S(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return g && validYmd(+g[1], +g[2], +g[3]) ? new Date(+g[1], +g[2] - 1, +g[3]) : null; };
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const roc = (iso, sep) => { const d = toDate(iso); if (!d) return ''; const y = d.getFullYear() - 1911; return sep === '年' ? `${y} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日` : `${y < 1 ? '前' + (1 - y) : pad(y).padStart(3, '0')}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`; };
  const rocLong = iso => toDate(iso) ? `中華民國 ${roc(iso, '年')}` : `中華民國 ${BLANK} 年 ${BLANK} 月 ${BLANK} 日`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const addMonths = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth() + n, d.getDate()); if (x.getDate() !== d.getDate()) x.setDate(0); return x; };
  const dayDiff = (a, b) => Math.round((b - a) / 86400000);

  /* ---------- 權利範圍（分數，BigInt 精確） ---------- */
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
  function share(text) {
    const s = S(text).normalize('NFKC').replace(/\s+/g, '');
    if (/^(全部|全筆|1\/1|1分之1)$/.test(s)) return [1n, 1n];
    const g = s.match(/^(\d{1,12})\/(\d{1,12})$/) || (m => m && [m[0], m[2], m[1]])(s.match(/^(\d{1,12})分之(\d{1,12})$/));
    if (!g) return null;
    const n = BigInt(g[1]), d = BigInt(g[2]);
    if (!n || !d || n > d) return null;
    const k = gcd(n, d); return [n / k, d / k];
  }
  const addShare = (a, b) => { const n = a[0] * b[1] + b[0] * a[1], d = a[1] * b[1], k = gcd(n, d); return [n / k, d / k]; };
  const shareText = f => f[0] === f[1] ? '全部' : `${f[0]}/${f[1]}`;
  const shareNum = t => { const f = share(t); return f ? Number(f[0]) / Number(f[1]) : 0; };
  const ping = v => { const n = num(v); return n ? (Math.round(n * 0.3025 * 100) / 100).toLocaleString('zh-TW') : ''; };

  /* ---------- 登記原因設定 ----------
     event：申請書(3)登記事由；ev/box：勾選列與原因框；ref：申請書(5)詳如；kind：背表紀錄簿類別；tax：是否報土增稅／契稅 */
  const TYPE = {
    買賣: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '買賣移轉', tax: 1, deed: 'sale-contract', stamp: 1, fee: 1, group: '所有權移轉' },
    贈與: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '贈與移轉', tax: 1, deed: 'gift-contract', stamp: 1, fee: 1, group: '所有權移轉' },
    夫妻贈與: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '贈與移轉', tax: 1, deed: 'gift-contract', stamp: 1, fee: 1, group: '所有權移轉' },
    交換: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '', tax: 1, stamp: 1, fee: 1, group: '所有權移轉' },
    共有物分割: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '共有物分割', tax: 1, stamp: 1, fee: 1, group: '所有權移轉' },
    拍賣: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '', fee: 1, group: '所有權移轉' },
    判決移轉: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '', tax: 1, fee: 1, group: '所有權移轉' },
    和解移轉: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '', tax: 1, fee: 1, group: '所有權移轉' },
    調解移轉: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '', tax: 1, fee: 1, group: '所有權移轉' },
    剩餘財產差額分配: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '', tax: 1, fee: 1, group: '所有權移轉' },
    繼承: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '繼承登記', fee: 1, group: '繼承' },
    分割繼承: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '分割繼承', stamp: 1, fee: 1, group: '繼承' },
    遺囑繼承: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '繼承登記', fee: 1, group: '繼承' },
    信託: { event: '所有權移轉登記', ev: 'transfer', ref: '契約書', kind: '信託登記', group: '信託' },
    塗銷信託: { event: '所有權移轉登記', ev: 'transfer', ref: '登記清冊', kind: '信託塗銷', group: '信託' },
    抵押權設定: { event: '抵押權登記', ev: 'mortgage', ref: '契約書', kind: '抵押權設定', mort: 1, fee: 1, group: '抵押權' },
    抵押權塗銷: { event: '抵押權塗銷登記', ev: 'release', ref: '登記清冊', kind: '抵押權塗銷', noFee: 1, group: '抵押權' },
    權利價值變更: { event: '抵押權內容變更登記', ev: 'change', ref: '契約書', kind: '', mort: 1, group: '抵押權' },
    權利內容等變更: { event: '抵押權內容變更登記', ev: 'change', ref: '契約書', kind: '', mort: 1, group: '抵押權' },
    預告登記: { event: '預告登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    塗銷預告登記: { event: '預告登記塗銷', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    住址變更: { event: '住址變更登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    更名: { event: '更名登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    門牌整編: { event: '標示變更登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    書狀補給: { event: '書狀補給登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' },
    書狀換給: { event: '書狀換給登記', ev: 'other', ref: '登記清冊', kind: '', noFee: 1, group: '其他' }
  };
  const TYPES = Object.keys(TYPE);
  const typeInfo = t => TYPE[S(t)] || {};
  const isGift = t => /贈與/.test(S(t));
  const isInherit = t => /繼承/.test(S(t));

  /* ---------- 應備文件（附繳證件＋收件控管） ----------
     side：誰要給；attach：是否列入申請書(6)附繳證件；n：份數（L＝土地筆數、B＝建物筆數、LB＝合計、S＝賣方人數、P＝買方人數） */
  const D = (id, name, side, n, o) => Object.assign({ id, name, side, n: n || 1, attach: true }, o || {});
  const DEED = [D('landDeed', '土地所有權狀', '賣方', 'L', { need: 'L' }), D('buildDeed', '建物所有權狀', '賣方', 'B', { need: 'B' })];
  const ID_S = D('idS', '義務人身分證影本', '賣方', 'S'), ID_B = D('idB', '權利人身分證影本', '買方', 'P');
  const SEAL_S = D('sealCert', '印鑑證明', '賣方', 'S', { issued: true, hint: '以登記原因發生日期前 1 年以後核發者為限，申請目的須與本案相符（土地登記規則第40條）' });
  const KEEP_S = D('sealS', '印鑑章', '賣方', 1, { attach: false }), KEEP_B = D('sealB', '印章', '買方', 1, { attach: false });
  const TAXES = [D('landTax', '土地增值稅繳（免）稅證明', '機關', 1, { need: 'L' }), D('deedTax', '契稅繳（免）稅證明', '機關', 1, { need: 'B' })];
  const PARTY_BASE = [...DEED, SEAL_S, ID_S, ID_B, KEEP_S, KEEP_B];
  const DOCS = {
    買賣: [D('saleDeed', '買賣移轉契約書正副本', '自備', 2), ...PARTY_BASE, ...TAXES],
    贈與: [D('giftDeed', '贈與移轉契約書正副本', '自備', 2), ...PARTY_BASE, D('giftTax', '贈與稅繳（免）納證明書', '機關', 1), ...TAXES],
    交換: [D('swapDeed', '交換移轉契約書正副本', '自備', 2), ...PARTY_BASE, ...TAXES],
    共有物分割: [D('splitDeed', '共有物所有權分割契約書正副本', '自備', 2), ...PARTY_BASE, ...TAXES],
    拍賣: [D('auction', '不動產權利移轉證書正影本', '買方', 1), ID_B, KEEP_B, D('deedTax', '契稅繳（免）稅證明', '機關', 1, { need: 'B' })],
    判決移轉: [D('judge', '法院判決書正影本', '買方', 1), D('judgeFinal', '判決確定證明書正影本', '買方', 1), ID_B, KEEP_B, ...TAXES],
    和解移轉: [D('settle', '和解筆錄正影本', '買方', 1), ID_B, KEEP_B, ...TAXES],
    調解移轉: [D('mediate', '調解筆錄（調解書）正影本', '買方', 1), ID_B, KEEP_B, ...TAXES],
    剩餘財產差額分配: [D('marDeed', '剩餘財產差額分配協議書', '自備', 2), ...PARTY_BASE, D('marProof', '足資證明文件（離婚或死亡、國稅局核定）', '買方', 1), ...TAXES],
    繼承: [D('tree', '繼承系統表', '自備', 1), D('huDead', '被繼承人除戶戶籍謄本', '買方', 1), D('huHeir', '繼承人現戶戶籍謄本', '買方', 'P'), D('estTax', '遺產稅繳清（免稅）證明書', '機關', 1, { hint: '須經稅捐機關查註無欠繳地價稅、房屋稅' }), ...DEED.map(d => ({ ...d, side: '買方' })), ID_B, KEEP_B, D('renounce', '拋棄繼承准予備查文件（有拋棄者）', '買方', 1, { opt: true })],
    抵押權設定: [D('mortDeed', '抵押權設定契約書正副本', '銀行', 2), ...DEED.map(d => ({ ...d, side: '義務人' })), D('sealCert', '印鑑證明', '義務人', 1, { issued: true, hint: SEAL_S.hint }), D('idS', '義務人身分證影本', '義務人', 1), D('bankAuth', '銀行法人資格及代理人授權文件', '銀行', 1, { opt: true, hint: '銀行已向地政機關核備者，依核備文號辦理' })],
    抵押權塗銷: [D('release', '抵押權塗銷同意書（清償證明書）', '銀行', 1), D('otherDeed', '他項權利證明書', '銀行', 1), D('mortOld', '原抵押權設定契約書', '銀行', 1, { opt: true }), D('idS', '權利人（所有權人）身分證影本', '賣方', 1)],
    權利價值變更: [D('mortDeed', '抵押權變更契約書正副本', '銀行', 2), D('otherDeed', '他項權利證明書', '銀行', 1), D('sealCert', '印鑑證明', '義務人', 1, { issued: true }), D('idS', '義務人身分證影本', '義務人', 1)],
    信託: [D('trustDeed', '信託契約書正副本', '自備', 2), ...PARTY_BASE, ...TAXES],
    塗銷信託: [D('trustEnd', '塗銷信託同意書', '自備', 1), ...PARTY_BASE],
    預告登記: [D('preNote', '預告登記同意書', '自備', 1), ...DEED, SEAL_S, ID_S, ID_B],
    塗銷預告登記: [D('preNoteOff', '預告登記塗銷同意書', '自備', 1), D('sealCert', '請求權人印鑑證明', '請求權人', 1, { issued: true }), ID_S, ID_B],
    住址變更: [...DEED, ID_S], 更名: [...DEED, ID_S, D('huName', '載有更名記事之戶籍資料', '賣方', 1)], 門牌整編: [D('buildDeed', '建物所有權狀', '賣方', 'B'), D('addrProof', '門牌整編證明', '賣方', 1), ID_S],
    書狀補給: [D('lostAff', '書狀滅失切結書', '自備', 1), SEAL_S, ID_S, KEEP_S], 書狀換給: [...DEED, ID_S]
  };
  DOCS.夫妻贈與 = DOCS.贈與; DOCS.權利內容等變更 = DOCS.權利價值變更;
  DOCS.分割繼承 = [D('partDeed', '遺產分割協議書正副本', '自備', 2, { hint: '正本按不動產價值千分之一貼印花（印花稅法第5、7條）' }), ...DOCS.繼承, D('sealCert', '全體繼承人印鑑證明', '買方', 'P', { issued: true, hint: SEAL_S.hint })];
  DOCS.遺囑繼承 = [D('will', '遺囑', '買方', 1), ...DOCS.繼承];
  const people = list => arr(list).filter(p => p && has(p.name) && p.role !== '代理人');
  const lands = w => arr(w && w.v50Props).filter(p => p && p.kind === '土地');
  const builds = w => arr(w && w.v50Props).filter(p => p && p.kind === '建物' && !p.common);
  const countOf = (n, w) => n === 'L' ? lands(w).length : n === 'B' ? builds(w).length : n === 'LB' ? lands(w).length + builds(w).length : n === 'S' ? Math.max(1, people(w.sellers).length) : n === 'P' ? Math.max(1, people(w.buyers).length) : n;
  // 親屬間買賣（案名寫明）：二親等以內視同贈與，須有國稅局的同意移轉證明
  const kinSale = (type, w) => S(type) === '買賣' && /二親等|父子|父女|母子|母女|兄弟|兄妹|姊妹|姐妹|姊弟|姐弟|夫妻|配偶|祖孫|親屬/.test(S(w && w.propertyName));
  function defaultDocs(type, w) {
    const kin = kinSale(type, w) ? [D('kinTax', '非屬贈與財產同意移轉證明書（二親等買賣）', '機關', 1)] : [];
    return [...(DOCS[S(type)] || []), ...kin].filter(d => !(d.need === 'L' && !lands(w).length) && !(d.need === 'B' && !builds(w).length))
      .map(d => ({ id: d.id, name: d.name, side: sideName(d.side, type), copies: String(countOf(d.n, w) || 1), attach: d.attach !== false, status: d.opt ? '視情形' : '未收', date: '', issued: '', note: '', track: !!d.issued }));
  }
  const docHint = (type, id) => ((DOCS[S(type)] || []).find(d => d.id === id) || {}).hint || '';
  // 存檔前去掉沒填的 D19 預設資料（開案時會再補上），避免雲端單筆資料變大
  const empty = v => v === '' || v === null || v === undefined || v === false || (Array.isArray(v) ? !v.length : typeof v === 'object' && Object.values(v).every(empty));
  function prune(form) {
    const r = form && form.v50Reg; if (!r) return form;
    for (const k of ['docs', 'fixLog', 'linked', 'checks']) if (empty(r[k])) delete r[k];
    if (r.mortgage && empty(r.mortgage.bank) && ['amount', 'scope', 'determineDate', 'repayDate', 'interest', 'debtors', 'other', 'otherScope'].every(k => empty(r.mortgage[k]))) delete r.mortgage;
    if (r.release && empty(r.release.bank) && r.release.owner !== '買方') delete r.release;
    if (r.handover && arr(r.handover.rows).every(x => empty(x.amount)) && empty(r.handover.extra) && empty(r.handover.note)) delete r.handover;
    if (empty(r.jurisdiction)) delete r.jurisdiction;
    return form;
  }
  const sideName = (s, type) => isInherit(type) && s === '買方' ? '繼承人' : isGift(type) ? (s === '買方' ? '受贈人' : s === '賣方' ? '贈與人' : s) : s;
  // 合併：保留已登錄的收件狀態，只補缺的項目（以 id 辨識）
  function mergeDocs(existing, type, w) {
    const list = arr(existing).slice(), ids = new Set(list.map(d => d.id));
    defaultDocs(type, w).forEach(d => { if (!ids.has(d.id)) list.push(d); });
    return list;
  }
  const DOC_STATUS = ['未收', '已收', '免附', '視情形', '已退還'];
  const docOpen = d => d && d.status === '未收';
  // 附繳證件（申請書第6欄，最多 9 項）：免附、視情形、不列入者略過
  const attachLines = docs => arr(docs).filter(d => d.attach && has(d.name) && d.status !== '免附' && d.status !== '視情形').map(d => `${S(d.name)}×${num(d.copies) || 1}`);
  function attachParse(line) {
    const s = S(line), g = s.match(/^(.*?)[\s　]*[×xX*＊][\s　]*(\d{1,3})[\s　]*份?$/) || s.match(/^(.*?)[\s　]+(\d{1,3})[\s　]*份$/) || s.match(/^(.*?[^\d])(\d{1,3})份$/);
    return g ? { name: S(g[1]), copies: g[2] } : { name: s, copies: '' };
  }

  /* ---------- 連件 ---------- */
  const uid = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const newLink = (type, pos) => ({ id: uid(), type, pos: pos || 'after', causeDate: '', attachments: '', applicationNotes: '', ref: '' });
  const bankInfo = () => ({ name: '', branch: '', id: '', address: '', rep: '', repId: '', repBirth: '', repAddress: '', agent: '', phone: '' });
  const mortInfo = () => ({ kind: '最高限額', amount: '', obligor: '買方', debtors: '', rightType: '所有權', scope: '', determineDate: '', repayDate: '', interest: '', lateInterest: '', penalty: '', otherScope: '', other: '', limited: '', foreclose: '', bank: bankInfo() });
  // 依業界順序：塗銷 → 移轉 → 設定
  const ORDER = { release: 0, other: 1, transfer: 2, change: 3, mortgage: 4 };
  function linkSequence(w, mainType) {
    const links = arr(w && w.v50Reg && w.v50Reg.linked).filter(l => l && has(l.type));
    const seq = [...links.filter(l => l.pos === 'before'), { id: 'main', type: S(mainType), main: true }, ...links.filter(l => l.pos !== 'before')];
    const total = seq.length;
    return seq.map((x, i) => ({ id: x.id, type: x.type, main: !!x.main, index: i + 1, total, link: x.main ? null : x }));
  }
  function linkOrderIssue(seq) {
    for (let i = 1; i < seq.length; i++) { const a = typeInfo(seq[i - 1].type), b = typeInfo(seq[i].type); if (a.ev && b.ev && ORDER[a.ev] > ORDER[b.ev]) return `連件順序是「${seq[i - 1].type} → ${seq[i].type}」，一般為塗銷 → 移轉 → 設定，請確認。`; }
    return '';
  }
  const partyOf = (p, role) => ({ role, name: S(p.name), birthDate: p.ledgerBirth || '', identityNo: S(p.ledgerId), address: S(p.ledgerHome), phone: S(p.phone), share: S(p.v50Share) });
  const bankParties = (b, role) => {
    b = b || {}; const out = [];
    if (has(b.name)) out.push({ role, name: S(b.name) + (has(b.branch) ? S(b.branch) : ''), birthDate: '', identityNo: S(b.id), address: S(b.address), phone: S(b.phone), share: '', org: true });
    if (has(b.rep)) out.push({ role: '法定代理人', name: S(b.rep), birthDate: b.repBirth || '', identityNo: S(b.repId), address: S(b.repAddress) || S(b.address), phone: '', share: '', rep: true });
    return out;
  };
  // 各登記原因的申請人（申請書第10～15欄）
  function partiesFor(type, w) {
    const buyers = people(w.buyers), sellers = people(w.sellers), reg = w.v50Reg || {}, t = typeInfo(type);
    if (t.mort) {
      const m = reg.mortgage || {}, obl = m.obligor === '賣方' ? sellers : buyers;
      if (has(m.bank && m.bank.name)) {
        const names = new Set(obl.map(p => S(p.name)));
        const debt = S(m.debtors).split(/[、,，\s]+/).filter(n => n && !names.has(n));
        const known = [...buyers, ...sellers];
        return [...bankParties(m.bank, '權利人'), ...obl.map(p => partyOf(p, !S(m.debtors) || S(m.debtors).split(/[、,，\s]+/).includes(S(p.name)) ? '義務人兼債務人' : '義務人')),
          ...debt.map(n => { const k = known.find(p => S(p.name) === n); return k ? partyOf(k, '債務人') : { role: '債務人', name: n, birthDate: '', identityNo: '', address: '', phone: '', share: '' }; })];
      }
    }
    if (t.ev === 'release') {
      const b = (reg.release && reg.release.bank) || {}, own = reg.release && reg.release.owner === '買方' ? buyers : sellers;
      return [...own.map(p => partyOf(p, '權利人')), ...bankParties(b, '義務人')];
    }
    return [...buyers.map(p => partyOf(p, '權利人')), ...sellers.map(p => partyOf(p, '義務人'))];
  }

  /* ---------- 送件前檢核：自動（看得到資料的） ---------- */
  const seatOf = p => `${S(p.district)}${S(p.section)}${has(p.subSection) ? S(p.subSection) : ''}${S(p.number)}${p.kind === '土地' ? '地號' : '建號'}`;
  const isOrg = p => /^\d{8}$/.test(S(p.ledgerId)) || /(公司|銀行|法人|基金會|協會|祭祀公業|管委會|管理委員會|寺|宮廟|廟)$/.test(S(p.name));
  const ageAt = (birth, on) => { const b = toDate(birth), d = toDate(on) || new Date(); if (!b) return null; let a = d.getFullYear() - b.getFullYear(); if (d < new Date(d.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
  function autoChecks(w, ctx) {
    ctx = ctx || {}; const out = [], reg = w.v50Reg || {}, type = S(ctx.type), t = typeInfo(type);
    const add = (level, text, jump, field) => out.push({ level, text, jump: jump || '', field: field || '' });
    if (!type) add('err', '還沒選登記原因，文件清單與檢核無法判斷。', 'd14-type');
    const L = lands(w), B = builds(w), props = arr(w.v50Props);
    if (!props.length) add('err', '還沒有標的。可用「從謄本帶入」。', 'desk-import-file');
    props.forEach((p, i) => {
      const miss = []; if (!has(p.district)) miss.push('鄉鎮市區'); if (!has(p.section)) miss.push('段'); if (!has(p.number)) miss.push(p.kind === '土地' ? '地號' : '建號');
      if (!has(p.kind === '土地' ? p.area : p.mainArea) && !p.common) miss.push('面積'); if (!has(p.transferShare)) miss.push('移轉權利範圍');
      if (miss.length) add('err', `標的第 ${i + 1} 筆（${seatOf(p) || '未填'}）缺：${miss.join('、')}。`, 'desk-props');
      else if (!share(p.transferShare)) add('warn', `標的第 ${i + 1} 筆權利範圍「${S(p.transferShare)}」無法判讀，建議寫「全部」或「1/2」。`, 'desk-props');
    });
    const SEC = root.HGSections;
    if (SEC) { const bad = new Set(); props.forEach(p => { if (has(p.section) && SEC.office(S(p.district)) && (!has(p.city) || /^[臺台]南市$/.test(S(p.city))) && !SEC.find(p.section, p.subSection, S(p.district)).length) bad.add(`${S(p.district)}${S(p.section).replace(/段$/, '')}段${has(p.subSection) ? S(p.subSection).replace(/小段$/, '') + '小段' : ''}`); }); if (bad.size) add('warn', `地段清單查不到「${[...bad].join('、')}」，請核對區、段、小段（國土測繪中心 115/11 清單，新重測地段除外）。`, 'desk-props'); }
    const tags = S(w.notes); if (t.tax && /自用住?宅?用?地?稅率|自用稅率|自用住宅/.test(tags)) add('info', '背表特約提到自用住宅稅率：土增稅申報書請確認勾選自用，並備戶籍等證明。', 'd9-taxes');
    if (root.HGVillages) [...new Set([...B.map(p => S(p.address)), S(w.address)].filter(a => /^.{2}[縣市]/.test(a)))].forEach(a => { const v = root.HGVillages.check(a); if (v.fixed.length || v.issues.length) add('warn', `門牌「${a.slice(0, 14)}${a.length > 14 ? '…' : ''}」：${[...v.fixed.map(x => `「${x[0]}」是不是「${x[1]}」`), ...v.issues].join('；')}。`, 'desk-props'); });
    const dup = props.map(seatOf).filter((x, i, a) => x && a.indexOf(x) !== i); if (dup.length) add('warn', `標的重複：${[...new Set(dup)].join('、')}。`, 'desk-props');
    if (B.length && !L.length && t.ev === 'transfer') add('warn', '只有建物沒有土地；區分所有建物應與基地持分併同移轉（公寓大廈管理條例第4條、民法第799條）。', 'desk-props');
    const buyers = people(w.buyers), sellers = people(w.sellers), gift = isGift(type), inh = isInherit(type);
    const sN = inh ? '被繼承人' : gift ? '贈與人' : '義務人（賣方）', bN = inh ? '繼承人' : gift ? '受贈人' : '權利人（買方）';
    if (['transfer', 'mortgage'].includes(t.ev)) { if (!sellers.length && !['拍賣'].includes(type) && t.ev === 'transfer') add('err', `還沒有${sN}。`, 'desk-add-seller'); if (!buyers.length) add('err', `還沒有${bN}。`, 'desk-add-buyer'); }
    const rows = [...sellers.map(p => [sN, p]), ...buyers.map(p => [bN, p])];
    rows.forEach(([side, p]) => {
      const miss = [], org = isOrg(p);
      if (!has(p.ledgerId)) miss.push('統一編號'); else if (/[*＊○●◯]|[Xx]{2,}/.test(S(p.ledgerId))) miss.push('統一編號（目前有遮罩）');
      if (!org && !has(p.ledgerBirth)) miss.push('出生日期'); if (!has(p.ledgerHome)) miss.push('住所');
      if (miss.length) add('err', `${side} ${S(p.name)} 缺：${miss.join('、')}。`, 'desk-parties');
      if (has(p.ledgerId) && !org && ctx.idCheck && ctx.idCheck(S(p.ledgerId)) === false) add('err', `${side} ${S(p.name)} 的身分證統一編號檢查碼不符，請對照原件。`, 'desk-parties');
      if (root.HGVillages && has(p.ledgerHome)) { const v = root.HGVillages.check(p.ledgerHome); if (v.fixed.length) add('warn', `${side} ${S(p.name)} 的住所「${v.fixed.map(x => x[0]).join('、')}」在官方行政區、村里清單查不到，是不是「${v.fixed.map(x => x[1]).join('、')}」？`, 'desk-parties'); else if (v.issues.length) add('warn', `${side} ${S(p.name)} 的住所：${v.issues.join('；')}。`, 'desk-parties'); }
      if (!org && side === sN && !inh) { const a = ageAt(p.ledgerBirth, reg.contractDate); if (a !== null && a < 18) add('warn', `${side} ${S(p.name)} 未滿 18 歲：須由父母代理，並於申請書記明「確為未成年子女利益處分」（土地登記規則第39條）。`, 'desk-reg-notes'); }
      if (org && side === sN && !/處分程序/.test(S(reg.applicationNotes))) add('warn', `${side} ${S(p.name)} 是法人：備註應記明「確依有關法令規定完成處分程序，如有不實，願負法律責任」並蓋章（土地登記規則第42條）。`, 'desk-reg-notes');
    });
    const same = sellers.filter(s => has(s.ledgerId) && buyers.some(b => S(b.ledgerId).toUpperCase() === S(s.ledgerId).toUpperCase())); if (same.length) add('warn', `${same.map(p => S(p.name)).join('、')} 同時是買賣雙方，請確認。`, 'desk-parties');
    if (t.tax && buyers.length) {
      const fs = buyers.map(p => share(p.v50Share));
      if (fs.some(f => !f)) { if (buyers.length > 1) add('err', `${bN}有 ${buyers.length} 人，須記明各人取得持分（土地登記規則第43條）。`, 'desk-parties'); else if (!has(buyers[0].v50Share)) add('warn', `${bN}持分未填。`, 'desk-parties'); }
      else {
        const sum = fs.reduce(addShare), one = sum[0] === sum[1], ps = props.filter(p => !p.common).map(p => share(p.transferShare)).filter(Boolean);
        if (!one && !ps.some(f => f[0] === sum[0] && f[1] === sum[1])) add('warn', `${bN}持分合計為 ${shareText(sum)}，不是「全部」，也和各標的的移轉範圍不同，請確認。`, 'desk-parties');
      }
    }
    const cd = toDate(reg.contractDate), ca = toDate(reg.causeDate), today = ctx.today || new Date(new Date().setHours(0, 0, 0, 0));
    if (t.tax && !cd) add('err', '公契立約日期未填。', 'desk-contract-date');
    if (!ca && type && t.ev) add('err', '原因發生日期未填。', 'desk-cause-date');
    if (t.tax && cd && ca && cd.getTime() !== ca.getTime() && !/判決|和解|調解|拍賣|剩餘/.test(type)) add('warn', `原因發生日期（${roc(reg.causeDate)}）與公契立約日期（${roc(reg.contractDate)}）不同，一般為同一天。`, 'desk-cause-date');
    if (cd && cd > today) add('warn', '公契立約日期在未來。', 'desk-contract-date');
    if (S(w.contractDate) && cd && toDate(w.contractDate) && cd < toDate(w.contractDate)) add('warn', `公契立約日期早於簽約日（${roc(w.contractDate)}），請確認。`, 'desk-contract-date');
    if (t.deed && !has(reg.priceTotal)) add('err', gift ? '贈與權利價值未填。' : '公契買賣價款未填。', 'desk-price');
    if (!has(w.ledgerAuthority)) add('err', '受理地政事務所未選。', 'desk-office');
    else if (root.HGSections && root.HGSections.office(S((L[0] || B[0] || {}).district))) { const d = S((L[0] || B[0]).district), o = root.HGSections.office(d); if (o !== S(w.ledgerAuthority) && o !== S(reg.jurisdiction)) add('warn', `${d}由「${o}」管轄，本案選「${S(w.ledgerAuthority)}」；跨所申請時請填「資料管轄機關」。`, 'desk-office'); }
    else if (ctx.officeOf) { const d = S((L[0] || B[0] || {}).district), o = d && ctx.officeOf(d); if (o && o.office !== S(w.ledgerAuthority) && o.n >= 3) add('warn', `${d} 過去 ${o.n} 件都送「${o.office}」，本案選「${S(w.ledgerAuthority)}」，請確認管轄或跨所。`, 'desk-office'); }
    if (ctx.dualOk === false) add('err', '買賣雙方各自委任的地政士尚未填妥（線上申報 → 承辦與委任）。', ''); else if (!ctx.dual && !has(w.ledgerRegistrationAgent) && !has(w.ledgerAgent)) add('err', '登記代理地政士未選。', 'desk-office');
    const att = S(reg.attachments).split('\n').filter(x => S(x)); if (!att.length && t.ev) add('warn', '申請書「附繳證件」還沒填，可在文件清單按「寫入申請書附繳證件」。', 'desk-attach'); if (att.length > 9) add('err', `附繳證件有 ${att.length} 項，申請書只有 9 格，請合併同類項目。`, 'desk-attach');
    const docs = arr(reg.docs), open = docs.filter(docOpen); if (docs.length && open.length) add('warn', `還有 ${open.length} 項文件未收：${open.slice(0, 6).map(d => S(d.name)).join('、')}${open.length > 6 ? '…' : ''}。`, 'flow-docs'); else if (!docs.length && type) add('warn', '文件清單還沒建立。', 'flow-docs');
    docs.filter(d => d.track && has(d.issued)).forEach(d => { const x = toDate(d.issued), base = ca || cd; if (x && base && x < addMonths(base, -12)) add('err', `${S(d.name)}核發日 ${roc(d.issued)} 早於原因發生日前 1 年，須重新申請（土地登記規則第40條）。`, 'flow-docs'); });
    if (t.tax) {
      const td = reg.taxDraft || {}, got = k => [td[k + 'Receipt'], ...arr(td[k + 'OtherReceipts'])].some(r => r && (has(r.number) || has(r.status)));
      if (L.length && !got('land')) add('warn', '尚未登錄土地增值稅的稅單或免稅證明。', 'd9-taxes');
      if (B.length && !got('deed')) add('warn', '尚未登錄契稅的稅單或免稅證明。', 'd9-taxes');
    }
    if (type === '買賣') {
      if (kinSale(type, w)) { const k = docs.find(d => d.id === 'kinTax'); if (!k || k.status !== '已收') add('warn', '案名寫明是親屬間買賣：二親等以內視同贈與，送件前要有國稅局「非屬贈與財產同意移轉證明書」或贈與稅繳（免）證明（遺產及贈與稅法第5條第6款、第42條）。', 'flow-docs'); }
      else { const sur = list => new Set(list.filter(p => !isOrg(p)).map(p => S(p.name).slice(0, 1))), a = sur(sellers), b = [...sur(buyers)].filter(x => x && a.has(x)); if (b.length) add('info', `買賣雙方同姓「${b.join('、')}」，請確認是否為二親等以內親屬（視同贈與，遺產及贈與稅法第5條第6款）。`, 'desk-parties'); }
      const h = arr(reg.online && reg.online.history).some(e => e && e.track === 'price' && e.status !== '已撤回'); if (!h) add('warn', '實價登錄還沒有進度紀錄（買賣應隨登記申請一併申報，平均地權條例第47條）。', '');
      if (L.length && !/出租/.test(S(reg.applicationNotes))) add('info', '賣土地時，常見備註「本案土地確無出租，如有不實，出賣人願負法律責任」，請確認是否需要。', 'desk-reg-notes');
    }
    if (['買賣', '贈與', '夫妻贈與'].includes(type) && !has(reg.otherRights)) add('warn', '公契「他項權利情形」未填。', 'desk-reg-rights');
    const seq = linkSequence(w, type), types = seq.map(x => x.type);
    if (t.tax && /抵押權/.test(S(reg.otherRights)) && !types.includes('抵押權塗銷') && !/承受|不塗銷|承買人/.test(S(reg.remarks) + S(reg.applicationNotes))) add('info', '公契記載有抵押權，但沒有連件塗銷；若買方承受，請在公契約定事項載明。', 'flow-linked');
    const oi = linkOrderIssue(seq); if (oi) add('warn', oi, 'flow-linked');
    if (types.some(x => typeInfo(x).ev === 'mortgage')) {
      const m = reg.mortgage || {};
      if (!has(m.bank && m.bank.name)) add('err', '抵押權設定：權利人（銀行）未填。', 'flow-mortgage');
      else if (!has(m.bank.id) || !has(m.bank.address)) add('warn', '抵押權設定：銀行統一編號或地址未填。', 'flow-mortgage');
      if (!num(m.amount)) add('err', '抵押權設定：擔保債權總金額未填。', 'flow-mortgage');
      if (m.kind === '最高限額') { const x = toDate(m.determineDate), b = cd || ca; if (!x) add('warn', '最高限額抵押權：擔保債權確定期日未填。', 'flow-mortgage'); else if (b && x > addMonths(b, 360)) add('err', '擔保債權確定期日自設定時起超過 30 年（土地登記規則第115條之1）。', 'flow-mortgage'); }
      if (!has(m.scope)) add('warn', '抵押權設定：擔保債權種類及範圍未填。', 'flow-mortgage');
    }
    if (types.includes('抵押權塗銷') && !has(reg.release && reg.release.bank && reg.release.bank.name)) add('warn', '抵押權塗銷：原抵押權人（銀行）未填。', 'flow-release');
    const rank = { err: 0, warn: 1, info: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  /* ---------- 送件前檢核：人工（要看紙本的） ---------- */
  const A = { tc: '臺中市常見補正事項', xz: '新莊地政常見補正事項' };
  const M = (id, text, law, src, when) => ({ id, text, law: law || '', src: src || '', when: when || 'all' });
  const MANUAL = [
    M('seal', '每一份書表的印章都與印鑑證明逐一比對相符、印文清楚', '土地登記規則第40、41條', A.tc),
    M('sealAim', '印鑑證明的申請目的與本案登記原因相符', '土地登記規則第40條', A.xz),
    M('edit', '申請書、契約書刪改處都已由申請人認章', '', A.tc),
    M('cross', '申請書或契約書加附清冊、附表的騎縫處已蓋章', '公文程式條例第11條', A.tc),
    M('copy', '影本已簽註「本影本與正本相符，如有不實申請人願負法律責任」並認章', '', A.xz),
    M('agent', '委任關係欄與代理人簽章欄都已用印', '', ''),
    M('regAddr', '登記簿的統一編號、住址與身分證相符；不同者已附原住址戶籍資料', '土地登記規則第152條', A.tc),
    M('recheck', '送件當天重調謄本：無查封、假扣押、假處分、預告登記等限制', '土地登記規則第141條', A.xz),
    M('taxClear', '稅單已查註「無欠繳地價稅、房屋稅」並蓋主辦人職名章；正值開徵期者已附當期收據', '土地稅法第51條、房屋稅條例第22條', A.xz, 'transfer'),
    M('condo', '同一義務人名下的建物、基地持分與共有部分（車位）已一併移轉', '公寓大廈管理條例第4條、民法第799條', A.tc, 'transfer'),
    M('coowner', '權利人原本就是共有人者，已附原持分權狀以便合併', '土地登記規則第66條', A.tc, 'transfer'),
    M('oldDeed', '權狀不是已公告註銷的舊狀', '土地登記規則第155條', A.tc, 'transfer'),
    M('farm', '農舍與坐落用地併同移轉、持分比例相同，承受人符合無自用農舍', '農業發展條例第18條', A.tc, 'transfer'),
    M('split', '不同標的給不同權利人者已分訂契約、分件辦理', '', A.tc, 'transfer'),
    M('builder', '同一人以區分所有型態辦理第一次登記後的首次移轉，契約已加切結文字', '內政部104年4月22日令', A.tc, 'transfer'),
    M('gift2', '稅單若有「另有贈與稅」戳記，已附贈與稅繳（免）納證明', '遺產及贈與稅法第5、42條', A.tc, '買賣'),
    M('prior', '有共有人、地上權人或承租人優先購買權者，已附放棄證明或切結', '土地法第34條之1、第104條、土地登記規則第97條', A.xz, '買賣'),
    M('s34', '依土地法第34條之1多數決處分者，已附他共有人受領或提存證明並切結', '土地登記規則第95條', A.xz, '買賣'),
    M('tree', '繼承系統表列出全部子女（含出生別缺漏者），並註明有無配偶子嗣', '土地登記規則第119條', A.xz, 'inherit'),
    M('minorHeir', '未成年人與父母同為繼承人者，已由法院選任特別代理人', '民法第1086條', A.xz, 'inherit'),
    M('cn', '有大陸地區繼承人者，已確認可否繼承不動產', '兩岸人民關係條例第67條', A.tc, 'inherit'),
    M('estate', '遺產稅證明書已查註無欠繳地價稅、房屋稅', '土地登記規則第119條', A.xz, 'inherit'),
    M('stampPart', '遺產分割協議書正本已按不動產價值千分之一貼足印花', '印花稅法第5、7條', A.tc, '分割繼承'),
    M('seize', '土地有查封等限制登記者，只能辦公同共有繼承', '土地登記規則第141條', A.tc, 'inherit'),
    M('mortPre', '標的有預告登記者，已附請求權人同意書', '限制登記作業補充規定第2點', A.tc, 'mortgage'),
    M('mort30', '擔保債權確定期日自設定時起不超過 30 年', '土地登記規則第115條之1', A.tc, 'mortgage'),
    M('mortAdd', '加保不動產時，新契約內容與變更後的原抵押權一致', '', A.tc, 'mortgage'),
    M('relCert', '他項權利證明書遺失者，已附抵押權人切結或已交付證明', '土地登記規則第67條', A.tc, 'release'),
    M('relDead', '抵押權人死亡者，已附繼承人塗銷同意書、除戶謄本與遺產稅證明', '', A.tc, 'release'),
    M('partValue', '共有物分割後價值增減超過 1 平方公尺公告現值者，已申報土增稅', '平均地權條例施行細則第65條', A.tc, '共有物分割'),
    M('partWho', '數宗共有人不完全相同的土地，分割後只分給原共有人', '', A.tc, '共有物分割'),
    M('trustBen', '受託人不是唯一受益人', '信託法第34條', A.tc, '信託'),
    M('trustVal', '申請書已填信託權利價值', '', A.tc, '塗銷信託'),
    M('judgeFin', '已附判決確定證明書；仍有假處分者，已附查無併案查封證明', '土地登記規則第141條', A.tc, '判決移轉'),
    M('org', '法人：公司登記表影本已簽註「現仍為有效」並認章；代表人未與自己訂約', '土地登記規則第42條', A.xz, 'org'),
    M('ward', '監護人代理處分或購置者，已附法院許可', '土地登記規則第39條', A.tc, 'ward')
  ];
  function manualChecks(w, type) {
    const t = typeInfo(type), seq = linkSequence(w, type).map(x => typeInfo(x.type).ev);
    const org = [...people(w.sellers), ...people(w.buyers)].some(isOrg);
    return MANUAL.filter(m => m.when === 'all' || m.when === type || m.when === t.ev || (m.when === 'inherit' && isInherit(type)) || (m.when === 'org' && org) || (m.when === 'ward' && t.ev === 'transfer') || (['release', 'mortgage'].includes(m.when) && seq.includes(m.when)))
      .filter(m => !(m.id === 'taxClear' && isInherit(type)));
  }

  /* ---------- 本所經驗（由雲端既有案件整理，不另存） ---------- */
  const parseForm = row => { try { return row && row._form_json ? JSON.parse(row._form_json) : null; } catch (e) { return null; } };
  function buildIndex(rows, getForm) {
    const get = getForm || parseForm, idx = { byId: new Map(), byName: new Map(), props: new Map(), banks: new Map(), agents: new Map(), offices: new Map(), sections: new Set(), districts: new Set(), fixes: [], notes: new Map(), attach: new Map() };
    arr(rows).forEach(row => {
      const f = get(row); if (!f) return; const when = S(row._updatedAt || row._createdAt), no = S(row['編號']), reg = f.v50Reg || {};
      const type = S(reg.type);
      [...people(f.sellers), ...people(f.buyers)].forEach(p => {
        const rec = { name: S(p.name), ledgerId: S(p.ledgerId).toUpperCase(), ledgerBirth: S(p.ledgerBirth), ledgerHome: S(p.ledgerHome), phone: S(p.phone), email: S(p.email), taxMailAddress: S(p.taxMailAddress), no, when };
        if (!rec.ledgerId && !rec.ledgerHome && !rec.phone) return;
        const put = (map, key) => { if (!key) return; const old = map.get(key); if (!old || old.when <= when) map.set(key, rec); };
        put(idx.byId, rec.ledgerId); const list = idx.byName.get(rec.name) || []; if (!list.some(x => x.ledgerId === rec.ledgerId && x.ledgerHome === rec.ledgerHome)) list.push(rec); idx.byName.set(rec.name, list);
      });
      arr(f.v50Props).forEach(p => { if (!p) return; if (has(p.district)) idx.districts.add(S(p.district)); if (has(p.section)) idx.sections.add(S(p.section)); if (has(p.section) && has(p.number)) { const k = propKey(p), old = idx.props.get(k); if (!old || old.when <= when) idx.props.set(k, { p, no, when }); } });
      if (has(f.ledgerAuthority)) { const d = S((arr(f.v50Props).find(p => p && has(p.district)) || {}).district); if (d) { const m = idx.offices.get(d) || new Map(); m.set(S(f.ledgerAuthority), (m.get(S(f.ledgerAuthority)) || 0) + 1); idx.offices.set(d, m); } }
      [reg.mortgage && reg.mortgage.bank, reg.release && reg.release.bank].forEach(b => { if (b && has(b.name)) { const k = S(b.name) + '｜' + S(b.branch), old = idx.banks.get(k); if (!old || old.when <= when) idx.banks.set(k, { bank: b, terms: b === (reg.mortgage && reg.mortgage.bank) ? reg.mortgage : old && old.terms, no, when }); } });
      const ag = reg.online && reg.online.agency; if (ag && ag.profiles) ['primary', 'secondary'].forEach(k => { const n = S(ag[k]), pr = ag.profiles[k]; if (n && pr && (has(pr.id) || has(pr.address))) { const old = idx.agents.get(n); if (!old || old.when <= when) idx.agents.set(n, { ...pr, when }); } });
      arr(reg.fixLog).forEach(x => { if (x && has(x.text)) idx.fixes.push({ ...x, no, type: S(x.type) || type, office: S(x.office) || S(f.ledgerAuthority), when: S(x.date) || when }); });
      if (type) { if (has(reg.applicationNotes)) { const o = idx.notes.get(type); if (!o || o.when <= when) idx.notes.set(type, { text: S(reg.applicationNotes), no, when }); } if (has(reg.attachments)) { const o = idx.attach.get(type); if (!o || o.when <= when) idx.attach.set(type, { text: S(reg.attachments), no, when }); } }
    });
    return idx;
  }
  const normNo = v => S(v).normalize('NFKC').replace(/之/g, '-').replace(/[地建]?號$/, '').split('-').map(x => x.replace(/^0+(?=\d)/, '')).filter((x, i) => !(i && /^0*$/.test(x))).join('-');
  const propKey = p => [S(p.kind), S(p.district), S(p.section).replace(/段$/, ''), S(p.subSection).replace(/小段$/, ''), normNo(p.number)].join('|');
  const officeOf = (idx, district) => { const m = idx && idx.offices.get(S(district)); if (!m) return null; const [office, n] = [...m].sort((a, b) => b[1] - a[1])[0]; const all = [...m.values()].reduce((a, b) => a + b, 0); return n / all >= 0.8 ? { office, n } : null; };
  // 找同一人：有證號時只認證號；沒證號才用姓名（且只有一筆不同證號的人時）
  function personMatch(idx, p, excludeNo) {
    if (!idx || !p) return null;
    const id = S(p.ledgerId).toUpperCase(); let hit = null;
    if (id.length >= 8) hit = idx.byId.get(id); else if (!id && S(p.name).length >= 2) { const l = (idx.byName.get(S(p.name)) || []).filter(x => x.no !== excludeNo); const ids = new Set(l.map(x => x.ledgerId).filter(Boolean)); if (ids.size === 1) hit = l.filter(x => x.ledgerId).sort((a, b) => a.when < b.when ? 1 : -1)[0]; }
    if (!hit || (excludeNo && hit.no === excludeNo)) return null;
    const fill = ['name', 'ledgerId', 'ledgerBirth', 'ledgerHome', 'phone', 'email', 'taxMailAddress'].filter(k => !has(p[k]) && has(hit[k]));
    return fill.length ? { hit, fill, byName: !id } : null;
  }
  const PROP_FILL = { 土地: ['city', 'area', 'transferShare'], 建物: ['city', 'address', 'mainArea', 'attachedArea', 'transferShare', 'transcriptBuilding', 'houseValue'] };
  function propMatch(idx, p, excludeNo) {
    if (!idx || !p || !has(p.section) || !has(p.number)) return null;
    const x = idx.props.get(propKey(p)); if (!x || (excludeNo && x.no === excludeNo)) return null;
    const fill = (PROP_FILL[p.kind] || []).filter(k => k !== 'transferShare' && !has(p[k]) && x.p[k] !== undefined && (typeof x.p[k] === 'object' ? !!x.p[k] : has(x.p[k])));
    return fill.length ? { no: x.no, p: x.p, fill } : null;
  }
  // 補正經驗：同案型或同一所，相同文字合併計次
  function fixHistory(idx, type, office) {
    const map = new Map();
    arr(idx && idx.fixes).forEach(x => { if (x.type !== type && x.office !== office) return; const k = S(x.text).replace(/\s+/g, ''); const o = map.get(k) || { text: S(x.text), n: 0, last: '', same: false }; o.n++; if (x.when > o.last) o.last = x.when; if (x.type === type) o.same = true; map.set(k, o); });
    return [...map.values()].sort((a, b) => (b.same - a.same) || b.n - a.n || (a.last < b.last ? 1 : -1)).slice(0, 12);
  }

  /* ---------- 規費、書狀費、印花稅 ---------- */
  const shareOfProp = p => share(p.transferShare);
  const mulShare = (value, f) => f ? value * Number(f[0]) / Number(f[1]) : 0;
  const declared = p => num(p.declaredUnit) || num(p.transcriptTax && p.transcriptTax.declaredLandPrice && p.transcriptTax.declaredLandPrice.unitValue);
  const announced = p => num(p.announcedUnit) || num(p.transcriptTax && p.transcriptTax.announcedLandValue && p.transcriptTax.announcedLandValue.unitValue);
  function fees(w, mainType) {
    const out = { rows: [], notes: [], total: 0, stamp: 0, deedPrice: 0, missing: [] };
    const L = lands(w), B = builds(w), reg = w.v50Reg || {};
    const landDeclared = L.reduce((s, p) => s + mulShare(num(p.area) * declared(p), shareOfProp(p)), 0);
    const landAnnounced = L.reduce((s, p) => s + mulShare(num(p.area) * announced(p), shareOfProp(p)), 0);
    const house = B.reduce((s, p) => s + mulShare(num(p.houseValue), shareOfProp(p)), 0);
    L.forEach(p => { if (!declared(p)) out.missing.push(seatOf(p) + ' 申報地價'); if (!announced(p)) out.missing.push(seatOf(p) + ' 公告土地現值'); if (!shareOfProp(p)) out.missing.push(seatOf(p) + ' 權利範圍'); });
    B.forEach(p => { if (!num(p.houseValue)) out.missing.push(seatOf(p) + ' 房屋評定現值'); });
    out.landDeclared = landDeclared; out.landAnnounced = landAnnounced; out.house = house;
    out.deedPrice = Math.round(landAnnounced) + Math.round(house);
    const seq = linkSequence(w, mainType);
    seq.forEach(x => {
      const t = typeInfo(x.type); let base = 0, reg1 = 0, note = '';
      if (t.mort && t.ev === 'mortgage') { base = num(reg.mortgage && reg.mortgage.amount); reg1 = Math.floor(base / 1000); note = '擔保債權總金額千分之一'; }
      else if (t.ev === 'transfer' && t.fee) { base = landDeclared + house; reg1 = Math.floor(base / 1000); note = '（申報地價＋房屋評定現值）千分之一'; if (x.type === '拍賣') note += '；亦得選拍定價額，請核對'; }
      else if (t.noFee) note = x.type === '書狀補給' || x.type === '書狀換給' ? '免登記費，另收書狀費' : '免納登記費（土地法第78條等）';
      else note = '登記費依計收補充規定另核';
      const people2 = t.ev === 'transfer' ? Math.max(1, people(w.buyers).length) : 1;
      const certs = t.ev === 'transfer' ? (L.length + B.length) * people2 : t.ev === 'mortgage' ? 1 : /書狀/.test(x.type) ? L.length + B.length : 0;
      const row = { type: x.type, base: Math.round(base), reg: reg1, certs, cert: certs * 80, note };
      out.rows.push(row); out.total += row.reg + row.cert;
    });
    const main = typeInfo(mainType);
    if (main.stamp) { const price = num(reg.priceTotal) || out.deedPrice; out.stampBase = price; out.stamp = Math.floor(price / 1000); out.notes.push('印花稅：向地政機關申請物權登記的不動產契據，按金額千分之一（印花稅法第5、7條）。'); }
    out.notes.push('書狀費每張 80 元；張數以「標的筆數 × 取得人數」估算，實際以地政事務所計收為準。');
    if (out.missing.length) out.notes.push('尚缺資料，金額可能偏低：' + out.missing.join('、') + '。');
    out.notes.push('登記費：土地法第76條，按申報地價或權利價值千分之一。逾期申請者每逾 1 個月加罰登記費 1 倍，最高 20 倍（土地法第73條）。');
    return out;
  }

  /* ---------- 交屋稅費分算（按日） ---------- */
  const taxYear = (kind, date) => { const d = toDate(date) || new Date(), y = d.getFullYear(); return kind === 'land' ? [`${y}-01-01`, `${y}-12-31`] : d.getMonth() >= 6 ? [`${y}-07-01`, `${y + 1}-06-30`] : [`${y - 1}-07-01`, `${y}-06-30`]; };
  function handoverInit(w) {
    const date = S(w.handoverDate), [a, b] = taxYear('house', date), [c, d] = taxYear('land', date);
    return { date, dayOwner: '買方', rows: [
      { name: '房屋稅', amount: '', from: a, to: b, paidBy: '賣方' }, { name: '地價稅', amount: '', from: c, to: d, paidBy: '買方' },
      { name: '水費', amount: '', from: '', to: '', paidBy: '買方' }, { name: '電費', amount: '', from: '', to: '', paidBy: '買方' }, { name: '天然氣', amount: '', from: '', to: '', paidBy: '買方' }, { name: '管理費', amount: '', from: '', to: '', paidBy: '賣方' }
    ], extra: [], note: '' };
  }
  // 賣方負擔＝起日至交屋日前一天（交屋日當天依 dayOwner）；由誰繳 → 另一方應補多少
  function handoverCalc(h) {
    const out = { rows: [], net: 0, ok: false, notes: [] }; h = h || {};
    const at = toDate(h.date); if (!at) { out.notes.push('請先填交屋日。'); return out; }
    arr(h.rows).forEach(r => {
      const amt = num(r.amount); if (!amt) return;
      const a = toDate(r.from), b = toDate(r.to);
      if (!a || !b || b < a) { out.rows.push({ name: r.name, amount: amt, err: '請填正確的計費期間' }); return; }
      const total = dayDiff(a, b) + 1;
      let sellerDays = dayDiff(a, at) + (h.dayOwner === '賣方' ? 1 : 0);
      sellerDays = Math.max(0, Math.min(total, sellerDays));
      const seller = Math.round(amt * sellerDays / total), buyer = amt - seller;
      const pay = r.paidBy === '賣方' ? buyer : -seller;   // 正數＝買方補賣方
      out.rows.push({ name: r.name, amount: amt, total, sellerDays, buyerDays: total - sellerDays, seller, buyer, paidBy: r.paidBy, pay, from: r.from, to: r.to });
      out.net += pay;
    });
    arr(h.extra).forEach(x => { const v = num(x.amount); if (!v || !has(x.name)) return; const pay = x.dir === '賣方補買方' ? -v : v; out.rows.push({ name: x.name, amount: v, extra: true, pay }); out.net += pay; });
    out.ok = out.rows.some(r => !r.err);
    return out;
  }

  /* ---------- 可產生的文件（段落格式與 HGDeskDocs 相同，Word／列印共用） ---------- */
  const P = (text, o) => Object.assign({ t: 'p', text }, o || {});
  const H = text => ({ t: 'h', text }), H2 = text => ({ t: 'h2', text });
  const propText = p => p.kind === '土地' ? `${S(p.city)}${S(p.district)}${S(p.section).replace(/段$/, '')}段${has(p.subSection) ? S(p.subSection).replace(/小段$/, '') + '小段' : ''}${S(p.number)}地號，面積 ${S(p.area) || BLANK} 平方公尺，權利範圍 ${S(p.transferShare) || BLANK}`
    : `${S(p.city)}${S(p.district)}${S(p.section).replace(/段$/, '')}段${has(p.subSection) ? S(p.subSection).replace(/小段$/, '') + '小段' : ''}${S(p.number)}建號${p.common ? '（共有部分）' : ''}${has(p.address) ? '，門牌 ' + S(p.address) : ''}，面積 ${S(p.mainArea || p.area) || BLANK} 平方公尺，權利範圍 ${S(p.transferShare) || BLANK}`;
  const names = list => people(list).map(p => S(p.name)).join('、');
  const agentOf = w => S(w.ledgerRegistrationAgent) || S(w.ledgerAgent);
  function mandateBlocks(w, ctx) {
    ctx = ctx || {}; const B = [H('登記代理委任書')], agent = agentOf(w) || BLANK;
    const all = [...people(w.sellers).map(p => ['義務人', p]), ...people(w.buyers).map(p => ['權利人', p])];
    B.push(P(`委任人 ${all.map(x => S(x[1].name)).join('、') || BLANK} 茲委任地政士 ${agent} 為代理人，辦理下列不動產之${linkSequence(w, ctx.type).map(x => x.type).filter(Boolean).join('、') || BLANK}登記，並有代為申報稅捐、實價登錄、送件、領件、補正及撤回之權。`));
    B.push(H2('一、不動產標示')); (arr(w.v50Props).length ? arr(w.v50Props).map(propText) : [BLANK]).forEach((x, i) => B.push(P(`${i + 1}、${x}`, { indent: 480, hanging: 480 })));
    B.push(H2('二、委任事項'), P('1、代理人應以善良管理人之注意處理委任事務，並妥善保管委任人交付之證件，案件辦結後返還。', { indent: 480, hanging: 480 }), P('2、委任人保證所提供之身分證明、權利證明及陳述均屬真實，並確為登記標的之權利人或權利關係人。', { indent: 480, hanging: 480 }), P('3、代理人不得為受任範圍以外之處分；如有複委任之必要，應先得委任人同意。', { indent: 480, hanging: 480 }));
    B.push(H2('三、委任人')); B.push({ t: 'table', rows: [['身分', '姓名', '身分證統一編號', '住址', '簽章'], ...all.map(([r, p]) => [r, S(p.name), S(p.ledgerId), S(p.ledgerHome), ''])], widths: [1000, 1500, 1900, 3538, 1700] });
    B.push(P(`受任人（地政士）：${agent}　　簽章：`, { before: 160 }), P(rocLong(ctx.date), { center: true, before: 200 }), P('（作業台依案件資料產生之草稿，請地政士審閱後使用。）', { size: 20 }));
    return B;
  }
  function docReceiptBlocks(w, ctx) {
    ctx = ctx || {}; const got = arr(w.v50Reg && w.v50Reg.docs).filter(d => d.status === '已收' && (!ctx.side || d.side === ctx.side));
    const B = [H('證件收付單'), P(`案件：${S(ctx.no)} ${S(w.propertyName) || S(w.address)}　　日期：${roc(ctx.date, '年') || BLANK}`)];
    B.push({ t: 'table', rows: [['項次', '證件名稱', '份數', '交付人', '收件日', '領回日／簽名'], ...(got.length ? got.map((d, i) => [String(i + 1), S(d.name) + (has(d.note) ? '（' + S(d.note) + '）' : ''), S(d.copies), S(d.side), roc(d.date), '']) : [['1', BLANK, '', '', '', '']])], widths: [700, 3600, 800, 1300, 1400, 1838] });
    B.push(P('上列證件僅供辦理本案登記使用，辦結後返還；返還時請於右欄簽名。'), P('交付人簽名：＿＿＿＿＿＿＿＿　　收件地政士／助理員簽名：＿＿＿＿＿＿＿＿', { before: 200 }), P(S(ctx.firm) || '宏國地政士事務所', { right: true, before: 120 }));
    return B;
  }
  function caseCardBlocks(w, ctx) {
    ctx = ctx || {}; const reg = w.v50Reg || {}, B = [H('案件資料卡')];
    B.push({ t: 'table', rows: [['項目', '內容', '項目', '內容'], ['案號', S(ctx.no), '承辦', S(ctx.staff)], ['案名／地址', [S(w.propertyName), S(w.address)].filter(Boolean).join('　'), '登記原因', linkSequence(w, ctx.type).map(x => x.type).filter(Boolean).join(' → ')], ['簽約日', roc(w.contractDate), '公契立約日', roc(reg.contractDate)], ['成交總價', has(w.totalPrice) ? S(w.totalPrice) + ' 萬' : '', '公契價款', S(reg.priceTotal)], ['受理機關', S(w.ledgerAuthority), '登記代理人', agentOf(w)], ['用印日', roc(w.sealDate), '完稅日', roc(w.taxDate)], ['尾款日', roc(w.closingDate), '交屋日', roc(w.handoverDate)], ['貸款銀行', S(w.buyerBank), '代償銀行', S(w.sellerBank)], ['履保', S(w.escrowBank), '履保帳號', S(w.escrowIdPrefix) + S(w.escrowIdSuffix)]], widths: [1300, 3519, 1300, 3519] });
    B.push(H2('當事人'), { t: 'table', rows: [['身分', '姓名', '統一編號', '出生', '電話', '住所'], ...[...people(w.sellers).map(p => ['賣方', p]), ...people(w.buyers).map(p => ['買方', p])].map(([r, p]) => [r, S(p.name), S(p.ledgerId), roc(p.ledgerBirth), S(p.phone), S(p.ledgerHome)])], widths: [700, 1300, 1500, 1200, 1400, 3538] });
    B.push(H2('標的')); (arr(w.v50Props).length ? arr(w.v50Props) : []).forEach((p, i) => B.push(P(`${i + 1}、${propText(p)}`, { indent: 480, hanging: 480 })));
    const fl = arr(w.v44Filings).filter(x => x && has(x.filedDate)); if (fl.length) B.push(H2('送件'), { t: 'table', rows: [['類別', '送件日', '收件字號', '進度', '辦結日'], ...fl.map(x => [S(x.kind), roc(x.filedDate), S(x.receipt), S(x.status), roc(x.completedDate)])], widths: [2000, 1600, 2638, 1700, 1700] });
    const open = arr(reg.docs).filter(docOpen); if (open.length) B.push(H2('未收文件'), P(open.map(d => `${S(d.side)}：${S(d.name)}`).join('；')));
    return B;
  }
  function handoverBlocks(w, h, ctx) {
    const r = handoverCalc(h), B = [H('交屋稅費分算表'), P(`案件：${S(ctx && ctx.no)} ${S(w.propertyName) || S(w.address)}`), P(`賣方：${names(w.sellers) || BLANK}　　買方：${names(w.buyers) || BLANK}　　交屋日：${roc(h.date, '年') || BLANK}（當天由${S(h.dayOwner) || '買方'}負擔）`)];
    B.push({ t: 'table', rows: [['項目', '金額', '計費期間', '賣方日數／負擔', '買方日數／負擔', '繳納人', '找補'], ...r.rows.map(x => x.extra ? [x.name, money(x.amount), '', '', '', '', x.pay >= 0 ? `買方補賣方 ${money(x.pay)}` : `賣方補買方 ${money(-x.pay)}`] : x.err ? [x.name, money(x.amount), x.err, '', '', '', ''] : [x.name, money(x.amount), `${roc(x.from)}～${roc(x.to)}（${x.total}日）`, `${x.sellerDays}日／${money(x.seller)}`, `${x.buyerDays}日／${money(x.buyer)}`, x.paidBy, !x.pay ? '—' : x.pay > 0 ? `買方補賣方 ${money(x.pay)}` : `賣方補買方 ${money(-x.pay)}`])], widths: [1000, 1000, 2338, 1500, 1500, 800, 1500] });
    B.push(P(`找補結果：${!r.net ? '雙方互不找補' : r.net > 0 ? `買方應補賣方 ${money(r.net)} 元` : `賣方應補買方 ${money(-r.net)} 元`}`, { bold: true, before: 120 }));
    if (has(h.note)) B.push(P('備註：' + S(h.note)));
    B.push(P('房屋稅課稅期間為 7 月 1 日至翌年 6 月 30 日，地價稅為 1 月 1 日至 12 月 31 日，按日計算、四捨五入至元。稅單未開徵者以前一期估算，開徵後多退少補；過戶時已即予開徵者，以該稅單所載期間計算。', { size: 20 }), P('賣方簽名：＿＿＿＿＿＿＿＿　　買方簽名：＿＿＿＿＿＿＿＿　　見證地政士：＿＿＿＿＿＿＿＿', { before: 240 }));
    return B;
  }
  function lostDeedBlocks(w, ctx) {
    const B = [H('書狀滅失切結書')]; B.push(P(`立切結書人 ${names(w.sellers) || BLANK} 所有下列不動產之所有權狀，因 ${S(ctx && ctx.reason) || BLANK} 致滅失屬實，特此切結，並請准予補發。如有不實，願負法律責任。`));
    arr(w.v50Props).filter(p => !p.common).forEach((p, i) => B.push(P(`${i + 1}、${propText(p)}`, { indent: 480, hanging: 480 })));
    B.push(P(`此致　${S(w.ledgerAuthority) || BLANK + '地政事務所'}`, { before: 120 }), { t: 'table', rows: [['立切結書人', '身分證統一編號', '住址', '簽章（印鑑章）'], ...people(w.sellers).map(p => [S(p.name), S(p.ledgerId), S(p.ledgerHome), ''])], widths: [1600, 2000, 3838, 2200] }, P(rocLong(ctx && ctx.date), { center: true, before: 200 }), P('（依土地登記規則第155條由登記名義人敘明滅失原因；條文無固定文字，請依事實修改。）', { size: 20 }));
    return B;
  }
  function preNoteBlocks(w, ctx) {
    const B = [H('預告登記同意書')]; B.push(P(`立同意書人 ${names(w.sellers) || BLANK}（登記名義人）同意就下列不動產，為保全 ${names(w.buyers) || BLANK}（請求權人）之 ${S(ctx && ctx.reason) || BLANK} 請求權，辦理預告登記；未塗銷前，立同意書人就該不動產所為之處分，對所登記之請求權有妨礙者無效（土地法第79條之1）。`));
    arr(w.v50Props).forEach((p, i) => B.push(P(`${i + 1}、${propText(p)}`, { indent: 480, hanging: 480 })));
    B.push({ t: 'table', rows: [['身分', '姓名', '身分證統一編號', '住址', '簽章（印鑑章）'], ...people(w.sellers).map(p => ['登記名義人', S(p.name), S(p.ledgerId), S(p.ledgerHome), '']), ...people(w.buyers).map(p => ['請求權人', S(p.name), S(p.ledgerId), S(p.ledgerHome), ''])], widths: [1300, 1400, 1900, 3038, 2000] }, P(rocLong(ctx && ctx.date), { center: true, before: 200 }));
    return B;
  }
  const LETTERS = [
    { id: 'mandate', name: '登記代理委任書', build: mandateBlocks }, { id: 'card', name: '案件資料卡', build: caseCardBlocks }, { id: 'receipt', name: '證件收付單（已收文件）', build: docReceiptBlocks },
    { id: 'lost', name: '書狀滅失切結書', build: lostDeedBlocks, ask: '滅失原因（例：搬家時遺失）' }, { id: 'prenote', name: '預告登記同意書', build: preNoteBlocks, ask: '要保全的請求權（例：買賣所有權移轉登記）' }
  ];
  // 補件通知（給客戶看的白話文字，不恐嚇）
  function askText(w, side, ctx) {
    const list = arr(w.v50Reg && w.v50Reg.docs).filter(d => docOpen(d) && (!side || d.side === side)); if (!list.length) return '';
    const who = side === '賣方' || side === '贈與人' || side === '義務人' ? names(w.sellers) : ['買方', '受贈人', '繼承人'].includes(side) ? names(w.buyers) : '';
    return `${who ? who + ' 您好，' : '您好，'}\n「${S(w.propertyName) || S(w.address) || '本案'}」的過戶資料，還需要請您準備：\n` + list.map((d, i) => `${i + 1}. ${S(d.name)}${num(d.copies) > 1 ? ' ' + S(d.copies) + ' 份' : ''}${d.track ? '（近一年內核發，申請目的請寫「不動產登記」）' : ''}`).join('\n') + `\n備齊後可以跟我們約時間，或直接送到事務所。有任何一項不確定怎麼準備，直接問我們就好，謝謝您。\n${S(ctx && ctx.sign)}`.replace(/\n$/, '');
  }

  /* ---------- Word 範本套印：{{欄位}}；表格列放 {{買方.姓名}} 這類欄位會依人數、筆數自動加列 ---------- */
  function mergeFields(w, ctx) {
    ctx = ctx || {}; const reg = w.v50Reg || {}, m = reg.mortgage || {}, b = m.bank || {}, total = num(w.totalPrice) ? num(w.totalPrice) * 10000 : 0;
    const f = { 案號: S(ctx.no), 案名: S(w.propertyName), 地址: S(w.address), 地建號: S(w.landBuildNo), 承辦: S(ctx.staff), 今天: roc(ctx.date, '年'), 簽約日: roc(w.contractDate, '年'), 公契立約日: roc(reg.contractDate, '年'), 原因發生日: roc(reg.causeDate, '年'), 用印日: roc(w.sealDate, '年'), 完稅日: roc(w.taxDate, '年'), 尾款日: roc(w.closingDate, '年'), 交屋日: roc(w.handoverDate, '年'),
      登記原因: S(ctx.type), 成交總價: total ? money(total) : '', 成交總價萬: S(w.totalPrice), 公契價款: S(reg.priceTotal), 貸款金額: num(w.loanPrice) ? money(num(w.loanPrice) * 10000) : '', 受理地政事務所: S(w.ledgerAuthority), 地政士: agentOf(w),
      賣方姓名: names(w.sellers), 買方姓名: names(w.buyers), 土地標示: lands(w).map(propText).join('\n'), 建物標示: arr(w.v50Props).filter(p => p && p.kind === '建物').map(propText).join('\n'), 他項權利: S(reg.otherRights), 申請書備註: S(reg.applicationNotes),
      履保銀行: S(w.escrowBank), 履保戶名: S(w.escrowName), 履保帳號: S(w.escrowIdPrefix) + S(w.escrowIdSuffix), 買方貸款銀行: S(w.buyerBank), 賣方代償銀行: S(w.sellerBank), 抵押權人: S(b.name) + S(b.branch), 抵押權人統編: S(b.id), 抵押權人地址: S(b.address), 擔保債權總金額: num(m.amount) ? money(num(m.amount)) : '', 抵押權種類: S(m.kind) };
    const person = p => ({ 姓名: S(p.name), 統一編號: S(p.ledgerId), 出生: roc(p.ledgerBirth, '年'), 住所: S(p.ledgerHome), 通訊地址: S(p.taxMailAddress) || S(p.ledgerHome), 電話: S(p.phone), Email: S(p.email), 持分: S(p.v50Share) });
    const lists = { 賣方: people(w.sellers).map(person), 買方: people(w.buyers).map(person), 土地: lands(w).map(p => ({ 標示: propText(p), 縣市: S(p.city), 鄉鎮市區: S(p.district), 段: S(p.section), 小段: S(p.subSection), 地號: S(p.number), 面積: S(p.area), 權利範圍: S(p.transferShare) })), 建物: arr(w.v50Props).filter(p => p && p.kind === '建物').map(p => ({ 標示: propText(p), 鄉鎮市區: S(p.district), 段: S(p.section), 小段: S(p.subSection), 建號: S(p.number), 門牌: S(p.address), 面積: S(p.mainArea), 附屬面積: S(p.attachedArea), 權利範圍: S(p.transferShare) })) };
    ['賣方', '買方'].forEach(k => lists[k].forEach((x, i) => Object.keys(x).forEach(c => { f[`${k}${i + 1}${c}`] = x[c]; })));
    return { fields: f, lists };
  }
  const xmlEsc = s => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmlDec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  function fillParagraph(p, lookup, unknown) {
    const re = /<w:t(?:\s[^>\/]*)?>([\s\S]*?)<\/w:t>/g, nodes = []; let m;
    while ((m = re.exec(p))) nodes.push({ at: m.index, len: m[0].length, text: xmlDec(m[1]) });
    const joined = nodes.map(n => n.text).join(''); if (!/\{\{[^{}]*\}\}/.test(joined)) return p;
    const marks = []; const tre = /\{\{\s*([^{}]*?)\s*\}\}/g; while ((m = tre.exec(joined))) { const v = lookup(m[1].replace(/\s+/g, '')); if (v === undefined) { unknown.add(m[1]); continue; } marks.push({ s: m.index, e: m.index + m[0].length, v }); }
    let pos = 0; const starts = nodes.map(n => { const s = pos; pos += n.text.length; return s; }), parts = nodes.map(n => n.text.split(''));
    marks.forEach(k => { let first = true; nodes.forEach((n, i) => { for (let j = 0; j < n.text.length; j++) { const at = starts[i] + j; if (at >= k.s && at < k.e) { parts[i][j] = first ? { v: k.v } : ''; first = false; } } }); });
    let out = '', last = 0;
    nodes.forEach((n, i) => { const body = parts[i].map(x => typeof x === 'object' ? xmlEsc(x.v).split('\n').join('</w:t><w:br/><w:t xml:space="preserve">') : xmlEsc(x)).join(''); out += p.slice(last, n.at) + `<w:t xml:space="preserve">${body}</w:t>`; last = n.at + n.len; });
    return out + p.slice(last);
  }
  // 逐段替換；含 {{清單.欄位}} 的表格列依筆數複製
  function mergeXml(xml, data, unknown) {
    unknown = unknown || new Set();
    const listNames = Object.keys(data.lists), plain = s => { const t = []; s.replace(/<w:t(?:\s[^>\/]*)?>([\s\S]*?)<\/w:t>/g, (_, x) => { t.push(xmlDec(x)); return ''; }); return t.join(''); };
    const fillAll = (s, lookup) => s.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => fillParagraph(p, lookup, unknown));
    const base = k => Object.prototype.hasOwnProperty.call(data.fields, k) ? data.fields[k] : undefined;
    xml = xml.replace(/<w:tr[ >](?:(?!<w:tr[ >])[\s\S])*?<\/w:tr>/g, row => {
      const t = plain(row), hit = listNames.find(n => new RegExp('\\{\\{\\s*' + n + '\\s*\\.').test(t)); if (!hit) return row;
      const rows = data.lists[hit].length ? data.lists[hit] : [{}];
      return rows.map((r, i) => fillAll(row, k => k === hit + '.序號' ? String(i + 1) : k.startsWith(hit + '.') ? (Object.prototype.hasOwnProperty.call(r, k.slice(hit.length + 1)) ? r[k.slice(hit.length + 1)] : rows.length && !Object.keys(r).length ? '' : undefined) : base(k))).join('');
    });
    return fillAll(xml, base);
  }
  async function inflate(bytes) { const ds = new DecompressionStream('deflate-raw'); const stream = new Blob([bytes]).stream().pipeThrough(ds); return new Uint8Array(await new Response(stream).arrayBuffer()); }
  async function unzip(buf) {
    const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 65558); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('不是有效的 Word（.docx）檔。舊的 .doc 請先在 Word 另存成 .docx。');
    const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const files = [];
    if (n > 2000) throw new Error('檔案內容過多，未處理。');
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Word 檔結構異常。');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u.slice(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (name.endsWith('/')) continue; if (usize > 60e6) throw new Error('檔案過大，未處理。');
      const st = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = u.slice(st, st + csize);
      if (method !== 0 && method !== 8) throw new Error('Word 檔使用不支援的壓縮方式。');
      files.push({ name, data: method ? await inflate(raw) : raw });
    }
    return files;
  }
  async function mergeDocx(buf, data, zip) {
    const files = await unzip(buf); if (!files.some(f => f.name === 'word/document.xml')) throw new Error('不是 Word（.docx）文件。');
    const unknown = new Set(); let used = 0;
    files.forEach(f => { if (!/^word\/(document|header\d*|footer\d*|footnotes)\.xml$/.test(f.name)) return; const s = new TextDecoder().decode(f.data), out = mergeXml(s, data, unknown); if (out !== s) used++; f.data = new TextEncoder().encode(out); });
    return { bytes: zip(files), unknown: [...unknown], used };
  }

  /* ---------- 今日工作台 ---------- */
  function dashboard(rows, get, track, today, mine) {
    const out = { due: [], fixing: [], closing: [], waiting: [], sent: [], todo: [], past: [], stat: { filed: 0, done: 0, fix: 0, monthFiled: 0, monthDone: 0 }, fixTop: [] }, t0 = today, ym = isoOf(t0).slice(0, 7), fixMap = new Map();
    arr(rows).forEach(row => {
      const f = get(row), closed = has(row['結案時間']); if (!f) return;
      const reg = f.v50Reg || {}, fl = arr(f.v44Filings).filter(x => x && has(x.filedDate) && x.status !== '草稿' && x.status !== '已撤回');
      fl.forEach(x => { out.stat.filed++; if (S(x.filedDate).startsWith(ym)) out.stat.monthFiled++; if (x.status === '已辦結') { out.stat.done++; if (S(x.completedDate).startsWith(ym)) out.stat.monthDone++; } });
      const fixes = arr(reg.fixLog); if (fixes.length || fl.some(x => x.status === '補正中')) out.stat.fix++;
      fixes.forEach(x => { const k = S(x.text); if (k) fixMap.set(k, (fixMap.get(k) || 0) + 1); });
      if (closed || (mine && !mine(row))) return;
      const tr = track(row), soon = tr.deadlines.filter(d => d.r !== null && d.r <= 14 && d.cls !== 'done').sort((a, b) => a.r - b.r)[0];
      if (soon) out.due.push({ row, r: soon.r, text: soon.name + ' ' + soon.text });
      if (fl.some(x => x.status === '補正中')) out.fixing.push({ row, text: '補正中' });
      fl.filter(x => x.status === '已送件').forEach(x => { const d = toDate(x.filedDate); if (d) { const n = dayDiff(d, t0); if (n >= 5) out.sent.push({ row, n, text: `${S(x.kind) || '登記'} 送件 ${n} 天，尚未登錄辦結` }); } });
      // 尾款日：背表幾乎每件都有，不必另外登錄就能排工作
      const cl = toDate(f.closingDate), cr = cl ? dayDiff(t0, cl) : null, ended = fl.length && fl.every(x => x.status === '已辦結');
      // 客戶要給的文件（自備、機關、銀行的不算）；只列該催的：尾款 45 天內，或已經開始收件
      const docs = arr(reg.docs), open = docs.filter(d => docOpen(d) && !['自備', '機關', '銀行'].includes(S(d.side))), started = docs.some(d => d && d.status === '已收');
      const left = open.length ? open.slice(0, 2).map(d => S(d.name)).join('、') + (open.length > 2 ? `…共 ${open.length} 項` : '') : '';
      if (open.length && !fl.length && (cr === null ? started : cr > 14 && (cr <= 45 || started))) out.waiting.push({ row, r: cr === null ? 99999 : cr, n: open.length, text: (cr === null ? '' : `尾款日 ${roc(f.closingDate)}，`) + '未收：' + left });
      if (cr !== null && cr >= 0 && cr <= 14) out.closing.push({ row, r: cr, text: `尾款日 ${roc(f.closingDate)}，${cr ? '剩 ' + cr + ' 天' : '今天'}${open.length && !fl.length ? `；客戶文件未收 ${open.length} 項` : ''}` });
      else if (cr !== null && cr < 0) out.past.push({ row, r: cr, text: `尾款日 ${roc(f.closingDate)} 已過 ${-cr} 天${ended ? '，已辦結' : ''}` });
      if (cr !== null && cr < 0) return;
      const miss = []; if (!S(reg.type) && !tr.type) miss.push('登記原因'); if (!has(f.ledgerAuthority)) miss.push('受理機關'); if (!arr(reg.docs).length && tr.type && !fl.length) miss.push('文件清單'); if (miss.length) out.todo.push({ row, r: cr === null ? 99999 : cr, text: '缺 ' + miss.join('、') });
    });
    out.due.sort((a, b) => a.r - b.r); out.waiting.sort((a, b) => a.r - b.r); out.sent.sort((a, b) => b.n - a.n); out.closing.sort((a, b) => a.r - b.r); out.past.sort((a, b) => b.r - a.r); out.todo.sort((a, b) => a.r - b.r);
    out.fixTop = [...fixMap].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([text, n]) => ({ text, n }));
    return out;
  }

  const api = { parseDate, toDate, isoOf, roc, rocLong, addDays, addMonths, dayDiff, share, addShare, shareText, shareNum, ping, TYPE, TYPES, typeInfo, isGift, isInherit, kinSale, DOCS, docHint, prune, defaultDocs, mergeDocs, DOC_STATUS, docOpen, attachLines, attachParse,
    newLink, bankInfo, mortInfo, linkSequence, linkOrderIssue, partiesFor, bankParties, autoChecks, MANUAL, manualChecks, buildIndex, officeOf, personMatch, propMatch, propKey, normNo, fixHistory, declared, announced, fees, taxYear, handoverInit, handoverCalc, handoverBlocks,
    LETTERS, askText, mergeFields, mergeXml, mergeDocx, unzip, dashboard, people, lands, builds, isOrg, money, num };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HGFlow = api;
})(typeof window !== 'undefined' ? window : globalThis);
