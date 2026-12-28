// รัน: node .dev/test-sales-status.js
// ทดสอบสถานะบิลขายสองแกน (34_sales_status.gs): การส่งของ / การเงิน, การเปลี่ยนสถานะที่อนุญาต, ประวัติที่ต้องถูกบันทึก
const fs = require('fs'), path = require('path'), vm = require('vm');
const B = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');

const t = {   // ชีตของตัวแทน T1
  sales_orders: [
    { record_id: 1, order_code: 'SO-20260926-0001', customer_id: 1, total: 1000, payment_method: 'credit',
      fulfillment_type: 'office_delivery', status: 'pending_delivery', payment_status: 'unpaid', paid_amount: 0,
      sale_by: 'admin:owner', created_at: '2026-09-26 09:00:00' },
    { record_id: 2, order_code: 'SO-20260926-0002', customer_id: 2, total: 500, payment_method: 'cash',
      fulfillment_type: 'immediate', status: 'completed', payment_status: 'paid', paid_amount: 500,
      sale_by: 'U1', created_at: '2026-09-26 09:30:00' },
    // บิลเก่าที่บันทึกก่อนมีคอลัมน์ payment_status (ต้องอ่านออกโดยไม่พัง)
    { record_id: 3, order_code: 'SO-20260901-0009', customer_id: 1, total: 200, payment_method: 'cash',
      fulfillment_type: 'immediate', status: 'completed', created_at: '2026-09-01 10:00:00' }
  ],
  order_status_log: []
};
const sheetOf = n => { if (!t[n]) t[n] = []; return t[n]; };
// คลังกลางของตัวแทน T1 (ชีตกลาง ไม่ใช่ชีตของตัวแทน) + บัญชีคุมการเคลื่อนไหว
const WH = { warehouse_stock: [{ tenant_id: 'T1', warehouse_id: 'W1', product_id: '101', qty: 50, avg_cost: 10 },
                               { tenant_id: 'T1', warehouse_id: 'W1', product_id: '102', qty: 4,  avg_cost: 20 }] };
const LEDGER = [];
const whQty = pid => { const r = WH.warehouse_stock.find(x => String(x.product_id) === String(pid)); return r ? r.qty : 0; };
const CACHE = {};
const ctx = {
  console, JSON, String, Number, Object, Array, Date, isNaN, isFinite, parseInt, parseFloat, RegExp, Math,
  Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
  Utilities: { formatDate: () => '2026-09-26', getUuid: () => 'uuid',
    computeDigest: () => [1, 2, 3], DigestAlgorithm: { MD5: 'MD5' } },
  Logger: { log: () => {} },
  CacheService: { getScriptCache: () => ({ get: k => (CACHE[k] === undefined ? null : CACHE[k]),
    put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  centralInvalidate: () => {},
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  SpreadsheetApp: { openById: () => { throw new Error('no'); }, flush() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
  nowStr: () => '2026-09-26 12:00:00', safeDateStr: v => String(v || ''),
  _money: n => Math.round((Number(n) || 0) * 100) / 100,   // 20_purchasing_master.gs
  // เลขที่เอกสาร — นับเพิ่มทุกครั้งที่เรียก เพื่อจับได้ว่าโค้ดเรียกซ้ำโดยไม่ตั้งใจ (เลขเอกสารกินตัวนับทุกครั้ง)
  docNoCalls: 0,
  getNextDocNumber: function (tenantId, type) { ctx.docNoCalls++; return type + '-TEST-' + String(ctx.docNoCalls).padStart(4, '0'); },
  /* ★ 6 ต.ค. 2026 — เข้าสถานะ "พร้อมจัดส่ง" แล้วระบบตั้งลูกหนี้ให้อัตโนมัติ (23_accounting.gs)
     ไฟล์นี้เป็นเทสต์ของ "สถานะ" ไม่ใช่ของบัญชี จึงไม่โหลดโมดูลบัญชีทั้งก้อนมา แต่ดักไว้แทน
     เพื่อตรวจสิ่งที่เป็นหน้าที่ของไฟล์นี้จริงๆ: **เรียกตอนไหน ด้วยสมุดของใคร และล้มแล้วต้องไม่ล้มทั้งใบ**
     (ตรรกะการลงบัญชีมีเทสต์ของตัวเองใน .dev/test-purchasing-accounting.js) */
  isCreditPayment: c => { c = String(c || '').toLowerCase(); return c === 'credit_term' || c === 'credit'; },
  _normBook: t => String(t || ''),
  arCalls: [],
  arShouldFail: false,
  _createArInvoiceCore: function (session, payload, book) {
    ctx.arCalls.push({ tenantId: payload.tenantId, salesOrderId: payload.salesOrderId, book: book,
      deliveryRoundId: payload.deliveryRoundId, subtotalExVat: payload.subtotalExVat, vatAmount: payload.vatAmount });
    if (ctx.arShouldFail) return { success: false, message: 'ลูกค้ารายนี้ยังไม่ได้ตั้งเครดิต' };
    const n = ctx.arCalls.length;
    return { success: true, invoiceNo: 'INV-TEST-' + String(n).padStart(4, '0'), invoiceId: n };
  },
  /* ── ภาษี: ของจริงอยู่ใน 18_pricing_engine.gs ซึ่งมีเทสต์ของตัวเองแล้ว ที่นี่จำลองแบบรวม VAT 7%
       ให้พอคิดยอดของรอบได้ (ไฟล์นี้ทดสอบ "ออกใบตอนไหน ยอดเท่าไร" ไม่ใช่สูตรภาษี) ── */
  TAX_VAT: 'vat',
  _round2: n => Math.round(n * 100) / 100,
  splitVat: (gross, rate) => { const r = (rate == null ? 0.07 : rate);
    const ex = Math.round(gross / (1 + r) * 100) / 100;
    return { rate: r, exVat: ex, vat: Math.round((gross - ex) * 100) / 100 }; },
  _orderVat: o => { const total = Number(o.total) || 0, ex = Math.round(total / 1.07 * 100) / 100;
    return { rate: 0.07, exVat: ex, vat: Math.round((total - ex) * 100) / 100, applyVat: true,
      vatType: 'inclusive', exemptAmount: 0, taxableExVat: ex, mixed: false }; },
  /* ★ ยอดขายก่อนภาษีของบิล — ของจริงอยู่ใน 18_pricing_engine.gs (อ่านภาพนิ่งภาษีที่บิลเก็บไว้)
     ที่นี่ต้องมีเพราะยอดสรุปรายวันเก็บทั้งยอดก่อนภาษีและยอดรวมภาษี (31_sales_rollup.gs) */
  orderExVat: o => Math.round((Number(o.total) || 0) / 1.07 * 100) / 100,
  tenantObjects: (tid, n) => sheetOf(n).map(o => Object.assign({}, o)),
  /* ★ 15 ต.ค. 2026 — ของจริงเลิกอ่านทั้งแท็บมาหาใบเดียวแล้ว (tenantRowById/tenantRowsWhere ใน 02_helpers.gs)
     ตัวจำลองต้องให้ผลเหมือนกันเป๊ะ: หน้าตาแถวเดียวกัน ลำดับเดียวกัน และเป็นสำเนา ไม่ใช่ตัวจริงในชีต */
  // ★ เอาแถว "ล่างสุด" ที่ตรง เหมือนของจริงที่ค้นจากท้ายขึ้นหน้า (และเหมือน forEach เดิมที่ตัวหลังทับตัวหน้า)
  tenantRowById: (tid, n, id) => sheetOf(n).filter(o => String(o.record_id) === String(id)).map(o => Object.assign({}, o)).pop() || null,
  tenantRowsWhere: (tid, n, col, val) => sheetOf(n).filter(o => String(o[col]) === String(val)).map(o => Object.assign({}, o)),
  // tab ที่เพิ่มเข้ามาทีหลัง: ไฟล์ตัวแทนเก่ายังไม่มี → ต้องคืน [] ไม่ใช่ throw (ของจริงอยู่ใน 02_helpers.gs)
  tenantObjectsIfExists: (tid, n) => (t[n] ? t[n].map(o => Object.assign({}, o)) : []),
  tenantAppend: (tid, n, o) => sheetOf(n).push(Object.assign({}, o)),
  // ใช้โดย confirmSalesOrder/cancelMySalesOrder (34_sales_status.gs)
  tenantUpdate: (tid, n, id, patch) => { const r = sheetOf(n).find(x => String(x.record_id) === String(id));
    if (r) Object.assign(r, patch); return !!r; },
  tenantNextId: (tid, n) => sheetOf(n).reduce((m, o) => Math.max(m, parseInt(o.record_id) || 0), 0) + 1,
  // ชีตจำลองแบบ getDataRange/getRange เท่าที่ _updateOrderRow ใช้จริง
  tenantSheet: (tid, n) => {
    const rows = sheetOf(n);
    /* ★ หัวชีตต้องมีครบทุกคอลัมน์ที่โค้ดจะเขียน — `_updateOrderRow` เขียนเฉพาะคอลัมน์ที่มีในหัว
       ขาดคอลัมน์ไหน ค่าจะถูกทิ้งเงียบๆ (ของจริงกันด้วย ensureTenantSheetsCurrent ที่เติมคอลัมน์ให้ก่อนเขียน)
       เพิ่มคอลัมน์ใน TENANT_SHEET_TABS เมื่อไหร่ ต้องมาเพิ่มที่นี่ด้วย ไม่งั้นเทสต์จะผ่านทั้งที่ของจริงไม่ได้เขียน */
    const hdr = ['record_id','order_code','customer_id','total','payment_method','fulfillment_type','status',
      'payment_status','paid_amount','delivered_at','paid_at','updated_at','updated_by','sale_by','created_at',
      'requested_delivery_date','center_edited_at','center_edited_by','delivery_order_no','delivery_order_at',
      'picking_no','picking_at','receipt_no','receipt_at','tax_invoice_no','tax_invoice_at',
      'ship_round_no','backorder_lines','ship_rounds_done','ship_rounds_total','ship_to_id','ship_to_name','ship_to_address','ship_to_contact','ship_to_phone','plan_rounds'];
    const values = [hdr].concat(rows.map(r => hdr.map(h => (r[h] === undefined ? '' : r[h]))));
    return { getDataRange: () => ({ getValues: () => values }),
      getRange: (row, col) => ({ setValue: v => { rows[row - 2][hdr[col - 1]] = v; } }) };
  },
  ensureTenantSheetsCurrent: () => {},
  HOUSE_TENANT_ID: 'HOUSE',
  _ensureScopeWarehouse: () => 'W1',
  _scoped: (name, scope) => (WH[name] || []).filter(r => String(r.tenant_id || '') === String(scope || '')),
  _applyStockIn: (scope, wh, pid, qty, cost, moveType, refType, refId, note, by) => {
    const row = (WH.warehouse_stock || []).find(r => String(r.tenant_id || '') === String(scope || '')
      && String(r.warehouse_id) === String(wh) && String(r.product_id) === String(pid));
    if (row) row.qty = (Number(row.qty) || 0) + qty;
    else WH.warehouse_stock.push({ tenant_id: scope || '', warehouse_id: wh, product_id: pid, qty: qty, avg_cost: cost });
    LEDGER.push({ pid: String(pid), qty, moveType, refId: String(refId) });
    (WH.stock_ledger = WH.stock_ledger || []).push({ tenant_id: scope || '', warehouse_id: wh, product_id: pid, change_qty: qty, move_type: moveType, ref_type: refType, ref_id: refId });
  },
  _requirePermission: () => null,
  _salesTenantId: (session, payload) => session.tenant_id || (payload && payload.tenantId) || null,
  // จำลอง 26_roles.gs::_adminRoleLabel (ไม่โหลดทั้งไฟล์ — ไฟล์นี้ต้องมีแค่ _withDocLock กับ 34_sales_status.gs เอง)
  _adminRoleLabel: session => 'แอดมิน (' + (session && session.role_code || '') + ')',
  centralObjects: name => (name === 'stock_ledger' ? (WH.stock_ledger || []) : name === 'products'
    ? [{ record_id: 101, name: 'น้ำยาล้างจาน' }, { record_id: 102, name: 'ผงซักฟอก' },
       { record_id: 301, name: 'สเปรย์กันยุง', product_code: 'P301', unit: 'ชิ้น' },
       { record_id: 302, name: 'กาวดักแมลง', product_code: 'P302', unit: 'ชิ้น' }]
    : name === 'warehouses' ? [{ record_id: 'W1', name: 'คลังกลาง' }] : []),
  hasPermission: () => true,
  // stock_reservations เป็นตารางกลาง (เหมือน warehouse_stock) เก็บใน WH ก้อนเดียวกัน — mock centralAppend/centralNextId/
  // centralSheet ให้เขียนลง WH ตรงๆ (แบบเดียวกับ tenantAppend/tenantNextId/tenantSheet ด้านบนที่เขียนลง t)
  centralNextId: name => { WH[name] = WH[name] || []; return WH[name].reduce((m, o) => Math.max(m, parseInt(o.record_id) || 0), 0) + 1; },
  centralAppend: (name, o) => { WH[name] = WH[name] || []; WH[name].push(Object.assign({}, o)); },
  centralSheet: name => {
    const rows = WH[name] || (WH[name] = []);
    const hdr = ['record_id', 'tenant_id', 'warehouse_id', 'product_id', 'qty', 'order_id', 'status', 'created_at', 'released_at'];
    const values = [hdr].concat(rows.map(r => hdr.map(h => (r[h] === undefined ? '' : r[h]))));
    return { getDataRange: () => ({ getValues: () => values }),
      getRange: (row, col) => ({ setValue: v => { rows[row - 2][hdr[col - 1]] = v; } }) };
  }
};
vm.createContext(ctx);
// _dOnly ตัวจริงจาก 17_pricing.gs (34_sales_status.gs ใช้แปลงวันที่ของบิลก่อนบวก/หักยอดรายวัน)
vm.runInContext(B('17_pricing.gs').split('\n').slice(13, 17).join('\n'), ctx, { filename: '17_pricing.gs' });   // ตัวจริงของ function _dOnly (บรรทัด 14-17)
// 50_cogs.gs: applySaleWarehouseStock เรียก prepareSaleCogs/postSaleCogs แล้ว (16 ต.ค. 2026)
// บน Apps Script ทุกไฟล์อยู่ scope เดียวกันจึงเห็นกันเสมอ — กล่องทดสอบโหลดเป็นชุดย่อย ต้องใส่เอง
['20_purchasing_master.gs', '28_units.gs', '34_sales_status.gs', '48_delivery_rounds.gs', '65_ship_split.gs', '50_cogs.gs', '52_cash_sales_gl.gs'].forEach(f => {
  const src = B(f);
  // 20_purchasing_master มี _withDocLock ที่เราต้องใช้ — โหลดเฉพาะฟังก์ชันนั้นพอ
  if (f === '20_purchasing_master.gs') {
    const m = /function _withDocLock\(fn\) \{[\s\S]*?\n\}/.exec(src);
    vm.runInContext(m[0], ctx, { filename: f });
  } else vm.runInContext(src, ctx, { filename: f });
});

let failed = 0;
const eq = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '\n   expected ' + JSON.stringify(expected) + '\n   actual   ' + JSON.stringify(actual)));
  if (!ok) failed++;
};
const fails = (name, r, re) => {
  const good = r && r.success === false && (!re || re.test(r.message || ''));
  console.log((good ? 'PASS ' : 'FAIL ') + name + (good ? '' : '\n   got ' + JSON.stringify(r)));
  if (!good) failed++;
};
const S = { adminUserId: '2', username: 'owner', displayName: 'แอดมินบริษัท', role_code: 'owner_admin', tenant_id: 'T1' };
const row = id => t.sales_orders.find(o => String(o.record_id) === String(id));
const logs = id => t.order_status_log.filter(l => String(l.order_id) === String(id));

console.log('\n── สถานะการเงินตั้งต้นตอนเปิดบิล ──');
eq('ขายสดจากรถ = รับเงินแล้วทันที', ctx.initialPaymentStatus('cash', 'immediate'), 'paid');
eq('ขายเชื่อจากรถ = ยังไม่ชำระ', ctx.initialPaymentStatus('credit', 'immediate'), 'unpaid');
eq('ขายสดแต่ให้ออฟฟิศส่ง = ยังไม่ชำระ (เก็บเงินตอนส่ง)', ctx.initialPaymentStatus('cash', 'office_delivery'), 'unpaid');
eq('บิลเก่าที่ไม่มีคอลัมน์ payment_status → เดาจากวิธีขาย', ctx.orderPaymentStatus(row(3)), 'paid');

console.log('\n── เดินสถานะการส่งของตามลำดับงานจริง ──');
/* ★ 1 ต.ค. 2026 สายงานใหม่: ยืนยัน → รับงาน → พร้อมจัดส่ง → กำลังจัดส่ง → จัดส่งแล้ว
   บิลเก่าที่เป็น `pending_delivery` ถือว่าอยู่ขั้น "ยืนยันแล้ว" เดินต่อได้โดยไม่ต้อง migrate */
fails('ยืนยันแล้ว → กำลังจัดส่ง (ข้ามรับงาน/พร้อมส่ง) ไม่ได้',
  ctx.updateSalesOrderStatus(S, { id: 1, status: 'delivering' }), /ไม่ได้/);
let r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'accepted' });
eq('ยืนยันแล้ว → ศูนย์รับงาน', [r.success, row(1).status], [true, 'accepted']);
eq('  บันทึกประวัติไว้ 1 บรรทัด พร้อมชื่อและตำแหน่งคนเปลี่ยน (guide 1.6)', (() => { const l = logs(1);
  return [l.length, l[0].from_status, l[0].to_status, l[0].changed_by, l[0].changed_by_role]; })(),
  [1, 'pending_delivery', 'accepted', 'แอดมินบริษัท', 'แอดมิน (owner_admin)']);
r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'ready_to_ship' });
eq('ศูนย์รับงาน → พร้อมจัดส่ง (จุดตัดสต็อกใหม่)', [r.success, row(1).status], [true, 'ready_to_ship']);
r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'delivering' });
eq('พร้อมจัดส่ง → กำลังจัดส่ง', [r.success, row(1).status], [true, 'delivering']);
r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'completed' });
eq('กำลังจัดส่ง → จัดส่งแล้ว และประทับเวลาส่ง', [r.success, row(1).status, row(1).delivered_at], [true, 'completed', '2026-09-26 12:00:00']);
eq('  ข้อความที่ตอบกลับบอกสิ่งที่เปลี่ยนจริง', r.message, 'กำลังจัดส่ง → จัดส่งสำเร็จ');   // คำใหม่ 8 ต.ค. 2026
r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'delivering' });
eq('ถอยกลับหนึ่งขั้นได้ (กดผิดเป็นเรื่องปกติ) และล้างเวลาส่งทิ้ง', [r.success, row(1).status, row(1).delivered_at], [true, 'delivering', '']);
fails('ข้ามขั้นจากกำลังจัดส่งกลับไปหาอะไรที่ไม่มีในสาย ไม่ได้', ctx.updateSalesOrderStatus(S, { id: 1, status: 'ส่งแล้วมั้ง' }), /สถานะไม่ถูกต้อง/);
fails('ยกเลิกผ่านทางนี้ไม่ได้ (ต้องคืนสต็อก/หักยอดขาย)', ctx.updateSalesOrderStatus(S, { id: 1, status: 'cancelled' }), /ปุ่มยกเลิก/);
fails('ไม่พบบิล', ctx.updateSalesOrderStatus(S, { id: 999, status: 'completed' }), /ไม่พบบิลขาย/);
fails('ไม่ได้เปลี่ยนอะไรเลย', ctx.updateSalesOrderStatus(S, { id: 1 }), /ไม่มีอะไรเปลี่ยน/);

console.log('\n── บิลที่ยกเลิกแล้ว ──');
t.sales_orders.push({ record_id: 4, order_code: 'SO-X', customer_id: 1, total: 100, payment_method: 'cash',
  fulfillment_type: 'immediate', status: 'cancelled', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-09-26 08:00:00' });
fails('เปลี่ยนสถานะบิลที่ยกเลิกแล้วไม่ได้', ctx.updateSalesOrderStatus(S, { id: 4, status: 'completed' }), /ยกเลิกแล้ว/);

console.log('\n── แกนการเงิน ──');
r = ctx.updateSalesOrderStatus(S, { id: 1, paidAmount: 400 });
eq('รับชำระบางส่วน → partial', [r.success, row(1).payment_status, row(1).paid_amount], [true, 'partial', 400]);
r = ctx.updateSalesOrderStatus(S, { id: 1, paidAmount: 1000 });
eq('รับครบ → paid และประทับเวลารับเงิน', [row(1).payment_status, row(1).paid_at], ['paid', '2026-09-26 12:00:00']);
fails('รับเกินยอดบิลไม่ได้', ctx.updateSalesOrderStatus(S, { id: 1, paidAmount: 1500 }), /มากกว่ายอดบิล/);
fails('ยอดติดลบไม่ได้', ctx.updateSalesOrderStatus(S, { id: 1, paidAmount: -1 }), /ไม่ติดลบ/);
r = ctx.updateSalesOrderStatus(S, { id: 1, paidAmount: 0 });
eq('ล้างการรับชำระกลับเป็น unpaid และล้างเวลารับเงิน', [row(1).payment_status, row(1).paid_amount, row(1).paid_at], ['unpaid', 0, '']);
r = ctx.updateSalesOrderStatus(S, { id: 1, paymentStatus: 'paid' });
eq('กดปุ่ม "รับเงินครบ" → เติมยอดให้เท่ายอดบิลเอง', [row(1).payment_status, row(1).paid_amount], ['paid', 1000]);
fails('สั่ง partial ลอยๆ โดยไม่บอกยอด ไม่ได้', ctx.updateSalesOrderStatus(S, { id: 2, paymentStatus: 'partial' }), /ระบุยอด/);

console.log('\n── เปลี่ยนสองแกนพร้อมกันในครั้งเดียว ──');
const before = logs(1).length;
r = ctx.updateSalesOrderStatus(S, { id: 1, status: 'completed', paidAmount: 0, note: 'ส่งของแล้วแต่ยังไม่ได้เก็บเงิน' });
eq('ส่งของแล้ว + ยังไม่ชำระ', [row(1).status, row(1).payment_status], ['completed', 'unpaid']);
eq('  ประวัติบรรทัดเดียวเก็บทั้งสองแกน พร้อมหมายเหตุ', (() => { const l = logs(1).slice(-1)[0];
  return [logs(1).length - before, l.to_status, l.to_payment, l.note]; })(),
  [1, 'completed', 'unpaid', 'ส่งของแล้วแต่ยังไม่ได้เก็บเงิน']);
eq('ประวัติที่ส่งให้หน้าเว็บมีป้ายภาษาไทยมาแล้ว พร้อมตำแหน่งคนเปลี่ยน', (() => { const h = ctx.orderStatusLog('T1', 1).slice(-1)[0];
  return [h.toLabel, h.toPaymentLabel, h.by, h.byRole]; })(), ['จัดส่งสำเร็จ', 'ยังไม่ชำระ', 'แอดมินบริษัท', 'แอดมิน (owner_admin)']);

console.log('\n── ป้ายและเส้นทางที่ส่งให้หน้าเว็บ ──');
console.log('\n== จุดตัดสต็อก: office_delivery ตัดตอน "กำลังจัดส่ง" ==');
t.sales_orders.push({ record_id: 10, order_code: 'SO-OD-1', customer_id: 1, total: 900, payment_method: 'credit',
  fulfillment_type: 'office_delivery', status: 'pending_delivery', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'admin:owner', created_at: '2026-09-27 09:00:00' });
t.order_items = [{ record_id: 1, order_id: 10, product_id: 101, base_qty: 12 },
                 { record_id: 2, order_id: 10, product_id: 102, base_qty: 3 }];
eq('บิลที่ยังรอจัดส่ง ถือว่ายังไม่ได้ตัดของ', ctx.saleStockTaken(row(10)), false);
eq('ยังไม่แตะคลังเลยตอนเปิดบิล', [whQty(101), whQty(102)], [50, 4]);

ctx.updateSalesOrderStatus(S, { id: 10, status: 'accepted' });
eq('ศูนย์รับงาน → กันของไว้ แต่ยังไม่ตัดออกจากคลัง',
  [ctx.saleStockTaken(row(10)), whQty(101), whQty(102)], [false, 50, 4]);
r = ctx.updateSalesOrderStatus(S, { id: 10, status: 'ready_to_ship' });
eq('เข้า "พร้อมจัดส่ง" → ตัดของออกจากคลัง', [r.success, whQty(101), whQty(102)], [true, 38, 1]);
eq('  บอกในข้อความว่าตัดสต็อกแล้ว', /ตัดสต็อกออกจากคลังแล้ว/.test(r.message), true);
eq('  เขียนบัญชีคุมการเคลื่อนไหวเป็นยอดติดลบ', LEDGER.filter(l => l.moveType === 'sale_out').map(l => l.qty), [-12, -3]);
eq('  ตอนนี้ถือว่าของถูกตัดไปแล้ว', ctx.saleStockTaken(row(10)), true);

LEDGER.length = 0;
ctx.updateSalesOrderStatus(S, { id: 10, status: 'delivering' });
r = ctx.updateSalesOrderStatus(S, { id: 10, status: 'completed' });
eq('เดินต่อไปจนจัดส่งแล้ว → ★ ห้ามตัดซ้ำ', [r.success, whQty(101), whQty(102), LEDGER.length], [true, 38, 1, 0]);

r = ctx.updateSalesOrderStatus(S, { id: 10, status: 'delivering' });
eq('ถอยจาก "จัดส่งแล้ว" กลับมา "กำลังจัดส่ง" ก็ไม่ขยับสต็อก (ยังเลยจุดตัดอยู่)', [whQty(101), whQty(102)], [38, 1]);
ctx.updateSalesOrderStatus(S, { id: 10, status: 'ready_to_ship' });   // ยังเลยจุดตัด ยังไม่คืนของ
r = ctx.updateSalesOrderStatus(S, { id: 10, status: 'accepted' });
eq('ถอยกลับก่อนจุดตัด → คืนของเข้าคลังครบ', [r.success, whQty(101), whQty(102)], [true, 50, 4]);
eq('  บอกในข้อความว่าคืนของแล้ว', /คืนของเข้าคลังแล้ว/.test(r.message), true);

console.log('\n== ห้ามข้ามขั้น (ข้ามแล้วของออกโดยไม่มีใครหักยอด) ==');
fails('รับงานแล้ว → จัดส่งแล้ว ตรงๆ ไม่ได้', ctx.updateSalesOrderStatus(S, { id: 10, status: 'completed' }), /ไม่ได้/);
eq('  และสต็อกไม่ถูกแตะ', [whQty(101), whQty(102)], [50, 4]);

console.log('\n== ของในคลังไม่พอ ==');
t.sales_orders.push({ record_id: 11, order_code: 'SO-OD-2', customer_id: 1, total: 100, payment_method: 'cash',
  fulfillment_type: 'office_delivery', status: 'pending_delivery', payment_status: 'unpaid', paid_amount: 0,
  created_at: '2026-09-27 09:30:00' });
t.order_items.push({ record_id: 3, order_id: 11, product_id: 101, base_qty: 5 },
                   { record_id: 4, order_id: 11, product_id: 102, base_qty: 99 });
LEDGER.length = 0;
ctx.updateSalesOrderStatus(S, { id: 11, status: 'accepted' });   // รับงานได้แม้ของไม่พอ (เตือนอย่างเดียว)
r = ctx.updateSalesOrderStatus(S, { id: 11, status: 'ready_to_ship' });
eq('ของไม่พอ → ปฏิเสธ พร้อมบอกว่าตัวไหนขาดเท่าไหร่', [r.success, /ผงซักฟอก \(มี 4 ต้องใช้ 99\)/.test(r.message)], [false, true]);
eq('  ★ ไม่ตัดครึ่งๆ กลางๆ — ตัวที่พอก็ต้องไม่ถูกแตะ', [whQty(101), whQty(102), LEDGER.length], [50, 4, 0]);
eq('  สถานะไม่เปลี่ยนตาม (ค้างที่รับงาน ไม่ได้ไปพร้อมจัดส่ง)', row(11).status, 'accepted');
eq('  บอกหน้าจอให้ถามคนทำงาน พร้อมยอดก่อน/หลังของตัวที่ขาด', [r.needNegativeConfirm, r.shortages.map(s => [s.have, s.need, s.after])], [true, [[4, 99, -95]]]);

console.log('\n== อนุมัติตัดสต็อกติดลบ ==');
r = ctx.updateSalesOrderStatus(S, { id: 11, status: 'ready_to_ship', allowNegative: 'true' });
eq('★ ต้องส่ง allowNegative เป็น true จริง ค่าอื่นไม่นับ', [r.success, whQty(102), LEDGER.length], [false, 4, 0]);
r = ctx.updateSalesOrderStatus(S, { id: 11, status: 'ready_to_ship', allowNegative: true });
eq('คนทำงานอนุมัติ → ตัดครบทุกตัว ตัวที่ขาดติดลบ', [r.success, row(11).status, whQty(101), whQty(102)], [true, 'ready_to_ship', 45, -95]);
eq('  ★ ประวัติบิลบอกว่าใครอนุมัติ และยอดก่อน → หลัง',
  logs(11).some(l => /อนุมัติตัดสต็อกติดลบโดย แอดมินบริษัท: .*\(4 → -95\)/.test(l.note)), true);
r = ctx.updateSalesOrderStatus(S, { id: 11, status: 'accepted' });
eq('ถอยกลับ → คืนของครบ ยอดกลับมาเท่าเดิม ไม่ต้องอนุมัติ', [r.success, whQty(101), whQty(102)], [true, 50, 4]);

console.log('\n== ขายจากรถยังตัดตอนบันทึกบิลเหมือนเดิม ==');
eq('บิลขายจากรถถือว่าตัดของแล้วเสมอ ไม่ว่าสถานะอะไร', [
  ctx.saleStockTaken({ fulfillment_type: 'immediate', status: 'completed' }),
  ctx.saleStockTaken({ fulfillment_type: 'immediate', status: 'pending_delivery' })], [true, true]);
eq('คลังของบริษัทขายตรง (HOUSE) = คลังกลาง scope ว่าง', [ctx._saleStockScope('HOUSE'), ctx._saleStockScope('T1')], ['', 'T1']);

eq('อ่านประวัติจากไฟล์ที่ยังไม่มี tab ประวัติ (สคีมาเก่า) → ลิสต์ว่าง ไม่ใช่ error', (() => {
  const keep = t.order_status_log; delete t.order_status_log;     // จำลองไฟล์ตัวแทนที่ยังไม่ได้ migrate
  let out;
  try { out = ctx.orderStatusLog('T1', 1); } catch (e) { out = 'THREW: ' + e.message; }
  t.order_status_log = keep;
  return out;
})(), []);
// สายงานใหม่ 1 ต.ค. 2026: ใหม่ · ยืนยัน(+ชื่อเดิม pending_delivery) · รับงาน · พร้อมจัดส่ง · กำลังจัดส่ง · จัดส่งแล้ว · ปฏิเสธ · ยกเลิก
eq('ป้ายสถานะครบทุกขั้น', Object.keys(ctx.SO_STATUS_LABELS).length, 9);
eq('ชื่อเดิม pending_delivery ยังอยู่และแปลว่า "ยืนยันแล้ว" เหมือนกัน',
  ctx.SO_STATUS_LABELS.pending_delivery, ctx.SO_STATUS_LABELS.confirmed);
eq('จากยืนยันแล้ว ไปได้: รับงาน · ปฏิเสธ · ตีกลับเป็นร่าง · ยกเลิก (ข้ามไปจัดส่งไม่ได้)',
  ctx.SO_TRANSITIONS.pending_delivery, ['accepted', 'rejected', 'draft', 'cancelled']);
eq('ร่างไปได้แค่ยืนยันหรือยกเลิก', ctx.SO_TRANSITIONS.draft, ['confirmed', 'cancelled']);
eq('บิลที่ยกเลิกแล้วไปไหนไม่ได้เลย', ctx.SO_TRANSITIONS.cancelled, []);

console.log('\n── ยอดจอง (reserved) — guide ข้อ 1.3 ──');
WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '201', qty: 50, avg_cost: 5 });
WH.stock_reservations = [];

eq('ยังไม่มีใครจอง → available = on-hand เต็มจำนวน', ctx.getAvailableQty('T1', 'W1', '201'), 50);

let sc = ctx.checkOfficeDeliveryStock('T1', { 201: 30 });
eq('ของพอ (30 จาก 50) → ผ่าน พร้อมบอกคลังที่จะใช้', [sc.success, sc.warehouseId], [true, 'W1']);
ctx.reserveStockForSale('T1', 'W1', { 201: 30 }, 901);
eq('จองแล้วมีแถว active 1 แถว อ้างอิงใบขายถูกต้อง', WH.stock_reservations.map(r => [r.product_id, r.qty, r.order_id, r.status]),
  [['201', 30, 901, 'active']]);
eq('★ available ลดลงตามที่จองไปแล้ว (50 − 30 = 20) — on-hand ไม่ได้ถูกแตะเลย', [ctx.getAvailableQty('T1', 'W1', '201'), whQty(201)], [20, 50]);

console.log('  -- อีกใบหนึ่งมาขอของชิ้นเดียวกันตอนที่ 30 ถูกจองไปแล้ว (สถานการณ์ที่ guide เตือนไว้) --');
// ★ 2026-09-30 เจ้าของระบบสั่ง: office_delivery ของไม่พอ = แค่เตือน ไม่บล็อกการบันทึก (ต่างจากเดิมที่ปฏิเสธทั้งใบ)
// — ยังจองต่อได้แม้เกินของที่มีจริง (ตั้งใจ: เป็นคำมั่นว่าจะส่งของ ยังไม่ต้องมีของครบตอนนี้ อาจกำลังสั่งซื้อเพิ่มอยู่)
sc = ctx.checkOfficeDeliveryStock('T1', { 201: 25 });
eq('ขอ 25 ทั้งที่เหลือขายได้จริงแค่ 20 → ผ่านเสมอ (success:true) แต่มี warning บอกไว้ (ไม่ใช่เอา on-hand 50 มาเทียบ)',
  [sc.success, /ขายได้จริง 20.*ต้องใช้ 25/.test(sc.warning)], [true, true]);
sc = ctx.checkOfficeDeliveryStock('T1', { 201: 20 });
eq('ขอพอดีที่เหลือ (20) → ผ่าน ไม่มี warning', [sc.success, sc.warning], [true, '']);
ctx.reserveStockForSale('T1', 'W1', { 201: 20 }, 902);
eq('จองซ้อนกันได้สองใบ (แถวแยกกัน คนละ order_id)', WH.stock_reservations.filter(r => r.status === 'active').length, 2);
eq('ตอนนี้ available = 0 (จองครบเต็มของที่มี)', ctx.getAvailableQty('T1', 'W1', '201'), 0);

console.log('  -- ยกเลิกใบแรกก่อนถึงจุดตัด → ปลดจอง ไม่แตะ on-hand --');
ctx.releaseStockReservation('T1', 901);
eq('แถวของใบ 901 เปลี่ยนเป็น released พร้อมเวลา · ของใบ 902 ยังไม่ถูกแตะ', [
  WH.stock_reservations.find(r => r.order_id === 901).status,
  !!WH.stock_reservations.find(r => r.order_id === 901).released_at,
  WH.stock_reservations.find(r => r.order_id === 902).status
], ['released', true, 'active']);
eq('ปลดจองแล้ว available กลับมา 30 (50 − 20 ที่ยังจองค้างอยู่) โดย on-hand ไม่ขยับเลย', ctx.getAvailableQty('T1', 'W1', '201'), 30);

console.log('  -- เดินสถานะจริงผ่าน updateSalesOrderStatus: จองไว้ก่อน → ตัดจริงตอนกำลังจัดส่ง → ปลดจองอัตโนมัติ --');
t.sales_orders.push({ record_id: 20, order_code: 'SO-RES-1', customer_id: 1, total: 100, payment_method: 'cash',
  fulfillment_type: 'office_delivery', status: 'pending_delivery', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-09-28 08:00:00' });
t.order_items.push({ order_id: 20, product_id: '201', base_qty: 20 });
// ★ 1 ต.ค. 2026 การจองย้ายมาเกิดตอน "ศูนย์รับงาน" แล้ว ไม่ใช่ตอนเปิดบิล
r = ctx.updateSalesOrderStatus(S, { id: 20, status: 'accepted' });
eq('ศูนย์รับงาน → ระบบกันของให้เอง', [r.success, /กันของในคลังไว้ให้แล้ว/.test(r.message)], [true, true]);
eq('  มีแถวจองของใบนี้', ctx._scoped('stock_reservations', 'T1').filter(x => String(x.order_id) === '20' && x.status === 'active').length, 1);
ctx.updateSalesOrderStatus(S, { id: 20, status: 'ready_to_ship' });
r = ctx.updateSalesOrderStatus(S, { id: 20, status: 'delivering' });
eq('เข้า "กำลังจัดส่ง" สำเร็จ (ของพอเพราะกันไว้ตั้งแต่รับงาน)', r.success, true);
eq('การจองของบิลนี้ถูกปลดแล้ว (ของถูกตัดจริงเข้า warehouse_stock แทน ไม่ถูกนับซ้ำสองทาง)',
  WH.stock_reservations.filter(r2 => r2.order_id === 20 && r2.status === 'active').length, 0);
eq('ถอยกลับมา "รอจัดส่ง" → คืนของเข้าคลัง และจองกันของไว้ใหม่ให้บิลเดิม (ยังเป็นคำมั่นกับลูกค้าอยู่)', (() => {
  // สายใหม่: ถอยจากกำลังจัดส่งต้องผ่านพร้อมจัดส่งก่อน แล้วค่อยกลับไป "รับงาน" ซึ่งเป็นขั้นที่กันของไว้
  ctx.updateSalesOrderStatus(S, { id: 20, status: 'ready_to_ship' });
  const back = ctx.updateSalesOrderStatus(S, { id: 20, status: 'accepted' });
  const active = WH.stock_reservations.filter(r2 => r2.order_id === 20 && r2.status === 'active');
  return [back.success, active.length, active[0] && active[0].qty];
})(), [true, 1, 20]);


/* ── ฝั่งมือถือ: ยืนยัน / ยกเลิกใบของตัวเอง (1 ต.ค. 2026) ── */
console.log('\n== มือถือยืนยัน/ยกเลิกใบของตัวเอง ==');
ctx.bumpSalesDaily = ctx.bumpSalesDaily || function(){};
ctx._mobileRoleLabel = ctx._mobileRoleLabel || function(r){ return String(r || ''); };
const U1 = { tenantId: 'T1', lineUserId: 'U-SALES-1', displayName: 'เซลส์ เอ', role: 'credit_sales' };
t.sales_orders.push({ record_id: 30, order_code: 'SO-M-1', customer_id: 1, total: 900, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'draft', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-01 09:00:00' });
t.sales_orders.push({ record_id: 31, order_code: 'SO-M-2', customer_id: 1, total: 500, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'accepted', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-01 09:10:00' });

/* ★ ยืนยันแล้วคืนรายละเอียดบิลใบใหม่ในคำขอเดียว (หน้าจอไม่ต้องยิง getSaleDetail ตามหลัง — ผู้ใช้แจ้งว่ายืนยันแล้วหมุนอีกรอบ 18 ธ.ค. 2026)
   ตัวประกอบจริงอยู่ที่ 06_bootstrap.gs (ทดสอบใน test-mobile-sale-detail.js) — ที่นี่จำลองเพื่อดูว่า "ส่งแถวที่ยืนยันแล้ว" เข้าไปถูก และพังแล้วไม่ล้มการยืนยัน */
const seenDto = [];
ctx._saleDetailLookup = () => ({ lookup: true });
ctx._saleDetailDto = (user, order, items, lookup) => { seenDto.push({ code: order.order_code, status: order.status, lookup: lookup.lookup }); return { success: true, order: { code: order.order_code, status: order.status } }; };
let m = ctx.confirmSalesOrder(U1, { orderCode: 'SO-M-1' });
eq('ร่าง → กดยืนยันได้', [m.success, row(30).status], [true, 'confirmed']);
eq('★ ยืนยันแล้วคืน detail ของใบใหม่ (เลขจริง + สถานะ confirmed) ไม่ต้องยิงขอซ้ำ',
  [m.detail && m.detail.order.code === m.orderCode, m.detail && m.detail.order.status, seenDto.length, seenDto[0] && seenDto[0].lookup], [true, 'confirmed', 1, true]);
eq('  เลขที่ในรายละเอียดไม่ใช่รหัสชั่วคราวเดิม', /^DRAFT-/.test(m.detail.order.code), false);
eq('  ยืนยันซ้ำ (ทำไปแล้ว) ไม่ประกอบ detail ซ้ำ', [ctx.confirmSalesOrder(U1, { orderCode: 'SO-M-1' }).detail, seenDto.length], [undefined, 1]);
// ประกอบรายละเอียดไม่สำเร็จ ต้องไม่ทำให้การยืนยัน (ที่เขียนข้อมูลไปแล้ว) ล้มตาม
t.sales_orders.push({ record_id: 32, order_code: 'SO-M-3', customer_id: 1, total: 100, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'draft', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-01 09:20:00' });
ctx._saleDetailDto = () => { throw new Error('boom'); };
const m3 = ctx.confirmSalesOrder(U1, { orderCode: 'SO-M-3' });
eq('★ ประกอบ detail พัง → ยืนยันยังสำเร็จ (แค่ไม่มี detail ให้หน้าจอไปดึงเอง)', [m3.success, m3.detail, row(32).status], [true, undefined, 'confirmed']);
delete ctx._saleDetailDto; delete ctx._saleDetailLookup;
eq('  กดยืนยันซ้ำ ตอบว่าทำไปแล้ว ไม่ใช่ error', ctx.confirmSalesOrder(U1, { orderCode: 'SO-M-1' }).alreadyDone, true);
fails('ใบที่ศูนย์รับงานแล้ว ยืนยันไม่ได้', ctx.confirmSalesOrder(U1, { orderCode: 'SO-M-2' }), /ยืนยันซ้ำไม่ได้/);
fails('★ ใบของคนอื่น แตะไม่ได้แม้อยู่ตัวแทนเดียวกัน',
  ctx.confirmSalesOrder({ tenantId: 'T1', lineUserId: 'U-OTHER' }, { orderCode: 'SO-M-1' }), /ไม่ใช่บิลของท่าน/);

m = ctx.cancelMySalesOrder(U1, { orderCode: 'SO-M-1', reason: 'ลูกค้าเปลี่ยนใจ' });
eq('ยืนยันแล้วแต่ศูนย์ยังไม่รับงาน → ยกเลิกเองได้', [m.success, row(30).status], [true, 'cancelled']);
fails('★ ศูนย์รับงานแล้ว ยกเลิกเองไม่ได้ ต้องแจ้งศูนย์',
  ctx.cancelMySalesOrder(U1, { orderCode: 'SO-M-2' }), /แจ้งศูนย์/);
t.sales_orders.push({ record_id: 32, order_code: 'SO-M-3', customer_id: 1, total: 100, payment_method: 'cash',
  fulfillment_type: 'immediate', status: 'completed', sale_by: 'U-SALES-1', created_at: '2026-10-01 09:20:00' });
fails('บิลขายจากรถยกเลิกเองไม่ได้ (ของออกจากรถไปแล้ว)',
  ctx.cancelMySalesOrder(U1, { orderCode: 'SO-M-3' }), /แจ้งศูนย์/);

/* ── แอดมินศูนย์แก้ไขรายการในใบที่รับงานแล้ว (3 ต.ค. 2026) ── */
console.log('\n== editSalesOrderAdmin: แก้รายการ/วันนัดส่งหลังรับงาน ==');
const origSheet = ctx.tenantSheet;
ctx.tenantSheet = (tid, n) => Object.assign(origSheet(tid, n), { __n: n });
ctx.deleteRowsWhere = (sh, col, val) => { const rows = sheetOf(sh.__n); for (let i = rows.length - 1; i >= 0; i--) if (String(rows[i][col]) === String(val)) rows.splice(i, 1); };
ctx._round2 = n => Math.round(n * 100) / 100;
ctx._dOnly = v => String(v || '').substring(0, 10);
ctx.isFlagOn = v => v === true || String(v).toUpperCase() === 'TRUE';
ctx.centralUpdate = () => true;
ctx.centralInvalidate = () => {};
const DAILY = [];
ctx.bumpSalesDaily = (tid, d, b, r2) => DAILY.push([d, b, r2]);
ctx._customerInTenant = id => (String(id) === '1' ? { record_id: 1 } : null);
// ราคาจำลอง: 100 ต่อหน่วย · ลัง = 12 หน่วยฐาน (ของจริงอยู่ที่ 07_sales.gs/_priceSaleCart มีเทสต์ของตัวเองแล้ว)
ctx._priceSaleCart = (cust, raw, pay, isVan) => {
  if (raw.some(i => String(i.productId) === '999')) return { success: false, message: 'สินค้านี้ไม่อยู่ในชุดราคา' };
  const items = raw.map(i => ({ productId: String(i.productId), unitCode: i.unitCode, unitFactor: 12, qty: i.qty, baseQty: i.qty * 12, price: 100, lineTotal: 100 * i.qty }));
  const total = items.reduce((s, i) => s + i.lineTotal, 0);
  return { success: true, items, calc: { subtotal: total, discount: 0, total, freeGoods: [], appliedRules: [],
    vat: { applyVat: true, vatType: 'inclusive', rate: 0.07, exVat: Math.round(total / 1.07 * 100) / 100, vat: 0, exemptAmount: 0, taxOf: () => 'vat' } } };
};
t.sales_orders.push({ record_id: 40, order_code: 'SO-ED-1', customer_id: 1, total: 800, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'accepted', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-01 09:00:00', requested_delivery_date: '2026-10-05' });
t.sales_orders.push({ record_id: 41, order_code: 'SO-ED-2', customer_id: 1, total: 300, payment_method: 'cash',
  fulfillment_type: 'office_delivery', status: 'accepted', payment_status: 'partial', paid_amount: 100, created_at: '2026-10-01 09:05:00' });
t.order_items.push({ record_id: 400, order_id: 40, product_id: '101', qty: 2, unit_code: 'CT', base_qty: 24, is_free: 0 });
ctx.reserveStockForSale('T1', 'W1', { '101': 24 }, 40);
const resOf = oid => WH.stock_reservations.filter(x => String(x.order_id) === String(oid) && x.status === 'active').map(x => [String(x.product_id), x.qty]);
eq('ตั้งต้น: ใบ 40 จองของ 101 ไว้ 24 หน่วยฐาน', resOf(40), [['101', 24]]);

fails('ใบที่ยังไม่อยู่ขั้น "บันทึกรับงานแล้ว" แก้ไม่ได้', ctx.editSalesOrderAdmin(S, { id: 2, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }), /เฉพาะใบที่/);
/* ★ ตัวซ่อมราคา BLITZ แก้ใบที่ยังรออนุมัติได้โดยไม่ต้องกดอนุมัติก่อน (opts.allowConfirmed) — ปุ่มแก้ของศูนย์ยังจำกัดที่ขั้นอนุมัติเหมือนเดิม */
t.sales_orders.push({ record_id: 42, order_code: 'SO-ED-3', customer_id: 1, total: 800, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'confirmed', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-01 09:10:00' });
t.order_items.push({ record_id: 420, order_id: 42, product_id: '101', qty: 2, unit_code: 'CT', base_qty: 24, is_free: 0 });
fails('ใบรออนุมัติ: ปุ่มแก้ปกติของศูนย์ยังแก้ไม่ได้ (กติกาเดิมไม่เปลี่ยน)', ctx.editSalesOrderAdmin(S, { id: 42, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }), /เฉพาะใบที่/);
let ec = ctx._editSalesOrderCore(S, { id: 42, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }, 'T1', { allowConfirmed: true });
eq('★ ตัวซ่อม (allowConfirmed) แก้ใบรออนุมัติได้ · สถานะยังเป็นรออนุมัติ ไม่ถูกขยับ', [ec.success, t.sales_orders.find(o => o.record_id === 42).status], [true, 'confirmed']);
fails('allowConfirmed ไม่ได้เปิดทางให้ขั้นอื่น (ใบที่ส่งเสร็จแล้วยังแก้ไม่ได้)', ctx._editSalesOrderCore(S, { id: 2, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }, 'T1', { allowConfirmed: true }), /เฉพาะใบที่/);
/* ★ บิลลูกค้าทั่วไป (customer_id 0) แก้ได้ — เดิมโดน "ไม่พบลูกค้า" ปฏิเสธ · แต่บิลที่ผูกร้านของตัวแทนอื่นยังโดนกั้นเหมือนเดิม */
t.sales_orders.push({ record_id: 43, order_code: 'SO-ED-4', customer_id: 0, total: 800, payment_method: 'cash',
  fulfillment_type: 'office_delivery', status: 'accepted', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-01 09:11:00' });
t.order_items.push({ record_id: 430, order_id: 43, product_id: '101', qty: 2, unit_code: 'CT', base_qty: 24, is_free: 0 });
eq('★ บิลลูกค้าทั่วไป (customer_id 0) แก้รายการได้', ctx.editSalesOrderAdmin(S, { id: 43, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }).success, true);
t.sales_orders.push({ record_id: 44, order_code: 'SO-ED-5', customer_id: 99999, total: 800, payment_method: 'cash',
  fulfillment_type: 'office_delivery', status: 'accepted', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-01 09:12:00' });
t.order_items.push({ record_id: 440, order_id: 44, product_id: '101', qty: 2, unit_code: 'CT', base_qty: 24, is_free: 0 });
fails('ใบที่ผูกร้านที่ไม่ใช่ของตัวแทนนี้ ยังโดนกั้นเหมือนเดิม', ctx.editSalesOrderAdmin(S, { id: 44, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }), /ไม่พบลูกค้า/);
fails('ใบที่รับชำระแล้วแก้ไม่ได้', ctx.editSalesOrderAdmin(S, { id: 41, items: [{ productId: '101', unitCode: 'CT', qty: 1 }] }), /รับชำระเงินแล้ว/);
fails('ไม่มีรายการ → ปฏิเสธ', ctx.editSalesOrderAdmin(S, { id: 40, items: [] }), /อย่างน้อย 1/);
fails('วันนัดส่งรูปแบบผิด → ปฏิเสธ', ctx.editSalesOrderAdmin(S, { id: 40, items: [{ productId: '101', unitCode: 'CT', qty: 1 }], requestedDeliveryDate: '5/10/2026' }), /yyyy-MM-dd/);
fails('สินค้าที่ไม่อยู่ในชุดราคา → ปฏิเสธ (ผ่านเครื่องคิดราคาตัวเดียวกับตอนเปิดบิล) และไม่แตะอะไรเลย',
  ctx.editSalesOrderAdmin(S, { id: 40, items: [{ productId: '999', unitCode: 'CT', qty: 1 }] }), /ชุดราคา/);
eq('  ปฏิเสธแล้วของเดิมยังอยู่ครบ (บรรทัด/ยอดจอง/ยอดบิล)', [t.order_items.filter(i => i.order_id === 40).length, resOf(40), row(40).total], [1, [['101', 24]], 800]);

let e = ctx.editSalesOrderAdmin(S, { id: 40, items: [{ productId: '102', unitCode: 'CT', qty: 3 }, { productId: '101', unitCode: 'CT', qty: 1 }], requestedDeliveryDate: '2026-10-09' });
eq('แก้ได้: เปลี่ยนรหัสสินค้า/จำนวน/วันนัดส่ง แล้วคิดราคาใหม่ (4 ลัง × 100)', [e.success, e.total, e.previousTotal], [true, 400, 800]);
eq('  บรรทัดบิลถูกแทนที่ทั้งชุด (ไม่ใช่พ่วง)', t.order_items.filter(i => i.order_id === 40).map(i => [i.product_id, i.qty, i.base_qty]).sort(), [['101', 1, 12], ['102', 3, 36]]);
eq('  ยอดจองเดิมถูกปลด · จองใหม่ตามรายการใหม่ (หน่วยฐาน)', resOf(40).sort(), [['101', 12], ['102', 36]]);
eq('  เลขที่เอกสาร/สถานะคงเดิม · วันนัดส่งใหม่ · ยอดบิลใหม่', [row(40).order_code, row(40).status, row(40).requested_delivery_date, row(40).total], ['SO-ED-1', 'accepted', '2026-10-09', 400]);
eq('  ติดธง "ศูนย์แก้ไขแล้ว" (ชื่อผู้แก้ + เวลา)', [row(40).center_edited_by, row(40).center_edited_at], ['แอดมินบริษัท', '2026-09-26 12:00:00']);
eq('  ยอดขายรายวัน: ขยับเฉพาะส่วนต่าง (−400) ที่วันที่เปิดบิล ไม่นับจำนวนใบเพิ่ม', DAILY[DAILY.length - 1], ['2026-10-01', 0, -400]);
eq('  ประวัติสถานะ: สถานะเดิม→เดิม พร้อมสรุปก่อน-หลัง', (() => { const l = logs(40).pop(); return [l.from_status, l.to_status, /ศูนย์แก้ไขรายการ/.test(l.note), /101×2 CT/.test(l.note), /102×3 CT/.test(l.note), /วันนัดส่ง 2026-10-09/.test(l.note)]; })(),
  ['accepted', 'accepted', true, true, true, true]);
e = ctx.editSalesOrderAdmin(S, { id: 40, items: [{ productId: '101', unitCode: 'CT', qty: 1 }], requestedDeliveryDate: '' });
eq('ส่งวันนัดว่าง = ล้างวันนัด · ไม่ส่ง = ไม่แตะ', [e.success, row(40).requested_delivery_date], [true, '']);
e = ctx.editSalesOrderAdmin(S, { id: 40, items: [{ productId: '101', unitCode: 'CT', qty: 2 }] });
eq('  (ไม่ส่งวันนัดมา → วันนัดเดิมไม่ถูกแตะ)', [e.success, row(40).requested_delivery_date], [true, '']);

console.log('\n== changeSalesOrderCustomer: เปลี่ยนร้านค้าของบิล (1 ธ.ค. 2026) ==');
{
  const SHOPS = { 1: { record_id: 1, name: 'ร้านเดิม', customer_code: 'C1', tenant_id: 'T1' }, 7: { record_id: 7, name: 'ร้านใหม่', customer_code: 'C7', tenant_id: 'T1' },
    8: { record_id: 8, name: 'ร้านปิด', customer_code: 'C8', tenant_id: 'T1', status: 'inactive' }, 9: { record_id: 9, name: 'ร้านตัวแทนอื่น', tenant_id: 'T2' } };
  ctx._customerInTenant = id => (SHOPS[id] && SHOPS[id].tenant_id === 'T1' ? SHOPS[id] : null);
  const oc = ctx.centralObjects;
  ctx.centralObjects = n => (n === 'customers' ? Object.values(SHOPS) : oc(n));
  ctx.customerFullName = c => c.name;
  ctx.customerSaleGate = c => (c.status === 'inactive' ? { success: false, message: 'ลูกค้า ' + c.name + ' ถูกปิดการใช้งานแล้ว' } : null);
  let hasInv = false;
  ctx._arInvoiceOf = () => (hasInv ? { record_id: 1 } : null);
  const touched = [], dropped = [];
  ctx.touchCustomerLastSale = (id, d) => touched.push([String(id), d]);
  ctx._bzDashDrop = id => dropped.push(String(id));
  const mk = (id, extra) => t.sales_orders.push(Object.assign({ record_id: id, order_code: 'SO-CC-' + id, customer_id: 0, total: 500, payment_method: 'cash',
    fulfillment_type: 'office_delivery', status: 'confirmed', payment_status: 'unpaid', paid_amount: 0, created_at: '2026-11-29 10:00:00', campaign_id: '5' }, extra || {}));
  mk(190); mk(191, { tax_invoice_no: 'TAX-9' }); mk(192, { paid_amount: 100 }); mk(193, { status: 'cancelled' }); mk(194, { receipt_no: 'RC-1' });
  mk(195, { status: 'rejected' }); mk(196, { customer_id: 1, campaign_id: '' });
  const blocks = id => ctx._custChangeBlockReason(row(id));
  eq('ใบปกติเปลี่ยนร้านได้ (ไม่มีเหตุกั้น)', blocks(190), '');
  eq('ออกใบกำกับแล้ว/รับเงินแล้ว/ออกใบเสร็จแล้ว/ยกเลิก/ปฏิเสธ = กั้นทั้งหมด', [191, 192, 194, 193, 195].map(i => !!blocks(i)), [true, true, true, true, true]);

  fails('ออกใบกำกับภาษีแล้ว → ปฏิเสธ พร้อมชี้ใบลดหนี้', ctx.changeSalesOrderCustomer(S, { id: 191, customerId: 7 }), /ใบกำกับภาษี.*ใบลดหนี้/);
  fails('รับเงินแล้ว → ปฏิเสธ', ctx.changeSalesOrderCustomer(S, { id: 192, customerId: 7 }), /รับชำระ/);
  hasInv = true;
  fails('ตั้งลูกหนี้ (ใบแจ้งหนี้) แล้ว → ปฏิเสธ', ctx.changeSalesOrderCustomer(S, { id: 190, customerId: 7 }), /ใบแจ้งหนี้/);
  hasInv = false;
  fails('ไม่เลือกร้าน → ปฏิเสธ', ctx.changeSalesOrderCustomer(S, { id: 190, customerId: '' }), /เลือกร้าน/);
  fails('ร้านของตัวแทนอื่น → ปฏิเสธ (ตอบเหมือนไม่มี)', ctx.changeSalesOrderCustomer(S, { id: 190, customerId: 9 }), /ไม่พบร้านนี้/);
  fails('ร้านที่ปิดการใช้งาน → ปฏิเสธด้วยด่านเดียวกับตอนขาย', ctx.changeSalesOrderCustomer(S, { id: 190, customerId: 8 }), /ปิดการใช้งาน/);
  fails('ร้านเดิม → ปฏิเสธ', ctx.changeSalesOrderCustomer(S, { id: 196, customerId: 1 }), /ร้านนี้อยู่แล้ว/);
  eq('ที่ปฏิเสธมาทั้งหมด ไม่แตะบิลสักใบ', [row(190).customer_id, row(191).customer_id, row(192).customer_id], [0, 0, 0]);

  const nLog = logs(190).length;
  const r = ctx.changeSalesOrderCustomer(S, { id: 190, customerId: 7 });
  eq('★ ลูกค้าทั่วไป → ร้านจริง สำเร็จ · ยอดบิลไม่ขยับ · สถานะไม่ขยับ', [r.success, String(row(190).customer_id), row(190).total, row(190).status], [true, '7', 500, 'confirmed']);
  eq('ประวัติบิลบันทึกว่าเปลี่ยนจากใคร เป็นใคร (สถานะเดิม→เดิม)', (() => { const l = logs(190).pop(); return [logs(190).length - nLog, l.from_status, l.to_status, /ลูกค้าทั่วไป → C7 ร้านใหม่/.test(l.note), /ยอดบิลไม่เปลี่ยน/.test(l.note)]; })(), [1, 'confirmed', 'confirmed', true, true]);
  eq('ประทับวันที่ซื้อล่าสุดของร้านใหม่ด้วยวันที่เปิดบิล', touched, [['7', '2026-11-29']]);
  eq('บิลแคมเปญ → ล้างแคชแดชบอร์ดแคมเปญ (ร้านที่ซื้อเปลี่ยน)', dropped, ['5']);
  const r2 = ctx.changeSalesOrderCustomer(S, { id: 196, customerId: 7 });
  eq('เปลี่ยนจากร้านหนึ่งเป็นอีกร้านก็ได้ · ใบที่ไม่ใช่แคมเปญไม่ล้างแคชแดชบอร์ด', [r2.success, String(row(196).customer_id), /C1 ร้านเดิม → C7 ร้านใหม่/.test(logs(196).pop().note), dropped.length], [true, '7', true, 1]);
  eq('router ลงทะเบียน action', /changeSalesOrderCustomer:\s*changeSalesOrderCustomer/.test(B('05_router.gs')), true);
  eq('หน้าจอ: action อยู่ใน MUTATING_ACTIONS (วงหมุน+กันกดซ้ำ)', /MUTATING_ACTIONS = new Set\([^;]*'changeSalesOrderCustomer'/.test(fs.readFileSync(path.join(__dirname, '..', 'frontend-admin', 'index.html'), 'utf8')), true);
  ctx.centralObjects = oc;
}

console.log('\n── ★ ใบส่งสินค้ามีเลขของตัวเอง ออกตอน "พร้อมจัดส่ง" (แอดมินขอ 6 ต.ค. 2026) ──');
{
  // ใบใหม่ office_delivery เดินถึง "พร้อมจัดส่ง"
  t.sales_orders.push({ record_id: 50, order_code: 'SO-50', customer_id: 1, total: 100,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-09-26 09:00:00' });
  t.order_items.push({ record_id: 500, order_id: 50, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });

  eq('ก่อนถึงพร้อมจัดส่ง ยังไม่มีเลขใบส่งของ', !row(50).delivery_order_no, true);

  /* ★ 8 ต.ค. 2026 เจ้าของระบบย้ายจุดออกเลข: ใบจัดของ+ใบส่งสินค้าออกตอน "อนุมัติ/เตรียมจัดส่ง"
     (คนคลังต้องถือใบไปหยิบของ ต้องมีตั้งแต่เริ่มจัด) ส่วนใบกำกับภาษียังออกตอนส่งมอบตามภาระภาษี */
  t.sales_orders.push({ record_id: 52, order_code: 'SO-52', customer_id: 1, total: 100,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'confirmed',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-08 09:00:00' });
  t.order_items.push({ record_id: 520, order_id: 52, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });
  const n52 = ctx.docNoCalls;
  let a52 = ctx.updateSalesOrderStatus(S, { id: 52, status: 'accepted' });
  eq('รับงาน → ออกเลขใบจัดของ + ใบส่งสินค้า',
    [a52.success, /^PICK-/.test(row(52).picking_no || ''), /^DO-/.test(row(52).delivery_order_no || '')],
    [true, true, true]);
  eq('  ★ ยังไม่ออกใบกำกับภาษี (ภาระภาษีเกิดตอนส่งมอบ ไม่ใช่ตอนรับงาน)', !row(52).tax_invoice_no, true);
  eq('  กินตัวนับแค่สองชนิด ไม่เกินนั้น', ctx.docNoCalls - n52, 2);
  const keep52 = row(52).delivery_order_no;
  const n52b = ctx.docNoCalls;
  ctx.updateSalesOrderStatus(S, { id: 52, status: 'ready_to_ship' });
  eq('พร้อมจัดส่ง → ออกเฉพาะใบกำกับภาษีเพิ่ม เลขใบส่งของเดิมไม่เปลี่ยน',
    [/^TAX-/.test(row(52).tax_invoice_no || ''), row(52).delivery_order_no, ctx.docNoCalls - n52b],
    [true, keep52, 1]);

  const before = ctx.docNoCalls;
  let d = ctx.updateSalesOrderStatus(S, { id: 50, status: 'ready_to_ship' });
  eq('เข้าสถานะพร้อมจัดส่ง → ได้เลขใบส่งของ', [d.success, /^DO-/.test(row(50).delivery_order_no || '')], [true, true]);
  eq('  ตอบกลับหน้าจอพร้อมเลขเลย ไม่ต้องโหลดใหม่', d.deliveryOrderNo, row(50).delivery_order_no);
  eq('  ติดเวลาที่ออกเลขไว้ด้วย', !!row(50).delivery_order_at, true);
  // ★ 7 ต.ค. 2026 — จุดนี้ออกเลขให้ 3 ชนิดพร้อมกัน (ใบจัดของ · ใบส่งสินค้า · ใบกำกับภาษี)
  eq('  ออกเลขครบสามชนิดในครั้งเดียว ไม่เกินนั้น', ctx.docNoCalls - before, 3);
  eq('  ★ ได้เลขของแต่ละชนิดจริง ไม่ใช่เลขใบสั่งขายซ้ำกัน',
    [/^PICK-/.test(row(50).picking_no || ''), /^DO-/.test(row(50).delivery_order_no || ''),
     /^TAX-/.test(row(50).tax_invoice_no || '')], [true, true, true]);

  const issued = row(50).delivery_order_no;
  // ★ ถอยกลับแล้วเดินหน้าใหม่ — ใบที่พิมพ์ส่งไปกับรถแล้วต้องยังอ้างเลขเดิมได้
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'accepted' });
  const mid = ctx.docNoCalls;
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'ready_to_ship' });
  eq('★★ ถอยกลับแล้วเดินหน้าใหม่ ต้องได้เลขเดิม ไม่ใช่เลขใหม่', row(50).delivery_order_no, issued);
  eq('  และต้องไม่กินตัวนับเลขเอกสารเพิ่ม (ทั้งสามชนิด)', ctx.docNoCalls - mid, 0);
  /* ★★ ข้อนี้เคยจับบั๊กจริงตอนเพิ่มเลขเอกสารชนิดใหม่: หัวชีตจำลองไม่มีคอลัมน์ใหม่
     `_updateOrderRow` จึงทิ้งค่าเงียบๆ แล้วรอบถัดไปออกเลขใหม่ซ้ำ — ของจริงจะเลขกระโดดทุกครั้งที่กด */
  eq('  เลขทั้งสามถูกเขียนลงชีตจริง ไม่ได้หายไประหว่างทาง',
    [!!row(50).picking_no, !!row(50).delivery_order_no, !!row(50).tax_invoice_no], [true, true, true]);

  // เดินต่อไปสถานะถัดๆ ไปก็ไม่ออกเลขใหม่
  const mid2 = ctx.docNoCalls;
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'delivering' });
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'completed' });
  eq('  เดินต่อจนจัดส่งแล้ว ก็ยังเป็นเลขเดิมและไม่ออกใหม่',
    [row(50).delivery_order_no, ctx.docNoCalls - mid2], [issued, 0]);
}

console.log('\n── ★ ตั้งลูกหนี้อัตโนมัติตอน "พร้อมจัดส่ง" (เจ้าของระบบสั่ง 6 ต.ค. 2026) ──');
{
  // ใบ 50 ข้างบนเป็นเครดิต และเพิ่งเดินผ่าน "พร้อมจัดส่ง" ไปสองรอบ (ครั้งแรก + ถอยกลับแล้วเดินใหม่)
  const call50 = ctx.arCalls.filter(c => String(c.salesOrderId) === '50');
  eq('บิลเครดิตเข้าพร้อมจัดส่ง → เรียกตั้งลูกหนี้ให้ พร้อมสมุดของเจ้าของบิล',
    [call50.length > 0, call50[0] && call50[0].tenantId, call50[0] && call50[0].book], [true, 'T1', 'T1']);
  /* ★ กันซ้ำเป็นหน้าที่ของ createArInvoice (เช็ค sales_order_id ในสมุดนั้น) ไม่ใช่ของตัวเรียก
     ตัวเรียกจึงเรียกทุกครั้งที่ "เพิ่งเข้า" สถานะนี้ได้ โดยไม่ต้องรู้ว่าเคยออกไปแล้วหรือยัง
     — ที่ต้องไม่เกิดคือเรียกตอนเดินสถานะอื่น ซึ่งเช็คด้วยสองเคสถัดไป */
  const n0 = ctx.arCalls.length;
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'delivering' });
  ctx.updateSalesOrderStatus(S, { id: 50, status: 'completed' });
  eq('  เดินสถานะอื่นต่อไม่เรียกซ้ำ', ctx.arCalls.length - n0, 0);

  // ขายสด: เก็บเงินหน้าร้านแล้ว ไม่มีลูกหนี้ให้ตั้ง
  t.sales_orders.push({ record_id: 51, order_code: 'SO-51', customer_id: 1, total: 100,
    payment_method: 'cash', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'paid', paid_amount: 100, created_at: '2026-09-26 09:00:00' });
  t.order_items.push({ record_id: 501, order_id: 51, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });
  const n1 = ctx.arCalls.length;
  let dc = ctx.updateSalesOrderStatus(S, { id: 51, status: 'ready_to_ship' });
  eq('บิลขายสดไม่ตั้งลูกหนี้ แต่ยังได้เลขใบส่งของตามปกติ',
    [ctx.arCalls.length - n1, dc.success, /^DO-/.test(row(51).delivery_order_no || '')], [0, true, true]);

  /* ★★ ออกใบแจ้งหนี้ไม่สำเร็จ ต้อง "ไม่ล้มการเปลี่ยนสถานะ" — ของแพ็คขึ้นรถไปแล้ว ย้อนกลับไม่ได้
     ถ้าปล่อยให้ล้มทั้งใบ คนหน้างานจะกดไม่ผ่านแล้วไปหาทางลัดแทน ซึ่งแย่กว่าการค้างใบแจ้งหนี้ไว้ */
  ctx.arShouldFail = true;
  t.sales_orders.push({ record_id: 52, order_code: 'SO-52', customer_id: 1, total: 100,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-09-26 09:00:00' });
  t.order_items.push({ record_id: 502, order_id: 52, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });
  let df = ctx.updateSalesOrderStatus(S, { id: 52, status: 'ready_to_ship' });
  eq('ตั้งลูกหนี้ล้ม → สถานะยังเปลี่ยนสำเร็จ และบอกเหตุผลกลับไปเป็นคำเตือน',
    [df.success, row(52).status, /ยังไม่ได้ตั้งลูกหนี้/.test(df.warning || ''),
     /เครดิต/.test(df.warning || '')], [true, 'ready_to_ship', true, true]);
  eq('  และยังได้เลขใบส่งของตามปกติ', /^DO-/.test(row(52).delivery_order_no || ''), true);
  ctx.arShouldFail = false;
}

console.log('\n── ★ ใบเสร็จรับเงินมีเลขของตัวเอง ออกตอนรับเงินครั้งแรก (แอดมินขอ 7 ต.ค. 2026) ──');
{
  t.sales_orders.push({ record_id: 60, order_code: 'SO-60', customer_id: 1, total: 1000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-09-26 09:00:00' });
  t.order_items.push({ record_id: 600, order_id: 60, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });
  eq('ยังไม่ได้เงิน = ยังไม่มีเลขใบเสร็จ', !row(60).receipt_no, true);

  ctx.updateSalesOrderStatus(S, { id: 60, paidAmount: 400 });
  const firstRc = row(60).receipt_no;
  eq('รับชำระบางส่วนครั้งแรก → ออกใบเสร็จให้ทันที (ผู้จ่ายต้องได้หลักฐานตั้งแต่ครั้งแรก)',
    [/^RC-/.test(firstRc || ''), row(60).payment_status], [true, 'partial']);
  const midRc = ctx.docNoCalls;
  ctx.updateSalesOrderStatus(S, { id: 60, paidAmount: 1000 });
  eq('★ รับงวดถัดไปใช้เลขเดิม ไม่ออกใบใหม่ และไม่กินตัวนับเพิ่ม',
    [row(60).receipt_no, row(60).payment_status, ctx.docNoCalls - midRc], [firstRc, 'paid', 0]);
}

/* ══ ถึงขั้นแล้วแต่ยังไม่มีเลข → กดพิมพ์แล้วออกเลขให้ (ensureSaleDocNo, เจ้าของระบบสั่ง 8 ต.ค. 2026) ══
   ใช้กับบิลที่เดินผ่านขั้นนั้นไปก่อนกติกาใหม่มีผล — ไม่งั้นต้องถอยสถานะกลับไปเดินใหม่เพื่อให้ได้เลข */
console.log('\n── กดพิมพ์แล้วออกเลขย้อนหลังให้เอกสารที่ถึงขั้นแล้วแต่ยังไม่มี ──');
{
  // ใบที่ "รับงานแล้ว" แต่ไม่มีเลขใบจัดของ/ใบส่งสินค้า (บิลเก่าก่อนย้ายจุดออกเลข)
  t.sales_orders.push({ record_id: 70, order_code: 'SO-70', customer_id: 1, total: 500,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-01 09:00:00' });
  t.order_items.push({ record_id: 700, order_id: 70, product_id: '101', unit_code: 'CT', qty: 1, base_qty: 1 });

  const n70 = ctx.docNoCalls;
  let e = ctx.ensureSaleDocNo(S, { id: 70, kinds: ['picking', 'delivery'] });
  eq('รับงานแล้วแต่ไม่มีเลข → กดพิมพ์แล้วออกให้ทั้งสองใบ',
    [e.success, /^PICK-/.test(row(70).picking_no || ''), /^DO-/.test(row(70).delivery_order_no || ''), ctx.docNoCalls - n70],
    [true, true, true, 2]);
  eq('  ตอบเลขกลับไปให้หน้าจอใช้ต่อได้เลย ไม่ต้องโหลดใบใหม่',
    [e.docNos.pickingNo, e.docNos.deliveryOrderNo], [row(70).picking_no, row(70).delivery_order_no]);

  const keep = row(70).picking_no, n70b = ctx.docNoCalls;
  e = ctx.ensureSaleDocNo(S, { id: 70, kinds: ['picking', 'delivery'] });
  eq('★★ กดพิมพ์ซ้ำ ต้องได้เลขเดิมและไม่กินตัวนับเพิ่ม',
    [e.success, row(70).picking_no, ctx.docNoCalls - n70b, e.issued.length], [true, keep, 0, 0]);

  eq('ยังไม่ถึงขั้น = ไม่ออกให้ (ใบกำกับภาษีต้องถึง "พร้อมจัดส่ง" ก่อน)',
    [ctx.ensureSaleDocNo(S, { id: 70, kinds: ['tax'] }).success, !row(70).tax_invoice_no], [true, true]);
  eq('ยังไม่ได้เงิน = ไม่ออกใบเสร็จให้',
    [ctx.ensureSaleDocNo(S, { id: 70, kinds: ['receipt'] }).success, !row(70).receipt_no], [true, true]);

  // ใบที่ "ยืนยันแล้ว" ยังไม่รับงาน — ขอใบจัดของก็ยังไม่ให้
  t.sales_orders.push({ record_id: 71, order_code: 'SO-71', customer_id: 1, total: 500,
    payment_method: 'cash', fulfillment_type: 'office_delivery', status: 'confirmed',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-01 09:00:00' });
  const n71 = ctx.docNoCalls;
  eq('ยืนยันแล้วแต่ยังไม่รับงาน → ยังไม่ออกใบจัดของให้ และไม่กินตัวนับ',
    [ctx.ensureSaleDocNo(S, { id: 71, kinds: ['picking'] }).success, !row(71).picking_no, ctx.docNoCalls - n71],
    [true, true, 0]);

  eq('บิลที่ไม่มีอยู่จริง → ตอบไม่สำเร็จ', ctx.ensureSaleDocNo(S, { id: 9999, kinds: ['picking'] }).success, false);
  eq('ไม่ระบุชนิดเอกสาร → ตอบไม่สำเร็จ', ctx.ensureSaleDocNo(S, { id: 70 }).success, false);
}

/* ══════════ รอบจัดส่ง · ของค้างส่ง — แต่ละครั้งเดินสถานะอิสระ (48_delivery_rounds.gs · 18 ธ.ค. 2026) ══════════
   โจทย์จริงจากแอดมินศูนย์: ของไม่พอส่งทั้งใบ ต้องส่งเท่าที่มี แล้วส่งที่เหลือภายหลัง โดย **ยอดบิลต้องไม่ขยับ**
   18 ธ.ค. 2026: เจ้าของระบบสั่งให้ "ไม่ต้องรอเรียงคิว" — ครั้งที่ 2 ส่งก่อนครั้งที่ 1 ก็ได้ · หลายครั้งเดินพร้อมกันได้ ·
   ตัดสต็อก/ออกใบกำกับภาษี/ตั้งลูกหนี้ ตอน "ครั้งนั้น" เข้าพร้อมจัดส่ง · สถานะบิลคำนวณจากรอบ */
console.log('\n══ รอบจัดส่ง · ของค้างส่ง (แต่ละครั้งเดินอิสระ) ══');
{
  WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '301', qty: 60, avg_cost: 10 });
  WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '302', qty: 60, avg_cost: 20 });
  // บิล 10 ลัง (×12 = 120 ชิ้น) + 5 ลัง (×6 = 30 ชิ้น) · ของในคลังพอแค่ครึ่งแรกของ 301
  t.sales_orders.push({ record_id: 80, order_code: 'SO-80', customer_id: 1, subtotal: 15000, discount: 0, total: 15000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'pending_delivery',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-14 09:00:00' });
  t.order_items.push({ record_id: 8001, order_id: 80, product_id: '301', unit_code: 'CT', unit_factor: 12, qty: 10, base_qty: 120, price: 1000, line_total: 10000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  t.order_items.push({ record_id: 8002, order_id: 80, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 5, base_qty: 30, price: 1000, line_total: 5000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  const rd80 = () => (t.delivery_rounds || []).filter(x => String(x.order_id) === '80');

  r = ctx.updateSalesOrderStatus(S, { id: 80, status: 'accepted' });
  eq('รับงาน: ออกใบจัดของ/ใบส่งสินค้า + กันของไว้ทั้งใบ',
    [r.success, /^PICK-/.test(row(80).picking_no), resOf(80).sort()], [true, true, [['301', 120], ['302', 30]]]);
  const pick1 = row(80).picking_no, do1 = row(80).delivery_order_no;

  console.log('  -- ข้อ 2: ยอดคงเหลือในคลังต้องเห็นได้จากในบิล --');
  let dp = ctx.getSaleDeliveryPlan(S, { id: 80 });
  eq('getSaleDeliveryPlan บอก: สั่ง · ของในคลัง · ที่คนอื่นจองไว้ · ส่งได้กี่ลัง · ขาดอีกกี่ชิ้น',
    dp.lines.map(l => [l.productId, l.ordered, l.onHand, l.reservedOther, l.canShip, l.shortBase]),
    [['301', 10, 60, 0, 5, 60], ['302', 5, 60, 0, 10, 0]]);
  eq('  ★ "ขายได้จริง" ไม่หักยอดที่ระบบกันไว้ให้ใบนี้เอง', [dp.lines[0].reservedMine, dp.lines[0].available, dp.lines[0].canShip], [120, 60, 5]);
  eq('  ยังไม่เคยแยกครั้ง → ไม่มีตารางรอบ แต่เพิ่มครั้งส่งได้ (อยู่ขั้นรับงาน)', [dp.hasRounds, dp.rounds.length, dp.canAddRound], [false, 0, true]);

  console.log('  -- เพิ่มครั้งส่ง --');
  fails('จัดเกินที่สั่งไว้ไม่ได้', ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 11 }] }), /จัดเกินที่เหลือ/);
  fails('จำนวนติดลบไม่ได้', ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: -1 }] }), /ไม่ติดลบ/);
  fails('ไม่มีของจะส่งเลย = ไม่ใช่การแยกครั้ง', ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 0 }] }), /อย่างน้อย 1 รายการ/);
  eq('ส่งครบทั้งใบ = ไม่มีของค้าง → ไม่สร้างแถวรอบเลย (บิลเดินทางเดิม)',
    [ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 10 }, { itemId: 8002, qty: 5 }] }).noSplitNeeded, rd80().length], [true, 0]);

  let sp = ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 5 }, { itemId: 8002, qty: 5 }] });
  eq('ครั้งที่ 1 = 301×5 + 302×5 · ยังไม่ได้จัดเข้าครั้งไหน: 301 อีก 5',
    [sp.success, sp.roundNo, sp.shortLines, row(80).ship_round_no, row(80).backorder_lines, row(80).status], [true, 1, 1, 1, 1, 'accepted']);
  eq('  ★ ครั้งที่ 1 ใช้เลขใบจัดของ/ใบส่งสินค้าที่ออกไว้แล้วตอนรับงาน (อาจพิมพ์ไปแล้ว ห้ามเปลี่ยน)', [sp.pickingNo, sp.deliveryOrderNo], [pick1, do1]);
  eq('  ★★ ยอดบิลไม่ขยับแม้แต่บาทเดียว (หัวใจของงานนี้)', [row(80).total, row(80).subtotal], [15000, 15000]);
  eq('  ประวัติบันทึกว่าเพิ่มครั้งอะไรไว้', /เพิ่มครั้งส่งที่ 1.*ยังไม่ได้จัดเข้าครั้งไหน/.test(logs(80).pop().note), true);

  sp = ctx.saveDeliveryRound(S, { id: 80, roundId: rd80()[0].record_id, lines: [{ itemId: 8001, qty: 5 }, { itemId: 8002, qty: 5 }] });
  eq('ส่ง roundId = แก้ครั้งเดิม ไม่เปิดครั้งใหม่ และไม่ออกเลขเอกสารใหม่', [sp.roundNo, rd80().length, sp.pickingNo], [1, 1, pick1]);

  let sp2 = ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 5 }] });
  eq('★ เพิ่มครั้งที่ 2 ได้ทันทีโดยไม่ต้องรอครั้งที่ 1 ส่งเสร็จ · ได้เลขใบจัดของ/ใบส่งสินค้าของตัวเอง',
    [sp2.success, sp2.roundNo, sp2.shortLines, sp2.pickingNo !== pick1, sp2.deliveryOrderNo !== do1, row(80).backorder_lines], [true, 2, 0, true, true, 0]);
  fails('จัดเข้าครั้งอื่นไปหมดแล้ว เพิ่มของที่ไม่เหลือไม่ได้', ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 1 }] }), /จัดเกินที่เหลือ/);
  fails('★ แก้ครั้งที่ 1 ให้เกินที่เหลือไม่ได้ (นับของที่อยู่ในครั้งอื่นด้วย)', ctx.saveDeliveryRound(S, { id: 80, roundId: rd80()[0].record_id, lines: [{ itemId: 8001, qty: 6 }] }), /จัดเกินที่เหลือ/);

  console.log('  -- ★ ครั้งที่ 2 พร้อมจัดส่งก่อนครั้งที่ 1 (ไม่ต้องเรียงคิว) --');
  const nAr = ctx.arCalls.length, nDoc = ctx.docNoCalls;
  const R1 = () => rd80()[0], R2 = () => rd80()[1];
  r = ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R2().record_id, status: 'ready' });
  eq('ครั้งที่ 2 → พร้อมจัดส่ง: ตัดสต็อก "เฉพาะของครั้งที่ 2" (301×5 = 60 ชิ้น)', [r.success, R2().status, whQty(301), whQty(302)], [true, 'ready', 0, 60]);
  eq('  สถานะบิลคำนวณจากรอบ → พร้อมจัดส่ง (ครั้งที่ 1 ยังเตรียมจัดอยู่)', [row(80).status, r.orderStatus, R1().status], ['ready_to_ship', 'ready_to_ship', 'open']);
  eq('  ★ ออกใบกำกับภาษี + ตั้งลูกหนี้ของครั้งที่ 2 ใบเดียว (ครั้งที่ 1 ยังไม่ออก)',
    [/^TAX-IV-/.test(R2().tax_invoice_no || ''), !!R1().tax_invoice_no, ctx.arCalls.length - nAr, ctx.arCalls[ctx.arCalls.length - 1].deliveryRoundId === R2().record_id], [true, false, 1, true]);
  eq('  ★ ยอดจอง = ของที่ยังไม่ออกจากคลัง (301 อีก 60 · 302 ทั้ง 30) — ส่วนที่ตัดไปแล้วไม่กันซ้ำ', resOf(80).sort(), [['301', 60], ['302', 30]]);
  eq('  แถวบิลเก็บเลขใบกำกับใบแรกไว้ (ให้เมนูพิมพ์ทำงาน)', row(80).tax_invoice_no, R2().tax_invoice_no);

  fails('★ ครั้งที่ 1 พร้อมจัดส่งไม่ได้ถ้าของในคลังไม่พอ (ถูกตัดไปให้ครั้งที่ 2 แล้ว) · ไม่ขยับอะไรเลย',
    ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R1().record_id, status: 'ready' }), /ของในคลังไม่พอ/);
  eq('  ปฏิเสธแล้วครั้งที่ 1 ยังเป็นเตรียมจัด · สต็อกไม่ขยับ · ไม่ออกใบ', [R1().status, whQty(301), whQty(302), !!R1().tax_invoice_no], ['open', 0, 60, false]);
  fails('แก้ของในครั้งที่ 2 ไม่ได้แล้ว (ถูกตัดสต็อกไปแล้ว)', ctx.saveDeliveryRound(S, { id: 80, roundId: R2().record_id, lines: [{ itemId: 8001, qty: 4 }] }), /แก้ของในครั้งที่ 2 ไม่ได้/);
  fails('ข้ามขั้นไม่ได้', ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R1().record_id, status: 'shipped' }), /เดินทีละขั้น/);
  fails('ขั้นเดียวกับที่อยู่ ไม่ต้องเปลี่ยน', ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R2().record_id, status: 'ready' }), /อยู่แล้ว/);
  fails('★ สถานะระดับบิลเลื่อนเองไม่ได้ ต้องไปเลื่อนที่ครั้งส่ง', ctx.updateSalesOrderStatus(S, { id: 80, status: 'delivering' }), /แท็บ "การจัดส่ง"/);
  fails('★ ย้อนบิลไม่ได้ขณะมีครั้งที่เริ่มตัดของแล้ว (กดย้อนขั้นแล้วสต็อกของครั้งนั้นต้องไม่ถูกคืนเงียบๆ)', ctx.updateSalesOrderStatus(S, { id: 80, status: 'accepted' }), /ย้อนบิลไม่ได้/);
  eq('  ปุ่มสถานะระดับบิลไม่ให้เดินหน้า/ย้อน (nextStatuses ว่าง)', ctx.soNextStatusesFor(row(80), ctx.saleDeliveryPlan('T1', row(80))), []);

  console.log('  -- ของเข้าคลัง → ครั้งที่ 1 พร้อมจัดส่ง (สองครั้งเดินพร้อมกัน) --');
  WH.warehouse_stock.find(x => String(x.product_id) === '301').qty = 60;
  r = ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R1().record_id, status: 'ready' });
  eq('ตัดของครั้งที่ 1 (301×60 · 302×30) · ไม่เหลือยอดจอง', [r.success, whQty(301), whQty(302), resOf(80).length], [true, 0, 30, 0]);
  eq('  ★ ผลรวมใบกำกับ 2 ครั้ง = ยอดบิลเป๊ะ (ครั้งที่ออกทีหลังรับเศษ) · ลูกหนี้ 2 ใบ',
    [Math.round((R1().total + R2().total) * 100) / 100, ctx.arCalls.length - nAr], [15000, 2]);
  eq('  ใบกำกับสองใบคนละเลข · ใบจัดของ/ใบส่งสินค้าออกไว้ตอนเปิดครั้งแล้ว ไม่กินตัวนับเพิ่ม · ตัวนับ +2 (ใบกำกับ 2 ใบ)',
    [R1().tax_invoice_no !== R2().tax_invoice_no, ctx.docNoCalls - nDoc], [true, 2]);

  r = ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R2().record_id, status: 'delivering' });
  eq('ครั้งที่ 2 กำลังจัดส่ง → บิลเป็น "กำลังจัดส่ง" (ล้ำหน้าที่สุดของครั้งที่ยังไม่จบ)', [r.success, row(80).status], [true, 'delivering']);
  r = ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R2().record_id, status: 'shipped' });
  eq('★ ครั้งที่ 2 ส่งสำเร็จก่อนครั้งที่ 1 → บิลถอยมาที่ขั้นของครั้งที่ 1 (พร้อมจัดส่ง) ไม่ใช่ปิดบิล · ยังไม่ลงวันที่ส่ง',
    [r.success, row(80).status, !row(80).delivered_at, R2().status], [true, 'ready_to_ship', true, 'shipped']);
  eq('  ★ ของที่ส่งแล้วไม่งอกคืนเข้าคลัง · ป้ายบิล: ส่งแล้ว 1 จาก 2 ครั้ง', [whQty(301), row(80).ship_rounds_done, row(80).ship_rounds_total], [0, 1, 2]);
  ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R1().record_id, status: 'delivering' });
  r = ctx.updateDeliveryRoundStatus(S, { id: 80, roundId: R1().record_id, status: 'shipped' });
  eq('ครบทุกครั้ง → บิลปิดจริง · ลงวันที่ส่ง · ไม่เหลือยอดจอง',
    [row(80).status, !!row(80).delivered_at, rd80().map(x => x.status), resOf(80).length, row(80).ship_rounds_done], ['completed', true, ['shipped', 'shipped'], 0, 2]);
  eq('  ประวัติบิลเล่าครบว่าครั้งไหนเดินไปไหน', logs(80).some(l => /ครั้งที่ 2: พร้อมจัดส่ง → กำลังจัดส่ง/.test(l.note)) && logs(80).some(l => /ครั้งที่ 1: กำลังจัดส่ง → จัดส่งสำเร็จ/.test(l.note)), true);

  console.log('  -- ย้อนขั้นของครั้งเดียว = คืนของครั้งนั้นเข้าคลัง --');
  t.sales_orders.push({ record_id: 82, order_code: 'SO-82', customer_id: 1, subtotal: 3000, discount: 0, total: 3000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-12-18 09:00:00' });
  t.order_items.push({ record_id: 8201, order_id: 82, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 4, base_qty: 24, price: 750, line_total: 3000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  ctx.reserveStockForSale('T1', 'W1', { '302': 24 }, 82);
  const rd82 = () => t.delivery_rounds.filter(x => String(x.order_id) === '82');
  ctx.saveDeliveryRound(S, { id: 82, lines: [{ itemId: 8201, qty: 2 }] });
  ctx.saveDeliveryRound(S, { id: 82, lines: [{ itemId: 8201, qty: 2 }] });
  const w302 = whQty(302);
  ctx.updateDeliveryRoundStatus(S, { id: 82, roundId: rd82()[0].record_id, status: 'ready' });
  ctx.updateDeliveryRoundStatus(S, { id: 82, roundId: rd82()[1].record_id, status: 'ready' });
  eq('สองครั้งพร้อมจัดส่งพร้อมกัน → ตัดรวม 24 ชิ้น', [w302 - whQty(302), row(82).status], [24, 'ready_to_ship']);
  const taxNo1 = rd82()[0].tax_invoice_no;
  r = ctx.updateDeliveryRoundStatus(S, { id: 82, roundId: rd82()[0].record_id, status: 'open' });
  eq('★ ครั้งที่ 1 ย้อนกลับเตรียมจัด → คืนเฉพาะของครั้งที่ 1 (12 ชิ้น) ครั้งที่ 2 ยังถูกตัดอยู่', [r.success, w302 - whQty(302), rd82()[1].status, row(82).status], [true, 12, 'ready', 'ready_to_ship']);
  eq('  ใบกำกับของครั้งที่ 1 อยู่ต่อ (ออกครั้งเดียว) · ยอดจองกลับมากัน 12 ชิ้น', [rd82()[0].tax_invoice_no, resOf(82)], [taxNo1, [['302', 12]]]);
  fails('ครั้งที่ออกใบกำกับไปแล้ว แก้ของไม่ได้', ctx.saveDeliveryRound(S, { id: 82, roundId: rd82()[0].record_id, lines: [{ itemId: 8201, qty: 1 }] }), /ออกใบกำกับภาษี/);
  fails('ครั้งที่ออกใบกำกับไปแล้ว ยกเลิกไม่ได้', ctx.cancelDeliveryRound(S, { id: 82, roundId: rd82()[0].record_id }), /ออกใบกำกับภาษี/);
  const nAr82 = ctx.arCalls.length, nDoc82 = ctx.docNoCalls;
  ctx.updateDeliveryRoundStatus(S, { id: 82, roundId: rd82()[0].record_id, status: 'ready' });
  eq('  เดินหน้าใหม่ = ใช้ใบเดิม ไม่กินตัวนับ ไม่ตั้งลูกหนี้ซ้ำ', [ctx.docNoCalls - nDoc82, ctx.arCalls.length - nAr82, rd82()[0].tax_invoice_no], [0, 0, taxNo1]);

  console.log('  -- ยกเลิกครั้งส่ง --');
  t.sales_orders.push({ record_id: 83, order_code: 'SO-83', customer_id: 1, subtotal: 2000, discount: 0, total: 2000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-12-18 09:30:00' });
  t.order_items.push({ record_id: 8301, order_id: 83, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 2, base_qty: 12, price: 1000, line_total: 2000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  ctx.reserveStockForSale('T1', 'W1', { '302': 12 }, 83);
  const rd83 = () => t.delivery_rounds.filter(x => String(x.order_id) === '83');
  ctx.saveDeliveryRound(S, { id: 83, lines: [{ itemId: 8301, qty: 1 }] });
  eq('จัดครั้งที่ 1 = 1 ลัง · ค้าง 1 ลังที่ยังไม่ได้จัดเข้าครั้งไหน', [rd83().length, row(83).backorder_lines], [1, 1]);
  r = ctx.cancelDeliveryRound(S, { id: 83, roundId: rd83()[0].record_id });
  eq('ยกเลิกครั้งที่ยังเตรียมจัด → ของกลับเป็นยังไม่ได้จัดครั้งไหน · บิลยังอยู่ขั้นรับงาน',
    [r.success, rd83()[0].status, row(83).backorder_lines, row(83).status, resOf(83)], [true, 'cancelled', 1, 'accepted', [['302', 12]]]);
  ctx.saveDeliveryRound(S, { id: 83, lines: [{ itemId: 8301, qty: 2 }] });
  eq('  จัดครั้งใหม่ได้เต็มจำนวน (ครั้งที่ยกเลิกไม่นับ)', [rd83().length, rd83()[1].status, row(83).backorder_lines], [2, 'open', 0]);

  console.log('  -- ขอบรั้ว --');
  fails('บิลขายจากรถ แยกครั้งไม่ได้', ctx.saveDeliveryRound(S, { id: 2, lines: [{ itemId: 1, qty: 1 }] }), /ขายจากรถ/);
  fails('ใบที่ปิดแล้ว เพิ่มครั้งไม่ได้', ctx.saveDeliveryRound(S, { id: 80, lines: [{ itemId: 8001, qty: 1 }] }), /จัดครั้งส่งได้เฉพาะ/);
  fails('บิลที่ยังไม่แยกครั้ง เลื่อนสถานะครั้งไม่ได้', ctx.updateDeliveryRoundStatus(S, { id: 1, roundId: 1, status: 'ready' }), /ยังไม่ได้แยกครั้งส่ง/);
  eq('บิลขายจากรถ: ไม่มีคลังกลางให้ดู → applicable:false ไม่ต้องวาดการ์ดอะไร', ctx.getSaleDeliveryPlan(S, { id: 2 }).applicable, false);

  console.log('  -- บิลเก่าที่ค้างตามโมเดลเดิม (รอบเดียวเปิดอยู่ + สถานะบิล กำลังจัดส่ง) อ่านเป็นสถานะของรอบนั้น --');
  t.sales_orders.push({ record_id: 84, order_code: 'SO-84', customer_id: 1, subtotal: 1000, discount: 0, total: 1000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'delivering',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-20 09:00:00', ship_round_no: 2, tax_invoice_no: 'TAX-OLD-1' });
  t.order_items.push({ record_id: 8401, order_id: 84, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 2, base_qty: 12, price: 500, line_total: 1000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  t.delivery_rounds.push({ record_id: 8410, order_id: 84, round_no: 1, status: 'shipped', total: 500, tax_invoice_no: 'TAX-OLD-1' });
  t.delivery_rounds.push({ record_id: 8411, order_id: 84, round_no: 2, status: 'open', total: 500, tax_invoice_no: 'TAX-OLD-2' });
  t.delivery_round_items.push({ record_id: 84101, round_id: 8410, order_id: 84, item_id: 8401, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 1, base_qty: 6 });
  t.delivery_round_items.push({ record_id: 84111, round_id: 8411, order_id: 84, item_id: 8401, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 1, base_qty: 6 });
  const p84 = ctx.saleDeliveryPlan('T1', row(84));
  eq('รอบเดียวที่เปิดอยู่ + บิลกำลังจัดส่ง → อ่านเป็น "กำลังจัดส่ง" · ของรอบนั้นนับเป็นของที่ถูกตัดแล้ว',
    [p84.rounds[1].status, p84.lines[0].shipped, p84.lines[0].cut, ctx.saleDerivedStatus(p84)], ['delivering', 1, 1, 'delivering']);
  r = ctx.updateDeliveryRoundStatus(S, { id: 84, roundId: 8411, status: 'shipped' });
  eq('  เดินต่อด้วยโมเดลใหม่ได้เลย (เขียนสถานะที่ถูกต้องลงรอบ) → บิลปิด',
    [r.success, t.delivery_rounds.find(x => x.record_id === 8411).status, row(84).status], [true, 'shipped', 'completed']);

  console.log('  -- ★ ยอดจองต้องไม่ถูกกันซ้ำสองชุด (บั๊กของเดิม) --');
  t.sales_orders.push({ record_id: 81, order_code: 'SO-81', customer_id: 1, total: 100,
    payment_method: 'cash', fulfillment_type: 'office_delivery', status: 'pending_delivery',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-14 10:00:00' });
  t.order_items.push({ record_id: 8003, order_id: 81, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 2, base_qty: 12, is_free: 0 });
  ctx.reserveStockForSale('T1', 'W1', { '302': 12 }, 61);      // recordSaleAdmin จองไว้ตั้งแต่เปิดบิล
  ctx.updateSalesOrderStatus(S, { id: 81, status: 'accepted' });
  eq('เปิดบิลแล้วจองไว้อยู่แล้ว → กดรับงานต้องไม่จองซ้ำอีกชุด (ของเดิมกันไว้ 2 เท่า "ขายได้จริง" ติดลบทั้งที่ของครบ)',
    resOf(81), [['302', 12]]);
  ctx.updateSalesOrderStatus(S, { id: 81, status: 'confirmed' });
  eq('ถอยกลับไปยืนยันแล้ว ยังกันของไว้เท่าเดิม (ยังเป็นคำมั่นกับลูกค้า)', resOf(81), [['302', 12]]);
}

/* ══════════ ใบกำกับภาษี/ใบแจ้งหนี้ ออกตามครั้งส่ง — ครั้งที่ออกใบท้ายสุดรับเศษ (15 ต.ค. 2026 · ปรับ 18 ธ.ค. 2026) ══════════
   ★ เดิมรับเศษที่ "ครั้งสุดท้ายที่ส่ง" — พอครั้งส่งเดินอิสระ ลำดับออกใบไม่ตรงลำดับส่ง จึงเปลี่ยนเป็น "ครั้งที่ออกใบท้ายสุด" */
console.log('\n══ ใบกำกับภาษี/ใบแจ้งหนี้ ตามครั้งส่ง ══');
{
  WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '401', qty: 999, avg_cost: 1 });
  WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '402', qty: 999, avg_cost: 1 });
  // บิล 15,000 (ตั้ง 16,000 − ส่วนลด 1,000 ซึ่งเฉลี่ยลงบรรทัดแรกไว้แล้วตอนขาย)
  t.sales_orders.push({ record_id: 90, order_code: 'SO-90', customer_id: 1, subtotal: 16000, discount: 1000, total: 15000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-15 09:00:00' });
  t.order_items.push({ record_id: 9001, order_id: 90, product_id: '401', unit_code: 'CT', unit_factor: 1, qty: 10, base_qty: 10,
    price: 1000, line_total: 10000, line_discount: 1000, is_free: 0, tax_status: 'vat' });
  t.order_items.push({ record_id: 9002, order_id: 90, product_id: '402', unit_code: 'CT', unit_factor: 1, qty: 5, base_qty: 5,
    price: 1200, line_total: 6000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  const rd90 = () => t.delivery_rounds.filter(x => String(x.order_id) === '90');

  const nAr = ctx.arCalls.length;
  ctx.saveDeliveryRound(S, { id: 90, lines: [{ itemId: 9001, qty: 5 }, { itemId: 9002, qty: 5 }] });   // ครั้งที่ 1: 401×5 + 402×5
  ctx.saveDeliveryRound(S, { id: 90, lines: [{ itemId: 9001, qty: 5 }] });                              // ครั้งที่ 2: 401×5 (ที่เหลือ)
  // ★ ครั้งที่ 2 ออกใบก่อน — ยังมี 402×5 อยู่ในครั้งที่ 1 ที่ยังไม่ออกใบ → ไม่ใช่ใบท้ายสุด จึงคิดตามสัดส่วน
  let r2 = ctx.updateDeliveryRoundStatus(S, { id: 90, roundId: rd90()[1].record_id, status: 'ready' });
  const round2 = rd90()[1];
  eq('ครั้งที่ 2 ออกใบก่อน → ยอดตามสัดส่วนของที่ส่ง (401×5: ราคา 5,000 − ส่วนลดเฉลี่ย 500)', [r2.success, /^TAX-IV-/.test(round2.tax_invoice_no || ''), round2.total, round2.discount], [true, true, 4500, 500]);
  eq('  ยอดของครั้ง: ก่อนภาษี + ภาษี = ยอดรวมเป๊ะ', Math.round((round2.subtotal_ex_vat + round2.vat_amount) * 100) / 100, round2.total);
  eq('  ตั้งลูกหนี้ของครั้งนั้นพร้อมยอดของครั้ง', (() => { const a = ctx.arCalls[ctx.arCalls.length - 1];
    return [a.salesOrderId, a.deliveryRoundId, a.subtotalExVat, a.vatAmount]; })(), [90, round2.record_id, round2.subtotal_ex_vat, round2.vat_amount]);

  let r1 = ctx.updateDeliveryRoundStatus(S, { id: 90, roundId: rd90()[0].record_id, status: 'ready' });
  const round1 = rd90()[0];
  eq('ครั้งที่ 1 ออกใบทีหลัง = ใบท้ายสุด → รับเศษที่เหลือจากยอดบิล (15,000 − 4,500)', [r1.success, round1.total, round1.discount], [true, 10500, 500]);
  eq('★★ ผลรวมทุกครั้ง = ยอดบิลเป๊ะ (รวม · ก่อนภาษี · ภาษี · ส่วนลด) แม้ออกใบสลับลำดับ', [
    Math.round(rd90().reduce((s, x) => s + x.total, 0) * 100) / 100,
    Math.round(rd90().reduce((s, x) => s + x.subtotal_ex_vat, 0) * 100) / 100,
    Math.round(rd90().reduce((s, x) => s + x.vat_amount, 0) * 100) / 100,
    Math.round(rd90().reduce((s, x) => s + x.discount, 0) * 100) / 100
  ], [15000, ctx._orderVat(row(90)).exVat, ctx._orderVat(row(90)).vat, 1000]);
  eq('  ได้ใบกำกับภาษี 2 ใบคนละเลข + ลูกหนี้ 2 ใบ', [round1.tax_invoice_no !== round2.tax_invoice_no, ctx.arCalls.length - nAr], [true, 2]);

  console.log('  -- บิลที่ไม่ได้แยกครั้ง ต้องทำงานเหมือนเดิมทุกอย่าง --');
  t.sales_orders.push({ record_id: 91, order_code: 'SO-91', customer_id: 1, subtotal: 1000, discount: 0, total: 1000,
    payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
    payment_status: 'unpaid', paid_amount: 0, created_at: '2026-10-15 09:30:00' });
  t.order_items.push({ record_id: 9101, order_id: 91, product_id: '401', unit_code: 'CT', unit_factor: 1, qty: 1, base_qty: 1,
    price: 1000, line_total: 1000, line_discount: 0, is_free: 0, tax_status: 'vat' });
  const nAr4 = ctx.arCalls.length;
  const r91 = ctx.updateSalesOrderStatus(S, { id: 91, status: 'ready_to_ship' });
  eq('ใบเดียวทั้งบิล: ใบกำกับภาษีอยู่บนแถวบิล · ตั้งลูกหนี้แบบไม่ผูกครั้ง',
    [r91.success, /^TAX-IV-/.test(row(91).tax_invoice_no || ''), !ctx.arCalls[ctx.arCalls.length - 1].deliveryRoundId,
     ctx.arCalls.length - nAr4], [true, true, true, 1]);
  eq('  และเดินสถานะระดับบิลต่อได้ตามปกติ (กำลังจัดส่ง → จัดส่งสำเร็จ)',
    [ctx.updateSalesOrderStatus(S, { id: 91, status: 'delivering' }).success, ctx.updateSalesOrderStatus(S, { id: 91, status: 'completed' }).success, row(91).status], [true, true, 'completed']);
  ctx.updateSalesOrderStatus(S, { id: 91, status: 'delivering' });
  ctx.updateSalesOrderStatus(S, { id: 91, status: 'ready_to_ship' });
  ctx.updateSalesOrderStatus(S, { id: 91, status: 'accepted' });   // ถอยกลับมาขั้นที่แยกครั้งได้
  fails('★ ใบที่ออกใบกำกับเต็มจำนวนไปแล้ว แยกครั้งย้อนหลังไม่ได้ (ใบกำกับจะกลายเป็นใบที่ระบุของเกินจริง)',
    ctx.saveDeliveryRound(S, { id: 91, lines: [{ itemId: 9101, qty: 1 }] }), /ยกเลิกใบกำกับภาษี/);
}

/* ══════════ บั๊ก prod: ใบที่พ้นร่างแล้วแต่เลขยังเป็น DRAFT- (16 ต.ค. 2026) ══════════
   ★★ สาเหตุ: มีสองทางที่พาใบออกจากร่าง แต่ออกเลขจริงอยู่ทางเดียว
     - พนักงานกดยืนยันในแอปมือถือ → confirmSalesOrder ออกเลขให้
     - ศูนย์เลื่อนสถานะเองจากหน้าแอดมิน → updateSalesOrderStatus **ไม่เคยแตะ order_code**
   ซึ่งทางหลังคือทางที่ศูนย์ใช้จริงเป็นส่วนใหญ่ เลขจึงค้างเป็น DRAFT- ตลอดชีวิตของใบนั้น
   (เจ้าของระบบเห็นบน prod: บิลสถานะ "พร้อมจัดส่ง" ถือเลข DRAFT-37) */
const SUPER_S = { adminUserId: '9', username: 'ultra', displayName: 'Ultra', role_code: 'super_admin', tenant_id: '' };
console.log('\n── เลขที่เอกสารตอนพ้นร่าง ──');
{
  const mkDraft = id => {
    t.sales_orders.push({ record_id: id, order_code: 'DRAFT-' + id, customer_id: 1,
      subtotal: 1000, discount: 0, total: 1000, payment_method: 'credit_term',
      fulfillment_type: 'office_delivery', status: 'draft', created_at: '2026-10-16 09:00:00' });
    return ctx.tenantRowById('T1', 'sales_orders', id);
  };
  const codeOf = id => (ctx.tenantRowById('T1', 'sales_orders', id) || {}).order_code;

  mkDraft(500);
  let r = ctx.updateSalesOrderStatus(S, { id: 500, status: 'confirmed' });
  eq('★★ ศูนย์เลื่อนร่าง → รออนุมัติ: ต้องได้เลขจริง ไม่ใช่ DRAFT-',
    [r.success, /^DRAFT-/.test(codeOf(500))], [true, false]);
  const real500 = codeOf(500);
  eq('  และเลขที่ได้ต้องเป็นรูปแบบเลขบิลจริง', /^SO-/.test(real500) || /\d{4}/.test(real500), true);
  /* changes ถูกรวมเป็นข้อความเดียวใน message (ไม่ได้คืนเป็น array) — เช็คที่ message
     และ backend คืน orderCode กลับมาด้วย หน้าจอจะได้ไม่ต้องโหลดใหม่เพื่อเห็นเลขที่เพิ่งออก */
  eq('  บอกด้วยว่าออกเลขอะไรให้ และคืนเลขใหม่กลับมา',
    [/ออกเลขที่เอกสาร/.test(r.message || ''), r.orderCode === real500], [true, true]);

  r = ctx.updateSalesOrderStatus(S, { id: 500, status: 'accepted' });
  eq('★ ขั้นถัดไปต้องไม่ออกเลขใหม่ทับของเดิม', codeOf(500), real500);

  // ใบที่มีเลขจริงอยู่แล้ว (เปิดจากแอดมิน) ต้องไม่ถูกเปลี่ยน
  t.sales_orders.push({ record_id: 501, order_code: 'SO-REAL-1', customer_id: 1,
    subtotal: 500, discount: 0, total: 500, payment_method: 'credit_term',
    fulfillment_type: 'office_delivery', status: 'draft', created_at: '2026-10-16 09:00:00' });
  ctx.updateSalesOrderStatus(S, { id: 501, status: 'confirmed' });
  eq('★ ใบที่มีเลขจริงอยู่แล้ว ห้ามออกเลขใหม่ทับ', codeOf(501), 'SO-REAL-1');

  // ── ตัวซ่อมของเก่าที่ค้างอยู่แล้ว ──
  mkDraft(502); mkDraft(503);
  ctx.tenantUpdate('T1', 'sales_orders', 502, { status: 'ready_to_ship' });
  ctx.tenantUpdate('T1', 'sales_orders', 503, { status: 'completed' });
  mkDraft(504);                       // ยังเป็นร่างจริงๆ — ต้องไม่ถูกแตะ

  let dry = ctx.repairDraftOrderCodes(SUPER_S, { tenantId: 'T1', dry: true });
  eq('★ ดูก่อนซ่อม: เจอเฉพาะใบที่พ้นร่างแล้ว ไม่นับร่างจริง',
    [dry.success, dry.data.map(x => x.id).sort((a, b) => a - b)], [true, [502, 503]]);
  eq('  โหมดดูอย่างเดียวต้องไม่แก้อะไร', codeOf(502), 'DRAFT-502');

  r = ctx.repairDraftOrderCodes(SUPER_S, { tenantId: 'T1' });
  eq('★ ซ่อมแล้วได้เลขจริงทั้งสองใบ',
    [r.fixed, /^DRAFT-/.test(codeOf(502)), /^DRAFT-/.test(codeOf(503))], [2, false, false]);
  eq('★★ เรียงเลขตามลำดับที่เปิดบิล ไม่ใช่ตามลำดับที่เจอในชีต',
    codeOf(502) < codeOf(503), true);
  eq('  ร่างจริงยังไม่ถูกแตะ (ยังไม่ควรกินเลข)', codeOf(504), 'DRAFT-504');
  eq('  รันซ้ำไม่มีอะไรให้ซ่อมแล้ว', ctx.repairDraftOrderCodes(SUPER_S, { tenantId: 'T1' }).fixed, 0);
  eq('  คนที่ไม่ใช่ Ultra Admin เรียกไม่ได้',
    ctx.repairDraftOrderCodes(S, { tenantId: 'T1' }).success, false);
}


/* ══════════ ยอดขายรายวันกับใบที่ถูกปฏิเสธ (เจ้าของระบบแจ้ง 17 ต.ค. 2026) ══════════
   ★ การ์ด "ยอดขายวันนี้" เคยนับใบที่ศูนย์ตีกลับด้วย เพราะทุกจุดกรองแค่ `cancelled`
     ตอนนี้ทุกจุดถามผ่าน saleCountsInDaily() ตัวเดียว
   ★★ ใช้ record_id ที่ยังไม่มีใครใช้ (71xx) — ฮาร์เนสนี้มีใบ id 40/41/60 อยู่แล้ว
     ใส่ซ้ำจะได้สองแถวที่ id เดียวกัน แล้ว "ตัวที่อ่าน" กับ "ตัวที่เขียน" คนละแถวกัน
     (เสียเวลาไล่หามาแล้วตอนเขียนเทสต์นี้ครั้งแรก — ของจริงไม่มีทางเกิดเพราะ id ออกจากตัวนับ) */
console.log('\n── ยอดขายรายวัน: ใบที่ถูกปฏิเสธ ──');
eq('นิยาม: ร่าง/ยกเลิก/ปฏิเสธ ไม่นับ · ที่เหลือนับ',
  ['draft', 'cancelled', 'rejected', 'confirmed', 'accepted', 'completed'].map(ctx.saleCountsInDaily),
  [false, false, false, true, true, true]);

t.sales_orders.push({ record_id: 7101, order_code: 'SO-RJ-1', customer_id: 1, total: 500, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'confirmed', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-02 09:00:00' });

DAILY.length = 0;
r = ctx.updateSalesOrderStatus(S, { id: 7101, status: 'rejected', note: 'ของไม่พอ' });
eq('★★ ปฏิเสธการขาย → หักยอดขายรายวันออก 1 ใบ 500', [r.success, DAILY], [true, [['2026-10-02', -1, -500]]]);

DAILY.length = 0;
r = ctx.updateSalesOrderStatus(S, { id: 7101, status: 'draft', note: 'ให้พนักงานแก้แล้วยืนยันใหม่' });
eq('ตีกลับเป็นร่าง (ไม่นับอยู่แล้วทั้งคู่) → ไม่ขยับยอดอีก', [r.success, DAILY.length], [true, 0]);

DAILY.length = 0;
r = ctx.updateSalesOrderStatus(S, { id: 7101, status: 'confirmed', note: 'ยืนยันใหม่' });
eq('★★ กลับมายืนยันใหม่ → บวกคืน 1 ใบ 500 (ยอดไม่หายไปเฉยๆ)', [r.success, DAILY], [true, [['2026-10-02', 1, 500]]]);

/* ★★★ ยกเลิกใบที่ "เคยถูกหักไปแล้ว" ต้องไม่หักซ้ำ ไม่งั้นยอดรายวันติดลบสะสม
   ทั้ง cancelSalesOrderAdmin (19_sales_admin.gs) และ cancelMySalesOrder ใช้ saleCountsInDaily()
   ตัวเดียวกันเป็นตัวกั้น — ที่นี่ทดสอบผ่านทางมือถือ (ไฟล์นี้โหลด 34 ตัวเดียว ไม่ได้โหลด 19) */
t.sales_orders.push({ record_id: 7102, order_code: 'DRAFT-7102', customer_id: 1, total: 700, payment_method: 'credit_term',
  fulfillment_type: 'office_delivery', status: 'draft', payment_status: 'unpaid', paid_amount: 0,
  sale_by: 'U-SALES-1', created_at: '2026-10-02 10:00:00' });
const MOB = { tenantId: 'T1', lineUserId: 'U-SALES-1', displayName: 'พนักงาน', role: 'credit_sales' };
DAILY.length = 0;
ctx.confirmSalesOrder(MOB, { orderCode: 'DRAFT-7102' });
eq('พนักงานกดยืนยันใบร่าง → เริ่มนับเป็นยอดขาย', DAILY, [['2026-10-02', 1, 700]]);
const code7102 = t.sales_orders.filter(o => String(o.record_id) === '7102').pop().order_code;
DAILY.length = 0;
r = ctx.cancelMySalesOrder(MOB, { orderCode: code7102, reason: 'ลูกค้าไม่เอาแล้ว' });
eq('ยกเลิกใบที่นับแล้ว → หักคืนหนึ่งครั้ง', [r.success, DAILY], [true, [['2026-10-02', -1, -700]]]);
DAILY.length = 0;
r = ctx.cancelMySalesOrder(MOB, { orderCode: code7102, reason: 'กดซ้ำ' });
eq('★★ กดยกเลิกซ้ำใบเดิม → ต้องไม่หักอีก', [!!(r.alreadyDone || r.success), DAILY.length], [true, 0]);

/* ══════════ ที่อยู่ส่งของ + แผนแยกส่ง (65_ship_split.gs · 16 ธ.ค. 2026) ══════════
   โจทย์จากเซลส์: ร้านสั่ง 1 ใบ ต้องส่ง 2-3 ครั้ง ไปที่อยู่เดียวกันหรือต่างสาขา
   หัวใจ: ยอดบิลไม่ขยับ · รอบเดินทีละรอบ · แต่ละรอบรู้ที่อยู่ส่งของตัวเอง */
console.log('\n══ ที่อยู่ส่งของ + แผนแยกส่ง ══');
{
  WH.customer_ship_tos = WH.customer_ship_tos || [];
  const origCO = ctx.centralObjects;
  ctx.centralObjects = name => (name === 'customer_ship_tos' ? WH.customer_ship_tos.map(o => Object.assign({}, o)) : origCO(name));
  ctx.centralEnsureColumns = () => {};
  ctx.centralUpdate = (name, id, patch) => { const r = (WH[name] || []).find(x => String(x.record_id) === String(id)); if (r) Object.assign(r, patch); return !!r; };
  ctx.tenantAppendMany = (tid, n, objs) => { const next = ctx.tenantNextId(tid, n);
    objs.forEach((o, i) => { if (o.record_id === undefined || o.record_id === '') o.record_id = next + i; sheetOf(n).push(Object.assign({}, o)); }); return objs.length; };
  ctx.isNotOff = v => !(v === false || ['FALSE', 'NO', '0'].includes(String(v).toUpperCase()));
  WH.warehouse_stock.filter(x => ['301', '302'].includes(String(x.product_id))).forEach(x => { x.qty = 1000; });
  const ships = () => WH.customer_ship_tos;
  let dp;

  console.log('  -- ทะเบียนที่อยู่ส่งต่อลูกค้า --');
  let sr = ctx.saveCustomerShipTo(S, { customerId: 1, name: 'สาขาบางนา', address: '99 ถ.บางนา-ตราด กรุงเทพฯ', contactName: 'คุณเอ', phone: '0811111111', isDefault: true });
  const idBangna = sr.id;
  eq('เพิ่มจุดส่งแรก', [sr.success, ships().length, ships()[0].is_default], [true, 1, 'TRUE']);
  fails('ชื่อจุดส่งซ้ำในลูกค้าคนเดียวกันไม่ได้', ctx.saveCustomerShipTo(S, { customerId: 1, name: 'สาขาบางนา', address: 'ที่อื่นที่ไหนสักแห่ง 123' }), /ชื่อ "สาขาบางนา" อยู่แล้ว/);
  fails('ที่อยู่สั้นเกินไปไม่ได้', ctx.saveCustomerShipTo(S, { customerId: 1, name: 'x', address: 'abc' }), /สั้นเกินไป/);
  fails('ไม่ตั้งชื่อไม่ได้', ctx.saveCustomerShipTo(S, { customerId: 1, name: '', address: 'ที่อยู่ยาวพอสมควรแล้ว' }), /ตั้งชื่อ/);
  fails('ลูกค้าที่ไม่ใช่ของตัวแทนนี้แตะไม่ได้', ctx.saveCustomerShipTo(S, { customerId: 77, name: 'y', address: 'ที่อยู่ยาวพอสมควรแล้ว' }), /ไม่พบลูกค้า/);
  sr = ctx.saveCustomerShipTo(S, { customerId: 1, name: 'สาขาระยอง', address: '12 ถ.สุขุมวิท ระยอง 21000', isDefault: true });
  const idRayong = sr.id;
  eq('★ ค่าเริ่มต้นมีได้จุดเดียวต่อร้าน — ตั้งจุดใหม่แล้วจุดเก่าต้องถูกปลด',
    ships().map(x => [x.name, x.is_default]), [['สาขาบางนา', 'FALSE'], ['สาขาระยอง', 'TRUE']]);
  eq('รายการที่ส่งให้มือถือ: ค่าเริ่มต้นขึ้นก่อน', ctx.shipTosByCustomer('T1')['1'].map(x => x.name), ['สาขาระยอง', 'สาขาบางนา']);
  eq('แอดมินดูทะเบียนได้ครบ', ctx.listCustomerShipTos(S, { customerId: 1 }).shipTos.length, 2);

  console.log('  -- รับค่าจากหน้าจอ: เลือกจากทะเบียน / พิมพ์เฉพาะกิจ --');
  let rs = ctx.shipToResolve('T1', 1, { id: idBangna });
  eq('เลือกจากทะเบียน → ได้ภาพนิ่งชื่อ/ที่อยู่/ผู้ติดต่อ/เบอร์', [rs.success, rs.ship.name, rs.ship.contact, rs.ship.phone], [true, 'สาขาบางนา', 'คุณเอ', '0811111111']);
  eq('ไม่ระบุเลย → ไม่มีที่อยู่ส่ง (ใช้ตามร้าน)', ctx.shipToResolve('T1', 1, null).ship, null);
  fails('★ ที่อยู่ของลูกค้าคนอื่นเลือกไม่ได้', (() => { WH.customer_ship_tos.push({ record_id: 900, customer_id: 2, tenant_id: 'T1', name: 'ร้านอื่น', address: 'ที่อยู่ของร้านอื่นทั้งหมด', is_active: 'TRUE' }); return ctx.shipToResolve('T1', 1, { id: 900 }); })(), /ไม่ใช่ของลูกค้า/);
  fails('★ ที่อยู่ของตัวแทนอื่นเลือกไม่ได้', ctx.shipToResolve('T9', 1, { id: idBangna }), /ไม่ใช่ของลูกค้า/);
  ctx.setCustomerShipToActive(S, { id: idRayong, active: false });
  fails('จุดส่งที่ปิดใช้งานแล้วเลือกไม่ได้', ctx.shipToResolve('T1', 1, { id: idRayong }), /ปิดใช้งาน/);
  eq('  และไม่ถูกส่งไปให้มือถือ', ctx.shipTosByCustomer('T1')['1'].map(x => x.name), ['สาขาบางนา']);
  fails('พิมพ์เฉพาะกิจแต่ที่อยู่สั้น', ctx.shipToResolve('T1', 1, { address: 'abc' }), /สั้นเกินไป/);
  fails('ขอจำเป็นที่อยู่ของร้านแต่ไม่ตั้งชื่อ', ctx.shipToResolve('T1', 1, { address: 'ที่อยู่เฉพาะกิจยาวพอ', saveToCustomer: true }), /ตั้งชื่อ/);
  const before = ships().length;
  rs = ctx.shipToResolve('T1', 1, { name: 'สาขาใหม่', address: '5 ถ.ใหม่ เมืองใหม่ 10000', contact: 'คุณบี', saveToCustomer: true });
  eq('★ ตรวจเฉยๆ ยังไม่เขียนทะเบียน (บิลที่ถูกปฏิเสธทีหลังต้องไม่ทิ้งที่อยู่ค้าง)', [rs.success, ships().length], [true, before]);
  ctx.shipCommitRegistry(rs.ship, 'tester');
  eq('  commit แล้วลงทะเบียนและได้ id', [ships().length, !!rs.ship.id], [before + 1, true]);
  const rs2 = ctx.shipToResolve('T1', 1, { name: 'สาขาใหม่', address: '5 ถ.ใหม่ เมืองใหม่ 10000', saveToCustomer: true });
  ctx.shipCommitRegistry(rs2.ship, 'tester');
  eq('  จำซ้ำที่เดิมไม่งอกแถวที่สอง', [ships().length, rs2.ship.id], [before + 1, rs.ship.id]);

  console.log('  -- ตรวจแผนแยกส่ง --');
  const cart = [{ productId: '301', unitCode: 'CT', qty: 6 }, { productId: '302', unitCode: 'CT', qty: 3 }];
  const L = (a, b) => [{ productId: '301', unitCode: 'CT', qty: a }, { productId: '302', unitCode: 'CT', qty: b }];
  const V = plan => ctx.shipPlanValidate('T1', 1, cart, plan);
  eq('ไม่ส่งแผน = ไม่แยก', V(undefined).plan, []);
  fails('แผนรอบเดียวไม่ใช่การแยกส่ง', V([{ lines: L(6, 3) }]), /อย่างน้อย 2 รอบ/);
  fails('เกิน 10 รอบไม่ได้', V(Array.from({ length: 11 }, () => ({ lines: L(1, 1) }))), /ไม่เกิน 10/);
  eq('แยกส่งครบ 10 รอบได้', ctx.shipPlanValidate('T1', 1, [{ productId: '301', unitCode: 'CT', qty: 10 }],
    Array.from({ length: 10 }, () => ({ lines: [{ productId: '301', unitCode: 'CT', qty: 1 }] }))).plan.length, 10);
  fails('★ ผลรวมต้องเท่ากับที่สั่งเป๊ะ — ขาด', V([{ lines: L(3, 1) }, { lines: L(2, 1) }]), /เท่ากับที่สั่ง/);
  fails('★ ผลรวมต้องเท่ากับที่สั่งเป๊ะ — เกิน', V([{ lines: L(4, 2) }, { lines: L(4, 1) }]), /เท่ากับที่สั่ง/);
  fails('มีสินค้าที่ไม่อยู่ในบิล', V([{ lines: [{ productId: '999', unitCode: 'CT', qty: 1 }].concat(L(3, 1)) }, { lines: L(3, 2) }]), /ไม่อยู่ในบิล/);
  fails('รอบที่ไม่มีสินค้าเลย', V([{ lines: L(6, 3) }, { lines: [] }]), /ไม่มีสินค้า/);
  fails('จำนวนติดลบ', V([{ lines: L(-1, 1) }, { lines: L(7, 2) }]), /ไม่ติดลบ/);
  fails('วันนัดผิดรูปแบบ', V([{ lines: L(3, 1), plannedDate: '22/12/2026' }, { lines: L(3, 2) }]), /yyyy-MM-dd/);
  fails('ที่อยู่ของรอบไม่ถูกต้อง บอกว่ารอบไหน', V([{ lines: L(3, 1) }, { lines: L(3, 2), shipTo: { id: 900 } }]), /รอบที่ 2/);
  let ok3 = V([{ lines: L(2, 1), shipTo: { id: idBangna } }, { lines: L(2, 1) }, { lines: L(2, 1), plannedDate: '2026-12-22', shipTo: { name: 'จุดสาม', address: '77 ถ.สาม อ.สาม จ.สาม' } }]);
  eq('แผนที่ถูกต้อง 3 รอบ', [ok3.success, ok3.plan.length, ok3.plan[0].ship.name, ok3.plan[1].ship, ok3.plan[2].plannedDate], [true, 3, 'สาขาบางนา', null, '2026-12-22']);
  eq('  หน่วยเก่า/ใหม่ปนกันนับเป็นหน่วยเดียว (CASE = CT)', ctx.shipPlanValidate('T1', 1, cart, [
    { lines: [{ productId: '301', unitCode: 'CASE', qty: 3 }, { productId: '302', unitCode: 'CT', qty: 1 }] },
    { lines: [{ productId: '301', unitCode: 'CT', qty: 3 }, { productId: '302', unitCode: 'CASE', qty: 2 }] }]).success, true);

  console.log('  -- เดินบิลจริงทั้งสาย: 3 ครั้ง ต่างที่อยู่ เดินอิสระ --');
  t.sales_orders.push({ record_id: 9590, order_code: 'SO-9590', customer_id: 1, subtotal: 1800, discount: 0, total: 1800, payment_method: 'credit_term',
    fulfillment_type: 'office_delivery', status: 'pending_delivery', payment_status: 'unpaid', paid_amount: 0,
    created_at: '2026-12-16 09:00:00', ship_to_name: 'สำนักงานใหญ่', ship_to_address: '1 ถ.สุขุมวิท กรุงเทพฯ', plan_rounds: 3 });
  t.order_items.push({ record_id: 95901, order_id: 9590, product_id: '301', unit_code: 'CT', unit_factor: 12, qty: 6, base_qty: 72, price: 200, line_total: 1200, line_discount: 0, is_free: 0, tax_status: 'vat' });
  t.order_items.push({ record_id: 95902, order_id: 9590, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 3, base_qty: 18, price: 200, line_total: 600, line_discount: 0, is_free: 0, tax_status: 'vat' });
  t.order_items.push({ record_id: 95903, order_id: 9590, product_id: '302', unit_code: 'PC', unit_factor: 1, qty: 1, base_qty: 1, price: 0, line_total: 0, line_discount: 0, is_free: 1 });
  ctx.shipWritePlan('T1', 9590, ok3.plan, 'tester', false);
  eq('เขียนแผน 3 รอบ + 6 บรรทัด', [t.delivery_plans.length, t.delivery_plan_items.length, t.delivery_plans.every(p => p.status === 'pending')], [3, 6, true]);

  console.log('  -- เปลี่ยนที่อยู่ของแผน (ก่อนรับงาน แผนยังเป็นแผน) --');
  const planRow2 = t.delivery_plans.find(p => p.seq === 2);
  let ss = ctx.saveOrderShipTo(S, { id: 9590, target: 'plan', targetId: planRow2.record_id, shipTo: { id: idBangna } });
  eq('เปลี่ยนที่อยู่ของแผนข้อที่ยังรอ', [ss.success, planRow2.ship_to_name], [true, 'สาขาบางนา']);
  ss = ctx.saveOrderShipTo(S, { id: 9590, target: 'plan', targetId: planRow2.record_id, shipTo: null });
  eq('ล้างที่อยู่ของแผน = ใช้ที่อยู่หลักของบิล', [ss.success, planRow2.ship_to_address], [true, '']);
  fails('เป้าหมายไม่ถูกต้อง', ctx.saveOrderShipTo(S, { id: 9590, target: 'อะไรก็ไม่รู้', shipTo: null }), /เป้าหมาย/);
  fails('ที่อยู่ของร้านอื่นใช้ไม่ได้', ctx.saveOrderShipTo(S, { id: 9590, target: 'order', shipTo: { id: 900 } }), /ไม่ใช่ของลูกค้า/);

  r = ctx.updateSalesOrderStatus(S, { id: 9590, status: 'accepted' });
  const rd = () => t.delivery_rounds.filter(x => String(x.order_id) === '9590');
  const itemsOfRound = n => t.delivery_round_items.filter(x => String(x.round_id) === String(rd()[n - 1].record_id)).map(x => [x.product_id, x.unit_code, x.qty]);
  eq('★ ศูนย์รับงาน → เปิดครั้งส่ง "ครบทุกครั้งตามแผน" ทันที (ไม่ใช่ทีละรอบ) · ครั้งที่ 1 ส่งที่ "สาขาบางนา"',
    [r.success, rd().length, rd().map(x => x.status), rd()[0].ship_to_name, rd()[0].ship_to_address],
    [true, 3, ['open', 'open', 'open'], 'สาขาบางนา', '99 ถ.บางนา-ตราด กรุงเทพฯ']);
  eq('  ครั้งที่ 1 = ของแผนข้อ 1 + ของแถมทั้งหมด (ลูกค้าได้ของแถมพร้อมการส่งครั้งแรก)', itemsOfRound(1).sort(), [['301', 'CT', 2], ['302', 'CT', 1], ['302', 'PC', 1]]);
  eq('  ครั้งที่ 2/3 = ของแผนข้อ 2/3 (ไม่มีของแถมซ้ำ)', [itemsOfRound(2).sort(), itemsOfRound(3).sort()], [[['301', 'CT', 2], ['302', 'CT', 1]], [['301', 'CT', 2], ['302', 'CT', 1]]]);
  eq('  แต่ละครั้งมีเลขใบจัดของ/ใบส่งสินค้าของตัวเอง (ครั้งที่ 1 ใช้เลขที่ออกตอนรับงาน)',
    [new Set(rd().map(x => x.picking_no)).size, new Set(rd().map(x => x.delivery_order_no)).size, rd()[0].picking_no === row(9590).picking_no], [3, 3, true]);
  eq('  แผนทุกข้อกลายเป็นครั้งจริงแล้ว', t.delivery_plans.map(p => [p.seq, p.status]), [[1, 'used'], [2, 'used'], [3, 'used']]);
  eq('  แถวบิล: ส่งแล้ว 0 จาก 3 ครั้ง · ไม่มีของค้างที่ยังไม่ได้จัดครั้ง', [row(9590).ship_rounds_done, row(9590).ship_rounds_total, row(9590).backorder_lines], [0, 3, 0]);
  eq('  ★★ ยอดบิลไม่ขยับแม้แต่บาทเดียว · สถานะบิลยังรับงาน', [row(9590).total, row(9590).status], [1800, 'accepted']);
  eq('  ยอดจองยังกันไว้ทั้งใบ (ยังไม่ได้ตัดของ)', resOf(9590).sort(), [['301', 72], ['302', 19]]);
  eq('  ประวัติบอกว่าเปิดครั้งส่งตามแผน', /เปิดครั้งส่งตามแผนแยกส่ง 3 ครั้ง/.test(logs(9590).pop().note), true);
  dp = ctx.getSaleDeliveryPlan(S, { id: 9590 });
  eq('  หน้ารายละเอียดเห็น: ที่อยู่หลักของบิล · ไม่มีแผนค้างแล้ว · วางแผนใหม่ได้ · เลื่อนครั้งได้',
    [dp.shipTo.name, dp.pendingPlans, dp.canPlan, dp.canAct], ['สำนักงานใหญ่', [], true, true]);
  eq('  และเห็นที่อยู่ + ปุ่มของแต่ละครั้ง (เตรียมจัด → พร้อมจัดส่งได้ · แก้ของ/ยกเลิก/แก้ที่อยู่ได้)',
    [dp.rounds[0].shipTo.name, dp.rounds[0].shipToEffective.name, dp.rounds[0].nextStatuses.map(x => x.code), dp.rounds[0].canEditItems, dp.rounds[0].canCancel, dp.rounds[0].canEditShipTo],
    ['สาขาบางนา', 'สาขาบางนา', ['ready'], true, true, true]);

  console.log('  -- เปลี่ยนที่อยู่ของครั้งที่ยังไม่ส่ง --');
  ss = ctx.saveOrderShipTo(S, { id: 9590, target: 'round', targetId: rd()[0].record_id, shipTo: { name: 'หน้าร้านชั่วคราว', address: '8 ซ.หลังร้าน ถ.หลัก 10110' } });
  eq('เปลี่ยนที่อยู่ของครั้งที่ยังเตรียมจัด (พิมพ์เฉพาะกิจ)', [ss.success, rd()[0].ship_to_name], [true, 'หน้าร้านชั่วคราว']);
  eq('  แก้ที่อยู่แล้วต้องมีประวัติ', /เปลี่ยนที่อยู่ส่งของรอบที่ 1/.test(logs(9590).pop().note), true);

  console.log('  -- ★ ครั้งที่ 3 ส่งก่อน · ครั้งที่ 1 ตามมา · ครั้งที่ 2 ทีหลังสุด (ไม่ต้องเรียงคิว) --');
  const w301 = whQty(301), w302 = whQty(302);
  r = ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[2].record_id, status: 'ready' });
  eq('ครั้งที่ 3 พร้อมจัดส่งก่อน → ตัดเฉพาะของครั้งที่ 3 (301: 2×12 · 302: 1×6)', [r.success, w301 - whQty(301), w302 - whQty(302), row(9590).status], [true, 24, 6, 'ready_to_ship']);
  ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[2].record_id, status: 'delivering' });
  r = ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[2].record_id, status: 'shipped' });
  eq('  ครั้งที่ 3 ส่งสำเร็จแล้ว (ครั้ง 1-2 ยังไม่แตะ) → บิลกลับมาเป็นรับงาน · ส่งแล้ว 1/3', [r.success, row(9590).status, row(9590).ship_rounds_done, row(9590).ship_rounds_total], [true, 'accepted', 1, 3]);
  fails('★ ครั้งที่ส่งแล้วเปลี่ยนที่อยู่ไม่ได้ (ใบที่พิมพ์ไปแล้วอ้างที่อยู่เดิม)', ctx.saveOrderShipTo(S, { id: 9590, target: 'round', targetId: rd()[2].record_id, shipTo: null }), /ส่งแล้ว|ยกเลิกแล้ว/);
  fails('ครั้งที่เริ่มส่งแล้ว แก้แผนไม่ได้', ctx.saveDeliveryPlan(S, { id: 9590, splitPlan: [] }), /เริ่มตัดของ\/ส่งไปแล้ว/);

  r = ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[0].record_id, status: 'ready' });
  eq('ครั้งที่ 1 พร้อมจัดส่ง → ตัด 301: 2×12 · 302: 1×6 + แถม 1', [r.success, w301 - whQty(301), w302 - whQty(302)], [true, 48, 13]);
  ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[1].record_id, status: 'ready' });
  ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[0].record_id, status: 'delivering' });
  ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[1].record_id, status: 'delivering' });
  r = ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[1].record_id, status: 'shipped' });
  eq('ครั้งที่ 2 ส่งสำเร็จ · ครั้งที่ 1 ยังกำลังจัดส่ง → บิลยังเป็น "กำลังจัดส่ง"', [r.success, row(9590).status, row(9590).ship_rounds_done], [true, 'delivering', 2]);
  r = ctx.updateDeliveryRoundStatus(S, { id: 9590, roundId: rd()[0].record_id, status: 'shipped' });
  eq('★ ส่งครบ 3 ครั้ง → บิลปิด · ทุกครั้ง "ส่งสำเร็จ" · ใช้ที่อยู่ตามแผนของแต่ละครั้ง',
    [row(9590).status, rd().map(x => x.status), rd().map(x => x.ship_to_name)], ['completed', ['shipped', 'shipped', 'shipped'], ['หน้าร้านชั่วคราว', 'สำนักงานใหญ่', 'จุดสาม']]);   // ครั้งที่ 2 ไม่ระบุที่อยู่ = ใช้ที่อยู่หลักของบิล
  eq('  ตัดสต็อกรวมทุกครั้งเท่ากับที่สั่งเป๊ะ (301: 72 · 302: 18+แถม 1)', [w301 - whQty(301), w302 - whQty(302)], [72, 19]);
  eq('  ใบแจ้งหนี้ออกตามครั้ง 3 ใบ (ใบเครดิต) · ผลรวมยอด = ยอดบิล · ไม่มียอดจองค้าง',
    [ctx.arCalls.filter(a => String(a.salesOrderId) === '9590').length, Math.round(rd().reduce((s, x) => s + x.total, 0) * 100) / 100, resOf(9590).length], [3, 1800, 0]);

  console.log('  -- ศูนย์วาง/แก้/ล้างแผนเอง (เซลส์ไม่ได้วางไว้) --');
  const seed = (id, status) => {
    t.sales_orders.push({ record_id: id, order_code: 'SO-' + id, customer_id: 1, total: 900, subtotal: 900, discount: 0, payment_method: 'credit_term', fulfillment_type: 'office_delivery',
      status: status, payment_status: 'unpaid', paid_amount: 0, created_at: '2026-12-16 10:00:00' });
    t.order_items.push({ record_id: id * 10 + 1, order_id: id, product_id: '301', unit_code: 'CT', unit_factor: 12, qty: 4, base_qty: 48, price: 150, line_total: 600, line_discount: 0, is_free: 0, tax_status: 'vat' });
    t.order_items.push({ record_id: id * 10 + 2, order_id: id, product_id: '302', unit_code: 'CT', unit_factor: 6, qty: 2, base_qty: 12, price: 150, line_total: 300, line_discount: 0, is_free: 0, tax_status: 'vat' });
    if (status === 'accepted') ctx.reserveStockForSale('T1', 'W1', { '301': 48, '302': 12 }, id);
  };
  WH.warehouse_stock.filter(x => ['301', '302'].includes(String(x.product_id))).forEach(x => { x.qty = 1000; });
  seed(9592, 'confirmed');
  const P2 = (a, b) => [{ lines: [{ productId: '301', unitCode: 'CT', qty: a }, { productId: '302', unitCode: 'CT', qty: 1 }] },
                        { lines: [{ productId: '301', unitCode: 'CT', qty: 4 - a }, { productId: '302', unitCode: 'CT', qty: 1 }], shipTo: { id: idBangna } }];
  r = ctx.saveDeliveryPlan(S, { id: 9592, splitPlan: P2(2) });
  eq('ใบที่ยังไม่รับงาน: วางแผน 2 รอบได้ (ยังไม่เปิดครั้ง)', [r.success, row(9592).plan_rounds, (t.delivery_rounds || []).filter(x => String(x.order_id) === '9592').length], [true, 2, 0]);
  fails('แผนที่ไม่ครบจำนวนถูกปฏิเสธ', ctx.saveDeliveryPlan(S, { id: 9592, splitPlan: [{ lines: [{ productId: '301', unitCode: 'CT', qty: 1 }] }, { lines: [{ productId: '302', unitCode: 'CT', qty: 1 }] }] }), /เท่ากับที่สั่ง/);
  ctx.updateSalesOrderStatus(S, { id: 9592, status: 'accepted' });
  const rd92 = () => t.delivery_rounds.filter(x => String(x.order_id) === '9592');
  eq('รับงานแล้วเปิดครบ 2 ครั้งตามแผนที่ศูนย์วางไว้', [rd92().length, rd92().map(x => x.status)], [2, ['open', 'open']]);
  r = ctx.saveDeliveryPlan(S, { id: 9592, splitPlan: P2(3) });
  eq('★ ยังไม่มีครั้งไหนเริ่มส่ง → แก้แผนได้ ครั้งที่เปิดไว้ถูกล้างแล้วเปิดใหม่ตามแผนใหม่ครบทุกครั้ง',
    [r.success, rd92().length, t.delivery_round_items.filter(x => String(x.round_id) === String(rd92()[0].record_id)).map(x => [x.product_id, x.qty]).sort()],
    [true, 2, [['301', 3], ['302', 1]]]);
  eq('  แผนเก่าถูกแทนที่ทั้งชุด (ไม่ปนกับของใหม่)', [t.delivery_plans.filter(p => String(p.order_id) === '9592').length, t.delivery_plan_items.filter(p => String(p.order_id) === '9592').length], [2, 4]);
  // ครั้งที่ออกใบกำกับไปแล้ว (พร้อมจัดส่งแล้วย้อนกลับ) ล้างไม่ได้
  ctx.updateDeliveryRoundStatus(S, { id: 9592, roundId: rd92()[0].record_id, status: 'ready' });
  ctx.updateDeliveryRoundStatus(S, { id: 9592, roundId: rd92()[0].record_id, status: 'open' });
  fails('★ ครั้งที่ออกใบกำกับ/ใบแจ้งหนี้ไปแล้ว (แม้ย้อนกลับมาเตรียมจัด) แก้แผนไม่ได้', ctx.saveDeliveryPlan(S, { id: 9592, splitPlan: [] }), /ออกใบกำกับภาษี\/ใบแจ้งหนี้ไปแล้ว/);

  seed(9595, 'confirmed');
  ctx.saveDeliveryPlan(S, { id: 9595, splitPlan: P2(2).map(x => Object.assign({}, x)) });
  ctx.updateSalesOrderStatus(S, { id: 9595, status: 'accepted' });
  const rd95 = () => t.delivery_rounds.filter(x => String(x.order_id) === '9595');
  r = ctx.saveDeliveryPlan(S, { id: 9595, splitPlan: [] });
  eq('ล้างแผน → ส่งทั้งใบตามเดิม ไม่เหลือรอบ/แผน', [r.success, rd95().length, !row(9595).plan_rounds, !row(9595).ship_round_no,
    t.delivery_plans.filter(p => String(p.order_id) === '9595').length], [true, 0, true, true, 0]);
  eq('  ยอดจองยังกันทั้งใบ', resOf(9595).sort(), [['301', 48], ['302', 12]]);

  console.log('  -- แผนที่ไม่ตรงกับบิลแล้ว: ตัดให้พอดี ไม่ทำของหาย --');
  seed(9593, 'confirmed');
  ctx.saveDeliveryPlan(S, { id: 9593, splitPlan: P2(2) });
  ctx.updateSalesOrderStatus(S, { id: 9593, status: 'accepted' });
  const rd93 = () => t.delivery_rounds.filter(x => String(x.order_id) === '9593');
  const it931 = t.order_items.find(x => String(x.order_id) === '9593' && x.product_id === '301'), it932 = t.order_items.find(x => String(x.order_id) === '9593' && x.product_id === '302');
  // ศูนย์ลดของครั้งที่ 1 เหลือ 301×1 + 302×1 (ของไม่พอ) → ที่เหลือกลายเป็น "ยังไม่ได้จัดเข้าครั้งไหน" ไม่หาย
  ctx.saveDeliveryRound(S, { id: 9593, roundId: rd93()[0].record_id, lines: [{ itemId: it931.record_id, qty: 1 }, { itemId: it932.record_id, qty: 1 }] });
  eq('ครั้งที่ 2 ยังเป็นของแผนข้อ 2 (301×2 · 302×1) ไม่โดนกระทบ',
    t.delivery_round_items.filter(x => String(x.round_id) === String(rd93()[1].record_id)).map(x => [x.product_id, x.qty]).sort(), [['301', 2], ['302', 1]]);
  eq('  ★ ที่ไม่ได้อยู่ในครั้งไหน (301 อีก 1 ลัง) เป็นของค้างให้จัดเพิ่ม ไม่หาย', [row(9593).backorder_lines, ctx.getSaleDeliveryPlan(S, { id: 9593 }).lines.map(l => l.outstanding)], [1, [1, 0]]);
  r = ctx.saveDeliveryRound(S, { id: 9593, lines: [{ itemId: it931.record_id, qty: 1 }] });
  eq('  ศูนย์เพิ่มครั้งที่ 3 รับของค้าง (301×1) · จัดครบทุกบรรทัดแล้ว', [r.success, r.roundNo, row(9593).backorder_lines, rd93().length], [true, 3, 0, 3]);

  console.log('  -- แผนมากกว่าของที่เหลือในบิล (ศูนย์แก้รายการหลังเซลส์วางแผน): ตัดให้พอดี ครั้งที่ว่างถูกข้าม --');
  seed(9596, 'confirmed');
  ctx.saveDeliveryPlan(S, { id: 9596, splitPlan: P2(2) });
  t.order_items.find(x => String(x.order_id) === '9596' && x.product_id === '301').qty = 2;   // ศูนย์ลดจาก 4 เหลือ 2 ลัง
  t.sales_orders.find(x => x.record_id === 9596).status = 'accepted';
  const o96 = Object.assign({}, row(9596));
  const m96 = ctx.shipMaterializeRounds('T1', o96, 'tester');
  const rd96 = t.delivery_rounds.filter(x => String(x.order_id) === '9596');
  eq('301 เหลือ 2 ลัง แต่แผนขอ 2+2 → ครั้งที่ 1 ได้ 2 ลัง ครั้งที่ 2 เหลือแค่ 302 (ไม่ส่งเกินที่สั่ง)',
    [m96.opened, rd96.length, t.delivery_round_items.filter(x => String(x.round_id) === String(rd96[0].record_id)).map(x => [x.product_id, x.qty]).sort(),
     t.delivery_round_items.filter(x => String(x.round_id) === String(rd96[1].record_id)).map(x => [x.product_id, x.qty]).sort()],
    [2, 2, [['301', 2], ['302', 1]], [['302', 1]]]);

  console.log('  -- บิลที่ไม่เคยมีแผน ต้องเดินทางเดิมเป๊ะ --');
  seed(9594, 'pending_delivery');
  r = ctx.updateSalesOrderStatus(S, { id: 9594, status: 'accepted' });
  eq('รับงานแล้วไม่มีรอบ ไม่มีแผน (ไม่เปิดตารางใหม่เลย)', [r.success, (t.delivery_rounds || []).filter(x => String(x.order_id) === '9594').length, ctx.getSaleDeliveryPlan(S, { id: 9594 }).pendingPlans], [true, 0, []]);
  eq('  ที่อยู่ส่งหลักว่าง = ใช้ที่อยู่ตามร้าน', ctx.getSaleDeliveryPlan(S, { id: 9594 }).shipTo, { id: '', name: '', address: '', contact: '', phone: '' });
  ctx.saveDeliveryRound(S, { id: 9594, lines: [{ itemId: 95941, qty: 2 }, { itemId: 95942, qty: 2 }] });
  eq('  เพิ่มครั้งด้วยมือเหมือนเดิม → ครั้งรับที่อยู่หลักของบิล (ว่างก็ว่าง)', t.delivery_rounds.filter(x => String(x.order_id) === '9594')[0].ship_to_address, '');
}

/* ══════════ บั๊ก prod SO-202612-0067 (25 ธ.ค. 2026): ครั้งสุดท้ายข้ามขั้น "พร้อมจัดส่ง" เอง ══════════
   แยก 3 ครั้ง · พอครั้งที่ 2 ส่งสำเร็จ เหลือครั้งเดียวที่ยังเตรียมจัด ขณะสถานะบิลยังเป็น "กำลังจัดส่ง"
   ตัวรองรับบิลรุ่นเก่า (_drStageNormalize) เลยเดาว่าครั้งที่ 3 กำลังจัดส่งอยู่ → กดส่งสำเร็จได้โดยไม่ตัดสต็อก
   ไม่ออกใบกำกับ ไม่ตั้งลูกหนี้ */
console.log('\n══ แยกส่ง: ครั้งที่ยังไม่เริ่มต้องไม่ถูกเลื่อนขั้นเอง ══');
{
  WH.warehouse_stock.push({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '601', qty: 100, avg_cost: 1 });
  const seedSplit = (id, n) => {
    t.sales_orders.push({ record_id: id, order_code: 'SO-' + id, customer_id: 1, subtotal: 1000 * n, discount: 0, total: 1000 * n,
      payment_method: 'credit_term', fulfillment_type: 'office_delivery', status: 'accepted',
      payment_status: 'unpaid', paid_amount: 0, created_at: '2026-12-25 09:00:00' });
    t.order_items.push({ record_id: id * 10, order_id: id, product_id: '601', unit_code: 'CT', unit_factor: 1, qty: n, base_qty: n,
      price: 1000, line_total: 1000 * n, line_discount: 0, is_free: 0, tax_status: 'vat' });
    ctx.reserveStockForSale('T1', 'W1', { '601': n }, id);
    for (let i = 0; i < n; i++) ctx.saveDeliveryRound(S, { id: id, lines: [{ itemId: id * 10, qty: 1 }] });
  };
  const rds = id => t.delivery_rounds.filter(x => String(x.order_id) === String(id));
  const go = (id, i, status) => ctx.updateDeliveryRoundStatus(S, { id: id, roundId: rds(id)[i].record_id, status: status });
  const through = (id, i) => ['ready', 'delivering', 'shipped'].forEach(st => go(id, i, st));

  seedSplit(670, 3);
  const w0 = whQty(601);
  through(670, 0); through(670, 1);
  eq('★ ครั้งที่ 1-2 ส่งครบ → บิลกลับมาขั้นรับงาน · ครั้งที่ 3 ยังเตรียมจัด ยังไม่ตัดของ',
    [row(670).status, rds(670)[2].status, ctx.getSaleDeliveryPlan(S, { id: 670 }).rounds[2].status, w0 - whQty(601)], ['accepted', 'open', 'open', 2]);
  fails('★★ ครั้งที่ 3 กด "จัดส่งสำเร็จ" ข้ามขั้นไม่ได้', go(670, 2, 'shipped'), /เดินทีละขั้น/);
  const r3 = go(670, 2, 'ready');
  eq('  เดินตามขั้น → ตัดของครั้งที่ 3 · ออกใบกำกับ · บิลพร้อมจัดส่ง',
    [r3.success, w0 - whQty(601), /^TAX-IV-/.test(rds(670)[2].tax_invoice_no || ''), row(670).status], [true, 3, true, 'ready_to_ship']);

  seedSplit(671, 2);
  through(671, 0);
  eq('บิลแยก 2 ครั้ง: ส่งครั้งที่ 1 แล้ว ครั้งที่ 2 ต้องยังเตรียมจัด', [row(671).status, ctx.getSaleDeliveryPlan(S, { id: 671 }).rounds[1].status], ['accepted', 'open']);
  go(671, 1, 'ready');
  const w1 = whQty(601);
  go(671, 1, 'open');
  eq('★ ย้อนครั้งเดียวที่เหลือกลับเตรียมจัด → คืนของ และไม่เด้งกลับเป็นพร้อมจัดส่ง',
    [whQty(601) - w1, row(671).status, rds(671)[1].status, ctx.getSaleDeliveryPlan(S, { id: 671 }).rounds[1].status], [1, 'accepted', 'open', 'open']);

  console.log('  -- ซ่อมครั้งที่ถูกข้ามไปแล้ว (repairSkippedRounds) --');
  seedSplit(672, 2);
  through(672, 0);
  const bad = rds(672)[1];                       // สภาพเดียวกับ SO-202612-0067 ครั้งที่ 3
  bad.status = 'shipped'; bad.shipped_at = '2026-12-25 17:49:35'; bad.delivering_at = '2026-12-25 17:49:34';
  row(672).status = 'completed';
  const w2 = whQty(601), doc0 = ctx.docNoCalls, ar0 = ctx.arCalls.length;
  const dry = ctx.repairSkippedRounds('T1', { orderCode: 'SO-672' });
  eq('ดูอย่างเดียว → บอกว่าครั้งไหน · ไม่เขียนอะไรเลย',
    [dry.found.map(f => [f.orderCode, f.roundNo, f.needStock]), w2 - whQty(601), ctx.docNoCalls - doc0, bad.tax_invoice_no || ''], [[['SO-672', 2, true]], 0, 0, '']);
  const fix = ctx.repairSkippedRounds('T1', { orderCode: 'SO-672', commit: true });
  eq('★ ซ่อมจริง → ตัดของ 1 · ออกใบกำกับ · ตั้งลูกหนี้ยอดที่เหลือ · สถานะยังส่งสำเร็จ',
    [fix.fixed.length, w2 - whQty(601), /^TAX-IV-/.test(bad.tax_invoice_no || ''), bad.total, ctx.arCalls.length - ar0, bad.status, row(672).status],
    [1, 1, true, 1000, 1, 'shipped', 'completed']);
  const again = ctx.repairSkippedRounds('T1', { orderCode: 'SO-672', commit: true });
  eq('  รันซ้ำ → ไม่มีอะไรให้ทำ ไม่ตัดซ้ำ', [again.found.length, w2 - whQty(601)], [0, 1]);
  // ซ่อมค้างครึ่งทาง: ตัดของแล้วแต่ออกใบไม่ทัน → รอบหน้าต้องออกใบอย่างเดียว ไม่ตัดของซ้ำ
  bad.tax_invoice_no = ''; bad.total = ''; bad.ar_invoice_no = ''; bad.ar_invoice_id = '';
  const half = ctx.repairSkippedRounds('T1', { orderCode: 'SO-672', commit: true });
  eq('  ซ่อมค้างครึ่งทางแล้วรันใหม่ → ไม่ตัดของซ้ำ ออกใบอย่างเดียว',
    [half.found.map(f => f.needStock), w2 - whQty(601), /^TAX-IV-/.test(bad.tax_invoice_no || '')], [[false], 1, true]);

  console.log('  -- ★★★ กันตัดสต็อกซ้ำ: ตัดสินจากบัญชีเคลื่อนไหวสต็อกจริง --');
  const broken = id => {
    seedSplit(id, 2); through(id, 0);
    const b = rds(id)[1]; b.status = 'shipped'; row(id).status = 'completed';
    return b;
  };
  const rowOf = (id, q) => ({ tenant_id: 'T1', warehouse_id: 'W1', product_id: '601', change_qty: q, move_type: 'sale_out', ref_type: 'SALES_ORDER', ref_id: id });
  // ของครั้งที่ตกหล่นถูกตัดไปแล้วทางใดทางหนึ่ง แต่ประวัติบิลไม่ได้บันทึก
  const b673 = broken(673); WH.stock_ledger.push(rowOf(673, -1));
  const w3 = whQty(601);
  const r673 = ctx.repairSkippedRounds('T1', { orderCode: 'SO-673', commit: true });
  eq('บัญชีสต็อกบอกว่าออกจากคลังครบแล้ว → ไม่ตัดอีก ออกใบกำกับอย่างเดียว',
    [r673.success, r673.found[0].needStock, r673.found[0].stock[0].willCut, w3 - whQty(601), /^TAX-IV-/.test(b673.tax_invoice_no || '')], [true, false, 0, 0, true]);
  // ตัดค้างครึ่งทาง: ครั้งนี้มี 2 ออกไปแล้ว 1
  const b674 = broken(674);
  t.order_items.find(x => x.order_id === 674).qty = 3;
  t.delivery_round_items.find(x => String(x.round_id) === String(b674.record_id)).qty = 2;
  t.delivery_round_items.find(x => String(x.round_id) === String(b674.record_id)).base_qty = 2;
  WH.stock_ledger.push(rowOf(674, -1));
  const w4 = whQty(601);
  const r674 = ctx.repairSkippedRounds('T1', { orderCode: 'SO-674', commit: true });
  eq('ออกไปแล้วบางส่วน → ตัดเฉพาะที่เหลือ (ควรออกรวม 3 · ออกแล้ว 2 · ตัดเพิ่ม 1)',
    [r674.found[0].stock[0].shouldBeOut, r674.found[0].stock[0].alreadyOut, r674.found[0].stock[0].willCut, w4 - whQty(601)], [3, 2, 1, 1]);
  // อ่านบัญชีสต็อกของบิลไม่เจอเลย = ไม่กล้าตัด
  const b675 = broken(675);
  WH.stock_ledger = WH.stock_ledger.filter(l => String(l.ref_id) !== '675');
  const w5 = whQty(601), doc5 = ctx.docNoCalls;
  const r675 = ctx.repairSkippedRounds('T1', { orderCode: 'SO-675', commit: true });
  eq('ไม่พบรายการสต็อกของบิลเลย → หยุด ไม่ตัด ไม่ออกใบ', [r675.success, r675.fixed.length, w5 - whQty(601), ctx.docNoCalls - doc5, b675.tax_invoice_no || ''], [false, 0, 0, 0, '']);

  console.log('  -- ★ อนุมัติตัดสต็อกติดลบ: ครั้งส่ง และตัวซ่อม --');
  const stock601 = () => WH.warehouse_stock.find(x => x.product_id === '601');
  seedSplit(680, 2);
  stock601().qty = 0;
  const ask = go(680, 0, 'ready');
  eq('ครั้งส่ง: คลังไม่พอ → ถามก่อน ไม่ขยับอะไร', [ask.success, ask.needNegativeConfirm, rds(680)[0].status, whQty(601)], [false, true, 'open', 0]);
  const yes = ctx.updateDeliveryRoundStatus(S, { id: 680, roundId: rds(680)[0].record_id, status: 'ready', allowNegative: true });
  eq('  อนุมัติ → ตัดจนติดลบ · สถานะเดินหน้า · ออกใบกำกับ · ประวัติบอกว่าใครอนุมัติ',
    [yes.success, rds(680)[0].status, whQty(601), /^TAX-IV-/.test(rds(680)[0].tax_invoice_no || ''), logs(680).some(l => /ครั้งที่ 1:/.test(l.note) && /ตัดสต็อกของครั้งนี้/.test(l.note) && /อนุมัติตัดสต็อกติดลบโดย แอดมินบริษัท/.test(l.note))],
    [true, 'ready', -1, true, true]);
  go(680, 0, 'open');
  eq('  ย้อนกลับ → คืนของ ยอดกลับเป็นศูนย์', whQty(601), 0);
  stock601().qty = 5;
  const b681 = broken(681);
  stock601().qty = 0;
  const no681 = ctx.repairSkippedRounds('T1', { orderCode: 'SO-681', commit: true });
  eq('ตัวซ่อม: คลังไม่พอ → หยุด และบอกชื่อฟังก์ชันที่ยอมติดลบ',
    [no681.success, whQty(601), b681.tax_invoice_no || '', /runRepairSkippedRoundAllowNegative/.test(no681.errors[0])], [false, 0, '', true]);
  const yes681 = ctx.repairSkippedRounds('T1', { orderCode: 'SO-681', commit: true, allowNegative: true });
  eq('  รันแบบยอมติดลบ → ตัด 1 · ออกใบกำกับ', [yes681.success, whQty(601), /^TAX-IV-/.test(b681.tax_invoice_no || '')], [true, -1, true]);
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED');
process.exit(failed ? 1 : 0);
