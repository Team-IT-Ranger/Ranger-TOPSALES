/**
 * ===================== SHEET ACCESS LAYER =====================
 * สถาปัตยกรรมข้อมูล:
 *   Central Sheet (1 ไฟล์)   — liff_users, admin_users, tenants, products, product_groups,
 *                              customers, customer_groups, discount_rules, roles, role_permissions,
 *                              doc_number_series, doc_number_counters, provinces, districts, subdistricts
 *   Tenant Sheet (1 ไฟล์/ตัวแทน) — sales_orders, order_items, order_discounts, van_stock,
 *                              stock_movements, stock_counts, visits, visit_notes, competitor_logs
 * เหตุผล: สินค้า/ราคา/โปรโมชั่น/ลูกค้า บริษัทเจ้าของสินค้าคุมจากศูนย์กลาง
 *         ส่วนข้อมูลธุรกรรมรายวันแยกไฟล์ต่อตัวแทน กันข้อมูลปนกันระหว่างตัวแทน
 */

/* ═══════════ ชั้นอ่านข้อมูล: ทำไมต้องมีแคช (วัดจริง 2026-09-24) ═══════════
 * ค่าคงที่ต่อ 1 คำขอของ Apps Script Web App ≈ 1.6 วินาที (แค่ routing ยังไม่แตะชีต)
 * เปิด Spreadsheet 1 ไฟล์ (+อ่าน 1 ชีต) ≈ +1.5 วินาที · เปิดแอปครั้งหนึ่งเคยใช้ ~32 วินาที
 * มาตรการ:
 *   1) _objMemo — ภายในคำขอเดียวกัน อ่านชีตเดิมซ้ำไม่ต้องอ่านใหม่ (หน้าชุดราคาเคยอ่านซ้ำ 3 รอบ)
 *   2) SHEET_CACHE_TABLES — ตารางแม่ที่เปลี่ยนน้อย แคชข้ามคำขอด้วย CacheService (TTL 5 นาที)
 *      ล้างอัตโนมัติทุกครั้งที่เขียนผ่าน centralAppend/centralUpdate/centralAppendMany/deleteRowsWhere
 *      ที่เขียนชีตแบบดิบ (getRange().setValue) ต้องเรียก centralInvalidate('<ชีต>') เองเสมอ
 *   3) ห้ามแคช: ตารางเอกสาร/ธุรกรรม, ตัวนับเลขที่เอกสาร, liff_users, admin_users (ความถูกต้องสำคัญกว่าความเร็ว)
 */
var SHEET_CACHE_TTL = 300;
var SHEET_CACHE_TABLES = {
  products: 1, product_units: 1, product_groups: 1, customers: 1, customer_groups: 1,
  tenants: 1, roles: 1, role_permissions: 1, company_profile: 1,
  provinces: 1, districts: 1,   // ข้อมูลอ้างอิง เปลี่ยนแทบไม่เคย · districts ~930 แถว เดิมอ่านชีตใหม่ทุกคำขอ (เขียนผ่าน importAddressRefs ซึ่งล้างแคชอยู่แล้ว)
  price_lists: 1, price_list_items: 1, price_list_bill_promos: 1,
  price_list_rules: 1, price_list_rule_conditions: 1, package_tenants: 1,
  free_goods_sets: 1, free_goods_items: 1, customer_lists: 1, customer_list_members: 1, customer_ship_tos: 1, help_articles: 1,
  // price_list_change_log ไม่แคช — เป็นตารางประวัติ ต้องเห็นของใหม่ทันที
  distribution_channels: 1, payment_types: 1, discount_rules: 1,
  vendors: 1, warehouses: 1, approval_flows: 1, approval_flow_steps: 1, gl_accounts: 1,
  blitz_campaigns: 1, blitz_teams: 1, blitz_members: 1, blitz_chart: 1, blitz_dash: 1, home_summary: 1,   // BLITZ RANGER (62_blitz.gs) — อ่านทุกครั้งที่คิดราคา/เปิดแอป · เขียนผ่าน centralAppend/Update ล้างแคชเอง
  staff_approvers: 1   // รายชื่อผู้อนุมัติเพิ่ม (61_staff_approval.gs) — เปลี่ยนน้อย อ่านทุกคำขอของผู้อนุมัติ · เขียนผ่าน centralAppendMany/deleteRowsWhere ล้างแคชเอง
};
var _objMemo = {};

// วันที่จาก Sheets เป็น object Date — แปลงเป็นสตริงมาตรฐานของระบบก่อนเข้าแคช
// เพื่อให้แถวที่มาจากแคชกับที่อ่านสดมีหน้าตาเหมือนกันเป๊ะ (ไม่งั้นการเรียงวันที่จะเพี้ยนเมื่อปนกัน)
function _normalizeRowDates(rows) {
  return rows.map(function(r) {
    var o = {};
    for (var k in r) o[k] = (r[k] instanceof Date) ? safeDateStr(r[k]) : r[k];
    return o;
  });
}
function _sheetCacheKey(name) { return 'sheet_' + name + '_v1'; }

/* ═══════════ แคชก้อนใหญ่: บีบอัด gzip + แบ่งเป็นชิ้น (3 ต.ค. 2026 — เจ้าของระบบ: "เปิดหน้าข้อมูลช้ามาก") ═══════════
 * CacheService เก็บได้ ≤ 100 KB ต่อค่า — เดิมตารางที่ JSON เกิน 90 KB "ไม่ถูกแคชเลย" ซึ่งคือตารางที่ใหญ่ที่สุดพอดี
 * (ลูกค้า 2,039 ร้าน ≈ 1.7 MB · ชุดราคาหลายงวด) ทุกหน้าที่แตะตารางพวกนี้จึงอ่านชีตสดทุกครั้ง 4-8 วินาที
 * ตอนนี้: JSON → gzip (ซ้ำเยอะ บีบเหลือ ~10%) → base64 → ชิ้นละ ≤ 90,000 ตัวอักษร เก็บ N+1 คีย์ (`key#n` บอกจำนวนชิ้น)
 *   อ่านด้วย getAll ครั้งเดียว · ชิ้นใดหายไป (หมดอายุไม่พร้อมกัน) = ถือว่าไม่มีแคช อ่านชีตสดแทน ไม่เคยได้ข้อมูลครึ่งๆ กลางๆ
 *   ก้อนเล็ก (< 90 KB) ยังเก็บแบบเดิมคีย์เดียว ไม่บีบ — ไม่เสียเวลาบีบของที่ไม่จำเป็น */
var CACHE_CHUNK_CHARS = 90000;
function _cacheBigPut(key, json, ttl) {
  var cache = CacheService.getScriptCache();
  if (json.length < CACHE_CHUNK_CHARS) { cache.put(key, json, ttl); return; }
  var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(json, 'application/json')).getBytes());
  var n = Math.ceil(b64.length / CACHE_CHUNK_CHARS), all = {};
  for (var i = 0; i < n; i++) all[key + '#' + i] = b64.substring(i * CACHE_CHUNK_CHARS, (i + 1) * CACHE_CHUNK_CHARS);
  all[key + '#n'] = String(n);
  cache.putAll(all, ttl);
}
function _cacheBigGet(key) {
  var cache = CacheService.getScriptCache();
  var raw = cache.get(key);
  if (raw) return raw;
  var n = parseInt(cache.get(key + '#n'), 10) || 0;
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(key + '#' + i);
  var got = cache.getAll(keys), parts = [];
  for (var j = 0; j < n; j++) { var p = got[key + '#' + j]; if (!p) return null; parts.push(p); }
  return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(parts.join('')), 'application/x-gzip')).getDataAsString();
}
function _cacheBigRemove(key) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(key + '#n'), 10) || 0;
  var keys = [key, key + '#n'];
  for (var i = 0; i < n; i++) keys.push(key + '#' + i);
  cache.removeAll(keys);
}

// ตารางที่แอปมือถือ (getBootstrap) เอาไปทำแคตตาล็อก — เปลี่ยนเมื่อไหร่ ต้องให้แคช bootstrap ของทุกคนหมดอายุ (ดู 03_cache.gs)
var CATALOG_TABLES = { products: 1, product_units: 1, customers: 1, discount_rules: 1, customer_ship_tos: 1 };   // customer_ship_tos: ที่อยู่ส่ง/สาขาอยู่ใน bootstrap มือถือ (65_ship_split.gs) — ลงทะเบียนสาขาใหม่แล้วเซลส์ต้องเห็นทันที ไม่ใช่รอแคช 10 นาที
function centralInvalidate(name) {
  delete _objMemo[name];
  if (SHEET_CACHE_TABLES[name]) { try { _cacheBigRemove(_sheetCacheKey(name)); } catch (e) {} }
  if (CATALOG_TABLES[name] && typeof bumpCatalogVersion === 'function') bumpCatalogVersion();
}

// เก็บ Spreadsheet ที่เปิดแล้วไว้ในการทำงานครั้งนี้ กันเปิดซ้ำ (openById มีต้นทุน)
var _ssCache = {};
function _openSpreadsheet(fileId) {
  if (!fileId) throw new Error('ไม่ได้ระบุ Spreadsheet File ID');
  if (!_ssCache[fileId]) _ssCache[fileId] = SpreadsheetApp.openById(fileId);
  return _ssCache[fileId];
}

function _getSheetByFileId(fileId, sheetName) {
  if (!sheetName) throw new Error('ไม่ระบุชื่อ sheet');
  var ss = _openSpreadsheet(fileId);
  var sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error('ไม่พบ Sheet: ' + sheetName + ' (fileId: ' + fileId + ')');
  return sh;
}

// ── CENTRAL ──
function centralFileId() {
  var id = getConfig().CENTRAL_SHEET_FILEID;
  if (!id) throw new Error('ยังไม่ได้ตั้งค่า CENTRAL_SHEET_FILEID ใน Script Properties');
  return id;
}
/**
 * ★ ชีตกลางที่ "เพิ่งเพิ่มในโค้ด" จะยังไม่มีอยู่จริงจนกว่าจะมีคนล็อกอิน (ensureSchemaCurrent ทำงานตอนออก session)
 *   ช่วงหลัง deploy จึงมีหน้าต่างที่ action ใหม่ล้มด้วย "ไม่พบ Sheet: …" ทั้งที่โค้ดถูกต้องทุกอย่าง
 *   เจอมาแล้วสามรอบ (order_status_log · package_tenants · free_goods_sets) — แก้ที่นี่ทีเดียวจบ
 *   แทนการไล่ใส่ ensureSchemaCurrent() ในทุก action ใหม่ ซึ่งจะลืมแน่นอนในครั้งที่สี่
 *
 *   เติมเฉพาะชื่อที่อยู่ใน CENTRAL_SHEETS จริง (พิมพ์ชื่อชีตผิดต้องยังล้มให้เห็น) และลองครั้งเดียวต่อ
 *   execution ต่อชื่อ — ไม่งั้นชื่อที่ผิดจริงจะวน setupCentralSheet ทุกครั้งที่ถูกเรียก
 */
var _schemaTopUpTried = {};
function centralSheet(name) {
  try {
    return _getSheetByFileId(centralFileId(), name);
  } catch (e) {
    if (_schemaTopUpTried[name] || typeof CENTRAL_SHEETS === 'undefined' || !CENTRAL_SHEETS[name]) throw e;
    _schemaTopUpTried[name] = true;
    if (typeof ensureSchemaCurrent === 'function') ensureSchemaCurrent(true);
    return _getSheetByFileId(centralFileId(), name);
  }
}
function centralObjects(name) {
  if (_objMemo[name]) return _objMemo[name];
  if (SHEET_CACHE_TABLES[name]) {
    try {
      var raw = _cacheBigGet(_sheetCacheKey(name));
      if (raw) { _objMemo[name] = JSON.parse(raw); return _objMemo[name]; }
    } catch (e) { /* แคชมีปัญหา → อ่านชีตตามปกติ */ }
  }
  var rows = sheetObjectsOf(centralSheet(name));
  if (SHEET_CACHE_TABLES[name]) {
    rows = _normalizeRowDates(rows);
    try {
      _cacheBigPut(_sheetCacheKey(name), JSON.stringify(rows), SHEET_CACHE_TTL);
    } catch (e) { /* แคชล่ม/เกินโควตา — ไม่เป็นไร อ่านชีตสดต่อ */ }
  }
  _objMemo[name] = rows;
  return rows;
}
/* ★★ เติมคอลัมน์ที่ขาดให้ชีตกลาง — **ต้องเรียกก่อนเขียนค่าลงคอลัมน์ที่เพิ่งเพิ่มใน CENTRAL_SHEETS**
   เพราะ `appendRowToSheet` เขียนตามชื่อหัวคอลัมน์ที่มีอยู่จริง ไม่มีคอลัมน์ = **ค่าถูกทิ้งเงียบๆ**
   (เจอจริง 23 ต.ค. 2026: `warehouses.purpose` ยังไม่มีในชีต ตัวหาคลังรับคืนจึงหาไม่เจอทุกครั้ง
    แล้วสร้างคลังใหม่ซ้ำทุกครั้งที่เปิดฟอร์ม จนรายการคลังยาวเป็นสิบบรรทัด)
   ★ `setupSheets()` ทำให้อยู่แล้วแต่ต้องรันเอง — ตัวนี้ไว้ให้โค้ดเรียกเองตอนจะใช้จริง
   ★ ตรวจครั้งเดียวต่อ execution ก็พอ (อ่านแถวหัวตารางชีตเดียว) */
var _centralColsChecked = {};
function centralEnsureColumns(name) {
  if (_centralColsChecked[name]) return;
  _centralColsChecked[name] = true;
  var want = (typeof CENTRAL_SHEETS !== 'undefined') ? CENTRAL_SHEETS[name] : null;
  if (!want) return;
  /* ★ อ่านหัวตารางไม่ได้ = ไม่ต้องทำอะไร ห้ามทำให้ทางเขียนข้อมูลล้มตาม — ตัวนี้เป็นตัวช่วย
     ไม่ใช่เงื่อนไขของงาน (และชีตจำลองในชุดทดสอบก็ไม่มี getLastColumn) */
  try {
    var sh = centralSheet(name);
    var lastCol = sh.getLastColumn();
    var have = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    var missing = want.filter(function(h) { return have.indexOf(h) === -1; });
    if (!missing.length) return;
    sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing])
      .setFontWeight('bold').setBackground('#1741C6').setFontColor('#ffffff');
    centralInvalidate(name);
  } catch (e) {}
}

function centralAppend(name, obj) { centralInvalidate(name); return appendRowToSheet(centralSheet(name), obj); }
function centralUpdate(name, recordId, obj) { centralInvalidate(name); return updateRowInSheet(centralSheet(name), recordId, obj); }
/** เขียนแถวโดย **ไม่ล้างแคช** — ใช้กับค่าที่ "ช้าไปไม่เกิน TTL ก็ไม่เป็นไร" และถูกเขียนถี่มาก (เช่น last_sale_at ทุกบิล)
 *  ถ้าล้างแคชทุกครั้ง ตารางลูกค้า 1.7 MB จะถูกอ่านสดใหม่หลังทุกบิล แคชก็ไม่มีความหมาย */
function centralUpdateQuiet(name, recordId, obj) { delete _objMemo[name]; return updateRowInSheet(centralSheet(name), recordId, obj, true); }
function centralNextId(name) { return nextIdOf(centralSheet(name)); }

// ── TENANT ──
// tenantId → sheet_file_id: cache 6 ชม. เพราะแทบไม่เปลี่ยน (เปลี่ยนเฉพาะตอนสร้าง/ย้ายตัวแทน)
function tenantFileId(tenantId) {
  if (!tenantId) throw new Error('ไม่ระบุ tenantId');
  var cache = CacheService.getScriptCache();
  var cacheKey = 'tenant_fileid_' + tenantId;
  var cached = cache.get(cacheKey);
  if (cached) return cached;

  var tenants = centralObjects('tenants');
  for (var i = 0; i < tenants.length; i++) {
    if (String(tenants[i].tenant_id) === String(tenantId)) {
      var fileId = tenants[i].sheet_file_id;
      if (!fileId) throw new Error('ตัวแทน ' + tenantId + ' ยังไม่มี sheet_file_id');
      cache.put(cacheKey, fileId, 21600);
      return fileId;
    }
  }
  throw new Error('ไม่พบตัวแทน (tenant_id): ' + tenantId);
}
function tenantSheet(tenantId, name) { return _getSheetByFileId(tenantFileId(tenantId), name); }
function tenantObjects(tenantId, name) { return sheetObjectsOf(tenantSheet(tenantId, name)); }
function tenantAppend(tenantId, name, obj) { return appendRowToSheet(tenantSheet(tenantId, name), obj); }
function tenantUpdate(tenantId, name, recordId, obj) { return updateRowInSheet(tenantSheet(tenantId, name), recordId, obj); }
function tenantNextId(tenantId, name) { return nextIdOf(tenantSheet(tenantId, name)); }
/**
 * อ่าน tab ที่ "อาจจะยังไม่มี" ในไฟล์ของตัวแทนที่สร้างไว้ก่อนสคีมาเปลี่ยน — ไม่มี = คืน []
 * ใช้กับตารางที่เพิ่มเข้ามาทีหลังเท่านั้น (เช่น order_status_log) ตารางหลักยังต้องพังดังๆ ถ้าหาย
 * เพราะนั่นแปลว่าไฟล์ผิดอันหรือเสียหาย ไม่ใช่แค่ยังไม่ได้ migrate
 */
function tenantObjectsIfExists(tenantId, name) {
  var ss = _openSpreadsheet(tenantFileId(tenantId));
  var sh = ss.getSheetByName(name);
  return sh ? sheetObjectsOf(sh) : [];
}
/* ═══════════ อ่าน "เฉพาะแถวที่ต้องการ" แทนการลากทั้งแท็บมา (15 ต.ค. 2026) ═══════════
 * เดิมการหาบิลใบเดียวทำด้วย `tenantObjects(tenantId,'sales_orders').forEach(...)` คือ
 * **อ่านทุกแถวทุกคอลัมน์ของทะเบียนบิลทั้งเล่ม** แล้วไล่หาใบเดียว · ตอนนี้ตัวแทนมีบิลหลักสิบใบจึงยังไม่รู้สึก
 * แต่ต้นทุนโตเป็นเส้นตรงตามแถว × คอลัมน์ (sales_orders มี 40 คอลัมน์) พอขึ้นหลักพันใบ
 * การเปิดบิลหนึ่งใบจะลากทั้งทะเบียนข้ามเน็ตมาทุกครั้ง
 *
 * วิธีใหม่: อ่าน **คอลัมน์เดียวที่ใช้ค้น** ก่อน (แคบมาก) แล้วค่อยอ่านเฉพาะช่วงแถวที่ตรงจริง
 * ★ ค้นจากแถวท้ายขึ้นมาข้างบน — ใบที่คนเปิดดู/แก้ไขคือใบใหม่เกือบทั้งหมด เจอแล้วหยุดทันที
 * ★★ แลกมาด้วยการเรียก getRange หลายครั้งแทนครั้งเดียว ข้อมูลน้อยๆ จึงอาจไม่เร็วขึ้นทันที
 *    (วัดบน UAT ที่มี 9 บิล: พอๆ กัน) — ที่ได้คือ "ไม่ช้าลงเมื่อข้อมูลโต" ซึ่งเป็นเรื่องที่แก้ทีหลังไม่ทัน
 * ★ หัวตารางจำไว้ต่อคำขอ (`_hdrMemo`) เพราะคำขอเดียวมักแตะแท็บเดิมหลายรอบ
 */
var _hdrMemo = {};
function _sheetHeaders(sh, memoKey) {
  if (_hdrMemo[memoKey]) return _hdrMemo[memoKey];
  var lastCol = sh.getLastColumn();
  var hdr = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  _hdrMemo[memoKey] = hdr;
  return hdr;
}
function _rowToObj(hdr, row) {
  var o = {};
  for (var j = 0; j < hdr.length; j++) o[hdr[j]] = row[j];
  return o;
}

/** แถวเดียวจาก record_id — คืน null ถ้าไม่เจอ (หน้าตาเหมือนที่ tenantObjects คืนทุกประการ) */
function tenantRowById(tenantId, tab, recordId) {
  return tenantRowsWhere(tenantId, tab, 'record_id', recordId, true)[0] || null;
}

/**
 * ทุกแถวที่คอลัมน์ `colName` เท่ากับ `value`
 * @param one true = พอเจอแถวแรก (นับจากท้าย) ก็หยุด — ใช้กับคีย์ที่ไม่ซ้ำอย่าง record_id
 */
function tenantRowsWhere(tenantId, tab, colName, value, one) {
  var sh = tenantSheet(tenantId, tab);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var hdr = _sheetHeaders(sh, tenantId + '|' + tab);
  var col = hdr.indexOf(colName);
  if (col === -1) return [];
  var keys = sh.getRange(1, col + 1, last, 1).getValues();   // คอลัมน์เดียว (แถวที่ 1 คือหัวตาราง)
  var rows = [];
  for (var i = last - 1; i >= 1; i--) {                      // ท้าย → หน้า
    if (String(keys[i][0]) !== String(value)) continue;
    rows.push(i + 1);
    if (one) break;
  }
  if (!rows.length) return [];
  rows.reverse();                                            // คืนตามลำดับในชีตเหมือน tenantObjects
  var from = rows[0], to = rows[rows.length - 1];
  var block = sh.getRange(from, 1, to - from + 1, hdr.length).getValues();
  var out = [];
  rows.forEach(function(r) {
    var row = block[r - from];
    if (row[0] === '' || row[0] === null) return;            // แถวว่างสนิท (หลักเดียวกับ sheetObjectsOf)
    out.push(_rowToObj(hdr, row));
  });
  return out;
}

/* แบบ tenantRowsWhere แต่หาได้หลายค่าในการอ่านครั้งเดียว (คอลัมน์ค้นหนึ่งรอบ + ช่วงแถวหนึ่งรอบ) */
function tenantRowsWhereIn(tenantId, tab, colName, values) {
  var sh = tenantSheet(tenantId, tab);
  var last = sh.getLastRow();
  if (last < 2 || !values.length) return [];
  var hdr = _sheetHeaders(sh, tenantId + '|' + tab);
  var col = hdr.indexOf(colName);
  if (col === -1) return [];
  var want = {};
  values.forEach(function(v) { want[String(v)] = true; });
  var keys = sh.getRange(1, col + 1, last, 1).getValues();
  var rows = [];
  for (var i = 1; i < last; i++) if (want[String(keys[i][0])]) rows.push(i + 1);
  if (!rows.length) return [];
  var from = rows[0], block = sh.getRange(from, 1, rows[rows.length - 1] - from + 1, hdr.length).getValues();
  return rows.filter(function(r) { return block[r - from][0] !== '' && block[r - from][0] !== null; })
    .map(function(r) { return _rowToObj(hdr, block[r - from]); });
}

/**
 * "ท้ายตาราง n แถวสุดท้าย" — ไว้หาของใหม่ล่าสุด (บิลวันนี้ / บิลล่าสุดของฉัน) โดยไม่ลากทั้งทะเบียนมา
 * ตารางที่ต่อท้ายตามเวลา (sales_orders, order_items) แถวใหม่อยู่ท้ายเสมอ — บิลแก้ในที่เดิม ไม่ย้ายแถว
 * คืน { rows: [object...], complete: true เมื่ออ่านถึงแถวแรกของตารางแล้ว (ไม่มีแถวเก่ากว่านี้อีก) }
 * ★ ผู้เรียกต้องตัดสินเองว่า "พอหรือยัง" แล้วขยาย n ถ้ายัง (ดู _tailUntil) ห้ามถือว่าท้ายตารางครบแล้วโดยไม่เช็ค complete
 */
function tenantTailObjects(tenantId, tab, n) {
  var sh = tenantSheet(tenantId, tab);
  var last = sh.getLastRow();
  if (last < 2) return { rows: [], complete: true };
  var hdr = _sheetHeaders(sh, tenantId + '|' + tab);
  var from = Math.max(2, last - n + 1);
  var block = sh.getRange(from, 1, last - from + 1, hdr.length).getValues();
  var rows = [];
  for (var i = 0; i < block.length; i++) {
    if (block[i][0] === '' || block[i][0] === null) continue;   // แถวว่างสนิท (หลักเดียวกับ sheetObjectsOf)
    rows.push(_rowToObj(hdr, block[i]));
  }
  return { rows: rows, complete: from === 2 };
}
/** อ่านท้ายตารางทีละ n แถว ขยาย ×4 จนกว่า enough(rows) จะจริง หรือถึงหัวตาราง · คืนแถวเรียงตามชีต (เก่า → ใหม่) */
function _tailUntil(tenantId, tab, startN, enough) {
  var n = startN, got;
  for (var guard = 0; guard < 8; guard++) {
    got = tenantTailObjects(tenantId, tab, n);
    if (got.complete || enough(got.rows)) return got.rows;
    n *= 4;
  }
  return tenantObjects(tenantId, tab);   // ขยายหลายรอบแล้วยังไม่พอ → ยอมอ่านทั้งก้อน ดีกว่าตอบไม่ครบ
}

// ===================== GENERIC SHEET <-> OBJECT =====================
function sheetObjectsOf(sh) {
  var data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  var result = [];
  for (var i = 1; i < data.length; i++) {
    // ข้ามแถวว่างสนิท (record_id ว่าง)
    if (data[i][0] === '' || data[i][0] === null) continue;
    var obj = {};
    for (var j = 0; j < headers.length; j++) obj[headers[j]] = data[i][j];
    result.push(obj);
  }
  return result;
}

function appendRowToSheet(sh, obj) {
  try { centralInvalidate(sh.getName()); } catch (e) {}
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var row = headers.map(function(h) { return obj[h] !== undefined ? obj[h] : ''; });
  sh.appendRow(row);
  return sh.getLastRow();
}

// เติมหลายแถวรวดเดียว (setValues ครั้งเดียว) — นำเข้าไฟล์ทีละแถวด้วย appendRow ช้ามากจนใช้ไม่ได้
function appendRowsToSheet(sh, objs) {
  if (!objs.length) return 0;
  try { centralInvalidate(sh.getName()); } catch (e) {}
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var rows = objs.map(function(o) { return headers.map(function(h) { return o[h] !== undefined ? o[h] : ''; }); });
  var start = sh.getLastRow() + 1, need = start + rows.length - 1;
  /* ★ setValues ไม่ขยายตารางให้เองเหมือน appendRow — ชีตที่แถวเต็มพอดีจะ throw "ช่วงเกินขอบตาราง" ต้องเติมแถวก่อน */
  if (typeof sh.getMaxRows === 'function' && sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  sh.getRange(start, 1, rows.length, headers.length).setValues(rows);
  return rows.length;
}
/**
 * เติมหลายแถวลงชีตของตัวแทนรวดเดียว + ออก record_id ต่อเนื่องให้ (อ่านเลขถัดไปครั้งเดียว ไม่ใช่ครั้งละแถว)
 * ★ เดิมบันทึกบิลวน tenantAppend + tenantNextId ต่อบรรทัดสินค้า = ต่อบรรทัดอ่านทั้งตารางหนึ่งรอบ + appendRow หนึ่งครั้ง
 *   ตาราง order_items โตทุกบิล บิลที่มีหลายรายการจึงช้าลงเรื่อยๆ · record_id ที่ใส่มาแล้วไม่ถูกทับ
 */
function tenantAppendMany(tenantId, name, objs) {
  if (!objs || !objs.length) return 0;
  var sh = tenantSheet(tenantId, name);
  var next = nextIdOf(sh);
  objs.forEach(function(o, i) { if (o.record_id === undefined || o.record_id === '') o.record_id = next + i; });
  return appendRowsToSheet(sh, objs);
}
function centralAppendMany(name, objs) { centralInvalidate(name); return appendRowsToSheet(centralSheet(name), objs); }

/* ═══════════ ค่า TRUE/FALSE จาก Google Sheets ═══════════
 * กับดักที่เคยทำให้บั๊กเงียบมาก่อน: เราเขียนข้อความ 'TRUE' ลงชีต แต่ Sheets แปลงเป็น checkbox/boolean ให้เอง
 * อ่านกลับมาจึงได้ boolean true → String(true) === 'true' ไม่ใช่ 'TRUE' → เงื่อนไขแบบ String(x) === 'TRUE' เป็นเท็จเสมอ
 * (ผลที่เคยเกิด: โปรโมชั่นเดิมไม่เคยถูกใช้เลย, รายชื่อตัวแทนว่าง, ล็อกรหัสสินค้าไม่ทำงาน)
 * ใช้ 3 ตัวนี้แทนการเทียบสตริงตรงๆ ทุกที่:
 *   isFlagOn(v)  — จริงชัดเจน (true / 'TRUE' / 'true' / 1 / '1' / 'yes')
 *   isFlagOff(v) — เท็จชัดเจน (false / 'FALSE' / 'false' / 0 / '0' / 'no')
 *   isNotOff(v)  — "ยังไม่ถูกปิด" (ค่าว่าง/ไม่ได้ตั้ง = ถือว่าเปิด) ใช้กับคอลัมน์ที่ของเก่าไม่เคยกรอก
 */
function isFlagOn(v) {
  if (v === true || v === 1) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'y';
}
function isFlagOff(v) {
  if (v === false || v === 0) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  return s === 'false' || s === '0' || s === 'no' || s === 'n';
}
function isNotOff(v) { return !isFlagOff(v); }

// ป้ายตำแหน่งของพนักงานแอปมือถือ — ใช้บันทึกลง log ประวัติ (guide ข้อ 1.6) เท่านั้น ไม่ใช่แหล่งความจริงของสิทธิ์
// (สิทธิ์จริงยังคุมด้วย liff_users.role ตรงๆ ที่จุดใช้งาน) รหัสที่ยังไม่มีป้ายไว้ให้ คืนรหัสดิบกลับไปแทน
var MOBILE_ROLE_LABELS = { van_sales: 'หน่วยรถ (Cash Van)', credit_sales: 'เครดิตเซลส์' };
function _mobileRoleLabel(role) { return MOBILE_ROLE_LABELS[role] || String(role || ''); }

/**
 * แก้บางคอลัมน์ของ "หลายแถวพร้อมกัน" ด้วย setValues คอลัมน์ละครั้ง
 * ทำไมต้องมี: centralUpdate แก้ทีละแถว = 1 การเขียนต่อแถว · จัดกลุ่มลูกค้า 2,000 ร้านจะชน
 * เพดานเวลา 6 นาทีของ Apps Script ไปไกล · ตัวนี้เขียนเท่ากับจำนวน "คอลัมน์ที่เปลี่ยน" เท่านั้น
 * เขียนเฉพาะคอลัมน์เป้าหมาย ไม่เขียนทั้งช่วง เพื่อไม่ให้ค่าอย่างเลขผู้เสียภาษีที่ตั้งรูปแบบเป็นข้อความไว้
 * ถูกชีตแปลงกลับเป็นตัวเลขตอนเขียนทับ
 * @param matchFn  function(obj) -> true ถ้าจะแก้แถวนี้
 * @param setObj   { ชื่อคอลัมน์: ค่าใหม่ } · ค่าใหม่เป็นฟังก์ชันได้ รับ obj เดิมคืนค่าใหม่
 * @return { matched, changed, columns }
 */
/* ★ รหัสบริษัทเจ้าของสินค้า — อยู่ที่นี่เพราะทั้ง 13_tenants / 14_permissions / 38_package_distribution
   ต้องใช้ และชุดเทสต์แต่ละตัวโหลดไฟล์ backend ไม่เท่ากัน (ทุกตัวโหลด 02_helpers เสมอ)
   ความหมายเต็มอยู่ที่ _ensureHouseTenant ใน 13_tenants.gs */
var OWNER_TENANT_ID = 'TNKI';

/* "อยู่ฝั่งบริษัทไหม" — ดูจาก session เท่านั้น ไม่สนว่ากำลังสวมสิทธิ์ตัวแทนรายไหนอยู่
   (ต่างจาก _effectiveTenantId ที่รวมการสวมสิทธิ์ด้วย) ใช้กับกติกาแบบ "เฉพาะบริษัททำได้" */
function _isCompanySide(session) {
  var t = session && session.tenant_id ? String(session.tenant_id) : '';
  return !t || t === OWNER_TENANT_ID;
}

function updateColumnsWhere(sh, matchFn, setObj) {
  var keys = Object.keys(setObj || {});
  if (!keys.length) return { matched: 0, changed: 0, columns: 0 };
  try { centralInvalidate(sh.getName()); } catch (e) {}
  var data = sh.getDataRange().getValues();
  if (data.length < 2) return { matched: 0, changed: 0, columns: 0 };
  var headers = data[0], idx = {};
  keys.forEach(function(k) { idx[k] = headers.indexOf(k); });
  var rows = [];      // แปลงเป็น object ครั้งเดียว ใช้ทั้งตอนเทียบเงื่อนไขและตอนคิดค่าใหม่
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === '' || data[i][0] === null) { rows.push(null); continue; }
    var o = {};
    for (var j = 0; j < headers.length; j++) o[headers[j]] = data[i][j];
    rows.push(o);
  }
  var matched = 0, touched = {};
  for (var r = 0; r < rows.length; r++) {
    if (!rows[r] || !matchFn(rows[r])) continue;
    matched++;
    keys.forEach(function(k) {
      var c = idx[k]; if (c === -1) return;
      var v = typeof setObj[k] === 'function' ? setObj[k](rows[r]) : setObj[k];
      if (v === undefined) return;                       // undefined = ไม่แตะคอลัมน์นี้ของแถวนี้
      if (String(data[r + 1][c]) === String(v)) return;  // ค่าเดิมอยู่แล้ว ไม่ต้องนับว่าเปลี่ยน
      data[r + 1][c] = v; touched[k] = true;
    });
  }
  var cols = Object.keys(touched), changed = 0;
  cols.forEach(function(k) {
    var c = idx[k];
    var col = [];
    for (var i = 1; i < data.length; i++) col.push([data[i][c]]);
    sh.getRange(2, c + 1, col.length, 1).setValues(col);
    changed++;
  });
  return { matched: matched, changed: changed, columns: cols };
}

// ลบทุกแถวที่คอลัมน์ colName = value (ลบจากล่างขึ้นบน ไม่ให้เลขแถวเลื่อน)
function deleteRowsWhere(sh, colName, value) {
  try { centralInvalidate(sh.getName()); } catch (e) {}
  var data = sh.getDataRange().getValues();
  var col = data[0].indexOf(colName); if (col === -1) return 0;
  var n = 0;
  for (var i = data.length - 1; i >= 1; i--) if (String(data[i][col]) === String(value)) { sh.deleteRow(i + 1); n++; }
  return n;
}

// อัปเดตบางฟิลด์ของแถวที่ record_id ตรงกับที่ระบุ (partial update ตาม key ที่ส่งมาใน obj)
function updateRowInSheet(sh, recordId, obj, quiet) {
  if (!quiet) { try { centralInvalidate(sh.getName()); } catch (e) {} }
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var idCol = headers.indexOf('record_id');
  if (idCol === -1) throw new Error('Sheet ' + sh.getName() + ' ไม่มีคอลัมน์ record_id');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === String(recordId)) {
      /* ★ เขียนครั้งเดียวต่อแถว (setValues ช่วงที่ครอบคอลัมน์ที่แก้) — เดิม setValue ทีละช่อง บิลที่แก้ 20 คอลัมน์ = เรียก Sheets API 20 ครั้ง
         ค่าของคอลัมน์ที่ไม่ได้แก้ในช่วงเดียวกันเขียนกลับด้วยค่าที่เพิ่งอ่านมา (ไม่เปลี่ยน) */
      var cols = [];
      Object.keys(obj).forEach(function(key) { var col = headers.indexOf(key); if (col !== -1) cols.push(col); });
      if (!cols.length) return true;
      var lo = Math.min.apply(null, cols), hi = Math.max.apply(null, cols);
      var rowVals = data[i].slice(lo, hi + 1);
      Object.keys(obj).forEach(function(key) { var col = headers.indexOf(key); if (col !== -1) rowVals[col - lo] = obj[key]; });
      sh.getRange(i + 1, lo + 1, 1, hi - lo + 1).setValues([rowVals]);
      return true;
    }
  }
  return false;
}

function findRowIndexById(sh, recordId) {
  var data = sh.getDataRange().getValues();
  var idCol = data[0].indexOf('record_id');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === String(recordId)) return i + 1; // 1-indexed sheet row
  }
  return -1;
}

function nextIdOf(sh) {
  /* ★ อ่าน "คอลัมน์ record_id คอลัมน์เดียว" ไม่ใช่ทั้งตาราง — เดิมทุกครั้งที่บันทึกแถวใหม่อ่านทุกเซลล์ของตารางทั้งก้อน
     (sales_orders ~45 คอลัมน์ × ทุกบิลที่เคยขาย) เพื่อหาเลขที่ใหญ่สุดอย่างเดียว · ตารางเล็ก (<200 แถว) อ่านทั้งก้อนครั้งเดียวถูกกว่า
     ชีตจำลองในชุดทดสอบที่ไม่มี getRange/getLastRow ตกไปใช้ทางเดิม */
  try {
    if (typeof sh.getLastRow === 'function' && typeof sh.getRange === 'function') {
      var last = sh.getLastRow();
      if (last >= 200 && String(sh.getRange(1, 1).getValue()) === 'record_id') {
        var ids = sh.getRange(2, 1, last - 1, 1).getValues(), mx = 0;
        for (var k = 0; k < ids.length; k++) { var n = parseInt(ids[k][0]) || 0; if (n > mx) mx = n; }
        return mx + 1;
      }
    }
  } catch (e) { /* อ่านแบบเร็วไม่ได้ → ทางเดิมด้านล่าง */ }
  var data = sh.getDataRange().getValues();
  if (data.length < 2) return 1;
  var idCol = data[0].indexOf('record_id');
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var v = parseInt(data[i][idCol]) || 0;
    if (v > max) max = v;
  }
  return max + 1;
}

// ===================== MISC HELPERS =====================
function nowStr() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function genCode(prefix) {
  var d = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  return prefix + '-' + d + '-' + Math.floor(1000 + Math.random() * 9000);
}

// กัน Date object หลุดไปกับ google.script.run แล้วฝั่ง client deserialize พัง
function safeDateStr(value) {
  if (value instanceof Date) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return String(value || '');
}
