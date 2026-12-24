/* 作業台 D34（Claude 2026-12-24）：跑機關清單。依案型、標的與本案已有的資料，列出要跑哪些機關、帶什麼、最晚哪天，
   並接到作業台既有的申報、交屋分算、收據功能。內容依官方公告（查核日見 ASOF），進度存在 v50Reg.errands，存檔才生效。
   整項停用：拿掉 desk.html 載入本檔的那一行即可，其他功能不受影響，已存的進度會留著。 */
(function (root) {
  'use strict';
  const F = root.HGFlow || (typeof require === 'function' ? require('./hg-flow.js') : null);
  const SEC = root.HGSections || (typeof require === 'function' ? require('./hg-sections.js') : null);
  const CODES = () => root.HGSecCodes || (typeof require === 'function' ? require('./hg-seccodes.js') : null);
  const INFER = () => root.HGInfer || (typeof require === 'function' ? require('./hg-infer.js') : null);
  const ASOF = '2026-12-24';
  const S = v => (v === null || v === undefined) ? '' : String(v).trim();
  const arr = v => Array.isArray(v) ? v : [];
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const LAW = p => 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=' + p;
  const R = {
    landTax: { name: '土地稅法第49條（訂約日起30日內申報）', url: LAW('G0340096&flno=49') },
    deedTax: { name: '契稅條例第16條（契約成立日起30日內申報）', url: LAW('G0340105&flno=16') },
    giftTax: { name: '遺產及贈與稅法第24條（贈與後30日內）', url: LAW('G0340072&flno=24') },
    estateTax: { name: '遺產及贈與稅法第23條（死亡次日起6個月內）', url: LAW('G0340072&flno=23') },
    estateDoc: { name: '遺產及贈與稅法第42條（登記要附稅捐證明）', url: LAW('G0340072&flno=42') },
    reg: { name: '土地登記規則第33條（登記期限）', url: LAW('D0060003&flno=33') },
    dn: { name: '臺南市東南地政事務所｜買賣所有權移轉登記', url: 'https://dnland.tainan.gov.tw/News_Content.aspx?n=30453&s=8625517' },
    house145: { name: '所得稅法第14條之5（移轉登記次日起30日內）', url: LAW('G0340003&flno=14-5') },
    house148: { name: '所得稅法第14條之8（重購退稅）', url: LAW('G0340003&flno=14-8') },
    hTax: { name: '房屋稅條例第5、7條（自住要設籍；開徵40日前申報）', url: LAW('G0340102&flno=7') },
    lTax: { name: '土地稅法第9、41條（自用要設籍；開徵40日前申請）', url: LAW('G0340096&flno=41') },
    tntb: { name: '臺南市政府財政稅務局｜洽公服務窗口', url: 'https://www.tainan.gov.tw/News_Contacts.aspx?n=14213&sms=16578&Category=52&s=227129' },
    move: { name: '臺南市安平戶政事務所｜遷徙登記', url: 'https://anpinghro.tainan.gov.tw/cp.aspx?n=8708' },
    moveLaw: { name: '戶籍法第17、48條（遷入滿3個月，30日內申請）', url: LAW('D0030006&flno=48') },
    power: { name: '台灣電力公司｜過戶（變更用電戶名）', url: 'https://service.taipower.com.tw/wapp/newnas/index.aspx?page=J1R' },
    water: { name: '台灣自來水公司｜變更用水人名義（過戶）', url: 'https://www.water.gov.tw/ch/Notice/Detail/7919?nodeId=812' },
    both: { name: '台灣電力公司｜水電麻吉聯合服務', url: 'https://www.taipower.com.tw/2289/2323/2337/9370/normalPost' },
    gas: { name: '欣南天然氣｜申請過戶', url: 'https://www.sinangas.com.tw/service-in_09.html' },
    condo: { name: '公寓大廈管理條例第24條（繼受規約義務、可請閱文件）', url: LAW('D0070118&flno=24') }
  };
  // 財政稅務局分局：機關代碼與轄區沿用 hg-seccodes（11/29 逐區核對），地址電話依市府洽公服務窗口
  const BRANCH = {
    71: { name: '財政稅務局安南分局', tel: '06-2565148', addr: '安南區安中路三段139號1樓' },
    72: { name: '財政稅務局臺南分局', tel: '06-2160216', addr: '中西區忠義路一段96號1樓' },
    73: { name: '財政稅務局新營分局', tel: '06-6351141', addr: '新營區民治路36號1樓' },
    74: { name: '財政稅務局新化分局', tel: '06-5981110', addr: '新化區中正路586號' },
    75: { name: '財政稅務局佳里分局', tel: '06-7224178', addr: '佳里區忠孝路25號' }
  };
  const DONE = ['完成', '不需要'], STATUS = ['待辦', '已送件', '完成', '不需要'];
  const SALE = ['買賣'], GIFT = ['贈與', '夫妻贈與'], INHERIT = ['繼承', '分割繼承', '遺囑繼承'], TAXED = ['買賣', '贈與', '夫妻贈與', '交換', '共有物分割'];
  const MOVE = [...TAXED, ...INHERIT, '拍賣', '判決移轉', '和解移轉', '調解移轉', '剩餘財產差額分配'];
  const typeOf = w => { const t = S(w && w.v50Reg && w.v50Reg.type); if (t) return t; const s = S(w && w.ledgerService); return /夫妻贈與|配偶贈與/.test(s) ? '夫妻贈與' : /買賣/.test(s) ? '買賣' : /贈與/.test(s) ? '贈與' : /分割繼承/.test(s) ? '分割繼承' : /繼承/.test(s) ? '繼承' : ''; };
  // 登記原因空白時，沿用作業台既有的推測（只建議，同仁按了才寫、存檔才生效）
  const guess = w => { if (!w || typeOf(w)) return null; try { const t = INFER().typeOf(null, w); return t && t.type && t.why ? { type: t.type, why: t.why } : null; } catch (e) { return null; } };
  const choose = (w, t) => { if (!w || !w.v50Reg || !F.TYPES.includes(t)) return false; w.v50Reg.type = t; return true; };
  // 每年固定日（房屋稅 3/22、地價稅 9/22）：從 from 起算的下一次
  const yearly = (m, d, from) => { const x = new Date(from.getFullYear(), m - 1, d); return x < day(from) ? new Date(from.getFullYear() + 1, m - 1, d) : x; };

  /* 整理本案事實：只讀案件既有欄位，不寫入 */
  function facts(w, opt) {
    w = w || {}; opt = opt || {}; const reg = w.v50Reg || {}, today = day(opt.today || new Date()), type = S(opt.type) || typeOf(w);
    const props = arr(w.v50Props), addr = S(w.address), known = props.length > 0;
    const build = props.some(p => p && p.kind === '建物') || (!known && /\d\s*號/.test(addr.normalize('NFKC'))), land = props.some(p => p && p.kind === '土地') || !known;
    const district = S((props.find(p => p && S(p.district)) || {}).district) || S((addr.match(/[縣市]([^縣市區鄉鎮]{1,3}[區鄉鎮市])/) || [])[1]);
    const tainan = !!(SEC && SEC.office(district));
    let branch = null; try { const t = CODES() && CODES().town('臺南市', district); branch = tainan && t ? BRANCH[t.org] || null : null; } catch (e) { branch = null; }
    const filings = arr(w.v44Filings).filter(x => x && x.status && x.status !== '草稿' && x.status !== '已撤回'), finished = filings.filter(x => x.status === '已辦結');
    const doneAt = finished.map(x => F.toDate(x.completedDate)).filter(Boolean).sort((a, b) => b - a)[0] || null;
    return {
      type, today, build, land, district, tainan, branch, landOffice: S(w.ledgerAuthority) || (SEC ? SEC.office(district) : ''),
      sent: filings.length > 0, moved: filings.length > 0 || (SALE.includes(type) && !!F.toDate(w.closingDate) && F.toDate(w.closingDate) < today), finished: filings.length > 0 && finished.length === filings.length, doneAt, receipts: filings.map(x => S(x.receipt)).filter(Boolean),
      contract: F.toDate(reg.contractDate), cause: F.toDate(reg.causeDate), paid: F.toDate(w.taxDate), handover: F.toDate(w.handoverDate), closing: F.toDate(w.closingDate),
      sellerLoan: !!(S(w.sellerBank) || Number(String(w.sellerMortgage || '').replace(/,/g, '')) > 0), kin: !!(F.kinSale && F.kinSale(type, w)), docs: arr(reg.docs), utilityNote: S(w.waterId), closed: !!opt.closed,
      give: GIFT.includes(type) ? '贈與人' : INHERIT.includes(type) ? '被繼承人' : SALE.includes(type) ? '賣方' : '義務人', take: GIFT.includes(type) ? '受贈人' : INHERIT.includes(type) ? '繼承人' : SALE.includes(type) ? '買方' : '權利人'
    };
  }

  /* 產生要跑的站。每站一個機關，站內每項帶 id、誰去、帶什麼、期限、依據、接到作業台哪一頁 */
  function plan(w, opt) {
    const f = facts(w, opt), stops = [], saved = (w && w.v50Reg && w.v50Reg.errands && w.v50Reg.errands.items) || {};
    const stop = (id, stage, name, extra) => { const s = Object.assign({ id, stage, name, tasks: [] }, extra); stops.push(s); return s; };
    const task = (s, id, title, o) => { const m = saved[id] || {}, auto = o.auto || '', st = S(m.s); s.tasks.push(Object.assign({ id, title, bring: [], refs: [], tips: [] }, o, { status: STATUS.includes(st) ? st : auto ? '完成' : '待辦', auto: !STATUS.includes(st) && !!auto, autoWhy: auto, date: S(m.d), by: S(m.by) })); };
    const iso = d => d ? F.isoOf(d) : '', within = (d, n) => d ? iso(F.addDays(d, n)) : '';
    if (!MOVE.includes(f.type)) return finish(f, stops);
    const inherit = INHERIT.includes(f.type), sale = SALE.includes(f.type), gift = GIFT.includes(f.type), taxed = TAXED.includes(f.type);
    const base = f.contract || f.cause, docDone = id => { const d = f.docs.find(x => x && x.id === id); return !!d && ['已收', '免附'].includes(d.status); };
    const tax = f.branch ? { name: f.branch.name, where: f.branch.addr, tel: f.branch.tel } : { name: (f.tainan ? '財政稅務局' : '標的所在地') + '稅捐機關' };

    /* 一、送件前 */
    const hh = stop('hh1', '送件前', '戶政事務所', { where: '印鑑證明要到本人設籍的戶政事務所申請' });
    if (inherit) task(hh, 'hh-tree', '申請除戶謄本、全體繼承人現戶謄本', { who: '繼承人', bring: ['申請人身分證、印章', '能證明繼承關係的資料'], auto: docDone('huDead') && docDone('huHeir') ? '收件清單已收' : '', link: ['flow', '看收件清單'], refs: [R.reg] });
    if (!inherit || f.type === '分割繼承') task(hh, 'hh-seal', '申請印鑑證明（' + (inherit ? '全體繼承人' : f.give) + '）', { who: inherit ? '全體繼承人本人' : f.give + '本人', bring: ['身分證', '印鑑章'], tips: ['申請目的要和本案相符（不動產登記），登記原因發生日前1年內核發的才能用', '本人到地政事務所當場核對身分簽名，可以免附'], auto: docDone('sealCert') ? '收件清單已收' : '', link: ['flow', '看收件清單'], refs: [R.dn] });
    if (inherit || gift || f.kin) {
      const nt = stop('nt1', '送件前', '國稅局', { where: inherit ? '被繼承人死亡時戶籍地的分局、稽徵所' : f.give + '戶籍地的分局、稽徵所' });
      if (inherit) task(nt, 'nt-estate', '申報遺產稅，取得繳清或免稅證明', { who: '代理人', bring: ['除戶謄本與現戶謄本', '繼承系統表', '遺產清單（不動產、存款、股票等）', '委任書'], due: f.cause ? iso(F.addMonths(f.cause, 6)) : '', dueNote: f.cause ? '以原因發生日（死亡日）推算' : '缺死亡日，請先填「原因發生日期」', auto: docDone('estTax') ? '收件清單已收' : '', link: ['docs', '開繼承書表'], refs: [R.estateTax, R.estateDoc] });
      else task(nt, 'nt-gift', gift ? '申報贈與稅，取得繳清、免稅' + (f.type === '夫妻贈與' ? '或不計入贈與總額' : '') + '證明' : '二親等內買賣：申報贈與稅或取得非屬贈與證明', { who: '代理人', bring: gift ? ['贈與契約', '雙方身分證影本', '土地、房屋現值資料', '委任書'] : ['買賣契約', '價金支付證明（匯款、貸款）', '雙方關係證明', '委任書'], due: base ? within(base, 29) : '', dueNote: base ? '起算日算第1天的保守算法' : '缺公契立約日，無法推算', auto: gift && docDone('giftTax') ? '收件清單已收' : '', link: ['docs', gift ? '開贈與稅書表' : '看私契與價金'], refs: [R.giftTax, R.estateDoc] });
    }
    const t1 = stop('tax1', '送件前', tax.name, { where: tax.where, tel: tax.tel, online: '地方稅網路申報可線上送' });
    if (taxed) task(t1, 'tax-declare', f.build && f.type !== '共有物分割' ? '申報土地增值稅、契稅、印花稅' : '申報土地增值稅、印花稅', { who: '代理人', bring: ['公契正副本', '土增稅' + (f.build ? '、契稅' : '') + '申報書', '委任文件'], tips: ['同一趟申請「查欠稅」：地價稅、房屋稅有欠稅不能過戶'], due: f.contract ? within(f.contract, 29) : '', dueNote: f.contract ? '起算日算第1天的保守算法' : '缺公契立約日，無法推算', auto: f.paid && f.paid <= f.today ? '背表已填完稅日 ' + F.roc(f.paid) : f.sent ? '已送件' : '', link: ['online:tax', '開線上申報'], refs: f.build ? [R.landTax, R.deedTax] : [R.landTax] });
    else task(t1, 'tax-arrears', '查欠稅（地價稅、房屋稅）' + (f.type === '分割繼承' ? '，分割協議書貼印花' : ''), { who: '代理人', bring: ['稅捐證明書或分割協議書', '權狀影本'], auto: f.sent ? '已送件' : '', refs: [R.dn] });
    const lo = stop('land1', '送件前', f.landOffice || '地政事務所', {});
    task(lo, 'land-file', '送件：所有權移轉登記' + (sale ? '，連同實價登錄' : ''), { who: '代理人', bring: openDocs(f), tips: ['先在「收件檢核」把必改項目清掉再出門'], due: inherit ? (f.cause ? iso(F.addMonths(f.cause, 6)) : '') : (f.cause || (taxed && f.contract)) ? iso(F.addDays(F.addMonths(f.cause || f.contract, 1), -1)) : '', dueNote: inherit ? (f.cause ? '死亡日起6個月' : '缺死亡日') : (f.cause || f.contract) ? '' : '缺原因發生日，無法推算', auto: f.sent ? '已記送件' + (f.receipts[0] ? '（' + f.receipts[0] + '）' : '') : '', link: ['flow', '開收件檢核'], refs: [R.reg, R.dn] });

    /* 二、過戶後 */
    // 一律給下一次趕得上的日期；過戶後第一次期限若已錯過，另外說明（逾期仍可申請，下一期適用）
    const march = yearly(3, 22, f.today), sept = yearly(9, 22, f.today), first = march < sept ? march : sept;
    const missed = (m, d) => { const x = f.doneAt && yearly(m, d, f.doneAt); return x && x < f.today ? ['過戶後第一次期限 ' + F.roc(iso(x)) + ' 已過，現在申請從下一期開始適用，越早辦越好'] : []; };
    task(stop('land2', '過戶後', f.landOffice || '地政事務所', {}), 'land-pick', '領新權狀，核對謄本', { who: '代理人', bring: ['地政收件收據' + (f.receipts[0] ? '（' + f.receipts[0] + '）' : ''), '代理人身分證、印章'], tips: ['姓名、持分、面積、抵押權逐筆核對後，再記「已辦結」與辦結日，後面的期限才會自動算'], auto: f.finished ? '送件明細已辦結' + (f.doneAt ? ' ' + F.roc(f.doneAt) : '') : '', link: ['quick', '記辦結日'], refs: [] });
    if (f.sellerLoan && sale) task(stop('bank1', '過戶後', f.give + '原貸款銀行', {}), 'bank-clear', '拿清償證明，辦原抵押權塗銷', { who: '代理人或履保', bring: ['代償匯款證明', '抵押權塗銷同意書、他項權利證明書（向銀行領）'], tips: ['塗銷送件後，重調謄本確認已無原抵押權，再放尾款'], link: ['forms', '開塗銷連件'], refs: [] });
    if (sale) {
      const ho = stop('ho1', '過戶後', '交屋現場', { where: S(w.address) });
      task(ho, 'ho-split', '算好稅費分攤，雙方簽名', { who: '承辦', bring: ['交屋稅費分算表（印2份）', '房屋稅、地價稅單', '管理費收據'], link: ['money', '開交屋分算'], refs: [] });
      if (f.build) task(ho, 'ho-meter', '抄水、電、瓦斯表並拍照', { who: '承辦', bring: ['手機（照片要拍到表號與度數）', '最近一期水費單、電費單、瓦斯單', '水、電、瓦斯過戶申請書，當場請' + f.give + '簽章'], tips: ['水、電原則上要原用戶簽章同意，交屋時一次簽好最省事'], refs: [R.water, R.gas] });
      task(ho, 'ho-key', '點交鑰匙、設備與文件', { who: '承辦', bring: ['點交清單', '權狀、契約等要交還的文件'], refs: [] });
    }
    if (f.build) {
      const mv = stop('hh2', '過戶後', '戶政事務所（新址所在地）', { where: '直接到遷入地辦，不用先回原戶籍地遷出' });
      task(mv, 'hh-move', f.take + '遷入戶籍（要用自住、自用稅率的才需要）', { who: f.take + '，可委託', bring: ['遷出地戶口名簿', '房屋所有權狀正本（或6個月內買賣契約、最近一期房屋稅單）', '遷徙者身分證、印章、2年內身分證照片', '委託辦理：委託書、受託人身分證與印章'], tips: ['排在稅務前面：房屋稅自住、地價稅自用都要先設籍'], due: iso(first), dueNote: '建議日，趕上最近一次稅率申請；法定是遷入滿3個月後30日內', soft: true, refs: [R.move, R.moveLaw] });
      const wp = stop('util', '過戶後', '台電或自來水服務所（擇一）', { where: '「水電麻吉」一處可收兩張申請，不必跑兩個地方', tel: '台電 1911、自來水 1910', online: '兩家都可線上辦' });
      const free = '原則要原用戶簽章；拿不到也能單獨申請，但要承擔原用戶欠費，原用戶6個月內異議會被取消';
      task(wp, 'util-power', '電表改名', { who: f.take + '，可委託', bring: ['電費單（電號11碼）', '新用戶身分證', '變更用電戶名申請書（原用戶簽章）', '受託人身分證'], tips: [free, '出門前打 1911 確認那個服務所能代收自來水', '原本的電子帳單會失效，要重新申請', '線上辦限個人、一般住家用電、沒有欠費'], refs: [R.power, R.both] });
      task(wp, 'util-water', '水表改名', { who: f.take + '，可委託', bring: ['水費單（水號）', '新用戶雙證件', '用水異動申請書、用水服務契約（前用戶簽章）', '受託人雙證件'], tips: [free, '臨櫃當天辦好，郵寄、傳真、網路約3天，且不能有欠費'], refs: [R.water, R.both] });
      if (f.tainan || !f.district) task(stop('gas', '過戶後', '欣南天然氣（有管線瓦斯才要）', { where: '東區裕農路977號', tel: '06-2342622', online: '可郵寄；過戶限上班時間 8:00-12:00、13:30-17:30' }), 'util-gas', '瓦斯表結清、改名', { who: f.take + '，可委託', bring: ['建物所有權狀影本', '所有權人身分證正反面影本、印章', '瓦斯表照片（表號與度數）', '代辦人身分證', '要改扣款帳戶：存摺印鑑或信用卡'], tips: ['桶裝瓦斯請按「不需要」', '欠費與裝置費要先結清；不承接前用戶欠費，可出示權利變更文件並切結'], refs: [R.gas] });
      task(stop('condo', '過戶後', '社區管委會（有管委會才要）', {}), 'condo', '登記新住戶，查清管理費', { who: f.take, bring: ['新權狀影本', '身分證', '依社區規定的住戶資料表'], tips: ['先查有沒有欠管理費；可請管委會提供規約與財務資料', '磁卡、車位、信箱一起辦'], refs: [R.condo] });
    }
    const t2 = stop('tax2', '過戶後', tax.name, { where: tax.where, tel: tax.tel, online: '可線上或郵寄申請' });
    if (f.build) task(t2, 'tax-house', '房屋稅改自住稅率', { who: f.take + '，可委託', bring: ['房屋使用情形申報書', '戶口名簿（已設籍）'], tips: ['全國合計3戶內，沒有出租或營業', '稅單寄送地址一起改' + (inherit ? '；沒有保存登記的房屋要另外申報稅籍改名' : ''), ...missed(3, 22)], due: iso(march), dueNote: '3/22 前，遇假日順延；逾期下一期才適用', refs: [R.hTax, R.tntb] });
    if (f.land && f.build) task(t2, 'tax-land', '地價稅改自用住宅稅率', { who: f.take + '，可委託', bring: ['自用住宅用地申請書', '戶口名簿影本', '建物所有權狀影本'], tips: ['前任屋主的優惠不會沿用，新所有權人要重新申請', ...missed(9, 22)], due: iso(sept), dueNote: '9/22 前，遇假日順延；逾期隔年才適用', refs: [R.lTax, R.tntb] });
    if (sale) task(stop('nt2', '過戶後', '國稅局（賣方戶籍地）', { online: '可線上申報' }), 'nt-house', '賣方申報房地合一所得稅', { who: '賣方，可委託', bring: ['買進、賣出的契約影本', '取得成本與費用單據（仲介、代書、裝修）', '土增稅繳款書'], tips: ['105年1月1日以後取得的才適用；不適用請按「不需要」', '賠錢、沒有稅要繳也要報', '2年內重購自住，可申請退稅'], due: f.doneAt ? within(f.doneAt, 30) : '', dueNote: f.doneAt ? '移轉登記完成次日起30日' : '先記辦結日才算得出來', link: ['docs', '開房地合一'], refs: [R.house145, R.house148] });
    const hq = stop('hq', '過戶後', '回公司', {});
    task(hq, 'hq-fee', '收代書費、開收據', { who: '承辦', bring: [], link: ['receipts', '開收費與收據'], refs: [] });
    task(hq, 'hq-close', '到背表按結案', { who: '承辦', bring: [], tips: ['上面都完成或「不需要」再結案'], auto: f.closed ? '背表已結案' : '', link: ['ledger', '開背表'], refs: [] });
    return finish(f, stops);
  }
  const openDocs = f => { const l = f.docs.filter(d => d && d.attach !== false && !['免附', '已退還'].includes(d.status)).map(d => S(d.name)).filter(Boolean); return l.length ? l.slice(0, 14) : ['登記申請書、公契正副本', '權狀正本', '完稅證明', '雙方身分證明、' + f.give + '印鑑證明']; };

  function finish(f, stops) {
    const today = f.today, left = d => { const x = F.toDate(d); return x ? F.dayDiff(today, x) : null; };
    const list = stops.filter(s => s.tasks.length);
    list.forEach(s => { s.tasks.forEach(t => { t.done = DONE.includes(t.status); t.left = t.done ? null : left(t.due); t.cls = t.done ? 'done' : t.left === null ? '' : t.left < 0 ? 'over' : t.left <= 14 ? 'soon' : ''; }); s.open = s.tasks.filter(t => !t.done).length; });
    // 已經送件，送件前的站就不再提醒（舊案常沒逐項勾）
    const now = list.filter(s => s.open && !(f.moved && s.stage === '送件前'));
    const need = list.flatMap(s => s.tasks), tracked = need.filter(t => !(f.moved && list.find(s => s.tasks.includes(t)).stage === '送件前'));
    const hot = now.flatMap(s => s.tasks.map(t => ({ s, t }))).filter(x => !x.t.done && x.t.left !== null && !x.t.soft && x.t.left <= 14).sort((a, b) => a.t.left - b.t.left)[0] || null;
    return { facts: f, stops: list, next: now[0] || null, hot, open: now.reduce((n, s) => n + s.open, 0), total: tracked.length, doneCount: tracked.filter(t => t.done).length, stage: f.moved ? '過戶後' : '送件前' };
  }

  /* 記錄進度：只在同仁按下時才建立資料，看畫面不會動到案件 */
  function mark(w, id, status, by, today) {
    if (!w || !w.v50Reg || !STATUS.includes(status) || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) return false;
    const e = w.v50Reg.errands && typeof w.v50Reg.errands === 'object' ? w.v50Reg.errands : (w.v50Reg.errands = { v: 1, items: {} });
    e.items = e.items && typeof e.items === 'object' ? e.items : {};
    e.items[id] = { s: status, d: F.isoOf(today || new Date()), by: S(by).slice(0, 20) }; return true;
  }

  /* 給承辦帶出門的跑腿單：預設只印目前階段，也可指定階段或單一站。不放證號、電話 */
  function sheet(w, p, ctx, only) {
    const B = [{ t: 'h', text: '跑機關清單' }, { t: 'p', text: `案件：${S(ctx && ctx.no)}　${S(w.propertyName) || S(w.address)}　（${p.facts.type}）` }, { t: 'p', text: `列印日：${F.roc(F.isoOf(p.facts.today), '年')}　　承辦：${S(ctx && ctx.staff) || '＿＿＿＿'}` }];
    p.stops.filter(s => s.open && (only && p.stops.some(x => x.id === only) ? s.id === only : s.stage === (only || p.stage))).forEach((s, i) => {
      B.push({ t: 'h2', text: `${i + 1}. ${s.name}` }); const at = [s.where, s.tel && '電話 ' + s.tel, s.online].filter(Boolean).join('；'); if (at) B.push({ t: 'p', text: at });
      B.push({ t: 'table', widths: [2700, 4700, 1500, 1100], rows: [['要辦的事', '要帶（打勾確認）', '最晚', '辦好'], ...s.tasks.filter(t => !t.done).map(t => [t.title + (t.who ? `（${t.who}）` : ''), t.bring.map(x => '□ ' + x).join('　'), t.due ? F.roc(t.due) + (t.soft ? '（建議）' : '') : '', '□'])] });
    });
    B.push({ t: 'p', text: `依官方公告整理，查核日 ${F.roc(ASOF)}。證件與期限以機關當天要求為準；機關說法不同時，請記下並回報主管。` });
    return B;
  }
  /* 給客戶的提醒文字：只列要他本人準備或本人去辦的，不含證號、電話 */
  function message(w, p, side) {
    const f = p.facts, who = side === 'take' ? f.take : f.give, rows = [];
    p.stops.forEach(s => { if (f.moved && s.stage === '送件前') return; s.tasks.forEach(t => { if (t.done || !S(t.who).includes(who)) return; rows.push({ s, t }); }); });
    if (!rows.length) return '';
    const L = [`${who}您好，${S(w.propertyName) || S(w.address) || '您的案件'}有幾件事要請您辦理或準備：`]; let stage = '';
    rows.forEach(({ s, t }, i) => { if (s.stage !== stage) { stage = s.stage; L.push('', stage === '送件前' ? '【送件前請先準備】' : '【過戶完成後要辦】'); } L.push(`${i + 1}. ${t.title}`); L.push(`　地點：${s.name.replace(/（.*?才要）/, '')}${s.where && !/不必|不用|印鑑/.test(s.where) ? '，' + s.where : ''}${s.tel ? '，' + s.tel : ''}`); if (t.bring.length) L.push('　請帶：' + t.bring.filter(x => !/受託人|代辦人|委託辦理/.test(x)).join('、')); if (t.due) L.push(`　最晚：${F.roc(t.due)}${t.soft ? '（建議）' : ''}`); });
    L.push('', '可以委託我們代辦，請直接回覆。各機關要求如有不同，以機關當天說明為準。'); return L.join('\n');
  }
  /* 「今天要處理」清單用的一行摘要 */
  function brief(w, opt) { if (!w) return ''; const p = plan(w, opt); if (!p.total) return p.facts.type ? '' : '點開確認登記原因，就會列出要跑的機關'; if (!p.open) return '後續都辦完了，可以結案'; return `還有 ${p.open} 項，下一站：${p.next ? p.next.name.replace(/（.*?）/g, '') : ''}`; }

  const api = { ASOF, STATUS, BRANCH, R, facts, plan, mark, sheet, message, brief, typeOf, guess, choose };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.HGErrand = api; if (!root.Vue) return;

  /* ---------- 畫面 ---------- */
  const { ref, computed } = root.Vue;
  const printBlocks = (blocks, title) => { const win = window.open('', '_blank'); if (!win) { alert('瀏覽器擋住了新分頁，請允許此網站開啟新分頁後再按一次。'); return; } win.document.open(); win.document.write(root.HGDeskDocs.html(blocks, title)); win.document.close(); };
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const x = document.createElement('textarea'); x.value = t; document.body.appendChild(x); x.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} x.remove(); return ok; } };
  if (!document.getElementById('hg-errand-css')) { const st = document.createElement('style'); st.id = 'hg-errand-css'; st.textContent = `
    .er-bar{height:8px;border-radius:99px;background:#e5ecf1;overflow:hidden;flex:1;min-width:120px}.er-bar i{display:block;height:100%;background:#2f7d5b}
    .er-stage{margin:14px 0 6px;color:var(--navy);font-size:15px}.er-stop{border:1px solid var(--line);border-radius:10px;margin:0 0 10px;background:#fff}
    .er-stop.now{border-color:#2f7d5b;box-shadow:0 0 0 1px #2f7d5b}.er-stop.ok{background:#f8fafb}
    .er-head{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;padding:9px 12px;border-bottom:1px solid #edf1f4}.er-head h4{margin:0;font-size:15px;color:var(--navy)}.er-head small{color:var(--muted)}
    .er-task{padding:9px 12px;border-bottom:1px solid #f1f4f6}.er-task:last-child{border-bottom:0}.er-task.done .er-body{opacity:.55}
    .er-top{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.er-top strong{font-size:14px}.er-top select{margin-left:auto;min-height:32px}
    .er-list{margin:5px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:4px 6px}.er-list li{border:1px solid #dbe4ea;border-radius:6px;padding:2px 8px;font-size:12.5px;background:#fbfdff}
    .er-tip{margin:5px 0 0;font-size:12.5px;color:#475569}.er-ref{font-size:12px}.er-ref a{margin-right:10px}
    @media(max-width:560px){.er-top select{margin-left:0;width:100%;min-height:42px}.er-head{padding:9px 10px}.er-task{padding:9px 10px}}`; document.head.appendChild(st); }
  const useDue = t => !t.due ? (t.dueNote || '') : `最晚 ${F.roc(t.due)}${t.soft ? '（建議）' : ''}${t.done || t.left === null ? '' : t.left < 0 ? '，已過 ' + -t.left + ' 天' : t.left === 0 ? '，今天' : '，剩 ' + t.left + ' 天'}`;

  const Panel = {
    props: ['work', 'type', 'env', 'locked', 'closed'], emits: ['go'],
    setup(p, { emit }) {
      const x = computed(() => plan(p.work, { type: p.type, closed: p.closed })), msg = ref(''), all = ref(false);
      const stages = computed(() => ['送件前', '過戶後'].map(n => ({ n, list: x.value.stops.filter(s => s.stage === n) })).filter(g => g.list.length));
      const past = g => x.value.facts.moved && g.n === '送件前' && !all.value;
      const set = (t, v) => { if (p.locked) return; mark(p.work, t.id, v, p.env && p.env.operator); msg.value = '已改成「' + v + '」，記得按上方「存檔」。'; };
      const print = only => printBlocks(sheet(p.work, x.value, p.env || {}, only), S(p.env && p.env.no) + ' 跑機關清單');
      const send = async side => { const f = x.value.facts, t = message(p.work, x.value, side), who = side === 'take' ? f.take : f.give; msg.value = !t ? `目前沒有要${who}自己辦的事。` : await copy(t) ? `已複製給${who}的提醒，貼到 LINE 前請先看一次。` : '複製失敗，請改用列印。'; };
      const g = computed(() => x.value.facts.type ? null : guess(p.work)), pick = t => { if (p.locked || !t) return; if (choose(p.work, t)) msg.value = '已選「' + t + '」，記得按上方「存檔」。'; };
      return { g, pick, TYPES: F.TYPES, x, stages, past, all, msg, set, print, send, go: l => emit('go', l[0]), STATUS, due: useDue, roc: F.roc, asof: ASOF };
    },
    template: `<div class="flow" data-testid="errand-panel">
      <div v-if="!x.facts.type" data-testid="errand-type"><p class="note">先確認登記原因，才知道要跑哪些機關。<template v-if="g">背表看起來是「<b>{{ g.type }}</b>」（依據：{{ g.why }}）。</template></p>
        <div class="flow-bar"><button v-if="g" type="button" class="btn primary" :disabled="locked" @click="pick(g.type)" data-testid="errand-type-guess">用「{{ g.type }}」列出來</button>
          <label>{{ g ? '不是的話，自己選' : '登記原因' }} <select :disabled="locked" @change="pick($event.target.value)" data-testid="errand-type-pick"><option value="">請選擇</option><option v-for="t in TYPES" :key="t">{{ t }}</option></select></label></div></div>
      <p v-else-if="!x.total" class="note">「{{ x.facts.type }}」目前沒有跑機關清單，請照「收件檢核」與「登記與稅務表單」辦理。{{ msg }}</p>
      <template v-else>
        <div class="flow-bar"><b data-testid="errand-count">已辦 {{ x.doneCount }}／{{ x.total }}</b><span class="er-bar"><i :style="{width: Math.round(x.doneCount / x.total * 100) + '%'}"></i></span>
          <button type="button" class="btn primary" @click="print()" :disabled="!x.open" data-testid="errand-print">列印跑腿單（{{ x.stage }}）</button>
          <button type="button" class="btn" @click="send('take')" data-testid="errand-copy-take">複製給{{ x.facts.take }}</button><button v-if="x.facts.give !== '被繼承人'" type="button" class="btn" @click="send('give')" data-testid="errand-copy-give">複製給{{ x.facts.give }}</button></div>
        <p class="status" role="status" data-testid="errand-msg">{{ msg }}</p>
        <p v-if="x.facts.moved && !x.facts.sent" class="note" data-testid="errand-nofile">尾款日已過，但送件明細是空的：下面先列過戶後的事。請到「快速登錄」補記送件與辦結日，期限才算得出來。</p>
        <p v-if="x.facts.utilityNote" class="note">背表已記水、電號等資料：{{ x.facts.utilityNote }}</p>
        <section v-for="g in stages" :key="g.n"><h3 class="er-stage">{{ g.n }}<button v-if="x.facts.moved && g.n === '送件前'" type="button" class="mini" style="margin-left:8px" @click="all = !all" data-testid="errand-before">{{ all ? '收合' : x.facts.sent ? '已送件，展開看' : '尾款日已過，展開看' }}</button><button v-else-if="stages.length > 1 && g.list.some(s => s.open)" type="button" class="mini" style="margin-left:8px" @click="print(g.n)" :data-testid="'errand-print-stage-' + g.n">只印這一段</button></h3>
          <template v-if="!past(g)"><div v-for="s in g.list" :key="s.id" class="er-stop" :class="{now: x.next && x.next.id === s.id, ok: !s.open}" :data-testid="'errand-stop-' + s.id">
            <div class="er-head"><h4>{{ s.name }}</h4><span v-if="x.next && x.next.id === s.id" class="flow-pill ok">下一站</span><small v-if="s.where">{{ s.where }}</small><small v-if="s.tel">{{ s.tel }}</small><small v-if="s.online">{{ s.online }}</small><button v-if="s.open && s.id !== 'hq'" type="button" class="mini" style="margin-left:auto" @click="print(s.id)" :data-testid="'errand-print-' + s.id">只印這站</button></div>
            <div v-for="t in s.tasks" :key="t.id" class="er-task" :class="{done: t.done}" :data-testid="'errand-task-' + t.id">
              <div class="er-top"><strong>{{ t.title }}</strong><small v-if="t.who" class="muted">{{ t.who }}</small><span v-if="due(t)" class="flow-pill" :class="t.cls === 'over' ? 'err' : t.cls === 'soon' ? 'warn' : ''" :data-testid="'errand-due-' + t.id">{{ due(t) }}</span>
                <button v-if="t.link" type="button" class="mini" @click="go(t.link)" :data-testid="'errand-go-' + t.id">{{ t.link[1] }} →</button>
                <select :value="t.status" :disabled="locked" @change="set(t, $event.target.value)" :aria-label="t.title + '辦理狀態'" :data-testid="'errand-set-' + t.id"><option v-for="o in STATUS" :key="o">{{ o }}</option></select></div>
              <div class="er-body"><p v-if="t.auto" class="er-tip">自動判斷：{{ t.autoWhy }}</p><p v-else-if="t.date && t.status !== '待辦'" class="er-tip">{{ roc(t.date) }}{{ t.by ? '　' + t.by : '' }}</p>
                <template v-if="!t.done"><ul v-if="t.bring.length" class="er-list" aria-label="要帶"><li v-for="b in t.bring" :key="b">{{ b }}</li></ul>
                <p v-for="n in t.tips" :key="n" class="er-tip">・{{ n }}</p><p v-if="t.due && t.dueNote" class="er-tip">・期限：{{ t.dueNote }}</p>
                <p v-if="t.refs.length" class="er-ref"><a v-for="r in t.refs" :key="r.url" :href="r.url" target="_blank" rel="noopener noreferrer">{{ r.name }}</a></p></template></div>
            </div></div></template></section>
        <p class="note">依官方公告整理，查核日 {{ roc(asof) }}。水、電、瓦斯過戶公告沒有寫法定期限，建議交屋後儘快辦。證件以機關當天要求為準，說法不同時請用「意見回報」告訴我們更新。</p>
      </template></div>`
  };
  root.HGErrandUI = { Panel };
})(typeof window !== 'undefined' ? window : globalThis);
