// ⚠️ ไฟล์นี้สร้างอัตโนมัติจาก b-clone/ ด้วย .dev/build-bot-legacy.mjs — ห้ามแก้ด้วยมือ (แก้แล้วจะถูกทับ)
// ต้นฉบับ: Access.js:bc1ab0a0 AdminApproval.js:4a2c30d7 AutomateReport.js:312f4e07 BLITZ(gs).js:e20a7153 BridgeData.js:9e9410cc Config.js:3eee07aa Edit_test01(gs).js:4c26ddc3 Fetch(gs).js:60e2c69a FrequencyVisit.js:db696c8f ItemStock&Order&Competitor.js:077ae778 Route.js:4d9b37ee StorePicker.js:6a0faa73 Triggers.js:df9a5af9 Visit_report.js:4f7eeeb5 WebAccess.js:988c54c5 code.js:7de86c09 gt_dashboard.js:50f9d31d portal(gs).js:9b4fac30 stock_coverage.js:b3c4a39e weekly2.js:fa386f86
// โมดูลนี้คือ "หน้าที่ของบอท TNK ASSIS เดิม" (A/B) ทั้งหมด: doPost, triggerPushWeeklyToGroup_, triggerPushWeekly2ToGroup_, triggerPushSalesReportToGroup_, triggerPushBlitzReportToGroup_, sendMonthlyCompetitorReport_
// แก้เพียง 5 อย่างจากต้นฉบับ: doPost→tnkDoPost_ · UrlFetchApp.fetch→tnkFetch_ · เลิกเขียนแท็บ Track · ScriptApp.getService().getUrl()→tnkWebAppUrl_() · Logger→console

// ───────── พื้นฐานของโมดูล (ไม่ได้มาจาก b-clone) ─────────
var TNK_PROP_ALIASES_ = { TNK_LINE_ACCESS_TOKEN: ['LINE_CHANNEL_ACCESS_TOKEN'] };   // บอทนี้ใช้ token ตัวเดียวกับ Ranger (channel เดียวกัน)
var tnkPropCache_ = null;
/** อ่าน Script Property (ตัดช่องว่างหัวท้าย) · โหลดทั้งก้อนครั้งเดียวต่อการรัน — ตัวแปรระดับบนสุดด้านล่างเรียกทุกครั้งที่ไฟล์โหลด */
function tnkProp_(key, fallback) {
  if (!tnkPropCache_) { try { tnkPropCache_ = PropertiesService.getScriptProperties().getProperties() || {}; } catch (e) { tnkPropCache_ = {}; } }
  var v = tnkPropCache_[key];
  if ((v === undefined || v === null || String(v).trim() === '') && TNK_PROP_ALIASES_[key]) {
    for (var i = 0; i < TNK_PROP_ALIASES_[key].length; i++) { var a = tnkPropCache_[TNK_PROP_ALIASES_[key][i]]; if (a !== undefined && a !== null && String(a).trim() !== '') { v = a; break; } }
  }
  v = (v === undefined || v === null) ? '' : String(v).trim();
  return v !== '' ? v : (fallback === undefined ? '' : fallback);
}
/** ฐานลิงก์หน้าเว็บของระบบ TNK (เช็คอิน/วางแผน/รายงาน) — ต้องตั้ง TNK_WEBAPP_URL เป็น Web app ของ B (หรือ C) · ห้ามใช้ URL ของบอทนี้ (เป็นหน้าพิมพ์รายงาน Ranger) */
function tnkWebAppUrl_() { return tnkProp_('TNK_WEBAPP_URL'); }

// ───────── ตัวแปรตั้งค่าระดับบนสุด (จาก b-clone) ─────────
var TNK_SCOPE_ = null;
var ACCESS_TABS_ = {
  'userId': { staff: true },
  'DataCheckin': { code: 2 }, 'DataStock&Order(Rec)': { code: 2 }, 'DataCompetitor(Rec)': { code: 2 }, 'DataNPD(Rec)': { code: 2 },
  'RouteGroups': { code: 3 }, 'SalesPlanner': { code: 1 },
  'CustomerData': { store: 1 }, '20STORE': { store: 1 },
  'ManagementInsight': { none: true },
  'DataStock&Order': { open: true }, 'DataCompetitor': { open: true }, 'DashB_Data': { open: true }, 'PORTAL': { open: true }, 'BLITZ MASTER': { open: true }
};
var SCOPE_TAB_ = 'SalesScope', SCOPE_DETAIL_MONTHS_ = 6;
var ADMIN_LINK_MINUTES = 60;
const CONFIG_COMPETITOR = {
  SS_ID: tnkProp_('TNK_SS_MAIN'), // ID ไฟล์ Competitor
  SHEET_NAME: "DataCompetitor(Rec)",                     // ชื่อชีตต้นทาง
  TARGET_SALES_CODE: tnkProp_('TNK_COMPETITOR_SALES_CODE', '90070'),                            // 🎯 ล็อกเป้าที่รหัสพนักงานนี้เท่านั้น
  TARGET_SALES_NAME: tnkProp_('TNK_COMPETITOR_SALES_NAME', 'สมชาย'),                            
TO_EMAIL: tnkProp_('TNK_MAIL_COMPETITOR_TO'),                 // ผู้รับหลัก
  CC_EMAILS: tnkProp_('TNK_MAIL_COMPETITOR_CC'), // 👥 อีเมล CC (คั่นด้วยเครื่องหมายจุลภาค ,)
};
const BLITZ_SS_ID = tnkProp_('TNK_SS_BLITZ');
var TNK_LINK_USER_ = null;
const FETCH_SS_ID = tnkProp_('TNK_SS_MAIN');
var ssId = tnkProp_('TNK_SS_MAIN');
var ACCESS_TOKEN = tnkProp_('TNK_LINE_ACCESS_TOKEN');
var line_endpoint = "https://api.line.me/v2/bot/message/reply";
var line_push_endpoint = "https://api.line.me/v2/bot/message/push";
var LINE_BOT_ID = tnkProp_('TNK_LINE_BOT_ID');
var TARGET_GROUP_ID = tnkProp_('TNK_LINE_GROUP_ID');

// ───────── Access.js ─────────

function accessOf_(row) {
  var type = String(row[4] || '').trim(), code = String(row[1] || '').trim(), seen = {};
  var centers = String(row[8] || '').toUpperCase().split(/[,;，\s]+/).filter(function (c) { return c && !seen[c] && (seen[c] = true); });
  var own = /ศูนย์|DIS/i.test(type) && /^([A-Z0-9]{2,6})\.\S/.exec(code.toUpperCase());
  if (!centers.length && own) centers = [own[1]];
  var all = /^admin$/i.test(type) || /RSM/i.test(String(row[10] || ''));
  return { all: all, company: all || (/TNK/i.test(type) && type.indexOf('ศูนย์') < 0), centers: centers, code: code, first: String(row[2] || '').trim().split(/\s+/)[0],
    d365: String(row[9] || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(String) };
}

function accessScope_(uid, access) {
  if (access && access.all) return null;
  var a = access || {}; return { uid: String(uid).trim(), company: !!a.company, centers: a.centers || [], code: a.code || '', first: a.first || '', d365: a.d365 || [] };
}

function accessStoreMine_(scope, code) { var p = String(code || '').trim().toUpperCase().split('.'); return scope.company || (p.length > 1 && scope.centers.indexOf(p[0]) >= 0); }

function accessIsStaff_(scope, row) {
  if (scope.uid && String(row[0]).trim() === scope.uid) return true;
  var a = accessOf_(row);
  return scope.company && !a.company && a.centers.some(function (c) { return scope.centers.indexOf(c) >= 0; });
}

function tnkOpen_(id) {
  var ss = SpreadsheetApp.openById(id), scope = TNK_SCOPE_, codes = null;
  if (!scope) return ss;
  var staffCodes = function () {
    if (!codes) { codes = {}; ss.getSheetByName('userId').getDataRange().getValues().slice(1).forEach(function (r) { var c = String(r[1]).trim(); if (c && accessIsStaff_(scope, r)) codes[c] = true; }); }
    return codes;
  };
  return { getSheetByName: function (name) {
    var rule = Object.prototype.hasOwnProperty.call(ACCESS_TABS_, name) ? ACCESS_TABS_[name] : null, sheet = rule && ss.getSheetByName(name);
    if (!sheet) return null;
    var all = null, pick = null;
    var rows = function (how) {
      if (!all) {
        all = sheet.getDataRange().getValues();
        pick = all.map(function (r, i) {
          return i === 0 || !!rule.open || (!!rule.staff && accessIsStaff_(scope, r)) ||
            (rule.code !== undefined && !!staffCodes()[String(r[rule.code]).trim()]) || (rule.store !== undefined && accessStoreMine_(scope, r[rule.store]));
        });
      }
      return (how === 'display' ? sheet.getDataRange().getDisplayValues() : all).filter(function (r, i) { return pick[i]; });
    };
    var range = function (r, c, n, w) {
      var cut = function (how) { var v = rows(how); return r === undefined ? v : v.slice(r - 1, r - 1 + (n || 1)).map(function (x) { return x.slice(c - 1, c - 1 + (w || 1)); }); };
      return { getValues: function () { return cut(); }, getDisplayValues: function () { return cut('display'); } };
    };
    return { getDataRange: function () { return range(); }, getRange: range, getLastRow: function () { return rows().length; }, getLastColumn: function () { return (rows()[0] || []).length; } };
  } };
}

function scopeTable_() {
  var sh = SpreadsheetApp.openById(tnkProp_('TNK_SS_BRIDGE')).getSheetByName(SCOPE_TAB_);
  if (!sh) throw new Error('ยอดขายรายคนยังไม่พร้อม กรุณาลองใหม่ภายหลัง');
  return sh.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }).map(function (r) { return { key: String(r[0]), name: String(r[1]), area: String(r[2]), updatedAt: String(r[3]), json: String(r[4]) }; });
}

function scopeIsMine_(a, t) {
  if (t.key.charAt(0) !== 'E') return false;
  var k = t.key.slice(2).toUpperCase().split('|'), id = k[0], name = k[1] || '', ids = a.d365.concat(a.code);
  if (a.company ? t.area !== 'TNKI' : a.centers.indexOf(t.area) < 0) return false;
  if (ids.some(function (x) { x = String(x || '').toUpperCase().replace(/\s+/g, ' '); return x && (x === id || x === name); })) return true;
  return a.company && !a.d365.length && /^[A-Za-z]{3,}$/.test(a.first) && name.split(/\s+/)[0] === a.first.toUpperCase();
}

function mySales_(scope) {
  var table = scopeTable_(), mine = table.filter(function (t) { return scopeIsMine_(scope, t); }), months = {};
  mine.forEach(function (t, i) { var m = JSON.parse(t.json); if (!i) { months = m; return; } Object.keys(m).forEach(function (ym) { var a = months[ym], b = m[ym]; if (!a) { months[ym] = b; return; } ['amt', 'qty', 'tgt', 'shops'].forEach(function (k) { if (b[k]) a[k] = (a[k] || 0) + b[k]; });
    ['topShops', 'topItems'].forEach(function (k) { if (b[k]) a[k] = (a[k] || []).concat(b[k]).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 20); }); }); });
  var out = [{ title: 'ยอดขายของฉัน', center: '', updatedAt: mine.length ? mine[0].updatedAt : '', months: months, found: mine.length > 0 }];
  if (scope.company) scope.centers.forEach(function (c) { var t = table.filter(function (x) { return x.key === 'C:' + c; })[0]; out.push({ title: 'ศูนย์ ' + c, center: c, updatedAt: t ? t.updatedAt : '', months: t ? JSON.parse(t.json) : {}, found: !!t }); });
  return out;
}

function mySalesText_(scope) {
  var ym = Utilities.formatDate(new Date(), 'GMT+7', 'yyyyMM'), y = Number(ym.slice(0, 4)), mo = Number(ym.slice(4)), prev = mo === 1 ? (y - 1) + '12' : String(y * 100 + mo - 1);
  var f = function (n) { return Math.round(n || 0).toLocaleString('en-US'); }, label = function (k) { return k.slice(4) + '/' + k.slice(0, 4); }, at = '';
  var line = function (t, k, m) { m = m || {}; return t + ' (' + label(k) + '): ' + f(m.amt) + ' บาท' + (m.tgt ? ' · เป้า ' + f(m.tgt) + ' (' + Math.round(m.amt / m.tgt * 100) + '%)' : ''); };
  return mySales_(scope).map(function (d) {
    at = at || d.updatedAt;
    if (!d.found) return '📊 ' + d.title + '\n' + (d.center ? 'ยังไม่มียอดขายในระบบ' : 'ยังไม่พบยอดขายที่ผูกกับรหัส ' + (scope.code || '-') + ' กรุณาแจ้งผู้ดูแลระบบ');
    return '📊 ' + d.title + '\n' + line('เดือนนี้', ym, d.months[ym]) + '\n' + line('เดือนก่อน', prev, d.months[prev]);
  }).join('\n\n') + (at ? '\n\n🕒 ข้อมูล ณ ' + at : '');
}

// ───────── AdminApproval.js ─────────

function createAdminUrl_(baseUrl, userId, user) {
  var token = Utilities.getUuid(), now = new Date();
  // คอลัมน์ B = TRUE เพื่อไม่ให้เอาไปเปิดหน้าเช็คอิน
  SpreadsheetApp.openById(ssId).getSheetByName("OneTimeSevice").appendRow([token, "TRUE", now, new Date(now.getTime() + ADMIN_LINK_MINUTES * 60000), userId, user.code, user.name, "", "", "ADMIN"]);
  return baseUrl.replace(/\/u\/\d+/, "") + "?page=admin&t=" + token + "&openExternalBrowser=1";
}

function plainText_(v) { return String(v === null || v === undefined ? "" : v).trim().replace(/^[=+\-@\s]+/, "").slice(0, 100); }

// ───────── AutomateReport.js ─────────

function sendMonthlyCompetitorReport_() {
  var ss = SpreadsheetApp.openById(CONFIG_COMPETITOR.SS_ID);
  var sheet = ss.getSheetByName(CONFIG_COMPETITOR.SHEET_NAME);
  
  if (!sheet) {
    console.log("❌ ไม่พบชีต: " + CONFIG_COMPETITOR.SHEET_NAME);
    return;
  }

  // 1. กำหนดช่วงเวลา YTD (ตั้งแต่ 1 ม.ค. ของปีปัจจุบัน จนถึงเวลาที่กดรัน ณ วันนี้)
  var now = new Date();
  var currentYear = now.getFullYear();
  var startDate = new Date(currentYear, 0, 1, 0, 0, 0); // 1 Jan
  var endDate = now; // วันนี้ ตอนนี้

  // ฟอร์แมตวันที่แสดงผล เช่น "1 Jan - 31 Aug 2026"
  var formattedStartDate = "1 Jan";
  var formattedEndDate = Utilities.formatDate(now, "Asia/Bangkok", "dd MMM yyyy");
  var reportPeriodName = formattedStartDate + " - " + formattedEndDate;

  // 2. ดึงข้อมูลและกรองเฉพาะ SalesCode 90070 แบบเจาะจง
  var allData = sheet.getDataRange().getValues();
  if (allData.length <= 1) {
    console.log("⚠️ ชีตไม่มีข้อมูลรายการ");
    return;
  }

  var header = allData[0];
  var filteredRows = [];

  for (var i = 1; i < allData.length; i++) {
    var row = allData[i];
    var timestampVal = row[0]; // คอลัมน์ A (Timestamp)
    var salesCodeVal = String(row[2]).trim().replace(/\.0$/, ''); // คอลัมน์ C (SalesCode)

    // แปลง Timestamp เป็น Object Date
    var rowDate = (timestampVal instanceof Date) ? timestampVal : new Date(timestampVal);

    // 🎯 เงื่อนไข: เช็กรหัสพนักงานตรง 100% + อยู่ในช่วง YTD ถึงปัจจุบัน
    var isSalesMatch = (salesCodeVal === CONFIG_COMPETITOR.TARGET_SALES_CODE);
    var isDateInRange = (!isNaN(rowDate.getTime()) && rowDate >= startDate && rowDate <= endDate);

    if (isSalesMatch && isDateInRange) {
      var clonedRow = row.slice();
      if (clonedRow[0] instanceof Date) {
        clonedRow[0] = Utilities.formatDate(clonedRow[0], "Asia/Bangkok", "dd/MM/yyyy HH:mm");
      }
      filteredRows.push(clonedRow);
    }
  }

  if (filteredRows.length === 0) {
    console.log("ℹ️ ไม่พบข้อมูลของรหัส " + CONFIG_COMPETITOR.TARGET_SALES_CODE + " ในช่วง " + reportPeriodName);
    return;
  }

  // 3. สร้างไฟล์ Spreadsheet ชั่วคราวเพื่อแปลงเป็น Excel
  var fileName = "Competitor_Report_" + CONFIG_COMPETITOR.TARGET_SALES_CODE + "_" + Utilities.formatDate(now, "Asia/Bangkok", "yyyyMMdd");
  var tempSs = SpreadsheetApp.create(fileName);
  var tempId = tempSs.getId();
  var tempSheet = tempSs.getSheets()[0];
  tempSheet.setName("Data");

  // วาง Header และข้อมูลที่กรองแล้ว
  var finalData = [header].concat(filteredRows);
  tempSheet.getRange(1, 1, finalData.length, header.length).setValues(finalData);

  // จัดรูปแบบตารางและปรับความกว้างคอลัมน์
  var headerRange = tempSheet.getRange(1, 1, 1, header.length);
  headerRange.setBackground("#2c3e50").setFontColor("#ffffff").setFontWeight("bold");

  for (var col = 1; col <= header.length; col++) {
    tempSheet.autoResizeColumn(col);
    var currentWidth = tempSheet.getColumnWidth(col);
    tempSheet.setColumnWidth(col, currentWidth + 30);
  }
  SpreadsheetApp.flush();

  // 4. แปลงเป็นไฟล์ Excel (.xlsx)
  var exportUrl = "https://docs.google.com/spreadsheets/d/" + tempId + "/export?format=xlsx";
  var token = ScriptApp.getOAuthToken();
  var response = tnkFetch_(exportUrl, {
    headers: { 'Authorization': 'Bearer ' + token },
    muteHttpExceptions: true
  });
  var blob = response.getBlob().setName(fileName + ".xlsx");

  // 5. จัดข้อความเนื้อหาอีเมลตามรูปแบบที่ระบุ
  var subject = "📊 รายงานสรุปข้อมูล Competitor (" + reportPeriodName + ") - " + CONFIG_COMPETITOR.TARGET_SALES_NAME + " [" + CONFIG_COMPETITOR.TARGET_SALES_CODE + "]";
  
  var body = "สวัสดีครับพี่ยุ่น,\n\n" +
             "ขอนำส่งรายงานสรุปข้อมูล Competitor ประจำรอบ: YTD\n" +
             reportPeriodName + "\n" +
             "👤 คุณ: " + CONFIG_COMPETITOR.TARGET_SALES_NAME + " (รหัส " + CONFIG_COMPETITOR.TARGET_SALES_CODE + ")\n" +
             "📁 จำนวนรายการทั้งหมด: " + filteredRows.length.toLocaleString() + " รายการ\n\n" +
             "เอกสารแนบในรูปแบบไฟล์ Excel (.xlsx) พร้อมใช้งาน\n" +
             "รายละเอียดตามเอกสารแนบ\n\n" +
             "ขอบคุณครับ\n" +
             "มนต์ชัย พงษ์นุ่มกุล";

  var mailOptions = {
    to: CONFIG_COMPETITOR.TO_EMAIL,
    subject: subject,
    body: body,
    attachments: [blob]
  };

  if (CONFIG_COMPETITOR.CC_EMAILS && CONFIG_COMPETITOR.CC_EMAILS.trim() !== "") {
    mailOptions.cc = CONFIG_COMPETITOR.CC_EMAILS;
  }

  MailApp.sendEmail(mailOptions);
  console.log("✅ ส่งอีเมลรายงานสำเร็จ (" + filteredRows.length + " รายการ): " + CONFIG_COMPETITOR.TO_EMAIL);

  // 6. ลบไฟล์ชั่วคราวทิ้ง
  DriveApp.getFileById(tempId).setTrashed(true);
}

// ───────── BLITZ(gs).js ─────────

function getBlitzTrackerData_(selectedMonth, selectedYear) {
  try {
    var now = new Date();
    var selYear = selectedYear || String(now.getFullYear());
    var selMonth = selectedMonth || String(now.getMonth() + 1).padStart(2, '0');

    var blitzSs = tnkOpen_(BLITZ_SS_ID);
    var masterSheet = blitzSs.getSheetByName("BLITZ MASTER");
    if (!masterSheet) return { status: "error", message: "ไม่พบชีต BLITZ MASTER ในไฟล์ BLITZ PROJECT" };
    
    var masterValues = masterSheet.getDataRange().getValues();
    if (masterValues.length <= 1) return { status: "success", blitzProjects: [], visitsMap: {} };

    var mHead = masterValues[0].map(function(h){ return String(h).trim().toLowerCase(); });
    var idxBName = mHead.indexOf("blitz");
    var idxPayer = mHead.indexOf("payer name") !== -1 ? mHead.indexOf("payer name") : mHead.indexOf("payer");
    var idxCoords = mHead.indexOf("พิกัด");

    // 1. อ่านร้านค้าทั้งหมดใน BLITZ MASTER
    var masterStores = [];
    var blitzProjectSet = new Set();

    for (var i = 1; i < masterValues.length; i++) {
      var row = masterValues[i];
      var bName = idxBName !== -1 ? String(row[idxBName] || "").trim() : "";
      var pName = idxPayer !== -1 ? String(row[idxPayer] || "").trim() : "";
      var coords = idxCoords !== -1 ? String(row[idxCoords] || "").trim() : "";
      
      var latLng = parseCoords_(coords);
      if (bName && pName) {
        blitzProjectSet.add(bName);
        
        // ข้ามร้านค้าที่เป็นชื่อเดียวกับโครงการ Blitz (ร้านตั้งต้น)
        if (cleanStoreName_(pName) === cleanStoreName_(bName)) {
          continue;
        }

        masterStores.push({
          blitzProject: bName,
          storeName: pName,
          lat: latLng ? latLng.lat : null,
          lng: latLng ? latLng.lng : null
        });
      }
    }

    var blitzProjectsList = Array.from(blitzProjectSet);

    // 2. อ่านข้อมูลการเช็คอิน DataCheckin
    var activeFetchSsId = (typeof FETCH_SS_ID !== 'undefined') ? FETCH_SS_ID : ((typeof ssId !== 'undefined') ? ssId : tnkProp_('TNK_SS_MAIN'));
    var fetchSs = tnkOpen_(activeFetchSsId);
    var checkinSheet = fetchSs.getSheetByName("DataCheckin");
    var checkinData = checkinSheet ? checkinSheet.getDataRange().getValues() : [];

    var checkinHead = checkinData.length > 0 ? checkinData[0].map(function(h){ return String(h).trim().toLowerCase(); }) : [];
    var cIdxDate = checkinHead.indexOf("date");
    var cIdxPayer = checkinHead.indexOf("payer name") !== -1 ? checkinHead.indexOf("payer name") : checkinHead.indexOf("payer");
    var cIdxCoords = checkinHead.indexOf("พิกัด");
    var cIdxSales = checkinHead.indexOf("sales name");
    var cIdxRemark = checkinHead.indexOf("remark");

    var visitsMap = {};

    for (var c = 1; c < checkinData.length; c++) {
      var cRow = checkinData[c];
      var dStr = String(cRow[cIdxDate] || "").trim();
      if (!dStr) continue;

      var dObj = new Date(dStr);
      if (isNaN(dObj.getTime())) continue;

      var cYear = String(dObj.getFullYear());
      var cMonth = String(dObj.getMonth() + 1).padStart(2, '0');
      var cDay = dObj.getDate();

      if (cYear !== selYear || cMonth !== selMonth) continue;

      var cPayer = cIdxPayer !== -1 ? String(cRow[cIdxPayer] || "").trim() : "";
      var cCoords = cIdxCoords !== -1 ? String(cRow[cIdxCoords] || "").trim() : "";
      var cSales = cIdxSales !== -1 ? String(cRow[cIdxSales] || "").trim() : "";
      var cRemark = cIdxRemark !== -1 ? String(cRow[cIdxRemark] || "").trim() : "";
      var cLatLng = parseCoords_(cCoords);

      var timeStr = Utilities.formatDate(dObj, "GMT+7", "HH:mm");

      for (var m = 0; m < masterStores.length; m++) {
        var mStore = masterStores[m];
        
        // 🟢 [แก้ไขสำคัญ] ถ้าสถานที่เช็คอินดันเป็นชื่อเดียวกับศูนย์กระจายหลัก Blitz -> ตัดทิ้งทันที!
        if (cleanStoreName_(cPayer) === cleanStoreName_(mStore.blitzProject)) {
          continue;
        }

        var isMatch = false;
        var matchReason = ""; // สำหรับเก็บเหตุผลการ Match

        // 1. เช็คด้วยพิกัด GPS
        if (cLatLng && mStore.lat && mStore.lng) {
          var distMeters = calculateDistanceMeters_(cLatLng.lat, cLatLng.lng, mStore.lat, mStore.lng);
          
          if (distMeters <= 300) {
            if (distMeters <= 100) {
              isMatch = true;
              matchReason = "📍 GPS (" + Math.round(distMeters) + "m)";
            } else {
              var simScore = calculateStringSimilarity_(cPayer, mStore.storeName);
              if (simScore >= 0.70) {
                isMatch = true;
                matchReason = "📍 GPS (" + Math.round(distMeters) + "m) + ชื่อเหมือน " + Math.round(simScore * 100) + "%";
              }
            }
          }
        } else if (cPayer && mStore.storeName) {
          // 2. กรณีไม่มี GPS ใช้ชื่อ
          var simScoreFallback = calculateStringSimilarity_(cPayer, mStore.storeName);
          if (simScoreFallback >= 0.85) {
            isMatch = true;
            matchReason = "🔤 ชื่อเหมือน " + Math.round(simScoreFallback * 100) + "%";
          }
        }

        if (isMatch) {
          var projName = mStore.blitzProject;
          if (!visitsMap[projName]) visitsMap[projName] = {};
          if (!visitsMap[projName][cDay]) visitsMap[projName][cDay] = [];

          visitsMap[projName][cDay].push({
            storeName: cPayer || mStore.storeName,
            salesName: cSales || "ไม่ระบุ",
            time: timeStr,
            remark: cRemark || "-",
            matchReason: matchReason // ส่งเหตุผลการ Match ออกไป
          });
          break;
        }
      }
    }

    return {
      status: "success",
      selMonth: selMonth,
      selYear: selYear,
      blitzProjects: TNK_SCOPE_ ? blitzProjectsList.filter(function (p) { return !!visitsMap[p]; }) : blitzProjectsList,   // พนักงานศูนย์เห็นเฉพาะโครงการที่ทีมตัวเองไป
      visitsMap: visitsMap
    };

  } catch (e) {
    return { status: "error", message: e.message };
  }
}

function parseCoords_(str) {
  if (!str) return null;
  var parts = String(str).split(",");
  if (parts.length >= 2) {
    var lat = parseFloat(parts[0].trim());
    var lng = parseFloat(parts[1].trim());
    if (!isNaN(lat) && !isNaN(lng)) return { lat: lat, lng: lng };
  }
  return null;
}

function calculateDistanceMeters_(lat1, lon1, lat2, lon2) {
  var R = 6371e3;
  var rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad;
  var dLon = (lon2 - lon1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function calculateStringSimilarity_(s1, s2) {
  var clean1 = cleanStoreName_(s1);
  var clean2 = cleanStoreName_(s2);
  if (!clean1 || !clean2) return 0;
  if (clean1 === clean2) return 1.0;

  var longer = clean1.length > clean2.length ? clean1 : clean2;
  var shorter = clean1.length > clean2.length ? clean2 : clean1;
  var longerLength = longer.length;
  if (longerLength === 0) return 1.0;

  var editDistance = editDistanceLevenshtein_(longer, shorter);
  return (longerLength - editDistance) / parseFloat(longerLength);
}

function cleanStoreName_(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/(บริษัท|หจก\.|บจก\.|ร้าน|ค้าส่ง|การค้า|สำนักงานใหญ่|\(สำนักงานใหญ่\))/g, "")
    .replace(/\s+/g, "");
}

function editDistanceLevenshtein_(s1, s2) {
  var costs = [];
  for (var i = 0; i <= s1.length; i++) {
    var lastValue = i;
    for (var j = 0; j <= s2.length; j++) {
      if (i == 0) costs[j] = j;
      else {
        if (j > 0) {
          var newValue = costs[j - 1];
          if (s1.charAt(i - 1) != s2.charAt(j - 1))
            newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
          costs[j - 1] = lastValue;
          lastValue = newValue;
        }
      }
    }
    if (i > 0) costs[s2.length] = lastValue;
  }
  return costs[s2.length];
}

function getBlitzReportFlexPayload_() {
  try {
    var now = new Date();
    var selYear = String(now.getFullYear());
    var selMonth = String(now.getMonth() + 1).padStart(2, '0');
    
    // ดึงข้อมูลประมวลผลจากระบบ Tracker
    var data = getBlitzTrackerData_(selMonth, selYear);
    
    var monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    var monthIdx = parseInt(selMonth, 10) - 1;
    var displayMonthYear = (monthIdx >= 0 && monthIdx < 12) ? (monthNames[monthIdx] + " " + selYear) : (selMonth + "/" + selYear);

    var blitzProjects = data.blitzProjects || [];
    var visitsMap = data.visitsMap || {};

    var totalGrandVisits = 0;
    var projectSummaryRows = [];

    // วนลูปคำนวณยอดสรุปแต่ละโครงการ Blitz
    blitzProjects.forEach(function(pName) {
      var pVisits = visitsMap[pName] || {};
      var projectSum = 0;

      for (var d = 1; d <= 31; d++) {
        var list = pVisits[d] || [];
        projectSum += list.length;
      }

      totalGrandVisits += projectSum;

      // เพิ่มบรรทัดแสดงผลรายโครงการ
      projectSummaryRows.push({
        "type": "box",
        "layout": "horizontal",
        "margin": "sm",
        "contents": [
          { "type": "text", "text": "🏪 " + pName, "size": "xs", "color": "#333333", "weight": "bold", "flex": 8, "wrap": true },
          { "type": "text", "text": projectSum + " ครั้ง", "size": "xs", "align": "end", "weight": "bold", "color": "#003399", "flex": 4 }
        ]
      });
      projectSummaryRows.push({ "type": "separator", "margin": "xs" });
    });

    var webAppUrl = tnkPageUrl_("page=blitz");

    // จัดกล่อง Body Contents
    var bodyContents = [
      { "type": "text", "text": "📍 สรุปการเข้าเยี่ยมซ้ำร้านค้าช่วง (Revisit)", "weight": "bold", "size": "xs", "color": "#003399" },
      {
        "type": "box",
        "layout": "horizontal",
        "margin": "md",
        "contents": [
          { "type": "text", "text": "จำนวนโครงการ Blitz:", "size": "xs", "color": "#666666" },
          { "type": "text", "text": blitzProjects.length + " โครงการ", "size": "xs", "align": "end", "weight": "bold" }
        ]
      },
      {
        "type": "box",
        "layout": "horizontal",
        "margin": "xs",
        "contents": [
          { "type": "text", "text": "ยอดเข้าเยี่ยมซ้ำรวม MTD:", "size": "xs", "color": "#666666" },
          { "type": "text", "text": totalGrandVisits + " ครั้ง", "size": "xs", "align": "end", "weight": "bold", "color": "#28A745" }
        ]
      },
      { "type": "separator", "margin": "md" },
      { "type": "text", "text": "📋 ยอดเข้าเยี่ยมแยกตามโครงการ:", "size": "xxs", "color": "#888888", "margin": "md", "weight": "bold" }
    ];

    // แปะรายชื่อโครงการ Blitz
    bodyContents = bodyContents.concat(projectSummaryRows);

    // ปุ่มเปิด Web App
    bodyContents.push({
      "type": "button",
      "action": { "type": "uri", "label": "🌐 เปิดดูตารางติดตามรายวันฉบับเต็ม", "uri": webAppUrl },
      "style": "primary",
      "color": "#003399",
      "margin": "lg",
      "height": "sm"
    });

    var timeText = Utilities.formatDate(now, "GMT+7", "dd/MM/yyyy HH:mm");

    return {
      "type": "flex",
      "altText": "📍 สรุปติดตามกิจกรรม BLITZ (MTD) - " + displayMonthYear,
      "contents": {
        "type": "bubble",
        "size": "mega",
        "header": {
          "type": "box",
          "layout": "vertical",
          "backgroundColor": "#003399",
          "paddingAll": "15px",
          "contents": [
            { "type": "text", "text": "📍 สรุปติดตามกิจกรรม BLITZ", "weight": "bold", "color": "#FFFFFF", "size": "md" },
            { "type": "text", "text": "REVISIT DAILY TRACKER (" + displayMonthYear + ")", "size": "xs", "color": "#D2E3FC", "margin": "xs" }
          ]
        },
        "body": {
          "type": "box",
          "layout": "vertical",
          "paddingAll": "15px",
          "contents": bodyContents
        },
        "footer": {
          "type": "box",
          "layout": "vertical",
          "backgroundColor": "#F8F9FA",
          "paddingAll": "10px",
          "contents": [
            { "type": "text", "text": "🕒 ข้อมูล ณ วันที่: " + timeText + " น.", "size": "xxs", "color": "#888888", "align": "center" },
            { "type": "text", "text": "💡 พิมพ์ 'blitz' เพื่อเรียกดูรายงานสรุปได้ตลอดเวลา", "size": "xxs", "color": "#aaaaaa", "wrap": true, "align": "center", "margin": "xs" }
          ]
        }
      }
    };
  } catch (e) {
    if (typeof Logger !== 'undefined') console.log("💥 [getBlitzReportFlexPayload] Error: " + e.message);
    return {
      "type": "text",
      "text": "⚠️ ไม่สามารถแสดงผลรายงาน Blitz ได้: " + e.message
    };
  }
}

// ───────── Config.js ─────────

function tnkPageUrl_(query) {
  return tnkWebAppUrl_().replace(/\/u\/\d+/, '') + '?' + query + (TNK_LINK_USER_ ? '&t=' + webToken_(TNK_LINK_USER_) : '');
}

function webToken_(user) {
  var cache = CacheService.getScriptCache(), key = 'webt_' + user.uid, token = cache.get(key);
  if (token) return token;
  token = Utilities.getUuid(); var now = new Date();
  SpreadsheetApp.openById(ssId).getSheetByName('OneTimeSevice').appendRow([token, 'TRUE', now, new Date(now.getTime() + 12 * 3600000), user.uid, user.code, user.name, '', '', 'WEB']);
  cache.put(key, token, 18000);
  return token;
}

// ───────── Fetch(gs).js ─────────

function getSalesReportFlexPayload_() {
  try {
    var activeSsId = (typeof ssId !== 'undefined') ? ssId : FETCH_SS_ID;
    var ss = SpreadsheetApp.openById(activeSsId);
    var cacheSheet = ss.getSheetByName("Sales_Cache_DB");
    
    if (!cacheSheet) return null;
    
    var cacheVal = cacheSheet.getRange("A1").getValue();
    if (!cacheVal) return null;
    
    var cacheData = JSON.parse(cacheVal);
    var summary = cacheData.summary || { R1: { target: 0, mtd: 0, rec: 0 }, R2: { target: 0, mtd: 0, rec: 0 } };
    var reps = cacheData.salesRepsAll || cacheData.salesReps || [];

    var now = new Date();
    var selMonth = cacheData.selMonth || String(now.getMonth() + 1).padStart(2, '0');
    var selYear = cacheData.selYear || String(now.getFullYear());
    var monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    var monthIdx = parseInt(selMonth, 10) - 1;
    var displayMonthYear = (monthIdx >= 0 && monthIdx < 12) ? (monthNames[monthIdx] + " " + selYear) : (selMonth + "/" + selYear);

    // 1. คำนวณภาพรวม R1
    var r1Tgt = summary.R1.target || 0;
    var r1Mtd = summary.R1.mtd || 0;
    var r1Pct = r1Tgt > 0 ? ((r1Mtd / r1Tgt) * 100).toFixed(1) : "0.0";

    // 2. คำนวณภาพรวม R2
    var r2Tgt = summary.R2.target || 0;
    var r2Mtd = summary.R2.mtd || 0;
    var r2Pct = r2Tgt > 0 ? ((r2Mtd / r2Tgt) * 100).toFixed(1) : "0.0";

    // 3. รวม Total R1+R2
    var na = summary.NA || { target: 0, mtd: 0 };
    var hasNa = !!(na.target || na.mtd);
    var grandTgt = r1Tgt + r2Tgt + na.target;
    var grandMtd = r1Mtd + r2Mtd + na.mtd;
    var grandRec = (summary.R1.rec || 0) + (summary.R2.rec || 0);
    var grandPct = grandTgt > 0 ? ((grandMtd / grandTgt) * 100).toFixed(1) : "0.0";

    // 4. สร้างการ์ดรายชื่อเซลส์ R1 & R2 แบบ 2 บรรทัด (ตรงตามรูปที่ 2)
    var r1RepContents = [];
    var r2RepContents = [];
    var naRepContents = [];

    reps.forEach(function(s) {
      var tgt = s.target || 0;
      var mtd = s.mtd || 0;
      var pct = tgt > 0 ? ((mtd / tgt) * 100).toFixed(1) : "0.0";
      var shortName = s.region === "NA" ? s.name : (s.name || "").split(" ")[0];

      // บล็อกการ์ดพนักงานขาย 1 คน (มี 2 บรรทัด)
      var repBox = {
        "type": "box",
        "layout": "vertical",
        "margin": "sm",
        "contents": [
          // บรรทัดที่ 1: ชื่อเซลส์ + % Achieved
          {
            "type": "box",
            "layout": "horizontal",
            "contents": [
              { "type": "text", "text": "👤 " + shortName, "size": "xs", "weight": "bold", "color": "#111111", "flex": 8 },
              { "type": "text", "text": pct + "%", "size": "xs", "align": "end", "weight": "bold", "color": "#003399", "flex": 4 }
            ]
          },
          // บรรทัดที่ 2: เป้า (ซ้าย) + ยอดขายจริง (ขวา)
          {
            "type": "box",
            "layout": "horizontal",
            "margin": "xs",
            "contents": [
              { "type": "text", "text": "🎯 เป้า: " + Math.round(tgt).toLocaleString() + " ฿", "size": "xxs", "color": "#777777", "flex": 6 },
              { "type": "text", "text": "💰 ยอดขาย: " + Math.round(mtd).toLocaleString() + " ฿", "size": "xxs", "align": "end", "weight": "bold", "color": "#333333", "flex": 6 }
            ]
          }
        ]
      };

      if (s.region === "R1") {
        r1RepContents.push(repBox);
      } else if (s.region === "R2") {
        r2RepContents.push(repBox);
      } else if (s.region === "NA") {
        naRepContents.push(repBox);
      }
    });

    if (r1RepContents.length === 0) r1RepContents.push({ "type": "text", "text": "- ไม่มีข้อมูลเซลส์ R1 -", "size": "xxs", "color": "#999999" });
    if (r2RepContents.length === 0) r2RepContents.push({ "type": "text", "text": "- ไม่มีข้อมูลเซลส์ R2 -", "size": "xxs", "color": "#999999" });

    var fetchUrl = tnkPageUrl_("page=Fetch");

    // 5. ประกอบร่าง Flex Message
    var bodyContents = [
      // --- Section R1 ---
      {
        "type": "box",
        "layout": "horizontal",
        "contents": [
          { "type": "text", "text": "🟦 กลุ่ม R1 (Region 1)", "weight": "bold", "size": "xs", "color": "#003399" }
        ]
      },
      {
        "type": "box",
        "layout": "horizontal",
        "margin": "xs",
        "contents": [
          { "type": "text", "text": "เป้าหมายรวม:", "size": "xs", "color": "#666666" },
          { "type": "text", "text": Number(r1Tgt).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 2}) + " ฿", "size": "xs", "align": "end", "weight": "bold" }
        ]
      },
      {
        "type": "box",
        "layout": "horizontal",
        "margin": "xs",
        "contents": [
          { "type": "text", "text": "ยอดขายจริงรวม:", "size": "xs", "color": "#666666" },
          { "type": "text", "text": Number(r1Mtd).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 2}) + " (" + r1Pct + "%)", "size": "xs", "align": "end", "weight": "bold", "color": "#003399" }
        ]
      },
      { "type": "text", "text": "📊 ผลงานรายบุคคล (R1):", "size": "xxs", "color": "#888888", "margin": "md", "weight": "bold" }
    ];

    bodyContents = bodyContents.concat(r1RepContents);

    bodyContents.push({ "type": "separator", "margin": "md" });

    // --- Section R2 ---
    bodyContents.push({
      "type": "box",
      "layout": "horizontal",
      "margin": "md",
      "contents": [
        { "type": "text", "text": "🟩 กลุ่ม R2 (Region 2)", "weight": "bold", "size": "xs", "color": "#198754" }
      ]
    });
    bodyContents.push({
      "type": "box",
      "layout": "horizontal",
      "margin": "xs",
      "contents": [
        { "type": "text", "text": "เป้าหมายรวม:", "size": "xs", "color": "#666666" },
        { "type": "text", "text": Number(r2Tgt).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 2}) + " ฿", "size": "xs", "align": "end", "weight": "bold" }
      ]
    });
    bodyContents.push({
      "type": "box",
      "layout": "horizontal",
      "margin": "xs",
      "contents": [
        { "type": "text", "text": "ยอดขายจริงรวม:", "size": "xs", "color": "#666666" },
        { "type": "text", "text": Number(r2Mtd).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 2}) + " (" + r2Pct + "%)", "size": "xs", "align": "end", "weight": "bold", "color": "#198754" }
      ]
    });
    bodyContents.push({ "type": "text", "text": "📊 ผลงานรายบุคคล (R2):", "size": "xxs", "color": "#888888", "margin": "md", "weight": "bold" });

    bodyContents = bodyContents.concat(r2RepContents);

    // --- ยอดที่ยังไม่มีเซลล์ดูแล (รวมอยู่ในยอดรวมด้วย) ---
    if (hasNa && naRepContents.length) {
      bodyContents.push({ "type": "separator", "margin": "md" });
      bodyContents.push({ "type": "text", "text": "⬜ ยังไม่มีเซลล์ดูแล", "weight": "bold", "size": "xs", "color": "#888888", "margin": "md" });
      bodyContents = bodyContents.concat(naRepContents);
    }

    // --- Section TOTAL ---
    bodyContents.push({
      "type": "box",
      "layout": "vertical",
      "backgroundColor": "#E8F0FE",
      "cornerRadius": "8px",
      "paddingAll": "10px",
      "margin": "md",
      "contents": [
        { "type": "text", "text": hasNa ? "🏆 TOTAL R1+R2+ยังไม่ระบุ (รวมทั้งหมด)" : "🏆 TOTAL R1+R2 (รวมทั้งหมด)", "weight": "bold", "size": "xs", "color": "#003399", "align": "center" },
        {
          "type": "box",
          "layout": "horizontal",
          "margin": "xs",
          "contents": [
            { "type": "text", "text": "เป้าหมายรวม:", "size": "xs", "color": "#555555" },
            { "type": "text", "text": Number(grandTgt).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 3}) + " ฿", "size": "xs", "align": "end", "weight": "bold" }
          ]
        },
        {
          "type": "box",
          "layout": "horizontal",
          "margin": "xs",
          "contents": [
            { "type": "text", "text": "ยอดขายจริงรวม:", "size": "xs", "color": "#555555" },
            { "type": "text", "text": Number(grandMtd).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 2}) + " (" + grandPct + "%)", "size": "xs", "align": "end", "weight": "bold", "color": "#003399" }
          ]
        },
        {
          "type": "box",
          "layout": "horizontal",
          "margin": "xs",
          "contents": [
            { "type": "text", "text": "ยอดจด Check-in:", "size": "xs", "color": "#555555" },
            { "type": "text", "text": Number(grandRec).toLocaleString('th-TH', {minimumFractionDigits: 0, maximumFractionDigits: 3}) + " ฿", "size": "xs", "align": "end", "weight": "bold", "color": "#198754" }
          ]
        }
      ]
    });

    // --- Button Link ---
    bodyContents.push({
      "type": "button",
      "action": { "type": "uri", "label": "🌐 เปิดดูตารางรายงานรายเซลส์ฉบับเต็ม", "uri": fetchUrl },
      "style": "primary",
      "color": "#003399",
      "margin": "md",
      "height": "sm"
    });

    return {
      "type": "flex",
      "altText": "📊 สรุปยอดขายทีม GT (MTD) - " + displayMonthYear,
      "contents": {
        "type": "bubble",
        "size": "mega",
        "header": {
          "type": "box",
          "layout": "vertical",
          "backgroundColor": "#003399",
          "paddingAll": "15px",
          "contents": [
            { "type": "text", "text": "📊 สรุปยอดขายทีม GT (MTD)", "weight": "bold", "color": "#FFFFFF", "size": "md" },
            { "type": "text", "text": "TT DIRECT + DISTRIBUTOR (" + displayMonthYear + ")", "size": "xs", "color": "#D2E3FC", "margin": "xs" }
          ]
        },
        "body": {
          "type": "box",
          "layout": "vertical",
          "paddingAll": "15px",
          "contents": bodyContents
        },
        "footer": {
          "type": "box",
          "layout": "vertical",
          "backgroundColor": "#F8F9FA",
          "paddingAll": "10px",
          "contents": [
            { "type": "text", "text": "🕒 คำนวณล่าสุดเมื่อ: " + (cacheData.updatedAt || "-"), "size": "xxs", "color": "#888888", "align": "center" },
            { "type": "text", "text": "💡 พิมพ์ 'ยอดขาย' เพื่อเรียกดูรายงานล่าสุดได้ตลอด 24 ชม.", "size": "xxs", "color": "#aaaaaa", "wrap": true, "align": "center", "margin": "xs" }
          ]
        }
      }
    };

  } catch (e) {
    if (typeof Logger !== 'undefined') console.log("💥 [getSalesReportFlexPayload Error]: " + e.message);
    return null;
  }
}

// ───────── FrequencyVisit.js ─────────

function sendHealthButton_(replyToken, healthUrl) {
  var flexContent = {
    "type": "bubble",
    "body": {
      "type": "box", "layout": "vertical", "spacing": "md",
      "contents": [
        { "type": "text", "text": "📊 Store Health Report", "weight": "bold", "color": "#003399", "size": "md" },
        { "type": "text", "text": "ตรวจสอบสถานะสุขภาพการเยี่ยมร้านค้า และความถี่ตามแผนงานประจำปี 2026", "wrap": true, "size": "sm", "color": "#666666" },
        {
          "type": "button", "style": "primary", "color": "#003399", "margin": "lg", "height": "sm",
          "action": { "type": "uri", "label": "เปิดดูรายงานสุขภาพ", "uri": healthUrl }
        }
      ]
    }
  };

  tnkFetch_(line_endpoint, {
    'headers': { 'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + ACCESS_TOKEN },
    'method': 'post',
    'payload': JSON.stringify({ 
      'replyToken': replyToken, 
      'messages': [{ 'type': 'flex', 'altText': 'รายงานสุขภาพร้านค้า', 'contents': flexContent }] 
    }),
    'muteHttpExceptions': true
  });
}

// ───────── Route.js ─────────

function sendRoutePlanButton_(replyToken, name, url, uid) {
  var finalUrl = url;
  
  var flexContent = {
    "type": "bubble",
    "hero": {
      "type": "image",
      "url": "https://xn--72c5cfqqhl7al.com/tnk/TNKCHECKIN.jpg",
      "size": "full",
      "aspectRatio": "2:1",
      "aspectMode": "fit",
      "backgroundColor": "#FFFFFF"
    },
    "body": {
      "type": "box",
      "layout": "vertical",
      "spacing": "md",
      "contents": [
        { "type": "text", "text": "::: ระบบวางแผนการเข้าเยี่ยม :::", "weight": "bold", "color": "#003399", "size": "sm", "align": "center" },
        { "type": "text", "text": "สวัสดีคุณ " + name, "weight": "bold", "size": "lg", "align": "center" },
        { "type": "text", "text": "จัดการกลุ่มร้านค้า และวางแผนตารางเข้าเยี่ยมรายเดือน", "wrap": true, "size": "xs", "color": "#666666", "align": "center" }
      ]
    },
    "footer": {
      "type": "box",
      "layout": "vertical",
      "contents": [
        {
          "type": "button",
          "style": "primary",
          "color": "#003399",
          "height": "sm",
          "action": {
            "type": "uri",
            "label": "เปิดระบบวางแผน (Route)",
            "uri": finalUrl
          }
        }
      ]
    },
    "styles": {
      "footer": { "separator": true }
    }
  };

  tnkFetch_(line_endpoint, {
    'headers': {
      'Content-Type': 'application/json;charset=UTF-8',
      'Authorization': 'Bearer ' + ACCESS_TOKEN,
    },
    'method': 'post',
    'payload': JSON.stringify({
      'replyToken': replyToken,
      'messages': [{ 'type': 'flex', 'altText': 'ระบบวางแผนเส้นทาง Thanatkorn', 'contents': flexContent }]
    }),
  });
}

function checkPlanStatus_(salesCode, payerCode) {
  try {
    var ss = tnkOpen_(ssId);
    var plannerSheet = ss.getSheetByName("SalesPlanner");
    var routeGroupSheet = ss.getSheetByName("RouteGroups");
    
    if (!plannerSheet || !routeGroupSheet) return "Out of Plan";

    var now = new Date();
    var todayStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
    
    // ดึงข้อมูลทั้งหมด
    var plannerData = plannerSheet.getDataRange().getValues();
    var routeGroups = routeGroupSheet.getDataRange().getValues();

    // แปลงรหัสที่รับมาเป็น String และ Trim ให้เรียบร้อย
    var targetSalesCode = String(salesCode).trim();
    var targetPayerCode = String(payerCode).trim();

    // 1. ค้นหาใน SalesPlanner
    for (var i = 1; i < plannerData.length; i++) {
      var rawDate = plannerData[i][2]; // คอลัมน์ C: วันที่
      
      // --- จุดสำคัญ: ตรวจสอบความถูกต้องของวันที่เพื่อป้องกันสคริปต์หยุดทำงาน ---
      if (!rawDate || isNaN(new Date(rawDate).getTime())) continue; 

      var planDate = Utilities.formatDate(new Date(rawDate), "GMT+7", "yyyy-MM-dd");
      var planSalesCode = String(plannerData[i][1]).trim(); // คอลัมน์ B: Sales Code
      
      // ถ้าวันที่และรหัสพนักงานตรงกัน
      if (planDate === todayStr && planSalesCode === targetSalesCode) {
        var targetId = String(plannerData[i][4]).trim(); // คอลัมน์ E: TargetID (RouteID)

        // 2. ค้นหาใน RouteGroups: ต้องตรง RouteID, ตรงรหัสร้าน และสถานะต้องเป็น ON
        var isInRoute = routeGroups.some(function(row) {
          var routeIdMatch = String(row[0]).trim() === targetId;
          var payerCodeMatch = String(row[2]).trim() === targetPayerCode;
          var statusIsOn = String(row[5]).trim().toUpperCase() === "ON"; // คอลัมน์ F: Status
          
          return routeIdMatch && payerCodeMatch && statusIsOn;
        });

        if (isInRoute) return "Plan"; // ถ้าเจอครบทุกเงื่อนไข ถือว่าตามแผน
      }
    }
    
    return "Out of Plan"; // วนลูปจนจบแล้วไม่เจอ
    
  } catch (e) {
    console.error("Error in checkPlanStatus: " + e.message);
    return "Out of Plan"; // หากเกิด Error ให้คืนค่า Out of Plan ไว้ก่อนเพื่อให้ระบบทำงานต่อได้
  }
}

function getPlanSiblings_(salesCode, currentPayerCode) {
  var ss = tnkOpen_(ssId);
  var plannerSheet = ss.getSheetByName("SalesPlanner");
  var routeSheet = ss.getSheetByName("RouteGroups");
  var custSheet = ss.getSheetByName("CustomerData");
  
  if (!plannerSheet || !routeSheet) return [];

  var now = new Date();
  var todayStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
  var plannerData = plannerSheet.getDataRange().getValues();
  var targetRouteId = "";
  
  // 1. ค้นหา RouteID ของวันนี้สำหรับ Sales คนนี้
  for (var i = 1; i < plannerData.length; i++) {
    if (!plannerData[i][2]) continue;
    var d = Utilities.formatDate(new Date(plannerData[i][2]), "GMT+7", "yyyy-MM-dd");
    if (d === todayStr && String(plannerData[i][1]).trim() === String(salesCode).trim()) {
      targetRouteId = String(plannerData[i][4]).trim();
      break;
    }
  }
  
  if (!targetRouteId) return [];

  // 2. ดึงรหัสร้านค้าทั้งหมดใน RouteID นั้น (ยกเว้นร้านที่กำลังเช็คอินอยู่)
  var routeData = routeSheet.getDataRange().getValues();
  var codesInRoute = [];
  var othItemsMap = {}; // ตัวเก็บรายชื่อ OTH โดยเฉพาะ

  routeData.forEach(row => {
    if (String(row[0]).trim() === targetRouteId) {
      var itemCode = String(row[2]).trim(); // Col C = รหัสร้านค้า / OTH
      
      // ข้ามร้านที่กำลังเช็คอินอยู่ปัจจุบัน
      if (itemCode !== String(currentPayerCode).trim() && itemCode !== "") {
        codesInRoute.push(itemCode);
        
        // 🟢 ถ้าเป็น OTH ให้สกัดชื่อกิจกรรมเก็บไว้ก่อน
        if (itemCode.startsWith("OTH-")) {
          var parts = itemCode.split("::");
          var othName = parts.length > 1 ? "[OTH] " + parts[1] : itemCode;
          othItemsMap[itemCode] = othName;
        }
      }
    }
  });

  if (codesInRoute.length === 0) return [];

  // 3. แมปชื่อร้านค้าจาก CustomerData (สำหรับร้านค้าปกติ)
  var siblings = [];
  
  // 🟢 3.1 ยัด OTH เข้าไปในกลุ่ม Siblings ก่อนทันที (เพราะไม่ต้องหาใน CustomerData)
  for (var othCode in othItemsMap) {
    siblings.push({ code: othCode, name: othItemsMap[othCode] });
  }

  // 🟢 3.2 ค้นหาชื่อสำหรับร้านค้าปกติจาก CustomerData
  if (custSheet) {
    var custData = custSheet.getDataRange().getValues();
    custData.forEach(row => {
      var cCode = String(row[1]).trim(); // Col B = Customer Code
      var cName = String(row[2]).trim(); // Col C = Customer Name
      
      // ถ้าตรงกับรหัสในแผน และไม่ใช่อันที่เพิ่มไปแล้ว
      if (codesInRoute.indexOf(cCode) !== -1 && !siblings.some(s => s.code === cCode)) {
        siblings.push({ code: cCode, name: cName }); 
      }
    });
  }

  // คืนค่าสูงสุด 5 รายการตามเดิม
  return siblings.slice(0, 5); 
}

function sendPortalButton_(replyToken) {
  sendLineFlexMessage_(replyToken, { 'type': 'flex', 'altText': 'หน้ารวมระบบ TNK', 'contents': { 'type': 'bubble', 'body': { 'type': 'box', 'layout': 'vertical', 'spacing': 'md', 'contents': [
    { 'type': 'text', 'text': '🗂️ หน้ารวมระบบ TNK', 'weight': 'bold', 'color': '#003399' },
    { 'type': 'text', 'text': 'ลิงก์นี้เป็นของคุณคนเดียว ใช้ได้ถึง 12 ชั่วโมง ห้ามส่งต่อ', 'size': 'sm', 'wrap': true, 'color': '#666666' },
    { 'type': 'button', 'style': 'primary', 'color': '#003399', 'action': { 'type': 'uri', 'label': 'เปิดหน้ารวม', 'uri': tnkPageUrl_('page=portal') } }] } } });
}

function sendHelpMenu_(replyToken) {
  // 🟢 ลิงก์สไลด์คู่มือการใช้งาน
  var manualUrl = tnkProp_('TNK_MANUAL_URL', tnkWebAppUrl_() + '?page=manual');

  var flex = {
    "type": "bubble",
    "header": {
      "type": "box", "layout": "vertical", "backgroundColor": "#003399",
      "contents": [
        { "type": "text", "text": "💡 คู่มือการใช้งาน (Sales)", "weight": "bold", "color": "#FFFFFF", "size": "md" }
      ]
    },
    "body": {
      "type": "box", "layout": "vertical", "spacing": "md",
      "contents": [
        {
          "type": "box", "layout": "vertical", "margin": "sm", "spacing": "xs",
          "contents": [
            { "type": "text", "text": "📍 1. ระบบเช็คอินเข้าพบลูกค้า", "weight": "bold", "size": "sm", "color": "#111111" },
            { "type": "text", "text": "พิมพ์: C [รหัสร้าน] [ชื่อร้าน]", "size": "xs", "color": "#666666", "wrap": true },
            { "type": "text", "text": "ตัวอย่าง: C 1234 นครปฐมไพศาล", "size": "xs", "color": "#003399", "wrap": true }
          ]
        },
        { "type": "separator", "margin": "md" },
        {
          "type": "box", "layout": "vertical", "margin": "md", "spacing": "xs",
          "contents": [
            { "type": "text", "text": "🗺️ 2. ตรวจสอบ/วางแผนเข้าเยี่ยม", "weight": "bold", "size": "sm", "color": "#111111" },
            { "type": "text", "text": "(เช็คแผนรายวัน & จัดแพลนล่วงหน้ารายเดือน)", "size": "xs", "color": "#888888", "wrap": true },
            { "type": "text", "text": "พิมพ์: plan หรือ แผน", "size": "xs", "color": "#666666", "wrap": true }
          ]
        },
        { "type": "separator", "margin": "md" },
        {
          "type": "box", "layout": "vertical", "margin": "md", "spacing": "xs",
          "contents": [
            { "type": "text", "text": "🔥 3. เช็คโปรโมชั่นประจำเดือน", "weight": "bold", "size": "sm", "color": "#111111" },
            { "type": "text", "text": "พิมพ์: pro หรือ โปร", "size": "xs", "color": "#666666", "wrap": true }
          ]
        },
        { "type": "separator", "margin": "md" },
        {
          "type": "box", "layout": "vertical", "margin": "md", "spacing": "xs",
          "contents": [
            { "type": "text", "text": "📝 4. ลงทะเบียนเข้าใช้งานระบบ", "weight": "bold", "size": "sm", "color": "#111111" },
            { "type": "text", "text": "พิมพ์: reg [รหัสเซลล์] [ชื่อ] [นามสกุล]", "size": "xs", "color": "#666666", "wrap": true }
          ]
        },
        { "type": "separator", "margin": "md" },
        { "type": "text", "text": "🗂️ เปิดทุกระบบและรายงาน พิมพ์: portal", "size": "xs", "color": "#666666", "wrap": true, "margin": "md" },
        {
          "type": "button",
          "style": "secondary",
          "color": "#e2e8f0",
          "height": "sm",
          "margin": "md",
          "action": { "type": "uri", "label": "📖 เปิดอ่านคู่มือฉบับเต็ม", "uri": manualUrl }
        }
      ]
    }
  };
  
  tnkFetch_(line_endpoint, {
    'headers': { 'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + ACCESS_TOKEN },
    'method': 'post',
    'payload': JSON.stringify({ 
      'replyToken': replyToken, 
      'messages': [{ 'type': 'flex', 'altText': 'คู่มือการใช้งานระบบเช็คอิน', 'contents': flex }] 
    }),
    'muteHttpExceptions': true
  });
}

// ───────── code.js ─────────

function tnkDoPost_(e) {
  var ss = SpreadsheetApp.openById(ssId);
  var trackSheet = ss.getSheetByName("Track");
  TNK_SCOPE_ = null;
  
  try {
    var requestJSON = e.postData.contents;
    if (!requestJSON) return;
    var json = JSON.parse(requestJSON);
    if (!json.events || json.events.length === 0) return;

    var eventObj = json.events[0];
    if (eventObj.type !== "message" || eventObj.message.type !== "text") return;

    var reply_token = eventObj.replyToken;
    var userId = eventObj.source.userId;
    var userMessage = eventObj.message.text.trim();

    // ==========================================
    // 🟢 กติกาการสั่งบอท
    //   • แชทกลุ่ม/ห้อง : ต้องขึ้นต้นด้วย "/" จึงจะถือว่าสั่งบอท (ข้อความคุยกันเองไม่มี "/" บอทจะเงียบและไม่บันทึก)
    //   • แชท 1:1      : ไม่ต้องมี "/" (ถ้าพิมพ์ "/" นำหน้าก็ใช้ได้เหมือนกัน)
    // ==========================================
    var chatType = eventObj.source.type;                       // "user" | "group" | "room"
    var inGroupChat = (chatType === "group" || chatType === "room");
    var hasSlash = /^[\/／]/.test(userMessage);
    if (inGroupChat && !hasSlash) {
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }
    if (hasSlash) userMessage = userMessage.replace(/^[\/／]\s*/, "");

        // บันทึก Log เข้าชีท Track
    if (trackSheet) {
      /* บันทึกแชทอยู่ที่ chatlog.gs */
    }

    
    // ==========================================
    // 🟢 เพิ่ม LOGIC จัดการการพิมพ์ผิด (พิมพ์ติดกัน)
    // ==========================================
    // 1. ดักเคส CX, Cx, C X, CXร้าน (ลืมเว้นวรรคตัว X) -> บังคับแก้เป็น "C X [ชื่อร้าน]"
    if (/^[cC]\s*[xX]\s*/.test(userMessage)) {
      userMessage = userMessage.replace(/^[cC]\s*[xX]\s*/, "C X ");
    } 
    // 2. ดักเคสพิมพ์ C ติดกับรหัสร้าน เช่น C1234 นครปฐม -> บังคับแก้เป็น "C 1234 นครปฐม"
    else if (/^[cC]\s*([a-zA-Z0-9.-]+)\s+/.test(userMessage)) {
      userMessage = userMessage.replace(/^[cC]\s*([a-zA-Z0-9.-]+)\s+/, "C $1 ");
    }

    var userCommand = userMessage.split(/\s+/);
    var cmd = userCommand[0].toLowerCase();

    // 🟢 คำสั่ง id (ใช้ได้ทุกคน แม้ยังไม่ลงทะเบียน): แชท 1:1 → User ID ของตัวเอง, ในกลุ่ม (/id) → Group ID
    if (cmd === "id" || cmd === "ไอดี") {
      var idText;
      if (inGroupChat) {
        idText = "🆔 " + (chatType === "group" ? "Group ID" : "Room ID") + " ของแชทนี้:\n" + (eventObj.source.groupId || eventObj.source.roomId);
      } else {
        idText = userId ? "🆔 User ID ของคุณ:\n" + userId : "❌ ไม่พบ User ID ของบัญชีนี้";
      }
      sendLineMessage_(reply_token, idText);
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }

    // ดึงข้อมูล User & Check สิทธิ์
    var userSheet = ss.getSheetByName("userId");
    var userData = userSheet.getDataRange().getValues();
    var currentUser = null;

    for (var i = 1; i < userData.length; i++) {
      // ปรับให้เทียบแบบ String และตัดช่องว่างเพื่อความแม่นยำ
      if (String(userData[i][0]).trim() === userId) {
        currentUser = { 
          code: String(userData[i][1]).trim(), 
          name: userData[i][2], 
          role: userData[i][4] 
        };
        TNK_SCOPE_ = accessScope_(userId, accessOf_(userData[i]));   // รายงานต่อจากนี้เห็นเท่าที่คนนี้มีสิทธิ์ (Access.js)
        break;
      }
    }
    // ลิงก์หน้าเว็บในการ์ดเป็นของคนที่พิมพ์ จึงแนบเฉพาะแชทส่วนตัว
    TNK_LINK_USER_ = (currentUser && !inGroupChat) ? { uid: userId, code: currentUser.code, name: currentUser.name } : null;
        // 🟢 1. CASE: SALES MTD REPORT (ยอดขาย) - ดักขึ้นมาก่อนเคสอื่น
    if (["ยอดขาย", "sales", "target", "รายงานยอดขาย", "ยอดขายจริง"].indexOf(cmd) !== -1) {
      if (!currentUser) { 
        sendLineMessage_(reply_token, "❌ คุณยังไม่ได้ลงทะเบียน กรุณาพิมพ์: ลงทะเบียน [รหัส] [ชื่อ] [นามสกุล]"); 
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }
      
      try {
        if (TNK_SCOPE_) {
          sendLineMessage_(reply_token, mySalesText_(TNK_SCOPE_) + (TNK_LINK_USER_ ? "\n\nดูรายละเอียด: " + tnkPageUrl_("page=fetch") : ""));
          return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
        }
        var salesFlex = getSalesReportFlexPayload_();
        if (salesFlex) {
          sendLineFlexMessage_(reply_token, salesFlex);
        } else {
          sendLineMessage_(reply_token, "❌ ไม่สามารถดึงรายงานยอดขายได้ในขณะนี้");
        }
      } catch (errSales) {
       if (typeof Logger !== 'undefined') console.log("❌ Error in Sales Report: " + errSales.message);
        sendLineMessage_(reply_token, "⚠️ เกิดข้อผิดพลาดในการประมวลผลยอดขาย: " + errSales.message);
      }
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }

       // 🟢 CASE: BLITZ REVISIT REPORT ( blitz ) - ดักสั่งรายงานสรุป Blitz
   if (["blitz", "สรุปblitz", "สรุป blitz", "รายงานblitz", "รายงาน blitz", "ติดตามblitz", "ติดตาม blitz"].indexOf(cmd) !== -1 || ["blitz", "สรุป blitz", "รายงาน blitz", "ติดตาม blitz"].indexOf(userMessage.toLowerCase()) !== -1) {
     if (!currentUser) {
       sendLineMessage_(reply_token, "❌ คุณยังไม่ได้ลงทะเบียน กรุณาพิมพ์: ลงทะเบียน [รหัส] [ชื่อ] [นามสกุล]");
       return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
     }
     
     try {
       var blitzFlex = getBlitzReportFlexPayload_();
       if (blitzFlex) {
         sendLineFlexMessage_(reply_token, blitzFlex);
       } else {
         sendLineMessage_(reply_token, "❌ ไม่สามารถดึงรายงาน Blitz ได้ในขณะนี้");
       }
     } catch (errBlitz) {
       if (typeof Logger !== 'undefined') console.log("❌ Error in Blitz Report: " + errBlitz.message);
       sendLineMessage_(reply_token, "⚠️ เกิดข้อผิดพลาดในการประมวลผล Blitz: " + errBlitz.message);
     }
     return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
   }
   
    // 🟢 CASE: COMPETITOR REPORT (รีพอทพี่ยุ่น / Report Pyoon)
    var isPyoonReport = /(รีพอ[รท่]{1,3}|รายงาน|report|competitor)\s*(พี่|p['\s]?)?\s*(ยุ่น|pyoon)/i.test(userMessage) || 
                        /(พี่|p['\s]?)?\s*(ยุ่น|pyoon)\s*(รีพอ[รท่]{1,3}|รายงาน|report|competitor)/i.test(userMessage);

    if (isPyoonReport) {
      if (!currentUser) {
        sendLineMessage_(reply_token, "❌ คุณยังไม่ได้ลงทะเบียน กรุณาพิมพ์: ลงทะเบียน [รหัส] [ชื่อ] [นามสกุล]");
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }

      if (TNK_SCOPE_) {
        sendLineMessage_(reply_token, "🔐 รายงานนี้ใช้ได้เฉพาะผู้ดูแลระบบครับ");
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        sendMonthlyCompetitorReport_();
        sendLineMessage_(reply_token, "📊 ระบบกำลังประมวลผลและส่งรายงานสรุปคู่แข่ง (พี่ยุ่น) ให้เรียบร้อยแล้วครับ");
      } catch (errComp) {
        if (typeof Logger !== 'undefined') console.log("❌ Error in Competitor Report: " + errComp.message);
        sendLineMessage_(reply_token, "⚠️ เกิดข้อผิดพลาดในการส่งรายงาน: " + errComp.message);
      }
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }



    // --- CASE 1: CHECK-IN (C) ---
    var checkinKeywords = ["เช็คอิน", "checkin", "c", "เชคอิน"];
    if (checkinKeywords.indexOf(cmd) !== -1) {
      if (!currentUser) { 
        sendLineMessage_(reply_token, "❌ คุณยังไม่ได้ลงทะเบียน กรุณาพิมพ์: ลงทะเบียน [รหัส] [ชื่อ] [นามสกุล]"); 
        return; 
      }
      
      try {
        // 1. ค้นหาข้อมูลร้านค้า (Fuzzy Search)
        var matchedResult = findCustomerFuzzy_(userCommand[1] || "", (userCommand.slice(2).join(" ")).trim());
        
        // 2. ตรวจสอบสถานะแผนงาน
        var planStatus = checkPlanStatus_(currentUser.code, matchedResult.code); 
        var planLabel = !matchedResult.code ? "📍 เลือกร้านได้ในหน้าเช็คอิน" : (planStatus === "Plan") ? "✅ เช็คอินตามแผนงาน" : "⚠️ เช็คอินนอกแผนงาน";

        // 3. ดึงรายชื่อร้านค้า "อื่นๆ" (Suggestion) - ป้องกัน Error ด้วยการใส่ || []
        var siblings = getPlanSiblings_(currentUser.code, matchedResult.code) || [];

        // 4. สร้าง Token
        var linkToken = createLinkToken_(userId, currentUser.code, currentUser.name, matchedResult.code, encodeURIComponent(matchedResult.name), planStatus);

        // 🟢 5. [สปีดเทอร์โบ] คำนวณจำนวนร้านที่เช็คอินวันนี้ (อ่านจากล่างขึ้นบน)
        var checkinSheet = ss.getSheetByName("DataCheckin");
        var todayStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
        var todayCount = 0;
        
        if (checkinSheet) {
          var cData = checkinSheet.getDataRange().getValues();
          
          // ลูปจากบรรทัดสุดท้าย ถอยหลังขึ้นไป (i--)
          for (var c = cData.length - 1; c >= 1; c--) {
            var cellValue = cData[c][0];
            if (!cellValue) continue; // ถ้าช่องวันที่ว่าง ให้ข้ามไปก่อน
            
            var rowDate = (cellValue instanceof Date) 
              ? Utilities.formatDate(cellValue, "GMT+7", "yyyy-MM-dd") 
              : String(cellValue).substring(0, 10);
            
            // ถ้าเป็นของวันนี้ และรหัสเซลล์ตรงกัน ให้นับเพิ่ม
            if (rowDate === todayStr) {
              var rowSalesCode = String(cData[c][2]).trim(); // Col C = Sales Code
              if (rowSalesCode === currentUser.code) {
                todayCount++;
              }
            } 
            // 🛑 ทริคความไว: ถ้าเจอวันที่น้อยกว่าวันนี้ (ของเมื่อวาน) ให้ "หยุด" ทันที ไม่ต้องหาต่อแล้ว!
            else if (rowDate < todayStr) {
              break; 
            }
          }
        }

        // 5. ส่ง Flex Message
        sendFlexCheckin_(reply_token, currentUser.name, matchedResult.code, matchedResult.name, linkToken, planLabel, siblings, userId, todayCount);
        
      } catch (innerError) {
        // ถ้า Logic ภายในพัง (เช่น Flex พัง) ให้ส่งข้อความแจ้งเตือนพนักงาน
        if (typeof Logger !== 'undefined') console.log("❌ Error in C-Case: " + innerError.message);
        sendLineMessage_(reply_token, "⚠️ ระบบขัดข้องชั่วคราว แต่ได้สร้างลิงก์เช็คอินให้ท่านแล้ว: " + (linkToken || "กำลังสร้าง..."));
      }
    }

    // --- CASE 2: REGISTER (REG) ---
    else if (["reg", "register", "ลงทะเบียน"].indexOf(cmd) !== -1) {
      if (currentUser) {
        if (currentUser.role === "Admin") {
          if (inGroupChat) {
            sendLineMessage_(reply_token, "🔐 ลิงก์อนุมัติเป็นของผู้ดูแลแต่ละคน กรุณาพิมพ์ reg ในแชทส่วนตัวกับบอทครับ");
          } else {
            sendAdminLink_(reply_token, createAdminUrl_(tnkWebAppUrl_(), userId, currentUser));
          }
        } else {
          var alreadyMsg = "✅ บัญชีของท่านได้รับการลงทะเบียนเรียบร้อยแล้ว\n" +
                           "รหัสพนักงาน: " + currentUser.code + "\n" +
                           "ชื่อ: " + currentUser.name + "\n\n" +
                           "คุณสามารถพิมพ์ 'C' เพื่อเริ่มใช้งานระบบเช็คอินได้ทันทีครับ";
          sendLineMessage_(reply_token, alreadyMsg);
        }
      } else {
        var sCode = userCommand[1]; 
        var sName = userCommand[2]; 
        var sLastName = userCommand[3];
        if (!sCode || !sName || !sLastName) {
          sendLineMessage_(reply_token, "❌ ข้อมูลไม่ครบถ้วน\nกรุณาพิมพ์: ลงทะเบียน [รหัสพนักงาน] [ชื่อ] [นามสกุล]");
        } else {
          handlePendingRegistration_(reply_token, userId, sCode, sName, sLastName);
        }
      }
    }

    // --- CASE: GET GROUP ID (ดึงข้อมูลกลุ่มแบบเงียบๆ) ---
    else if (["getgroupid", "groupid"].indexOf(cmd) !== -1) {
      var sourceType = eventObj.source.type;
      
      // ทำงานเฉพาะตอนพิมพ์ในกลุ่มหรือห้องแชท
      if (sourceType === "group" || sourceType === "room") {
        var groupId = eventObj.source.groupId || eventObj.source.roomId;
        var groupName = "Unknown (หรือเป็น Room)";
        
        // ลองพยายามดึงชื่อกลุ่มผ่าน LINE API (ใช้ได้เฉพาะแบบ Group)
        if (sourceType === "group") {
          try {
            var groupUrl = "https://api.line.me/v2/bot/group/" + groupId + "/summary";
            var response = tnkFetch_(groupUrl, {
              "headers": { "Authorization": "Bearer " + ACCESS_TOKEN },
              "muteHttpExceptions": true
            });
            if (response.getResponseCode() === 200) {
              var groupInfo = JSON.parse(response.getContentText());
              groupName = groupInfo.groupName;
            }
          } catch(e) {}
        }

        var logMessage = "📌 ชื่อกลุ่ม: " + groupName + " | ID: " + groupId;

        // 1. บันทึกลง Logger หลังบ้าน
        if (typeof Logger !== 'undefined') {
          console.log(logMessage + " | สั่งโดย: " + (currentUser ? currentUser.name : userId));
        }

        // 2. แอบจดลงชีต Track (คอลัมน์ E จะเก็บชื่อและ ID ไว้ให้ไปก๊อปปี้ง่ายๆ)
        /* บันทึกแชทอยู่ที่ chatlog.gs */
      }
      
      // ส่ง 200 OK กลับไปให้ LINE ทันที โดยไม่ใช้ sendLineMessage_ (บอทจะเงียบกริบ)
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }

// --- CASE 3: ROUTE PLANNER (ROUTE) (.gs in visit_report) ---
    else if (["route", "plan", "แผน", "เส้นทาง", "planner", "workplan", "routeplan", "วางแผนงาน", "แผนงาน", "วางแผน"].indexOf(cmd) !== -1) {
      if (!currentUser) {
        sendLineMessage_(reply_token, "❌ คุณยังไม่ได้ลงทะเบียนเข้าใช้งานระบบครับ");
        return;
      }
      var routeUrl = tnkPageUrl_("page=route");
      sendRoutePlanButton_(reply_token, currentUser.name, routeUrl, userId);
    }

    // --- CASE: หน้ารวมระบบ (portal) ---
    else if (["portal", "พอร์ทัล", "หน้ารวม"].indexOf(cmd) !== -1) {
      if (!currentUser) sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนครับ");
      else if (inGroupChat) sendLineMessage_(reply_token, "🔐 ลิงก์เป็นของแต่ละคน กรุณาพิมพ์ portal ในแชทส่วนตัวกับบอทครับ");
      else sendPortalButton_(reply_token);
    }

    // --- CASE 4: PROMOTION (PRO) ---
    else if (["pro", "promotion", "โปร", "โปรโมชัน", "โปรโมชั่น", "โปรเดือนนี้"].indexOf(cmd) !== -1) {
      if (!currentUser) { 
        sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนครับ"); 
        return; 
      }
      // เรียกใช้ฟังก์ชันส่งโปรโมชั่น
      sendLatestPromotion_(reply_token);
    }
// --- แก้ไขส่วน CASE: HEALTH ใน doPost ---
else if (["health", "สุขภาพ", "frequency", "freq"].indexOf(cmd) !== -1) {
  if (!currentUser) { 
    sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนครับ"); 
    return; 
  }
  
  var healthUrl = tnkPageUrl_("page=health");
  
  // ✅ เปลี่ยนจากส่งข้อความธรรมดา เป็นส่งปุ่ม Flex Message แทน
  sendHealthButton_(reply_token, healthUrl);
}

// --- CASE 5: ทดสอบ WEEKLY BRIEF (ผ่านกลุ่ม) ---
    else if (["สรุปสัปดาห์", "weekly", "สรุปประจำสัปดาห์"].indexOf(cmd) !== -1) {
      if (!currentUser) {   // ในกลุ่มก็ต้องลงทะเบียน ไม่งั้นไม่รู้ว่าเป็นคนของศูนย์ไหน
        sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนครับ");
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }
      // 🟢 ต้องไปดึงข้อมูลจริงมาก่อน แล้วค่อยส่งเข้าฟังก์ชันสร้าง Flex
      var stats = getWeeklyTeamStats_();
      var flexContent = buildWeeklyBriefFlex_(stats);
      
      var messages = [{ "type": "flex", "altText": "🏆 สรุปผลงานทีมประจำสัปดาห์", "contents": flexContent }];
      
      var sourceType = eventObj.source.type;
      if (sourceType === "group" || sourceType === "room") {
        var groupId = eventObj.source.groupId || eventObj.source.roomId;
        messages.push({
          "type": "text",
          "text": "📌 แอดมิน: ใช้ ID นี้สำหรับ TARGET_GROUP_ID ได้ครับ\n" + groupId
        });
      }

      tnkFetch_(line_endpoint, {
        "headers": { "Content-Type": "application/json", "Authorization": "Bearer " + ACCESS_TOKEN },
        "method": "post",
        "payload": JSON.stringify({ "replyToken": reply_token, "messages": messages }),
        "muteHttpExceptions": true
      });
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }
// --- CASE: MY AREA (เช็คพื้นที่ของฉัน) ---
    else if (["เช็ครายละเอียดพื้นที่ของฉัน", "เป้าหมายของฉัน", "พื้นที่ของฉัน"].indexOf(cmd) !== -1) {
      if (!currentUser) { 
        sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนใช้งานครับ"); 
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }
      var myAreaUrl = tnkPageUrl_("page=myarea");
      
      // ส่งปุ่ม
      sendMyAreaButton_(reply_token, currentUser.name, myAreaUrl);
      
      // 🟢 เพิ่มบรรทัดนี้: บอก LINE ว่าได้รับคำสั่งแล้ว
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }

// --- CASE 6: WEEKLY 2 (Performance All) ---
    else if (["weekly2", "งานรายบุคคล"].indexOf(cmd) !== -1) {
      if (!currentUser) {   // ในกลุ่มก็ต้องลงทะเบียน ไม่งั้นไม่รู้ว่าเป็นคนของศูนย์ไหน
        sendLineMessage_(reply_token, "❌ กรุณาลงทะเบียนก่อนครับ");
        return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
      }
      var stats2 = getWeekly2Stats_();
      var flexContent2 = buildWeekly2Flex_(stats2);
      var messages2 = [{ "type": "flex", "altText": "📊 อัปเดตผลงานรายบุคคล", "contents": flexContent2 }];
      
      var sourceType2 = eventObj.source.type;
      if (sourceType2 === "group" || sourceType2 === "room") {
        var groupId2 = eventObj.source.groupId || eventObj.source.roomId;
        messages2.push({ "type": "text", "text": "📌 แอดมิน: ใช้ ID นี้สำหรับ TARGET_GROUP_ID ได้ครับ\n" + groupId2 });
      }

      tnkFetch_(line_endpoint, {
        "headers": { "Content-Type": "application/json", "Authorization": "Bearer " + ACCESS_TOKEN },
        "method": "post",
        "payload": JSON.stringify({ "replyToken": reply_token, "messages": messages2 }),
        "muteHttpExceptions": true
      });
      return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
    }

  } catch (err) {
    // ดักจับ Error ภาพรวม
    if (typeof Logger !== 'undefined') console.log("❌ [CRITICAL ERROR] " + err.message);
  }

  var helpKeywords = ["help", "วิธีใช้", "เมนู", "คู่มือ"];
  if (helpKeywords.indexOf(cmd) !== -1) {
    sendHelpMenu_(reply_token);
    return;
  }

  return ContentService.createTextOutput(JSON.stringify({ok: true})).setMimeType(ContentService.MimeType.JSON);
}

function cleanDbText_(text) {
  if (!text) return "";
  return text.toString()
    // ลบคำทางการ และเพิ่มคำว่า "สำนักงานใหญ่" เข้าไปในลิสต์คำขยะ
    .replace(/บริษัท|บจก\.|จำกัด|หจก\.|ห้างหุ้นส่วน|มหาชน|บมจ\.|สาขาที่|สาขา|ร้าน|สำนักงานใหญ่|\(\d+\)/g, "")
    // 🔥 ลบเครื่องหมาย จุด(.) วงเล็บ() และ ขีด(-) ออกให้หมด
    .replace(/[\.\(\)\-]/g, "")
    // ตัดช่องว่าง
    .replace(/\s+/g, "") 
    .toLowerCase();
}

function findCustomerFuzzy_(inputCode, inputName) {
  const ss = tnkOpen_(ssId);
  const sheet = ss.getSheetByName("CustomerData");
  const lastRow = sheet.getLastRow();
  
  let bestMatch = { code: inputCode, name: inputName, score: 0 };
  
  let cleanCode = (inputCode || "").trim().toLowerCase();
  let rawSearchTerm = "";
  
  if (cleanCode === "x" || cleanCode === "") {
    rawSearchTerm = (inputName || "").trim();
  } else {
    rawSearchTerm = ((inputCode || "") + " " + (inputName || "")).trim();
  }
  
  if(!rawSearchTerm) return bestMatch;
  
  // ล้างคำขยะและอักขระพิเศษออกจากคำค้นหา (ใช้ของเดิม 100%)
  let cleanKeyword = rawSearchTerm.replace(/บริษัท|บจก\.|จำกัด|หจก\.|สาขา|ร้าน|สำนักงานใหญ่/g, "").replace(/[\.\(\)\-]/g, "").replace(/\s+/g, "").toLowerCase();

  if (lastRow < 2) return bestMatch;
  const data = sheet.getRange(2, 2, lastRow - 1, 2).getValues();

  for (let i = 0; i < data.length; i++) {
    const dbCode = String(data[i][0]);
    const dbName = String(data[i][1]);

    let currentScore = 0;
    
    // ล้างชื่อใน DB ให้เหลือแต่แก่น (ใช้ของเดิม 100%)
    let targetDbName = cleanDbText_(dbName);
    if (targetDbName === "") {
      targetDbName = dbName.replace(/[\.\(\)\-\s]/g, "").toLowerCase();
    }
    
    // ==========================================
    // 🎯 ระบบให้คะแนนแบบจัดลำดับชั้น (Priority Scoring)
    // ==========================================

    // Priority 1: พิมพ์ตรงกันเป๊ะ 100% (แก้เคส ป.เจริญทรัพย์ ชะงัดนัก)
    if (targetDbName === cleanKeyword) {
      currentScore = 10.0;
    }
    // Priority 2: ชื่อใน DB เริ่มต้นด้วยคำที่พิมพ์มาเป๊ะๆ (เช่น พิมพ์ "เจริญทรัพย์" ไปเจอ "เจริญทรัพย์ คอนวีเนียน")
    else if (targetDbName.startsWith(cleanKeyword)) {
      currentScore = 8.0;
    }
    // Priority 3: ชื่อใน DB มีคำที่พิมพ์ซ่อนอยู่ (เหมือนของเดิม)
    else if (targetDbName.includes(cleanKeyword)) {
      currentScore = 6.0; 
      let lengthDiff = targetDbName.length - cleanKeyword.length;
      if(lengthDiff > 5) currentScore -= (lengthDiff * 0.05); // หักคะแนนป้องกันจับร้านชื่อยาวเกิน
    } 
    // Priority 4: 🟢 เซลล์พิมพ์ยาวกว่าชื่อใน DB (ดึงของเดิมกลับมาแล้วครับ!)
    else if (cleanKeyword.includes(targetDbName) && targetDbName.length > 3) {
      currentScore = 5.0; 
      let lengthDiff = cleanKeyword.length - targetDbName.length;
      if(lengthDiff > 3) currentScore -= (lengthDiff * 0.1); // หักคะแนนถ้ายาวเกินไป
    } 
    // Priority 5: หาไม่เจอจริงๆ ให้ใช้ Bigram (Dice's Coefficient แบบของเดิม)
    else {
      let fuzzyScore = similarityScore_(cleanKeyword, targetDbName);
      if (fuzzyScore > 0.4) {
        currentScore = fuzzyScore * 2.0; // คูณ 2 ให้อยู่ในสเกลคะแนนใหม่ (จะได้ประมาณ 0.8 - 2.0)
      }
    }

    // ถ้าระบุเลขรหัสร้านมาเป๊ะๆ ให้บวกคะแนนเพิ่มทันที (อัปสเกลเป็น 5.0 ให้เข้ากับระบบใหม่)
    if (cleanCode !== "x" && inputCode.length > 3 && dbCode.includes(inputCode)) {
      currentScore += 5.0; 
    }

    // เก็บค่าที่คะแนนสูงที่สุด
    if (currentScore > bestMatch.score) {
      bestMatch = {
        code: dbCode,
        name: dbName,
        score: currentScore
      };
    }
  }
  return bestMatch;
}

function similarityScore_(s1, s2) {
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1.0;
  if (s1.length < 2 || s2.length < 2) return 0;

  let bigrams1 = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bigram = s1.substring(i, i + 2);
    bigrams1.set(bigram, (bigrams1.get(bigram) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bigram = s2.substring(i, i + 2);
    if (bigrams1.has(bigram) && bigrams1.get(bigram) > 0) {
      intersection++;
      bigrams1.set(bigram, bigrams1.get(bigram) - 1);
    }
  }
  return (2.0 * intersection) / (s1.length + s2.length - 2);
}

function createLinkToken_(userId, salesCode, salesName, payer, payername, planStatus) {
  var token = Utilities.getUuid();
  var createdAt = new Date();
  var expireTime = new Date(createdAt.getTime() + 10 * 60000);
  
  var ss = SpreadsheetApp.openById(ssId);
  var sheet = ss.getSheetByName("OneTimeSevice");
  // เพิ่ม planStatus ลงใน Column J
  sheet.appendRow([token, "false", createdAt, expireTime, userId, salesCode, salesName, payer, payername, planStatus === "Plan" ? "Plan" : "Out of Plan"]);   // ฟังก์ชันนี้หน้าเว็บเรียกได้ ห้ามให้ใส่ค่าอื่น (คำว่า ADMIN = ลิงก์อนุมัติ)
  
  return token;
}

function sendFlexCheckin_(replyToken, salesName, payer, subPayer, token, planLabel, siblings, userId, checkinCount) {
  var rawUrl = tnkWebAppUrl_();
  var webAppUrl = rawUrl.replace(/\/u\/\d+/, "") + "?linkToken=" + token + "&openExternalBrowser=1";
  
  // สร้าง URL สำหรับหน้าแก้ไขข้อมูล
  var editUrl = tnkPageUrl_("page=portal_edit") + "&openExternalBrowser=1";
  
  var statusColor = (planLabel.includes("ตามแผน")) ? "#009900" : "#FF6600";
  
  // 🟢 จัดการข้อความปุ่มแก้ไข เพื่อไม่ให้ข้อความยาวเกินลิมิตของปุ่ม LINE
  var countText = (checkinCount && checkinCount > 0) ? " (เช็คอินแล้ว " + checkinCount + " ร้าน)" : "";
  var editBtnLabel = "📝 แก้ไขวันนี้" + countText; // ผลลัพธ์: 📝 แก้ไขวันนี้ (2 ร้าน)

  // เนื้อหาหลักใน Body
  var bodyContents = [
    { "type": "text", "text": "::: ระบบเช็คอิน :::", "weight": "bold", "color": "#003399", "size": "sm", "align": "center" },
    { "type": "text", "text": "👤 สวัสดี: คุณ " + salesName, "weight": "bold", "color": "#111111", "size": "md", "align": "center", "margin": "sm" },
    { "type": "text", "text": planLabel, "weight": "bold", "size": "xs", "color": statusColor, "align": "center", "margin": "xs" },
    { "type": "separator", "margin": "md" },
    {
      "type": "box", "layout": "vertical", "margin": "md", "spacing": "xs",
      "contents": [
        { "type": "text", "text": payer ? "คุณกำลังเช็คอินที่:" : "ยังไม่ได้เลือกร้าน", "size": "sm", "color": "#888888" },
        { "type": "text", "text": payer ? payer + " " + subPayer : "กดปุ่มด้านล่าง แล้วเลือกจากร้านใกล้ฉัน แผนวันนี้ หรือค้นหาชื่อร้าน", "weight": "bold", "size": "md", "wrap": true, "color": "#333333" }
      ]
    },
    // ปุ่ม "กดเพื่อเช็คอิน" (ปุ่มหลัก)
    {
      "type": "button",
      "style": "primary",
      "color": "#003399",
      "height": "sm",
      "margin": "md",
      "action": { "type": "uri", "label": payer ? "กดเพื่อเช็คอิน" : "เลือกร้านและเช็คอิน", "uri": webAppUrl }
    }
  ];

// ถ้ามีร้านในแผน (siblings) ให้แสดงต่อจากปุ่มเช็คอินหลัก
  if (siblings && siblings.length > 0) {
    bodyContents.push({ "type": "separator", "margin": "lg" });
    bodyContents.push({ "type": "text", "text": "📍 ร้านค้าถัดไปในแผนวันนี้:", "size": "xs", "color": "#888888", "margin": "md" });
    
    siblings.forEach(function(store) {
      var btnLabel = "";
      var btnText = "";

      // 🟢 จัดการเคส OTH: ปุ่มโชว์ [OTH] นำหน้า แต่ข้อความยิงแชทไม่มี [OTH]
      if (String(store.code).startsWith("OTH-")) {
        var parts = String(store.code).split("::");
        var pureCode = parts[0]; // ได้ "OTH-2304"
        var pureName = parts.length > 1 ? parts[1] : store.name.replace("[OTH] ", ""); // ได้ "ทดสอบ"

        btnLabel = "[OTH] " + pureName;  // หน้าตาบนปุ่ม: "[OTH] ทดสอบ"
        btnText = "C " + pureCode + " " + pureName; // ข้อความส่งเข้าแชท: "C OTH-2304 ทดสอบ"
      } else {
        // ร้านค้าปกติ
        btnLabel = store.code + " " + store.name;
        btnText = "C " + store.code + " " + store.name;
      }

      var safeLabel = btnLabel.length > 37 ? btnLabel.substring(0, 34) + "..." : btnLabel;

      bodyContents.push({
        "type": "button",
        "action": {
          "type": "message",
          "label": safeLabel, 
          "text": btnText 
        },
        "style": "secondary",
        "height": "sm",
        "margin": "xs",
        "color": "#F0F0F0"
      });
    });
  }

  // 🟢 ย้ายปุ่ม "แก้ไขรายการวันนี้" มาไว้ล่างสุด
  bodyContents.push({ "type": "separator", "margin": "lg" });
  bodyContents.push({
    "type": "button",
    "style": "secondary",
    "height": "sm",
    "margin": "sm",
    "action": { "type": "uri", "label": editBtnLabel, "uri": editUrl }
  });

  var flexContent = {
    "type": "bubble",
    "hero": { 
      "type": "image", 
      "url": "https://xn--72c5cfqqhl7al.com/tnk/TNKCHECKIN.jpg", 
      "size": "full", 
      "aspectRatio": "2:1", 
      "aspectMode": "fit", 
      "backgroundColor": "#FFFFFF" 
    },
    "body": { "type": "box", "layout": "vertical", "spacing": "md", "contents": bodyContents }
  };

  tnkFetch_('https://api.line.me/v2/bot/message/reply', {
    'headers': { 
      'Content-Type': 'application/json;charset=UTF-8', 
      'Authorization': 'Bearer ' + ACCESS_TOKEN 
    },
    'method': 'post',
    'payload': JSON.stringify({ 
      'replyToken': replyToken, 
      'messages': [{ 'type': 'flex', 'altText': 'ระบบเช็คอิน Thanatkorn', 'contents': flexContent }] 
    }),
    'muteHttpExceptions': true
  });
}

function handlePendingRegistration_(replyToken, lineId, code, name, lastname) {
  var ss = SpreadsheetApp.openById(ssId);
  var userSheet = ss.getSheetByName("userId");
  var pendingSheet = ss.getSheetByName("RegisterPending");
  
  // สร้างชีต RegisterPending ถ้ายังไม่มี
  if (!pendingSheet) {
    pendingSheet = ss.insertSheet("RegisterPending");
    pendingSheet.appendRow(["userId", "Sales Code", "Sales Name", "Sales Lastname", "Status"]);
  }

  // 1. ตรวจสอบว่าเคยลงทะเบียนและ "อนุมัติแล้ว" หรือยัง (ในชีต userId)
  var approvedData = userSheet.getDataRange().getValues();
  for (var i = 1; i < approvedData.length; i++) {
    if (approvedData[i][0] === lineId) {
      sendLineMessage_(replyToken, "✅ บัญชีของคุณถูกเปิดใช้งานเรียบร้อยแล้วในชื่อ: " + approvedData[i][2]);
      return;
    }
  }

  // 2. ตรวจสอบว่าเคยส่งคำขอและ "รออนุมัติ" อยู่หรือไม่ (ในชีต RegisterPending)
  var pendingData = pendingSheet.getDataRange().getValues();
  for (var j = 1; j < pendingData.length; j++) {
    if (pendingData[j][0] === lineId && pendingData[j][4] === "Pending") {
      sendLineMessage_(replyToken, "⏳ คำขอของคุณอยู่ระหว่างการตรวจสอบจาก Admin กรุณารอสักครู่ครับ");
      return;
    }
  }

  // 3. บันทึกข้อมูลลง RegisterPending (Status = Pending)
  try {
    pendingSheet.appendRow([
      lineId,
      plainText_(code),
      plainText_(name),
      plainText_(lastname),
      "Pending" // สถานะเริ่มต้น
    ]);

    var successMsg = "📝 บันทึกคำขอลงทะเบียนสำเร็จ!\n" +
                     "รหัส: " + code + "\n" +
                     "ชื่อ: " + name + " " + lastname + "\n\n" +
                     "⏳ สถานะ: Pending (รอ Admin ตรวจสอบ)";
    sendLineMessage_(replyToken, successMsg);
    
  } catch (e) {
    sendLineMessage_(replyToken, "❌ เกิดข้อผิดพลาดในการบันทึกข้อมูล: " + e.message);
  }
}

function sendLineMessage_(replyToken, text) {
  tnkFetch_(line_endpoint, {
    'headers': {
      'Content-Type': 'application/json;charset=UTF-8',
      'Authorization': 'Bearer ' + ACCESS_TOKEN,
    },
    'method': 'post',
    'payload': JSON.stringify({
      'replyToken': replyToken,
      'messages': [{ 'type': 'text', 'text': text }]
    }),
  });
}

function sendAdminLink_(replyToken, url) {
  var flex = {
    "type": "bubble",
    "body": {
      "type": "box", "layout": "vertical",
      "contents": [
        { "type": "text", "text": "🔐 Admin Authorization", "weight": "bold", "color": "#003399" },
        { "type": "text", "text": "ตรวจพบสิทธิ์ผู้ดูแลระบบ คุณสามารถจัดการการลงทะเบียนได้ที่นี่ (ลิงก์นี้ใช้ได้ 60 นาที ห้ามส่งต่อ)", "wrap": true, "size": "sm", "margin": "md" },
        {
          "type": "button", "style": "primary", "color": "#003399", "margin": "lg",
          "action": { "type": "uri", "label": "เปิดหน้าจออนุมัติ", "uri": url }
        }
      ]
    }
  };
  
  tnkFetch_(line_endpoint, {
    'headers': { 'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + ACCESS_TOKEN },
    'method': 'post',
    'payload': JSON.stringify({ 'replyToken': replyToken, 'messages': [{ 'type': 'flex', 'altText': 'Admin Approval Link', 'contents': flex }] }),
  });
}

function sendLatestPromotion_(replyToken) {
  try {
    var promoFolderId = tnkProp_('TNK_DRIVE_FOLDER_PROMO'); 
    
    var folder = DriveApp.getFolderById(promoFolderId);
    var files = folder.getFilesByType(MimeType.PDF); 
    
    var latestFile = null;
    var latestDate = 0;
    
    while (files.hasNext()) {
      var file = files.next();
      var lastUpdated = file.getLastUpdated().getTime();
      if (lastUpdated > latestDate) {
        latestDate = lastUpdated;
        latestFile = file;
      }
    }
    
    if (latestFile) {
      var fileUrl = latestFile.getUrl(); 
      var fileName = latestFile.getName(); 
      var fileDate = Utilities.formatDate(latestFile.getLastUpdated(), "GMT+7", "dd/MM/yyyy HH:mm");
      
      var flex = {
        "type": "bubble",
        "header": {
          "type": "box", "layout": "vertical", "backgroundColor": "#FF0000",
          "contents": [
            // 🟢 เอาลูกเล่นที่ทำให้ไลน์งงออกแล้วครับ
            { "type": "text", "text": "🔥 PROMOTION UPDATE", "weight": "bold", "color": "#FFFFFF", "size": "md", "align": "center" }
          ]
        },
        "body": {
          "type": "box", "layout": "vertical", "spacing": "md",
          "contents": [
            { "type": "text", "text": "โปรโมชั่นอัปเดตล่าสุดมาแล้วครับ!", "size": "sm", "weight": "bold", "color": "#333333" },
            { "type": "text", "text": "📄 ไฟล์: " + fileName, "size": "xs", "color": "#003399", "wrap": true, "weight": "bold" },
            { "type": "text", "text": "📅 อัปเดตเมื่อ: " + fileDate, "size": "xs", "color": "#888888" },
            {
              "type": "button", "style": "primary", "color": "#FF0000", "margin": "md", "height": "sm",
              "action": { "type": "uri", "label": "เปิดดูโปรโมชั่น", "uri": fileUrl }
            }
          ]
        }
      };
      
      tnkFetch_(line_endpoint, {
        'headers': { 'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + ACCESS_TOKEN },
        'method': 'post',
        'payload': JSON.stringify({ 
          'replyToken': replyToken, 
          'messages': [{ 'type': 'flex', 'altText': 'โปรโมชั่นอัปเดตล่าสุด: ' + fileName, 'contents': flex }] 
        }),
        'muteHttpExceptions': true
      });
      
    } else {
      sendLineMessage_(replyToken, "📂 ตอนนี้ยังไม่มีไฟล์โปรโมชั่น (PDF) อัปเดตในระบบครับ");
    }
  } catch (e) {
    sendLineMessage_(replyToken, "❌ ไม่สามารถดึงข้อมูลโปรโมชั่นได้: " + e.message);
  }
}

function triggerPushWeeklyToGroup_() {
  if (TARGET_GROUP_ID === "Cxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" || !TARGET_GROUP_ID) {
    if (typeof Logger !== 'undefined') console.log("⚠️ ยังไม่ได้ตั้งค่า TARGET_GROUP_ID");
    return;
  }

  // 🟢 ดึงข้อมูลจริงก่อนส่งเข้ากลุ่ม
  var stats = getWeeklyTeamStats_();
  var flexContent = buildWeeklyBriefFlex_(stats);
  
  var payload = {
    "to": TARGET_GROUP_ID,
    "messages": [{ "type": "flex", "altText": "🏆 สรุปผลงานทีมประจำสัปดาห์", "contents": flexContent }]
  };

  tnkFetch_(line_push_endpoint, {
    "headers": { "Content-Type": "application/json", "Authorization": "Bearer " + ACCESS_TOKEN },
    "method": "post",
    "payload": JSON.stringify(payload),
    "muteHttpExceptions": true
  });
}

function getWeeklyTeamStats_() {
  var ss = tnkOpen_(ssId);
  var now = new Date();
  var nowTime = now.getTime();
  var dayMs = 24 * 60 * 60 * 1000;
  
  // 🟢 คำนวณหาวันที่ 1 ของเดือนปัจจุบัน (สำหรับการนับแบบ MTD)
  var startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  var startOfMonthMs = startOfMonth.getTime();

  var checkinData = ss.getSheetByName("DataCheckin").getDataRange().getValues();
  var stockSheet = ss.getSheetByName("DataStock&Order(Rec)");
  var stockData = stockSheet ? stockSheet.getDataRange().getValues() : [];
  var compSheet = ss.getSheetByName("DataCompetitor(Rec)");
  var compData = compSheet ? compSheet.getDataRange().getValues() : [];
  var userData = ss.getSheetByName("userId").getDataRange().getValues();

  // ---------------------------------------------------------
  // 🎯 LOGIC 1: LEADERBOARD (ระบบคะแนน: เข้า 1 แต้ม, ขาย 5 แต้ม)
  // ---------------------------------------------------------
  var userStats = {}; 
  
  for(var i = 1; i < userData.length; i++) {
    if(userData[i][6] === "ON") {
       var sCode = String(userData[i][1]).trim();
       var role = String(userData[i][4]).trim().toUpperCase(); 
       
       var group = "OTHER";
       if (role.includes("SALES DIS") || role.includes("SALESDIS") || role.includes("DIS")) {
           group = "SALES_DIS";
       } else if (role.includes("SALES")) {
           group = "SALES";
       }
       
       if (group !== "OTHER" && sCode) {
           userStats[sCode] = { name: userData[i][2], group: group, visits: 0, orders: 0 };
       }
    }
  }

  var orderRefKeys = new Set();
  for(var j = 1; j < stockData.length; j++) {
     if(Number(stockData[j][9]) > 0) orderRefKeys.add(stockData[j][1]); 
  }

  var storeLatestVisit = {};

  for(var k = 1; k < checkinData.length; k++) {
     var t = new Date(checkinData[k][0]).getTime();
     var sCode = String(checkinData[k][2]).trim();
     var storeCode = String(checkinData[k][4]).trim();
     var refKey = String(checkinData[k][16]).trim();

     if (nowTime - t <= 90 * dayMs) {
         if (!storeLatestVisit[storeCode] || t > storeLatestVisit[storeCode]) {
             storeLatestVisit[storeCode] = t;
         }
     }

     if (t >= startOfMonthMs && t <= nowTime) {
         if(userStats[sCode]) {
             userStats[sCode].visits++;
             if(orderRefKeys.has(refKey)) {
                 userStats[sCode].orders++;
             }
         }
     }
  }

  var listSales = [];
  var listSalesDis = [];
  
  for(var key in userStats) {
     var sm = userStats[key];
     if(sm.visits > 0) {
         var hitRate = Math.round((sm.orders / sm.visits) * 100);
         // 🟢 คำนวณคะแนน: ยอดเข้าเยี่ยม * 1 แต้ม + ยอดขายได้ * 5 แต้ม
         var points = (sm.visits * 1) + (sm.orders * 5);
         
         var obj = { name: sm.name, visits: sm.visits, orders: sm.orders, hitRate: hitRate, points: points };
         if (sm.group === "SALES") listSales.push(obj);
         else if (sm.group === "SALES_DIS") listSalesDis.push(obj);
     }
  }
  
  // 🟢 เรียงลำดับตาม "คะแนน (points)" ก่อน ถ้าคะแนนเท่ากันให้ดูเปอร์เซ็นต์ (hitRate)
  listSales.sort(function(a, b) { 
      if (b.points === a.points) return b.hitRate - a.hitRate;
      return b.points - a.points; 
  });
  listSalesDis.sort(function(a, b) { 
      if (b.points === a.points) return b.hitRate - a.hitRate;
      return b.points - a.points; 
  });

  // ---------------------------------------------------------
  // 🎯 LOGIC 2 & 3 & 4 (ลอจิกอื่นๆ ยังคงเดิม)
  // ---------------------------------------------------------
  var healthRiskCount = 0;
  for(var st in storeLatestVisit) {
     if (nowTime - storeLatestVisit[st] > 21 * dayMs) healthRiskCount++;
  }

  var storeItemLatestStock = {}; 
  for(var m = 1; m < stockData.length; m++) {
     var t2 = new Date(stockData[m][0]).getTime();
     var stCode = String(stockData[m][4]).trim();
     var item = String(stockData[m][6]).trim();
     var stockQty = Number(stockData[m][8]) || 0;
     var combinedKey = stCode + "_" + item;

     if(!storeItemLatestStock[combinedKey] || t2 > storeItemLatestStock[combinedKey].timestamp) {
         storeItemLatestStock[combinedKey] = { timestamp: t2, stock: stockQty, storeCode: stCode };
     }
  }

  var oosStores = new Set();
  var blindSpotStores = new Set();
  for(var cKey in storeItemLatestStock) {
     var data = storeItemLatestStock[cKey];
     if (nowTime - data.timestamp <= 30 * dayMs) {
         if (data.stock <= 3) oosStores.add(data.storeCode);
     } else {
         blindSpotStores.add(data.storeCode);
     }
  }

  var compCount = 0;
  for(var n = 1; n < compData.length; n++) {
     var t3 = new Date(compData[n][0]).getTime();
     var promo = String(compData[n][9]).trim();
     if (nowTime - t3 <= 7 * dayMs && promo !== "") compCount++;
  }

  return {
     top3Sales: listSales.slice(0, 3),
     top3SalesDis: listSalesDis.slice(0, 3),
     oosCount: oosStores.size,
     healthRiskCount: healthRiskCount,
     blindSpotCount: blindSpotStores.size,
     compCount: compCount
  };
}

function buildWeeklyBriefFlex_(stats) {
  if (!stats) {
     stats = { top3Sales: [], top3SalesDis: [], oosCount: 0, healthRiskCount: 0, blindSpotCount: 0, compCount: 0 };
  }
  var actionUri = "https://line.me/R/oaMessage/" + LINE_BOT_ID + "/?" + encodeURIComponent("เช็ครายละเอียดพื้นที่ของฉัน");

  var thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  var currentMonthName = thaiMonths[new Date().getMonth()];

  function buildLeaderboardBox(title, dataList) {
      var contents = [
        { "type": "text", "text": title, "weight": "bold", "color": "#003399", "size": "sm", "margin": "md" }
      ];
      var medals = ["🥇", "🥈", "🥉"];
      
      if (dataList && dataList.length > 0) {
        dataList.forEach(function(rep, index) {
          var icon = medals[index] || "🏅";
          var text = icon + " " + rep.name + " (เข้า " + rep.visits + " / ขาย " + rep.orders + ") 🏆 " + rep.points + " แต้ม";
          if(index === 0) text += " 🔥";
          
          contents.push({ 
            "type": "text", 
            "text": text, 
            "size": "sm", 
            "color": (index === 0 ? "#333333" : "#555555"),
            "weight": (index === 0 ? "bold" : "regular"),
            "wrap": true
          });
        });
      } else {
        contents.push({ "type": "text", "text": "ยังไม่มีผลงาน ลุยเลย! 💪", "size": "sm", "color": "#888888", "wrap": true });
      }
      return contents;
  }

  var flexJson = {
    "type": "bubble",
    "size": "mega",
    "header": {
      "type": "box", "layout": "vertical", "backgroundColor": "#003399",
      "contents": [
        { "type": "text", "text": "🏆 THE WEEKLY BRIEF", "weight": "bold", "color": "#ffffff", "size": "xl" },
        { "type": "text", "text": "สรุปผลงานทีมสะสมเดือน" + currentMonthName + " (MTD)", "color": "#e0e0e0", "size": "sm", "margin": "sm" }
      ]
    },
    "body": {
      "type": "box", "layout": "vertical", "spacing": "md",
      "contents": [
        
        { "type": "box", "layout": "vertical", "spacing": "sm", "contents": buildLeaderboardBox("🌟 TOP 3 (ทีม Sales)", stats.top3Sales) },
        { "type": "box", "layout": "vertical", "spacing": "sm", "contents": buildLeaderboardBox("🌟 TOP 3 (ทีม Sales Dis)", stats.top3SalesDis) },
        
        // 🟢 เพิ่ม Remark อธิบายการคิดคะแนนตรงนี้ครับ
        { "type": "text", "text": "💡 (วิธีคิดคะแนน: เช็คอิน 1 แต้ม | ขายได้ +5 แต้ม)", "size": "xxs", "color": "#aaaaaa", "align": "center", "margin": "sm" },
        
        { "type": "separator", "margin": "lg" },

        { "type": "text", "text": "🎯 โอกาสทำยอดสัปดาห์นี้:", "weight": "bold", "color": "#ff6600", "size": "sm", "margin": "md" },
        {
          "type": "box", "layout": "baseline", "spacing": "sm", "margin": "sm",
          "contents": [
            { "type": "text", "text": "📦", "size": "sm", "flex": 1 },
            { "type": "text", "text": "สต็อกใกล้หมด (OOS):", "size": "sm", "color": "#666666", "flex": 6 },
            { "type": "text", "text": stats.oosCount + " ร้าน", "size": "sm", "weight": "bold", "color": "#dc3545", "flex": 3, "align": "end" }
          ]
        },
        {
          "type": "box", "layout": "baseline", "spacing": "sm",
          "contents": [
            { "type": "text", "text": "⚠️", "size": "sm", "flex": 1 },
            { "type": "text", "text": "ไม่ได้เข้านาน (>21วัน):", "size": "sm", "color": "#666666", "flex": 6 },
            { "type": "text", "text": stats.healthRiskCount + " ร้าน", "size": "sm", "weight": "bold", "color": "#ffc107", "flex": 3, "align": "end" }
          ]
        },
        {
          "type": "box", "layout": "baseline", "spacing": "sm",
          "contents": [
            { "type": "text", "text": "🕵️‍♂️", "size": "sm", "flex": 1 },
            { "type": "text", "text": "จุดบอด (ไม่อัปเดต >30ด):", "size": "sm", "color": "#666666", "flex": 6 },
            { "type": "text", "text": stats.blindSpotCount + " ร้าน", "size": "sm", "weight": "bold", "color": "#6c757d", "flex": 3, "align": "end" }
          ]
        },
        {
          "type": "box", "layout": "baseline", "spacing": "sm",
          "contents": [
            { "type": "text", "text": "⚔️", "size": "sm", "flex": 1 },
            { "type": "text", "text": "โปรคู่แข่งมาใหม่:", "size": "sm", "color": "#666666", "flex": 6 },
            { "type": "text", "text": stats.compCount + " รายการ", "size": "sm", "weight": "bold", "color": "#6f42c1", "flex": 3, "align": "end" }
          ]
        }
      ]
    },
    "footer": {
      "type": "box", "layout": "vertical",
      "contents": [
        {
          "type": "button", "style": "primary", "color": "#ff0000",
          "action": { "type": "uri", "label": "👤 เช็ครายละเอียดพื้นที่ของคุณ", "uri": actionUri }
        },
        { "type": "text", "text": "(ระบบจะส่งรายละเอียดให้ทางแชทส่วนตัว)", "size": "xxs", "color": "#aaaaaa", "align": "center", "margin": "sm", "wrap": true }
      ]
    }
  };

  return flexJson;
}

function sendMyAreaButton_(replyToken, userName, url) {
var flex = {
    "type": "bubble",
    "hero": { 
      "type": "image", 
      "url": "https://xn--72c5cfqqhl7al.com/tnk/TNKCHECKIN.jpg", // ใช้รูปเดิมที่คุณ Boom มีอยู่แล้วได้เลย
      "size": "full", "aspectRatio": "2:1", "aspectMode": "fit" 
    },
    "body": {
      "type": "box", "layout": "vertical", "spacing": "md",
      "contents": [
        { "type": "text", "text": "📍 ข้อมูลพื้นที่ของคุณ", "weight": "bold", "color": "#003399", "size": "md" },
        { "type": "text", "text": "สวัสดีคุณ " + userName + " ระบบได้เตรียมรายชื่อร้านค้าที่ต้องติดตามเร่งด่วนในสัปดาห์นี้ไว้ให้แล้วครับ", "wrap": true, "size": "sm", "color": "#666666" },
        { "type": "button", "style": "primary", "color": "#ff0000", "margin": "md", "action": { "type": "uri", "label": "เปิดดูรายชื่อร้านค้า", "uri": url } }
      ]
    }
  };
  tnkFetch_(line_endpoint, {
    'headers': { 'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + ACCESS_TOKEN },
    'method': 'post',
    'payload': JSON.stringify({ 'replyToken': replyToken, 'messages': [{ 'type': 'flex', 'altText': 'รายละเอียดพื้นที่ของคุณ', 'contents': flex }] }),
    'muteHttpExceptions': true
  });
}

function sendLineFlexMessage_(replyToken, messageData) {
  var messageObj = (typeof messageData === 'string') ? { 'type': 'text', 'text': messageData } : messageData;

  if (typeof Logger !== 'undefined') console.log("📤 [sendLineFlexMessage] กำลังส่ง Payload ไปที่ LINE...");

  var res = tnkFetch_(line_endpoint, {
    'headers': {
      'Content-Type': 'application/json;charset=UTF-8',
      'Authorization': 'Bearer ' + ACCESS_TOKEN,
    },
    'method': 'post',
    'payload': JSON.stringify({
      'replyToken': replyToken,
      'messages': [messageObj]
    }),
    'muteHttpExceptions': true
  });

  // 🟢 จุดสำคัญ: สั่งบันทึกผลลัพธ์จาก LINE ลง BetterLog
  var resCode = res.getResponseCode();
  var resText = res.getContentText();
  if (typeof Logger !== 'undefined') {
    if (resCode === 200) {
       console.log("✅ [sendLineFlexMessage] ส่งข้อความเข้าไลน์สำเร็จ!");
    } else {
       console.log("❌ [sendLineFlexMessage] LINE ปฏิเสธการส่ง! HTTP Code: " + resCode + " | Error: " + resText);
    }
  }
}

// ───────── weekly2.js ─────────

function triggerPushWeekly2ToGroup_() {
  // 🟢 แก้ไขบรรทัดนี้: ให้เช็คแค่ว่าถ้าไม่มี ID (เป็นค่าว่าง) ถึงจะหยุดทำงาน
  if (!TARGET_GROUP_ID) return;

  var stats = getWeekly2Stats_();
  var flexContent = buildWeekly2Flex_(stats);
  
  var payload = {
    "to": TARGET_GROUP_ID,
    "messages": [{ "type": "flex", "altText": "📊 อัปเดตผลงานรายบุคคล (MTD)", "contents": flexContent }]
  };

  tnkFetch_(line_push_endpoint, {
    "headers": { "Content-Type": "application/json", "Authorization": "Bearer " + ACCESS_TOKEN },
    "method": "post",
    "payload": JSON.stringify(payload),
    "muteHttpExceptions": true
  });
}

function triggerPushSalesReportToGroup_() {
  if (!TARGET_GROUP_ID) {
    if (typeof Logger !== 'undefined') console.log("⚠️ [triggerPushSalesReportToGroup] ไม่พบ TARGET_GROUP_ID");
    return;
  }

  try {
    if (typeof Logger !== 'undefined') console.log("🚀 [Trigger] กำลังเตรียมส่งรายงานยอดขาย MTD เข้ากลุ่ม LINE (ID: " + TARGET_GROUP_ID + ")...");
    
    // ดึง Flex Payload ยอดขายจาก Cache (ชีท Sales_Cache_DB)
    var salesFlex = getSalesReportFlexPayload_();

    if (!salesFlex) {
      if (typeof Logger !== 'undefined') console.log("❌ [Trigger] ไม่สามารถดึง Flex Payload ยอดขายได้");
      return;
    }

    var payload = {
      "to": TARGET_GROUP_ID,
      "messages": [salesFlex]
    };

    var response = tnkFetch_(line_push_endpoint, {
      "headers": { 
        "Content-Type": "application/json;charset=UTF-8", 
        "Authorization": "Bearer " + ACCESS_TOKEN 
      },
      "method": "post",
      "payload": JSON.stringify(payload),
      "muteHttpExceptions": true
    });

    var resCode = response.getResponseCode();
    var resText = response.getContentText();

    if (typeof Logger !== 'undefined') {
      if (resCode === 200) {
        console.log("✅ [Trigger] ส่งรายงานยอดขาย MTD เข้ากลุ่มสำเร็จ! (Target Group: " + TARGET_GROUP_ID + ")");
      } else {
        console.log("❌ [Trigger] LINE API Reject! HTTP Code: " + resCode + " | Details: " + resText);
      }
    }

  } catch (e) {
    if (typeof Logger !== 'undefined') console.log("💥 [Trigger Error]: " + e.message + " | Stack: " + e.stack);
  }
}

function triggerPushBlitzReportToGroup_() {
  if (!TARGET_GROUP_ID) {
    if (typeof Logger !== 'undefined') console.log("⚠️ [triggerPushBlitzReportToGroup] ไม่พบ TARGET_GROUP_ID");
    return;
  }

  try {
    if (typeof Logger !== 'undefined') console.log("🚀 [Trigger] กำลังเตรียมส่งรายงานสรุป BLITZ เข้ากลุ่ม LINE (ID: " + TARGET_GROUP_ID + ")...");
    
    // ดึง Flex Payload สรุป Blitz จาก BLITZ.gs
    var blitzFlex = getBlitzReportFlexPayload_();

    if (!blitzFlex) {
      if (typeof Logger !== 'undefined') console.log("❌ [Trigger] ไม่สามารถดึง Flex Payload รายงาน Blitz ได้");
      return;
    }

    var payload = {
      "to": TARGET_GROUP_ID,
      "messages": [blitzFlex]
    };

    var response = tnkFetch_(line_push_endpoint, {
      "headers": { 
        "Content-Type": "application/json;charset=UTF-8", 
        "Authorization": "Bearer " + ACCESS_TOKEN 
      },
      "method": "post",
      "payload": JSON.stringify(payload),
      "muteHttpExceptions": true
    });

    var resCode = response.getResponseCode();
    var resText = response.getContentText();

    if (typeof Logger !== 'undefined') {
      if (resCode === 200) {
        console.log("✅ [Trigger] ส่งรายงานสรุป BLITZ เข้ากลุ่มสำเร็จ! (Target Group: " + TARGET_GROUP_ID + ")");
      } else {
        console.log("❌ [Trigger] LINE API Reject! HTTP Code: " + resCode + " | Details: " + resText);
      }
    }

  } catch (e) {
    if (typeof Logger !== 'undefined') console.log("💥 [Trigger Blitz Error]: " + e.message + " | Stack: " + e.stack);
  }
}

function getWeekly2Stats_() {
  var ss = tnkOpen_(ssId);
  var now = new Date();
  var startOfMonthMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  var nowTime = now.getTime();

  var checkinData = ss.getSheetByName("DataCheckin").getDataRange().getValues();
  var stockSheet = ss.getSheetByName("DataStock&Order(Rec)");
  var stockData = stockSheet ? stockSheet.getDataRange().getValues() : [];
  var compSheet = ss.getSheetByName("DataCompetitor(Rec)");
  var compData = compSheet ? compSheet.getDataRange().getValues() : [];
  var userData = ss.getSheetByName("userId").getDataRange().getValues();

  var priceSheet = ss.getSheetByName("DataStock&Order");
  var priceData = priceSheet ? priceSheet.getDataRange().getValues() : [];
  var priceMap = {};

  for (var p = 1; p < priceData.length; p++) {
     var pItem = String(priceData[p][0]).trim(); 
     var pPack = String(priceData[p][1]).trim(); 
     var pPrice = Number(priceData[p][3]) || 0;  
     if (pItem !== "") {
         priceMap[pItem + "_" + pPack] = pPrice;
     }
  }

  var userStats = {}; 
  
  for(var i = 1; i < userData.length; i++) {
    if(userData[i][6] === "ON") {
       var sCode = String(userData[i][1]).trim();
       var role = String(userData[i][4]).trim().toUpperCase(); // แปลงเป็นตัวใหญ่เพื่อเช็ค
       
       var group = "OTHER";
       // 🟢 แก้ไขตรงนี้: เช็คคำว่า "ศูนย์" ก่อน ถ้าเจอให้เป็น SALES_DIS
       if (role.includes("ศูนย์") || role.includes("DIS")) {
           group = "SALES_DIS";
       } 
       // 🟢 ถ้าไม่ใช่ศูนย์ แล้วมีคำว่า TNK หรือ SALES ให้เป็น SALES
       else if (role.includes("TNK") || role.includes("SALES")) {
           group = "SALES";
       }
       
       if (group !== "OTHER" && sCode) {
           userStats[sCode] = { 
             name: userData[i][2], 
             group: group, 
             visits: 0, 
             storesSold: new Set(),
             storesStocked: new Set(), 
             storesComp: new Set(),
             pcsSold: 0, 
             ctnSold: 0, 
             salesValue: 0 
           };
       }
    }
  }

  for(var i = 1; i < checkinData.length; i++) {
     var t = new Date(checkinData[i][0]).getTime();
     if (t >= startOfMonthMs && t <= nowTime) {
         var sCode = String(checkinData[i][2]).trim();
         if(userStats[sCode]) {
             userStats[sCode].visits++;
         }
     }
  }

  for(var j = 1; j < stockData.length; j++) {
     var t = new Date(stockData[j][0]).getTime();
     if (t >= startOfMonthMs && t <= nowTime) {
         var sCode = String(stockData[j][2]).trim();
         var stCode = String(stockData[j][4]).trim();
         var itemName = String(stockData[j][6]).trim(); 
         var packSize = String(stockData[j][7]).trim(); 
         var orderQty = Number(stockData[j][9]) || 0;   

         if(userStats[sCode]) {
             userStats[sCode].storesStocked.add(stCode);

             if (orderQty > 0) {
                 userStats[sCode].storesSold.add(stCode); 

                 if (packSize.match(/หีบ|ลัง|ctn/i)) {
                     userStats[sCode].ctnSold += orderQty;
                 } else {
                     userStats[sCode].pcsSold += orderQty;
                 }

                 var unitPrice = priceMap[itemName + "_" + packSize] || 0;
                 userStats[sCode].salesValue += (orderQty * unitPrice); 
             }
         }
     }
  }

  for(var k = 1; k < compData.length; k++) {
     var t = new Date(compData[k][0]).getTime();
     if (t >= startOfMonthMs && t <= nowTime) {
         var sCode = String(compData[k][2]).trim();
         var stCode = String(compData[k][4]).trim();
         var price = Number(compData[k][8]) || 0;
         var promo = String(compData[k][9]).trim();

         if(userStats[sCode] && (price > 0 || promo !== "")) {
             userStats[sCode].storesComp.add(stCode);
         }
     }
  }

  var result = [];
  for(var key in userStats) {
      var u = userStats[key];
      result.push({
          code: key,       
          name: u.name,
          group: u.group,
          visits: u.visits,
          storesSold: u.storesSold.size,
          storesStocked: u.storesStocked.size,
          storesComp: u.storesComp.size,
          pcsSold: u.pcsSold,
          ctnSold: u.ctnSold,
          salesValue: u.salesValue
      });
  }
  return result;
}

function buildWeekly2Flex_(stats) {
  var thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  var currentMonthName = thaiMonths[new Date().getMonth()];

  var salesTeam = stats.filter(function(s) { return s.group === "SALES"; }).sort(function(a,b) { return b.salesValue - a.salesValue; });
  var salesDisTeam = stats.filter(function(s) { return s.group === "SALES_DIS"; }).sort(function(a,b) { return b.salesValue - a.salesValue; });

  var contents = [];

  function createPersonBlock(person) {
      var formattedSales = person.salesValue.toLocaleString('th-TH', {maximumFractionDigits: 0});
      
      return {
          "type": "box", "layout": "vertical", "margin": "md", "spacing": "xs",
          "contents": [
              { "type": "text", "text": "👤 [" + person.code + "] " + person.name, "weight": "bold", "color": "#003399", "size": "sm" },
              {
                  "type": "box", "layout": "vertical", "margin": "xs", "spacing": "xs",
                  "contents": [
                      { "type": "text", "text": "📍 เข้า: " + person.visits + " ครั้ง | 🛒 ขายได้: " + person.storesSold + " ร้าน", "size": "xs", "color": "#555555" },
                      { "type": "text", "text": "📦 เช็คสต็อก: " + person.storesStocked + " ร้าน | ⚔️ คู่แข่ง: " + person.storesComp + " ร้าน", "size": "xs", "color": "#555555" }
                  ]
              },
              { "type": "separator", "margin": "sm" }
          ]
      };
  }

  // 🟢 เปลี่ยนชื่อหัวข้อเป็น ทีม Sales TNK
  if (salesTeam.length > 0) {
      contents.push({ "type": "text", "text": "🟢 ทีม Sales TNK", "weight": "bold", "size": "sm", "color": "#111111", "margin": "sm" });
      contents.push({ "type": "separator", "margin": "xs", "color": "#009900" });
      salesTeam.forEach(function(p) { contents.push(createPersonBlock(p)); });
  }

  // 🟢 เปลี่ยนชื่อหัวข้อเป็น ทีม Sales ศูนย์
  if (salesDisTeam.length > 0) {
      contents.push({ "type": "text", "text": "🔵 ทีม Sales ศูนย์", "weight": "bold", "size": "sm", "color": "#111111", "margin": "lg" });
      contents.push({ "type": "separator", "margin": "xs", "color": "#003399" });
      salesDisTeam.forEach(function(p) { contents.push(createPersonBlock(p)); });
  }

  return {
      "type": "bubble",
      "size": "mega",
      "header": {
          "type": "box", "layout": "vertical", "backgroundColor": "#009900", 
          "contents": [
              // 🟢 เพิ่ม "align": "center" เข้าไปเพื่อให้ข้อความอยู่ตรงกลาง
              { "type": "text", "text": "📊 PERFORMANCE", "weight": "bold", "color": "#ffffff", "size": "xl", "align": "center" },
              { "type": "text", "text": "อัปเดตผลงานรายบุคคล\nเดือน" + currentMonthName + " (MTD)", "color": "#e0e0e0", "size": "sm", "margin": "sm", "wrap": true, "align": "center" }
          ]
      },
      "body": {
          "type": "box", "layout": "vertical", "spacing": "sm",
          "contents": contents
      },
"footer": {
          "type": "box",
          "layout": "vertical",
          "spacing": "sm",
          "contents": [
              {
                  "type": "button",
                  "style": "primary",
                  "color": "#003399",
                  "height": "sm",
                  "action": {
                      "type": "uri",
                      "label": "📊 MONTHLY VISIT SUMMARY",
                      "uri": tnkPageUrl_("page=visit&tab=dashboard")
                  }
              },
              {
                  "type": "button",
                  "style": "primary",
                  "color": "#005bb5", 
                  "height": "sm",
                  "action": {
                      "type": "uri",
                      "label": "🌐 AREA & DISTRIBUTOR",
                      "uri": tnkPageUrl_("page=visit&tab=area")
                  }
              },
              {
                  "type": "button",
                  "style": "primary",
                  "color": "#007acc", 
                  "height": "sm",
                  "action": {
                      "type": "uri",
                      "label": "🗺️ MAP VIEW",
                      "uri": tnkPageUrl_("page=visit&tab=map")
                  }
              },
              {
                  "type": "button",
                  "style": "link",
                  "height": "sm",
                  "action": {
                      "type": "uri",
                      "label": "📅 DAILY VISIT UPDATE",
                      "uri": tnkPageUrl_("page=visit&tab=visit")
                  }
              }
          ]
      }
  };
}
