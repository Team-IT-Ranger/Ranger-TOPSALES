/**
 * บันทึกแชทของบอทไว้ไฟล์เดียว ทั้งคำสั่งฝั่ง Ranger TOPSALES และฝั่ง TNK ASSIS (1 ม.ค. 2027)
 *
 *   setupChatLog()   กดรันใน editor ครั้งเดียวหลัง Deploy: สร้างไฟล์ + ย้ายของเก่า (chatlog ของ UAT และ Track ของ TNK) มารวม
 *                    รันซ้ำได้ เติมเฉพาะแถวที่ยังไม่มี · ไม่ลบของเก่า
 *
 * Script Property BOT_CHATLOG_FILEID = ไฟล์ปลายทาง (setupChatLog ตั้งให้) · ยังไม่ตั้ง = เขียนลงแท็บ chatlog ของ UAT แบบเดิม
 * ★ ในกลุ่ม LINE เก็บทุกข้อความ (เจ้าของระบบสั่ง 1 ม.ค. 2027) แต่บอทตอบเฉพาะที่ขึ้นต้นด้วย / · คนคุยกันเองลงช่องระบบว่า "คุยในกลุ่ม"
 *   ปิดได้ทันทีไม่ต้อง Deploy: ตั้ง Script Property BOT_GROUP_LOG = off · รูป/สติกเกอร์เก็บแค่ว่าส่งอะไร ไม่เก็บไฟล์
 * ★ ลิงก์ในคำตอบถูกตัดส่วนหลัง ? ทิ้งก่อนเก็บ — ลิงก์เฉพาะตัวของ TNK ใช้แทนการล็อกอินได้ ห้ามให้คนเปิดชีตหยิบไปใช้
 */
var CHATLOG_PROP = 'BOT_CHATLOG_FILEID', CHATLOG_TAB = 'chatlog';
var CHATLOG_HEADERS = ['เวลา', 'ระบบ', 'แชท', 'LINE User ID', 'ชื่อ', 'ข้อความ', 'คำตอบ', 'Group ID', 'ชื่อกลุ่ม'];
var CHATLOG_RANGER = 'Ranger TOPSALES', CHATLOG_TNK = 'TNK ASSIS', CHATLOG_TALK = 'คุยในกลุ่ม';
var CHATLOG_TYPES = { image: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', file: 'ไฟล์', location: 'ตำแหน่ง', sticker: 'สติกเกอร์' };

var chatSource_ = null;    // event.source ของข้อความที่กำลังตอบ (ตั้งใน handleLineEvent_)
var chatCapture_ = null;   // คำตอบที่ฝั่ง TNK ส่งออกระหว่างทำงาน · null = ไม่ได้เก็บ (เช่น รายงานเข้ากลุ่มตามเวลา)

/** ข้อความล้วนเสมอ: ตัดลิงก์ลับ จำกัดความยาว และกันข้อความที่ขึ้นต้นเหมือนสูตรถูกชีตคำนวณ · human = คนพิมพ์ ตัดเฉพาะลิงก์ของระบบเรา */
function chatLogText_(v, human) {
  var s = String(v === null || v === undefined ? '' : v).replace(human ? /(https?:\/\/script\.google(?:usercontent)?\.com\/[^\s?"']+)\?[^\s"']*/g : /(https?:\/\/[^\s?"']+)\?[^\s"']*/g, '$1?…').slice(0, 5000);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
function chatLogMessages_(messages) {
  return (messages || []).map(function(m) { return m.type === 'text' ? m.text : ('[' + m.type + '] ' + (m.altText || '')); }).join('\n');
}

/** log ต้องไม่มีวันทำให้บอทตอบผู้ใช้ไม่ได้ — พังก็แค่ log ครั้งนั้นหาย */
function logChat_(lineUserId, displayName, userMessage, responseMessage, system) {
  try {
    var id = String(PropertiesService.getScriptProperties().getProperty(CHATLOG_PROP) || '').trim();
    var name = displayName || chatLogName_(lineUserId), q = chatLogText_(userMessage, true), a = chatLogText_(responseMessage);
    if (!id && system === CHATLOG_TALK) return;
    if (!id) { chatLogOldSheet_(true).appendRow([new Date(), lineUserId, name, q, a]); return; }
    var src = chatSource_ || {}, inGroup = src.type === 'group' || src.type === 'room';
    var sh = SpreadsheetApp.openById(id).getSheetByName(CHATLOG_TAB), gid = src.groupId || src.roomId || '';
    sh.appendRow(
      [new Date(), system || CHATLOG_RANGER, inGroup ? 'กลุ่ม' : 'เดี่ยว', lineUserId, chatLogText_(name), q, a, gid, chatLogText_(chatLogGroupName_(src.groupId, sh))]);
  } catch (err) {
    console.error('logChat_ error: ' + err);
  }
}

/** ชื่อจากทะเบียน TNK ก่อน ไม่มีค่อยถาม LINE · จำไว้ 6 ชม. · ทำหลังตอบผู้ใช้แล้ว จึงไม่ถ่วงคำตอบ */
function chatLogName_(lineUserId) {
  if (!lineUserId) return '';
  var cache = CacheService.getScriptCache(), key = 'chatname_' + lineUserId, name = cache.get(key) || '';
  if (name) return name === '-' ? '' : name;
  try { name = chatLogTnkNames_()[lineUserId] || ''; } catch (err) { console.error('chatLogName_ error: ' + err); }
  name = name || chatLogMemberName_(lineUserId) || fetchLineDisplayName_(lineUserId) || '';
  cache.put(key, name || '-', name ? 21600 : 3600);   // หาไม่เจอก็จำไว้ 1 ชม. ไม่ไปถามใหม่ทุกข้อความ
  return name;
}
/** ชื่อกลุ่ม LINE ปัจจุบัน · จำไว้ 6 ชม. (เปลี่ยนชื่อกลุ่มแล้วตามทันเอง) · ห้องแชทแบบ room ไม่มีชื่อให้ถาม */
function chatLogGroupName_(groupId, sh) {
  if (!groupId) return '';
  var cache = CacheService.getScriptCache(), key = 'chatgroup_' + groupId, name = cache.get(key) || '';
  if (name) return name;
  try {
    if (sh) chatLogHeader_(sh);
    var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/group/' + encodeURIComponent(groupId) + '/summary', { headers: { Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) name = JSON.parse(res.getContentText()).groupName || '';
  } catch (err) { console.error('chatLogGroupName_ error: ' + err); }
  if (name) cache.put(key, name, 21600);
  return name;
}
/** ไฟล์ที่สร้างก่อนมีคอลัมน์ชื่อกลุ่ม: เติมหัวคอลัมน์ให้เอง */
function chatLogHeader_(sh) { var r = sh.getRange(1, 1, 1, CHATLOG_HEADERS.length); if (!r.getValues()[0][CHATLOG_HEADERS.length - 1]) r.setValues([CHATLOG_HEADERS]); }
/** ชื่อสมาชิกในกลุ่ม — คนที่ไม่ได้เพิ่มบอทเป็นเพื่อนถามชื่อได้ทางนี้เท่านั้น */
function chatLogMemberName_(lineUserId) {
  var src = chatSource_ || {}, where = src.groupId ? 'group/' + src.groupId : (src.roomId ? 'room/' + src.roomId : '');
  if (!where) return '';
  try {
    var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/' + where + '/member/' + encodeURIComponent(lineUserId), { headers: { Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') }, muteHttpExceptions: true });
    return res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).displayName || '') : '';
  } catch (err) { console.error('chatLogMemberName_ error: ' + err); return ''; }
}
/** ข้อความที่คนคุยกันในกลุ่ม (ไม่ใช่การเรียกบอท): บันทึกเงียบๆ ไม่ตอบ · คืน true = จบ ไม่ต้องทำอะไรต่อ */
function chatLogGroupTalk_(event) {
  var src = (event && event.source) || {}, m = event && event.type === 'message' && event.message;
  if (!m || (src.type !== 'group' && src.type !== 'room') || (m.type === 'text' && /^\s*[\/／]/.test(m.text || ''))) return false;
  if (!/^off$/i.test(String(PropertiesService.getScriptProperties().getProperty('BOT_GROUP_LOG') || '').trim()))
  {
    logChat_(src.userId || '', '', m.type === 'text' ? m.text : '[' + (CHATLOG_TYPES[m.type] || m.type) + ']' + (m.fileName ? ' ' + m.fileName : ''), '', CHATLOG_TALK);
    if (src.groupId && typeof matchAuto_ === 'function') matchAuto_(event, chatLogGroupName_(src.groupId, null));   // แจ้งชื่อเพื่อย้ายไอดี (matchusers.gs)
  }
  return true;
}
function chatLogTnkFile_() { var id = typeof tnkProp_ === 'function' ? tnkProp_('TNK_SS_MAIN') : ''; return id ? SpreadsheetApp.openById(id) : null; }
function chatLogTnkNames_() {
  var ss = chatLogTnkFile_(), sh = ss && ss.getSheetByName('userId'), out = {};
  if (sh) sh.getDataRange().getValues().forEach(function(r) { if (r[0] && r[2]) out[String(r[0]).trim()] = String(r[2]).trim(); });
  return out;
}

/** โค้ดฝั่ง TNK เรียกอินเทอร์เน็ตผ่านตัวนี้ (build-bot-legacy.mjs เปลี่ยนให้) — จดคำตอบที่ส่งเข้า LINE ไว้ลง log */
function tnkFetch_(url, options) {
  var res = UrlFetchApp.fetch(url, options);
  if (chatCapture_) {
    try {
      if (/\/bot\/message\/(reply|push)$/.test(url)) chatCapture_.push(chatLogMessages_(JSON.parse(options.payload).messages));
      else if (/\/bot\/group\/[^\/]+\/summary$/.test(url)) chatCapture_.push('[ชื่อกลุ่ม] ' + JSON.parse(res.getContentText()).groupName);
    } catch (err) {}
  }
  return res;
}

/** ทำคำสั่งฝั่ง TNK แล้วบันทึกแชท แม้คำสั่งล้มกลางทาง (error เดิมยังถูกโยนต่อ) */
function tnkRunLogged_(event) {
  chatCapture_ = [];
  try { tnkDoPost_({ postData: { contents: JSON.stringify({ events: [event] }) } }); }
  finally {
    var said = chatCapture_; chatCapture_ = null;
    logChat_((event.source && event.source.userId) || '', '', String(event.message.text || '').trim(), said.join('\n') || '(ไม่มีคำตอบ)', CHATLOG_TNK);
  }
}

/** แท็บ chatlog เดิมใน Central Sheet ของ UAT */
function chatLogOldSheet_(create) {
  var ss = SpreadsheetApp.openById(uatFileId_()), sh = ss.getSheetByName('chatlog');
  if (!sh && create) { sh = ss.insertSheet('chatlog'); sh.appendRow(['timestamp', 'line_user_id', 'line_display_name', 'user_message', 'response_message']); }
  return sh;
}

// ───────── ตั้งค่าครั้งเดียว (รันใน editor) · หน้าเว็บเรียกฟังก์ชันที่ไม่ลงท้าย _ ได้ จึงห้าม return ข้อมูล ─────────
function setupChatLog() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('มีการตั้งค่ารอบอื่นทำงานอยู่');
  try { chatLogSetup_(); } catch (err) { console.error(err && err.stack || err); throw new Error('ไม่สำเร็จ ดูรายละเอียดใน Execution log'); } finally { lock.releaseLock(); }
}
function chatLogSetup_() {
  var props = PropertiesService.getScriptProperties(), id = String(props.getProperty(CHATLOG_PROP) || '').trim(), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('TNK SalesBOT - Chat Log'); id = ss.getId();
    var first = ss.getSheets()[0]; first.setName(CHATLOG_TAB); first.getRange(1, 1, 1, CHATLOG_HEADERS.length).setValues([CHATLOG_HEADERS]).setFontWeight('bold'); first.setFrozenRows(1);
    first.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
    props.setProperty(CHATLOG_PROP, id);   // ตั้งทันที: ล้มหลังจากนี้แล้วรันซ้ำ จะใช้ไฟล์เดิม ไม่สร้างไฟล์ที่สอง
  }
  try {                                    // วางข้างไฟล์หลักของ TNK · ย้ายไม่ได้ก็ใช้งานได้ปกติ
    var tnkId = typeof tnkProp_ === 'function' ? tnkProp_('TNK_SS_MAIN') : '', dirs = tnkId ? DriveApp.getFileById(tnkId).getParents() : null;
    if (dirs && dirs.hasNext()) { var dir = dirs.next(), file = DriveApp.getFileById(id), now = file.getParents(); if (!now.hasNext() || now.next().getId() !== dir.getId()) file.moveTo(dir); }
  } catch (err) { console.warn('ย้ายไฟล์เข้าโฟลเดอร์ TNK ASSIS ไม่ได้ (ใช้งานได้ปกติ ย้ายเองได้): ' + err.message); }

  var sh = ss.getSheetByName(CHATLOG_TAB), have = {}, key = function(t, sys, uid, q) { return Math.floor(t.getTime() / 1000) + '|' + sys + '|' + uid + '|' + String(q).replace(/^'/, ''); };
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function(r) { if (chatLogIsDate_(r[0])) have[key(r[0], r[1], r[3], r[5])] = true; });
  var add = [], names = {}, count = { old: 0, track: 0, skip: 0 };
  try { names = chatLogTnkNames_(); } catch (err) { console.warn('อ่านชื่อจากทะเบียน TNK ไม่ได้: ' + err.message); }
  var put = function(which, t, sys, uid, name, q, a, chat) {
    if (!chatLogIsDate_(t)) { if (uid || q) count.skip++; return; }
    uid = String(uid || '').trim(); q = chatLogText_(q);
    var k = key(t, sys, uid, q); if (have[k]) return;
    have[k] = true; count[which]++; add.push([t, sys, chat, uid, chatLogText_(name || names[uid] || ''), q, chatLogText_(a), '', '']);
  };
  var old = chatLogOldSheet_(false);
  if (old && old.getLastRow() > 1) old.getDataRange().getValues().slice(1).forEach(function(r) { put('old', r[0], CHATLOG_RANGER, r[1], r[2], r[3], r[4], ''); });
  var tnk = chatLogTnkFile_(), track = tnk && tnk.getSheetByName('Track');
  if (track && track.getLastRow() > 0) track.getRange(1, 1, track.getLastRow(), Math.max(5, track.getLastColumn())).getValues().forEach(function(r) { put('track', r[2], CHATLOG_TNK, r[0], '', r[1], r[4], ''); });
  if (add.length) {
    var start = sh.getLastRow() + 1, need = start + add.length - 1;
    if (need > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
    for (var i = 0; i < add.length; i += 5000) { var part = add.slice(i, i + 5000); sh.getRange(start + i, 1, part.length, CHATLOG_HEADERS.length).setValues(part); }
    sh.sort(1);
  }
  console.log('✅ บันทึกแชทรวมไฟล์เดียวแล้ว: ' + ss.getName() + '\n' + ss.getUrl() + '\nย้ายของเก่าเข้ามา: Ranger ' + count.old + ' · TNK ' + count.track + ' รายการ (ของเดิมไม่ถูกลบ)' + (count.skip ? ' · ข้ามแถวที่ไม่มีวันเวลา ' + count.skip : ''));
}
function chatLogIsDate_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
