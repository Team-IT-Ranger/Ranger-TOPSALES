// รัน: node .dev/test-mobile-sale-detail.js
// ทดสอบ getSaleDetail (06_bootstrap.gs) — ดูรายละเอียดบิล/พิมพ์ซ้ำจากแอปมือถือ (เจ้าของระบบสั่ง 2026-09-30)
// ประเด็นสำคัญที่สุดคือเรื่องสิทธิ์: คนขับต้องดูได้แค่บิลของตัวเอง ดูของคนอื่นในตัวแทนเดียวกันไม่ได้
const fs = require('fs'), path = require('path'), vm = require('vm');
const B = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');

const t = {
  sales_orders: [
    { record_id: 1, order_code: 'SO-T1-202609-0001', customer_id: 1, subtotal: 107, discount: 0, total: 107,
      apply_vat: 'TRUE', vat_type: 'inclusive', vat_rate: 0.07, subtotal_ex_vat: 100, vat_amount: 7, exempt_amount: 0,
      payment_method: 'cash', fulfillment_type: 'immediate', status: 'completed',
      sale_by: 'U_DRIVER_A', created_at: '2026-09-30 09:15:00' },
    { record_id: 2, order_code: 'SO-T1-202609-0002', customer_id: 1, subtotal: 200, discount: 0, total: 200,
      apply_vat: 'FALSE', vat_type: 'inclusive', vat_rate: 0.07, subtotal_ex_vat: 200, vat_amount: 0, exempt_amount: 200,
      payment_method: 'cash', fulfillment_type: 'immediate', status: 'completed',
      sale_by: 'U_DRIVER_B', created_at: '2026-09-30 10:00:00' }   // บิลของคนขับอีกคน — ห้าม U_DRIVER_A เห็น
  ],
  order_items: [
    { record_id: 1, order_id: 1, product_id: 1, unit_code: '', qty: 5, price: 20, line_total: 100, is_free: 0 },
    { record_id: 2, order_id: 1, product_id: 1, unit_code: '', qty: 1, price: 0, line_total: 0, is_free: 1 }
  ]
};
const sheetOf = n => { if (!t[n]) t[n] = []; return t[n]; };
const CENTRAL = {
  products: [{ record_id: 1, name: 'เรนเจอร์เอ็กซ์ตรีม แซนดัลวูด' }],
  customers: [{ record_id: 1, name: 'ร้านทดสอบ', name_prefix: '', phone: '081-000-0000' }]
};
const ctx = {
  console, JSON, String, Number, Object, Array, Date, isNaN, isFinite, parseInt, parseFloat, RegExp, Math,
  Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
  Utilities: { formatDate: () => '2026-09-30', getUuid: () => 'uuid' },
  Logger: { log: () => {} },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => '' }) },
  centralObjects: n => (CENTRAL[n] || []).map(o => Object.assign({}, o)),
  safeDateStr: v => String(v || ''), nowStr: () => '2026-09-30 12:00:00'
};
vm.createContext(ctx);
require('./lib-fake-tenant-sheets').install(ctx, t);   // ชีตจำลอง 2 มิติ + ตัวอ่านจริงจาก 02_helpers.gs (tenantRowsWhere/ท้ายตาราง)
// 34_sales_status.gs โหลดเพิ่ม 1 ต.ค. 2026 — getSaleDetail ส่งสถานะ + สิทธิ์ยืนยัน/ยกเลิกไปให้มือถือ
['18_pricing_engine.gs', '33_customers.gs', '34_sales_status.gs', '65_ship_split.gs', '06_bootstrap.gs'].forEach(f => vm.runInContext(B(f), ctx, { filename: f }));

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

const DRIVER_A = { lineUserId: 'U_DRIVER_A', tenantId: 'T1', role: 'van_sales' };
const DRIVER_B = { lineUserId: 'U_DRIVER_B', tenantId: 'T1', role: 'van_sales' };

console.log('── getSaleDetail(): เห็นได้แค่บิลของตัวเอง ──');
fails('คนขับ A ดูบิลของคนขับ B ไม่ได้ (แม้อยู่ตัวแทนเดียวกัน)',
  ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-T1-202609-0002' }), /ไม่พบบิลนี้|ไม่ใช่บิลของท่าน/);
fails('รหัสบิลไม่มีจริง → ปฏิเสธ', ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-NOT-EXIST' }), /ไม่พบบิลนี้/);

console.log('\n── getSaleDetail(): เนื้อหาบิลของตัวเอง ──');
let r = ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-T1-202609-0001' });
eq('ดึงบิลของตัวเองได้ ครบ header', [r.success, r.order.code, r.order.customer, r.order.total],
  [true, 'SO-T1-202609-0001', 'ร้านทดสอบ', 107]);
eq('  VAT อ่านจากภาพนิ่งที่บันทึกไว้ ไม่คำนวณใหม่ (guide ข้อ 4)', [r.order.applyVat, r.order.vatAmount, r.order.subtotalExVat], [true, 7, 100]);
eq('  แยกรายการที่คิดเงินกับของแถมด้วย isFree', [r.items.length, r.items[0].isFree, r.items[1].isFree, r.items[1].qty], [2, false, true, 1]);

r = ctx.getSaleDetail(DRIVER_B, { orderCode: 'SO-T1-202609-0002' });
eq('บิลที่ไม่มี VAT (ลูกค้ายกเว้นภาษี) — applyVat ต้องเป็น false', [r.success, r.order.applyVat], [true, false]);

console.log('\n── ★ ธง "ศูนย์แก้ไขแล้ว" ต้องถึงเซลส์ทั้งในรายการบิลและในใบ (6 ต.ค. 2026) ──');
// ศูนย์แก้บรรทัดบิลหลังรับงานได้ (editSalesOrderAdmin) แล้วติดธงไว้ที่ใบ — คุมการเขียนธงใน test-sales-status.js
// ที่นี่คุม "ธงเดินทางถึงมือถือ" ★ รายการบิลสำคัญกว่าหน้ารายละเอียด เพราะเซลส์ไม่มีเหตุให้เปิดใบที่เขาคิดว่ารู้แล้ว
t.sales_orders.push({ record_id: 3, order_code: 'SO-T1-202609-0003', customer_id: 1, subtotal: 50, discount: 0, total: 50,
  payment_method: 'cash', fulfillment_type: 'office_delivery', status: 'accepted',
  sale_by: 'U_DRIVER_A', created_at: '2026-09-30 11:00:00',
  center_edited_at: '2026-10-06 14:30:00', center_edited_by: 'แอดมินศูนย์' });

const recent = ctx.getRecentSales(DRIVER_A, {});
const edited = (recent.data || []).find(o => o.code === 'SO-T1-202609-0003');
const plain = (recent.data || []).find(o => o.code === 'SO-T1-202609-0001');
eq('★ รายการบิลบนมือถือ ส่งธงมาด้วย (ไม่งั้นเซลส์ไม่มีทางรู้ว่าต้องเปิดใบไหน)',
  !!(edited && edited.centerEditedAt), true);
eq('  ใบที่ศูนย์ไม่ได้แก้ ต้องไม่ติดธง', !!(plain && plain.centerEditedAt), false);

const det = ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-T1-202609-0003' });
eq('  หน้ารายละเอียดยังบอกว่าใครแก้ เมื่อไหร่',
  [det.order.centerEditedAt, det.order.centerEditedBy], ['2026-10-06 14:30:00', 'แอดมินศูนย์']);

console.log('\n── หัวใบสั่งขายสำหรับร้าน ──');
eq('  ไม่มีตัวดึงหัวบริษัท = issuer ว่าง แต่ยังเปิดบิลได้', [det.success, det.issuer], [true, null]);
ctx._docIssuer = (session, tenantId) => ({ name: 'บริษัท ' + tenantId, taxId: '0105551234567', branchCode: '00000', address: 'ชลบุรี', phone: '038', logoUrl: '', bankAccountNo: '123' });
CENTRAL.customers[0].customer_code = 'C001'; CENTRAL.customers[0].tax_id = '1234567890123';
const doc = ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-T1-202609-0001' });
eq('  หัวใบตามตัวแทนของคนเปิด', [doc.issuer.name, doc.issuer.taxId], ['บริษัท T1', '0105551234567']);
eq('  ไม่ส่งเลขบัญชีธนาคารไปที่มือถือ', 'bankAccountNo' in doc.issuer, false);
eq('  รหัสและเลขภาษีของร้าน', [doc.order.customerCode, doc.order.customerTaxId], ['C001', '1234567890123']);

console.log('\n── รายการบิลล่าสุดแนบรายละเอียดมาด้วย (เปิดใบได้ทันที) ──');
const rec = ctx.getRecentSales(DRIVER_A, { limit: 15, details: 8 });
const mineCodes = rec.data.map(o => o.code);
eq('  มีรายละเอียดครบทุกใบในรายการ', Object.keys(rec.details).sort(), mineCodes.slice(0, 8).sort());
eq('  ใบของคนอื่นไม่ติดมา', !!rec.details['SO-T1-202609-0002'], false);
eq('  รูปเดียวกับ getSaleDetail เป๊ะ (หน้าจอเทียบว่าของเปลี่ยนไหม)',
  JSON.stringify(rec.details['SO-T1-202609-0001']), JSON.stringify(ctx.getSaleDetail(DRIVER_A, { orderCode: 'SO-T1-202609-0001' })));
eq('  ไม่ขอรายละเอียด = ไม่ส่ง (แอปรุ่นเก่า)', 'details' in ctx.getRecentSales(DRIVER_A, { limit: 15 }), false);

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED');
process.exit(failed ? 1 : 0);
