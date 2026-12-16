/* เทสต์พิกัดร้าน (backend/64_shop_locations.gs) — node .dev/test-shop-locations.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };

const setup = read('00_setup_sheets.gs');
const cols = n => { const m = setup.match(new RegExp(n + ":\\s*\\[([^\\]]*)\\]")); return m ? m[1].match(/'([^']+)'/g).map(s => s.slice(1, -1)) : null; };
ok(cols('customer_location_log') && cols('customer_location_preview'), 'สองตารางอยู่ใน CENTRAL_SHEETS');
const router = read('05_router.gs');
ok(router.slice(router.indexOf('var ACTION_MAP'), router.indexOf('var APPROVER_ACTION_MAP')).includes('saveShopLocation:'), 'action อยู่ใน ACTION_MAP');

function world(customers, orders, visits) {
  const tables = { customers, tenants: [{ tenant_id: 'BDC' }], customer_location_log: [], customer_location_preview: [] };
  const cleared = [];
  const ctx = {
    CENTRAL_SHEETS: { customer_location_preview: cols('customer_location_preview') },
    Logger: { log: () => {} },
    _withDocLock: fn => fn(), cacheClear: (k, id) => cleared.push(k + ':' + id),
    isNotOff: v => !(v === false || String(v).toUpperCase() === 'FALSE'),
    safeDateStr: v => String(v || ''), nowStr: () => '2026-12-16 10:00:00',
    customerFullName: c => c.name,
    centralObjects: n => tables[n].map(r => Object.assign({}, r)),
    centralEnsureColumns: () => {}, centralInvalidate: () => {},
    centralSheet: n => ({ name: n,
      clearContents: () => { tables[n] = []; },
      getRange: () => ({ setValues: v => { const [h, ...rows] = v; tables[n] = rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); } }) }),
    centralAppend: (n, o) => tables[n].push(Object.assign({}, o)),
    centralAppendMany: (n, a) => a.forEach(o => tables[n].push(Object.assign({}, o))),
    centralUpdate: (n, id, p) => Object.assign(tables[n].find(r => r.record_id === id), p),
    centralNextId: n => tables[n].length + 1,
    updateColumnsWhere: (sh, match, set) => tables[sh.name].forEach(r => { const copy = Object.assign({}, r); if (!match(copy)) return; for (const k in set) r[k] = typeof set[k] === 'function' ? set[k](copy) : set[k]; }),
    tenantObjects: (t, n) => (n === 'sales_orders' ? orders : visits) || []
  };
  vm.createContext(ctx);
  vm.runInContext(read('64_shop_locations.gs'), ctx);
  return { ctx, tables, cleared };
}
const shop = (id, extra) => Object.assign({ record_id: id, tenant_id: 'BDC', name: 'ร้าน' + id, customer_code: 'C' + id, is_active: true, lat: '', lng: '' }, extra);
const user = { lineUserId: 'U1', tenantId: 'BDC', name: 'สมชาย' };

console.log('── บันทึกพิกัดหน้าร้าน ──');
let w = world([shop(1), shop(2, { lat: 13.3, lng: 101.0 }), shop(3, { tenant_id: 'OTHER' })]);
let r = w.ctx.saveShopLocation(user, { customerId: 1, lat: 13.36, lng: 100.98, accuracy: 12 });
ok(r.success && w.tables.customers[0].lat === 13.36 && w.tables.customers[0].updated_by === 'gps:U1', 'ร้านว่าง: บันทึกได้');
ok(w.tables.customer_location_log.length === 1 && w.tables.customer_location_log[0].source === 'staff', 'ลง log');
ok(w.cleared.includes('bootstrap:U1'), 'ล้างแคชของคนบันทึก');
ok(!w.ctx.saveShopLocation(user, { customerId: 1, lat: 13.36, lng: 100.98, accuracy: 350 }).success, 'GPS หยาบ = ไม่รับ');
ok(!w.ctx.saveShopLocation(user, { customerId: 1, lat: 0, lng: 0, accuracy: 10 }).success, 'พิกัด 0,0 = ไม่รับ');
ok(!w.ctx.saveShopLocation(user, { customerId: 3, lat: 13.36, lng: 100.98, accuracy: 10 }).success, 'ร้านของตัวแทนอื่น = ไม่รับ');
r = w.ctx.saveShopLocation(user, { customerId: 2, lat: 13.31, lng: 101.0, accuracy: 10 });
ok(!r.success && r.needConfirm && w.tables.customers[1].lat === 13.3, 'มีพิกัดแล้ว = ถามก่อน ไม่ทับ');
r = w.ctx.saveShopLocation(user, { customerId: 2, lat: 13.31, lng: 101.0, accuracy: 10, overwrite: true });
ok(r.success && w.tables.customers[1].lat === 13.31 && w.tables.customer_location_log.at(-1).old_lat === 13.3, 'ยืนยันทับได้ และเก็บค่าเดิมไว้ใน log');

console.log('── เติมย้อนหลังจากบิล/เช็คอิน ──');
const o = (cid, lat, lng, day, status) => ({ customer_id: cid, lat, lng, created_at: day + ' 10:00:00', status: status || 'completed' });
const v = (cid, lat, lng, day) => ({ customer_id: cid, lat, lng, check_in_at: day + ' 11:00:00' });
const hub = [13.0, 101.5];   // จุดที่คีย์บิลรวมหลายร้าน
w = world(
  [shop(1), shop(2), shop(3), shop(4, { lat: 13.1, lng: 101.1 }), shop(5), shop(11), shop(12), shop(13), shop(14), shop(15)],
  [o(1, 13.3600, 100.9800, '2026-11-01'), o(1, 13.3602, 100.9801, '2026-11-09'), o(1, 14.9, 102.0, '2026-11-10'),
   o(2, 13.4000, 101.0000, '2026-11-02'), o(3, 13.5, 101.0, '2026-11-02'), o(3, 14.5, 102.0, '2026-11-03'),
   o(4, 13.9, 101.9, '2026-11-02'), o(5, 13.6, 101.2, '2026-11-02', 'cancelled'), o(0, 13.7, 101.3, '2026-11-02'),
   ...[11, 12, 13, 14, 15].map(id => o(id, hub[0], hub[1], '2026-11-05'))],
  [v(2, 13.4001, 101.0001, '2026-11-20')]);
let p = w.ctx.previewFillShopLocations();
const row = id => w.tables.customer_location_preview.find(x => x.customer_id === id);
ok(row(1).use === 'Y' && /สูง/.test(row(1).confidence) && Math.abs(row(1).lat - 13.3601) < 0.0002, 'จุดที่ตรงกันสองวันชนะจุดที่หลุดไปไกล');
ok(row(2).use === 'Y' && /สูง/.test(row(2).confidence), 'บิล + เช็คอินคนละวัน = สูง');
ok(row(3).use === '' && /กระจาย/.test(row(3).confidence), 'สองจุดคนละที่ = ไม่เสนอ');
ok(!row(4) && !row(5), 'ร้านที่มีพิกัดแล้ว และบิลที่ยกเลิก ไม่ถูกนับ');
ok([11, 12, 13, 14, 15].every(id => row(id).use === '' && /จุดเดียวกับ/.test(row(id).confidence)), 'ห้าร้านจุดเดียวกัน = ไม่เสนอ');
ok(w.tables.customers[0].lat === '', 'preview ไม่แก้ทะเบียนลูกค้า');
ok(p.proposed === 2 && p.found === 8, 'สรุปจำนวนถูก');

row(11).use = 'y';                       // คนตรวจแก้เองได้
row(2).use = '';
Object.assign(w.tables.customers[1], {});
let a = w.ctx.applyFillShopLocations();
ok(a.updated === 2 && w.tables.customers[0].lat !== '' && w.tables.customers[1].lat === '' && w.tables.customers.find(c => c.record_id === 11).lat === 13.0, 'เขียนเฉพาะแถว use = Y');
ok(w.tables.customers[3].lat === 13.1, 'ของเดิมไม่ถูกแตะ');
ok(w.tables.customer_location_log.length === 2 && w.tables.customer_location_log[0].source === 'history', 'ลง log ย้อนหลัง');
ok(w.ctx.applyFillShopLocations().updated === 0, 'รันซ้ำไม่เขียนอีก');

console.log(fail ? `\nFAILED ${fail} (passed ${pass})` : `\nALL PASSED (${pass})`);
process.exit(fail ? 1 : 0);
