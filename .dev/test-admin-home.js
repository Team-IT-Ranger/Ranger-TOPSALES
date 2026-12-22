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
let factsCalls = 0, factsResult = null, pendingBoom = false, permErr = null, sheets = {};
const ctx = {
  console, JSON, String, Number, Object, Array, Date, isNaN, isFinite, parseInt, parseFloat, Math,
  Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
  Utilities: { formatDate: () => ctx.__today },
  CacheService: { getScriptCache: () => ({
    get: k => (k in cacheStore ? cacheStore[k] : null), put: (k, v) => { cacheStore[k] = v; } }) },
  Logger: { log: () => {} },
  isFlagOn: v => String(v).toUpperCase() === 'TRUE' || v === true,
  _requirePermission: () => permErr,
  _effectiveTenantId: (s, p) => (p && p.tenantId) || (s && s.tenant_id && s.tenant_id !== 'TNKI' ? s.tenant_id : null),
  _salesTenantId: (s, p) => (p && p.tenantId) || (s && s.tenant_id && s.tenant_id !== 'TNKI' ? s.tenant_id : 'TNKI'),
  _normBook: t => (t === 'HOUSE' || t === 'TNKI') ? '' : t,
  salesFactRows: () => { factsCalls++; return factsResult; },
  centralObjects: n => (sheets[n] || []),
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

// ───────────── 5) action ทั้งก้อน ─────────────
const FACT_OK = { success: true, facts: facts, mismatches: [], truncated: false };
const OWNER = { role_code: 'super_admin', tenant_id: 'TNKI' }, BDC = { role_code: 'tenant_admin', tenant_id: 'BDC' };
const reset = () => { Object.keys(cacheStore).forEach(k => delete cacheStore[k]); factsCalls = 0; factsResult = FACT_OK; pendingBoom = false; permErr = null;
  ctx.__today = '2026-12-22'; sheets = { 'BDC:sales_orders': orders, 'TNKI:sales_orders': [], sales_daily: sd, tenants: ten.map(t => Object.assign({ is_active: 'TRUE' }, t)), product_groups: [{ record_id: 1, name: 'ยาจุดกันยุง' }, { record_id: 2, name: 'กาว' }] }; };

reset();
let out = ctx.getAdminHomeInsights(BDC, {});
ok('ตัวแทน: สำเร็จ ขอบเขต tenant ไม่มี allTenants', out.success && out.scope === 'tenant' && !out.allTenants, JSON.stringify(out).slice(0, 200));
eq('ตัวแทน: ฐานเป็นใบกำกับ + สมุดคือ BDC', [out.basis, out.tenantId], ['invoice', 'BDC']);
eq('ตัวแทน: ขอข้อมูลเดือนก่อนถึงวันนี้ในคำขอเดียว (ไม่อ่านซ้ำสองรอบ)', factsCalls, 1);
eq('ตัวแทน: โดนัทมาจากสมุดตัวแทน', out.pending.total, 6);
out = ctx.getAdminHomeInsights(BDC, {});
ok('เรียกซ้ำภายใน 2 นาที = มาจากแคช ไม่อ่านชีตอีก', out.cached === true && factsCalls === 1);
out = ctx.getAdminHomeInsights(BDC, { refresh: true });
ok('refresh:true ข้ามแคช', !out.cached && factsCalls === 2);

reset();
const ownerOut = ctx.getAdminHomeInsights(OWNER, {});
ok('ฝั่งบริษัท: ได้ allTenants จาก sales_daily', ownerOut.scope === 'owner' && ownerOut.allTenants && ownerOut.allTenants.basis === 'order', JSON.stringify(ownerOut).slice(0, 160));
eq('ฝั่งบริษัท: สมุดที่ทำงานคือสมุดขายตรง ไม่ใช่ตัวแทนไหน', ownerOut.tenantId, 'TNKI');
const bdcOut = ctx.getAdminHomeInsights(BDC, {});
ok('★ แคชแยกตามสมุด: ตัวแทนไม่เห็นก้อนของบริษัท', !bdcOut.cached && bdcOut.scope === 'tenant' && !bdcOut.allTenants);
ok('★ ฝั่งบริษัทสวมสิทธิ์เข้า BDC ได้ก้อนเดียวกับตัวแทน ไม่ใช่ก้อนของบริษัท', (() => {
  const x = ctx.getAdminHomeInsights(OWNER, { tenantId: 'BDC' }); return x.scope === 'tenant' && x.tenantId === 'BDC' && !x.allTenants; })());

reset(); permErr = { success: false, message: 'ไม่มีสิทธิ์' };
out = ctx.getAdminHomeInsights(BDC, {});
ok('ไม่มีสิทธิ์ดูรายงานขาย → ปฏิเสธก่อนอ่านชีต/แคช', out.success === false && factsCalls === 0);

reset(); factsResult = { success: false, message: 'อ่านใบกำกับภาษีไม่สำเร็จ' };
out = ctx.getAdminHomeInsights(BDC, {});
ok('อ่านยอดขายไม่ได้ → ล้มพร้อมเหตุผล และ ไม่เขียนแคชของผลที่ล้ม', out.success === false && !Object.keys(cacheStore).length);

reset(); pendingBoom = true;
out = ctx.getAdminHomeInsights(BDC, {});
ok('★ โดนัทพังต้องไม่ล้มกราฟ (success + pending เป็น null + มีคำเตือน)', out.success && out.pending === null && out.warnings.length === 1 && out.daily.thisMonth.length === 31);

reset(); factsResult = Object.assign({}, FACT_OK, { truncated: true });
out = ctx.getAdminHomeInsights(BDC, {});
ok('ข้อมูลเกินเพดานที่อ่านได้ → เตือนว่ายอดอาจต่ำกว่าจริง', out.success && out.warnings.some(w => /เพดาน/.test(w)));

// ข้ามเดือนกลางทาง: แคชของเมื่อวานต้องไม่ถูกใช้วันนี้ (คีย์มีวันที่)
reset(); ctx.getAdminHomeInsights(BDC, {}); ctx.__today = '2026-12-23';
out = ctx.getAdminHomeInsights(BDC, {});
ok('ข้ามวัน = แคชเก่าไม่ถูกใช้', !out.cached && factsCalls === 2);

// ผลต้อง JSON ได้ล้วน (ส่งผ่าน Web App) และเล็กพอใส่แคช
reset(); out = ctx.getAdminHomeInsights(OWNER, {});
const sz = JSON.stringify(out).length;
ok('ก้อนผลลัพธ์เล็ก (' + sz + ' ไบต์ < 90,000 ที่แคชรับได้)', sz < 90000);

console.log('\nผ่าน ' + pass + ' · ไม่ผ่าน ' + fail);
process.exit(fail ? 1 : 0);
