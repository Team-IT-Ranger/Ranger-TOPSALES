/**
 * ===================== tnkauth.gs — ตรวจสิทธิ์และศูนย์จากทะเบียนผู้ใช้ TNK ASSIS =====================
 * ที่มาของสิทธิ์: ชีต "TNK ASSIS" แท็บ `userId` (ไฟล์เดียวกับที่ระบบ TNK ใช้) · ตั้ง ID ไฟล์ใน Script Property `TNK_USER_SHEET_ID`
 *   • มีแถวของ LINE userId นั้น = ผ่านด่าน (ทั้งพนักงานบริษัทและพนักงานศูนย์ — "Ranger" หมายถึงทุกคนที่ทำงานให้บริษัท)
 *   • สังกัด = คอลัมน์ `Distributor` (ตัวแรกที่ชื่อนี้ — ในชีตมีหัว Distributor ซ้ำที่ท้ายตาราง ห้ามใช้ตัวหลัง)
 *       - รหัสศูนย์คั่นด้วย "," (ยอมรับ ; และช่องว่างด้วย, ตัดค่าว่าง/จุลภาคท้าย, ไม่สนตัวพิมพ์)
 *       - พนักงานศูนย์ = 1 รหัส → เห็นเฉพาะศูนย์ตัวเอง · พนักงานบริษัท = หลายรหัส → เห็นเฉพาะศูนย์ที่ระบุ
 *       - ว่าง = ไม่เห็นข้อมูลศูนย์ใดเลย ยกเว้นบทบาท (คอลัมน์ `Region`) = Admin เห็นทุกศูนย์
 *   • รหัสศูนย์ ↔ tenant_id ของ Ranger: ค่าเริ่มต้นเทียบตรงๆ (ไม่สนตัวพิมพ์) · ถ้าไม่ตรง ตั้ง `TNK_CENTER_TENANT_MAP`
 *     เป็น JSON เช่น {"SSP":"TENANT_A","PPP":["TENANT_B","TENANT_C"]}
 *
 * Script Properties:
 *   TNK_USER_SHEET_ID        (บังคับ) ID ไฟล์ชีต TNK ASSIS · ยังไม่ตั้ง = บอททำงานด้วยด่านเดิม (liff_users / admin_users)
 *   TNK_USER_SHEET_TAB       (ไม่บังคับ) ชื่อแท็บ ค่าเริ่มต้น `userId`
 *   TNK_CENTER_TENANT_MAP    (ไม่บังคับ) ตารางแปลงรหัสศูนย์ → tenant_id
 *   GW_LEGACY_FALLBACK       (ไม่บังคับ) ตั้งเป็น 1 = คนที่ไม่อยู่ในทะเบียน TNK ยังใช้ด่านเดิมของ Ranger ต่อได้ (ช่วงเปลี่ยนผ่าน)
 *
 * ★ ปิดโดยปริยายเมื่อไม่ตั้ง TNK_USER_SHEET_ID · ★ อ่านชีตพังหรือหัวคอลัมน์หาย = ปฏิเสธทุกคน (fail closed) ไม่ปล่อยผ่าน
 * ★ บัญชีที่ deploy โปรเจ็กต์นี้ต้องมีสิทธิ์อ่านไฟล์ TNK ASSIS · แคชทะเบียน 2 นาที (แก้ชีตแล้วมีผลภายใน 2 นาที)
 */

var GW_PROP_USER_SHEET = 'TNK_USER_SHEET_ID';
var GW_PROP_USER_TAB = 'TNK_USER_SHEET_TAB';
var GW_PROP_CENTER_MAP = 'TNK_CENTER_TENANT_MAP';
var GW_PROP_LEGACY = 'GW_LEGACY_FALLBACK';
var GW_USER_CACHE_KEY = 'gwu_tbl_v1';
var GW_USER_CACHE_SEC = 120;
var GW_OWNER_TENANTS = ['tnki', 'house'];   // ตัวแทนบ้านของบริษัท (ลูกค้า/ยอดที่ tenant_id ว่างนับเป็นของกลุ่มนี้)

function gwProp_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }

function gwAuthEnabled_() { return !!gwProp_(GW_PROP_USER_SHEET); }

/** "SSP,ppp, ;3B," → ['SSP','PPP','3B'] */
function gwParseCenters_(v) {
  var seen = {}, out = [];
  String(v == null ? '' : v).split(/[,;，\s]+/).forEach(function(x) {
    var c = x.trim().toUpperCase();
    if (c && !seen[c]) { seen[c] = 1; out.push(c); }
  });
  return out;
}

/** อ่านทะเบียนผู้ใช้ (แคช 2 นาที) → [{uid, code, name, role, centers[]}] · โยน Error ถ้าอ่านไม่ได้/หัวคอลัมน์ไม่ครบ */
function gwUserTable_() {
  var cache = null;
  try { cache = CacheService.getScriptCache(); var hit = cache.get(GW_USER_CACHE_KEY); if (hit) return JSON.parse(hit); } catch (e) {}
  var ss = SpreadsheetApp.openById(gwProp_(GW_PROP_USER_SHEET));
  var tab = gwProp_(GW_PROP_USER_TAB) || 'userId';
  var sh = ss.getSheetByName(tab);
  if (!sh) throw new Error('ไม่พบแท็บ "' + tab + '" ในไฟล์ทะเบียนผู้ใช้');
  var values = sh.getDataRange().getValues();
  var head = (values[0] || []).map(function(h) { return String(h == null ? '' : h).trim().toLowerCase(); });
  function col(name) { return head.indexOf(name); }          // indexOf = ตัวแรกที่ตรง (สำคัญสำหรับ Distributor ที่หัวซ้ำ)
  var ix = { uid: col('userid'), code: col('sales code'), name: col('sales name'), role: col('region'), dist: col('distributor') };
  var missing = Object.keys(ix).filter(function(k) { return ix[k] < 0; });
  if (missing.length) throw new Error('แท็บ "' + tab + '" ขาดหัวคอลัมน์: ' + missing.join(', '));
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i], uid = String(r[ix.uid] == null ? '' : r[ix.uid]).trim();
    if (!uid) continue;
    rows.push({ uid: uid, code: String(r[ix.code] == null ? '' : r[ix.code]).trim(), name: String(r[ix.name] == null ? '' : r[ix.name]).trim(),
      role: String(r[ix.role] == null ? '' : r[ix.role]).trim(), centers: gwParseCenters_(r[ix.dist]) });
  }
  try { if (cache) cache.put(GW_USER_CACHE_KEY, JSON.stringify(rows), GW_USER_CACHE_SEC); } catch (e2) {}
  return rows;
}

function gwTnkUser_(lineUserId) {
  var uid = String(lineUserId || '').trim();
  if (!uid) return null;
  var rows = gwUserTable_();
  for (var i = 0; i < rows.length; i++) if (rows[i].uid === uid) return rows[i];
  return null;
}

/** รหัสศูนย์ → รายการ tenant_id ที่มีจริงและเปิดใช้งาน (ตาราง MAP ก่อน ไม่งั้นเทียบตรง) */
function gwCenterTenants_(center, activeIds) {
  var map = {};
  var raw = gwProp_(GW_PROP_CENTER_MAP);
  if (raw) { try { map = JSON.parse(raw) || {}; } catch (e) { console.error('gwCenterTenants_: TNK_CENTER_TENANT_MAP ไม่ใช่ JSON'); } }
  var wanted = null;
  Object.keys(map).forEach(function(k) { if (String(k).trim().toUpperCase() === center) wanted = [].concat(map[k]).map(String); });
  if (!wanted) wanted = [center];
  var lowActive = {}; activeIds.forEach(function(id) { lowActive[String(id).toLowerCase()] = id; });
  var out = [];
  wanted.forEach(function(w) { var hit = lowActive[String(w).toLowerCase()]; if (hit && out.indexOf(hit) < 0) out.push(hit); });
  return out;
}

/**
 * ขอบเขตสิทธิ์ของ LINE userId นี้
 *   null = ใช้ด่านเดิมของ Ranger (ยังไม่เปิดใช้ทะเบียน TNK หรืออยู่ในโหมด fallback และไม่อยู่ในทะเบียน)
 *   { registered:false } = ไม่อยู่ในทะเบียน → ปฏิเสธ
 *   { registered:true, user, all, tenantIds[], centers[], unmatched[] }
 */
function gwScope_(lineUserId) {
  if (!gwAuthEnabled_()) return null;
  var user = gwTnkUser_(lineUserId);     // อ่านพัง = โยน Error ขึ้นไป (ผู้เรียกตอบ "ระบบขัดข้อง" ไม่ปล่อยผ่าน)
  if (!user) return gwProp_(GW_PROP_LEGACY) === '1' ? null : { registered: false, all: false, tenantIds: [], centers: [], unmatched: [] };
  var isAdmin = /^admin$/i.test(user.role);
  var active = Object.keys(botActiveTenants_());
  var tenantIds = [], unmatched = [];
  user.centers.forEach(function(c) {
    var ts = gwCenterTenants_(c, active);
    if (!ts.length) unmatched.push(c);
    ts.forEach(function(t) { if (tenantIds.indexOf(t) < 0) tenantIds.push(t); });
  });
  return { registered: true, user: user, all: isAdmin, isAdmin: isAdmin, tenantIds: isAdmin ? active : tenantIds, centers: user.centers, unmatched: unmatched };
}

/**
 * ขอบเขตของพนักงานศูนย์ระหว่างที่ยังใช้ด่านเดิม (ไม่ได้ตั้ง TNK_USER_SHEET_ID) — เดิมพนักงานของตัวแทนถามยอดขายวันนี้/ยอดค้าง/บิลของทุกศูนย์ได้
 * แอดมินของตัวแทน → เฉพาะตัวแทนนั้น · พนักงานขายของตัวแทน → เหมือนกัน แต่ดูยอดรวมของศูนย์ไม่ได้ (own)
 * ไม่มีสังกัดใน Ranger → ใช้ทะเบียน TNK: ผู้ดูแล = null (ไม่จำกัด) · บริษัท = ศูนย์ที่ดูแล · ศูนย์ = own · ไม่อยู่ในทะเบียน = null
 */
function gwCenterScope_(lineUserId) {
  var limit = function(ids, centers, own) { return { own: !!own, registered: true, user: null, all: false, isAdmin: false, tenantIds: ids, centers: centers, unmatched: [] }; };
  var mine = function(t, own) { t = String(t || '').trim(); return t && GW_OWNER_TENANTS.indexOf(t.toLowerCase()) < 0 ? limit([t], [t], own) : null; };
  var admin = botAdminUser_(lineUserId);
  if (admin) return mine(admin.tenant_id);
  var liff = findLiffUser_(prodSheet_('liff_users'), lineUserId), own = liff && mine(liff.tenant_id, true);
  if (own) return own;
  var main = typeof tnkProp_ === 'function' ? tnkProp_('TNK_SS_MAIN') : '';
  if (!main) return null;
  var cache = CacheService.getScriptCache(), key = 'gwc2_' + lineUserId, hit = cache.get(key);
  if (!hit) {
    var row = SpreadsheetApp.openById(main).getSheetByName('userId').getDataRange().getValues().filter(function(r) { return String(r[0]).trim() === String(lineUserId); })[0];
    hit = JSON.stringify(row ? accessOf_(row) : { all: true });
    cache.put(key, hit, 300);
  }
  var a = JSON.parse(hit);
  if (a.all) return null;
  var active = Object.keys(botActiveTenants_()), ids = [];
  a.centers.forEach(function(c) { gwCenterTenants_(c, active).forEach(function(t) { if (ids.indexOf(t) < 0) ids.push(t); }); });
  return limit(ids, a.centers, !a.company);
}

/** tenantId นี้อยู่ในขอบเขตหรือไม่ · scope null = ไม่จำกัด (ด่านเดิม) · tenant_id ว่าง = ตัวแทนบ้านของบริษัท */
function gwTenantAllowed_(scope, tenantId) {
  if (!scope || scope.all) return true;
  var t = String(tenantId == null ? '' : tenantId).trim().toLowerCase() || 'tnki';
  var isOwner = GW_OWNER_TENANTS.indexOf(t) >= 0;
  return scope.tenantIds.some(function(x) {
    var xl = String(x).toLowerCase();
    return xl === t || (isOwner && GW_OWNER_TENANTS.indexOf(xl) >= 0);
  });
}

function gwNotRegisteredMsg_() {
  return 'ยังไม่พบบัญชีของคุณในทะเบียนผู้ใช้ครับ พิมพ์ "ลงทะเบียน [รหัสพนักงาน] [ชื่อ] [นามสกุล]" เพื่อสมัครใช้งาน แล้วรอแอดมินอนุมัติ';
}

function gwNoCenterMsg_(scope) {
  if (scope && scope.centers && scope.centers.length) {
    return 'ศูนย์ที่ระบุไว้ให้คุณ (' + scope.centers.join(', ') + ') ยังไม่พบในระบบ Ranger ครับ — แจ้งแอดมินเพื่อตรวจสอบรหัสศูนย์';
  }
  return 'บัญชีของคุณยังไม่ได้ระบุศูนย์ (คอลัมน์ Distributor) ในทะเบียนผู้ใช้ครับ — แจ้งแอดมินเพื่อกำหนดศูนย์ที่คุณดูแล';
}

/** ใช้ใน botManagedTenantIds_ — ตัวแทนที่ผู้ใช้เห็นได้ (เฉพาะที่ยังเปิดใช้งาน) */
function gwManagedIds_(scope) { return scope.tenantIds.slice(); }

/** รันจาก editor เพื่อตรวจทะเบียน — แสดงเฉพาะจำนวนและรหัสศูนย์ ไม่แสดง userId/ชื่อ */
function gwCheckAuthSetup() {
  if (!gwAuthEnabled_()) { console.log('ยังไม่ได้ตั้ง ' + GW_PROP_USER_SHEET + ' → บอทใช้ด่านเดิมของ Ranger'); return; }
  var rows;
  try { rows = gwUserTable_(); } catch (err) { console.log('❌ อ่านทะเบียนผู้ใช้ไม่ได้: ' + (err && err.message || err)); return; }
  var seen = {}, dup = 0, noCenter = 0, noCenterNonAdmin = 0, admins = 0, multi = 0, single = 0, codes = {};
  rows.forEach(function(r) {
    if (seen[r.uid]) dup++; seen[r.uid] = 1;
    var isAdmin = /^admin$/i.test(r.role); if (isAdmin) admins++;
    if (!r.centers.length) { noCenter++; if (!isAdmin) noCenterNonAdmin++; } else if (r.centers.length === 1) single++; else multi++;
    r.centers.forEach(function(c) { codes[c] = (codes[c] || 0) + 1; });
  });
  console.log('ผู้ใช้ในทะเบียน ' + rows.length + ' คน · Admin ' + admins + ' · 1 ศูนย์ ' + single + ' · หลายศูนย์ ' + multi +
    ' · ไม่ระบุศูนย์ ' + noCenter + ' (ในนี้ไม่ใช่ Admin ' + noCenterNonAdmin + ' คน → จะไม่เห็นข้อมูลศูนย์ใดเลย) · userId ซ้ำ ' + dup);
  var active = Object.keys(botActiveTenants_());
  var okC = [], badC = [];
  Object.keys(codes).sort().forEach(function(c) { (gwCenterTenants_(c, active).length ? okC : badC).push(c + '×' + codes[c]); });
  console.log('รหัสศูนย์ที่จับคู่กับตัวแทนใน Ranger ได้: ' + (okC.join(', ') || '(ไม่มี)'));
  console.log('รหัสศูนย์ที่ยังจับคู่ไม่ได้ (ตั้ง ' + GW_PROP_CENTER_MAP + ' หรือแก้รหัสในชีต): ' + (badC.join(', ') || '(ไม่มี)'));
  console.log('ตัวแทนที่เปิดใช้งานใน Ranger: ' + active.join(', '));
}
