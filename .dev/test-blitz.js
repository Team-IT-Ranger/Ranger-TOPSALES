// รัน: node .dev/test-blitz.js
// แคมเปญ BLITZ RANGER (backend/62_blitz.gs) — ตั้งค่าแคมเปญ/ทีม/สมาชิก · สต็อกทีม · แดชบอร์ด · สิทธิ์ผู้อำนวยการ
// ส่วน "ขายแล้วราคาเงินสด/ตัดสต็อกทีม/ติดตรา" อยู่ใน test-record-sale.js และ test-sales.js (ต้องวิ่งผ่าน recordSale จริง)
const fs = require('fs'), path = require('path'), vm = require('vm');
const B = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');

// ── ชีตกลาง/ชีตตัวแทนจำลอง (แถวเป็น object — เพียงพอ เพราะ 62_blitz.gs อ่านผ่าน centralObjects/tenantObjectsIfExists) ──
const C = {};   // ตารางกลาง
const T = {};   // ตารางของตัวแทน T1
const calls = { restock: [], cut: [], stockIn: [], cleared: [] };
function reset() {
  C.blitz_campaigns = []; C.blitz_teams = []; C.blitz_members = [];
  C.admin_users = [{ record_id: 1, username: 'owner', display_name: 'เจ้าของระบบ', role_code: 'super_admin', status: 'active', line_user_id: 'Uowner', tenant_id: '' }];
  C.liff_users = [
    { line_user_id: 'U2', display_name: 'ผู้ป้อนบิล A', tenant_id: 'T1', status: 'Yes', expires_at: '' },
    { line_user_id: 'U4', display_name: 'พนักงานตัวแทนอื่น', tenant_id: 'T2', status: 'Yes', expires_at: '' },
    { line_user_id: 'U5', display_name: 'ยังไม่อนุมัติ', tenant_id: 'T1', status: 'No', expires_at: '' },
    { line_user_id: 'U6', display_name: 'หมดอายุ', tenant_id: 'T1', status: 'Yes', expires_at: '2026-01-01' },
    { line_user_id: 'U7', display_name: 'ผู้ป้อนบิล B', tenant_id: 'T1', status: 'Yes', expires_at: '' }
  ];
  C.tenants = [{ tenant_id: 'T1', name: 'ศูนย์ทดสอบ', is_active: 'TRUE' }];
  C.products = [{ record_id: 101, product_code: '10101', name: 'สินค้า A' }, { record_id: 102, product_code: '10102', name: 'สินค้า B' }];
  C.product_units = [{ product_id: 101, unit_code: 'CT', unit_factor: 12 }, { product_id: 101, unit_code: 'PK', unit_factor: 4 },
                     { product_id: 102, unit_code: 'CT', unit_factor: 6 }];
  C.customer_requests = [];
  T.sales_orders = []; T.order_items = []; T.van_stock = [];
  calls.restock = []; calls.cut = []; calls.stockIn = []; calls.cleared = [];
}
reset();

let session = { adminUserId: '1', tenant_id: '', role_code: 'super_admin', displayName: 'แอดมิน' };
const ctx = {
  console, JSON, String, Number, Object, Array, Date, Math, isNaN, parseInt, parseFloat, RegExp, Boolean,
  Logger: { log: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'uat' }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
  getConfig: () => ({ LIFF_ID: '2010417493-TEST' }),
  ADMIN_STATUS_ACTIVE: 'active', OWNER_TENANT_ID: 'TNKI', SA_ST_YES: 'yes', SA_ST_PENDING: 'no', SA_DEFAULT_ROLE: 'van_sales', CR_APPROVED: 'approved', CR_REJECTED: 'rejected',
  _saNorm: s => String(s || '').trim().toLowerCase(),
  decideStaffApproval: (c, p) => { const u = C.liff_users.find(x => x.line_user_id === p.lineUserId); if (!u) return { success: false, message: 'ไม่พบ' }; u.status = 'yes'; (ctx.__approved = ctx.__approved || []).push([p.lineUserId, c.name, c.all]); return { success: true }; },
  _saExpired: d => !!d && String(d) < '2026-10-02',
  _todayStr: () => '2026-10-02', nowStr: () => '2026-10-02 10:00:00',
  safeDateStr: v => String(v || ''),
  isNotOff: v => !(v === false || String(v).toUpperCase() === 'FALSE'),
  isFlagOn: v => v === true || String(v).toUpperCase() === 'TRUE',
  _requirePermission: () => null,
  _effectiveTenantId: (s, p) => (s.tenant_id && s.tenant_id !== 'TNKI' ? s.tenant_id : null),
  _isCompanySide: s => !s.tenant_id || s.tenant_id === 'TNKI',
  _activeTenantRow: id => C.tenants.find(t => t.tenant_id === id) || null,
  _withDocLock: fn => fn(),
  centralObjects: n => (C[n] || []).map(r => Object.assign({}, r)),
  centralEnsureColumns: () => {},
  centralNextId: n => (C[n] || []).reduce((m, r) => Math.max(m, Number(r.record_id) || 0), 0) + 1,
  centralAppend: (n, row) => { (C[n] = C[n] || []).push(Object.assign({}, row)); },
  centralAppendMany: (n, rows) => { rows.forEach(r => (C[n] = C[n] || []).push(Object.assign({}, r))); },
  centralUpdate: (n, id, patch) => { const r = C[n].find(x => String(x.record_id) === String(id)); if (r) Object.assign(r, patch); },
  centralSheet: n => ({ __name: n }),
  deleteRowsWhere: (sh, col, val) => { C[sh.__name] = C[sh.__name].filter(r => String(r[col]) !== String(val)); },
  tenantObjectsIfExists: (tid, n) => (T[n] || []).map(r => Object.assign({}, r)),
  _tailUntil: (tid, tab, n, enough) => { const rows = (T[tab] || []).map(r => Object.assign({}, r)); ctx.__tailEnough = enough(rows); (ctx.__tails = ctx.__tails || {})[tab] = enough; return rows; },
  cacheClear: (k, id) => calls.cleared.push(id), cacheClearUser: () => {},
  // ค่าที่ 62_blitz.gs อ่านจากบิล: ยอดก่อนภาษีใช้ตัวจริงของระบบไม่ได้ (ต้องโหลด 18/่หลายไฟล์) — เก็บไว้ใน subtotal_ex_vat ตรงๆ
  orderExVat: o => Number(o.subtotal_ex_vat) || 0,
  // สต็อก/คลัง
  _restockHolder: (tid, holder, items, note, type) => { calls.restock.push({ tid, holder, items, note, type }); return { success: true, skippedWarehouse: false }; },
  vanStockCost: (tid, holder) => {
    const o = {};
    (T.van_stock || []).forEach(r => { if (r.line_user_id === holder) o[String(r.product_id)] = { qty: Number(r.qty) || 0, cost: Number(r.avg_cost) || 0 }; });
    return o;
  },
  _cutVanStock: (tid, holder, need, ref, type) => {
    Object.keys(need).forEach(pid => {
      const r = T.van_stock.find(x => x.line_user_id === holder && String(x.product_id) === pid);
      if (r) r.qty = (Number(r.qty) || 0) - need[pid];
      calls.cut.push({ holder, pid, qty: need[pid], type });
    });
  },
  vanIssueOn: () => ctx.__vanIssue, __vanIssue: true,
  _saleStockScope: t => t, _ensureScopeWarehouse: () => 'WH1',
  _applyStockIn: (...a) => calls.stockIn.push(a),
  // ผู้อนุมัติ (61_staff_approval.gs) + ลิงก์สมัคร — ใช้กับเมนูผู้อำนวยการบนมือถือ
  _saApproverCtx: lid => lid === 'Uapprover' ? { lineUserId: lid } : null,
  getApproverContext: c => c ? { success: true, isApprover: true, pendingCount: 3 } : { success: true, isApprover: false },
  _saRegisterLink: (camp, tenant) => 'https://liff.line.me/TEST?go=register&c=' + camp + '&t=' + tenant,
};
vm.createContext(ctx);
vm.runInContext(B('28_units.gs'), ctx, { filename: '28_units.gs' });
vm.runInContext(B('62_blitz.gs'), ctx, { filename: '62_blitz.gs' });

let failed = 0;
const eq = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '\n   expected ' + JSON.stringify(expected) + '\n   actual   ' + JSON.stringify(actual)));
  if (!ok) failed++;
};
const ok = (name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '\n   ' + JSON.stringify(info))); if (!cond) failed++; };

console.log('── ตั้งค่าแคมเปญ ──');
let r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'BLITZ RANGER', startDate: '2026-11-28', endDate: '2026-11-29' });
eq('สร้างแคมเปญสำเร็จ', r.success, true);
eq('★ สร้างทีม A–E ให้เองทั้ง 5 ทีม', C.blitz_teams.map(t => t.code), ['A', 'B', 'C', 'D', 'E']);
eq('ตั้งรหัสแคมเปญ', C.blitz_campaigns[0].code, 'BLITZ-1');
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'ซ้อน', startDate: '2026-11-29', endDate: '2026-11-30' });
eq('★ แคมเปญที่เปิดอยู่ซ้อนช่วงวันที่กัน (ตัวแทนเดียวกัน) = ปฏิเสธ', [r.success, /ซ้อนกับแคมเปญ/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'คนละช่วง', startDate: '2026-12-10', endDate: '2026-12-11' });
eq('ช่วงวันที่ไม่ซ้อน = สร้างได้', r.success, true);
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'ผิด', startDate: '2026-12-20', endDate: '2026-12-19' });
eq('วันสิ้นสุดก่อนวันเริ่ม = ปฏิเสธ', r.success, false);
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: '', startDate: '2027-01-01', endDate: '2027-01-02' });
eq('ไม่ใส่ชื่อ = ปฏิเสธ', r.success, false);
r = ctx.saveBlitzCampaign(session, { name: 'ไม่ระบุตัวแทน', startDate: '2027-02-01', endDate: '2027-02-02' });
eq('ฝั่งบริษัทไม่เลือกตัวแทน = ปฏิเสธ', r.success, false);
r = ctx.saveBlitzCampaign({ adminUserId: '9', tenant_id: 'T2' }, { tenantId: 'T1', name: 'ข้ามตัวแทน', startDate: '2027-03-01', endDate: '2027-03-02' });
eq('★ ตัวแทนอื่นตั้งแคมเปญให้ตัวแทนที่ไม่ใช่ของตัวเองไม่ได้ (T2 พยายามตั้งให้ T1)', r.success, false);
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', id: 2, name: 'ปิดแล้ว', startDate: '2026-12-10', endDate: '2026-12-11', status: 'closed' });
eq('ปิดแคมเปญได้ (แก้สถานะ)', [r.success, C.blitz_campaigns[1].status], [true, 'closed']);
// ใช้แคมเปญ 1 ต่อ — ลบแคมเปญที่ 2 ออกให้เหลือชุดเดียวไว้ตรวจต่อ
C.blitz_campaigns = C.blitz_campaigns.slice(0, 1);

console.log('\n── สมาชิก ──');
const teamA = C.blitz_teams.find(t => t.code === 'A'), teamB = C.blitz_teams.find(t => t.code === 'B');
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U2', role: 'seller' });
eq('ตั้งผู้ป้อนบิลทีม A สำเร็จ (ดึงชื่อจากรายชื่ออัตโนมัติ)', [r.success, C.blitz_members[0].name], [true, 'ผู้ป้อนบิล A']);
eq('  ล้างแคชแอปมือถือของคนนั้นเพื่อให้เห็นป้ายทีมทันที', calls.cleared.indexOf('U2') >= 0, true);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U7', role: 'seller' });
eq('★ ทีมมีผู้ป้อนบิลได้หลายคน (29 พ.ย. 2026) — คนที่สองไม่ถามยืนยัน ไม่ปลดคนแรก', [r.success, r.needReplace, C.blitz_members.find(m => m.line_user_id === 'U2').role, C.blitz_members.find(m => m.line_user_id === 'U7').role], [true, undefined, 'seller', 'seller']);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U7', role: 'seller', replace: true });
eq('  แอปรุ่นเก่าส่ง replace:true มาก็ไม่ปลดใคร', C.blitz_members.filter(m => m.team_id == teamA.record_id && m.role === 'seller').length, 2);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamB.record_id, lineUserId: 'U2', role: 'member' });
eq('★ คนหนึ่งอยู่ได้ทีมเดียวต่อแคมเปญ — ย้ายทีมโดยบันทึกใหม่ ไม่เกิดแถวซ้ำ',
  [r.success, C.blitz_members.filter(m => m.line_user_id === 'U2').length, C.blitz_members.find(m => m.line_user_id === 'U2').team_id], [true, 1, String(teamB.record_id)]);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U5', role: 'seller' });
eq('ผู้ป้อนบิลที่ยังไม่ได้อนุมัติใช้แอป = ปฏิเสธ (เขาจะเปิดบิลไม่ได้)', [r.success, /ยังไม่ได้รับอนุมัติ/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U6', role: 'seller' });
eq('ผู้ป้อนบิลที่สิทธิ์หมดอายุ = ปฏิเสธ', [r.success, /หมดอายุ/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U4', role: 'seller' });
eq('★ ผู้ป้อนบิลสังกัดตัวแทนอื่น = ปฏิเสธ', [r.success, /ตัวแทนอื่น/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, name: 'น้องสมศักดิ์ (ไม่มีบัญชี)', role: 'member' });
eq('สมาชิกทีมไม่ต้องมี LINE/บัญชี — ใส่แค่ชื่อได้', [r.success, C.blitz_members.some(m => m.name === 'น้องสมศักดิ์ (ไม่มีบัญชี)' && !m.line_user_id)], [true, true]);
r = ctx.saveBlitzMember(session, { campaignId: 1, role: 'director', lineUserId: 'U' + 'a'.repeat(32), name: 'คุณ Zaleng' });
eq('★ ผู้อำนวยการยังไม่เคยเข้าระบบก็ตั้งได้ (กรอก LINE User ID เอง ไม่ผูกทีม)', [r.success, C.blitz_members.find(m => m.role === 'director').team_id], [true, '']);
r = ctx.saveBlitzMember(session, { campaignId: 1, role: 'director', lineUserId: 'ไม่ใช่ไอดี', name: 'x' });
eq('LINE User ID รูปแบบผิด = ปฏิเสธ', r.success, false);
r = ctx.saveBlitzMember(session, { campaignId: 1, role: 'director', name: 'ไม่มีไอดี' });
eq('ผู้อำนวยการไม่มี LINE id = ปฏิเสธ', r.success, false);
// UID ต้องเป็น U + 32 hex
const DIR = 'U' + 'a'.repeat(32);
r = ctx.saveBlitzMember(session, { campaignId: 1, role: 'director', lineUserId: DIR, name: 'คุณ Zaleng' });
eq('LINE id รูปแบบถูกต้อง (U + 32 ตัว) = ผ่าน', r.success, true);

console.log('\n── สต็อกทีม ──');
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 2, unitCode: 'CT' }, { productId: 102, qty: 3, unitCode: 'PC' }] });
eq('เบิกให้ทีม สำเร็จ', r.success, true);
eq('★ แปลงหน่วยเป็นหน่วยฐาน: 2 ลัง×12 = 24 · 3 ชิ้น = 3', calls.restock[0].items, [{ productId: '101', qty: 24 }, { productId: '102', qty: 3 }]);
eq('  ผู้ถือสต็อก = รหัสทีม (ไม่ใช่ตัวคน)', [calls.restock[0].holder, calls.restock[0].type], ['TEAM:1:' + teamA.record_id, 'blitz_issue']);
// ── หนึ่งสินค้าเบิกได้หลายหน่วยในบรรทัดเดียว (ฟอร์ม ลัง · แพ็ค · ชิ้น) ──
calls.restock = [];
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [
  { productId: 101, units: [{ unitCode: 'CT', qty: 5 }, { unitCode: 'PK', qty: 3 }, { unitCode: 'PC', qty: 2 }] },
  { productId: 102, units: [{ unitCode: 'CT', qty: 0 }, { unitCode: 'PC', qty: 7 }] }] });
eq('หลายหน่วยในบรรทัดเดียว สำเร็จ', r.success, true);
eq('★ รวมเป็นหน่วยฐานรายการเดียวต่อสินค้า: 5 ลัง×12 + 3 แพ็ค×4 + 2 ชิ้น = 74 · สินค้า B ช่อง 0 ไม่นับ = 7',
  calls.restock[0].items, [{ productId: '101', qty: 74 }, { productId: '102', qty: 7 }]);
eq('  ตัวบวกสต็อกถูกเรียกครั้งเดียว (ไม่แตกเป็นหลายรายการของสินค้าเดียวกัน)', calls.restock.length, 1);
calls.restock = [];
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 1, unitCode: 'CT' }, { productId: 101, qty: 2, unitCode: 'PK' }] });
eq('★ สินค้าเดียวกันส่งมาแยกหลายรายการ (รูปเดิม) ก็ถูกรวม: 12 + 8 = 20', [r.success, calls.restock[0].items], [true, [{ productId: '101', qty: 20 }]]);
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 1 }, { unitCode: 'XX', qty: 1 }] }] });
eq('★ หลายหน่วยแต่มีหน่วยที่ไม่รู้จักหนึ่งตัว = ปฏิเสธทั้งใบ (ไม่เบิกเฉพาะส่วนที่ถูก)', [r.success, /ไม่พบหน่วย/.test(r.message || '')], [false, true]);
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 0 }, { unitCode: 'PC', qty: 0 }] }] });
eq('ทุกช่องเป็น 0 = ไม่มีรายการเบิก', [r.success, r.message], [false, 'ไม่มีรายการเบิก']);
calls.restock = [];
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 1, unitCode: 'XX' }] });
eq('★ หน่วยที่ไม่รู้จัก = ปฏิเสธ ไม่เดา (เบิกผิดสิบเท่าแก้ทีหลังยาก)', r.success, false);
r = ctx.issueBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 0 }] });
eq('ไม่มีรายการ = ปฏิเสธ', r.success, false);
r = ctx.issueBlitzTeamStock(session, { teamId: 9999, items: [{ productId: 101, qty: 1, unitCode: 'CT' }] });
eq('ทีมที่ไม่มีอยู่ = ปฏิเสธ', r.success, false);

const KEY = 'TEAM:1:' + teamA.record_id;
T.van_stock = [{ line_user_id: KEY, product_id: '101', qty: 30, avg_cost: 10 }, { line_user_id: KEY, product_id: '102', qty: 4, avg_cost: 5 }];
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 31 }] });
eq('★ คืนเกินของที่ทีมถืออยู่ = ปฏิเสธ', [r.success, /คืนเกิน/.test(r.message || '')], [false, true]);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 10 }] });
eq('คืนบางส่วน: สต็อกทีมลด 30→20', [r.success, T.van_stock[0].qty], [true, 20]);
eq('★ คืนเข้าคลังกลางด้วยต้นทุนที่ทีมพกมา (10) ไม่ใช่ต้นทุนคลังตอนนี้', [calls.stockIn[0][3], calls.stockIn[0][4], calls.stockIn[0][5]], [10, 10, 'van_return']);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, all: true });
eq('คืนทั้งหมดตอนปิดวัน: เหลือ 0 ทั้งสองรายการ', [r.success, T.van_stock.map(x => x.qty)], [true, [0, 0]]);
eq('  คืนครบแล้วไม่มีอะไรให้คืนอีก', ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, all: true }).success, false);
ctx.__vanIssue = false; calls.stockIn = [];
T.van_stock = [{ line_user_id: KEY, product_id: '101', qty: 5, avg_cost: 0 }];
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, all: true });
eq('★ ปิดการเชื่อมสต็อกรถกับคลังกลางอยู่ → คืนแล้วไม่บวกคลังกลาง (ตอนเบิกก็ไม่เคยตัด) แต่บอกผู้ใช้ชัดเจน',
  [r.success, calls.stockIn.length, /ยังไม่ได้บวกคลังกลาง/.test(r.message || '')], [true, 0, true]);
ctx.__vanIssue = true;

// ── รับคืนหลายหน่วยในบรรทัดเดียว (ฟอร์ม ลัง · แพ็ค · ชิ้น) — สินค้า 101: ลัง=12 แพ็ค=4 ──
calls.stockIn = [];
T.van_stock = [{ line_user_id: KEY, product_id: '101', qty: 100, avg_cost: 10 }, { line_user_id: KEY, product_id: '102', qty: 20, avg_cost: 5 }];
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 2 }, { unitCode: 'PK', qty: 3 }, { unitCode: 'PC', qty: 5 }] }] });
eq('★ คืน 2 ลัง 3 แพ็ค 5 ชิ้น = 24+12+5 = 41 หน่วยฐาน: สต็อกทีม 100→59', [r.success, T.van_stock[0].qty], [true, 59]);
eq('  คืนเข้าคลังกลางครั้งเดียว 41 ชิ้น', [calls.stockIn.length, calls.stockIn[0][3]], [1, 41]);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 4 }, { unitCode: 'PK', qty: 3 }] }] });
eq('★ รวมหลายหน่วยแล้วเกินที่ทีมถือ (48+12 = 60 > 59) = ปฏิเสธทั้งใบ ไม่คืนเฉพาะส่วนที่ไม่เกิน', [r.success, /คืนเกิน/.test(r.message || ''), T.van_stock[0].qty], [false, true, 59]);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 1 }, { unitCode: 'XX', qty: 1 }] }] });
eq('หน่วยที่ไม่รู้จัก = ปฏิเสธทั้งใบ', [r.success, /ไม่พบหน่วย/.test(r.message || ''), T.van_stock[0].qty], [false, true, 59]);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 0 }, { unitCode: 'PC', qty: 0 }] }] });
eq('ทุกช่องเป็น 0 = ไม่มีของให้คืน', [r.success, r.message], [false, 'ไม่มีของให้คืน']);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, units: [{ unitCode: 'CT', qty: 1 }, { unitCode: 'PC', qty: 1 }] }, { productId: 102, units: [{ unitCode: 'CT', qty: 3 }] }] });
eq('คืนหลายสินค้าพร้อมกัน: 101 → 59-13 = 46 · 102 (ลัง=6) → 20-18 = 2', [r.success, T.van_stock.map(x => x.qty)], [true, [46, 2]]);
r = ctx.returnBlitzTeamStock(session, { teamId: teamA.record_id, items: [{ productId: 101, qty: 6 }] });
eq('รูปเดิม {productId, qty} (หน่วยฐาน) ยังใช้ได้', [r.success, T.van_stock[0].qty], [true, 40]);

console.log('\n── แดชบอร์ด ──');
// 4 ใบของทีม A + 2 ใบทีม B + ใบยกเลิก/ปฏิเสธ/ร่าง + ใบที่ไม่ใช่แคมเปญ (ต้องไม่นับ)
const tA = String(teamA.record_id), tB = String(teamB.record_id);
const mk = (id, team, cust, st, ex, at) => ({ record_id: id, campaign_id: team ? '1' : '', team_id: team, customer_id: cust, status: st, subtotal_ex_vat: ex, created_at: at });
T.sales_orders = [
  mk(1, tA, 10, 'completed', 1000, '2026-11-28 09:10:00'),
  mk(2, tA, 10, 'completed', 500, '2026-11-28 09:40:00'),     // ร้านเดิมซ้ำ → นับบิลแต่ร้านไม่เพิ่ม
  mk(3, tA, 11, 'accepted', 2000, '2026-11-29 14:00:00'),
  mk(4, tA, 12, 'cancelled', 9999, '2026-11-28 10:00:00'),    // ยกเลิก → ไม่นับ
  mk(5, tA, 13, 'rejected', 8888, '2026-11-28 10:05:00'),     // ปฏิเสธ → ไม่นับ
  mk(6, tA, 14, 'draft', 700, '2026-11-28 10:10:00'),         // ร่าง → แยกต่างหาก ไม่รวมยอด
  mk(7, tB, 20, 'completed', 3500, '2026-11-28 11:00:00'),
  mk(8, tB, 21, 'completed', 500, '2026-11-29 11:00:00'),
  mk(9, '', 30, 'completed', 77777, '2026-11-28 11:00:00')    // ไม่ใช่บิลแคมเปญ → ไม่นับเด็ดขาด
];
T.order_items = [
  { order_id: 1, product_id: 101, base_qty: 24, is_free: 0 },   // 24/12 = 2 ลัง
  { order_id: 2, product_id: 101, base_qty: 6, is_free: 0 },    // 0.5 ลัง
  { order_id: 2, product_id: 101, base_qty: 12, is_free: 1 },   // ของแถม → ไม่นับลัง
  { order_id: 7, product_id: 102, base_qty: 12, is_free: 0 },   // 12/6 = 2 ลัง
  { order_id: 4, product_id: 101, base_qty: 120, is_free: 0 }   // บิลยกเลิก → ไม่นับ
];
C.customer_requests = [
  { tenant_id: 'T1', status: 'approved', requested_by: 'U7', requested_at: '2026-11-28 12:00:00', customer_id: 10 },   // ทีม A ในช่วงแคมเปญ (อนุมัติแล้ว) · ร้านนี้ซื้อแล้ว (ร้าน 10)
  { tenant_id: 'T1', status: 'pending', requested_by: 'U7', requested_at: '2026-11-28 13:00:00' },    // ★ ยังรออนุมัติ แต่ขายสดได้แล้ว → นับทันที
  { tenant_id: 'T1', status: 'rejected', requested_by: 'U7', requested_at: '2026-11-28 14:00:00' },   // ตีกลับ → ไม่นับ
  { tenant_id: 'T1', status: 'approved', requested_by: 'U7', requested_at: '2026-11-27 12:00:00' },   // ก่อนแคมเปญ → ไม่นับ
  { tenant_id: 'T1', status: 'approved', requested_by: 'Ucc', requested_at: '2026-11-28 12:00:00' }   // คนนอกทีม → ไม่นับ
];
T.visits = [
  { line_user_id: 'U7', customer_id: 10, check_in_at: '2026-11-28 10:00:00' },   // เยี่ยมแล้วซื้อ (ร้าน 10) → อยู่ช่อง "ร้านที่ซื้อ" ไม่นับร้านเยี่ยม
  { line_user_id: 'U7', customer_id: 50, check_in_at: '2026-11-28 10:30:00' },   // ★ เยี่ยมแต่ยังไม่ซื้อ → นับ
  { line_user_id: 'U7', customer_id: 50, check_in_at: '2026-11-29 09:00:00' },   // ร้านเดียวกันเยี่ยมซ้ำ → นับครั้งเดียว
  { line_user_id: 'U7', customer_id: 51, check_in_at: '2026-11-27 09:00:00' },   // ก่อนแคมเปญ → ไม่นับ
  { line_user_id: 'Ucc', customer_id: 52, check_in_at: '2026-11-28 09:00:00' },  // คนนอกทีม → ไม่นับ
  { line_user_id: 'U7', customer_id: 0, check_in_at: '2026-11-28 09:00:00' }     // ไม่ระบุร้าน → ไม่นับ
];
C.blitz_teams.find(t => t.code === 'A').target_sales = 5000;
C.blitz_teams.find(t => t.code === 'A').target_shops = 4;
const d = ctx.getBlitzDashboardAdmin(session, { campaignId: 1, refresh: true });
const dA = d.teams.find(t => t.code === 'A'), dB = d.teams.find(t => t.code === 'B');
eq('★ ยอดทีม A = 1000+500+2000 (ไม่รวมยกเลิก/ปฏิเสธ/ร่าง/บิลนอกแคมเปญ)', dA.sales, 3500);
eq('จำนวนบิลทีม A (ไม่นับร่าง/ยกเลิก/ปฏิเสธ)', dA.bills, 3);
eq('★ จำนวนร้านทีม A นับร้านไม่ซ้ำ (10 ซื้อสองบิล → 10, 11) = 2', dA.shops, 2);
eq('  ลังทีม A = 2 + 0.5 (ของแถมไม่นับ · บิลยกเลิกไม่นับ)', dA.cases, 2.5);
eq('★ บิลร่างแยกต่างหาก (ไว้ตามให้ยืนยัน) ไม่ปนในยอด', [dA.drafts, dA.draftSales], [1, 700]);
eq('★ ร้านเปิดใหม่ = คำขอของคนในทีมในช่วงแคมเปญ นับตั้งแต่วันยื่น (รออนุมัติก็นับ · ตีกลับ/นอกช่วง/นอกทีมไม่นับ)', dA.newShops, 2);
eq('★ ร้านเยี่ยม = ไปถึงร้านแล้วแต่ยังไม่ซื้อ ไม่ว่าเก่า/ใหม่: ร้านเปิดใหม่ที่ยังไม่ซื้อ 1 + เช็คอินไม่ซื้อ 1 = 2 (ร้านใหม่ที่ซื้อแล้ว/เช็คอินแล้วซื้อ/ซ้ำ/นอกช่วง/นอกทีม/ไม่ระบุร้านไม่นับ)', dA.visitShops, 2);
eq('  ทีมที่ไม่มีใครเยี่ยมหรือเปิดร้าน = 0 · ยอดรวมทีมบวกตามทีม', [dB.visitShops, d.totals.visitShops], [0, 2]);
eq('★ แดชบอร์ดอ่านท้ายตารางแทนทั้งเล่ม: บิล/เช็คอินหยุดเมื่อท่อนที่อ่านพ้นวันเริ่มแคมเปญ (29 พ.ย. ช้ามาก)',
  [ctx.__tails.sales_orders([{ created_at: '2026-11-20 09:00:00' }]), ctx.__tails.sales_orders([{ created_at: '2026-11-29 09:00:00' }]), ctx.__tails.sales_orders([]),
   ctx.__tails.visits([{ check_in_at: '2026-11-20 09:00:00' }]), ctx.__tails.visits([{ check_in_at: '2026-11-28 09:00:00' }])], [true, false, false, true, false]);
eq('  รายการสินค้าหยุดเมื่อพ้นเลขบิลที่เก่าที่สุดของแคมเปญ', typeof ctx.__tails.order_items, 'function');
eq('ยอดเฉลี่ยต่อบิล', dA.avgBill, Math.round(3500 / 3 * 100) / 100);
eq('ยอดรายวันของทีม A', dA.byDay, { '2026-11-28': 1500, '2026-11-29': 2000 });
eq('ทีม B: ยอด/ร้าน/ลัง', [dB.sales, dB.shops, dB.cases], [4000, 2, 2]);
eq('★ อันดับแยกสองรางวัล: ยอดขาย B(1) A(2) · จำนวนร้านเสมอกัน (ทั้งคู่ 2 → อันดับ 1)', [dB.rankSales, dA.rankSales, dA.rankShops, dB.rankShops], [1, 2, 1, 1]);
eq('เป้าหมายส่งไปให้หน้าจอเทียบความคืบหน้า', [dA.targetSales, dA.targetShops], [5000, 4]);
eq('ยอดรวมทั้งแคมเปญ (ก่อนภาษี)', [d.totals.sales, d.totals.bills, d.totals.shops, d.totals.drafts], [7500, 5, 4, 1]);
eq('ร้านรวมทั้งแคมเปญไม่ซ้ำข้ามทีม', d.totals.shops, 4);
eq('ยอดรายชั่วโมง เรียงตามเวลา', d.hourly.map(h => h.hour), ['2026-11-28 09', '2026-11-28 11', '2026-11-29 11', '2026-11-29 14']);
ok('บอกฐานการนับให้คนอ่านรู้ว่าเป็นยอดก่อนภาษี', /ก่อนภาษี/.test(d.basis), d.basis);
eq('ทีมที่ไม่มีบิลเลยก็ยังอยู่ในตาราง (ครบ 5 ทีม ยอด 0)', [d.teams.length, d.teams.find(t => t.code === 'E').sales], [5, 0]);

console.log('\n── ผู้อำนวยการดูแดชบอร์ดบนมือถือ ──');
r = ctx.getBlitzDashboard(DIR, {});
eq('★ ผู้อำนวยการ (ยังไม่เคยสมัครเป็นพนักงาน) ดูได้', [r.success, r.campaign.name, r.teams.length], [true, 'BLITZ RANGER', 5]);
r = ctx.getBlitzDashboard('Urandom', {});
eq('★ คนอื่นดูไม่ได้ และได้ notViewer (แอปเงียบ ไม่เด้ง error)', [r.success, r.notViewer], [false, true]);
r = ctx.getBlitzDashboard('U2', {});
eq('ผู้ป้อนบิลของทีมเองก็ยังดูแดชบอร์ดรวมไม่ได้ (ไม่ใช่ผู้อำนวยการ)', r.success, false);
r = ctx.getBlitzDashboard('Uowner', {});
eq('super_admin ที่ผูก LINE ดูได้', r.success, true);
eq('คนว่างไม่เจออะไร', ctx.getBlitzDashboard('', {}).success, false);
eq('บอกให้แอปรู้ว่าเป็นผู้ดูแดชบอร์ด (ไว้โชว์เมนู)', ctx.blitzMobileInfo({ lineUserId: DIR, tenantId: 'T1' }).blitzViewer, true);
eq('ผู้ป้อนบิลได้ป้ายทีม ไม่ใช่ผู้ดู', (() => { const x = ctx.blitzMobileInfo({ lineUserId: 'U7', tenantId: 'T1' }); return [!!x.blitz, x.blitzViewer]; })(), [false, false]);   // แคมเปญ 28-29 พ.ย. ยังไม่เริ่ม (วันนี้ 2 ต.ค.)

console.log('\n── หน้าตั้งค่า (getBlitzAdmin) ──');
T.van_stock = [{ line_user_id: KEY, product_id: '101', qty: 7, avg_cost: 10 }, { line_user_id: 'U2', product_id: '101', qty: 99, avg_cost: 1 }];
const ad = ctx.getBlitzAdmin(session, { tenantId: 'T1' });
eq('เห็นแคมเปญ 5 ทีม และสมาชิก', [ad.success, ad.campaign.name, ad.teams.length, ad.members.length > 0], [true, 'BLITZ RANGER', 5, true]);
eq('★ สต็อกของทีม A แสดงเฉพาะของทีม ไม่ปนสต็อกรถของคน (U2 99 ชิ้น ไม่โผล่)', ad.teams.find(t => t.code === 'A').stock.map(s => [s.productId, s.qty]), [['101', 7]]);
// ── คนเดียวมีทั้งบัญชีแอดมินและบัญชีพนักงาน (LINE เดียวกัน): ต้องโผล่เป็นผู้ป้อนบิลได้ ──
C.admin_users.push({ record_id: 2, username: 'both', display_name: 'ผู้อำนวยการที่เป็นพนักงานด้วย', role_code: 'super_admin', status: 'active', line_user_id: 'U7', tenant_id: 'TNKI' });
const adBoth = ctx.getBlitzAdmin(session, { tenantId: 'T1' });
eq('★ LINE เดียวกัน (แอดมิน + พนักงาน) โผล่ทั้งสองแถว ไม่ถูกแถวแอดมินกินทิ้ง',
  adBoth.people.filter(p => p.lineUserId === 'U7').map(p => p.sub).sort(), ['พนักงานขาย', 'แอดมิน']);
eq('  แถวพนักงานของเขายังสังกัดตัวแทน T1 (ฟอร์มเลือกผู้ป้อนบิลกรองจากแถวนี้)', adBoth.people.find(p => p.lineUserId === 'U7' && p.sub === 'พนักงานขาย').tenantId, 'T1');
eq('  ตัดซ้ำเฉพาะภายในชนิดเดียวกัน — LINE ซ้ำในตารางพนักงานสองแถวยังได้แถวเดียว',
  (C.liff_users.push(Object.assign({}, C.liff_users.find(u => u.line_user_id === 'U7'))), ctx.getBlitzAdmin(session, { tenantId: 'T1' }).people.filter(p => p.lineUserId === 'U7' && p.sub === 'พนักงานขาย').length), 1);

// ── ผู้สมัครที่ยังรออนุมัติ: โผล่ในรายชื่อหน้าแอดมิน + Ultra Admin อนุมัติพร้อมจัดเข้าทีมได้ (29 พ.ย. 2026) ──
C.liff_users.push({ line_user_id: 'UPEND', display_name: 'น้องสมัครใหม่', role: 'van_sales', tenant_id: 'T1', status: 'No' });
C.liff_users.push({ line_user_id: 'UPENDX', display_name: 'คนสมัครตัวแทนอื่น', role: 'van_sales', tenant_id: 'T2', status: 'No' });
const adPend = ctx.getBlitzAdmin(session, { tenantId: 'T1' });
eq('★ ผู้สมัครรออนุมัติโผล่ในรายชื่อหน้าแอดมิน พร้อมธง pending', adPend.people.filter(p => p.lineUserId === 'UPEND').map(p => [p.sub, p.pending]), [['พนักงานขาย', true]]);
eq('  คนที่อนุมัติแล้วไม่ติดธง pending', !!adPend.people.find(p => p.lineUserId === 'U7' && p.sub === 'พนักงานขาย').pending, false);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamB.record_id, lineUserId: 'UPEND', role: 'seller' });
eq('ไม่ส่ง approvePending = ยังปฏิเสธเหมือนเดิม (ไม่อนุมัติเงียบๆ)', r.success, false);
r = ctx.saveBlitzMember(Object.assign({}, session, { role_code: 'owner_admin' }), { campaignId: 1, teamId: teamB.record_id, lineUserId: 'UPEND', role: 'seller', approvePending: true });
eq('★ ไม่ใช่ super_admin = อนุมัติพร้อมจัดทีมไม่ได้', [r.success, C.liff_users.find(u => u.line_user_id === 'UPEND').status], [false, 'No']);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamB.record_id, lineUserId: 'UPENDX', role: 'seller', approvePending: true });
eq('★ ผู้สมัครของตัวแทนอื่น = ปฏิเสธ ไม่อนุมัติ', [r.success, C.liff_users.find(u => u.line_user_id === 'UPENDX').status], [false, 'No']);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamB.record_id, lineUserId: 'UPEND', role: 'seller', approvePending: true });
eq('★ Ultra Admin: อนุมัติ + ตั้งเป็นผู้ป้อนบิลในขั้นเดียว', [r.success, C.liff_users.find(u => u.line_user_id === 'UPEND').status, C.blitz_members.some(m => m.line_user_id === 'UPEND' && m.role === 'seller')], [true, 'yes', true]);
eq('  การอนุมัติผ่านตัวเดียวกับหน้าอนุมัติ (ctx ทุกตัวแทน ชื่อผู้กด)', ctx.__approved[0], ['UPEND', 'แอดมิน', true]);
C.liff_users.push({ line_user_id: 'UPEND2', display_name: 'อีกคน', role: 'van_sales', tenant_id: 'T1', status: 'No' });
eq('  มือถือผู้อำนวยการไม่เห็นผู้สมัครรออนุมัติในรายชื่อที่เลือกได้', (() => { const x = ctx.getBlitzTeamsMobile(DIR, { campaignId: '1' }); return x.candidates ? x.candidates.some(c => c.lineUserId === 'UPEND2') : 'noCand'; })(), false);
r = ctx.saveBlitzMember(session, { campaignId: 1, teamId: teamA.record_id, lineUserId: 'U7', role: 'seller', replace: true });
eq('★ ตั้งเป็นผู้ป้อนบิลได้ แม้ LINE นี้มีบัญชีแอดมินด้วย (backend ตรวจจากตารางพนักงาน)', r.success, true);
eq('★ สต็อกทีมส่งตัวคูณลัง/แพ็คไปด้วย (ไว้แตกยอดเป็น ลัง แพ็ค ชิ้น ที่หน้ารับคืนของ) · สินค้าที่ไม่มีแพ็ค = 0',
  [ad.teams.find(t => t.code === 'A').stock[0].ctFactor, ad.teams.find(t => t.code === 'A').stock[0].pkFactor], [12, 4]);
eq('ลิงก์สำหรับผู้อำนวยการ (เปิดหน้าแดชบอร์ดในแอป)', ad.viewerLink, 'https://liff.line.me/2010417493-TEST?go=blitz');
eq('ตัวแทนอื่นเปิดแคมเปญของ T1 ไม่ได้', ctx.getBlitzAdmin({ adminUserId: '9', tenant_id: 'T2' }, { tenantId: 'T1' }).success, false);
r = ctx.removeBlitzMember(session, { id: C.blitz_members[0].record_id });
eq('ถอดสมาชิกได้', r.success, true);

// ═══ เมนูผู้อำนวยการบนมือถือ + จัดทีมจากมือถือ ═══
console.log('\n── เมนูผู้อำนวยการ + จัดทีมจากมือถือ ──');
reset();
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'มือถือ', startDate: '2026-10-01', endDate: '2026-10-05' });
const mc = String(r.id);
const mA = C.blitz_teams.find(t => String(t.campaign_id) === mc && t.code === 'A'), mB = C.blitz_teams.find(t => String(t.campaign_id) === mc && t.code === 'B');
const DIRM = 'U' + 'd'.repeat(32), OUTSIDER = 'U' + 'e'.repeat(32);
ctx.saveBlitzMember(session, { campaignId: mc, role: 'director', lineUserId: DIRM, name: 'ผู้อำนวยการมือถือ' });

let h = ctx.getBlitzDirectorHome(DIRM, {});
eq('หน้าแรกของผู้อำนวยการ: เป็นผู้ดูแล · เห็นแคมเปญ · ชื่อตัวแทน · กำลังแข่ง',
  [h.success, h.isViewer, h.campaigns.map(c => [c.name, c.tenantName, c.running])], [true, true, [['มือถือ', 'ศูนย์ทดสอบ', true]]]);
h = ctx.getBlitzDirectorHome(OUTSIDER, {});
eq('★ คนทั่วไปได้ isViewer:false ไม่ใช่ error (แอปถามตอนเปิด ต้องเงียบ)', [h.success, h.isViewer, h.approver.isApprover], [true, false, false]);
h = ctx.getBlitzDirectorHome('Uapprover', {});
eq('ผู้อนุมัติที่ไม่ใช่ผู้อำนวยการ: ไม่เห็นแคมเปญ แต่เห็นเมนูอนุมัติพร้อมจำนวนคำขอค้าง', [h.isViewer, h.approver], [false, { isApprover: true, pendingCount: 3 }]);

let tm = ctx.getBlitzTeamsMobile(DIRM, {});
eq('ทีมของผู้อำนวยการ: 5 ทีม A–E', [tm.success, tm.teams.map(t => t.code)], [true, ['A', 'B', 'C', 'D', 'E']]);
eq('★ รายชื่อที่เลือกได้ = พนักงานที่อนุมัติแล้ว ไม่หมดอายุ ตัวแทนเดียวกับแคมเปญ (ไม่มีคนรอ/หมดอายุ/ตัวแทนอื่น/แอดมินล้วน)',
  tm.candidates.map(c => c.lineUserId).sort(), ['U2', 'U7']);
eq('ลิงก์สมัครสำหรับแชร์ให้ทีม (ผูกตัวแทนของแคมเปญ)', tm.registerLink, 'https://liff.line.me/TEST?go=register&c=BLITZ&t=T1');
eq('★ คนที่ไม่ใช่ผู้อำนวยการเปิดหน้าจัดทีมไม่ได้', [ctx.getBlitzTeamsMobile(OUTSIDER, {}).success, ctx.getBlitzTeamsMobile(OUTSIDER, {}).notViewer], [false, true]);

r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mA.record_id, role: 'seller', lineUserId: 'U2' });
eq('ตั้งผู้ป้อนบิลจากมือถือ สำเร็จ', r.success, true);
tm = ctx.getBlitzTeamsMobile(DIRM, { campaignId: mc });
eq('  ทีม A มีผู้ป้อนบิล · รายชื่อบอกว่า U2 ถูกจัดแล้ว', [tm.teams[0].seller && tm.teams[0].seller.name, tm.candidates.find(c => c.lineUserId === 'U2').assigned.role], ['ผู้ป้อนบิล A', 'seller']);
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mA.record_id, role: 'seller', lineUserId: 'U7' });
eq('★ มือถือ: เพิ่มผู้ป้อนบิลคนที่สองในทีมเดียวกันได้ (กติกาเดียวกับหน้าแอดมิน) · คนเดิมยังเป็นผู้ป้อนบิล', [r.success, r.needReplace, C.blitz_members.find(m => m.line_user_id === 'U2').role], [true, undefined, 'seller']);
tm = ctx.getBlitzTeamsMobile(DIRM, { campaignId: mc });
eq('  รายชื่อทีมส่ง sellers ครบทุกคน (และ seller คนแรกไว้ให้แอปรุ่นเก่า)', [tm.teams[0].sellers.map(x => x.lineUserId).sort(), !!tm.teams[0].seller], [['U2', 'U7'], true]);
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mB.record_id, role: 'seller', lineUserId: 'U2' });
eq('ย้ายคนไปเป็นผู้ป้อนบิลทีม B ได้โดยไม่ต้องถอดก่อน · ไม่เกิดแถวซ้ำ', [r.success, C.blitz_members.filter(m => m.line_user_id === 'U2').length, C.blitz_members.find(m => m.line_user_id === 'U2').team_id], [true, 1, String(mB.record_id)]);
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mA.record_id, role: 'member', name: 'น้องไม่มีบัญชี' });
eq('เพิ่มสมาชิกที่ไม่มีบัญชีด้วยชื่อ ได้', [r.success, C.blitz_members.some(m => m.name === 'น้องไม่มีบัญชี' && m.team_id == mA.record_id)], [true, true]);

r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, role: 'director', lineUserId: OUTSIDER, name: 'ตั้งตัวเองเพิ่ม' });
eq('★ ตั้งผู้อำนวยการจากมือถือไม่ได้ (เป็นงานหน้าแอดมิน) · ไม่มีแถวงอก', [r.success, C.blitz_members.some(m => m.line_user_id === OUTSIDER)], [false, false]);
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mA.record_id, role: 'seller', lineUserId: 'U4' });
eq('★ ผู้ป้อนบิลสังกัดตัวแทนอื่น = ปฏิเสธ (แกนกลางเดียวกับหน้าแอดมิน)', [r.success, /ตัวแทนอื่น/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mA.record_id, role: 'seller', lineUserId: 'U5' });
eq('ผู้ป้อนบิลที่ยังไม่อนุมัติ = ปฏิเสธ', [r.success, /ยังไม่ได้รับอนุมัติ/.test(r.message || '')], [false, true]);
r = ctx.saveBlitzMemberMobile(OUTSIDER, { campaignId: mc, teamId: mA.record_id, role: 'seller', lineUserId: 'U7' });
eq('★ คนที่ไม่ใช่ผู้อำนวยการสั่งตั้งทีมไม่ได้ แม้รู้รหัสแคมเปญ', [r.success, r.notViewer], [false, true]);

// แคมเปญอื่นของตัวแทนเดียวกัน (ไม่ใช่ที่ผู้อำนวยการคนนี้ดูแล)
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'อีกแคมเปญ', startDate: '2026-10-10', endDate: '2026-10-12' });
const mc2 = String(r.id), m2A = C.blitz_teams.find(t => String(t.campaign_id) === mc2 && t.code === 'A');
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc2, teamId: m2A.record_id, role: 'seller', lineUserId: 'U7' });
eq('★ แคมเปญที่ตัวเองไม่ได้เป็นผู้อำนวยการ = ปฏิเสธ (การเขียนต้องตรงแคมเปญเป๊ะ ไม่ตกไปแคมเปญอื่น)', [r.success, C.blitz_members.some(m => String(m.campaign_id) === mc2)], [false, false]);
r = ctx.saveBlitzMemberMobile(DIRM, { teamId: mA.record_id, role: 'seller', lineUserId: 'U7' });
eq('การเขียนที่ไม่ส่งรหัสแคมเปญ = ปฏิเสธ (ไม่เดาให้)', r.success, false);

ctx.saveBlitzCampaign(session, { tenantId: 'T1', id: mc, name: 'มือถือ', startDate: '2026-10-01', endDate: '2026-10-05', status: 'closed' });
r = ctx.saveBlitzMemberMobile(DIRM, { campaignId: mc, teamId: mB.record_id, role: 'member', name: 'หลังปิดแคมเปญ' });
eq('แคมเปญที่ปิดแล้ว = จัดทีมจากมือถือไม่ได้', [r.success, /ปิดแล้ว/.test(r.message || '')], [false, true]);
ctx.saveBlitzCampaign(session, { tenantId: 'T1', id: mc, name: 'มือถือ', startDate: '2026-10-01', endDate: '2026-10-05', status: 'active' });

const sellerRow = C.blitz_members.find(m => String(m.campaign_id) === mc && m.role === 'seller');
const dirRow = C.blitz_members.find(m => m.role === 'director' && String(m.campaign_id) === mc);
r = ctx.removeBlitzMemberMobile(DIRM, { id: dirRow.record_id });
eq('★ ถอดผู้อำนวยการจากมือถือไม่ได้', [r.success, C.blitz_members.some(m => m.record_id === dirRow.record_id)], [false, true]);
r = ctx.removeBlitzMemberMobile(DIRM, { id: sellerRow.record_id });
eq('ถอดผู้ป้อนบิลออกจากทีมได้', [r.success, C.blitz_members.some(m => m.record_id === sellerRow.record_id)], [true, false]);
r = ctx.removeBlitzMemberMobile(OUTSIDER, { id: C.blitz_members.find(m => m.role === 'member').record_id });
eq('★ คนที่ไม่ใช่ผู้อำนวยการถอดใครไม่ได้', [r.success, r.notViewer], [false, true]);


// ═══ ติดตามทีมบนแผนที่ (getBlitzTeamLocations) ═══
console.log('\n── ติดตามทีมบนแผนที่ ──');
reset();
r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แผนที่', startDate: '2026-10-01', endDate: '2026-10-05' });
const lc = String(r.id);
const lA = C.blitz_teams.find(t => String(t.campaign_id) === lc && t.code === 'A'), lB = C.blitz_teams.find(t => String(t.campaign_id) === lc && t.code === 'B'), lC = C.blitz_teams.find(t => String(t.campaign_id) === lc && t.code === 'C');
ctx.saveBlitzMember(session, { campaignId: lc, teamId: lA.record_id, lineUserId: 'U2', role: 'seller' });
ctx.saveBlitzMember(session, { campaignId: lc, role: 'director', lineUserId: DIRM, name: 'ผอ.' });
C.customers = [{ record_id: 7, name: 'ร้านสุขใจ' }, { record_id: 8, name: 'ร้านเจริญ' }];
const ord = (id, team, at, lat, lng, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: lc, team_id: String(team), created_at: at, lat, lng, customer_id: 7, total: 107, status: 'confirmed' }, extra || {});
T.sales_orders = [
  ord(1, lA.record_id, '2026-10-02 09:00:00', 13.70, 100.50),                       // ทีม A: พิกัดเก่า
  ord(2, lA.record_id, '2026-10-02 10:30:00', 13.75, 100.55, { customer_id: 8 }),   // ทีม A: พิกัดล่าสุดที่มี
  ord(3, lA.record_id, '2026-10-02 11:00:00', '', ''),                              // ทีม A: บิลใหม่กว่าแต่ไม่มี GPS → ยังใช้ใบ 2 แต่ lastBillAt = 11:00
  ord(4, lB.record_id, '2026-10-02 08:00:00', 14.00, 101.00, { status: 'cancelled' }),   // ทีม B: ยกเลิก ไม่นับ
  ord(5, lB.record_id, '2026-10-02 08:30:00', 0, 0),                                // ทีม B: 0,0 ไม่ใช่พิกัดจริง
  ord(6, '', '2026-10-02 09:30:00', 13.0, 100.0),                                   // ไม่ใช่บิลทีม
  Object.assign(ord(7, lB.record_id, '2026-10-02 09:40:00', 13.9, 100.9), { campaign_id: '999' })   // แคมเปญอื่น
];
let loc = ctx.getBlitzTeamLocations(DIRM, {});
const lt = c => loc.teams.find(t => t.code === c);
eq('ผู้อำนวยการเปิดได้ · เห็นทุกทีมของแคมเปญ', [loc.success, loc.teams.map(t => t.code)], [true, ['A', 'B', 'C', 'D', 'E']]);
eq('★ ทีม A = พิกัดของบิลล่าสุด "ที่มีพิกัด" (ใบ 2) ไม่ใช่ใบ 3 ที่ไม่มี GPS', [lt('A').lat, lt('A').lng, lt('A').orderCode, lt('A').at], [13.75, 100.55, 'SO-2', '2026-10-02 10:30:00']);
eq('  ชื่อร้านและยอดของบิลนั้น · ชื่อผู้ป้อนบิล', [lt('A').customer, lt('A').total, lt('A').seller], ['ร้านเจริญ', 107, 'ผู้ป้อนบิล A']);
eq('  lastBillAt = บิลใหม่สุดแม้ไม่มีพิกัด (ให้รู้ว่าทีมยังขายอยู่)', lt('A').lastBillAt, '2026-10-02 11:00:00');
eq('★ ทีม B: บิลยกเลิก/พิกัด 0,0/ของแคมเปญอื่น ไม่นับ → ไม่มีพิกัด (null ไม่ใช่ 0)', [lt('B').lat, lt('B').lng, lt('B').orderCode], [null, null, '']);
eq('  ทีมที่ยังไม่เปิดบิล → ไม่มีพิกัด', [lt('C').lat, lt('C').at, lt('C').lastBillAt], [null, '', '']);
eq('  ไม่รวมบิลที่ไม่ใช่ของทีม/ของแคมเปญอื่นใน lastBillAt ของทีม B', lt('B').lastBillAt, '2026-10-02 08:30:00');
const outsider = ctx.getBlitzTeamLocations(OUTSIDER, {});
eq('★ คนที่ไม่ใช่ผู้อำนวยการดูไม่ได้ (notViewer)', [outsider.success, outsider.notViewer], [false, true]);
const seller = ctx.getBlitzTeamLocations('U2', {});
eq('★ ผู้ป้อนบิลของทีมดูแผนที่รวมไม่ได้ (ไม่ใช่ผู้อำนวยการ)', [seller.success, seller.notViewer], [false, true]);
eq('action ลงทะเบียนในกลุ่มตัวตน LINE ที่ยืนยันแล้ว (doPost ข้อ 2.6)', ctx.BLITZ_VIEWER_ACTION_MAP.getBlitzTeamLocations, 1);
const viaCore = ctx._handleBlitzViewerCore(DIRM, 'getBlitzTeamLocations', {});
eq('เรียกผ่านตัวจัดเส้นทางผู้ดูแล ได้ผลเดียวกัน', [viaCore.success, viaCore.teams.length], [true, 5]);

// ═══ ใบสรุปยอดขายโครงการ (getBlitzSalesSummary) — 1 ธ.ค. 2026 ═══
console.log('\n── ใบสรุปยอดขายโครงการ ──');
reset();
{
  r = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'สรุป', startDate: '2026-11-29', endDate: '2026-11-30' });
  const sc = String(r.id);
  const sA = C.blitz_teams.find(t => String(t.campaign_id) === sc && t.code === 'A'), sB = C.blitz_teams.find(t => String(t.campaign_id) === sc && t.code === 'B');
  ctx.saveBlitzMember(session, { campaignId: sc, role: 'director', lineUserId: DIRM, name: 'ผอ.' });
  ctx.saveBlitzMember(session, { campaignId: sc, teamId: sA.record_id, lineUserId: 'U2', role: 'seller' });
  ctx._orderVat = o => ({ exVat: Number(o.subtotal_ex_vat) || 0, vat: Number(o.vat_amount) || 0 });
  const so = (id, team, ex, vat, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: sc, team_id: String(team), status: 'confirmed',
    subtotal_ex_vat: ex, vat_amount: vat, total: ex + vat, created_at: '2026-11-29 10:00:00' }, extra || {});
  T.sales_orders = [
    so(1, sA.record_id, 1000, 70), so(2, sA.record_id, 500.5, 35.04), so(3, sB.record_id, 200, 14),
    so(4, sB.record_id, 999, 69.93, { status: 'cancelled' }), so(5, sB.record_id, 999, 69.93, { status: 'rejected' }), so(6, sB.record_id, 999, 69.93, { status: 'draft' }),
    so(7, sB.record_id, 999, 69.93, { campaign_id: '999' })
  ];
  T.order_items = [
    { order_id: 1, product_id: 101, qty: 2, unit_code: 'CT', base_qty: 24, is_free: 0 },
    { order_id: 1, product_id: 101, qty: 1, unit_code: 'PK', base_qty: 4, is_free: 0 },
    { order_id: 2, product_id: 101, qty: 3, unit_code: 'PC', base_qty: 3, is_free: 0 },
    { order_id: 2, product_id: 102, qty: 1, unit_code: 'CASE', base_qty: 6, is_free: 0 },        // รหัสเก่า CASE ต้องนับเป็นลัง
    { order_id: 2, product_id: 102, qty: 1, unit_code: 'PK', base_qty: 2, is_free: 1 },          // ของแถม แยกคอลัมน์
    { order_id: 3, product_id: 102, qty: 4, unit_code: 'CT', base_qty: 24, is_free: 0 },
    { order_id: 4, product_id: 102, qty: 50, unit_code: 'CT', base_qty: 300, is_free: 0 },       // บิลยกเลิก ไม่นับ
    { order_id: 6, product_id: 102, qty: 50, unit_code: 'CT', base_qty: 300, is_free: 0 },       // บิลร่าง ไม่นับ
    { order_id: 7, product_id: 102, qty: 50, unit_code: 'CT', base_qty: 300, is_free: 0 }        // แคมเปญอื่น ไม่นับ
  ];
  const sm = ctx.getBlitzSalesSummary(DIRM, {});
  eq('ผู้อำนวยการเปิดได้', sm.success, true);
  eq('★ ก่อน VAT / VAT / รวม VAT ของทั้งโครงการ (รวมเฉพาะบิลที่นับ · รวม VAT = ก่อน VAT + VAT)', [sm.totals.bills, sm.totals.exVat, sm.totals.vat, sm.totals.total], [3, 1700.5, 119.04, 1819.54]);
  eq('บิลร่างนับแยกไว้ ไม่ปนในยอด', sm.drafts, 1);
  eq('รายทีม: A / B', sm.teams.map(t => [t.code, t.bills, t.exVat, t.vat, t.total]), [['A', 2, 1500.5, 105.04, 1605.54], ['B', 1, 200, 14, 214]]);
  eq('ผลรวมรายทีม = ยอดทั้งโครงการเป๊ะ', [sm.teams.reduce((a, t) => a + t.exVat, 0), sm.teams.reduce((a, t) => a + t.vat, 0)].map(n => Math.round(n * 100) / 100), [1700.5, 119.04]);
  const pa = sm.products.find(p => p.productId === '101'), pb = sm.products.find(p => p.productId === '102');
  eq('สินค้า A: ลัง 2 · แพ็ค 1 · ชิ้น 3 · รวมหน่วยฐาน 31', [pa.CT, pa.PK, pa.PC, pa.baseQty, pa.code], [2, 1, 3, 31, '10101']);
  eq('★ สินค้า B: CASE (รหัสเก่า) นับเป็นลัง · ลัง 5 · ของแถมแยกคอลัมน์ (แพ็ค 1) ไม่ปนจำนวนที่ขาย', [pb.CT, pb.PK, pb.freePK, pb.freeBase, pb.baseQty], [5, 0, 1, 2, 30]);
  eq('บิลยกเลิก/ร่าง/แคมเปญอื่น ไม่นับในจำนวนสินค้า', pb.CT, 5);
  eq('ยอดรวมจำนวนทุกรายการ', [sm.productTotals.CT, sm.productTotals.PK, sm.productTotals.PC, sm.productTotals.freePK], [7, 1, 3, 1]);
  eq('เรียงตามรหัสสินค้า', sm.products.map(p => p.code), ['10101', '10102']);
  eq('★ ลัง = เต็มลัง · แพ็ค = เศษลัง · ชิ้น = เศษแพ็ค (ไม่ใช้ทศนิยม): A 31 = 2 ลัง 1 แพ็ค 3 ชิ้น · B 30 = 5 ลัง', [[pa.ctn, pa.pack, pa.pcs], [pb.ctn, pb.pack, pb.pcs]], [[2, 1, 3], [5, 0, 0]]);
  eq('ผลรวมท้ายตาราง = ผลรวมรายสินค้า (จำนวนเต็มทั้งหมด)', [sm.productTotals.ctn, sm.productTotals.pack, sm.productTotals.pcs, sm.productTotals.noFactor], [7, 1, 3, 0]);
  eq('ทุกค่าที่ใช้แสดงเป็นจำนวนเต็ม', sm.products.every(p => [p.ctn, p.pack, p.pcs].every(Number.isInteger)), true);
  eq('มีชื่อสินค้าส่งมาให้หน้าจอ', typeof pa.name === 'string' && pa.name.length > 0, true);
  eq('★ ไม่มีขนาดลัง → แสดงตามหน่วยที่ขายจริง (ไม่เดา) และนับใน noFactor', (() => { const keep = C.product_units; C.product_units = keep.filter(u => !(u.product_id === 102)); const e = ctx.getBlitzSalesSummary(DIRM, { refresh: true }); C.product_units = keep; const q = e.products.find(p => p.productId === '102'); return [q.ctn, q.pack, q.pcs, e.productTotals.noFactor]; })(), [5, 0, 0, 1]);
  eq('ไม่มีขนาดแพ็ค → เศษลังออกเป็นชิ้น', (() => { const keep = C.product_units; C.product_units = keep.filter(u => !(u.product_id === 101 && u.unit_code === 'PK')); const e = ctx.getBlitzSalesSummary(DIRM, { refresh: true }); C.product_units = keep; const q = e.products.find(p => p.productId === '101'); return [q.ctn, q.pack, q.pcs]; })(), [2, 0, 7]);
  const smOut = ctx.getBlitzSalesSummary(OUTSIDER, {});
  eq('★ คนที่ไม่ใช่ผู้อำนวยการดูไม่ได้', [smOut.success, smOut.notViewer], [false, true]);
  eq('ผู้ป้อนบิลของทีมดูใบสรุปรวมไม่ได้', ctx.getBlitzSalesSummary('U2', {}).notViewer, true);
  eq('action อยู่ในกลุ่มตัวตน LINE ที่ยืนยันแล้ว + เรียกผ่านตัวจัดเส้นทางได้', [ctx.BLITZ_VIEWER_ACTION_MAP.getBlitzSalesSummary, ctx._handleBlitzViewerCore(DIRM, 'getBlitzSalesSummary', {}).success], [1, true]);
  eq('ไม่มีบิลเลย → ใบว่างแต่ไม่พัง', (() => { T.sales_orders = []; const e = ctx.getBlitzSalesSummary(DIRM, {}); return [e.success, e.totals.total, e.products.length]; })(), [true, 0, 0]);
  const mob = fs.readFileSync(path.join(__dirname, '..', 'frontend-mobile', 'index.html'), 'utf8');
  eq('หน้ามือถือ: ปุ่มพิมพ์อยู่ใต้กราฟหน้าแรก (เฉพาะผู้อำนวยการ) ไม่อยู่บนแดชบอร์ดแล้ว', [/bzChartHtml\(d\) \+ \(DATA && DATA\.blitzViewer/.test(mob), /onclick="bzOpenSummary\(this,/.test(mob), /bz-sum-btn/.test(mob)], [true, true, false]);
  eq('หน้ามือถือ: เรียก action + ปุ่ม "บันทึกภาพ" แทนพิมพ์/PDF (ไม่เหลือโค้ดพิมพ์)', [/api\('getBlitzSalesSummary'/.test(mob), /onclick="bzSumSaveImage\(\)"/.test(mob), /print-bz|bzSumPrint\(|window\.print\(\); *\/\/ ใบสรุป/.test(mob)], [true, true, false]);
  eq('หน้ามือถือ: ตารางสินค้า รหัส·สินค้า·ลัง·แพ็ค (ไม่มีคอลัมน์ชิ้น/ทศนิยม) + ชื่อไม่ตกบรรทัด', [/<th>สินค้า<\/th><th>ลัง<\/th><th>แพ็ค<\/th>/.test(mob), /sumQ\(p\.ctn\)/.test(mob), /td\.nm\{[^}]*white-space:nowrap/.test(mob), /<th>ชิ้น<\/th>|รวมลัง/.test(mob)], [true, true, true, false]);
  eq('★ เร็ว: โหลดล่วงหน้า + จำในเครื่อง + บันทึกภาพไม่ได้ขณะข้อมูลยังเก่า', [/bzPrefetchSummary\(r\.campaign\.id\)/.test(mob), /lsSet\('bzsum'/.test(mob), /bzSumPrintLock\(!!stale, !!stale\)/.test(mob)], [true, true, true]);
  eq('★ บันทึกภาพ: สร้าง PNG ด้วย html2canvas · แชร์ไฟล์ได้ · มีทางสำรองกดค้างที่รูป · ไม่มีปุ่มดาวน์โหลด/ไม่พาออกเบราว์เซอร์ภายนอก', [/html2canvas\(el,/.test(mob), /navigator\.share\(\{ files:/.test(mob), /กดค้างที่รูป/.test(mob), !/bz-img-dl|blitzsum/.test(mob)], [true, true, true, true]);
  const sumStore = {}; const keepCache = ctx.CacheService;
  ctx.CacheService = { getScriptCache: () => ({ get: k => (sumStore[k] === undefined ? null : sumStore[k]), put: (k, v) => { sumStore[k] = v; }, remove: k => { delete sumStore[k]; } }) };
  const c1 = ctx.getBlitzSalesSummary(DIRM, {}), c2 = ctx.getBlitzSalesSummary(DIRM, {}), c3 = ctx.getBlitzSalesSummary(DIRM, { refresh: true });
  eq('★ backend แคช: ครั้งแรกคิดสด · ครั้งที่สองจากแคช · refresh:true ข้ามแคช', [!!c1.cached, !!c2.cached, !!c3.cached], [false, true, false]);
  eq('แคชไม่ข้ามสิทธิ์ (คนนอกยังถูกปฏิเสธแม้มีแคช)', ctx.getBlitzSalesSummary(OUTSIDER, {}).notViewer, true);
  ctx.CacheService = keepCache;
}

// ═══ รายงานรายละเอียดการขาย (ส่งออก CSV) — 3 ธ.ค. 2026 ═══
console.log('\n── รายงานรายละเอียดการขาย ──');
{
  // ใช้ฟังก์ชันคิดเงินตัวจริงของระบบ (18_pricing_engine.gs · 33_customers.gs) ไม่เขียนเลียนแบบ
  const grab = (file, name) => { const src = B(file); const i = src.indexOf('function ' + name + '('); const j = src.indexOf('\n}', i); return src.slice(i, j + 2); };
  vm.runInContext(['_round2', 'splitVat', 'soldNetByItem', 'lineExVat'].map(n => grab('18_pricing_engine.gs', n)).join('\n') + '\n' + grab('33_customers.gs', 'customerFullName') + '\n' + grab('41_sales_reports.gs', '_saleByLabel'), ctx);
  // พิกัด → อำเภอ/จังหวัด: โค้ดจริงของ 47_address_refs.gs · แผนที่จำลอง (นับจำนวนครั้งที่ถาม)
  const geoSrc = B('47_address_refs.gs'); vm.runInContext(geoSrc.slice(geoSrc.indexOf('var GEO_PREFIX')), ctx);
  const geoStore = {}, geo = { calls: 0, fail: false };
  const keepProps = ctx.PropertiesService;
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: k => (k in geoStore ? geoStore[k] : null), getProperties: () => Object.assign({}, geoStore), setProperty: (k, v) => { geoStore[k] = v; } }) };
  const repCache = {}; ctx._cacheBigGet = k => repCache[k] || null; ctx._cacheBigPut = (k, v, ttl) => { repCache[k] = v; repCache.ttl = ttl; };
  const dropRep = () => Object.keys(repCache).forEach(k => delete repCache[k]);
  ctx.Maps = { newGeocoder: () => ({ setLanguage: () => ({ reverseGeocode: (lat) => { geo.calls++; if (geo.fail) throw new Error('quota');
    const amphoe = lat > 13.2 ? 'อำเภอเมืองชลบุรี' : 'อำเภอศรีราชา';
    return { status: 'OK', results: [{ address_components: [{ long_name: 'ตำบลบางปลาสร้อย', types: ['locality'] }, { long_name: amphoe, types: ['administrative_area_level_2'] }, { long_name: 'จังหวัดชลบุรี', types: ['administrative_area_level_1'] }] }] }; } }) }) };
  ctx._saleByIndex = () => ({ liff: { U2: 'ผู้ป้อนบิล A' }, admin: { boss: 'หัวหน้า' } });
  const keepVat = ctx._orderVat;
  ctx._orderVat = o => ({ exVat: Number(o.subtotal_ex_vat) || 0, vat: Number(o.vat_amount) || 0, rate: 0.07, applyVat: true });
  const DIRD = 'Uowner';
  C.blitz_campaigns = [{ record_id: 1, tenant_id: 'T1', name: 'BLITZ', start_date: '2026-11-29', end_date: '2026-11-30', status: 'active' }];
  C.blitz_teams = [{ record_id: 11, campaign_id: 1, code: 'A', name: 'Team A' }, { record_id: 12, campaign_id: 1, code: 'B', name: 'Team B' }];
  C.blitz_members = [];
  C.customers = [{ record_id: 5, name: 'ร้านทดสอบ', customer_code: 'C0005', district_id: '2001', province_id: '20', address: '1 ม.2' },
                 { record_id: 6, name: 'ร้านเปิดสด', customer_code: 'C0006', address: 'หน้าตลาด' }];
  C.provinces = [{ id: '20', name: 'ชลบุรี' }]; C.districts = [{ id: '2001', name: 'เมืองชลบุรี' }];
  const o = (id, team, cust, st, ex, total) => ({ record_id: id, order_code: 'SO-' + id, campaign_id: '1', team_id: team, customer_id: cust, status: st, subtotal_ex_vat: ex, vat_amount: total - ex, discount: 0, created_at: '2026-11-29 10:00:00' });
  // บิล 1: สามบรรทัดบรรทัดละ 100 รวม VAT → ถอดรายบรรทัด 93.46×3 = 280.38 แต่หัวบิล 280.37 (เศษปัด)
  T.sales_orders = [o(1, '12', 6, 'confirmed', 280.37, 300), o(2, '11', 5, 'completed', 100, 107), o(3, '11', 5, 'cancelled', 100, 107), o(4, '11', 5, 'draft', 100, 107), o(5, '11', 0, 'confirmed', 500, 535)];
  T.sales_orders[1].sale_by = 'U2'; T.sales_orders[4].sale_by = 'admin:boss';
  const it = (id, order, pid, qty, unit, lt, free) => ({ record_id: id, order_id: order, product_id: pid, qty: qty, unit_code: unit, base_qty: qty, line_total: lt, line_discount: 0, is_free: free || 0 });
  T.order_items = [it(1, 1, 101, 1, 'PK', 100), it(2, 1, 101, 1, 'PK', 100), it(3, 1, 102, 1, 'CT', 100),
                   it(4, 2, 101, 2, 'CT', 107), it(5, 2, 102, 1, 'PC', 0, 1), it(6, 3, 101, 9, 'CT', 107), it(7, 4, 101, 9, 'CT', 107),
                   it(8, 5, 101, 1, 'CT', 107)];   // บิล 5: บรรทัดหาย (หัวบิล 500 แต่บรรทัดรวม 100)
  const d = ctx.getBlitzSalesDetail(DIRD, {});
  eq('ผู้อำนวยการเปิดได้ · นับ 3 บิล (ไม่รวมยกเลิก/ร่าง) · 6 แถว', [d.success, d.bills, d.rows.length], [true, 3, 6]);
  eq('เรียงตามทีม A ก่อน B', d.rows.map(r => r.docNo), ['SO-2', 'SO-2', 'SO-5', 'SO-1', 'SO-1', 'SO-1']);
  const r0 = d.rows[0];
  eq('ครบทุกคอลัมน์ที่ขอ', [r0.team, r0.docNo, r0.date, r0.shopName, r0.shopCode, r0.district, r0.province, r0.productCode, r0.productName, r0.qty, r0.unit, r0.net],
    ['Team A', 'SO-2', '2026-11-29', 'ร้านทดสอบ', 'C0005', 'เมืองชลบุรี', 'ชลบุรี', '10101', 'สินค้า A', 2, 'ลัง', 100]);
  eq('★ ผู้บันทึก = ชื่อจาก sale_by (พนักงาน / แอดมินเปิดแทน / ไม่ระบุ)', [d.rows[0].recordedBy, d.rows[2].recordedBy, d.rows[3].recordedBy], ['ผู้ป้อนบิล A', '[แอดมิน] หัวหน้า', '(ไม่ระบุ)']);
  eq('ของแถมเป็นแถวยอด 0', [d.rows[1].free, d.rows[1].net], [true, 0]);
  eq('ไม่ระบุร้าน = ลูกค้าทั่วไป · ร้านไม่มีอำเภอ = ว่าง ไม่เดา', [d.rows[2].shopName, d.rows[3].district, d.rows[3].province, d.rows[3].address], ['ลูกค้าทั่วไป', '', '', 'หน้าตลาด']);
  eq('★ เศษปัดลงบรรทัดสุดท้าย — ผลรวมใบ = ยอดก่อนภาษีบนบิลเป๊ะ', d.rows.slice(3).map(r => r.net), [93.46, 93.46, 93.45]);
  eq('★ ต่างเกินเศษปัด = ไม่กลบ นับเป็นบิลผิดปกติ', [d.mismatchBills, d.rows[2].net], [1, 100]);
  // ── อำเภอ/จังหวัดจากพิกัด ──
  eq('ไม่มีพิกัด = ไม่ถามแผนที่ ปล่อยว่าง', [geo.calls, d.gpsRows, d.rows[3].district], [0, 0, '']);
  C.provinces = [{ id: '20', name: 'ชลบุรี' }]; C.districts = [{ id: '2001', name: 'อ.เมืองชลบุรี', province_id: '20' }];
  C.customers[1].lat = 13.36; C.customers[1].lng = 100.98;          // ร้านเปิดสด (บิล 1) มีพิกัดร้าน
  T.sales_orders[4].lat = 13.15; T.sales_orders[4].lng = 100.93;    // ลูกค้าทั่วไป (บิล 5) มีแต่พิกัดตอนบันทึกบิล
  const g0 = ctx.getBlitzSalesDetail(DIRD, { refresh: true });
  eq('★ คำขอปกติไม่ถามแผนที่ (ตอบหน้าจอก่อน) แจ้งจุดค้าง', [geo.calls, g0.geoPending, g0.gpsRows], [0, 2, 0]);
  const g1 = ctx.getBlitzSalesDetail(DIRD, { geo: true });
  const shop = g1.rows.find(r => r.docNo === 'SO-1'), walk = g1.rows.find(r => r.docNo === 'SO-5'), reg = g1.rows.find(r => r.docNo === 'SO-2');
  eq('★ ร้านเปิดสด: จากพิกัดร้าน สะกดตามตารางอ้างอิง', [shop.district, shop.province, shop.areaFromGps], ['อ.เมืองชลบุรี', 'ชลบุรี', true]);
  eq('★ ลูกค้าทั่วไป: จากพิกัดตอนบันทึกบิล · อำเภอที่ไม่มีในตารางใช้ชื่อจากแผนที่ในรูปเดียวกัน', [walk.district, walk.province], ['อ.ศรีราชา', 'ชลบุรี']);
  eq('ร้านที่ทะเบียนมีครบ ไม่ถูกแตะ', [reg.areaFromGps, reg.province], [false, 'ชลบุรี']);
  eq('นับแถวที่มาจากพิกัด · ถามแผนที่จุดละครั้งเดียว (ไม่ใช่ต่อบรรทัด)', [g1.gpsRows, g1.geoPending, geo.calls], [4, 0, 2]);
  const c1 = ctx.getBlitzSalesDetail(DIRD, {});
  eq('★ เปิดซ้ำได้จาก cache ทั้งรายงาน (รวมอำเภอที่หาแล้ว)', [c1.cached, c1.gpsRows, geo.calls], [true, 4, 2]);
  const c2 = ctx.getBlitzSalesDetail(DIRD, { refresh: true });
  eq('★ refresh คำนวณใหม่ ใช้พิกัดที่จำไว้ ไม่ถามแผนที่ซ้ำ', [!!c2.cached, c2.gpsRows, geo.calls], [false, 4, 2]);
  eq('แคมเปญที่จบแล้ว/ไม่ได้แข่งอยู่ จำนานกว่า', repCache.ttl, 1800);
  eq('cache ไม่ข้ามสิทธิ์', ctx.getBlitzSalesDetail('U2', {}).notViewer, true);
  Object.keys(geoStore).forEach(k => delete geoStore[k]); geo.fail = true; dropRep();
  const g2 = ctx.getBlitzSalesDetail(DIRD, { geo: true });
  eq('★ แผนที่ล้ม/โควตาหมด: รายงานยังออก แจ้งจำนวนจุดค้าง ไม่จำผลว่าง', [g2.success, g2.rows.length, g2.geoPending, Object.keys(geoStore).length], [true, 6, 2, 0]);
  ctx.PropertiesService = keepProps;
  eq('ผลรวมท้าย = ผลรวมรายแถว', d.total, Math.round(d.rows.reduce((a, r) => a + r.net, 0) * 100) / 100);
  eq('★ คนที่ไม่ใช่ผู้อำนวยการดูไม่ได้', ctx.getBlitzSalesDetail('U2', {}).notViewer, true);
  eq('action อยู่ในกลุ่มตัวตน LINE ที่ยืนยันแล้ว + ผ่านตัวจัดเส้นทาง', [ctx.BLITZ_VIEWER_ACTION_MAP.getBlitzSalesDetail, ctx._handleBlitzViewerCore(DIRD, 'getBlitzSalesDetail', {}).success], [1, true]);
  // ── แท็บร้านเยี่ยม ──
  const keepProps2 = ctx.PropertiesService;
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'uat', getProperties: () => ({}), setProperty: () => {} }) };
  C.blitz_members = [{ campaign_id: 1, team_id: 11, role: 'seller', line_user_id: 'U2' }, { campaign_id: 1, team_id: 12, role: 'member', line_user_id: 'U7' }];
  C.customers.push({ record_id: 50, name: 'ร้านแวะดู', customer_code: 'C0050', district_id: '2001', province_id: '20', address: 'ริมถนน' });
  C.customer_requests = [
    { record_id: 1, tenant_id: 'T1', status: 'pending', requested_by: 'U2', requested_at: '2026-11-29 11:00:00', name: 'ร้านใหม่รออนุมัติ', address: 'ซอย 1', note: 'สนใจ', lat: '', lng: '' },
    { record_id: 2, tenant_id: 'T1', status: 'rejected', requested_by: 'U2', requested_at: '2026-11-29 12:00:00', name: 'ตีกลับ' },
    { record_id: 3, tenant_id: 'T1', status: 'approved', requested_by: 'U2', requested_at: '2026-11-29 08:00:00', customer_id: 5, name: 'ร้านนี้ซื้อแล้ว' }];
  T.visits = [
    { record_id: 1, line_user_id: 'U2', customer_id: 50, check_in_at: '2026-11-29 09:30:00' },
    { record_id: 2, line_user_id: 'U2', customer_id: 50, check_in_at: '2026-11-30 10:00:00' },
    { record_id: 3, line_user_id: 'U2', customer_id: 5, check_in_at: '2026-11-29 09:00:00' },    // ซื้อแล้ว (บิล 2 ทีม A)
    { record_id: 4, line_user_id: 'U7', customer_id: 5, check_in_at: '2026-11-29 13:00:00' },    // ★ ทีม B ไม่ได้ขายร้านนี้ → เป็นร้านเยี่ยมของทีม B
    { record_id: 5, line_user_id: 'U2', customer_id: 50, check_in_at: '2026-11-20 10:00:00' }];  // ก่อนแคมเปญ
  T.visit_notes = [{ visit_id: 2, note: 'นัดสั่งรอบหน้า', created_at: '2026-11-30 10:01:00' }, { visit_id: 3, note: 'ไม่เกี่ยว', created_at: '2026-11-29 09:01:00' }];
  const vd = ctx.getBlitzSalesDetail(DIRD, { refresh: true });
  eq('★ ร้านเยี่ยม = เปิดใหม่∪เช็คอิน ลบร้านที่ทีมนั้นซื้อแล้ว · ตีกลับ/ก่อนแคมเปญไม่นับ', vd.visits.map(v => [v.team, v.shopName]), [['Team A', 'ร้านแวะดู'], ['Team A', 'ร้านใหม่รออนุมัติ'], ['Team B', 'ร้านทดสอบ']]);
  const v0 = vd.visits[0], v1 = vd.visits[1];
  eq('ร้านเดียวกันแถวเดียว: ครั้งแรก + จำนวนเช็คอิน + หมายเหตุ + พื้นที่จากทะเบียน', [v0.date, v0.time, v0.checkins, v0.source, v0.note, v0.district, v0.recordedBy], ['2026-11-29', '09:30', 2, 'เช็คอิน', 'นัดสั่งรอบหน้า', 'อ.เมืองชลบุรี', 'ผู้ป้อนบิล A']);
  eq('ร้านเปิดใหม่ที่ยังไม่มีในทะเบียน ใช้ข้อมูลจากคำขอ', [v1.source, v1.isNew, v1.checkins, v1.note, v1.address, v1.shopCode], ['เปิดร้านใหม่', true, 0, 'สนใจ', 'ซอย 1', '']);
  const dash = ctx.getBlitzDashboardAdmin(session, { campaignId: 1, refresh: true });
  eq('★★ จำนวนแถวต่อทีม = ตัวเลข "ร้านเยี่ยม" บนแดชบอร์ด', dash.teams.map(x => [x.code, x.visitShops]), [['A', vd.visits.filter(v => v.teamId === '11').length], ['B', vd.visits.filter(v => v.teamId === '12').length]]);
  ctx.PropertiesService = keepProps2;
  ctx._orderVat = keepVat;

  // ตัวสร้าง CSV ฝั่งหน้าจอ — ดึงโค้ดจริงมารัน
  const mob = fs.readFileSync(path.join(__dirname, '..', 'frontend-mobile', 'index.html'), 'utf8');
  const code = mob.slice(mob.indexOf('const REP_COLS'), mob.indexOf('function repCanShare')) + mob.slice(mob.indexOf('function repCell'), mob.indexOf('function repFileName'));
  const csv = vm.runInNewContext(code + '; repCsvText();', { REP: { r: { rows: [Object.assign({}, r0, { shopName: '=ร้าน "ก", ข' })] } }, $: () => ({ value: '' }) });
  const lines = csv.split('\r\n');
  eq('CSV มี BOM + หัวคอลัมน์ตามลำดับที่ขอ', [csv.charCodeAt(0), lines[0].slice(1).split(',').slice(0, 13).join('|')],
    [0xFEFF, 'ทีม|ผู้บันทึก|เลขเอกสาร|วันที่|ชื่อร้าน|รหัสร้าน|อำเภอ|จังหวัด|รหัสสินค้า|ชื่อสินค้า|จำนวนขาย|หน่วยนับ|ราคาขายสุทธิ (ก่อนภาษี)']);
  eq('★ ครอบเครื่องหมายคำพูด/จุลภาค + กันสูตร Excel · ตัวเลขไม่คั่นหลักพัน', [lines[1].includes('"\'=ร้าน ""ก"", ข"'), lines[1].includes(',100.00,')], [true, true]);
  // เรียงซ้อนชั้น + ตัวกรอง — รันโค้ดจริงของหน้าจอ
  const els = {}, el = id => els[id] || (els[id] = { value: '' });
  const ui = { REP: { r: null, sort: [] }, $: el, repRender: () => {} };
  vm.createContext(ui);
  vm.runInContext(code + '; this.F = repFilterSort; this.S = repSort; this.X = repReset; this.R = repRows;', ui);
  const mkr = (team, date, doc, pcode, qty, net, district) => ({ teamId: team, team: 'Team ' + team, docNo: doc, date: date, shopName: 'ร้าน' + doc, shopCode: '', district: district || '', recordedBy: team === 'A' ? 'สมชาย' : 'สมหญิง', province: '', address: '', productCode: pcode, productName: 'p' + pcode, qty: qty, unit: 'ลัง', net: net, free: false });
  const data = [mkr('A', '2026-11-29', 'SO-9', '10', 2, 100, 'ก'), mkr('B', '2026-11-30', 'SO-10', '9', 10, 50), mkr('A', '2026-11-30', 'SO-2', '9', 1, 300, 'ข'), mkr('B', '2026-11-29', 'SO-1', '10', 3, 200, 'ก')];
  ui.REP.r = { rows: data };
  const docs = () => ui.R().map(r => r.docNo);
  eq('ไม่เรียง/ไม่กรอง = ลำดับเดิม', docs(), ['SO-9', 'SO-10', 'SO-2', 'SO-1']);
  ui.S(2); eq('เรียงเลขเอกสารตามค่าตัวเลข (SO-2 ก่อน SO-10)', docs(), ['SO-1', 'SO-2', 'SO-9', 'SO-10']);
  ui.S(2); eq('กดซ้ำ = สลับทิศ', docs(), ['SO-10', 'SO-9', 'SO-2', 'SO-1']);
  ui.S(0); eq('★ กดคอลัมน์ใหม่ (ทีม) → การเรียงก่อนหน้า (เลขเอกสารมากไปน้อย) เป็นอันดับรอง', docs(), ['SO-9', 'SO-2', 'SO-10', 'SO-1']);
  ui.S(3); eq('★ ซ้อนสามชั้น: วันที่ → ทีม → เลขเอกสาร', docs(), ['SO-9', 'SO-1', 'SO-2', 'SO-10']);
  eq('ลำดับชั้นการเรียง', ui.REP.sort.map(s => [s.i, s.dir]), [[3, 1], [0, 1], [2, -1]]);
  ui.REP.sort = []; ui.S(10); eq('จำนวนเรียงแบบตัวเลข (2 < 10)', ui.R().map(r => r.qty), [1, 2, 3, 10]);
  ui.REP.sort = []; ui.S(12); eq('ราคาเรียงแบบตัวเลข', ui.R().map(r => r.net), [50, 100, 200, 300]);
  ui.REP.sort = []; ui.S(6); const up = ui.R().map(r => r.district); ui.S(6);
  eq('ช่องว่างอยู่ท้ายทั้งขาขึ้นและขาลง', [up, ui.R().map(r => r.district)], [['ก', 'ก', 'ข', ''], ['ข', 'ก', 'ก', '']]);
  ui.REP.sort = [];
  el('rep-by').value = 'สมหญิง'; eq('★ กรองผู้บันทึก', docs(), ['SO-10', 'SO-1']); el('rep-by').value = '';
  el('rep-team').value = 'A'; eq('กรองทีม', docs(), ['SO-9', 'SO-2']);
  el('rep-product').value = '9'; eq('กรองทีม + รหัสสินค้า', docs(), ['SO-2']);
  el('rep-team').value = ''; el('rep-product').value = ''; el('rep-from').value = '2026-11-30'; el('rep-to').value = '2026-11-30';
  eq('กรองช่วงวันที่', docs(), ['SO-10', 'SO-2']);
  el('rep-from').value = ''; el('rep-to').value = ''; el('rep-district').value = '__none'; eq('กรองร้านไม่ระบุอำเภอ', docs(), ['SO-10']);
  el('rep-district').value = ''; el('rep-q').value = 'so-1'; eq('ค้นหาเลขเอกสาร (ไม่สนตัวพิมพ์)', docs(), ['SO-10', 'SO-1']);
  ui.S(2); eq('★ CSV ได้ตามที่กรองและเรียงบนจอ', vm.runInContext('repCsvText()', ui).split('\r\n').slice(1, -1).map(l => l.split(',')[2]), ['SO-1', 'SO-10']);
  ui.X(); eq('ล้าง = กลับมาครบและลำดับเดิม', docs(), ['SO-9', 'SO-10', 'SO-2', 'SO-1']);
  eq('ลิงก์ตรง ?go=blitzreport: ตรวจสิทธิ์ก่อนเปิดรายงาน · ไม่มีสิทธิ์โชว์ LINE User ID', [/go === 'blitzreport'/.test(mob), /repOpen\(dl\.c \|\| '', \{ fromLink: true \}\)/.test(mob), /esc\(ME\.lineUserId\)/.test(mob)], [true, true, true]);
  const vui = { REP: { r: { rows: [], visits: [{ teamId: '1', team: 'Team A', recordedBy: 'ก', date: '2026-11-29', time: '09:00', shopName: 'ร้าน ข', checkins: 2, note: 'นัด', district: 'x' }, { teamId: '1', team: 'Team A', recordedBy: 'ข', date: '2026-11-29', time: '08:00', shopName: 'ร้าน ก', checkins: 10, note: '', district: '' }] }, sort: [], sorts: {}, tab: 'sales' }, els: {} };
  vui.$ = id => vui.els[id] || (vui.els[id] = { value: '' }); vui.repRender = () => {}; vm.createContext(vui);
  vm.runInContext(code + '; this.R = repRows; this.S = repSort; this.TAB = repTab;', vui);
  vui.els['rep-product'] = { value: '10185' };
  vui.TAB('visits');
  eq('★ แท็บร้านเยี่ยม: ตัวกรองสินค้าของแท็บขายไม่มีผล', vui.R().map(r => r.shopName), ['ร้าน ข', 'ร้าน ก']);
  vui.S(9); eq('เรียงจำนวนเช็คอินแบบตัวเลข', vui.R().map(r => r.checkins), [2, 10]);
  const vcsv = vm.runInContext('repCsvText()', vui).split('\r\n');
  eq('CSV ของแท็บร้านเยี่ยมใช้คอลัมน์ของตัวเอง', [vcsv[0].slice(1).split(',').slice(0, 5).join('|'), vcsv.length], ['ทีม|ผู้บันทึก|วันที่|เวลา|ชื่อร้าน', 4]);
  vui.TAB('sales'); eq('★ การเรียงจำแยกต่อแท็บ', [vui.REP.sort.length, (vui.TAB('visits'), vui.REP.sort[0].i)], [0, 9]);
  eq('เมนูผู้อำนวยการมีปุ่มเปิดรายงาน', /repOpen\('" \+ esc\(c\.id\)/.test(mob), true);
}

// ═══ กราฟสรุปหน้าแรก (blitz_chart) — 30 พ.ย. 2026 ═══
console.log('\n── กราฟสรุปหน้าแรก (blitz_chart) ──');
reset();
const CHART_HEAD = ['record_id','campaign_id','campaign_name','tenant_id','running','start_date','end_date','team_id','code','name','shops','new_shops','visit_shops','sales','bills','updated_at'];
C.blitz_chart = []; C.blitz_dash = [];
const DASH_HEAD = ['record_id','campaign_id','updated_at','payload'];
const sheetOf = (n, head) => ({
  __name: n, getLastColumn: () => head.length, getLastRow: () => 1 + C[n].length, getMaxRows: () => 1000,
  getRange: (r0, c0, nr) => ({
    getValues: () => [head],
    setValues: vals => vals.forEach((v, i) => { const o = {}; head.forEach((h, j) => { o[h] = v[j]; }); C[n][r0 - 2 + i] = o; }),
    clearContent: () => { C[n].splice(r0 - 2, nr); }
  })
});
ctx.centralSheet = n => n === 'blitz_chart' ? sheetOf(n, CHART_HEAD) : n === 'blitz_dash' ? sheetOf(n, DASH_HEAD) : { __name: n };
ctx.centralInvalidate = () => {};
const store = {};
ctx.CacheService = { getScriptCache: () => ({ get: k => (store[k] === undefined ? null : store[k]), put: (k, v) => { store[k] = v; }, remove: k => { delete store[k]; } }) };
const realNow = () => new Date(Date.now() + 7 * 3600e3).toISOString().replace('T', ' ').substring(0, 19);   // เวลาไทยตอนนี้ — ให้ updated_at "สด" จริง
ctx.nowStr = realNow;
C.tenants.push({ tenant_id: 'T2', name: 'ศูนย์สอง', is_active: 'TRUE' }, { tenant_id: 'T3', name: 'ศูนย์สาม', is_active: 'TRUE' });
let cr = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แข่ง T1', startDate: '2026-10-01', endDate: '2026-10-05' });
const cc1 = String(cr.id);
cr = ctx.saveBlitzCampaign(session, { tenantId: 'T2', name: 'แข่ง T2', startDate: '2026-10-01', endDate: '2026-10-05' });
const cc2 = String(cr.id);
const cA = C.blitz_teams.find(t => String(t.campaign_id) === cc1 && t.code === 'A');
const cOrd = (id, team, ex, cust) => ({ record_id: id, order_code: 'SO-' + id, campaign_id: cc1, team_id: String(team), created_at: '2026-10-02 09:00:00', customer_id: cust, subtotal_ex_vat: ex, status: 'confirmed' });
T.sales_orders = [cOrd(1, cA.record_id, 100, 7), cOrd(2, cA.record_id, 50, 8), cOrd(3, cA.record_id, 999, 7, ), Object.assign(cOrd(4, cA.record_id, 500, 9), { status: 'cancelled' })];
T.sales_orders[2].status = 'rejected';

let builds = 0; const origBuild = ctx._bzBuildDashboard;
ctx._bzBuildDashboard = function() { builds++; return origBuild.apply(this, arguments); };
const U1 = { lineUserId: 'U-any', tenantId: 'T1' };

let rf = ctx.refreshBlitzChartSummary();
eq('สรุปได้ 2 แคมเปญ × 5 ทีม = 10 แถว', [rf.success, rf.campaigns, C.blitz_chart.length], [true, 2, 10]);
eq('ทีม A ของ T1: ร้านที่ซื้อ 2 · ยอด 150 (ก่อนภาษี) · 2 บิล — ไม่นับบิลยกเลิก/ปฏิเสธ', (() => { const a = C.blitz_chart.find(x => x.campaign_id === cc1 && x.code === 'A'); return [a.shops, a.sales, a.bills, a.running]; })(), [2, 150, 2, 1]);

builds = 0;
let g = ctx.getBlitzChart(U1, {});
eq('★ ทุกคนในตัวแทนเห็นกราฟ ไม่ต้องเป็นผู้อำนวยการ/ผู้ป้อนบิล', [g.success, g.show, g.campaign.id, g.campaign.running], [true, true, cc1, true]);
eq('  ทีม A–E ครบ เรียงตามรหัส + ตัวเลขตรงกับสรุป', [g.teams.map(t => t.code).join(''), g.teams[0].shops, g.teams[0].sales, g.teams[0].bills], ['ABCDE', 2, 150, 2]);
eq('★ ตอนสรุปยังสดอยู่ แอปอ่านตารางสรุปอย่างเดียว ไม่คำนวณแดชบอร์ดใหม่ (นี่คือที่มาของความเร็ว)', builds, 0);
const g2 = ctx.getBlitzChart({ lineUserId: 'U-x', tenantId: 'T2' }, {});
eq('★ ตัวแทนอื่นเห็นเฉพาะแคมเปญของตัวเอง ไม่เห็นยอดของ T1', [g2.show, g2.campaign.id, g2.teams.reduce((a, t) => a + t.sales, 0)], [true, cc2, 0]);
eq('ตัวแทนที่ไม่มีแคมเปญ = show:false (หน้าจอซ่อนกราฟ)', ctx.getBlitzChart({ lineUserId: 'U-y', tenantId: 'T3' }, {}), { success: true, show: false });

// ★ พนักงานฝั่งบริษัท (TNKI) ต้องเห็นกราฟของแคมเปญตัวแทน — บั๊กจริงบน prod: กรองตามตัวแทนอย่างเดียวแล้วบัญชี TNKI ไม่เห็นเลย
const gCo = ctx.getBlitzChart({ lineUserId: 'U-co', tenantId: 'TNKI' }, {});
eq('★ พนักงานฝั่งบริษัท (สังกัด TNKI) เห็นกราฟของแคมเปญตัวแทน', [gCo.show, !!gCo.campaign], [true, true]);
eq('  สังกัดว่างก็เห็น', ctx.getBlitzChart({ lineUserId: 'U-co2', tenantId: '' }, {}).show, true);
C.blitz_members.push({ record_id: 900, campaign_id: cc1, team_id: '', line_user_id: 'U-dir', name: 'ผอ.', role: 'director' });
eq('★ ผู้อำนวยการของแคมเปญเห็นกราฟของแคมเปญนั้นแม้สังกัดตัวแทนอื่น', ctx.getBlitzChart({ lineUserId: 'U-dir', tenantId: 'T3' }, {}).campaign.id, cc1);
eq('  คนสังกัดตัวแทนอื่นที่ไม่ใช่ผู้อำนวยการยังไม่เห็น', ctx.getBlitzChart({ lineUserId: 'U-z', tenantId: 'T3' }, {}).show, false);

// สรุปเก่าเกิน (trigger ตาย) → สรุปสดให้เองในคำขอนั้น
C.blitz_chart.forEach(x => { x.updated_at = '2000-01-01 00:00:00'; });
builds = 0;
g = ctx.getBlitzChart(U1, {});
ok('★ สรุปเก่าเกิน 12 นาที → สรุปสดให้เอง (ไม่พึ่ง trigger) แล้วได้ข้อมูลใหม่', builds > 0 && g.asOf > '2020', { builds, asOf: g.asOf });
C.blitz_chart.forEach(x => { x.updated_at = '2000-01-01 00:00:00'; });
builds = 0;
g = ctx.getBlitzChart(U1, {});
eq('  ซ้ำภายในนาทีเดียวไม่สรุปสดซ้ำ (กัน trigger ตายแล้วทุกคำขอสรุปใหม่) · ยังตอบข้อมูลได้', [builds, g.show], [0, true]);
// ตารางว่างเปล่า (ยังไม่เคยสรุป)
C.blitz_chart.length = 0; delete store.bzchart_inline;
g = ctx.getBlitzChart(U1, {});
eq('ตารางว่างเปล่า → สรุปให้เองครั้งแรก', [g.show, C.blitz_chart.length], [true, 10]);

// แคมเปญที่จบแล้ว
const camp1 = C.blitz_campaigns.find(c => String(c.record_id) === cc1);
camp1.end_date = '2026-10-01';
delete store.bzchart_inline;
g = ctx.getBlitzChart(U1, {});
eq('จบเมื่อวาน → ยังโชว์ผลสุดท้าย (running:false)', [g.show, g.campaign.running], [true, false]);
camp1.end_date = '2026-09-25';
eq('จบเกิน 3 วัน → ไม่โชว์', ctx.getBlitzChart(U1, {}).show, false);
camp1.end_date = '2026-10-05'; camp1.status = 'closed';
eq('แคมเปญที่ปิดแล้ว → ไม่โชว์', ctx.getBlitzChart(U1, {}).show, false);
rf = ctx.refreshBlitzChartSummary();
eq('★ สรุปรอบถัดไปล้างแถวของแคมเปญที่ไม่ต้องโชว์แล้ว (ไม่มีแถวค้าง)', [rf.campaigns, C.blitz_chart.length, C.blitz_chart.every(x => x.campaign_id === cc2)], [1, 5, true]);

// trigger ทุก 5 นาที
let triggers = [{ getHandlerFunction: () => 'scheduledExternalSalesImport' }];
ctx.ScriptApp = {
  getProjectTriggers: () => triggers.slice(), deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
  newTrigger: h => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => { triggers.push({ getHandlerFunction: () => h, mins: n }); } }) }) })
};
ctx.installBlitzChartTrigger(); ctx.installBlitzChartTrigger();
const mine = triggers.filter(t => t.getHandlerFunction() === 'refreshBlitzChartSummary');
eq('★ ตั้ง trigger ทุก 5 นาที · รันซ้ำไม่ซ้อน', [mine.length, mine[0].mins], [1, 5]);
eq('  ไม่แตะ trigger ของงานอื่น', triggers.some(t => t.getHandlerFunction() === 'scheduledExternalSalesImport'), true);
eq('  เอาออกได้', [ctx.removeBlitzChartTrigger().removed, triggers.length], [1, 1]);
eq('action ลงทะเบียนใน ACTION_MAP (แอปมือถือของพนักงานที่อนุมัติแล้ว ไม่ใช่กลุ่มผู้อำนวยการ)', /getBlitzChart:\s+getBlitzChart/.test(B('05_router.gs')) && !ctx.BLITZ_VIEWER_ACTION_MAP.getBlitzChart, true);


// ═══ แดชบอร์ดอ่านจากตารางสรุป (blitz_dash) — 30 พ.ย. 2026 ═══
console.log('\n── แดชบอร์ดอ่านจากตารางสรุป (blitz_dash) ──');
camp1.end_date = '2026-10-05'; camp1.status = 'active';
delete store.bzchart_inline; Object.keys(store).forEach(k => { if (/^bzdash/.test(k)) delete store[k]; });
rf = ctx.refreshBlitzChartSummary();
eq('★ รอบสรุปเขียนแดชบอร์ดเต็มรูปด้วย: 1 แถวต่อแคมเปญ', [C.blitz_dash.length, C.blitz_dash.map(r => r.campaign_id).sort().join()], [2, [cc1, cc2].sort().join()]);
eq('  payload เป็น JSON แดชบอร์ดเต็ม (5 ทีม · มียอดรวม)', (() => { const o = JSON.parse(C.blitz_dash.find(r => r.campaign_id === cc1).payload); return [o.teams.length, o.totals.sales]; })(), [5, 150]);

builds = 0;
let dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('★ เปิดแดชบอร์ดปกติ อ่านจากตารางสรุป ไม่คำนวณสด (นี่คือที่มาของความเร็ว)', [dd.success, dd.fromSummary, builds], [true, true, 0]);
eq('  ตัวเลขเท่ากับที่คำนวณสดเป๊ะ (ทีม A ยอด 150 · 2 ร้าน · 2 บิล)', (() => { const a = dd.teams.find(t => t.code === 'A'); return [a.sales, a.shops, a.bills, dd.totals.sales]; })(), [150, 2, 2, 150]);
eq('  ผู้อำนวยการก็ได้จากสรุปเหมือนกัน (getBlitzDashboard)', (() => {
  C.blitz_members.push({ record_id: 9001, campaign_id: cc1, team_id: '', line_user_id: 'U-dir9', name: 'ผอ.', role: 'director' });
  builds = 0; const r = ctx.getBlitzDashboard('U-dir9', {}); return [r.success, r.fromSummary, builds, r.campaigns.length];
})(), [true, true, 0, 1]);

builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1, refresh: true });
eq('ปุ่มรีเฟรช (refresh:true) = คำนวณสดเสมอ ไม่ใช้สรุป', [dd.success, !!dd.fromSummary, builds > 0], [true, false, true]);

// แก้ทีม → สรุปเก่าถูกเมิน จนกว่ารอบสรุปถัดไป
const sleep = ms => { const t = Date.now() + ms; while (Date.now() < t); };
sleep(1100);
const sv = ctx.saveBlitzTeam(session, { id: cA.record_id, targetSales: 777 });
builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('★ แก้เป้าทีมแล้ว แดชบอร์ดไม่โชว์ของเดิมจากสรุป — คิดสดและเห็นเป้าใหม่ทันที', [sv.success, !!dd.fromSummary, builds > 0, dd.teams.find(t => t.code === 'A').targetSales], [true, false, true, 777]);
sleep(1100);
delete store.bzdash_dirty_x;
ctx.refreshBlitzChartSummary();
builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('  รอบสรุปถัดไปเขียนใหม่แล้ว → กลับมาอ่านจากสรุปได้ และมีเป้าใหม่', [dd.fromSummary, builds, dd.teams.find(t => t.code === 'A').targetSales], [true, 0, 777]);

// ถอด/เพิ่มสมาชิกก็ทำให้สรุปเก่าเช่นกัน
sleep(1100);
ctx.saveBlitzMember(session, { campaignId: cc1, teamId: String(cA.record_id), role: 'member', name: 'สมาชิกใหม่' });
builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('เพิ่มสมาชิกทีม → คิดสด เห็นชื่อใหม่ทันที', [!!dd.fromSummary, dd.teams.find(t => t.code === 'A').members.indexOf('สมาชิกใหม่') >= 0], [false, true]);

// สรุปเก่าเกิน → คิดสด
sleep(1100);
ctx.refreshBlitzChartSummary();
C.blitz_dash.forEach(r => { r.updated_at = '2000-01-01 00:00:00'; });
builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('สรุปเก่าเกิน 12 นาที (trigger ตาย) → คิดสดเอง ไม่โชว์ของเก่า', [!!dd.fromSummary, builds > 0, dd.success], [false, true, true]);
// ตารางว่าง/ไม่มีแถวของแคมเปญนี้
C.blitz_dash.length = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('ตารางสรุปว่าง → คิดสดเหมือนเดิม ไม่พัง', [dd.success, !!dd.fromSummary, dd.teams.length], [true, false, 5]);
// ใหญ่เกินเซลล์ → ไม่เก็บ payload (ว่าง) แล้วคิดสด
sleep(1100);
const maxWas = ctx.BZ_DASH_MAX; ctx.BZ_DASH_MAX = 50;
ctx.refreshBlitzChartSummary();
ctx.BZ_DASH_MAX = maxWas;
eq('★ ใหญ่เกินเซลล์ 50,000 ตัวอักษร → ไม่เขียนแดชบอร์ดลงเซลล์ (ไม่ให้ชีตตัดทิ้งครึ่งๆ) · กราฟยังได้ครบ', [C.blitz_dash.every(r => r.payload === ''), C.blitz_chart.length > 0], [true, true]);
builds = 0;
dd = ctx.getBlitzDashboardAdmin(session, { campaignId: cc1 });
eq('  แล้วผู้ใช้ยังเห็นแดชบอร์ด (คิดสด)', [dd.success, !!dd.fromSummary, builds > 0], [true, false, true]);
eq('การเขียน blitz_dash ล้มเหลวต้องไม่ทำให้กราฟเสีย', (() => {
  const orig = ctx.centralSheet; ctx.centralSheet = n => { if (n === 'blitz_dash') throw new Error('boom'); return orig(n); };
  sleep(1100); const r = ctx.refreshBlitzChartSummary(); ctx.centralSheet = orig; return [r.success, C.blitz_chart.length > 0];
})(), [true, true]);


// ═══ ตรวจราคาบิลแคมเปญ (auditBlitzBillPrices) — 1 ธ.ค. 2026 ═══
console.log('\n── ตรวจราคาบิลแคมเปญ ──');
reset();
{
  C.tenants.push({ tenant_id: 'T1', name: 'ศูนย์หนึ่ง', is_active: 'TRUE' });
  const cr = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แข่ง', startDate: '2026-11-29', endDate: '2026-11-30' });
  const cid = String(cr.id), tm = C.blitz_teams.find(t => String(t.campaign_id) === cid && t.code === 'A');
  C.customers = [{ record_id: 10, name: 'ร้านมีกลุ่ม', group_id: 8 }, { record_id: 11, name: 'ร้านไม่มีกลุ่ม', group_id: '' }];
  const mkO = (id, cust, st, total, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: cid, team_id: String(tm.record_id), customer_id: cust, status: st,
    total: total, payment_method: 'cash', created_at: '2026-11-29 10:0' + id + ':00', paid_amount: 0, tax_invoice_no: '' }, extra || {});
  T.sales_orders = [
    mkO(1, 10, 'accepted', 1100),
    mkO(2, 0, 'accepted', 1200),
    mkO(3, 11, 'completed', 1200, { paid_amount: 1200, tax_invoice_no: 'TAX-1' }),
    mkO(4, 0, 'cancelled', 1200), mkO(5, 0, 'draft', 1200),
    Object.assign(mkO(6, 0, 'accepted', 1200), { campaign_id: '' }),
    mkO(7, 0, 'confirmed', 1200)                    // รออนุมัติ ยังไม่ออกเอกสาร → ให้ศูนย์กดรับงานก่อน
  ];
  T.order_items = [1, 2, 3, 4, 5, 6, 7].map(i => ({ order_id: i, product_id: 101, qty: 1, unit_code: 'CT', is_free: 0 }))
    .concat([{ order_id: 2, product_id: 999, qty: 5, unit_code: 'PK', is_free: 1 }]);
  let sawFree = false;
  ctx._priceSaleCart = (cust, raw, pay, isVan, opts) => {
    if (raw.some(r => r.productId === '999')) sawFree = true;
    if (!(opts && opts.forceCash && opts.tenantId === 'T1')) return { success: false, message: 'ต้องคิดแบบ BLITZ' };
    return { success: true, calc: { total: 1100 } };
  };
  const r = ctx.auditBlitzBillPrices(session, { campaignId: cid });
  eq('ตรวจเฉพาะบิลแคมเปญที่ไม่ใช่ร่าง/ยกเลิก (4 ใบ)', r.checked, 4);
  eq('★ เจอ 3 ใบที่ราคาไม่ตรง (ลูกค้าทั่วไป + ร้านไม่มีกลุ่ม) ไม่นับใบที่ถูกแล้ว', r.bills.map(b => b.code), ['SO-2', 'SO-3', 'SO-7']);
  eq('ผลต่างเป็นบวก = เก็บเกิน · รวมยอด', [r.bills[0].gap, r.bills[1].gap, r.totalGap], [100, 100, 300]);
  eq('★ อนุมัติแล้ว/ยังรออนุมัติ (ไม่มีเอกสาร ไม่มีเงิน) → edit ทั้งคู่ · ที่ออกใบ/รับเงินแล้ว → note', r.bills.map(b => b.fixPath), ['edit', 'note', 'edit']);
  eq('ระบุว่าเป็นลูกค้าทั่วไป / ร้านไม่มีกลุ่ม', [r.bills[0].noShop, r.bills[1].noGroup], [true, true]);
  eq('ของแถมไม่ถูกส่งไปคิดราคาซ้ำ', sawFree, false);
  eq('นับใบที่แก้ได้', r.editable, 2);
  eq('อ่านอย่างเดียว ไม่แก้ยอดบิลเดิม', T.sales_orders.map(o => o.total).join(), '1100,1200,1200,1200,1200,1200,1200');
  eq('router ลงทะเบียน action', /auditBlitzBillPrices:\s*auditBlitzBillPrices/.test(B('05_router.gs')), true);
  ctx._priceSaleCart = (cust, raw) => ({ success: false, message: 'ไม่มีราคาสำหรับสินค้านี้' });
  const r2 = ctx.auditBlitzBillPrices(session, { campaignId: cid });
  eq('คิดราคาใหม่ไม่ได้ = รายงานไว้ ไม่ข้ามเงียบ', [r2.wrong, r2.bills[0].expected, !!r2.bills[0].reason], [4, null, true]);
}


// ═══ ฟังก์ชันรันจาก Apps Script editor (runAudit / runRepair) — 1 ธ.ค. 2026 ═══
console.log('\n── รันจาก editor: ตรวจ/ซ่อมราคาบิลแคมเปญ ──');
reset();
{
  C.tenants.push({ tenant_id: 'T1', name: 'ศูนย์หนึ่ง', is_active: 'TRUE' });
  const cr = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แข่ง', startDate: '2026-11-29', endDate: '2026-11-30' });
  const cid = String(cr.id), tm = C.blitz_teams.find(t => String(t.campaign_id) === cid && t.code === 'A');
  C.customers = [{ record_id: 10, name: 'ร้านมีกลุ่ม', group_id: 8 }];
  const mkO = (id, cust, st, total, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: cid, team_id: String(tm.record_id), customer_id: cust, status: st,
    total: total, payment_method: 'cash', created_at: '2026-11-29 10:0' + id + ':00', paid_amount: 0, tax_invoice_no: '' }, extra || {});
  T.sales_orders = [mkO(1, 0, 'accepted', 1200), mkO(2, 0, 'accepted', 1200), mkO(3, 0, 'completed', 1200, { paid_amount: 1200, tax_invoice_no: 'TAX-1' })];
  T.order_items = [1, 2, 3].map(i => ({ order_id: i, product_id: 101, qty: 2, unit_code: 'CT', is_free: 0 })).concat([{ order_id: 1, product_id: 999, qty: 1, unit_code: 'PK', is_free: 1 }]);
  ctx._priceSaleCart = () => ({ success: true, calc: { total: 1100 } });
  const logs = []; ctx.Logger = { log: s => logs.push(String(s)) };
  const edits = [];
  ctx.ensureTenantSheetsCurrent = () => {};
  ctx.tenantRowsWhere = (tid, tab, col, val) => (T[tab] || []).filter(r => String(r[col]) === String(val));
  ctx._withDocLock = fn => fn();
  ctx._editSalesOrderCore = (sess, payload, tid, opts) => { edits.push({ sess, payload, tid, opts }); return { success: true, total: 1100 }; };

  let r = ctx.runAuditBlitzBillPrices();
  eq('ตรวจจาก editor: เจอ 3 ใบ แก้ได้ 2 · ไม่ต้องมี session', [r.wrong, r.editable], [3, 2]);
  T.sales_orders[1].status = 'confirmed';   // ใบที่ 2 ยังรออนุมัติ → ซ่อมได้โดยไม่ต้องอนุมัติก่อน
  eq('ออก log เป็นตาราง (ลูกค้าทั่วไป / ซ่อมทาง)', [logs.some(l => /SO-1 .*ลูกค้าทั่วไป.*edit/.test(l)), logs.some(l => /SO-3 .*note/.test(l))], [true, true]);
  eq('ตรวจอย่างเดียว ไม่เรียกตัวแก้บิล', edits.length, 0);

  ctx.BZ_FIX.commit = false;
  r = ctx.runRepairBlitzBillPrices();
  eq('★ commit=false (ค่าเริ่มต้น) → บอกว่าจะซ่อมกี่ใบ แต่ไม่เขียนอะไรเลย', [r.committed, r.wouldRepair, edits.length], [false, 2, 0]);

  ctx.BZ_FIX.commit = true; ctx.BZ_FIX.onlyCode = 'SO-2';
  r = ctx.runRepairBlitzBillPrices();
  eq('★ commit=true + onlyCode → ซ่อมเฉพาะใบเดียว', [r.committed, r.repaired, edits.map(e => e.payload.id)], [true, 1, ['2']]);
  eq('ส่งไปแก้ด้วยตัวแก้ตัวเดียวกับศูนย์ · ไม่ส่งของแถม · ระบุว่าเป็นระบบแก้', [edits[0].tid, edits[0].payload.items, edits[0].sess.adminUserId], ['T1', [{ productId: '101', unitCode: 'CT', qty: 2 }], 'system:blitz-price-fix']);
  eq('★ ซ่อมใบที่ยังรออนุมัติได้เลย (ส่ง allowConfirmed) ไม่ต้องให้ศูนย์กดอนุมัติก่อน', edits[0].opts, { allowConfirmed: true });

  edits.length = 0; ctx.BZ_FIX.onlyCode = '';
  r = ctx.runRepairBlitzBillPrices();
  eq('ซ่อมทุกใบที่แก้ได้ (2 ใบ) · ใบที่ออกใบกำกับแล้วไม่แตะ', [r.repaired, edits.map(e => e.payload.id).sort()], [2, ['1', '2']]);
  ctx._editSalesOrderCore = () => ({ success: false, message: 'ของไม่พอ' });
  r = ctx.runRepairBlitzBillPrices();
  eq('ซ่อมใบไหนไม่ได้ = นับว่าไม่สำเร็จ ไม่ทำให้ทั้งรอบล้ม', [r.repaired, r.failed], [0, 2]);
  ctx.BZ_FIX.commit = false;
  ctx.Logger = { log: () => {} };
}


// ═══ ผูกบิลลูกค้าทั่วไปกับร้านที่เปิดสด (runMatchBlitzBillShops / runAssignBlitzBillShops) — 1 ธ.ค. 2026 ═══
console.log('\n── ผูกบิลลูกค้าทั่วไป ↔ ร้านที่เปิดสด ──');
reset();
{
  C.tenants.push({ tenant_id: 'T1', name: 'ศูนย์หนึ่ง', is_active: 'TRUE' });
  const cr = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แข่ง', startDate: '2026-11-29', endDate: '2026-11-30' });
  const cid = String(cr.id), tm = C.blitz_teams.find(t => String(t.campaign_id) === cid && t.code === 'A');
  C.customers = [
    { record_id: 10, customer_code: 'C10', name: 'ร้านเปิดก่อนขาย', tenant_id: 'T1', created_at: '2026-11-30 10:20:00', salesman_line_user_id: 'U1' },   // ก่อนบิล 9 นาที · คนเดียวกัน
    { record_id: 11, customer_code: 'C11', name: 'ร้านของคนอื่น', tenant_id: 'T1', created_at: '2026-11-30 10:28:00', salesman_line_user_id: 'U2' },    // ใกล้กว่าแต่คนละคน
    { record_id: 12, customer_code: 'C12', name: 'ร้านไกลเกินไป', tenant_id: 'T1', created_at: '2026-11-30 03:00:00', salesman_line_user_id: 'U1' },
    { record_id: 13, customer_code: 'C13', name: 'ร้านตัวแทนอื่น', tenant_id: 'T9', created_at: '2026-11-30 10:29:00', salesman_line_user_id: 'U1' }
  ];
  C.customer_requests = [{ customer_id: 10, requested_by: 'U1' }];
  const mkO = (id, st, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: cid, team_id: String(tm.record_id), customer_id: 0, status: st,
    total: 1100, sale_by: 'U1', payment_method: 'cash', created_at: '2026-11-30 10:29:00', paid_amount: 0, tax_invoice_no: '' }, extra || {});
  T.sales_orders = [mkO(1, 'confirmed'), mkO(2, 'cancelled'), mkO(3, 'confirmed', { customer_id: 10 }), mkO(4, 'confirmed', { tax_invoice_no: 'TAX-9' }), mkO(5, 'draft')];
  const logs = []; ctx.Logger = { log: s => logs.push(String(s)) };
  ctx.BZ_SHOP.codes = []; ctx.BZ_SHOP.map = {}; ctx.BZ_SHOP.commit = false;
  const upd = [], lg = [];
  ctx.tenantUpdate = (t, n, id, o) => { upd.push({ t, n, id, o }); const r = T[n].find(x => String(x.record_id) === String(id)); Object.assign(r, o); };
  ctx.logOrderStatus = (...a) => lg.push(a); ctx.orderPaymentStatus = () => 'unpaid'; ctx.touchCustomerLastSale = () => {}; ctx._dOnly = s => String(s).substring(0, 10);

  let r = ctx.runMatchBlitzBillShops();
  eq('หาเฉพาะบิลแคมเปญที่ยังเป็นลูกค้าทั่วไป (ไม่นับยกเลิก/ร่าง/ที่มีร้านแล้ว) → 2 ใบ', r.bills, 2);
  const c1 = r.matches.find(m => m.code === 'SO-1').candidates;
  eq('★ ร้านที่คนเปิด = คนขายบิล ขึ้นก่อน แม้เวลาห่างกว่า · ไม่มีร้านไกลเกินหน้าต่าง/ร้านของตัวแทนอื่น', c1.map(c => c.id), ['10', '11']);
  eq('บอกว่าร้านสร้างก่อนบิลกี่นาที + ยืนยันคนเดียวกัน', [c1[0].gapMin, c1[0].sameSeller, c1[1].sameSeller], [-9, true, false]);
  eq('อ่านอย่างเดียว ไม่แก้บิล', [upd.length, T.sales_orders[0].customer_id], [0, 0]);

  ctx.BZ_SHOP.windowMin = 5; r = ctx.runMatchBlitzBillShops();
  eq('หน้าต่างเวลาแคบลง → เหลือแค่ร้านที่ใกล้จริง', r.matches.find(m => m.code === 'SO-1').candidates.map(c => c.id), ['11']);
  ctx.BZ_SHOP.windowMin = 240;

  ctx.BZ_SHOP.map = { 'SO-1': 10, 'SO-3': 11, 'SO-4': 10, 'SO-1x': 10 };
  r = ctx.runAssignBlitzBillShops();
  eq('★ commit=false → ไม่เขียนอะไร · ผูกได้ 1 · ปฏิเสธ 3 (มีร้านแล้ว/ออกใบกำกับแล้ว/ไม่พบบิล)', [r.committed, r.planned, r.rejected, upd.length], [false, 1, 3, 0]);
  eq('บอกเหตุผลที่ผูกไม่ได้', [logs.some(l => /SO-3 .*มีลูกค้าแล้ว/.test(l)), logs.some(l => /SO-4 .*ออกใบกำกับภาษีแล้ว/.test(l)), logs.some(l => /SO-1x .*ไม่พบบิล/.test(l))], [true, true, true]);

  ctx.BZ_SHOP.commit = true;
  r = ctx.runAssignBlitzBillShops();
  eq('★ commit=true → ผูกเฉพาะใบที่ผ่านเงื่อนไข · ยอดบิลไม่เปลี่ยน', [r.linked, T.sales_orders[0].customer_id, T.sales_orders[0].total], [1, 10, 1100]);
  eq('ลงประวัติบิล (ใครผูก ผูกกับร้านไหน) · สถานะบิลไม่ขยับ', [lg.length, /ลูกค้าทั่วไป → C10 ร้านเปิดก่อนขาย/.test(lg[0][6]), lg[0][2], lg[0][3]], [1, true, 'confirmed', 'confirmed']);
  eq('ร้านต่างตัวแทนผูกไม่ได้', (() => { ctx.BZ_SHOP.map = { 'SO-1': 13 }; T.sales_orders[0].customer_id = 0; logs.length = 0; ctx.runAssignBlitzBillShops(); return logs.some(l => /ไม่ใช่ของตัวแทน/.test(l)); })(), true);
  ctx.BZ_SHOP.commit = false; ctx.BZ_SHOP.map = {}; ctx.Logger = { log: () => {} };
}


// ═══ จับคู่ด้วยพิกัด + เช็คอิน (นอกเหนือจากเวลาสร้างร้าน) — 1 ธ.ค. 2026 ═══
console.log('\n── จับคู่ร้านด้วยพิกัด/เช็คอิน ──');
reset();
{
  C.tenants.push({ tenant_id: 'T1', name: 'ศูนย์หนึ่ง', is_active: 'TRUE' });
  const cr = ctx.saveBlitzCampaign(session, { tenantId: 'T1', name: 'แข่ง', startDate: '2026-11-29', endDate: '2026-11-30' });
  const cid = String(cr.id), tm = C.blitz_teams.find(t => String(t.campaign_id) === cid && t.code === 'A');
  // ร้านเก่า (สร้างหลายเดือนก่อน — เวลาสร้างจับคู่ไม่ได้) · พิกัดห่างกันต่างๆ จากจุดบิล (13.7500, 100.5000)
  C.customers = [
    { record_id: 20, customer_code: 'C20', name: 'ร้านเก่าใกล้ 50ม.', tenant_id: 'T1', created_at: '2026-05-01 09:00:00', lat: 13.75045, lng: 100.5000 },
    { record_id: 21, customer_code: 'C21', name: 'ร้านเก่าห่าง 1กม.', tenant_id: 'T1', created_at: '2026-05-01 09:00:00', lat: 13.7590, lng: 100.5000 },
    { record_id: 22, customer_code: 'C22', name: 'ร้านเก่าไม่มีพิกัด (เช็คอินเจอ)', tenant_id: 'T1', created_at: '2026-05-01 09:00:00', lat: '', lng: '' },
    { record_id: 23, customer_code: 'C23', name: 'ร้านตัวแทนอื่นใกล้ 10ม.', tenant_id: 'T9', created_at: '2026-05-01 09:00:00', lat: 13.75009, lng: 100.5000 },
    { record_id: 24, customer_code: 'C24', name: 'ร้านเช็คอินคนอื่น', tenant_id: 'T1', created_at: '2026-05-01 09:00:00', lat: '', lng: '' }
  ];
  C.customer_requests = [];
  T.visits = [
    { customer_id: 22, line_user_id: 'U1', check_in_at: '2026-11-30 10:15:00' },       // คนขายคนเดียวกัน ก่อนบิล 14 นาที
    { customer_id: 24, line_user_id: 'U2', check_in_at: '2026-11-30 10:28:00' },       // คนอื่นเช็คอิน → ไม่นับ
    { customer_id: 21, line_user_id: 'U1', check_in_at: '2026-11-30 03:00:00' }        // ไกลเวลา → ไม่นับ
  ];
  const mkO = (id, extra) => Object.assign({ record_id: id, order_code: 'SO-' + id, campaign_id: cid, team_id: String(tm.record_id), customer_id: 0, status: 'confirmed',
    total: 1100, sale_by: 'U1', payment_method: 'cash', created_at: '2026-11-30 10:29:00', lat: 13.7500, lng: 100.5000 }, extra || {});
  T.sales_orders = [mkO(1), mkO(2, { lat: '', lng: '' }), mkO(3, { lat: 0, lng: 0 })];
  const logs = []; ctx.Logger = { log: s => logs.push(String(s)) };
  ctx.BZ_SHOP.codes = []; ctx.BZ_SHOP.map = {}; ctx.BZ_SHOP.commit = false;
  const r = ctx.runMatchBlitzBillShops();
  const c1 = r.matches.find(m => m.code === 'SO-1').candidates;
  eq('★ ร้านเก่าที่พิกัดใกล้ (≤150ม.) ขึ้นเป็นตัวเลือก ทั้งที่เวลาสร้างร้านจับคู่ไม่ได้', c1.some(c => c.id === '20' && c.distM <= 60), true);
  eq('ร้านที่ห่าง 1 กม. · ร้านตัวแทนอื่น ไม่เป็นตัวเลือก', c1.some(c => c.id === '21' || c.id === '23'), false);
  eq('★ ร้านที่ไม่มีพิกัดแต่คนขายคนเดียวกันเช็คอินใกล้เวลาบิล → เป็นตัวเลือก (บอกกี่นาที)', c1.find(c => c.id === '22').visitGapMin, -14);
  eq('เช็คอินของคนอื่น/ไกลเวลา ไม่นับ', c1.some(c => c.id === '24'), false);
  eq('เรียงตามคะแนน (พิกัดใกล้ / เช็คอิน +2 เท่ากัน → ใกล้กว่าก่อน)', c1.map(c => c.id), ['20', '22']);
  eq('บิลไม่มีพิกัด → เหลือแต่เช็คอิน · พิกัด 0,0 ถือว่าไม่มีพิกัด', [r.matches.find(m => m.code === 'SO-2').hasGeo, r.matches.find(m => m.code === 'SO-2').candidates.map(c => c.id), r.matches.find(m => m.code === 'SO-3').hasGeo], [false, ['22'], false]);
  eq('ในล็อกมีระยะ/นาทีให้ดู', [logs.some(l => /พิกัดห่าง \d+ ม\./.test(l)), logs.some(l => /คนขายเช็คอินร้านนี้ -14 นาที/.test(l)), logs.some(l => /บิลไม่มีพิกัด/.test(l))], [true, true, true]);
  ctx.BZ_SHOP.radiusM = 5000; const wide = ctx.runMatchBlitzBillShops().matches.find(m => m.code === 'SO-1').candidates.map(c => c.id);
  eq('ขยายรัศมีแล้วร้านที่ห่าง 1 กม. เข้ามา (แต่ไม่รวมตัวแทนอื่น)', [wide.indexOf('21') >= 0, wide.indexOf('23') >= 0], [true, false]);
  ctx.BZ_SHOP.radiusM = 150; ctx.Logger = { log: () => {} };
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED');
process.exit(failed ? 1 : 0);
