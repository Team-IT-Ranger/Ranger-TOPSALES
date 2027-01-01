// เทสต์สิทธิ์หน้าเว็บของ TNK Assist2 (sales-insight/b-clone/WebAccess.js) และว่าฟังก์ชันภายในถูกปิดจากหน้าเว็บจริง
//   node .dev/test-web-access.mjs
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), SRC = process.env.B_CLONE_DIR || path.join(root, '..', 'sales-insight', 'b-clone');
let pass = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { console.error('✗ ' + n + '\n  ' + (e.stack || e).slice(0, 700)); process.exitCode = 1; } };
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8'), js = fs.readdirSync(SRC).filter((f) => f.endsWith('.js')), pages = fs.readdirSync(SRC).filter((f) => f.endsWith('.html'));
const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', R = 'rrrrrrrr-1111-4111-8111-rrrrrrrrrrrr', OLD = 'oooooooo-1111-4111-8111-oooooooooooo', CK = 'cccccccc-1111-4111-8111-cccccccccccc', GONE = 'gggggggg-1111-4111-8111-gggggggggggg', ADM = 'dddddddd-1111-4111-8111-dddddddddddd';
function boot() {
  const now = new Date(), old = new Date(Date.now() - 13 * 3600e3), row = (k, d, u, c, ty) => [k, 'TRUE', d, '', u, c, 'n', '', '', ty];
  const ck = (u, c, id) => { const r = Array(17).fill(''); r[0] = now; r[1] = u; r[2] = c; r[3] = 'ชื่อ' + c; r[4] = 'P1'; r[5] = 'ร้าน'; r[15] = 'Plan'; r[16] = id; return r; };
  const user = (u, c, k) => { const r = Array(11).fill(''); r[0] = u; r[1] = c; r[2] = 'ชื่อ' + c; r[4] = 'Sales TNK'; r[6] = 'ON'; r[10] = k || ''; return r; };
  const tabs = { OneTimeSevice: [['h'], row(A, now, 'UA', 'A1', 'WEB'), row(R, now, 'UR', 'R1', 'WEB'), row(OLD, old, 'UA', 'A1', 'WEB'), row(CK, now, 'UA', 'A1', 'Plan'), row(GONE, now, 'UX', 'X1', 'WEB'), row(ADM, now, 'UA', 'A1', 'ADMIN')],
    userId: [Array(11).fill('h'), user('UA', 'A1'), user('UB', 'B1'), user('UR', 'R1', 'RSM')],
    DataCheckin: [Array(17).fill('h'), ck('UA', 'A1', 'T-A'), ck('UB', 'B1', 'T-B')],
    RouteGroups: [Array(6).fill('h'), ['R-A', 'ก', '1', 'A1', '', 'ON'], ['R-B', 'ข', '2', 'B1', '', 'ON']], SalesPlanner: [Array(6).fill('h'), ['E-A', 'A1', now, 'Route', 'R-A', 'Pending'], ['E-B', 'B1', now, 'Route', 'R-B', 'Pending']],
    PORTAL: [Array(8).fill('h'), ['ผู้ดูแล', 'Admin', '', 'admin', '', '', '', 'ON'], ['ก', 'แผน', '', 'route', '', '', '', 'ON']] };
  const sh = (n) => { const v = tabs[n]; return v && { getLastRow: () => v.length, getDataRange: () => ({ getValues: () => v.map((r) => r.slice()), getDisplayValues: () => v.map((r) => r.map(String)) }), appendRow: (r) => v.push([...r]), deleteRow: (i) => v.splice(i - 1, 1),
    getRange: (r, c, h = 1, w = 1) => ({ setValue: (x) => { v[r - 1][c - 1] = x; }, setValues: (xs) => xs.forEach((x, i) => { v[r - 1 + i] = [...x]; }), getValues: () => v.slice(r - 1, r - 1 + h).map((x) => x.slice(c - 1, c - 1 + w)) }) }; };
  const ops = [], cache = {}, tplVars = {};
  const out = (h) => { const o = { html: h, getContent: () => h, setTitle: () => o, addMetaTag: () => o, setXFrameOptionsMode: () => o }; return o; };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Logger: { log() {} }, PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'X', getProperties: () => ({}) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: (k) => delete cache[k] }) }, Utilities: { getUuid: () => 'nnnnnnnn-1111-4111-8111-' + String(tabs.OneTimeSevice.length).padStart(12, '0'), formatDate: () => '2026-12-28' },
    SpreadsheetApp: { flush() {}, openById: () => ({ getSheetByName: (n) => sh(n) || null, insertSheet: () => sh('PORTAL') }) }, ScriptApp: { getService: () => ({ getUrl: () => 'https://x/exec' }), getProjectTriggers: () => [{ getUniqueId: () => '777' }] },
    HtmlService: { XFrameOptionsMode: { ALLOWALL: 1 }, createHtmlOutput: out, createHtmlOutputFromFile: (f) => out(read(f + '.html')), createTemplateFromFile: (f) => { const tpl = { evaluate: () => { tplVars[f] = { ...tpl };
      return out(read(f + '.html').replace(/<\?!?=?\s*([\s\S]*?)\s*\?>/g, (_, x) => { const v = vm.runInNewContext('with(T){' + x + '}', { T: tpl, ScriptApp: ctx.ScriptApp }); return typeof v === 'string' ? v.replace(/"/g, '&quot;') : v; })); } }; return tpl; } },
    ContentService: { createTextOutput: (x) => ({ text: x, setMimeType() { return this; } }), MimeType: {} }, Maps: {}, DriveApp: {}, UrlFetchApp: { fetch: () => { throw new Error('net'); } } });
  for (const f of ['Config.js', ...js.filter((x) => x !== 'Config.js')]) vm.runInContext(read(f), ctx, { filename: f });
  ctx.ssId = 'X'; ctx.getProductData_ = () => []; ctx.getCompetitorItems_ = () => []; return { ctx, tabs, ops, cache, tplVars, api: (k, n, ...a) => ctx.webApi(k, n, a) };
}
t('หน้าเว็บสาธารณะเรียกได้เฉพาะฟังก์ชันที่ตรวจสิทธิ์เอง หรือกดรันโดยไม่คืนข้อมูล', () => {
  const pub = js.flatMap((f) => [...read(f).matchAll(/^(?:async )?function\s+([\w$]*[A-Za-z0-9])\s*\(/gm)].map((m) => f + ':' + m[1])).filter((x) => !x.startsWith('Ops.js:')).sort();
  assert.deepEqual(pub, ['AdminApproval.js:approveFromWeb', 'AdminApproval.js:getPendingList', 'StorePicker.js:pickerGetNearby', 'StorePicker.js:pickerGetPlan', 'StorePicker.js:pickerSearch', 'WebAccess.js:submitCheckin', 'WebAccess.js:webApi', 'code.js:doGet', 'code.js:doPost']);
  const legacy = fs.readFileSync(path.join(root, 'bot-line', 'tnklegacy.gs'), 'utf8'); assert.deepEqual([...legacy.matchAll(/^function\s+([\w$]*[A-Za-z0-9])\s*\(/gm)].map((m) => m[1]), []);
});
t('ไม่มีสิทธิ์: ทุกคำสั่งถูกปฏิเสธ ไม่เขียนอะไร', () => {
  const h = boot(), was = JSON.stringify(h.tabs), names = Object.keys(vm.runInContext('WEB_API_', h.ctx));
  for (const k of ['', null, undefined, 'x', 'h', OLD, CK, GONE, ADM, 'zzzzzzzz-1111-4111-8111-zzzzzzzzzzzz']) for (const n of names) assert.throws(() => h.api(k, n, 'T-B'), /ลิงก์นี้หมดอายุ/);
  assert.equal(JSON.stringify(h.tabs), was);
});
t('คำสั่งนอกรายการเรียกไม่ได้', () => { const h = boot(); for (const n of ['constructor', 'toString', '__proto__', 'sendPushMessage_', 'userClick', '']) assert.throws(() => h.api(A, n), /ไม่พบคำสั่ง/); });
t('ทุกคำสั่งที่หน้าเว็บใช้ มีในรายการ และปลายทางมีจริง', () => {
  const h = boot(), api = vm.runInContext('WEB_API_', h.ctx), used = new Set();
  for (const p of pages) { const s = read(p); assert.ok(!/google\.script\.run/.test(s) || ['test01.html', 'admin_approval.html'].includes(p), p); for (const part of s.split('serverCall()').slice(1)) { const m = Object.keys(api).filter((n) => new RegExp('\\.' + n + '\\(').test(part)); if (p !== 'Manual.html') assert.ok(m.length, p + ' เรียกคำสั่งที่ไม่มีในรายการ'); m.forEach((x) => used.add(x)); } }
  assert.deepEqual(Object.keys(api).filter((n) => !used.has(n)), []);
  for (const n of read('WebAccess.js').matchAll(/(?<![\w.])([a-z]\w*_)\(/g)) assert.equal(typeof h.ctx[n[1]], 'function', n[1]);
  for (const n of read('Ops.js').matchAll(/ops\w+_\((?:e, )?(\w+_)\)/g)) assert.equal(typeof h.ctx[n[1]], 'function', n[1]);
});
t('เช็คอินของคนอื่น: ดูและแก้ไม่ได้ · ของตัวเองได้ และตัวตนมาจากแถวเดิม', () => {
  const h = boot(); assert.throws(() => h.api(A, 'getCheckinDataForEdit', 'T-B'), /คนอื่น/); assert.throws(() => h.api(A, 'updateEditedCheckin', { transId: 'T-B', remark: 'x' }), /คนอื่น/); assert.throws(() => h.api(A, 'updateEditedCheckin', {}), /ไม่พบ/);
  assert.equal(h.tabs.DataCheckin[2][6], ''); assert.equal(h.api(A, 'getCheckinDataForEdit', 'T-A').checkin.payer, 'P1');
  let got; h.ctx.updateEditedCheckin_ = (f) => { got = f; return [true]; }; h.api(A, 'updateEditedCheckin', { transId: 'T-A', scode: 'B1', sname: 'ปลอม', payer: 'Z' }); assert.deepEqual([got.scode, got.sname, got.payer], ['A1', 'ชื่อA1', 'P1']);
});
t('แผนงาน/เส้นทาง: รหัสที่หน้าเว็บส่งมาไม่มีผล · ลบหรือแก้ของคนอื่นไม่ได้', () => {
  const h = boot(); assert.throws(() => h.api(A, 'deletePlannerEvent', 'E-B'), /คนอื่น/); assert.throws(() => h.api(A, 'updateRouteGroup', 'R-B', 'x', [], 'B1'), /คนอื่น/); assert.equal(h.tabs.SalesPlanner.length, 3); assert.equal(h.tabs.RouteGroups[2][5], 'ON');
  h.api(A, 'saveToPlanner', { salesCode: 'B1', date: '2026-12-29', routeId: 'R-A' }); assert.equal(h.tabs.SalesPlanner.at(-1)[1], 'A1'); h.api(A, 'saveRouteGroup', 'ใหม่', [{ code: '9', name: 'z' }], 'B1'); assert.equal(h.tabs.RouteGroups.at(-1)[3], 'A1');
  assert.deepEqual(Array.from(h.api(A, 'getMyRoutes', 'B1'), (x) => x.id).filter((x) => x === 'R-B'), []); h.api(A, 'deletePlannerEvent', 'E-A'); assert.ok(!h.tabs.SalesPlanner.some((r) => r[0] === 'E-A')); h.api(A, 'updateRouteGroup', 'R-A', 'x', [], 'zz'); assert.equal(h.tabs.RouteGroups[1][5], 'OFF');
});
t('ดูแผนลูกทีมและโคลน เฉพาะ RSM', () => { const h = boot(); assert.throws(() => h.api(A, 'getTargetSalesMonthPlans', 'B1', 2026, 12), /RSM/); assert.throws(() => h.api(A, 'clonePlansToRSM', 'R1', []), /RSM/); assert.equal(h.api(A, 'getRSMInitialData', 'R1').isRSM, false);
  assert.equal(h.api(R, 'getRSMInitialData', '').isRSM, true); h.api(R, 'clonePlansToRSM', 'B1', [{ dateStr: '2026-12-30', routeId: 'R-B' }]); assert.equal(h.tabs.SalesPlanner.at(-1)[1], 'R1'); });
t('บันทึกเช็คอิน: ใช้ตัวตนจากลิงก์ · ไม่มีลิงก์บันทึกไม่ได้', () => { const h = boot(); let got; h.ctx.userClick_ = (d) => { got = d; return [true]; }; for (const k of ['', 'x', null]) assert.throws(() => h.ctx.submitCheckin(k, { code: 'UB' })); assert.equal(got, undefined); h.ctx.submitCheckin(CK, { code: 'UB', scode: 'B1', sname: 'x', payer: 'P9' }); assert.deepEqual([got.code, got.scode, got.payer], ['UA', 'A1', 'P9']); });
t('เปิดหน้า: ไม่มีลิงก์หรือใช้ uid แบบเดิม = หน้าแจ้งให้ขอลิงก์ · มีลิงก์ = หน้าจริงพร้อม serverCall และสคริปต์ถูกไวยากรณ์', () => {
  const h = boot(), defs = vm.runInContext('WEB_PAGES_', h.ctx);
  for (const key of [...Object.keys(defs), 'Fetch', 'sales', 'gt', 'stock', 'itinerary', 'ยอดขาย', 'Blitz']) {
    for (const p of [{ page: key }, { page: key, uid: 'UA', transid: 'T-A' }, { page: key, t: CK }]) { const x = h.ctx.doGet({ parameter: p }).html; assert.ok(x.includes('กรุณาขอลิงก์จากบอท') && !x.includes('serverCall'), key); }
    const x = h.ctx.doGet({ parameter: { page: key, t: /^(dashboard_gt|gt)$/.test(key) ? R : A, transid: 'T-A' } }).html; if (/^(dashboard_gt|gt)$/.test(key)) assert.ok(h.ctx.doGet({ parameter: { page: key, t: A } }).html.includes('ผู้ดูแลระบบ')); assert.ok(x.includes('window.serverCall') && (x.includes(A) || x.includes(R)), key); assert.ok(x.indexOf('window.serverCall') < x.indexOf('serverCall()\n') || !x.includes('serverCall()\n'));
    for (const m of x.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)) try { new vm.Script(m[1]); } catch (e) { throw new Error(key + ': ' + e.message); }
  }
  assert.ok(h.ctx.doGet({ parameter: { page: 'edit', t: A, transid: 'T-B' } }).html.includes('เปิดรายการนี้ไม่ได้')); assert.ok(!h.ctx.doGet({ parameter: { page: 'edit', t: A, transid: '<img>' } }).html.includes('<img>'));
  h.ctx.doGet({ parameter: { page: 'route', t: A, uid: 'UB' } }); assert.equal(h.tplVars.route_planner.salesCode, 'A1');
});
t('ลิงก์จากบอท: แชทส่วนตัวมีสิทธิ์ · กลุ่มไม่มี · คนเดิมใช้ตัวเดิมซ้ำ และเปิดได้จริง', () => { const h = boot(); assert.equal(h.ctx.tnkPageUrl_('page=route'), 'X?page=route'.replace('X', h.ctx.tnkWebAppUrl_())); h.ctx.TNK_LINK_USER_ = { uid: 'UB', code: 'B1', name: 'b' }; const u = h.ctx.tnkPageUrl_('page=route'), n = h.tabs.OneTimeSevice.length; assert.equal(h.ctx.tnkPageUrl_('page=route'), u); assert.equal(h.tabs.OneTimeSevice.length, n); assert.equal(h.ctx.webUserByToken_(/&t=(.+)$/.exec(u)[1]).code, 'B1'); });
t('หน้ารวม: คนทั่วไปไม่เห็นเมนู Admin · มีรายงานที่เคยเปิดด้วยลิงก์ตรง', () => { const h = boot(), l = Array.from(h.api(A, 'getPortalMenuList'), (m) => m.pageParam); assert.deepEqual(l, ['route', 'stock_coverage']); assert.ok(Array.from(h.api(R, 'getPortalMenuList'), (m) => m.pageParam).includes('dashboard_gt')); });
t('งานส่งข้อความ/อีเมล: หน้าเว็บเรียกไม่ทำงาน · trigger จริงทำงาน · งานกดรันไม่คืนข้อมูล', () => {
  const h = boot(); let n = 0; for (const f of ['triggerPushSalesReportToGroup', 'triggerPushWeeklyToGroup', 'triggerPushWeekly2ToGroup', 'triggerPushBlitzReportToGroup', 'sendMonthlyCompetitorReport', 'sendActualByCat', 'updateDataInOut']) { h.ctx[f + '_'] = () => { n++; }; h.ctx[f](); h.ctx[f]({ triggerUid: '1' }); h.ctx[f]({}); assert.equal(n, 0, f); h.ctx[f]({ triggerUid: 777 }); assert.equal(n, 1, f); n = 0; }
  h.ctx.tnkListProps_ = () => 'ลับ'; assert.equal(h.ctx.tnkListProps(), undefined); h.ctx.syncBridgeDataToSheets_ = () => { throw new Error('ยอด 123'); }; assert.throws(() => h.ctx.syncBridgeDataToSheets(), /Execution log/);
});
console.log(pass + ' passed');
