/**
 * ===================== gateway.gs — ตัวแยกคำสั่ง: Ranger ตอบเอง / TNK ส่งต่อ =====================
 * โปรเจ็กต์นี้เป็นบอทเอนกประสงค์ของ LINE channel เดียว (webhook URL เดียว)
 *   • คำสั่งของ Ranger-TOPSALES → code.js ตอบเองเหมือนเดิมทุกอย่าง
 *   • คำสั่งอื่นทั้งหมด (C, reg, plan, ...) → ส่งต่อให้ระบบ TNK ASSIS (ตอนนี้ B, ต่อไปเป็น C)
 *     ผ่าน Script Property `TNK_FORWARD_URL` — เปลี่ยนปลายทางแค่แก้ค่านี้ ไม่ต้องไปแตะ LINE Developers
 *
 * ★ คำสั่งที่ไม่ใช่ของ Ranger มี 2 วิธีจัดการ (เลือกอัตโนมัติ):
 *     1) ตั้ง `TNK_FORWARD_URL` → ส่งต่อไป Web app ปลายทาง (เช่น C ในอนาคต)
 *     2) ไม่ตั้ง แต่ตั้ง `TNK_SS_MAIN` + `TNK_WEBAPP_URL` → **บอทนี้ทำหน้าที่บอท TNK ASSIS เดิมเองทั้งหมด** ผ่าน tnklegacy.gs
 *        (โค้ดเดิมของ B ที่สร้างอัตโนมัติด้วย scripts/build-bot-legacy.mjs · หน้าเว็บเช็คอิน/วางแผน/รายงานยังให้ B หรือ C เป็นผู้ให้บริการ)
 * ★ ปลอดภัยโดยปริยาย: ไม่ตั้งทั้งสองวิธี ทุกอย่างทำงานเหมือนก่อนเพิ่มไฟล์นี้ 100%
 * ★ `TNK_FORWARD_URL` = URL เต็มของ Web App ปลายทาง (ลงท้าย /exec) รวม `?key=...` ถ้าปลายทางต้องการ
 *   (C ต้องการ key ของ webhook · B ไม่ต้อง) — URL นี้เป็นความลับ ห้ามพิมพ์ลง log/แชท
 *
 * กติกาเลือกปลายทาง (ดู gwRoute_):
 *   1) แชทกลุ่ม/ห้องที่ไม่ได้ขึ้นต้น "/" → ไม่แตะ (ปล่อยให้ code.js เงียบเหมือนเดิม)
 *   2) คำสั่งของ Ranger → code.js ตอบเอง: ยอดขายวันนี้, ยอดศูนย์/ยอดขายศูนย์ (รายงานรายเดือน), ของคงเหลือ/inventory,
 *      สต็อก, ยอดค้างชำระ, สถานะบิล, id, ช่วยเหลือ, คำสั่ง
 *   3) อย่างอื่นทั้งหมด (C, reg, plan, ไอดี, help, เมนู, ยอดขาย, sales ...) → ส่งต่อ TNK
 *   ★ "ยอดขาย"/"sales" เป็นของ TNK (คนใช้มากสุด) · รายงานรายเดือนเดิมของ Ranger เปลี่ยนชื่อเป็น "ยอดศูนย์"
 *   ★ ทุกคนอยู่ในทะเบียนเดียวกัน (ชีต TNK ASSIS แท็บ userId) จึงไม่แยกทางตามตัวตนอีก — ดู tnkauth.gs
 * ★ รายการคำสั่งของ Ranger ใน gwIsRangerCommand_ ต้องตรงกับ answerQuestion_ ใน code.js — เพิ่มคำสั่งใหม่ที่ code.js แล้วต้องมาเพิ่มที่นี่ด้วย
 */

var GW_PROP_FORWARD_URL = 'TNK_FORWARD_URL';
var GW_FORWARD_URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/exec(?:\?[^\s#]*)?$/;
var GW_TNK_DOWN_MSG = 'ระบบ TNK ASSIS ยังไม่พร้อมตอบตอนนี้ครับ ลองใหม่อีกครั้ง หรือแจ้งแอดมิน';

/** คืน URL ปลายทางที่ผ่านการตรวจรูปแบบ · ไม่ได้ตั้ง/รูปแบบผิด = '' (บอทกลับไปทำงานแบบเดิม) */
function gwForwardUrl_() {
  var url = String(PropertiesService.getScriptProperties().getProperty(GW_PROP_FORWARD_URL) || '').trim();
  if (!url) return '';
  if (!GW_FORWARD_URL_RE.test(url)) {
    console.error('gwForwardUrl_: ค่า ' + GW_PROP_FORWARD_URL + ' รูปแบบไม่ถูกต้อง (ต้องเป็น https://script.google.com/macros/s/.../exec) — ปิดการส่งต่อไว้ก่อน');
    return '';
  }
  return url;
}

/** ข้อความที่ใช้ตัดสินคำสั่ง (ตัด "/" นำหน้า) · คืน null = ไม่ใช่การเรียกบอท (กลุ่มที่ไม่ได้ขึ้นต้น "/") */
function gwCommandText_(event) {
  var text = String((event.message && event.message.text) || '').trim();
  var src = event.source || {};
  var hasSlash = /^[\/／]/.test(text);
  if ((src.type === 'group' || src.type === 'room') && !hasSlash) return null;
  return text.replace(/^[\/／]\s*/, '').trim();
}

function gwIsRangerCommand_(t) {
  return !t ||
    /^id$/i.test(t) ||   // การ์ด User ID / Group ID ของ code.js (25 พ.ย. 2026) — ใหม่กว่าข้อความล้วนของ TNK · "ไอดี" ยังไป TNK
    /^(ช่วยเหลือ|คำสั่ง)$/i.test(t) ||
    /^ยอดขาย\s*วันนี้/i.test(t) ||
    /^(ยอดศูนย์|ยอดขายศูนย์)(\s|$)/i.test(t) ||
    /^(ของคงเหลือ|inventory|inv)(\s|$)/i.test(t) ||
    /^(สต็อก|stock)\s+/i.test(t) ||
    /^(ยอดค้างชำระ|ยอดค้าง)\s+/i.test(t) ||
    /^(สถานะบิล|บิลขาย)\s+/i.test(t);
}

/** บอทนี้พร้อมทำหน้าที่ TNK เองหรือไม่ (มีโมดูล TnkLegacy + ตั้ง TNK_SS_MAIN + TNK_WEBAPP_URL เป็น https) */
function tnkLocalReady_() {
  return typeof tnkDoPost_ === 'function' && !!tnkProp_('TNK_SS_MAIN') && /^https:\/\//.test(tnkProp_('TNK_WEBAPP_URL'));
}

/** มีช่องทางจัดการคำสั่ง TNK อย่างใดอย่างหนึ่งหรือไม่ (ส่งต่อ หรือทำเอง) */
function gwTnkEnabled_() { return !!gwForwardUrl_() || tnkLocalReady_(); }

/** คืน true = event นี้ถูกจัดการแล้ว (code.js ไม่ต้องทำอะไรต่อ) · false = ให้ code.js จัดการตามเดิม */
function gwRoute_(event) {
  try {
    if (!event || event.type !== 'message' || !event.message || event.message.type !== 'text') return false;
    var url = gwForwardUrl_();
    if (!url && !tnkLocalReady_()) return false;
    var t = gwCommandText_(event);
    if (t === null || gwIsRangerCommand_(t)) return false;
    return url ? gwForward_(event, url) : gwRunLocal_(event);
  } catch (err) {
    console.error('gwRoute_ error: ' + (err && err.stack || err));
    return false;
  }
}

/** ทำหน้าที่บอท TNK เดิมในโปรเจ็กต์นี้เอง · ล้มเหลว = แจ้งผู้ใช้ในแชทเดี่ยว (ไม่ retry กันคำสั่งรันซ้ำ) */
function gwRunLocal_(event) {
  var ok = false;
  try { tnkDoPost_({ postData: { contents: JSON.stringify({ events: [event] }) } }); ok = true; }
  catch (err) { console.error('gwRunLocal_ error: ' + (err && err.stack || err)); }
  if (!ok) {
    var inGroup = event.source && (event.source.type === 'group' || event.source.type === 'room');
    if (!inGroup && event.replyToken) replyMessage_(event.replyToken, GW_TNK_DOWN_MSG);   // ถ้าโค้ดเดิมตอบไปแล้ว token ใช้ซ้ำไม่ได้ — ไม่มีผลเสีย
  }
  return true;
}

/** ส่ง event เดียวไปปลายทาง (ไม่ retry — กันคำสั่งรันซ้ำสองรอบ) · ล้มเหลว = แจ้งผู้ใช้ในแชทเดี่ยว */
function gwForward_(event, url) {
  var okSent = false, code = 0;
  try {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ events: [event] }),
      muteHttpExceptions: true,
      followRedirects: true
    });
    code = res.getResponseCode();
    okSent = code >= 200 && code < 400;
  } catch (err) {
    console.error('gwForward_ fetch error: ' + (err && err.message || err));   // ไม่ log URL (มี key)
  }
  if (!okSent) {
    console.error('gwForward_: ปลายทางตอบ ' + (code || 'ติดต่อไม่ได้'));
    var inGroup = event.source && (event.source.type === 'group' || event.source.type === 'room');
    if (!inGroup && event.replyToken) replyMessage_(event.replyToken, GW_TNK_DOWN_MSG);
  }
  return true;
}

/** รันจาก editor เพื่อเช็คการตั้งค่า — ไม่พิมพ์ URL · ส่ง webhook เปล่า (events ว่าง) ไปทดสอบว่าปลายทางตอบ */
function gwCheckSetup() {
  var raw = String(PropertiesService.getScriptProperties().getProperty(GW_PROP_FORWARD_URL) || '').trim();
  if (!raw) { console.log('ยังไม่ได้ตั้ง ' + GW_PROP_FORWARD_URL + ' → บอททำงานแบบ Ranger อย่างเดียว (ปกติ)'); return; }
  if (!GW_FORWARD_URL_RE.test(raw)) { console.log('❌ ' + GW_PROP_FORWARD_URL + ' รูปแบบไม่ถูกต้อง (ต้องลงท้าย /exec และขึ้นต้น https://script.google.com/macros/s/)'); return; }
  console.log('✔ ตั้ง ' + GW_PROP_FORWARD_URL + ' แล้ว (ความยาว ' + raw.length + ' ตัวอักษร, ' + (raw.indexOf('?key=') >= 0 || raw.indexOf('&key=') >= 0 ? 'มี key' : 'ไม่มี key') + ')');
  try {
    var res = UrlFetchApp.fetch(raw, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ events: [] }), muteHttpExceptions: true });
    console.log('ปลายทางตอบ HTTP ' + res.getResponseCode() + ' (200 = ปกติ)');
  } catch (err) {
    console.log('❌ ติดต่อปลายทางไม่ได้: ' + (err && err.message || err));
  }
}

// ───────── ตรวจการตั้งค่าโมดูล TNK (ทำหน้าที่บอทเดิมเอง) ─────────
// [ชื่อ, บังคับ, ใช้ทำอะไร] — รวมเฉพาะ key ที่โค้ดในโมดูลอ่านจริง · ไม่พิมพ์ค่า
var GW_TNK_PROPS = [
  ['TNK_SS_MAIN', true, 'ID ไฟล์ชีต TNK ASSIS หลัก (userId, DataCheckin, OneTimeService, Track ...)'],
  ['TNK_WEBAPP_URL', true, 'URL Web app (ลงท้าย /exec) ของ B หรือ C — ปลายทางของลิงก์เช็คอิน/วางแผน/รายงาน (ห้ามใช้ URL ของบอทนี้)'],
  ['LINE_CHANNEL_ACCESS_TOKEN', true, 'token LINE (ใช้ร่วมกับ Ranger · ตั้งแล้วไม่ต้องตั้ง TNK_LINE_ACCESS_TOKEN)'],
  ['TNK_LINE_GROUP_ID', false, 'กลุ่ม LINE ที่รับรายงานอัตโนมัติ (weekly/weekly2/ยอดขาย/Blitz)'],
  ['TNK_LINE_BOT_ID', false, 'LINE OA ID ของบอท'],
  ['TNK_SS_BLITZ', false, 'ID ไฟล์ชีต Blitz (คำสั่ง blitz)'],
  ['TNK_SS_BRIDGE', false, 'ID ไฟล์ชีต Bridge (รายงานคู่แข่ง)'],
  ['TNK_SS_REPORT_TARGET', false, 'ID ไฟล์ชีตเป้าหมายรายงาน'],
  ['TNK_DRIVE_FOLDER_PROMO', false, 'โฟลเดอร์ไฟล์โปรโมชั่น (คำสั่ง pro)'],
  ['TNK_DRIVE_FOLDER_PHOTOS', false, 'โฟลเดอร์รูปเช็คอิน'],
  ['TNK_MANUAL_URL', false, 'ลิงก์คู่มือ (ปุ่มใน help) · ไม่ตั้งใช้ TNK_WEBAPP_URL?page=manual'],
  ['TNK_COMPETITOR_SALES_CODE', false, 'รายงานคู่แข่ง: รหัสเซลล์'],
  ['TNK_COMPETITOR_SALES_NAME', false, 'รายงานคู่แข่ง: ชื่อเซลล์'],
  ['TNK_MAIL_COMPETITOR_TO', false, 'รายงานคู่แข่ง: อีเมลผู้รับ'],
  ['TNK_MAIL_COMPETITOR_CC', false, 'รายงานคู่แข่ง: อีเมล CC']
];

/** รันจาก editor — บอกว่าขาด key ไหน (แสดงเฉพาะชื่อ ไม่แสดงค่า) และสถานะการทำงานของบอท */
function gwCheckTnkSetup() {
  var ok = [], missReq = [], missOpt = [];
  GW_TNK_PROPS.forEach(function(r) { (tnkProp_(r[0]) ? ok : (r[1] ? missReq : missOpt)).push(r[0] + ' — ' + r[2]); });
  console.log('โหมดคำสั่ง TNK: ' + (gwForwardUrl_() ? 'ส่งต่อไป Web app ปลายทาง (TNK_FORWARD_URL)' : (tnkLocalReady_() ? 'บอทนี้ทำเอง (TnkLegacy)' : '❌ ปิดอยู่ (ยังไม่ตั้ง TNK_FORWARD_URL และ TNK_SS_MAIN/TNK_WEBAPP_URL ยังไม่ครบ)')));
  console.log('ตั้งแล้ว ' + ok.length + ' ตัว: ' + ok.map(function(x) { return x.split(' — ')[0]; }).join(', '));
  if (missReq.length) console.log('❌ ขาด (บังคับ):\n  ' + missReq.join('\n  '));
  if (missOpt.length) console.log('ℹ️ ยังไม่ตั้ง (ไม่บังคับ — ฟีเจอร์นั้นจะใช้ไม่ได้):\n  ' + missOpt.join('\n  '));
  var w = tnkProp_('TNK_WEBAPP_URL');
  if (w && !/^https:\/\/script\.google\.com\/(a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/.test(w)) console.log('⚠️ TNK_WEBAPP_URL รูปแบบไม่ใช่ลิงก์ Web app (…/macros/s/…/exec)');
  if (typeof gwTnkEnabled_ === 'function' && w && typeof ScriptApp !== 'undefined') {
    try { if (w.indexOf(ScriptApp.getService().getUrl().split('/exec')[0]) === 0) console.log('⚠️ TNK_WEBAPP_URL ชี้มาที่บอทนี้เอง — ต้องเป็น Web app ของ B หรือ C'); } catch (e) {}
  }
}

// ───────── งานตามเวลาของบอท (รายงานเข้ากลุ่ม) ─────────
// ★ รันงานเหล่านี้ที่ "ที่เดียว" — ถ้าบอทนี้ส่ง ต้องไม่ตั้ง trigger เดียวกันที่ B ไม่งั้นกลุ่มได้รายงานซ้ำ
// ★ เวลาด้านล่างเป็นการเดาจากเวลารันล่าสุดของ trigger ใน A (confirmed:false) — ยืนยันกับเจ้าของงานแล้วค่อยเปลี่ยนเป็น true
var GW_TRIGGER_PLAN = [
  { handler: 'triggerPushSalesReportToGroup', every: 'weekly', weekDay: 'TUESDAY', hour: 18, confirmed: false, note: 'ส่งรายงานยอดขายเข้ากลุ่ม (A: วันอังคาร ~18:00)' },
  { handler: 'sendMonthlyCompetitorReport', every: 'monthly', day: 2, hour: 9, confirmed: false, note: 'ส่งรายงานคู่แข่งรายเดือน (A: วันที่ 2 ~09:00)' }
];
var GW_TRIGGER_OPTIONAL_ = ['triggerPushWeeklyToGroup', 'triggerPushWeekly2ToGroup', 'triggerPushBlitzReportToGroup'];   // มีให้ แต่ A ไม่ได้ตั้งเวลาไว้

// ชื่อที่ trigger เรียก: รับเฉพาะ trigger จริงของโปรเจกต์นี้ (หน้าพิมพ์รายงานเป็นเว็บสาธารณะ เรียกฟังก์ชันที่ไม่ลงท้าย _ ได้)
function triggerPushSalesReportToGroup(e) { gwFromTrigger_(e, triggerPushSalesReportToGroup_); }
function triggerPushWeeklyToGroup(e) { gwFromTrigger_(e, triggerPushWeeklyToGroup_); }
function triggerPushWeekly2ToGroup(e) { gwFromTrigger_(e, triggerPushWeekly2ToGroup_); }
function triggerPushBlitzReportToGroup(e) { gwFromTrigger_(e, triggerPushBlitzReportToGroup_); }
function sendMonthlyCompetitorReport(e) { gwFromTrigger_(e, sendMonthlyCompetitorReport_); }
function gwFromTrigger_(e, fn) {
  var id = e && e.triggerUid ? String(e.triggerUid) : '';
  if (!id || !ScriptApp.getProjectTriggers().some(function(t) { return t.getUniqueId() === id; })) { console.warn('ข้าม: งานนี้รันได้จาก trigger เท่านั้น'); return; }
  TNK_LINK_USER_ = null;   // เข้ากลุ่ม = ลิงก์ไม่มีสิทธิ์ของใครติดไป
  fn();
}

function gwTriggerProblem_(p) {
  if (typeof globalThis[p.handler] !== 'function') return 'ไม่พบฟังก์ชัน ' + p.handler;
  if (p.every === 'weekly' && !(ScriptApp.WeekDay && ScriptApp.WeekDay[p.weekDay])) return 'weekDay ไม่ถูกต้อง: ' + p.weekDay;
  if (p.every === 'monthly' && !(p.day >= 1 && p.day <= 31)) return 'day ต้อง 1–31';
  if (['weekly', 'monthly', 'daily'].indexOf(p.every) < 0) return 'every ไม่ถูกต้อง: ' + p.every;
  if (!(p.hour >= 0 && p.hour <= 23)) return 'hour ต้อง 0–23';
  return '';
}

/** แสดงงานตามเวลาที่มีอยู่จริงในโปรเจ็กต์นี้ เทียบกับแผน (อ่านอย่างเดียว) */
function gwShowTriggers() {
  var have = ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction(); });
  console.log('trigger ที่มีอยู่ ' + have.length + ' ตัว: ' + (have.join(', ') || '(ไม่มี)'));
  GW_TRIGGER_PLAN.forEach(function(p) {
    console.log((have.indexOf(p.handler) >= 0 ? '✔ มีแล้ว  ' : (p.confirmed ? '… รอสร้าง ' : '? ยังไม่ยืนยัน ')) + p.handler + ' — ' + p.every + (p.weekDay ? ' ' + p.weekDay : '') + (p.day ? ' วันที่ ' + p.day : '') + ' ชม.' + p.hour + ' · ' + p.note);
  });
}

/** สร้างเฉพาะรายการที่ confirmed:true (แทนที่ trigger เดิมของฟังก์ชันเดียวกัน) · ตรวจทุกรายการก่อน ผิดข้อเดียว = ไม่สร้างอะไรเลย */
function gwSetupTriggers() {
  var todo = GW_TRIGGER_PLAN.filter(function(p) { return p.confirmed; });
  if (!todo.length) { console.log('ยังไม่มีรายการ confirmed:true ใน GW_TRIGGER_PLAN — ไม่สร้างอะไร (แก้เวลาให้ตรงความจริงแล้วเปลี่ยนเป็น true)'); return; }
  var bad = todo.map(function(p) { return { p: p, why: gwTriggerProblem_(p) }; }).filter(function(x) { return x.why; });
  if (bad.length) { bad.forEach(function(x) { console.log('❌ ' + x.p.handler + ': ' + x.why); }); console.log('ไม่สร้าง trigger ใดเลย'); return; }
  todo.forEach(function(p) {
    ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === p.handler) ScriptApp.deleteTrigger(t); });
    var b = ScriptApp.newTrigger(p.handler).timeBased();
    if (p.every === 'weekly') b = b.onWeekDay(ScriptApp.WeekDay[p.weekDay]).atHour(p.hour);
    else if (p.every === 'monthly') b = b.onMonthDay(p.day).atHour(p.hour);
    else b = b.everyDays(1).atHour(p.hour);
    b.create(); console.log('✔ สร้าง ' + p.handler);
  });
}
