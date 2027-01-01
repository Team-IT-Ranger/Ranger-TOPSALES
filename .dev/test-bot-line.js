// รัน: node .dev/test-bot-line.js
// บอท LINE ตัวจริงของระบบ — `bot-line/code.js` (โปรเจกต์ Apps Script แยก อ่าน Central Sheet ของ prod ตรงๆ)
// ครอบทั้งคำสั่งเดิม (ยอดขาย/สต็อก/ยอดค้างชำระ/สถานะบิล) และ "ของคงเหลือ" ที่ย้ายมาจาก backend 21 ต.ค. 2026
const fs = require('fs'), path = require('path'), vm = require('vm');
// โหลดครบทุกไฟล์เหมือน Apps Script จริง (scope เดียวกัน) — code.js เรียก gwRoute_/gwScope_ จากไฟล์อื่น
const SRC_FILES = ['code.js', 'gateway.gs', 'tnkauth.gs', 'chatlog.gs', 'tnklegacy.gs'];

const PROD = 'file-prod', UAT = 'file-uat';
// ไฟล์ Sheet ของตัวแทน (sheet_file_id ในตาราง tenants ของ prod)
const F_TNKI = 'file-tnki', F_BDC = 'file-bdc';

// ชีตจำลองที่เป็นตาราง 2 มิติจริง — บอทอ่านด้วย getDataRange().getValues() ไม่ได้ใช้ helper ของ backend
function sheet(headers, rows) {
  const self = {
    __headers: headers, __rows: rows.slice(),
    getDataRange: () => ({ getValues: () => [headers.slice()].concat(self.__rows.map(r => headers.map(h => (r[h] === undefined ? '' : r[h])))) }),
    getLastColumn: () => headers.length,
    getRange: (row, col, numRows, numCols) => ({
      getValues: () => (row === 1 ? [headers.slice(col - 1, col - 1 + numCols)] : [])
    }),
    appendRow: arr => { const o = {}; headers.forEach((h, i) => { o[h] = arr[i]; }); self.__rows.push(o); },
    getName: () => 'fake'
  };
  return self;
}

let files;
const resetData = () => {
  files = {
    [PROD]: {
      tenants: sheet(['tenant_id', 'name', 'sheet_file_id', 'is_active', 'is_house'], [
        { tenant_id: 'TNKI', name: 'ตัวแทนบ้าน', sheet_file_id: F_TNKI, is_active: true, is_house: true },
        { tenant_id: 'BDC', name: 'บีดีซี ตะวันออก', sheet_file_id: F_BDC, is_active: 'TRUE' },
        { tenant_id: 'NKN', name: 'นครนายก', sheet_file_id: '', is_active: 'TRUE' },
        { tenant_id: 'OLD', name: 'เลิกใช้แล้ว', sheet_file_id: '', is_active: 'FALSE' }
      ]),
      company_profile: sheet(['record_id', 'name'], [{ record_id: 1, name: 'บริษัท ธนัทกร จำกัด' }]),
      admin_users: sheet(['record_id', 'username', 'display_name', 'role_code', 'tenant_id', 'status', 'line_user_id'], [
        { record_id: 1, username: 'ultra', display_name: 'อุลตร้า', role_code: 'super_admin', tenant_id: '', status: 'active', line_user_id: 'U1' },
        { record_id: 2, username: 'owner2', display_name: 'ผู้ดูแลบริษัท', role_code: 'owner_admin', tenant_id: '', status: 'active', line_user_id: 'U2' },
        { record_id: 3, username: 'bdcadm', display_name: 'แอดมิน BDC', role_code: 'tenant_admin', tenant_id: 'BDC', status: 'active', line_user_id: 'U3' },
        { record_id: 4, username: 'noperm', display_name: 'ไม่มีสิทธิ์คลัง', role_code: 'viewer', tenant_id: '', status: 'active', line_user_id: 'U4' },
        { record_id: 5, username: 'gone', display_name: 'ถูกระงับ', role_code: 'owner_admin', tenant_id: '', status: 'off', line_user_id: 'U5' },
        { record_id: 6, username: 'norole', display_name: 'ยังไม่ได้บทบาท', role_code: '', tenant_id: '', status: 'active', line_user_id: 'U6' }
      ]),
      role_permissions: sheet(['role_code', 'module_code', 'can_view', 'can_edit'], [
        { role_code: 'owner_admin', module_code: 'inventory', can_view: 'TRUE', can_edit: 'TRUE' },
        { role_code: 'tenant_admin', module_code: 'inventory', can_view: true, can_edit: 'FALSE' },
        { role_code: 'tenant_admin', module_code: 'sales_report', can_view: 'TRUE', can_edit: 'FALSE' },
        { role_code: 'owner_admin', module_code: 'sales_report', can_view: 'TRUE', can_edit: 'FALSE' },
        { role_code: 'viewer', module_code: 'sales', can_view: 'TRUE', can_edit: 'FALSE' }
      ]),
      admin_user_tenants: sheet(['record_id', 'admin_user_id', 'tenant_id', 'created_at', 'created_by', 'line_user_id'], []),
      liff_users: sheet(['line_user_id', 'display_name', 'role', 'tenant_id', 'status', 'last_login', 'expires_at'], [
        { line_user_id: 'U7', display_name: 'พนักงานที่อนุมัติแล้ว', role: 'sales', tenant_id: '', status: 'Yes' },
        { line_user_id: 'U20', display_name: 'ทีมชั่วคราวหมดอายุ', role: 'van_sales', tenant_id: '', status: 'Yes', expires_at: '2020-01-01' },
        { line_user_id: 'U21', display_name: 'ทีมชั่วคราวยังไม่หมด', role: 'van_sales', tenant_id: '', status: 'Yes', expires_at: '2099-12-31' },
        { line_user_id: 'U8', display_name: 'ยังไม่อนุมัติ', role: 'รออนุมัติ', tenant_id: '', status: 'No' },
        { line_user_id: 'U10', display_name: 'พนักงานของ BDC', role: 'sales', tenant_id: 'BDC', status: 'Yes' }
      ]),
      products: sheet(['record_id', 'product_code', 'name', 'unit'], [
        { record_id: 1, product_code: '10143', name: 'น้ำยาถูพื้น 900ml', unit: 'ชิ้น' },
        { record_id: 2, product_code: '10185', name: 'สเปรย์กันยุง', unit: 'ชิ้น' },
        { record_id: 3, product_code: '10505', name: 'กาวดักแมลงวัน', unit: 'แผ่น' },
        { record_id: 4, product_code: '10999', name: 'สินค้ายังไม่ยืนยันบรรจุ', unit: 'ชิ้น' },
        { record_id: 5, product_code: '10777', name: 'ของหมดทั้งคลังและรถ', unit: 'ชิ้น' },
        // ★ ชื่อสินค้าที่คนคีย์อะไรลงไปก็ได้ — ต้องไม่ปิด <script> ของหน้ารายงานก่อนเวลา
        { record_id: 6, product_code: '10888', name: 'กาว</script><script>alert(1)</script>', unit: 'ชิ้น' }
      ]),
      product_units: sheet(['record_id', 'product_id', 'unit_code', 'unit_label', 'unit_factor', 'is_active'], [
        { record_id: 1, product_id: 1, unit_code: 'CT', unit_label: 'ลัง', unit_factor: 12, is_active: 'TRUE' },
        { record_id: 2, product_id: 1, unit_code: 'PK', unit_label: 'แพ็ค', unit_factor: 4, is_active: 'TRUE' },
        { record_id: 3, product_id: 2, unit_code: 'CT', unit_label: 'ลัง', unit_factor: 60, is_active: 'TRUE' },
        { record_id: 4, product_id: 3, unit_code: 'CASE', unit_label: 'หีบ', unit_factor: 100, is_active: 'TRUE' },
        { record_id: 5, product_id: 4, unit_code: 'CT', unit_label: 'ลัง (ยังไม่ยืนยันขนาดบรรจุ)', unit_factor: 1, is_active: 'TRUE' },
        { record_id: 6, product_id: 5, unit_code: 'CT', unit_label: 'ลัง', unit_factor: 10, is_active: 'TRUE' },
        { record_id: 7, product_id: 2, unit_code: 'CT', unit_label: 'ลังเก่า', unit_factor: 999, is_active: 'FALSE' },
        { record_id: 8, product_id: 6, unit_code: 'CT', unit_label: 'ลัง', unit_factor: 6, is_active: 'TRUE' }
      ]),
      /* ★ คลัง 2 เป็น "คลังของเสีย" — ของในนั้นต้องไม่ถูกนับว่าขายได้ (23 ต.ค. 2026)
         purpose ว่าง = คลังขาย จึงเขียนแค่ใบที่ไม่ใช่คลังขาย */
      warehouses: sheet(['record_id', 'tenant_id', 'code', 'name', 'is_active', 'is_default', 'purpose'], [
        { record_id: 1, tenant_id: '', code: 'MAIN', name: 'คลังกลาง', is_active: 'TRUE', is_default: 'TRUE', purpose: '' },
        { record_id: 2, tenant_id: '', code: 'SCRAP', name: 'คลังของเสีย', is_active: 'TRUE', is_default: 'FALSE', purpose: 'scrap' },
        { record_id: 9, tenant_id: 'BDC', code: 'MAIN', name: 'คลังตัวแทน', is_active: 'TRUE', is_default: 'TRUE', purpose: 'sale' }
      ]),
      warehouse_stock: sheet(['record_id', 'tenant_id', 'warehouse_id', 'product_id', 'qty'], [
        { record_id: 1, tenant_id: '', warehouse_id: 1, product_id: 1, qty: 120 },
        { record_id: 2, tenant_id: '', warehouse_id: 2, product_id: 1, qty: 6 },
        { record_id: 3, tenant_id: '', warehouse_id: 1, product_id: 2, qty: 90 },
        { record_id: 4, tenant_id: '', warehouse_id: 1, product_id: 4, qty: 7 },
        { record_id: 5, tenant_id: '', warehouse_id: 1, product_id: 5, qty: 0 },
        { record_id: 6, tenant_id: 'BDC', warehouse_id: 9, product_id: 1, qty: 24 },
        { record_id: 7, tenant_id: 'BDC', warehouse_id: 9, product_id: 3, qty: 250 },
        { record_id: 8, tenant_id: 'TNKI', warehouse_id: 1, product_id: 2, qty: 999999 },
        { record_id: 9, tenant_id: 'BDC', warehouse_id: 9, product_id: 6, qty: 12 }
      ]),
      stock_reservations: sheet(['record_id', 'tenant_id', 'warehouse_id', 'product_id', 'qty', 'status'], [
        { record_id: 1, tenant_id: '', warehouse_id: 1, product_id: 1, qty: 12, status: 'active' },
        { record_id: 2, tenant_id: 'BDC', warehouse_id: 9, product_id: 1, qty: 12, status: 'active' },
        { record_id: 3, tenant_id: 'BDC', warehouse_id: 9, product_id: 2, qty: 60, status: 'active' },
        { record_id: 4, tenant_id: 'BDC', warehouse_id: 9, product_id: 3, qty: 100, status: 'released' }
      ]),
      sales_daily: sheet(['record_id', 'tenant_id', 'sale_date', 'bills', 'revenue'], [
        { record_id: 1, tenant_id: 'BDC', sale_date: '2026-10-21', bills: 3, revenue: 12000 },
        { record_id: 2, tenant_id: 'TNKI', sale_date: '2026-10-21', bills: 1, revenue: 2840.5 },
        { record_id: 3, tenant_id: 'BDC', sale_date: '2026-10-20', bills: 9, revenue: 99999 }
      ]),
      customers: sheet(['record_id', 'customer_code', 'name', 'tenant_id'], [
        { record_id: 11, customer_code: 'C1001', name: 'ร้านตัวอย่าง', tenant_id: 'BDC' },
        { record_id: 12, customer_code: 'C1002', name: 'ร้านขายตรงบริษัท', tenant_id: '' },
        { record_id: 13, customer_code: 'C1003', name: 'ร้านตัวอย่างสอง', tenant_id: 'BDC' }
      ]),
      ar_invoices: sheet(['record_id', 'invoice_no', 'customer_id', 'due_date', 'total', 'received_amount', 'status'], [
        { record_id: 1, invoice_no: 'INV-1', customer_id: 11, due_date: '2026-10-01', total: 1000, received_amount: 200, status: 'partial' },
        { record_id: 2, invoice_no: 'INV-2', customer_id: 11, due_date: '2026-11-30', total: 500, received_amount: 0, status: 'open' },
        { record_id: 3, invoice_no: 'INV-3', customer_id: 11, due_date: '2026-10-01', total: 300, received_amount: 300, status: 'paid' }
      ])
    },
    [UAT]: {
      liff_users: sheet(['line_user_id', 'display_name', 'role', 'tenant_id', 'status', 'last_login'], [])
    },
    [F_TNKI]: {
      van_stock: sheet(['line_user_id', 'product_id', 'qty'], [
        { line_user_id: 'V1', product_id: 1, qty: 24 },
        { line_user_id: 'V2', product_id: 1, qty: 12 },
        { line_user_id: 'V2', product_id: 3, qty: 50 },
        { line_user_id: 'V3', product_id: 5, qty: 0 },
        { line_user_id: 'V9', product_id: '', qty: 5 }
      ]),
      sales_orders: sheet(['record_id', 'order_code', 'customer_id', 'total', 'status', 'payment_status', 'created_at'], [
        { record_id: 1, order_code: 'SO-TNKI-1', customer_id: 12, total: 4280, status: 'completed', payment_status: 'paid', created_at: '2026-10-20 10:00:00' }
      ])
    },
    [F_BDC]: {
      van_stock: sheet(['line_user_id', 'product_id', 'qty'], [{ line_user_id: 'B1', product_id: 1, qty: 12 }]),
      sales_orders: sheet(['record_id', 'order_code', 'customer_id', 'total', 'status', 'sale_by', 'payment_status', 'created_at'], [
        { record_id: 1, order_code: 'SO-BDC-1', customer_id: 11, total: 1070, status: 'pending_delivery', sale_by: 'U7', payment_status: 'unpaid', created_at: '2026-10-21 09:00:00' },
        { record_id: 2, order_code: 'SO-BDC-2', customer_id: 11, total: 2140, status: 'delivering', sale_by: 'U7', payment_status: 'partial', created_at: '2026-10-21 11:00:00' },
        // ── สำหรับรายงานยอดขาย: สถานะ "พร้อมส่ง" สามใบ สองคนขาย สองวัน ──
        { record_id: 3, order_code: 'SO-BDC-3', customer_id: 11, total: 1000, status: 'ready_to_ship', sale_by: 'U7', payment_status: 'unpaid', created_at: '2026-10-02 09:00:00' },
        { record_id: 4, order_code: 'SO-BDC-4', customer_id: 11, total: 2500, status: 'ready_to_ship', sale_by: 'U7', payment_status: 'unpaid', created_at: '2026-10-05 09:00:00' },
        { record_id: 5, order_code: 'SO-BDC-5', customer_id: 11, total: 500, status: 'ready_to_ship', sale_by: 'U10', payment_status: 'unpaid', created_at: '2026-10-05 15:00:00' },
        { record_id: 6, order_code: 'SO-BDC-6', customer_id: 11, total: 9999, status: 'cancelled', sale_by: 'U7', payment_status: 'unpaid', created_at: '2026-10-05 16:00:00' },
        { record_id: 7, order_code: 'SO-BDC-7', customer_id: 11, total: 7777, status: 'ready_to_ship', sale_by: 'U7', payment_status: 'unpaid', created_at: '2026-09-30 09:00:00' }
      ])
    }
  };
};
resetData();

const sent = [];
const CACHE = {};
let uuidSeq = 0;
const PROPS = { CENTRAL_SHEET_FILEID_PROD: PROD, CENTRAL_SHEET_FILEID_UAT: UAT, LINE_CHANNEL_ACCESS_TOKEN: 'tok-1' };
const NOW = new Date('2026-10-21T09:30:00+07:00');
/* ★ ตรึงนาฬิกาจริงๆ ด้วยการครอบ Date — `new Date()` ในโค้ดบอทต้องได้วันที่ที่ตรึงไว้
   เดิมตรึงด้วยตัวแปร `__now` ซึ่งไม่มีโค้ดไหนอ่าน เทสต์ "ยอดขายวันนี้" จึงผ่านเฉพาะวันที่รันตรงกับ
   วันที่ในข้อมูลทดสอบพอดี แล้วพังเองวันรุ่งขึ้นโดยไม่มีใครแก้อะไร (เจอ 22 ต.ค. 2026)
   `new Date(x)` ที่ส่งค่ามายังทำงานปกติ จึงใช้แปลงวันที่อื่นได้เหมือนเดิม */
class FrozenDate extends Date {
  constructor(...a) { super(...(a.length ? a : [NOW.getTime()])); }
  static now() { return NOW.getTime(); }
}

const ctx = {
  console: { error: () => {}, log: () => {} },
  JSON, String, Number, Object, Array, Date: FrozenDate, isNaN, isFinite, parseInt, parseFloat, RegExp, Math,
  encodeURIComponent, decodeURIComponent,
  Utilities: { getUuid: () => {
    // รูปแบบเดียวกับของจริง (มีขีด) — โค้ดบอทถอดขีดออกเองแล้วได้ hex 32 ตัว
    uuidSeq++;
    const h = n => String(uuidSeq).padStart(n, '0').replace(/[^0-9a-f]/g, 'a');
    return h(8) + '-' + h(4) + '-' + h(4) + '-' + h(4) + '-' + h(12);
  },
  formatDate: (d, tz, fmt) => {
    const p = n => String(n).padStart(2, '0');
    const dt = d instanceof Date ? d : new Date(d);
    const s = dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
    return fmt.indexOf('HH') === -1 ? s : s + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
  } },
  CacheService: { getScriptCache: () => ({
    get: k => (CACHE[k] === undefined ? null : CACHE[k]),
    put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (PROPS[k] === undefined ? null : PROPS[k]) }) },
  SpreadsheetApp: { openById: id => {
    if (!files[id]) throw new Error('openById: ไม่พบไฟล์ ' + id);
    return {
      getSheetByName: n => files[id][n] || null,
      insertSheet: n => { files[id][n] = sheet(['timestamp', 'line_user_id', 'line_display_name', 'user_message', 'response_message'], []); return files[id][n]; }
    };
  } },
  ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: t => ({ __body: t, setMimeType() { return this; } }) },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/DEPLOY/exec' }) },
  HtmlService: { createHtmlOutput: html => ({ __html: html, setTitle() { return this; }, addMetaTag() { return this; } }) },
  UrlFetchApp: { fetch: (url, opts) => {
    sent.push({ url, body: opts && opts.payload ? JSON.parse(opts.payload) : null });
    if (url.indexOf('/profile/') !== -1) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ displayName: 'ชื่อจาก LINE' }) };
    if (url.indexOf('followers/ids') !== -1) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ userIds: ['U7', 'U9'] }) };
    return { getResponseCode: () => 200, getContentText: () => '{}' };
  } }
};
ctx.global = ctx;
vm.createContext(ctx);
SRC_FILES.forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'bot-line', f), 'utf8'), ctx, { filename: 'bot-line/' + f }));

let failed = 0;
const eq = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '\n   expected ' + JSON.stringify(expected) + '\n   actual   ' + JSON.stringify(actual)));
  if (!ok) failed++;
};
const ok = (name, cond, extra) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '\n   got ' + JSON.stringify(extra)));
  if (!cond) failed++;
};

// แถวการ์ดมี 2 ช่อง: รหัส | ตัวเลข (ช่องตัวเลขเป็น span เพื่อให้ยอดรวมเป็นสีฟ้าตัวหนา)
const cellText = c => (c.text !== undefined ? c.text : (c.contents || []).map(s => s.text).join(''));
const rowOf = box => box.contents.map(cellText);

let evSeq = 0;
const post = events => { sent.length = 0; return ctx.doPost({ postData: { contents: JSON.stringify({ destination: 'Ux', events }) } }); };
const msg = (uid, text, source) => ({ type: 'message', webhookEventId: 'ev' + (++evSeq), replyToken: 'rt' + evSeq,
  source: source || { type: 'user', userId: uid }, message: { type: 'text', text } });
const pb = (uid, data) => ({ type: 'postback', webhookEventId: 'ev' + (++evSeq), replyToken: 'rt' + evSeq,
  source: { type: 'user', userId: uid }, postback: { data } });
const replies = () => sent.filter(s => s.url.indexOf('/message/reply') !== -1);
const lastMsgs = () => { const r = replies(); return r.length ? r[r.length - 1].body.messages : []; };
const lastText = () => { const m = lastMsgs()[0]; return m ? (m.text || m.altText || '') : ''; };
const chatlog = () => (files[UAT].chatlog ? files[UAT].chatlog.__rows : []);

console.log('-- ด่านตัวตน --');
post([msg('U8', 'ยอดขายวันนี้')]);
ok('liff_users ที่ยังไม่อนุมัติ → บอกให้รออนุมัติ', /รอแอดมินอนุมัติ/.test(lastText()), lastText());
post([msg('U7', 'ยอดขายวันนี้')]);
ok('liff_users ที่อนุมัติแล้ว → ตอบได้ (ทางเดิมของบอท)', /ยอดขายวันนี้/.test(lastText()), lastText());
post([msg('U2', 'ยอดขายวันนี้')]);
ok('★ แอดมินที่ผูก LINE ไว้ → ผ่านด่านได้แม้ไม่มีแถว liff_users ที่อนุมัติ', /ยอดขายวันนี้/.test(lastText()), lastText());
eq('และถูกลงทะเบียนในชีตให้ (ผู้ใช้ใหม่)', files[PROD].liff_users.__rows.some(r => r.line_user_id === 'U2'), true);
post([msg('U5', 'ยอดขายวันนี้')]);
ok('บัญชีแอดมินที่ถูกระงับ → ไม่ผ่าน', /รอแอดมินอนุมัติ/.test(lastText()), lastText());

post([msg('U20', 'ยอดขายวันนี้')]);
ok('★ ทีมชั่วคราวที่สิทธิ์หมดอายุแล้ว → บอทไม่ตอบข้อมูล บอกวันหมดอายุ (ตรงกับด่านมือถือ)', /หมดอายุแล้ว/.test(lastText()) && /2020-01-01/.test(lastText()) && !/จำนวนบิล/.test(lastText()), lastText());
post([msg('U21', 'ยอดขายวันนี้')]);
ok('วันหมดอายุยังไม่ถึง → ตอบได้ตามปกติ', /จำนวนบิล/.test(lastText()), lastText());
post([msg('U20', 'id')]);
ok('★ คำสั่ง id ยังตอบได้แม้สิทธิ์หมดอายุ (ต้องใช้ ID ไปขอสิทธิ์ใหม่)', lastMsgs()[0] && lastMsgs()[0].type === 'flex', lastMsgs());

console.log('\n-- คำสั่งเดิมต้องไม่พังจากการแก้ --');
post([msg('U7', 'ยอดขายวันนี้')]);
ok('ยอดขายวันนี้: รวมทุกตัวแทนของวันนี้เท่านั้น (4 ใบ / 14,840.50)',
  /จำนวนบิล: 4 ใบ/.test(lastText()) && /14,840\.50/.test(lastText()), lastText());
post([msg('U7', 'สต็อก 10143')]);
/* ★ 120 ไม่ใช่ 126 — คลัง 2 (ของเสีย 6 ชิ้น) ไม่ถูกนับ · เทสต์นี้คือตัวจับว่าตัวกรองคลังยังทำงาน */
ok('สต็อก: คงเหลือ 120 (ของเสียในคลัง 2 ไม่ถูกนับ) · จอง 12 · ขายได้จริง 108',
  /คงเหลือ: 120/.test(lastText()) && /ถูกจอง: 12/.test(lastText()) && /ขายได้จริง: 108/.test(lastText()), lastText());
post([msg('U7', 'ยอดค้างชำระ C1001')]);
ok('ยอดค้างชำระ: นับเฉพาะ open/partial และหักที่รับมาแล้ว (1,300.00)', /รวมค้างชำระ: 1,300\.00/.test(lastText()), lastText());
ok('ใบที่เลยกำหนดถูกทำเครื่องหมาย', /INV-1.*เลยกำหนด/.test(lastText()), lastText());
post([msg('U7', 'สถานะบิล C1001')]);
ok('สถานะบิล: อ่านจากไฟล์ของตัวแทน เรียงใหม่สุดก่อน', /SO-BDC-2/.test(lastText()), lastText());
ok('แปลงสถานะเป็นคำไทย', /กำลังจัดส่ง \/ ชำระบางส่วน/.test(lastText()), lastText());
post([msg('U7', 'สถานะบิล C1003')]);
ok('ลูกค้าที่ยังไม่มีบิล', /ยังไม่มีบิลขายในระบบ/.test(lastText()), lastText());
post([msg('U7', 'สถานะบิล ร้านตัวอย่าง')]);
ok('ชื่อซ้ำหลายราย → ให้พิมพ์รหัส', /พบลูกค้าหลายราย/.test(lastText()), lastText());

console.log('\n-- ★★ HOUSE → TNKI (บั๊กที่เจอตอนนำเข้า) --');
post([msg('U7', 'สถานะบิล C1002')]);
ok('★ ลูกค้าขายตรงที่ tenant_id ว่าง → อ่านไฟล์ TNKI ได้ (เดิม fallback เป็น HOUSE แล้วพัง)',
  /SO-TNKI-1/.test(lastText()), lastText());
ok('ไม่ใช่ข้อความ "ดึงข้อมูลไม่สำเร็จ"', !/ไม่สำเร็จ/.test(lastText()), lastText());

console.log('\n-- ของคงเหลือ: ด่านของคำสั่งนี้เข้มกว่าคำสั่งอื่น --');
post([msg('U7', 'ของคงเหลือ')]);
ok('★ พนักงานขายของบริษัทที่ยังไม่ถูกแต่งตั้ง → บอกให้ไปขอแต่งตั้ง',
  /ยังไม่ได้รับแต่งตั้ง/.test(lastText()), lastText());
post([msg('U10', 'ของคงเหลือ')]);
ok('★ พนักงานที่สังกัดตัวแทน ไม่เข้ากลุ่มนี้ (ของบนรถดูในแอปมือถืออยู่แล้ว)',
  /ต้องใช้บัญชีแอดมิน/.test(lastText()), lastText());
post([msg('U4', 'ของคงเหลือ')]);
ok('★ มีบัญชีแอดมินแต่บทบาทไม่มีสิทธิ์โมดูลคลัง → ปฏิเสธ', /ไม่มีสิทธิ์ดูเมนูคลัง/.test(lastText()), lastText());
post([msg('U6', 'ของคงเหลือ')]);
// ไม่มีบทบาท = botAdminUser_ คืน null และไม่มีแถว liff_users ที่อนุมัติ → ตกด่านแรกสุดของ handleMessage_
ok('บัญชีที่ยังไม่ได้กำหนดบทบาท → ไม่ผ่านตั้งแต่ด่านแรก', /รอแอดมินอนุมัติ/.test(lastText()), lastText());

console.log('\n-- ★★ พนักงานขายของบริษัทที่ถูกแต่งตั้ง (21 ต.ค. 2026) --');
files[PROD].admin_user_tenants.__rows.push({ record_id: 50, admin_user_id: '', line_user_id: 'U7', tenant_id: 'BDC' });
post([msg('U7', 'ของคงเหลือ')]);
let sm = lastMsgs()[0];
eq('★ แต่งตั้งแล้วใช้คำสั่งได้ ทั้งที่ไม่มีบัญชีแอดมินและไม่มีบทบาท', sm.type, 'flex');
ok('ได้ของตัวแทนที่ถูกแต่งตั้งให้ดูแล', /บีดีซี/.test(sm.altText), sm.altText);
files[PROD].admin_user_tenants.__rows.push({ record_id: 51, admin_user_id: '', line_user_id: 'U7', tenant_id: 'NKN' });
post([msg('U7', 'ของคงเหลือ')]);
sm = lastMsgs()[0];
eq('แต่งตั้งสองราย = ได้เมนูให้เลือกเหมือนแอดมิน', sm.type, 'text');
eq('★ เมนูมีเฉพาะรายที่ถูกแต่งตั้ง ไม่ใช่ทุกตัวแทน', sm.quickReply.items.length, 2);
post([pb('U7', 'cmd=inv&t=TNKI')]);
ok('★ ปลอม postback ขอดูรายที่ไม่ได้ถูกแต่งตั้ง → ปฏิเสธ', /ไม่พบตัวแทน/.test(lastText()), lastText());
files[PROD].admin_user_tenants.__rows.length = 0;
post([msg('U7', 'ของคงเหลือ')]);
ok('ถอนการแต่งตั้ง = กลับไปใช้ไม่ได้ทันที', /ยังไม่ได้รับแต่งตั้ง/.test(lastText()), lastText());

console.log('\n-- ของคงเหลือ: ดูแลรายเดียว --');
post([msg('U3', 'ของคงเหลือ')]);
let m = lastMsgs()[0];
eq('แอดมินตัวแทน → ได้ Flex ทันที ไม่ต้องเลือก', m.type, 'flex');
eq('หัวการ์ด', m.contents.header.contents[1].text, 'บีดีซี ตะวันออก');
eq('★ หัวตาราง 2 ช่อง: สินค้า | คลัง + รถ = รวม (ของเดิม 4 ช่อง ตัวเลขเบียดกันบนมือถือ)',
  rowOf(m.contents.body.contents[0]), ['สินค้า', 'คลัง + รถ = รวม']);
// เรียงตามของรวมหน่วยฐานมากไปน้อย: กาว 250 ชิ้น มาก่อน น้ำยา 36 ชิ้น (ไม่ใช่เรียงตามลัง 2.5 vs 3)
eq('★ แถวเป็น "รหัส + ชื่อสินค้า" · รหัสหน่วยเก่า CASE ยังนับเป็นลัง (250 ÷ 100 = 2.5)',
  rowOf(m.contents.body.contents[2]), ['10505 กาวดักแมลงวัน', '2.5 + 0 = 2.5']);
eq('แถวถัดมา: คลัง 24 ชิ้น ÷ 12 = 2 ลัง · รถ 12 ชิ้น = 1 ลัง · รวม 3',
  rowOf(m.contents.body.contents[3]), ['10143 น้ำยาถูพื้น 900ml', '2 + 1 = 3']);
// ชื่อยาวสุดในชุดทดสอบคือ 36 ตัวอักษร — ต้องถูกตัดเหลือ 20 (รหัส 5 + เว้นวรรค + ดอกจันได้อีก 1)
eq('★ ชื่อยาวถูกตัดที่ 20 ตัวอักษร (ไม่งั้นบรรทัดล้นแล้ว LINE ตัดตัวเลขทิ้ง)',
  m.contents.body.contents.filter(c => c.type === 'box').slice(1)
    .every(b => rowOf(b)[0].length <= 5 + 1 + 1 + 20), true);
eq('แถวข้อมูลใช้ตัวอักษรขนาด xs ให้พอดีบรรทัดเดียว', m.contents.body.contents[3].contents[0].size, 'xs');
eq('ท้ายการ์ดมีช่องรวม', rowOf(m.contents.footer.contents[1]), ['รวมทั้งหมด (ลัง)', '6.5 + 1 = 7.5']);
ok('★ ยอดรวมในช่องเดียวกันเป็น span สีฟ้าตัวหนา (ตาจับ "รวม" ได้ก่อนตัวแยก)',
  m.contents.body.contents[2].contents[1].contents[1].color === '#2B63D9' &&
  m.contents.body.contents[2].contents[1].contents[1].weight === 'bold',
  m.contents.body.contents[2].contents[1]);
ok('ของบริษัทไม่ปนมา (สินค้า 10999 ของบริษัทต้องไม่อยู่ในการ์ดของ BDC)',
  !JSON.stringify(m.contents).includes('10999'), 'leak');

console.log('\n-- ★★ ยอดขายรายเดือน (21 ต.ค. 2026) --');
post([msg('U7', 'ยอดขายวันนี้')]);
ok('★ "ยอดขายวันนี้" ของเดิมต้องตอบทันทีเหมือนเดิม ไม่ถูกเปลี่ยนเป็นเมนูเลือก',
  /จำนวนบิล: 4 ใบ/.test(lastText()), lastText());
post([msg('U3', 'ยอดขาย')]);
let sl = lastMsgs()[0];
eq('ดูแลรายเดียว → ถามเดือนเลย', sl.type, 'text');
eq('ให้เลือก 6 เดือนล่าสุด', sl.quickReply.items.length, 6);
ok('ปุ่มเดือนพก tenant + เดือนไปด้วย', /cmd=sal&t=BDC&m=\d{4}-\d{2}/.test(sl.quickReply.items[0].action.data), sl.quickReply.items[0].action.data);
post([msg('U1', 'ยอดขาย')]);
sl = lastMsgs()[0];
ok('★ ดูแลหลายราย → ถามตัวแทนก่อน และปุ่มเป็นคำสั่งยอดขาย ไม่ใช่ของคงเหลือ',
  /cmd=sal&t=/.test(JSON.stringify(sl.quickReply.items)), sl.quickReply.items[0].action.data);
ok('ข้อความถามใช้คำว่าตัวแทน/ศูนย์', /ตัวแทน\/ศูนย์/.test(sl.text), sl.text);
post([pb('U1', 'cmd=sal&t=BDC')]);
ok('กดเลือกตัวแทนแล้วถามเดือนต่อ', /เลือกเดือน/.test(lastText()), lastText());

post([msg('U3', 'ยอดขาย 2026-10')]);
sl = lastMsgs()[0];
eq('★ เลือกเดือนแล้วถามต่อว่าจะดูแบบไหน', sl.type, 'text');
eq('มีสองมุมมอง', sl.quickReply.items.map(i => i.action.label), ['ตามพนักงานขาย', 'ตามลูกค้า']);
ok('ปุ่มพกทั้งตัวแทน เดือน และมุมมอง', /cmd=sal&t=BDC&m=2026-10&v=staff/.test(sl.quickReply.items[0].action.data), sl.quickReply.items[0].action.data);

post([pb('U3', 'cmd=sal&t=BDC&m=2026-10&v=staff')]);
sl = lastMsgs()[0];
eq('ได้การ์ดรายงาน', sl.type, 'flex');
const srows = sl.contents.body.contents.filter(c => c.type === 'box').map(rowOf);
eq('★ แยกพนักงานขาย เรียงยอดมากสุดก่อน (U7 3,500 · U10 500)',
  srows.slice(1, 3).map(r => r[0]), ['พนักงานที่อนุมัติแล…', 'พนักงานของ BDC']);   // ชื่อยาวถูกตัดที่ 20 ตัวเหมือนชื่อสินค้า
ok('ยอดของคนแรกถูก (1,000 + 2,500)', /3,500/.test(JSON.stringify(srows)), srows);
ok('★ แยกตามวัน มีสองวัน (2 ต.ค. และ 5 ต.ค.)',
  JSON.stringify(sl.contents.body.contents).includes('ต.ค. 2') && JSON.stringify(sl.contents.body.contents).includes('ต.ค. 5'),
  srows);
const sfoot = rowOf(sl.contents.footer.contents[1]);
eq('★ รวมเฉพาะบิลสถานะพร้อมส่ง (3 ใบ 4,000)', sfoot, ['รวมที่พร้อมส่ง', '3 ใบ · 4,000']);
ok('★ มีบรรทัดเทียบยอดทั้งเดือนไว้กันเข้าใจผิดว่ายอดหาย (5 ใบ ไม่นับที่ยกเลิก)',
  /ทั้งเดือน \(ไม่นับใบที่ยกเลิก\/ปฏิเสธ\) 5 ใบ/.test(JSON.stringify(sl.contents.footer)), sl.contents.footer);
ok('บิลที่ยกเลิกไม่ถูกนับทั้งสองยอด', !/9,999/.test(JSON.stringify(sl.contents)), 'cancelled counted');
ok('บิลเดือนก่อนไม่ปนมา', !/7,777/.test(JSON.stringify(sl.contents)), 'other month');
ok('หัวการ์ดบอกว่านับเฉพาะพร้อมส่ง', /พร้อมส่ง/.test(JSON.stringify(sl.contents.header)), sl.contents.header);
ok('หัวการ์ดบอกมุมมองที่กำลังดูอยู่', /ตามพนักงานขาย/.test(JSON.stringify(sl.contents.header)), sl.contents.header);
ok('★ การ์ดติดปุ่มสลับไปดูอีกมุมหนึ่งมาด้วย (ไม่ต้องพิมพ์คำสั่งใหม่)',
  sl.quickReply && /v=cust/.test(sl.quickReply.items[0].action.data), sl.quickReply);
eq('ป้ายปุ่มบอกชัดว่าจะไปดูอะไร', sl.quickReply.items[0].action.label, 'ดูตามลูกค้า');

console.log('\n-- ★★ ยอดขายตามลูกค้า --');
post([msg('U3', 'ยอดขาย 2026-10 ลูกค้า')]);
sl = lastMsgs()[0];
eq('พิมพ์คำว่าลูกค้าต่อท้ายได้เลย ไม่ต้องกดเมนู', sl.type, 'flex');
const crows = sl.contents.body.contents.filter(c => c.type === 'box').map(rowOf);
eq('★ หัวตารางเปลี่ยนเป็นลูกค้า', crows[0][0], 'ลูกค้า');
eq('★ รวมยอดต่อร้าน เรียงมากสุดก่อน (C1001 ซื้อครบสามใบ)', crows[1], ['C1001 ร้านตัวอย่าง', '3 ใบ · 4,000']);
ok('★ มุมมองลูกค้าไม่มีส่วนรายวัน — เอาพื้นที่ไปให้รายชื่อร้านจนครบ (เจ้าของระบบสั่งหลังทดสอบจริง)',
  !JSON.stringify(sl.contents.body).includes('รายวัน'), 'day section still there');
ok('ส่วนมุมมองพนักงานขายยังมีรายวันเหมือนเดิม',
  (post([msg('U3', 'ยอดขาย 2026-10 พนักงาน')]), JSON.stringify(lastMsgs()[0].contents.body).includes('รายวัน')), 'staff lost days');
post([msg('U3', 'ยอดขาย 2026-10 ลูกค้า')]);
sl = lastMsgs()[0];
eq('ยอดรวมเท่ากับมุมมองพนักงาน', rowOf(sl.contents.footer.contents[1]), ['รวมที่พร้อมส่ง', '3 ใบ · 4,000']);
ok('ปุ่มสลับกลับไปดูตามพนักงาน', /v=staff/.test(sl.quickReply.items[0].action.data), sl.quickReply);
post([msg('U3', 'sales 2026-10 customer')]);
ok('คำอังกฤษก็ได้', lastMsgs()[0].type === 'flex', lastText());

post([msg('U3', 'ยอดขาย 2026-08 พนักงาน')]);
ok('เดือนที่ไม่มีบิล → บอกตรงๆ ไม่ใช่การ์ดว่าง',
  /ไม่มีบิลสถานะ/.test(JSON.stringify(lastMsgs()[0].contents)), lastText());
post([msg('U4', 'ยอดขาย')]);
ok('★ บทบาทที่ไม่มีสิทธิ์รายงานการขาย → ปฏิเสธ', /ไม่มีสิทธิ์ดูรายงานการขาย/.test(lastText()), lastText());
post([msg('U7', 'ยอดขาย')]);
ok('พนักงานขายที่ยังไม่ถูกแต่งตั้ง → บอกให้ไปขอแต่งตั้ง', /ยังไม่ได้รับแต่งตั้ง/.test(lastText()), lastText());
files[PROD].admin_user_tenants.__rows.push({ record_id: 60, admin_user_id: '', line_user_id: 'U7', tenant_id: 'BDC' });
post([msg('U7', 'sales 2026-10 staff')]);
ok('★ แต่งตั้งแล้ว + พิมพ์ sales ก็ได้', lastMsgs()[0].type === 'flex', lastText());
files[PROD].admin_user_tenants.__rows.length = 0;

console.log('\n-- ★★ พิมพ์รายงานยอดขาย (21 ต.ค. 2026) --');
post([msg('U3', 'ยอดขาย 2026-10 ลูกค้า')]);
sl = lastMsgs()[0];
const sbtn = sl.contents.footer.contents.filter(c => c.type === 'button')[0];
ok('★ การ์ดยอดขายมีปุ่มพิมพ์เหมือนการ์ดของคงเหลือ', !!sbtn, sl.contents.footer.contents.map(c => c.type));
eq('ป้ายปุ่มไม่เกิน 20 ตัวอักษร', sbtn.action.label.length <= 20, true);
const stoken = sbtn.action.uri.match(/r=([0-9a-f]+)/)[1];
const sref = JSON.parse(CACHE['botrpt_' + stoken]);
eq('★ token จำว่าขอรายงานอะไร ตัวแทนไหน เดือนไหน มุมไหน', [sref.k, sref.t, sref.m, sref.v], ['sal', 'BDC', '2026-10', 'cust']);

let spage = ctx.doGet({ parameter: { r: stoken } }).__html;
ok('หัวรายงานบอกมุมมอง', /รายงานยอดขาย ตามลูกค้า/.test(spage), spage.substring(0, 300));
ok('บอกเดือนและว่านับเฉพาะพร้อมส่ง', /ต\.ค\. 2026/.test(spage) && /พร้อมส่ง/.test(spage), 'header');
ok('มีชื่อร้านในตาราง', /C1001 ร้านตัวอย่าง/.test(spage), 'no shop');
ok('★ ใบพิมพ์ของมุมลูกค้าไม่มีส่วนรายวัน (เหมือนการ์ด)', !/ยอดขายรายวัน/.test(spage), 'day rows leaked');
ok('มีเชิงอรรถเทียบยอดทั้งเดือน', /ทั้งเดือนที่ไม่นับใบยกเลิก/.test(spage), 'no note');
ok('โหลดตัวพิมพ์กลางตัวเดียวกับรายงานของคงเหลือ', /doc-print\.js\?v=/.test(spage), 'no printer');

if (process.env.DUMP_SALES) {
  require('fs').writeFileSync(process.env.DUMP_SALES,
    ctx.botPrintPage_(ctx.botSalesReportSpec_(ctx.botSalesSnapshot_('BDC', '2026-10'), 'staff')), 'utf8');
  console.log('      เขียนใบพิมพ์ยอดขาย (มุมพนักงาน) ไว้ที่ ' + process.env.DUMP_SALES);
}
const sspec = ctx.botSalesReportSpec_(ctx.botSalesSnapshot_('BDC', '2026-10'), 'staff');
eq('หัวคอลัมน์ของมุมพนักงาน', sspec.columns.map(c => c.label), ['พนักงานขาย', 'จำนวนบิล', 'ยอดขาย (บาท)']);
ok('★ ใบพิมพ์ของมุมพนักงานมียอดรายวันต่อท้ายในตารางเดียวกัน',
  sspec.rows.some(r => r.name === 'ยอดขายรายวัน') && sspec.rows.some(r => r.name === '2026-10-05'), sspec.rows);
eq('แถวหัวข้อรายวันเป็นตัวหนา', sspec.boldRows.length, 1);
eq('ยอดรวมเป็นบรรทัดใหญ่', sspec.totals[0][2], 'grand');
eq('ชื่อไฟล์บอกตัวแทน เดือน และมุมมอง', sspec.filename, 'sales-BDC-2026-10-staff');
eq('★ ใบพิมพ์เอารายการครบ ไม่ตัดเหมือนการ์ด',
  ctx.botSalesReportSpec_(ctx.botSalesSnapshot_('BDC', '2026-10'), 'cust').rows.length,
  ctx.botSalesSnapshot_('BDC', '2026-10').cust.length);

console.log('\n-- ★★ ยอดจอง: ของคงเหลือ vs ขายได้จริง --');
const bdcRows = m.contents.body.contents.filter(c => c.type === 'box').slice(1).map(rowOf);
eq('ตัวเลขหลักยังเป็นของคงเหลือจริง (on-hand) ไม่ถูกหักจอง',
  bdcRows.find(r => /^10143/.test(r[0])), ['10143 น้ำยาถูพื้น 900ml', '2 + 1 = 3']);
const subLine = m.contents.body.contents.filter(c => c.type === 'text' && /จอง/.test(c.text || ''))[0];
ok('★ แถวที่มีคนจองไว้มีบรรทัดเล็กบอก "จอง · ขายได้" ใต้แถว',
  subLine && /จอง 1 · ขายได้ 2/.test(subLine.text), subLine);
eq('บรรทัดนี้เป็นตัวเล็กสีอ่อน ชิดขวา', [subLine.size, subLine.align], ['xxs', 'end']);
eq('★ สินค้าที่ไม่มีของแต่มีคนจอง ต้องโผล่ และขายได้ติดลบ (สัญญาณให้รีบสั่งของ)',
  bdcRows.find(r => /^10185/.test(r[0])), ['10185 สเปรย์กันยุง', '0 + 0 = 0']);
ok('และบรรทัดใต้มันบอกว่าขายได้ -1',
  m.contents.body.contents.some(c => /ขายได้ -1/.test(c.text || '')), 'no negative line');
const foot = m.contents.footer.contents.filter(c => c.type === 'box').map(rowOf);
eq('ท้ายการ์ด: ยอดคงเหลือจริง → จอง → ขายได้จริง',
  foot, [['รวมทั้งหมด (ลัง)', '6.5 + 1 = 7.5'], ['จองให้บิลที่รอส่ง', '−2'], ['ขายได้จริง (ลัง)', '5.5']]);
ok('มีเชิงอรรถอธิบายคำว่า "จอง"',
  JSON.stringify(m.contents.footer).includes('ยังไม่ถูกตัดออกจากคลัง'), m.contents.footer);
ok('★ ยอดจองที่ปลดแล้ว (released) ไม่ถูกนับ — 10505 ไม่มีบรรทัดจอง',
  !m.contents.body.contents.some(c => /กันไว้/.test(c.text || '') && /2\.5/.test(c.text || '')), 'released counted');
post([msg('U3', 'ของคงเหลือ')]);
m = lastMsgs()[0];
ok('altText มีตัวเลขรวม', /รวม 7\.5 ลัง/.test(m.altText), m.altText);

console.log('\n-- ★ พิมพ์คำสั่งได้หลายแบบ --');
['ของคงเหลือ', 'inventory', 'INVENTORY', 'inv', '/ของคงเหลือ', '/inventory', '/inv'].forEach(w => {
  post([msg('U3', w)]);
  const got = lastMsgs()[0];
  ok('"' + w + '" ใช้ได้', got && got.type === 'flex', lastText());
});
post([msg('U3', '/inventory BDC')]);
ok('★ มี / นำหน้าพร้อมรหัสตัวแทนก็ยังได้ (แชทเดี่ยวเดิมตัด / ไม่ออก คำสั่งจึงไม่เข้าเงื่อนไข)',
  lastMsgs()[0].type === 'flex', lastText());
post([msg('U3', 'inventoryx')]);
ok('คำที่พิมพ์ติดกันไม่ใช่คำสั่ง', /ยังไม่เข้าใจ/.test(lastText()), lastText());

console.log('\n-- ของคงเหลือ: ขอบเขตของบริษัท --');
post([msg('U1', 'ของคงเหลือ TNKI')]);
m = lastMsgs()[0];
const rowsOf = flex => flex.contents.body.contents.filter(c => c.type === 'box').slice(1).map(rowOf);
const own = rowsOf(m);
eq('★ คลัง = แถว tenant_id ว่าง และ**เฉพาะคลังขาย** (120 ชิ้น = 10 ลัง) · TNKI 999999 กับของเสีย 6 ชิ้นไม่ถูกนับ',
  own[0], ['10143 น้ำยาถูพื้น 900ml', '10 + 3 = 13']);
ok('★ สเปรย์กันยุง 90 ชิ้น ÷ 60 = 1.5 (หน่วยที่ปิดใช้งาน factor 999 ไม่ถูกหยิบ)',
  own.some(r => /^10185 /.test(r[0]) && r[1] === '1.5 + 0 = 1.5'), own);
ok('★ สินค้ายังไม่ยืนยันขนาดบรรจุ: ดอกจันนำหน้ารหัส และไม่หาร (7 ชิ้น)',
  own.some(r => /^\*10999 /.test(r[0]) && r[1] === '7 + 0 = 7'), own);
eq('★ ยอดรวมลังไม่บวกชิ้นเข้าไป (10 + 1.5 = 11.5)',
  rowOf(m.contents.footer.contents[1]), ['รวมทั้งหมด (ลัง)', '11.5 + 3.5 = 15']);
ok('ยอดรวมท้ายการ์ดตัดบรรทัดได้ (ยาวกว่าแถวข้อมูล ไม่ควรถูกตัดท้ายทิ้ง)',
  m.contents.footer.contents[1].contents[1].wrap === true, m.contents.footer.contents[1].contents[1]);
ok('เชิงอรรถบอกเรื่องขนาดบรรจุ', JSON.stringify(m.contents.footer).includes('ยังไม่ยืนยันขนาดบรรจุ'), m.contents.footer);
ok('ของที่หมดทั้งคลังและรถไม่โผล่', !own.some(r => /^10777/.test(r[0])), own);
ok('แถวขยะที่ไม่มีรหัสสินค้าไม่เข้ารายงาน', own.every(r => r[0] !== ''), own);
ok('บอกจำนวนพนักงานที่มีของบนรถ (2 คน — คนที่รถว่างไม่นับ)',
  JSON.stringify(m.contents.footer).includes('พนักงาน 2 คน'), m.contents.footer);

console.log('\n-- ของคงเหลือ: ตัวแทนที่ยังไม่มีไฟล์ --');
post([msg('U1', 'ของคงเหลือ NKN')]);
m = lastMsgs()[0];
ok('★ อ่านรถไม่ได้ต้องบอก ไม่ใช่รายงาน 0 ให้เข้าใจว่ารถว่าง',
  JSON.stringify(m.contents.footer).includes('อ่านของบนรถไม่ได้'), m.contents.footer);

console.log('\n-- ของคงเหลือ: เลือกตัวแทน --');
post([msg('U1', 'ของคงเหลือ')]);
m = lastMsgs()[0];
eq('★ ดูแลหลายราย → ถามก่อน ไม่เดา', m.type, 'text');
eq('quick reply ครบทุกรายที่ดูแล (TNKI/BDC/NKN — OLD ปิดใช้งานไม่นับ)', m.quickReply.items.length, 3);
eq('★ บริษัทเจ้าของสินค้าเป็นตัวเลือกแรก และใช้ชื่อบริษัทจริง', m.quickReply.items[0].action.label, 'บริษัท ธนัทกร จำกัด');
ok('ป้ายปุ่มไม่เกิน 20 ตัวอักษร', m.quickReply.items.every(i => i.action.label.length <= 20), m.quickReply.items.map(i => i.action.label));
eq('เป็น postback', m.quickReply.items[0].action.type, 'postback');
post([pb('U1', 'cmd=inv&t=BDC')]);
ok('กดปุ่มแล้วได้รายงานของรายนั้น', /บีดีซี/.test(lastMsgs()[0].altText), lastText());
post([pb('U3', 'cmd=inv&t=NKN')]);
ok('★ แอดมิน BDC ปลอม data ขอดู NKN → ปฏิเสธ (ตรวจสิทธิ์ใหม่ ไม่เชื่อ data)',
  /ไม่พบตัวแทน "NKN"/.test(lastText()), lastText());
post([pb('U1', 'cmd=zzz&t=BDC')]);
eq('postback ที่ไม่ใช่คำสั่งของเรา → ไม่ตอบ', replies().length, 0);
post([msg('U1', 'ของคงเหลือ นครนายก')]);
ok('พิมพ์ชื่อไทยก็ได้', /นครนายก/.test(lastMsgs()[0].altText), lastText());
post([msg('U1', 'ของคงเหลือ ไม่มีจริง')]);
ok('ไม่พบ → บอกรายการที่ดูแลอยู่', /ไม่พบตัวแทน/.test(lastText()) && /BDC/.test(lastText()), lastText());

console.log('\n-- ★★ กติกา "ใครดูแลใคร" ต้องตรงกับ backend/57_user_tenants.gs --');
const ids = uid => ctx.botManagedTenantIds_(ctx.botAdminUser_(uid)).slice().sort();
eq('ตารางว่าง + ฝั่งบริษัท = เห็นทุกราย (ไม่ใช่ไม่เห็นอะไรเลย)', ids('U2'), ['BDC', 'NKN', 'TNKI']);
eq('super_admin เห็นทุกราย', ids('U1'), ['BDC', 'NKN', 'TNKI']);
eq('สังกัดตัวแทน = รายเดียวของตัวเอง', ids('U3'), ['BDC']);
files[PROD].admin_user_tenants.__rows.push({ record_id: 1, admin_user_id: '2', tenant_id: 'BDC' });
eq('★ มีแถวระบุไว้ = เห็นเฉพาะรายนั้น', ids('U2'), ['BDC']);
files[PROD].admin_user_tenants.__rows.push({ record_id: 2, admin_user_id: '3', tenant_id: 'NKN' });
eq('★ ใส่แถวให้แอดมินตัวแทน = ยังข้ามไปรายอื่นไม่ได้', ids('U3'), ['BDC']);
files[PROD].admin_user_tenants.__rows.push({ record_id: 3, admin_user_id: '1', tenant_id: 'BDC' });
eq('★ super_admin ยังเห็นทุกรายแม้มีแถวระบุ', ids('U1'), ['BDC', 'NKN', 'TNKI']);
files[PROD].admin_user_tenants.__rows.push({ record_id: 4, admin_user_id: '2', tenant_id: 'OLD' });
eq('ตัวแทนที่ปิดใช้งานหลุดออกเอง', ids('U2'), ['BDC']);
const keep = files[PROD].admin_user_tenants;
delete files[PROD].admin_user_tenants;
eq('★ ยังไม่มีแท็บนี้ในชีต (ยังไม่ได้ deploy backend ใหม่) = เห็นทุกราย ไม่ใช่พังทั้งคำสั่ง', ids('U2'), ['BDC', 'NKN', 'TNKI']);
files[PROD].admin_user_tenants = keep;
files[PROD].admin_user_tenants.__rows.length = 0;

console.log('\n-- แชทกลุ่ม --');
post([msg('U7', 'ยอดขายวันนี้', { type: 'group', groupId: 'G1', userId: 'U7' })]);
eq('★ ในกลุ่ม ไม่มี "/" นำหน้า = ไม่ใช่การเรียกบอท ไม่ตอบ ไม่ log', replies().length, 0);
post([msg('U7', '/ยอดขายวันนี้', { type: 'group', groupId: 'G1', userId: 'U7' })]);
ok('ในกลุ่ม มี "/" = ตอบ', /ยอดขายวันนี้/.test(lastText()), lastText());

console.log('\n-- คำสั่ง id / /id (25 พ.ย. 2026) --');
const flexOf = () => lastMsgs().find(m => m.type === 'flex');
const flexTexts = f => JSON.stringify(f.contents);
for (const w of ['id', 'Id', 'ID', 'iD', '/id', '/ID', '  id  ']) {
  post([msg('U7', w)]);
  const m = lastMsgs();
  ok('แชทเดี่ยวพิมพ์ "' + w.trim() + '" → การ์ด Flex + ข้อความล้วนที่มีแค่ User ID', m.length === 2 && m[0].type === 'flex' && m[1].type === 'text' && m[1].text === 'U7', m);
}
post([msg('U7', 'id')]);
ok('การ์ด User ID: หัวเขียน LINE User ID, มี ID, มีชื่อ LINE จากโปรไฟล์, altText อ่านได้',
  /LINE User ID/.test(flexTexts(flexOf())) && /"text":"U7"/.test(flexTexts(flexOf())) && /ชื่อจาก LINE/.test(flexTexts(flexOf())) && flexOf().altText === 'LINE User ID: U7', flexOf());
ok('การ์ดเป็น bubble ที่ LINE รับได้ (มี header/body และไม่ใช้ action ที่ไม่ได้ทดสอบ)', flexOf().contents.type === 'bubble' && !!flexOf().contents.header && !!flexOf().contents.body && !/clipboard/.test(flexTexts(flexOf())), flexOf());
ok('คำว่า id ไม่ถูกลากไปตอบเป็นคำสั่งอื่น / ไม่ใช่ "ยังไม่เข้าใจคำถาม"', !/ยังไม่เข้าใจ/.test(JSON.stringify(lastMsgs())), lastMsgs());

post([msg('U9x', 'id', { type: 'user', userId: 'U9x' })]);
ok('★ ผู้ใช้ที่ยังไม่ได้รับอนุมัติ/ไม่เคยลงทะเบียน ก็ขอ ID ได้ (ต้องใช้ ID นี้ไปให้แอดมินผูกบัญชี)', lastMsgs()[1] && lastMsgs()[1].text === 'U9x', lastMsgs());
eq('  และคำสั่ง id ไม่ลงทะเบียนเขาเข้า liff_users ให้ (ไม่มีผลข้างเคียง)', files[PROD].liff_users.__rows.some(r => r.line_user_id === 'U9x'), false);
post([msg('U8', 'id')]);
ok('  ผู้ใช้ที่รออนุมัติอยู่ (U8) ก็ได้การ์ด ไม่ใช่ข้อความ "รอแอดมินอนุมัติ"', lastMsgs()[0] && lastMsgs()[0].type === 'flex', lastMsgs());

post([msg('U7', '/id', { type: 'group', groupId: 'Cgroup123', userId: 'U7' })]);
ok('กลุ่ม: /id → การ์ด Group ID + ข้อความล้วนที่มีแค่ Group ID',
  lastMsgs().length === 2 && /LINE Group ID/.test(flexTexts(flexOf())) && lastMsgs()[1].text === 'Cgroup123' && !/"text":"U7"/.test(flexTexts(flexOf())), lastMsgs());
ok('  การ์ดกลุ่มเป็นคนละสี/คนละหัวกับการ์ดส่วนตัว (แยกด้วยตาได้)', flexOf().contents.header.backgroundColor !== (post([msg('U7', 'id')]), flexOf().contents.header.backgroundColor), 'same color');
post([msg('U7', '/ID', { type: 'group', groupId: 'Cgroup123', userId: 'U7' })]);
ok('  /ID ตัวพิมพ์ใหญ่ในกลุ่มก็ได้', lastMsgs()[1] && lastMsgs()[1].text === 'Cgroup123', lastMsgs());
post([msg('U7', 'id', { type: 'group', groupId: 'Cgroup123', userId: 'U7' })]);
eq('★ ในกลุ่มพิมพ์ id เฉยๆ (ไม่มี /) ยังเงียบเหมือนเดิม — กติกา "กลุ่มต้องมี /" ไม่ถูกเจาะ', replies().length, 0);
post([msg('U7', '/id', { type: 'group', groupId: 'Cgroup123' })]);
ok('  LINE ไม่ส่ง userId ของคนพิมพ์มาในกลุ่ม → ยังตอบ Group ID ได้', lastMsgs()[1] && lastMsgs()[1].text === 'Cgroup123', lastMsgs());
post([msg('U7', '/id', { type: 'room', roomId: 'Rroom9', userId: 'U7' })]);
ok('ห้องแชท (room) → การ์ด Room ID', /LINE Room ID/.test(flexTexts(flexOf())) && lastMsgs()[1].text === 'Rroom9', lastMsgs());
post([msg('U7', '/id', { type: 'group', userId: 'U7' })]);
ok('ไม่มี groupId มาเลย → ข้อความบอกตรงๆ ไม่ส่งการ์ดว่าง', lastMsgs().length === 1 && lastMsgs()[0].type === 'text' && /ไม่ได้ส่งไอดี/.test(lastMsgs()[0].text), lastMsgs());
const idLog = chatlog()[chatlog().length - 1];
ok('chatlog เก็บ altText ของการ์ด ไม่ใช่ JSON ทั้งก้อน', /^\[flex\]/.test(String(idLog.response_message)) || /Group ID|ไม่ได้ส่งไอดี/.test(String(idLog.response_message)), idLog);
post([msg('U7', 'identity')]);
ok('คำที่ขึ้นต้นด้วย id แต่ไม่ใช่ id เปล่าๆ ไม่เข้าคำสั่งนี้', !(lastMsgs()[0] && lastMsgs()[0].type === 'flex' && /LINE User ID/.test(flexTexts(lastMsgs()[0]))), lastMsgs());
post([msg('U7', 'help')]);
ok('ช่วยเหลือ มีบรรทัดอธิบายคำสั่ง id', /id — แสดง LINE User ID/.test(lastText()) && /\/id/.test(lastText()), lastText());

console.log('\n-- LINE ส่งซ้ำ --');
const dup = msg('U7', 'ยอดขายวันนี้');
post([dup]);
eq('ครั้งแรกตอบ', replies().length, 1);
post([dup]);
eq('★ webhookEventId เดิม → ไม่ตอบซ้ำ', replies().length, 0);

console.log('\n-- doPost ต้องตอบ 200 เสมอ --');
let out = post([]);
ok('ปุ่ม Verify ในคอนโซล (events ว่าง)', out && JSON.parse(out.__body).ok === true, out);
out = ctx.doPost({ postData: { contents: '{ไม่ใช่ json' } });
ok('body พัง → ยังตอบ 200 (ไม่งั้น LINE retry วนไม่จบ)', out && JSON.parse(out.__body).ok === true, out);
out = post([{ type: 'message', webhookEventId: 'evX', replyToken: 'rtX', source: { type: 'user', userId: 'U7' }, message: { type: 'sticker' } }]);
eq('สติกเกอร์ → ไม่ตอบ', replies().length, 0);

console.log('\n-- chatlog --');
post([msg('U7', 'ยอดขายวันนี้')]);
const last = chatlog()[chatlog().length - 1];
eq('เก็บข้อความผู้ใช้ตามที่พิมพ์มา', last.user_message, 'ยอดขายวันนี้');
ok('เก็บคำตอบเป็นข้อความ', /ยอดขายวันนี้/.test(String(last.response_message)), last);
post([msg('U3', 'ของคงเหลือ')]);
const flexLog = chatlog()[chatlog().length - 1];
ok('★ คำตอบที่เป็น Flex เก็บ altText ไม่ใช่ JSON ทั้งก้อน',
  /^\[flex\] ของคงเหลือ/.test(String(flexLog.response_message)), flexLog.response_message);

console.log('\n-- ช่วยเหลือ --');
post([msg('U7', 'ช่วยเหลือ')]);
ok('★ มีคำสั่งใหม่อยู่ในรายการ', /ของคงเหลือ/.test(lastText()), lastText());
ok('ยังมีคำสั่งเดิมครบ', /สต็อก/.test(lastText()) && /ยอดค้างชำระ/.test(lastText()) && /สถานะบิล/.test(lastText()), lastText());
post([msg('U7', 'สวัสดีครับ')]);
ok('ข้อความที่ไม่ใช่คำสั่ง → บอกวิธีดูคำสั่ง', /ยังไม่เข้าใจ/.test(lastText()), lastText());

console.log('\n-- รูปแบบตัวเลข --');
eq('จำนวนเต็ม', ctx.botNum_(13), '13');
eq('ครึ่งลังเขียน .5', ctx.botNum_(13.5), '13.5');
eq('เศษสองตำแหน่ง', ctx.botNum_(13.25), '13.25');
eq('หลักพันมีคอมมา', ctx.botNum_(12840.5), '12,840.5');
eq('ติดลบ', ctx.botNum_(-4.5), '-4.5');
eq('ไม่ใช่ตัวเลข = 0', [ctx.botNum_(null), ctx.botNum_('x')], ['0', '0']);

console.log('\n-- ผู้ติดตามที่ตกหล่น (backfill) --');
resetData();
ctx.runBackfillMissingFollowers();
ok('★ เพิ่มแถวให้คนที่ยังไม่มี (U9) และไม่ทับคนที่มีอยู่แล้ว (U7)',
  files[PROD].liff_users.__rows.filter(r => r.line_user_id === 'U9').length === 1 &&
  files[PROD].liff_users.__rows.filter(r => r.line_user_id === 'U7').length === 1,
  files[PROD].liff_users.__rows.map(r => r.line_user_id));
eq('แถวใหม่รออนุมัติ ไม่ใช่ใช้งานได้ทันที',
  files[PROD].liff_users.__rows.find(r => r.line_user_id === 'U9').status, 'No');
eq('และเติมให้ไฟล์ UAT ด้วย (สำเนาสำรองตัวตน)',
  files[UAT].liff_users.__rows.filter(r => r.line_user_id === 'U9').length, 1);

console.log('\n-- ปุ่มพิมพ์รายงานท้ายการ์ด --');
post([msg('U3', 'ของคงเหลือ')]);
m = lastMsgs()[0];
const btn = m.contents.footer.contents.filter(c => c.type === 'button')[0];
ok('★ การ์ดมีปุ่มพิมพ์รายงาน', !!btn, m.contents.footer.contents.map(c => c.type));
eq('ป้ายปุ่มไม่เกิน 20 ตัวอักษร (เพดานของ LINE)', btn.action.label.length <= 20, true);
eq('เป็นลิงก์เปิดหน้าเว็บ', btn.action.type, 'uri');
ok('ลิงก์ชี้ที่ web app ของบอทเอง พร้อม token', /^https:\/\/script\.google\.com\/macros\/s\/DEPLOY\/exec\?r=[0-9a-f]{32}&/.test(btn.action.uri), btn.action.uri);
ok('★ บอกให้ LINE เปิดด้วยเบราว์เซอร์จริง (ในเบราว์เซอร์ของ LINE สั่งพิมพ์ไม่ได้)',
  /openExternalBrowser=1/.test(btn.action.uri), btn.action.uri);
const token = btn.action.uri.match(/r=([0-9a-f]+)/)[1];
ok('token ถูกเก็บไว้พร้อมรหัสตัวแทน', JSON.parse(CACHE['botrpt_' + token]).t === 'BDC', CACHE['botrpt_' + token]);

console.log('\n-- หน้ารายงาน (doGet) --');
let page = ctx.doGet({ parameter: {} });
ok('ไม่มี token → บอกว่าต้องขอลิงก์จากบอท', /ต้องขอลิงก์จากบอท/.test(page.__html), page.__html.substring(0, 200));
page = ctx.doGet({ parameter: { r: 'ไม่มีจริง' } });
ok('★ token หมดอายุ/ไม่รู้จัก → บอกวิธีขอใหม่ ไม่ใช่หน้าพัง', /ลิงก์หมดอายุ/.test(page.__html), page.__html.substring(0, 200));
page = ctx.doGet({ parameter: { r: token } });
const html = page.__html;
ok('หัวรายงาน + ชื่อตัวแทน', /รายงานของคงเหลือ/.test(html) && /บีดีซี ตะวันออก/.test(html), html.substring(0, 300));
ok('★ มีชื่อสินค้าด้วย (การ์ดในแชตมีแต่รหัส)', /น้ำยาถูพื้น 900ml/.test(html), 'no name');
ok('มีคอลัมน์หน่วย', /หน่วย/.test(html), 'no unit col');
ok('★ โหลดตัวพิมพ์กลางตัวเดียวกับแอปแอดมิน ไม่เขียนตัวพิมพ์ใหม่',
  /ranger-topsales-admin\.pages\.dev\/doc-print\.js\?v=/.test(html), 'no doc-print');
ok('มีตารางธรรมดาไว้เป็นทางสำรองถ้าโหลดสคริปต์ไม่ได้', /<table>/.test(html) && /display:table-header-group/.test(html), 'no fallback');
ok('★ ชื่อสินค้าที่มี </script> ต้องไม่ปิด block ก่อนเวลา',
  html.indexOf('</script><script>alert') === -1 && /\\u003c\/script/.test(html), 'escape');
ok('ตารางสำรองก็ escape ด้วย', /&lt;\/script&gt;/.test(html), 'fallback escape');

/* ดูหน้าตาเอกสารจริงในเบราว์เซอร์: DUMP_REPORT=<path> node .dev/test-bot-line.js
   (หน้ารายงานโหลด doc-print.js จากเว็บแอดมินฝั่ง prod ตัวจริง — ตรวจการแบ่งหน้า A4 ได้เลย) */
if (process.env.DUMP_REPORT) {
  require('fs').writeFileSync(process.env.DUMP_REPORT, html, 'utf8');
  console.log('      เขียนหน้ารายงานไว้ที่ ' + process.env.DUMP_REPORT);
}

const spec = ctx.botReportSpec_(ctx.botInventorySnapshot_('TNKI', 0));
eq('★ รายงานเอาทุกแถว ไม่ใช่ 15 แถวแบบในการ์ด', spec.rows.length, ctx.botInventorySnapshot_('TNKI', 0).products);
eq('หกคอลัมน์ → พิมพ์แนวตั้ง (ตัวพิมพ์กลางสลับแนวนอนเองที่ 9 คอลัมน์)', spec.landscape, false);
eq('★ รายงานแยกคอลัมน์ จอง/ขายได้ ออกมาทุกแถว (ชุดเดียวกับหน้าคลังสินค้าในแอป)',
  spec.columns.map(c => c.label), ['รหัสสินค้า', 'ชื่อสินค้า', 'คลัง', 'จอง', 'ขายได้', 'บนรถ', 'รวม', 'หน่วย']);
ok('★ รายงานที่พิมพ์ใช้ชื่อเต็ม ไม่ตัด 20 ตัวเหมือนในแชต',
  spec.rows.some(r => r.name.length > 20), spec.rows.map(r => r.name));
eq('แถวที่ไม่มีใครจองเขียนขีด ไม่ใช่ 0 (ตาไม่ต้องแยกว่าจอง 0 กับไม่มีจอง)',
  spec.rows.filter(r => r.res === '-').length > 0, true);
eq('ยอดรวมห้าบรรทัด', spec.totals.map(t => t[0]),
  ['รวมในคลัง (ลัง)', 'จองให้บิลที่รอจัดส่ง (ลัง)', 'รวมบนรถ (ลัง)',
   'รวมทั้งหมด — ของคงเหลือจริง (ลัง)', 'ขายได้จริง หลังหักที่จองไว้ (ลัง)']);
eq('★ บรรทัดใหญ่สุดท้ายคือ "ขายได้จริง" ไม่ใช่ของคงเหลือ', spec.totals[4][2], 'grand');
eq('ของคงเหลือจริงตรงกับที่การ์ดบอก', spec.totals[3][1], '15');
eq('★ ขายได้จริง = คงเหลือ − จอง (15 − 1 = 14)', spec.totals[4][1], '14');
ok('ดอกจันนำหน้ารหัสของแถวที่ยังไม่ยืนยันขนาดบรรจุ และหน่วยเป็นชิ้น',
  spec.rows.some(r => r.code === '*10999' && r.unit === 'ชิ้น'), spec.rows);
ok('เชิงอรรถอธิบายคอลัมน์คลัง/บนรถ', /คลัง = ของในคลัง/.test(spec.note), spec.note);
eq('ชื่อไฟล์ส่งออกมีรหัสตัวแทนกับวันที่', spec.filename, 'inventory-TNKI-2026-10-21');

console.log(failed ? '\n' + failed + ' เทสต์ไม่ผ่าน' : '\nผ่านทั้งหมด');
process.exit(failed ? 1 : 0);
