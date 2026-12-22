// รัน: node .dev/test-admin-home.js
// กราฟ/อันดับ/สถานะค้างบนหน้า Home (backend/69_admin_home.gs · 22 ธ.ค. 2026)
//
// ★ ดึงฟังก์ชันจริงจากไฟล์จริงมาใช้ (`_money` `_dOnly` `_soStatusOf` ฯลฯ) ไม่เขียนเลียนแบบไว้ในเทสต์ —
//   เทสต์ที่มีสำเนาของตัวเองจะเขียวต่อไปทั้งที่ของจริงเปลี่ยนนิยามไปแล้ว (บทเรียนจาก test-owner-tenant.js)
// ★ จุดที่เทสต์นี้กัน:
//   1) วันที่ 29-31 เทียบกับเดือนก่อนที่สั้นกว่า (ก.พ.) ต้องไม่ล้นเดือน · มกราคมต้องย้อนไปธันวาคมปีก่อน
//   2) "ช่วงเดียวกันของเดือนก่อน" = วันที่ 1..วันนี้ เท่านั้น — เทียบทั้งเดือนก่อนกับเดือนนี้ที่ยังไม่จบ ป้ายจะแดงตลอดกาล
//   3) ยอดรวมของพนักงานทุกคน = ยอดรวมของเดือน (ตัวเลขบนการ์ดรายคนกับกราฟต้องไม่ขัดกัน)
//   4) ใบลดหนี้ลดยอด · ของแถมไม่โผล่ในอันดับสินค้า · เดือนก่อนเป็นศูนย์ = ป้ายเป็น null ไม่ใช่ +∞%
//   5) โดนัทพังต้องไม่ล้มกราฟ · แคชแยกตามสมุด (ตัวแทนคนละราย ห้ามเห็นของกัน)
const fs = require('fs'), path = require('path'), vm = require('vm');
const B = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');

let pass = 0, fail = 0;
const eq = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS ' : 'FAIL ') + label);
  if (!ok) console.log('   expected ' + JSON.stringify(expected) + '\n   actual   ' + JSON.stringify(actual));
  ok ? pass++ : fail++;
};
const ok = (label, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + label + (cond ? '' : '  ' + (extra || ''))); cond ? pass++ : fail++; };

// ดึงฟังก์ชัน/ตัวแปรระดับบนสุดจากไฟล์จริง (ตัดด้วย regex จาก "function name(" จนถึง "}" ที่ขึ้นต้นบรรทัด)
const grab = (file, name) => {
  const src = B(file);
  const m = src.match(new RegExp('^function ' + name + '\\([\\s\\S]*?^\\}', 'm'));
  if (!m) throw new Error('หา ' + name + ' ใน ' + file + ' ไม่เจอ');
  return m[0];
};
const grabVar = (file, name) => {
  const m = B(file).match(new RegExp('^var ' + name + ' = \\{[\\s\\S]*?^\\};', 'm'));
  if (!m) throw new Error('หา var ' + name + ' ใน ' + file + ' ไม่เจอ');
  return m[0];
};

const cacheStore = {};
let lockOk = true, invalidations = 0;
const HEAD = ['record_id', 'scope_key', 'updated_ms', 'updated_at', 'as_of', 'payload'];
let grid = [HEAD.slice()];
const textCols = {};   // คอลัมน์ (เลข 0..) ที่ตั้ง number format เป็น '@' แล้ว
const asCell = (v, ci) => {
  // ★ Sheets จริง: "2026-12-22" ในคอลัมน์ที่ไม่ใช่ข้อความ → กลายเป็นวันที่ · อ่านกลับได้ Date ไม่ใช่สตริง (เทสต์เดิมใช้ชีตจำลองที่ไม่แปลง จึงไม่เคยเห็นบั๊กนี้)
  const m = typeof v === 'string' && !textCols[ci] && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return v;
  const dt = vm.runInContext('new Date(' + (+m[1]) + ',' + (+m[2] - 1) + ',' + (+m[3]) + ')', ctx); dt.__sheet = true; return dt;
};
const gridObjects = () => grid.slice(1).map(r => { const o = {}; HEAD.forEach((h, i) => { o[h] = asCell(r[i], i); }); return o; });
const fakeSheet = {
  getLastColumn: () => HEAD.length, getLastRow: () => grid.length, getMaxRows: () => 1000, insertRowsAfter() {},
  getRange: (r, c, nr, nc) => ({
    getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push((grid[r - 1 + i] || [])[c - 1 + j] === undefined ? '' : grid[r - 1 + i][c - 1 + j]); out.push(row); } return out; },
    setValues: v => { v.forEach((row, i) => { while (grid.length < r + i) grid.push(HEAD.map(() => '')); row.forEach((x, j) => { grid[r - 1 + i][c - 1 + j] = x; }); }); },
    // Sheets จริง: แถวท้ายที่ว่างหมดไม่นับใน getLastRow/getDataRange → sheetObjectsOf ไม่เห็น (ต้องเลียนแบบ ไม่งั้นเทสต์เห็นแถวผี)
    setNumberFormat: f => { if (f === '@') for (let j = 0; j < nc; j++) textCols[c - 1 + j] = true; },
    clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = '';
      while (grid.length > 1 && grid[grid.length - 1].every(x => x === '')) grid.pop(); }
  })
};
let factsCalls = 0, factsResult = null, pendingBoom = false, permErr = null, sheets = {};
const ctx = {
  console, JSON, String, Number, Object, Array, Date, isNaN, isFinite, parseInt, parseFloat, Math,
  Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
  Utilities: { formatDate: (d, tz, fmt) => {
    if (fmt === 'H') return String(ctx.__hour);
    if (d && d.__sheet) return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return ctx.__today; } },
  CacheService: { getScriptCache: () => ({
    get: k => (k in cacheStore ? cacheStore[k] : null), put: (k, v) => { cacheStore[k] = v; }, remove: k => { delete cacheStore[k]; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => lockOk, releaseLock: () => {} }) },
  nowStr: () => ctx.__nowStr,
  _ensureHouseTenant: () => 'TNKI',
  safeDateStr: v => (v && v.__sheet ? v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0') + ' 00:00:00' : String(v || '')),
  centralEnsureColumns: () => {}, centralInvalidate: () => { invalidations++; },
  centralSheet: () => fakeSheet,
  sheetObjectsOf: () => gridObjects(),
  Logger: { log: () => {} },
  isFlagOn: v => String(v).toUpperCase() === 'TRUE' || v === true,
  _requirePermission: () => permErr,
  _effectiveTenantId: (s, p) => (p && p.tenantId) || (s && s.tenant_id && s.tenant_id !== 'TNKI' ? s.tenant_id : null),
  _salesTenantId: (s, p) => (p && p.tenantId) || (s && s.tenant_id && s.tenant_id !== 'TNKI' ? s.tenant_id : 'TNKI'),
  _normBook: t => (t === 'HOUSE' || t === 'TNKI') ? '' : t,
  salesFactRows: () => { factsCalls++; return factsResult; },
  centralObjects: n => (n === 'home_summary' ? gridObjects() : (sheets[n] || [])),
  tenantObjects: (t, n) => { if (pendingBoom && n === 'sales_orders') throw new Error('boom'); return (sheets[t + ':' + n] || []); },
  orderExVat: o => Number(o.exv) || 0
};
vm.createContext(ctx);
// ของจริงจากไฟล์จริง
vm.runInContext(grab('20_purchasing_master.gs', '_money'), ctx);
vm.runInContext(B('17_pricing.gs').match(/^function _dOnly\([\s\S]*?^\}/m)[0], ctx);
vm.runInContext(grabVar('34_sales_status.gs', 'SO_STATUS_LABELS'), ctx);
vm.runInContext('var SO_PENDING = "pending_delivery";', ctx);          // ค่าตกกลับของ _soStatusOf เมื่อสถานะไม่รู้จัก
vm.runInContext(grab('34_sales_status.gs', '_soStatusOf'), ctx);
vm.runInContext(B('69_admin_home.gs'), ctx);
const run = (code) => vm.runInContext(code, ctx);

// ───────────── 1) ช่วงวันที่ ─────────────
const R = d => run('_ahRanges("' + d + '")');
let r = R('2026-12-22');
eq('กลางเดือน: เดือนนี้/เดือนก่อน/วันเทียบ', [r.thisYm, r.lastYm, r.thisDays, r.lastDays, r.compareDay, r.compareTo, r.lastFrom, r.lastTo],
  ['2026-12', '2026-11', 31, 30, 22, '2026-11-22', '2026-11-01', '2026-11-30']);
r = R('2026-01-05');
eq('มกราคมย้อนไปธันวาคมปีก่อน', [r.lastYm, r.lastDays, r.compareTo], ['2025-12', 31, '2025-12-05']);
r = R('2026-03-31');
eq('31 มี.ค. เทียบ ก.พ. (28 วัน) ต้องหยุดที่ 28 ไม่ล้นไป มี.ค.', [r.lastYm, r.lastDays, r.compareDay, r.compareTo], ['2026-02', 28, 28, '2026-02-28']);
r = R('2028-03-30');
eq('ปีอธิกสุรทิน: ก.พ. 2028 มี 29 วัน', [r.lastDays, r.compareDay, r.compareTo], [29, 29, '2028-02-29']);
r = R('2026-12-01');
eq('วันที่ 1 เทียบเฉพาะวันที่ 1', [r.compareDay, r.compareTo], [1, '2026-11-01']);

// ───────────── 2) จาก facts ─────────────
const Rg = R('2026-12-22');
const F = (docDate, netEx, o) => Object.assign({ docNo: 'T' + docDate + netEx, docDate, kind: 'ขาย', netEx, isFree: false,
  saleBy: 'U1', saleByName: 'สมชาย', productId: '10', productCode: '10185', productName: 'ยาจุด A', groupId: '1',
  customerId: '7', customerName: 'ร้านเอ' }, o || {});
const groups = { '1': 'ยาจุดกันยุง', '2': 'กาว' };
const facts = [
  F('2026-12-01', 1000), F('2026-12-01', 500, { saleBy: 'U2', saleByName: 'สมหญิง', productId: '20', productCode: '10503', productName: 'กาว B', groupId: '2', customerId: '8', customerName: 'ร้านบี' }),
  F('2026-12-22', 250),
  F('2026-12-10', -200, { kind: 'ลดหนี้' }),                                // ใบลดหนี้ ติดลบ
  F('2026-12-15', 0, { isFree: true, productId: '30', productCode: 'FREE', productName: 'ของแถม' }),
  F('2026-11-05', 400, { saleBy: 'U1' }), F('2026-11-22', 100), F('2026-11-23', 9000), F('2026-11-30', 7000),   // 23, 30 พ.ย. เกินช่วงเทียบ
  F('2026-10-30', 99999), F('2027-01-02', 88888)                             // นอกสองเดือน → ต้องไม่นับ
];
let g = run('_ahFromFacts(' + JSON.stringify(facts) + ', _ahRanges("2026-12-22"), ' + JSON.stringify(groups) + ')');
eq('ยอดเดือนนี้ = ขาย − ลดหนี้', g.month.total, 1000 + 500 + 250 - 200);
eq('เทียบช่วงเดียวกันเดือนก่อนนับเฉพาะวันที่ 1..22 (ไม่รวม 23 และ 30 พ.ย.)', g.month.prevSame, 500);
eq('ยอดทั้งเดือนก่อนรวมทุกวัน (ไว้เทียบทั้งเดือน)', g.month.prevAll, 400 + 100 + 9000 + 7000);
eq('ป้ายเทียบ % = (1550-500)/500', g.month.pct, 210);
eq('รายวันเดือนนี้: วันที่ 1 / 10 / 22', [g.daily.thisMonth[0], g.daily.thisMonth[9], g.daily.thisMonth[21], g.daily.thisMonth.length], [1500, -200, 250, 31]);
eq('รายวันเดือนก่อน: ครบ 30 ช่อง และ 23 พ.ย. ยังอยู่ในกราฟ', [g.daily.lastMonth.length, g.daily.lastMonth[22], g.daily.lastMonth[29]], [30, 9000, 7000]);
eq('นอกสองเดือนไม่นับ', g.daily.thisMonth.reduce((a, b) => a + b, 0), 1550);
const staffSum = g.ranks.staff.rows.reduce((s, x) => s + x.revenue, 0);
eq('ผลรวมรายพนักงาน = ยอดรวมเดือน (การ์ดรายคนไม่ขัดกับกราฟ)', staffSum, g.month.total);
eq('พนักงานเรียงตามยอด + มีทุกคน', g.ranks.staff.rows.map(x => x.label), ['สมชาย', 'สมหญิง']);
eq('พนักงาน: ยอดช่วงเดียวกันเดือนก่อนต่อคน', g.ranks.staff.rows.map(x => x.prevRevenue), [500, 0]);
eq('พนักงานที่เดือนก่อนไม่มียอด → ป้าย null ไม่ใช่ +∞% (สมชาย (1050-500)/500 = 110%)', g.ranks.staff.rows.map(x => x.pct), [110, null]);
ok('ของแถมไม่ขึ้นอันดับสินค้า', !g.ranks.product.rows.some(x => x.productCode === 'FREE'));
eq('อันดับสินค้าเรียงตามยอดสุทธิหลังลดหนี้', g.ranks.product.rows.map(x => [x.productCode, x.revenue]), [['10185', 1050], ['10503', 500]]);
eq('ชื่อกลุ่มสินค้าแปลงจากรหัส', g.ranks.group.rows.map(x => x.label), ['ยาจุดกันยุง', 'กาว']);
eq('อันดับร้านค้า', g.ranks.customer.rows.map(x => [x.label, x.revenue]), [['ร้านเอ', 1050], ['ร้านบี', 500]]);
eq('ยอดรวมของอันดับ (ไว้ทำสัดส่วน)', g.ranks.product.total, 1550);

// เดือนก่อนว่างเปล่า → ป้ายเป็น null
g = run('_ahFromFacts(' + JSON.stringify([F('2026-12-03', 700)]) + ', _ahRanges("2026-12-22"), {})');
eq('เดือนก่อนไม่มียอดเลย → pct เป็น null', [g.month.total, g.month.prevSame, g.month.pct], [700, 0, null]);
eq('กราฟเดือนก่อนยังมา (เป็นศูนย์ทั้งเดือน)', g.daily.lastMonth.every(v => v === 0), true);

// ตัดอันดับที่ 8 แถว แต่พนักงานไม่ตัด
const many = [];
for (let i = 1; i <= 12; i++) many.push(F('2026-12-02', 100 + i, { productId: 'P' + i, productCode: 'C' + i, productName: 'สินค้า' + i, saleBy: 'S' + i, saleByName: 'คน' + i }));
g = run('_ahFromFacts(' + JSON.stringify(many) + ', _ahRanges("2026-12-22"), {})');
eq('อันดับสินค้าตัดที่ 8 แถว แต่รู้ว่ามี 12', [g.ranks.product.rows.length, g.ranks.product.count], [8, 12]);
eq('พนักงานส่งครบทุกคน (ใช้ติดป้ายบนการ์ดรายคน)', g.ranks.staff.rows.length, 12);
eq('ยอดรวมอันดับนับครบทั้ง 12 ไม่ใช่แค่ 8 แถวที่โชว์', g.ranks.product.total, many.reduce((s, f) => s + f.netEx, 0));
g = run('_ahFromFacts([], _ahRanges("2026-12-22"), {})');
eq('ไม่มี facts เลย: ไม่ล้ม ทุกอย่างเป็นศูนย์', [g.month.total, g.ranks.staff.rows.length, g.daily.thisMonth.length], [0, 0, 31]);

// ───────────── 3) โดนัทใบสั่งขายค้าง ─────────────
const orders = [
  { status: 'confirmed', exv: 100 }, { status: 'pending_delivery', exv: 50 },   // ชื่อเก่า → รวมกับรออนุมัติ
  { status: 'accepted', exv: 200 }, { status: 'ready_to_ship', exv: 300 }, { status: 'delivering', exv: 400 }, { status: 'delivering', exv: 1 },
  { status: 'draft', exv: 9999 }, { status: 'completed', exv: 9999 }, { status: 'cancelled', exv: 9999 }, { status: 'rejected', exv: 9999 }
];
let p = run('_ahPending(' + JSON.stringify(orders) + ')');
eq('นับเฉพาะสี่สถานะที่ศูนย์ต้องทำต่อ', p.rows.map(x => [x.status, x.count, x.value]),
  [['confirmed', 2, 150], ['accepted', 1, 200], ['ready_to_ship', 1, 300], ['delivering', 2, 401]]);
eq('ยอดรวมค้าง', [p.total, p.value], [6, 1051]);
eq('ป้ายสถานะมาจากตารางเดียวกับหน้าบิลขาย', p.rows[0].label, ctx.SO_STATUS_LABELS.confirmed);
p = run('_ahPending([])');
eq('ไม่มีใบค้าง: ยังมีครบสี่แถว (โดนัทวาดสถานะว่างได้)', [p.rows.length, p.total], [4, 0]);

// ───────────── 4) รวมทุกตัวแทนจาก sales_daily ─────────────
const sd = [
  { tenant_id: 'BDC', sale_date: '2026-12-01', revenue: 107, revenue_ex_vat: 100 },
  { tenant_id: 'BDC', sale_date: '2026-12-22', revenue: 214, revenue_ex_vat: 200 },
  { tenant_id: 'LIM', sale_date: '2026-12-22', revenue: 321 },                     // แถวเก่าไม่มี revenue_ex_vat → ใช้ revenue
  { tenant_id: 'BDC', sale_date: '2026-11-10', revenue: 0, revenue_ex_vat: 40 },
  { tenant_id: 'BDC', sale_date: '2026-11-28', revenue: 0, revenue_ex_vat: 5000 }   // เกินวันเทียบ (22)
];
const ten = [{ tenant_id: 'BDC', name: 'บีดีซี' }, { tenant_id: 'LIM', name: 'ลิม' }];
let a = run('_ahAllTenants(' + JSON.stringify(sd) + ',' + JSON.stringify(ten) + ', _ahRanges("2026-12-22"))');
eq('ยอดรวมทุกตัวแทน ใช้ก่อนภาษี และแถวเก่าตกไปใช้ revenue', a.month.total, 100 + 200 + 321);
eq('ช่วงเดียวกันเดือนก่อน', a.month.prevSame, 40);
eq('ติดป้ายว่าเป็นยอดใบสั่งขาย (คนละนิยามกับยอดตามใบกำกับ)', a.basis, 'order');
eq('อันดับตัวแทน', a.tenants.rows.map(x => [x.tenantId, x.revenue]), [['LIM', 321], ['BDC', 300]]);
eq('ชื่ออันดับ = รหัส · ชื่อ', a.tenants.rows[0].label, 'LIM · ลิม');

// ───────────── 5) action ทั้งก้อน + ตารางสรุป ─────────────
const FACT_OK = { success: true, facts: facts, mismatches: [], truncated: false };
const OWNER = { role_code: 'super_admin', tenant_id: 'TNKI' }, BDC = { role_code: 'tenant_admin', tenant_id: 'BDC' };
const rowsOf = () => gridObjects();
const setup = () => {
  Object.keys(cacheStore).forEach(k => delete cacheStore[k]);
  factsCalls = 0; factsResult = FACT_OK; pendingBoom = false; permErr = null; lockOk = true; invalidations = 0;
  ctx.__today = '2026-12-22'; ctx.__hour = 10; ctx.__nowStr = '2026-12-22 10:00:00';
  grid = [HEAD.slice()]; Object.keys(textCols).forEach(k => delete textCols[k]);
  sheets = { 'BDC:sales_orders': orders, 'LIM:sales_orders': [], 'TNKI:sales_orders': [], sales_daily: sd,
    tenants: [{ tenant_id: 'TNKI', name: 'บริษัท', is_active: 'TRUE', is_house: 'TRUE' }, { tenant_id: 'BDC', name: 'บีดีซี', is_active: 'TRUE' },
      { tenant_id: 'LIM', name: 'ลิม', is_active: 'TRUE' }, { tenant_id: 'OLD', name: 'เลิกแล้ว', is_active: 'FALSE' }],
    product_groups: [{ record_id: 1, name: 'ยาจุดกันยุง' }, { record_id: 2, name: 'กาว' }] };
};

setup();
let out = ctx.getAdminHomeInsights(BDC, {});
ok('ตัวแทน: สำเร็จ ขอบเขต tenant ไม่มี allTenants', out.success && out.scope === 'tenant' && !out.allTenants, JSON.stringify(out).slice(0, 200));
eq('ตัวแทน: ฐานเป็นใบกำกับ + สมุดคือ BDC', [out.basis, out.tenantId], ['invoice', 'BDC']);
eq('ตัวแทน: ครั้งแรกไม่มีสรุป → คิดสดครั้งเดียว', [factsCalls, out.fromSummary], [1, false]);
eq('ตัวแทน: โดนัทมาจากสมุดตัวแทน', out.pending.total, 6);
ok('คิดสดแล้วเขียนลงตารางสรุป 1 แถว (คีย์ T:BDC) และล้างแคชตารางให้', rowsOf().length === 1 && rowsOf()[0].scope_key === 'T:BDC' && invalidations === 1);
eq('แถวที่เขียนพก as_of กับเวลาไว้ให้ตรวจความสด', [rowsOf()[0].as_of, rowsOf()[0].updated_at], ['2026-12-22', '2026-12-22 10:00:00']);
out = ctx.getAdminHomeInsights(BDC, {});
ok('★ เรียกซ้ำ = อ่านจากตารางสรุป ไม่แตะชีตตัวแทน/ใบกำกับอีก', out.fromSummary === true && factsCalls === 1, JSON.stringify([out.fromSummary, factsCalls]));
eq('ของที่อ่านจากสรุปเหมือนของที่คิดสดทุกตัวเลข', [out.month.total, out.daily.thisMonth.length, out.ranks.staff.rows.length], [1550, 31, 2]);
out = ctx.getAdminHomeInsights(BDC, { refresh: true });
ok('refresh:true ข้ามสรุป คิดสด และเขียนทับแถวเดิม (ไม่งอกแถวที่สอง)', out.fromSummary === false && factsCalls === 2 && rowsOf().length === 1);

// ★ บั๊กที่เจอจริง 22 ธ.ค. 2026: Sheets แปลง as_of เป็นวันที่ → เดิมไม่มีวันถูกใช้ (เทสต์ชีตจำลองเดิมไม่แปลง จึงไม่เคยเห็น)
setup(); ctx.getAdminHomeInsights(BDC, {});
ok('ตารางสรุปตั้งคอลัมน์เป็นข้อความ (ไม่ให้ Sheets แปลง as_of เป็นวันที่)', [1, 3, 4, 5].every(ci => textCols[ci] === true), JSON.stringify(textCols));
ok('as_of ที่อ่านกลับเป็นสตริง ไม่ใช่ Date', typeof rowsOf()[0].as_of === 'string' && rowsOf()[0].as_of === '2026-12-22');
setup(); ctx.getAdminHomeInsights(BDC, {}); Object.keys(textCols).forEach(k => delete textCols[k]);   // เลียนแถวที่เขียนไว้ "ก่อนแก้" (คอลัมน์ไม่ได้เป็นข้อความ)
ok('★ แถวเก่าที่ as_of ถูกแปลงเป็น Date แล้ว ยังใช้เป็นสรุปของวันนี้ได้', typeof rowsOf()[0].as_of === 'object' && ctx.getAdminHomeInsights(BDC, {}).fromSummary === true && factsCalls === 1);
setup(); ctx.refreshHomeSummary({}); Object.keys(textCols).forEach(k => delete textCols[k]);
ctx.refreshHomeSummary({});
ok('trigger รันซ้ำบนแถวเก่าที่เป็น Date: as_of ไม่เพี้ยน (ไม่กลายเป็นสตริง "Tue Dec 22…")', rowsOf().every(r => /^2026-12-22$/.test(r.as_of === undefined ? '' : (typeof r.as_of === 'string' ? r.as_of : ctx._dOnly(r.as_of)))) && rowsOf().length === 3);

// ★ แถวเก่าที่ผ่านแคชตาราง (JSON) → as_of เป็นสตริง ISO แบบ UTC "2026-12-21T17:00:00.000Z" ของเที่ยงคืนวันที่ 22 เวลาไทย
{
  const origFmt = ctx.Utilities.formatDate;
  ctx.Utilities.formatDate = (d, tz, fmt) => (fmt === 'yyyy-MM-dd' && d && d.getTime ? new Date(d.getTime() + 7 * 3600e3).toISOString().substr(0, 10) : origFmt(d, tz, fmt));
  setup(); const realToday = new Date(Date.now() + 7 * 3600e3).toISOString().substr(0, 10);
  ctx.getAdminHomeInsights(BDC, {});
  grid[1][4] = new Date(realToday + 'T00:00:00+07:00').toISOString(); Object.keys(textCols).forEach(k => delete textCols[k]);
  ok('★ as_of เป็น ISO แบบ UTC (ผ่านแคชตาราง) ต้องอ่านเป็นวันที่ไทยของวันนั้น ไม่ใช่เมื่อวาน', ctx._ahDay(grid[1][4]) === realToday && ctx.getAdminHomeInsights(BDC, {}).fromSummary === true, ctx._ahDay(grid[1][4]) + ' vs ' + realToday);
  ctx.Utilities.formatDate = origFmt;
}

// ความสดของสรุป
setup(); ctx.getAdminHomeInsights(BDC, {});
const realNow = Date.now; Date.now = () => realNow() + 31 * 60 * 1000;
out = ctx.getAdminHomeInsights(BDC, {});
Date.now = realNow;
ok('สรุปเก่าเกิน 30 นาที (trigger ตาย) → คิดสดให้ ไม่ใช้ของเก่า', out.fromSummary === false && factsCalls === 2);
setup(); ctx.getAdminHomeInsights(BDC, {}); ctx.__today = '2026-12-23';
out = ctx.getAdminHomeInsights(BDC, {});
ok('★ ข้ามวัน = สรุปของเมื่อวานไม่ถูกใช้ (as_of ไม่ตรง)', out.fromSummary === false && factsCalls === 2);
setup(); ctx.getAdminHomeInsights(BDC, {}); const old1 = rowsOf()[0].updated_ms;
Date.now = () => realNow() + 5 * 60 * 1000; out = ctx.getAdminHomeInsights(BDC, {}); Date.now = realNow;
ok('สรุปอายุ 5 นาที ยังใช้ได้', out.fromSummary === true && factsCalls === 1);

// ขอบเขตไม่รั่ว
setup();
const ownerOut = ctx.getAdminHomeInsights(OWNER, {});
ok('ฝั่งบริษัท: allTenants จาก sales_daily', ownerOut.scope === 'owner' && ownerOut.allTenants && ownerOut.allTenants.basis === 'order', JSON.stringify(ownerOut).slice(0, 160));
eq('ฝั่งบริษัท: สมุดที่ทำงานคือสมุดขายตรง', ownerOut.tenantId, 'TNKI');
const bdcOut = ctx.getAdminHomeInsights(BDC, {});
ok('★ ตัวแทนไม่ได้ก้อนของบริษัท (คีย์ O กับ T:BDC แยกกัน)', bdcOut.fromSummary === false && bdcOut.scope === 'tenant' && !bdcOut.allTenants);
eq('ตารางมีสองแถวคนละคีย์', rowsOf().map(r => r.scope_key).sort(), ['O', 'T:BDC']);
ok('ฝั่งบริษัทสวมสิทธิ์เข้า BDC ได้ก้อนเดียวกับตัวแทน', (() => { const x = ctx.getAdminHomeInsights(OWNER, { tenantId: 'BDC' }); return x.scope === 'tenant' && x.tenantId === 'BDC' && x.fromSummary === true && !x.allTenants; })());
eq('คีย์รันไม่ซ้ำ: record_id รันเลขต่อเนื่อง', rowsOf().map(r => r.record_id), [1, 2]);

// สิทธิ์ / ล้มเหลว
setup(); permErr = { success: false, message: 'ไม่มีสิทธิ์' };
out = ctx.getAdminHomeInsights(BDC, {});
ok('ไม่มีสิทธิ์ดูรายงานขาย → ปฏิเสธก่อนอ่านชีต', out.success === false && factsCalls === 0 && rowsOf().length === 0);
ok('★ แม้มีสรุปอยู่ในตาราง คนไม่มีสิทธิ์ก็ไม่ได้ (ตรวจสิทธิ์ก่อนอ่านสรุป)', (() => { permErr = null; ctx.getAdminHomeInsights(BDC, {}); permErr = { success: false, message: 'x' }; const x = ctx.getAdminHomeInsights(BDC, {}); const c = ctx.getAdminHomeInsightsCached(BDC, {}); return x.success === false && c === null; })());
setup(); factsResult = { success: false, message: 'อ่านใบกำกับภาษีไม่สำเร็จ' };
out = ctx.getAdminHomeInsights(BDC, {});
ok('อ่านยอดขายไม่ได้ → ล้มพร้อมเหตุผล และไม่เขียนสรุป', out.success === false && rowsOf().length === 0);
setup(); pendingBoom = true;
out = ctx.getAdminHomeInsights(BDC, {});
ok('★ โดนัทพังต้องไม่ล้มกราฟ (success + pending เป็น null + มีคำเตือน)', out.success && out.pending === null && out.warnings.length === 1 && out.daily.thisMonth.length === 31);
setup(); factsResult = Object.assign({}, FACT_OK, { truncated: true });
out = ctx.getAdminHomeInsights(BDC, {});
ok('ข้อมูลเกินเพดานที่อ่านได้ → เตือนว่ายอดอาจต่ำกว่าจริง', out.success && out.warnings.some(w => /เพดาน/.test(w)));
setup(); lockOk = false;
out = ctx.getAdminHomeInsights(BDC, {});
ok('ล็อกตารางไม่ได้ = ข้ามการเขียนกลับเงียบๆ แต่คำขอยังได้คำตอบ', out.success === true && rowsOf().length === 0);

// bootstrap: อ่านสรุปอย่างเดียว ห้ามคิดสด
setup();
ok('★ bootstrap: ไม่มีสรุป → null และไม่แตะชีตตัวแทนเลย', ctx.getAdminHomeInsightsCached(BDC, {}) === null && factsCalls === 0);
ctx.getAdminHomeInsights(BDC, {});
const c1 = ctx.getAdminHomeInsightsCached(BDC, {});
ok('bootstrap: มีสรุปแล้วคืนให้ ไม่คิดสด', c1 && c1.success && c1.fromSummary === true && factsCalls === 1);
ok('bootstrap: ฝั่งตัวแทนไม่ได้ก้อนของบริษัท', ctx.getAdminHomeInsightsCached(OWNER, {}) === null);

// ───────────── 6) trigger คิดสรุปล่วงหน้า ─────────────
setup();
let rr = ctx.refreshHomeSummary({});
eq('trigger: คิดครบทุกขอบเขต (O + ตัวแทนที่ active ที่ไม่ใช่บริษัท)', [rr.done, rr.failed.length, rowsOf().map(r => r.scope_key)], [3, 0, ['O', 'T:BDC', 'T:LIM']]);
ok('trigger: ตัวแทนที่ปิดใช้งานไม่ถูกคิด ไม่มีแถว', !rowsOf().some(r => /OLD/.test(r.scope_key)));
eq('trigger: คิดจากชีตตัวแทน 3 ครั้ง (ครั้งละขอบเขต)', factsCalls, 3);
out = ctx.getAdminHomeInsights(BDC, {});
ok('★ หลัง trigger ผู้ใช้เปิดครั้งแรกก็ได้ของเร็วทันที (ไม่คิดสด)', out.fromSummary === true && factsCalls === 3);
ok('trigger: แถวของบริษัทพก allTenants', JSON.parse(rowsOf().find(r => r.scope_key === 'O').payload).allTenants.basis === 'order');

setup(); ctx.__hour = 23;
rr = ctx.refreshHomeSummary({});
ok('★ นอกเวลา 06:00-22:00 ไม่ทำงาน (ไม่เปลืองโควตาเวลารัน)', rr.skipped === true && factsCalls === 0 && rowsOf().length === 0);
rr = ctx.refreshHomeSummary({ force: true });
ok('นอกเวลาแต่สั่งบังคับ (refreshHomeSummaryNow) ทำงาน', rr.done === 3 && factsCalls === 3);
setup(); ctx.__hour = 5; ok('05:59 ยังไม่ทำ', ctx.refreshHomeSummary({}).skipped === true);
setup(); ctx.__hour = 6; ok('06:00 เริ่มทำ', ctx.refreshHomeSummary({}).done === 3);
setup(); ctx.__hour = 21; ok('21:xx ยังทำ', ctx.refreshHomeSummary({}).done === 3);
setup(); ctx.__hour = 22; ok('22:00 หยุด', ctx.refreshHomeSummary({}).skipped === true);
// trigger ส่ง event object เป็นอาร์กิวเมนต์แรกเสมอ — ต้องไม่ถูกอ่านเป็น force
setup(); ctx.__hour = 23; ok('★ event ของ trigger (มี key แปลกๆ) ไม่ใช่ force', ctx.refreshHomeSummary({ 'triggerUid': '1', 'authMode': 'FULL' }).skipped === true);

setup(); cacheStore['ahsum_busy'] = '1';
ok('มีงานสรุปรันอยู่แล้ว → ข้าม ไม่ซ้อนกัน', ctx.refreshHomeSummary({ force: true }).skipped === true && factsCalls === 0);

// ตัวแทนคนหนึ่งล้ม ต้องไม่ล้มคนอื่น และแถวเดิมของคนที่ล้มยังอยู่
setup(); ctx.refreshHomeSummary({});
const bdcBefore = rowsOf().find(r => r.scope_key === 'T:BDC').payload;
const origFacts = ctx.salesFactRows;
ctx.salesFactRows = book => { factsCalls++; if (book === 'BDC') return { success: false, message: 'ไฟล์ BDC เปิดไม่ได้' }; return factsResult; };
Date.now = () => realNow() + 60 * 1000;
rr = ctx.refreshHomeSummary({});
Date.now = realNow;
eq('ตัวแทนหนึ่งล้ม: คนอื่นยังสำเร็จ + บอกว่าใครล้ม', [rr.done, rr.failed.length, /BDC/.test(rr.failed[0])], [2, 1, true]);
eq('★ แถวเดิมของคนที่ล้มยังอยู่ (เก่าแต่ยังดีกว่าว่าง)', rowsOf().find(r => r.scope_key === 'T:BDC').payload, bdcBefore);
ctx.salesFactRows = origFacts;

// ตัวแทนถูกปิดใช้งานทีหลัง → แถวถูกตัดออก
setup(); ctx.refreshHomeSummary({});
sheets.tenants.find(t => t.tenant_id === 'LIM').is_active = 'FALSE';
ctx.refreshHomeSummary({});
eq('ตัวแทนที่เพิ่งปิดใช้งาน: แถวหายไปจากตาราง', rowsOf().map(r => r.scope_key), ['O', 'T:BDC']);

// แถวที่คำขอสดเพิ่งเขียนระหว่าง trigger คิด ต้องไม่ถูกทับทิ้ง
setup(); lockOk = true;
const origBuild = ctx.salesFactRows; let injected = false;
ctx.salesFactRows = book => { factsCalls++; if (!injected && book === 'LIM') { injected = true; ctx.__nowStr = '2026-12-22 10:00:05'; } return factsResult; };
ctx.refreshHomeSummary({});
ctx.salesFactRows = origBuild;
ok('trigger เขียนครบแม้กุญแจ lock พร้อมใช้', rowsOf().length === 3);
setup(); lockOk = false;
rr = ctx.refreshHomeSummary({});
ok('ล็อกตารางไม่ได้ตอนเขียน → ไม่เขียนครึ่งๆ กลางๆ และบอกให้รอบหน้าลองใหม่', rr.success === false && rowsOf().length === 0);

// ใหญ่เกินเซลล์ → ไม่เขียน ไม่ล้ม
setup();
const big = { success: true, scope: 'tenant', tenantId: 'BDC', asOf: '2026-12-22', generatedAt: Date.now(), generatedAtStr: 'x', pad: 'ก'.repeat(46000) };
ok('ก้อนเกิน 45,000 ตัวอักษรไม่ถูกเขียน (ไม่ให้เซลล์โดนตัดครึ่ง)', ctx._ahRow('T:BDC', big) === null);

// ตั้ง/ลบ trigger: แตะเฉพาะของตัวเอง
const triggers = [{ h: 'refreshHomeSummary' }, { h: 'refreshBlitzChartSummary' }, { h: 'scheduledExternalSalesImport' }];
let created = [];
ctx.ScriptApp = {
  getProjectTriggers: () => triggers.map(t => ({ getHandlerFunction: () => t.h, _t: t })),
  deleteTrigger: tr => { const i = triggers.indexOf(tr._t); if (i >= 0) triggers.splice(i, 1); },
  newTrigger: h => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => { triggers.push({ h, n }); created.push([h, n]); } }) }) })
};
ctx.installHomeSummaryTrigger();
eq('ตั้ง trigger: ทุก 10 นาที ไม่ซ้อนของเดิม และไม่แตะ trigger ของงานอื่น',
  [triggers.filter(t => t.h === 'refreshHomeSummary').length, created, triggers.map(t => t.h).sort()],
  [1, [['refreshHomeSummary', 10]], ['refreshBlitzChartSummary', 'refreshHomeSummary', 'scheduledExternalSalesImport']]);
ctx.removeHomeSummaryTrigger();
eq('ลบ trigger: เฉพาะของตัวเอง', triggers.map(t => t.h).sort(), ['refreshBlitzChartSummary', 'scheduledExternalSalesImport']);

// ผลต้อง JSON ได้ล้วนและเล็กพอใส่เซลล์
setup(); out = ctx.getAdminHomeInsights(OWNER, {});
const sz = JSON.stringify(out).length;
ok('ก้อนผลลัพธ์เล็ก (' + sz + ' ไบต์ < 45,000 ที่เซลล์รับได้)', sz < 45000);

// ───────────── 7) จำนวนใบต่อพนักงาน — ให้การ์ด "ยอดขายเดือนนี้" อ่านจากสรุปได้ ─────────────
{
  const F2 = (docNo, docDate, netEx, o) => Object.assign({ docNo, docDate, kind: 'ขาย', netEx, isFree: false, saleBy: 'U1', saleByName: 'สมชาย', productId: '10', productCode: 'P', productName: 'สินค้า', groupId: '1', customerId: '7', customerName: 'ร้านเอ' }, o || {});
  const fb = [
    F2('D1', '2026-12-03', 1000), F2('D1', '2026-12-03', 500),                       // ใบเดียวสองบรรทัด → นับ 1 ใบ
    F2('D2', '2026-12-10', 300), F2('D2', '2026-12-10', 0, { isFree: true, productId: '30' }),   // บรรทัดของแถมอยู่ใบเดียวกัน → ไม่นับเพิ่ม
    F2('D3', '2026-12-11', 700, { saleBy: 'U2', saleByName: 'สมหญิง' }),
    F2('D4', '2026-12-12', 400, { saleBy: 'U3', saleByName: 'วิชัย' }), F2('CN1', '2026-12-13', -400, { saleBy: 'U3', saleByName: 'วิชัย', kind: 'ลดหนี้' }),   // ขายแล้วลดหนี้เต็ม → ยอดสุทธิ 0 แต่มี 2 ใบ
    F2('N1', '2026-11-05', 900, { saleBy: 'U4', saleByName: 'ไม่มียอดเดือนนี้' }),         // มีแต่เดือนก่อน → ไม่มีใบเดือนนี้
    F2('N2', '2026-11-30', 50)                                                            // ไม่ใช่เดือนนี้ → ไม่นับใบ
  ];
  const g2 = run('_ahFromFacts(' + JSON.stringify(fb) + ', _ahRanges("2026-12-22"), {})');
  const byKey = {}; g2.ranks.staff.rows.forEach(r => { byKey[r.saleBy] = r; });
  eq('ใบต่อพนักงาน: นับเลขเอกสารไม่ซ้ำ (ใบเดียวหลายบรรทัด/มีของแถม = 1 ใบ)', [byKey.U1.bills, byKey.U2.bills], [2, 1]);
  eq('★ ขายแล้วลดหนี้เต็ม: ยอดสุทธิ 0 แต่ยังอยู่ในรายการ และนับ 2 ใบ (salesReportByStaff แสดงเขา)', [byKey.U3 && byKey.U3.revenue, byKey.U3 && byKey.U3.bills], [0, 2]);
  eq('พนักงานที่มียอดแต่เดือนก่อน: อยู่ในรายการ (ไว้เทียบ) แต่ 0 ใบในเดือนนี้', [!!byKey.U4, byKey.U4 && byKey.U4.bills, byKey.U4 && byKey.U4.revenue], [true, 0, 0]);
  eq('ใบรวมของเดือน = ผลรวมใบรายพนักงาน (เหมือน totalBills ของรายงาน)', g2.month.bills, 2 + 1 + 2);
  eq('ยอดรวมของเดือน = ผลรวมรายพนักงาน', [g2.month.total, g2.ranks.staff.rows.reduce((a, r) => a + r.revenue, 0)], [2500, 2500]);
  eq('เรียงตามยอดมากไปน้อย (การ์ดรายคนเรียงเหมือนเดิม)', g2.ranks.staff.rows.map(r => r.saleBy), ['U1', 'U2', 'U3', 'U4']);
  const g3 = run('_ahFromFacts([], _ahRanges("2026-12-22"), {})');
  eq('ไม่มีข้อมูล: ใบรวม 0 ไม่ใช่ undefined (หน้าเว็บใช้ตัดสินว่าสรุปนี้ใช้วาดการ์ดได้)', [g3.month.bills, g3.ranks.staff.rows.length], [0, 0]);
}

// ───────────── 8) bootstrap: จับเวลารายส่วน + พาสรุปมา ─────────────
{
  const bctx = { console, JSON, String, Number, Object, Array, Date, Math, Logger: { log() {} }, nowStr: () => 'x',
    getMyPermissions: () => ({ success: true, roleCode: 'super_admin', roleLabel: 'U', isSuperAdmin: true, permissions: {}, modules: [] }),
    getCompanyProfile: () => ({ success: true, company: { name: 'c' }, canEdit: true }),
    listTenants: () => ({ success: true, data: [] }), getAdminDashboard: () => ({ success: true, bills: 0 }),
    getAdminHomeInsightsCached: () => ({ success: true, fromSummary: true }) };
  vm.createContext(bctx);
  vm.runInContext(B('32_admin_bootstrap.gs'), bctx);
  vm.runInContext(B('69_admin_home.gs'), bctx);      // _ahDashFromSummary อยู่ที่นี่ — bootstrap เรียกตอนรัน
  bctx._effectiveTenantId = () => null;
  bctx.getAdminHomeInsightsCached = () => ({ success: true, fromSummary: true });   // ★ ต้องตั้งหลังโหลดไฟล์ เพราะ 69 ประกาศตัวจริงทับ mock (บทเรียนเดิมของ test-owner-tenant)
  const bo = bctx.getAdminBootstrap({ role_code: 'super_admin' }, {});
  eq('bootstrap: ไม่มีสรุป/ไม่ใช่ตัวแทน → แดชบอร์ดคิดสดเหมือนเดิม', bo.dashboardSource, 'live');
  eq('bootstrap: timings มีครบทุกส่วนและ total', Object.keys(bo.timings).sort(), ['company', 'dashboard', 'homeInsights', 'perms', 'tenants', 'total']);
  ok('bootstrap: ทุกค่าเป็นตัวเลข ms ไม่ติดลบ', Object.values(bo.timings).every(v => typeof v === 'number' && v >= 0));
  ok('bootstrap: พา homeInsights มาด้วย', bo.homeInsights && bo.homeInsights.fromSummary === true);
  bctx.getAdminHomeInsightsCached = () => { throw new Error('boom'); };
  const bo2 = bctx.getAdminBootstrap({ role_code: 'super_admin' }, {});
  ok('★ สรุปพังต้องไม่ล้ม bootstrap (ไม่มี homeInsights แต่ส่วนอื่นยังมา)', bo2.success && !bo2.homeInsights && !!bo2.dashboard && !!bo2.timings);
}

// ───────────── 9) แดชบอร์ดฝั่งตัวแทนอยู่ในสรุป (22 ธ.ค. 2026) ─────────────
{
  const today = '2026-12-22';
  const tenantOrders = [
    { record_id: 1, order_code: 'SO-1', customer_id: 7, total: '1070', exv: 1000, status: 'pending_delivery', created_at: today + ' 09:10:00', sale_by: 'U1' },
    { record_id: 2, order_code: 'SO-2', customer_id: 8, total: '535', exv: 500, status: 'confirmed', created_at: today + ' 10:30:00', sale_by: 'U2' },
    { record_id: 3, order_code: 'SO-3', customer_id: 7, total: '214', exv: 200, status: 'cancelled', created_at: today + ' 11:00:00', sale_by: 'U1' },   // ยกเลิก → ไม่นับ
    { record_id: 4, order_code: 'SO-OLD', customer_id: 7, total: '999', exv: 900, status: 'confirmed', created_at: '2026-12-21 09:00:00', sale_by: 'U1' }  // เมื่อวาน → ไม่นับ
  ];
  let queueReads = 0, tenantReads = 0;
  const dctx = { console, JSON, String, Number, Object, Array, Date, Math, parseFloat, parseInt, Logger: { log() {} },
    Utilities: { formatDate: () => today }, Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
    _requirePermission: () => null, _effectiveTenantId: (sess) => sess.tenant || null,
    tenantObjects: (t, name) => { tenantReads++; return name === 'sales_orders' ? tenantOrders : []; },
    centralObjects: (name) => {
      if (name === 'liff_users') return [{ tenant_id: 'BDC', status: 'Yes' }, { tenant_id: 'BDC', status: 'Yes' }, { tenant_id: 'BDC', status: 'No' }, { tenant_id: 'XX', status: 'Yes' }];
      if (name === 'customers') return [{ record_id: 7, name: 'ร้านเอ' }, { record_id: 8, name: 'ร้านบี' }];
      if (name === 'customer_requests') { queueReads++; return [{ tenant_id: 'BDC', status: 'pending' }, { tenant_id: 'BDC', status: 'approved' }, { tenant_id: 'XX', status: 'pending' }]; }
      if (name === 'goods_receipts') { queueReads++; return [{ record_id: 5, status: 'pending_review', tenant_id: 'BDC' }]; }
      if (name === 'gr_items') return [{ gr_id: 5 }, { gr_id: 5 }, { gr_id: 5 }];
      return [];
    },
    saleCountsInDaily: st => st !== 'cancelled' && st !== 'draft' && st !== 'rejected', _dOnly: v => String(v).substr(0, 10),
    safeDateStr: v => String(v), orderExVat: o => o.exv, _saleByLabel: v => 'คน ' + v, _round2: n => Math.round(n * 100) / 100,
    isFlagOn: () => true, isNotOff: () => true, salesDailyMap: () => ({}) };
  vm.createContext(dctx);
  vm.runInContext(B('06_bootstrap.gs'), dctx);
  const live = dctx.getAdminDashboard({ tenant: 'BDC' }, {});
  eq('แดชบอร์ดตัวแทน (หลังแยกฟังก์ชัน): ยอดวันนี้/บิลเท่าเดิม ไม่นับบิลยกเลิก-เมื่อวาน', [live.scope, live.bills, live.revenue, live.revenueInclVat], ['tenant', 2, 1500, 1605]);
  eq('แดชบอร์ดตัวแทน: SO รอจัดส่ง/พนักงาน/คิวงาน', [live.pendingDeliveryCount, live.pendingDeliveryValue, live.activeStaff, live.pendingStaff, live.pendingCustomerRequests, live.pendingGoodsReceipts.receipts, live.pendingGoodsReceipts.items], [1, 1000, 2, 1, 1, 1, 3]);
  eq('แดชบอร์ดตัวแทน: รายการล่าสุดเรียงใหม่→เก่า มีชื่อร้าน/คนขาย', live.recentOrders.map(o => [o.code, o.customer, o.saleByName]), [['SO-2', 'ร้านบี', 'คน U2'], ['SO-1', 'ร้านเอ', 'คน U1']]);
  eq('_adminDashboardTenant ให้ผลเดียวกับ getAdminDashboard ทุกฟิลด์ (ไม่ได้เปลี่ยนความหมายตอนแยก)', dctx._adminDashboardTenant('BDC', today), live);
  queueReads = 0;
  const qs = dctx._adminDashboardQueues('BDC');
  eq('คิวงาน: อ่านจากชีตกลางสดเสมอ (ไม่ผ่านสรุป)', [qs.pendingCustomerRequests, qs.pendingGoodsReceipts.items, queueReads], [1, 3, 2]);

  // bootstrap ตัวจริง + สรุปที่พกแดชบอร์ด
  const stored = JSON.parse(JSON.stringify(live)); stored.pendingCustomerRequests = 99; stored.pendingGoodsReceipts = { receipts: 9, items: 9 };   // ค่าคิวในสรุปเก่าแล้ว — ต้องถูกทับด้วยของสด
  let liveDashCalls = 0;
  const mk = (hiFn, extra) => {
    const c = Object.assign({}, dctx, { nowStr: () => 'x', getMyPermissions: () => ({ success: true, roleCode: 'tenant_admin', roleLabel: 'U', isSuperAdmin: false, permissions: {}, modules: [] }),
      getCompanyProfile: () => ({ success: true, company: {}, canEdit: false }), listTenants: () => ({ success: true, data: [] }),
      getAdminHomeInsightsCached: hiFn }, extra || {});
    c.getAdminDashboard = () => { liveDashCalls++; return { success: true, scope: 'tenant', bills: -1 }; };
    vm.createContext(c); vm.runInContext(B('32_admin_bootstrap.gs'), c); vm.runInContext(B('69_admin_home.gs'), c); c.getAdminHomeInsightsCached = hiFn; if (extra) Object.assign(c, extra); return c;   // ★ mock ตั้งหลังโหลด 69 เพราะ 69 ประกาศตัวจริงทับ
  };
  const summary = () => ({ success: true, scope: 'tenant', fromSummary: true, generatedAtStr: '2026-12-22 15:27:18', dashboard: JSON.parse(JSON.stringify(stored)), month: { total: 1 } });
  let c1 = mk(summary); tenantReads = 0; liveDashCalls = 0;
  const b1 = c1.getAdminBootstrap({ role_code: 'tenant_admin', tenant: 'BDC' }, {});
  eq('★ ตัวแทนมีสรุปพกแดชบอร์ด: ไม่คิดสด ไม่เปิดไฟล์ตัวแทน', [b1.dashboardSource, liveDashCalls, tenantReads], ['summary', 0, 0]);
  eq('ตัวเลขวันนี้มาจากสรุป + บอกเวลาสรุปและธง fromSummary', [b1.dashboard.bills, b1.dashboard.revenue, b1.dashboard.fromSummary, b1.dashboard.generatedAtStr], [2, 1500, true, '2026-12-22 15:27:18']);
  eq('★ คิวงานต้องสด ไม่ใช่ค่าในสรุป (ค้าง 99/9 → ของจริง 1/3)', [b1.dashboard.pendingCustomerRequests, b1.dashboard.pendingGoodsReceipts.items], [1, 3]);
  ok('แดชบอร์ดไม่ถูกส่งซ้ำใน homeInsights (ประหยัดขนาดคำตอบ)', b1.homeInsights && b1.homeInsights.dashboard === undefined && b1.homeInsights.month.total === 1);
  let c2 = mk(() => ({ success: true, scope: 'tenant', fromSummary: true, month: {} })); liveDashCalls = 0;
  const b2 = c2.getAdminBootstrap({ role_code: 'tenant_admin', tenant: 'BDC' }, {});
  eq('★ สรุปรุ่นเก่าที่ไม่พกแดชบอร์ด (แถวก่อน Deploy) → คิดสดเหมือนเดิม ไม่ว่าง', [b2.dashboardSource, liveDashCalls, b2.dashboard && b2.dashboard.bills], ['live', 1, -1]);
  let c3 = mk(() => null); liveDashCalls = 0;
  eq('ไม่มีสรุปเลย → คิดสด', [c3.getAdminBootstrap({ role_code: 'tenant_admin', tenant: 'BDC' }, {}).dashboardSource, liveDashCalls], ['live', 1]);
  let c4 = mk(() => ({ success: true, scope: 'owner', fromSummary: true, month: {}, dashboard: { success: true, bills: 5 } })); liveDashCalls = 0;
  eq('★ ฝั่งบริษัท (ไม่ได้สวมสิทธิ์ตัวแทน) ไม่ใช้แดชบอร์ดในสรุป — คิดสดจาก sales_daily', [c4.getAdminBootstrap({ role_code: 'super_admin' }, {}).dashboardSource, liveDashCalls], ['live', 1]);
  let c5 = mk(summary, { _adminDashboardQueues: () => { throw new Error('boom'); } }); liveDashCalls = 0;
  const b5 = c5.getAdminBootstrap({ role_code: 'tenant_admin', tenant: 'BDC' }, {});
  eq('อ่านคิวสดพัง → ถอยไปคิดแดชบอร์ดสดทั้งก้อน ไม่ล้ม bootstrap', [b5.success, b5.dashboardSource, liveDashCalls], [true, 'live', 1]);

  // getAdminHomeInsights ที่หน้าเว็บเรียกเอง (ไม่ผ่าน bootstrap): สรุปที่อ่านมาต้องถูกทับคิวงานด้วยของสด เหมือนกัน
  {
    const ins = mk(summary), hitStored = () => Object.assign(summary(), { asOf: today });
    ins._ahSummaryGet = () => hitStored(); ins._ahToday = () => today; ins._salesTenantId = () => 'BDC'; ins._effectiveTenantId = () => 'BDC';
    let r = ins.getAdminHomeInsights({ tenant: 'BDC' }, {});
    eq('★ getAdminHomeInsights ตอนสรุปถูกใช้: ได้แดชบอร์ดพร้อมคิวสด + ธง fromSummary', [r.dashboard && r.dashboard.bills, r.dashboard.pendingCustomerRequests, r.dashboard.pendingGoodsReceipts.items, r.dashboard.fromSummary], [2, 1, 3, true]);
    ins._adminDashboardQueues = () => { throw new Error('boom'); };
    r = ins.getAdminHomeInsights({ tenant: 'BDC' }, {});
    ok('★ ทับคิวสดไม่ได้ → ไม่ส่งแดชบอร์ดไปเลย (หน้าเว็บคิดสดเอง ดีกว่าส่งคิวเก่า) แต่กราฟยังมา', r.success && r.dashboard === undefined && r.month.total === 1);
  }

  // _ahBuild พกแดชบอร์ดไปด้วย (ฝั่งตัวแทนเท่านั้น)
  let called = [];
  ctx._adminDashboardTenant = (t, d) => { called.push([t, d]); return { success: true, scope: 'tenant', bills: 2 }; };
  const t1 = run('_ahBuild("tenant","BDC",_ahRanges("2026-12-22"),"2026-12-22")');
  eq('_ahBuild ตัวแทน: พกแดชบอร์ดของ "วันนี้" ไปด้วย', [t1.dashboard && t1.dashboard.bills, called[0]], [2, ['BDC', '2026-12-22']]);
  called = [];
  const t2 = run('_ahBuild("owner","TNKI",_ahRanges("2026-12-22"),"2026-12-22")');
  eq('_ahBuild ฝั่งบริษัท: ไม่คิดแดชบอร์ด (sales_daily อยู่แล้ว ไม่ช้า)', [t2.dashboard, called.length], [undefined, 0]);
  ctx._adminDashboardTenant = () => { throw new Error('boom'); };
  const t3 = run('_ahBuild("tenant","BDC",_ahRanges("2026-12-22"),"2026-12-22")');
  ok('★ แดชบอร์ดพังต้องไม่ล้มกราฟ (success + warning)', t3.success && !t3.dashboard && t3.warnings.some(w => /แดชบอร์ด/.test(w)));
  delete ctx._adminDashboardTenant;
}

console.log('\nผ่าน ' + pass + ' · ไม่ผ่าน ' + fail);
process.exit(fail ? 1 : 0);
