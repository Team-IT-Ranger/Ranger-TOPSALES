/**
 * ===================== BACKUP ฐานข้อมูลแยกเวอร์ชัน + นำเข้า UAT (20 ธ.ค. 2026) =====================
 *
 * รันจาก Apps Script editor เท่านั้น (ไม่ลงทะเบียนใน router โดยตั้งใจ — งานที่สลับฐานข้อมูลทั้งชุดต้องยิงผ่านเว็บไม่ได้)
 * คู่มือ: docs/backup-and-import.md
 *
 *   บน prod (หรือ env ไหนก็ได้)
 *     backupDatabase()        คัดลอกชีตกลาง + ไฟล์ตัวแทนทุกราย เป็นชุดใหม่ที่ backups/<env>/<เวอร์ชัน>/
 *     listBackups()           ดูว่ามีเวอร์ชันไหนบ้าง (ทั้ง prod และ uat)
 *   บน UAT
 *     previewImportBackup()   ดูอย่างเดียว ว่าจะนำเข้าเวอร์ชันไหน มีอะไร
 *     importBackupToUat()     คัดลอกจากชุด backup ของ prod เป็นชุดใหม่ แล้วสลับ UAT ไปใช้
 *     rollbackBackupImport()  สลับกลับไปชุดก่อนหน้า
 *
 * ★★★ กติกาที่ห้ามพัง
 *  1) ไฟล์ต้นทางของ backup และไฟล์ในชุด backup **อ่าน/คัดลอกอย่างเดียว** ทุกการเขียนลงที่ไฟล์สำเนาใหม่เท่านั้น
 *  2) ชุด backup สมบูรณ์ในตัว: `tenants.sheet_file_id` ในชีตกลางของชุดชี้ไฟล์ในชุดเดียวกัน ไม่ชี้ไฟล์ใช้งานจริง
 *  3) แท็บ `_backup_info` เขียนเป็นสิ่งสุดท้าย — ไม่มีแท็บนี้ = ชุดไม่ครบ ห้ามนำเข้า
 *  4) นำเข้า: สลับ (เปลี่ยน CENTRAL_SHEET_FILEID) เป็น **ขั้นสุดท้าย** ล้มกลางคันตรงไหน UAT ก็ยังใช้ชุดเดิม
 */

var BK_FOLDER = 'backups';
var BK_INFO_TAB = '_backup_info';
var BK_VERSION_PROP = 'IMPORT_BACKUP_VERSION';         // ว่าง = เวอร์ชันล่าสุดของ prod
var ENVCOPY_PREV_PROP = 'PREV_CENTRAL_SHEET_FILEID';
var ENVCOPY_PREV_REAL_PROP = 'PREV_UAT_REAL_DATA';
var ENVCOPY_REAL_PROP = 'UAT_REAL_DATA';               // มีค่า = UAT กำลังใช้สำเนาข้อมูลจริง
var ENVCOPY_ALLOW_PROP = 'UAT_PUSH_ALLOW';             // LINE id ของผู้ทดสอบที่ยังส่งข้อความหาได้

/** UAT ที่ใช้ข้อมูลจริง ห้ามส่ง LINE หาคนรายบุคคล (เขาเป็นพนักงาน/ลูกค้าจริง) — กลุ่มและผู้ทดสอบส่งได้
 *  เรียกจาก _saPush · บน prod คืน false เสมอ */
function uatBlocksLinePush(to) {
  if (_envName() !== 'uat') return false;
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty(ENVCOPY_REAL_PROP)) return false;
  var id = String(to || '');
  if (id.charAt(0) !== 'U') return false;
  return String(props.getProperty(ENVCOPY_ALLOW_PROP) || '').split(',').indexOf(id) === -1;
}

function _envCopyUnder(fileId, folderName) {
  var it = DriveApp.getFileById(fileId).getParents();
  for (var depth = 0; depth < 4 && it.hasNext(); depth++) {
    var folder = it.next();
    if (folder.getName() === folderName) return true;
    it = folder.getParents();
  }
  return false;
}

// ─────────────────────────── ชุด backup ───────────────────────────

/** โฟลเดอร์ backups/<env> — create=false แล้วยังไม่มี คืน null */
function _bkEnvFolder(env, create) {
  var folder = DriveApp.getFolderById(_dbRootFolderId());
  var path = [BK_FOLDER, env];
  for (var i = 0; i < path.length; i++) {
    if (create) { folder = _ensureChildFolder(folder, path[i]); continue; }
    var it = folder.getFoldersByName(path[i]);
    if (!it.hasNext()) return null;
    folder = it.next();
  }
  return folder;
}

/** เวอร์ชันที่ "ครบ" ของ env นั้น ใหม่สุดก่อน → [{ version, centralId, info }] */
function _bkVersions(env) {
  var root = _bkEnvFolder(env, false), out = [];
  if (!root) return out;
  var folders = root.getFolders();
  while (folders.hasNext()) {
    var folder = folders.next(), files = folder.getFiles();
    while (files.hasNext()) {
      var f = files.next();
      if (f.getName().indexOf('CENTRAL') !== 0) continue;
      var sh = SpreadsheetApp.openById(f.getId()).getSheetByName(BK_INFO_TAB);
      if (!sh) continue;
      var info = {};
      sh.getRange(1, 1, sh.getLastRow(), 2).getValues().forEach(function(r) { info[String(r[0])] = String(r[1]); });
      if (info.env === env) out.push({ version: folder.getName(), centralId: f.getId(), info: info });
    }
  }
  return out.sort(function(a, b) { return a.version < b.version ? 1 : -1; });
}

/** คัดลอกชีตกลาง + ไฟล์ตัวแทนที่มันอ้างถึง ลง folder แล้วชี้ tenants ของสำเนาไปที่ไฟล์สำเนา
 *  คืน { centralId, ss, files: {idสำเนา:1}, sources: {idต้นทาง:1}, tenantIds } — ไฟล์ต้นทางไม่ถูกเขียน */
function _bkCopySet(centralId, folder, nameCentral, nameTenant) {
  var newId = DriveApp.getFileById(centralId).makeCopy(nameCentral, folder).getId();
  var ss = SpreadsheetApp.openById(newId);
  Logger.log('คัดลอกชีตกลางแล้ว');
  var tenants = _envCopyTable(ss, 'tenants');
  if (!tenants) throw new Error('สำเนาไม่มีแท็บ tenants');
  var col = tenants.headers.indexOf('sheet_file_id'), idCol = tenants.headers.indexOf('tenant_id');
  var rows = tenants.sheet.getRange(1, 1, tenants.sheet.getLastRow(), tenants.headers.length).getValues();
  var files = {}, sources = {}, tenantIds = [];
  for (var i = 1; i < rows.length; i++) {
    var code = String(rows[i][idCol] || '');
    if (code) tenantIds.push(code);
    var src = String(rows[i][col] || '');
    if (!src) continue;
    sources[src] = 1;
    var copyId = DriveApp.getFileById(src).makeCopy(nameTenant(code), folder).getId();
    files[copyId] = 1;
    tenants.sheet.getRange(i + 1, col + 1).setValue(copyId);
    Logger.log('คัดลอกไฟล์ตัวแทน ' + code + ' แล้ว');
  }
  SpreadsheetApp.flush();
  // ★ อ่านกลับจากชีตจริง: ต้องไม่มีแถวไหนยังชี้ไฟล์ต้นทาง
  _envCopyTable(ss, 'tenants').rows.forEach(function(r) {
    var id = String(r.obj.sheet_file_id || '');
    if (id && (!files[id] || sources[id])) throw new Error('หยุด: ตัวแทน ' + r.obj.tenant_id + ' ยังไม่ได้ชี้ไฟล์สำเนา');
  });
  return { centralId: newId, ss: ss, files: files, sources: sources, tenantIds: tenantIds };
}

function backupDatabase() {
  var env = _envName();
  var centralId = getConfig().CENTRAL_SHEET_FILEID;
  if (!centralId) throw new Error('โปรเจกต์นี้ยังไม่มี CENTRAL_SHEET_FILEID');
  var now = new Date();
  var version = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM-dd_HHmmss');
  var folder = _ensureChildFolder(_bkEnvFolder(env, true), version);
  var set = _bkCopySet(centralId, folder, 'CENTRAL ' + env + ' ' + version,
    function(code) { return 'TENANT ' + code + ' ' + env + ' ' + version; });

  // เขียนเป็นสิ่งสุดท้าย = เครื่องหมายว่าชุดครบ
  var old = set.ss.getSheetByName(BK_INFO_TAB);
  if (old) set.ss.deleteSheet(old);
  var info = [['env', env], ['version', version],
    ['created_at', Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss')],
    ['tenant_files', String(Object.keys(set.files).length)]];
  var sh = set.ss.insertSheet(BK_INFO_TAB);
  sh.getRange(1, 1, info.length, 2).setNumberFormats(info.map(function() { return ['@', '@']; }));
  sh.getRange(1, 1, info.length, 2).setValues(info);
  SpreadsheetApp.flush();

  var msg = '✅ backup ' + env + ' เวอร์ชัน ' + version + ' ครบแล้ว — ชีตกลาง + ไฟล์ตัวแทน ' +
    Object.keys(set.files).length + ' ไฟล์ ที่ ' + BK_FOLDER + '/' + env + '/' + version;
  Logger.log(msg);
  return msg;
}

function listBackups() {
  var lines = [];
  ['prod', 'uat'].forEach(function(env) {
    var list = _bkVersions(env);
    lines.push(env + ': ' + list.length + ' เวอร์ชัน');
    list.forEach(function(v) { lines.push('  ' + v.version + ' · ไฟล์ตัวแทน ' + v.info.tenant_files); });
  });
  Logger.log(lines.join('\n'));
  return lines;
}

// ─────────────────────────── นำเข้า UAT ───────────────────────────

/** ด่านก่อนนำเข้า — คืน { currentId, backup } หรือโยน error พร้อมวิธีแก้ */
function _envCopyGuard() {
  var props = PropertiesService.getScriptProperties();
  if (String(props.getProperty('ENV_NAME') || '').trim().toLowerCase() !== 'uat') {
    throw new Error('หยุด: การนำเข้ารันได้บนโปรเจกต์ UAT เท่านั้น (ต้องมี Script Property ENV_NAME = uat)');
  }
  var currentId = String(props.getProperty('CENTRAL_SHEET_FILEID') || '').trim();
  if (!currentId) throw new Error('โปรเจกต์ UAT นี้ยังไม่มี CENTRAL_SHEET_FILEID');
  if (_envCopyUnder(currentId, 'db_prod')) throw new Error('หยุด: UAT กำลังชี้ฐานข้อมูลของ prod อยู่ — แก้ Script Property CENTRAL_SHEET_FILEID ก่อน');
  var list = _bkVersions('prod');
  if (!list.length) throw new Error('ยังไม่มี backup ของ prod — รัน backupDatabase ในโปรเจกต์ prod ก่อน');
  var want = String(props.getProperty(BK_VERSION_PROP) || '').trim();
  var backup = want ? list.filter(function(v) { return v.version === want; })[0] : list[0];
  if (!backup) throw new Error('ไม่พบ backup เวอร์ชัน ' + want + ' — ที่มี: ' + list.map(function(v) { return v.version; }).join(', '));
  return { currentId: currentId, backup: backup };
}

/** ตารางทั้งแท็บเป็น { sheet, headers, rows: [{values, formats, obj}] } — ไม่มีแท็บ = null */
function _envCopyTable(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return null;
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (!lastCol) return { sheet: sh, headers: [], rows: [] };
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var rows = [];
  if (lastRow > 1) {
    var range = sh.getRange(2, 1, lastRow - 1, lastCol);
    var values = range.getValues(), formats = range.getNumberFormats();
    values.forEach(function(v, i) {
      if (v[0] === '' || v[0] === null) return;
      var obj = {};
      headers.forEach(function(h, c) { obj[h] = v[c]; });
      rows.push({ values: v, formats: formats[i], obj: obj });
    });
  }
  return { sheet: sh, headers: headers, rows: rows };
}

/** ต่อแถวจากตาราง src เข้าท้าย dst โดยจับคู่ด้วยชื่อคอลัมน์ และคงรูปแบบช่องเดิม (เลขภาษี/วันหมดอายุเป็นข้อความ) */
function _envCopyAppend(dst, src, rows) {
  if (!rows.length) return;
  var missing = src.headers.filter(function(h) { return h && dst.headers.indexOf(h) === -1; });
  if (missing.length) {
    dst.sheet.getRange(1, dst.headers.length + 1, 1, missing.length).setValues([missing]);
    dst.headers = dst.headers.concat(missing);
  }
  var values = [], formats = [];
  rows.forEach(function(r) {
    values.push(dst.headers.map(function(h) { var c = src.headers.indexOf(h); return c === -1 ? '' : r.values[c]; }));
    formats.push(dst.headers.map(function(h) { var c = src.headers.indexOf(h); return c === -1 ? '@' : r.formats[c]; }));
  });
  var range = dst.sheet.getRange(dst.sheet.getLastRow() + 1, 1, values.length, dst.headers.length);
  range.setNumberFormats(formats);
  range.setValues(values);
}

/**
 * เก็บบัญชีทดสอบของ UAT ไว้หลังสลับ: บัญชีที่ prod ไม่มี (ทั้งชื่อผู้ใช้และ LINE) ถูกต่อท้ายสำเนา
 * ★ ชื่อผู้ใช้/LINE ซ้ำกับ prod = ใช้ของ prod (1 LINE = 1 บัญชี) · บัญชีของตัวแทนที่ prod ไม่มีถูกทิ้ง
 */
function _envCopyKeepUatAccounts(oldSs, newSs, tenantIds) {
  var kept = { admins: [], staff: 0, roles: [] };
  var company = { '': 1 };
  company[OWNER_TENANT_ID] = 1;
  company['HOUSE'] = 1;
  var okTenant = function(t) { var id = String(t || ''); return !!company[id] || tenantIds.indexOf(id) !== -1; };
  var norm = function(v) { return String(v || '').trim().toLowerCase(); };

  var oldAdm = _envCopyTable(oldSs, 'admin_users'), newAdm = _envCopyTable(newSs, 'admin_users');
  var roleCodes = [];
  if (oldAdm && newAdm) {
    var names = {}, lines = {}, maxId = 0;
    newAdm.rows.forEach(function(r) {
      names[norm(r.obj.username)] = 1;
      if (r.obj.line_user_id) lines[String(r.obj.line_user_id)] = 1;
      maxId = Math.max(maxId, parseInt(r.obj.record_id, 10) || 0);
    });
    var add = oldAdm.rows.filter(function(r) {
      var line = String(r.obj.line_user_id || '');
      return !names[norm(r.obj.username)] && !(line && lines[line]) && okTenant(r.obj.tenant_id);
    });
    var idCol = oldAdm.headers.indexOf('record_id');
    add.forEach(function(r) {
      r.values[idCol] = ++maxId;
      kept.admins.push(String(r.obj.username));
      roleCodes.push(String(r.obj.role_code || ''));
    });
    _envCopyAppend(newAdm, oldAdm, add);
  }

  var oldStaff = _envCopyTable(oldSs, 'liff_users'), newStaff = _envCopyTable(newSs, 'liff_users');
  if (oldStaff && newStaff) {
    var have = {};
    newStaff.rows.forEach(function(r) { have[String(r.obj.line_user_id)] = 1; });
    var addStaff = oldStaff.rows.filter(function(r) { return !have[String(r.obj.line_user_id)] && okTenant(r.obj.tenant_id); });
    _envCopyAppend(newStaff, oldStaff, addStaff);
    kept.staff = addStaff.length;
  }

  // บทบาทที่มีเฉพาะบน UAT แต่บัญชีที่เก็บไว้ใช้อยู่ — ยกมาด้วย ไม่งั้นล็อกอินได้แต่ไม่มีสิทธิ์อะไรเลย
  var oldRoles = _envCopyTable(oldSs, 'roles'), newRoles = _envCopyTable(newSs, 'roles');
  if (oldRoles && newRoles && roleCodes.length) {
    var known = {};
    newRoles.rows.forEach(function(r) { known[String(r.obj.role_code)] = 1; });
    var addRoles = oldRoles.rows.filter(function(r) { var c = String(r.obj.role_code); return !known[c] && roleCodes.indexOf(c) !== -1; });
    _envCopyAppend(newRoles, oldRoles, addRoles);
    kept.roles = addRoles.map(function(r) { return String(r.obj.role_code); });
    var oldPerm = _envCopyTable(oldSs, 'role_permissions'), newPerm = _envCopyTable(newSs, 'role_permissions');
    if (oldPerm && newPerm) {
      _envCopyAppend(newPerm, oldPerm, oldPerm.rows.filter(function(r) { return kept.roles.indexOf(String(r.obj.role_code)) !== -1; }));
    }
  }
  return kept;
}

/** ล้างทุกอย่างในแคชที่ผูกกับฐานข้อมูลชุดเก่า — ลืมแล้ว UAT จะอ่าน/เขียนไฟล์ชุดเดิมต่ออีกหลายชั่วโมง */
function _envCopyClearCaches(tenantIds) {
  var cache = CacheService.getScriptCache();
  Object.keys(SHEET_CACHE_TABLES).forEach(function(n) { _cacheBigRemove(_sheetCacheKey(n)); });
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(TENANT_SHEET_TABS));
  var fp = digest.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('').substring(0, 12);
  var keys = [];
  if (typeof ROLE_PERMS_CACHE_KEY !== 'undefined') keys.push(ROLE_PERMS_CACHE_KEY);
  if (typeof SALEBY_CACHE_KEY !== 'undefined') keys.push(SALEBY_CACHE_KEY);
  tenantIds.forEach(function(id) { keys.push('tenant_fileid_' + id, 'tenantschema_' + id + '_' + fp); });
  if (keys.length) cache.removeAll(keys);
  bumpCatalogVersion();
  _objMemo = {};
  _hdrMemo = {};
  _centralColsChecked = {};
}

function _envCopyTenantIds(ss) {
  var t = _envCopyTable(ss, 'tenants');
  return t ? t.rows.map(function(r) { return String(r.obj.tenant_id); }) : [];
}

/** ดูก่อน: จะนำเข้าเวอร์ชันไหน มีอะไร — ไม่สร้างไฟล์ ไม่เขียนอะไรเลย */
function previewImportBackup() {
  var g = _envCopyGuard();
  var ss = SpreadsheetApp.openById(g.backup.centralId);
  var lines = ['=== จะนำเข้า backup ของ prod เวอร์ชัน ' + g.backup.version + ' ===',
    'ทุกเวอร์ชันที่มี: ' + _bkVersions('prod').map(function(v) { return v.version; }).join(', ') +
    ' (อยากใช้ตัวอื่นให้ตั้ง Script Property ' + BK_VERSION_PROP + ')'];
  ['tenants', 'products', 'customers', 'admin_users', 'liff_users', 'price_lists', 'ar_invoices', 'gl_journals'].forEach(function(n) {
    var sh = ss.getSheetByName(n);
    lines.push('  ' + n + ': ' + (sh ? Math.max(sh.getLastRow() - 1, 0) : 0) + ' แถว');
  });
  var tenants = _envCopyTable(ss, 'tenants');
  (tenants ? tenants.rows : []).forEach(function(r) {
    var id = String(r.obj.sheet_file_id || '');
    var state = 'ไม่มีไฟล์';
    if (id) {
      try {
        var sh = SpreadsheetApp.openById(id).getSheetByName('sales_orders');
        state = 'บิลขาย ' + (sh ? Math.max(sh.getLastRow() - 1, 0) : 0) + ' ใบ';
      } catch (e) { state = 'เปิดไฟล์ไม่ได้: ' + e.message; }
    }
    lines.push('  ตัวแทน ' + r.obj.tenant_id + ' — ' + state);
  });
  lines.push('ยังไม่ได้ทำอะไร · ถ้าถูกต้องให้รัน importBackupToUat');
  Logger.log(lines.join('\n'));
  return lines;
}

function importBackupToUat() {
  var g = _envCopyGuard();
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('มีงานอื่นกำลังเขียนข้อมูลอยู่ ลองใหม่อีกครั้ง');
  try {
    var stamp = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmmss');
    var folder = _ensureChildFolder(_dbEnvFolder(), 'import_' + stamp);
    var set = _bkCopySet(g.backup.centralId, folder,
      'TOPSALES UAT — Central Sheet (จาก backup prod ' + g.backup.version + ')',
      function(code) { return 'Ranger-TOPSALES-' + code + ' (UAT ' + stamp + ')'; });
    var newId = set.centralId, newSs = set.ss, tenantIds = set.tenantIds;
    var oldSs = SpreadsheetApp.openById(g.currentId);
    var kept = _envCopyKeepUatAccounts(oldSs, newSs, tenantIds);
    SpreadsheetApp.flush();

    var wasReal = props.getProperty(ENVCOPY_REAL_PROP) || '';
    if (!wasReal) {
      // ผู้ทดสอบ = แอดมินของ UAT เดิมที่ผูก LINE (ไม่ใช้ liff_users — บอทลงทะเบียนคนจริงลงทั้งสอง env)
      var oldAdmins = _envCopyTable(oldSs, 'admin_users');
      var allow = (oldAdmins ? oldAdmins.rows : []).map(function(r) { return String(r.obj.line_user_id || ''); })
        .filter(function(x) { return x.charAt(0) === 'U'; });
      props.setProperty(ENVCOPY_ALLOW_PROP, allow.join(','));
    }
    var allTenantIds = tenantIds.concat(_envCopyTenantIds(oldSs), [OWNER_TENANT_ID, 'HOUSE']);

    props.setProperty(ENVCOPY_PREV_PROP, g.currentId);
    props.setProperty(ENVCOPY_PREV_REAL_PROP, wasReal);
    props.setProperty(ENVCOPY_REAL_PROP, stamp);
    props.setProperty('CENTRAL_SHEET_FILEID', newId);      // ← สลับ
    props.deleteProperty('SCHEMA_FINGERPRINT');
    _envCopyClearCaches(allTenantIds);

    var report = ['✅ UAT ใช้ข้อมูลจาก backup prod ' + g.backup.version + ' แล้ว',
      'ตัวแทน ' + Object.keys(set.files).length + ' ไฟล์ · โฟลเดอร์ db_uat/import_' + stamp,
      'เก็บบัญชีแอดมินของ UAT ไว้: ' + (kept.admins.join(', ') || 'ไม่มี (ชื่อ/LINE ซ้ำกับ prod ทั้งหมด)'),
      'ชื่อผู้ใช้ที่ซ้ำกับ prod ใช้รหัสผ่านของ prod',
      'ทุกคนต้องออกจากระบบแล้วเข้าใหม่',
      'บอท LINE (ถ้าต้องการให้ตามมา): Script Property CENTRAL_SHEET_FILEID_UAT = ' + newId,
      'ย้อนกลับ: รัน rollbackBackupImport'];
    try {
      ensureSchemaCurrent(true);
      _envCopyTable(newSs, 'tenants').rows.filter(function(r) { return r.obj.sheet_file_id; })
        .forEach(function(r) { ensureTenantSheetsCurrent(String(r.obj.tenant_id)); });
    } catch (e) { report.push('⚠ เติมคอลัมน์ใหม่ไม่ครบ (' + e.message + ') — ระบบจะเติมเองตอนใช้งาน'); }
    Logger.log(report.join('\n'));
    return report;
  } finally {
    lock.releaseLock();
  }
}

/** สลับกลับไปฐานข้อมูลชุดก่อนการนำเข้าครั้งล่าสุด (ไฟล์ชุดนั้นไม่เคยถูกแตะ) — รันซ้ำ = สลับไปมาระหว่างสองชุด */
function rollbackBackupImport() {
  var props = PropertiesService.getScriptProperties();
  if (String(props.getProperty('ENV_NAME') || '').trim().toLowerCase() !== 'uat') throw new Error('หยุด: ใช้บนโปรเจกต์ UAT เท่านั้น');
  var prev = String(props.getProperty(ENVCOPY_PREV_PROP) || '');
  if (!prev) throw new Error('ไม่มีชุดก่อนหน้าให้ย้อนกลับ');
  var cur = String(props.getProperty('CENTRAL_SHEET_FILEID') || '');
  var ids = _envCopyTenantIds(SpreadsheetApp.openById(cur))
    .concat(_envCopyTenantIds(SpreadsheetApp.openById(prev)), [OWNER_TENANT_ID, 'HOUSE']);
  var realNow = props.getProperty(ENVCOPY_REAL_PROP) || '';
  var realPrev = props.getProperty(ENVCOPY_PREV_REAL_PROP) || '';
  props.setProperty('CENTRAL_SHEET_FILEID', prev);
  props.setProperty(ENVCOPY_PREV_PROP, cur);
  if (realPrev) props.setProperty(ENVCOPY_REAL_PROP, realPrev); else props.deleteProperty(ENVCOPY_REAL_PROP);
  props.setProperty(ENVCOPY_PREV_REAL_PROP, realNow);
  props.deleteProperty('SCHEMA_FINGERPRINT');
  _envCopyClearCaches(ids);
  var msg = '✅ สลับกลับแล้ว · ทุกคนต้องออกจากระบบแล้วเข้าใหม่';
  Logger.log(msg);
  return msg;
}
