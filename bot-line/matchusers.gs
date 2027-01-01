/**
 * ย้ายไอดี LINE ของพนักงานเดิมมาบอทใหม่ (ไอดีผูกกับ Provider เปลี่ยนบอทแล้วไอดีเปลี่ยนทุกคน)
 * พนักงานพิมพ์ ชื่อ นามสกุล ในกลุ่มที่มีบอทใหม่ → บันทึกแชทมีไอดีใหม่ของคนพิมพ์ → จับคู่กับแท็บ userId
 *
 * รันใน editor (ไม่ต้อง Deploy):
 *   1) matchGroupNames()   สร้างแท็บ "จับคู่ไอดี" ในไฟล์ Chat Log ให้คนตรวจ · รันซ้ำได้ ไม่ทับที่แก้ไว้
 *   2) applyGroupNames()   เขียนไอดีใหม่ลงคอลัมน์ A ของ userId เฉพาะแถวที่ช่อง "ใช้" เป็น Y · เก็บไอดีเดิมไว้ในแท็บเดียวกัน
 */
var MATCH_TAB = 'จับคู่ไอดี', MATCH_SURE = 0.85, MATCH_MIN = 0.55;
var MATCH_HEADERS = ['ใช้ (Y)', 'ชื่อที่พิมพ์ในกลุ่ม', 'ชื่อใน LINE', 'ตรงกับในทะเบียน (เลือกใหม่ได้)', 'ความมั่นใจ', 'ผล', 'ไอดีใหม่', 'ไอดีเดิม'];

function matchGroupNames() { matchRun_(matchPreview_); }
function applyGroupNames() { matchRun_(matchApply_); }
function matchRun_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('มีรอบอื่นทำงานอยู่');
  try { fn(); } catch (err) { console.error(err && err.stack || err); throw new Error('ไม่สำเร็จ ดูรายละเอียดใน Execution log'); } finally { lock.releaseLock(); }
}

/** โครงพยัญชนะของชื่อ ใช้เทียบไทยกับอังกฤษ: อัฐพล กับ Attapon ได้ tpn ทั้งคู่ */
function matchSkeleton_(word) {
  var w = String(word || '').toLowerCase().trim(), out = '';
  if (/[\u0E00-\u0E7F]/.test(w)) {
    var map = { 'กขคฆ': 'k', 'งนณ': 'n', 'จฉชฌ': 'c', 'ซศษส': 's', 'ดตฎฏทธถฐฑฒ': 't', 'บปพผภ': 'p', 'ฝฟ': 'f', 'ม': 'm', 'ญย': 'y', 'รลฬ': 'l', 'ว': 'w' };
    w = w.replace(/[ก-ฮ][ิุ]?์/g, '').replace(/รร/g, 'น').replace(/[^ก-ฮ]/g, '');
    for (var i = 0; i < w.length; i++) Object.keys(map).forEach(function(k) { if (k.indexOf(w.charAt(i)) >= 0) out += map[k]; });
  } else {
    out = w.replace(/[^a-z]/g, '').replace(/ng/g, 'n').replace(/ch/g, 'j').replace(/ph/g, 'p').replace(/[tsk]h/g, function(x) { return x.charAt(0); }).replace(/r(?=[^aeiouyr])/g, function(x, at) { return at > 1 ? '' : x; })
      .replace(/[aeiouh]/g, '').replace(/[gqc]/g, 'k').replace(/j/g, 'c').replace(/[xz]/g, 's').replace(/d/g, 't').replace(/b/g, 'p').replace(/v/g, 'w').replace(/r/g, 'l');
  }
  return out.replace(/(.)\1+/g, '$1').replace(/(.)[yw]$/, '$1').replace(/l$/, 'n').replace(/(.)[cs]$/, '$1t').replace(/(.)\1+/g, '$1');
}
function matchRatio_(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  var prev = [], cur, i, j;
  for (j = 0; j <= b.length; j++) prev[j] = j;
  for (i = 1; i <= a.length; i++) { cur = [i]; for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)); prev = cur; }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}
function matchWord_(a, b) {
  if (!a || !b) return 0;
  var thai = /[\u0E00-\u0E7F]/, same = thai.test(a) === thai.test(b);
  return same ? matchRatio_(String(a).toLowerCase(), String(b).toLowerCase()) : matchRatio_(matchSkeleton_(a), matchSkeleton_(b)) * 0.97;   // คนละภาษาไม่ให้เต็ม 100
}
/** typed = [ชื่อ, นามสกุล] · user = { first, last, remark } */
function matchScore_(typed, user) {
  var s = typed[1] ? matchWord_(typed[0], user.first) * 0.5 + matchWord_(typed[1], user.last) * 0.5 : matchWord_(typed[0], user.first) * 0.6;
  String(user.remark || '').split(/[\s()（）,\/]+/).forEach(function(w) { if (w.length > 2 && /[\u0E00-\u0E7F]/.test(w) && w === typed[0]) s = Math.max(s, 0.8); });   // ชื่อไทยในช่องหมายเหตุ
  return s;
}
/** บรรทัดที่หน้าตาเป็นชื่อคน: 2-3 คำ มีแต่ตัวอักษร · ตัดคำนำหน้า */
function matchNamesIn_(text) {
  return String(text || '').split(/\r?\n/).map(function(l) { return l.replace(/^\s*(ชื่อ|name)\s*[:：]?\s*/i, '').replace(/^(นางสาว|น\.ส\.|นาย|นาง|mr\.?|ms\.?|mrs\.?)\s*/i, '').trim().split(/\s+/); })
    .filter(function(w) { return w.length >= 2 && w.length <= 3 && w.every(function(x) { return /^[A-Za-z\u0E01-\u0E4E.]{2,25}$/.test(x); }); });
}

function matchOpen_() {
  var id = String(PropertiesService.getScriptProperties().getProperty(CHATLOG_PROP) || '').trim(), main = tnkProp_('TNK_SS_MAIN');
  if (!id || !main) throw new Error('ยังไม่ได้ตั้งค่า ' + CHATLOG_PROP + ' หรือ TNK_SS_MAIN');
  return { log: SpreadsheetApp.openById(id), users: SpreadsheetApp.openById(main).getSheetByName('userId') };
}
function matchUsers_(sheet) {
  return sheet.getDataRange().getValues().map(function(r, i) {
    var u = { row: i + 1, uid: String(r[0]).trim(), code: String(r[1]).trim(), first: String(r[2]).trim(), last: String(r[3]).trim(), type: String(r[4]).trim(), remark: Object.prototype.toString.call(r[5]) === '[object Date]' ? '' : String(r[5]) };
    u.label = u.code + ' | ' + u.first + ' ' + u.last; return u;
  }).slice(1).filter(function(u) { return u.code; });
}

function matchPreview_() {
  var f = matchOpen_(), users = matchUsers_(f.users), have = {}, people = {}, order = [];
  users.forEach(function(u) { have[u.uid] = true; });
  f.log.getSheetByName(CHATLOG_TAB).getDataRange().getValues().slice(1).forEach(function(r) {
    var uid = String(r[3]).trim(); if (r[1] !== CHATLOG_TALK || !/^U[0-9a-f]{32}$/.test(uid) || have[uid]) return;
    if (!people[uid]) { people[uid] = { line: '', names: [] }; order.push(uid); }
    people[uid].line = String(r[4] || people[uid].line); people[uid].names = people[uid].names.concat(matchNamesIn_(r[5]));
  });
  var sh = f.log.getSheetByName(MATCH_TAB) || f.log.insertSheet(MATCH_TAB), was = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, MATCH_HEADERS.length).getValues().forEach(function(r) { if (r[6]) was[String(r[6])] = r; });
  var rows = Object.keys(was).filter(function(u) { return was[u][7]; }).map(function(u) { return was[u]; });   // ที่เปลี่ยนไปแล้ว เก็บไว้เป็นประวัติ
  var fresh = order.filter(function(u) { return !(was[u] && was[u][7]); }).map(function(uid) {
    var p = people[uid], best = null;
    p.names.forEach(function(n) { users.forEach(function(u) { var s = Math.max(matchScore_([n[0], n[n.length - 1]], u), n.length > 2 ? matchScore_([n[0], n[1]], u) : 0); if (!best || s > best.s) best = { s: s, u: u, n: n }; }); });
    if (!p.names.length && !was[uid]) return null;                       // ยังไม่ได้พิมพ์ชื่อ แค่คุยกัน
    var ok = best && best.s >= MATCH_MIN, typed = best ? best.n.join(' ') : '';
    return { uid: uid, line: p.line, typed: typed, label: ok ? best.u.label : '', s: best ? best.s : 0, admin: ok && /^admin$/i.test(best.u.type) };
  }).filter(Boolean);
  var count = {}; fresh.forEach(function(x) { if (x.label) count[x.label] = (count[x.label] || 0) + 1; });
  fresh.forEach(function(x) {
    var old = was[x.uid], sure = x.s >= MATCH_SURE && count[x.label] === 1 && !x.admin;
    rows.push([old && old[3] ? old[0] : (sure ? 'Y' : ''), x.typed, x.line, old && old[3] ? old[3] : x.label, Math.round(x.s * 100) + '%', x.label ? (count[x.label] > 1 ? 'มีมากกว่า 1 คนตรงกับรายนี้ ตรวจก่อน' : (sure ? '' : 'ตรวจก่อน แล้วใส่ Y')) : 'ไม่พบในทะเบียน เลือกเอง หรือให้ลงทะเบียนใหม่', x.uid, '']);
  });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, MATCH_HEADERS.length).clearContent();
  if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
  sh.getRange(1, 1, 1, MATCH_HEADERS.length).setValues([MATCH_HEADERS]).setFontWeight('bold'); sh.setFrozenRows(1);
  if (rows.length) {
    sh.getRange(2, 1, rows.length, MATCH_HEADERS.length).setValues(rows.map(function(r) { return r.map(function(v, i) { return i === 1 || i === 2 ? chatLogText_(v, true) : v; }); }));
    sh.getRange(2, 4, rows.length, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(users.map(function(u) { return u.label; }), true).setAllowInvalid(false).build());
  }
  var waiting = users.filter(function(u) { return !rows.some(function(r) { return r[3] === u.label; }); });
  console.log('✅ แท็บ "' + MATCH_TAB + '" พร้อมตรวจ: ' + f.log.getUrl() + '\nรอตรวจ ' + fresh.length + ' คน (ใส่ Y ให้แล้ว ' + rows.filter(function(r) { return r[0] === 'Y' && !r[7]; }).length + ') · เปลี่ยนไอดีแล้ว ' + (rows.length - fresh.length) + ' คน');
  console.log('ในทะเบียนที่ยังไม่มีใครในกลุ่มจับคู่ด้วย ' + waiting.length + ' คน (รวมคนที่ใช้บอทใหม่อยู่แล้ว):\n' + waiting.map(function(u) { return u.label; }).join('\n'));
}

function matchApply_() {
  var f = matchOpen_(), users = matchUsers_(f.users), sh = f.log.getSheetByName(MATCH_TAB);
  if (!sh || sh.getLastRow() < 2) throw new Error('ยังไม่มีแท็บ ' + MATCH_TAB + ' — รัน matchGroupNames ก่อน');
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, MATCH_HEADERS.length).getValues(), picked = {}, done = 0, skip = [];
  var todo = rows.map(function(r, i) { return { i: i, r: r }; }).filter(function(x) { return /^y$/i.test(String(x.r[0]).trim()) && !x.r[7]; });
  todo.forEach(function(x) { picked[x.r[3]] = (picked[x.r[3]] || 0) + 1; });
  todo.forEach(function(x) {
    var uid = String(x.r[6]).trim(), same = users.filter(function(u) { return u.label === x.r[3]; }), why = '';
    if (!/^U[0-9a-f]{32}$/.test(uid)) why = 'ไอดีใหม่ไม่ถูกต้อง';
    else if (!same.length) why = 'ไม่พบรายนี้ในทะเบียน';
    else if (users.filter(function(u) { return u.code === same[0].code; }).length > 1) why = 'รหัสพนักงานซ้ำในทะเบียน แก้ในแท็บ userId ก่อน';
    else if (picked[x.r[3]] > 1) why = 'เลือกซ้ำกันมากกว่า 1 คน';
    else if (users.some(function(u) { return u.uid === uid; })) why = 'ไอดีนี้อยู่ในทะเบียนแล้ว';
    if (why) { skip.push(x.r[1] + ': ' + why); sh.getRange(x.i + 2, 6, 1, 1).setValues([['⚠️ ' + why]]); return; }
    sh.getRange(x.i + 2, 6, 1, 3).setValues([['✅ เปลี่ยนแล้ว', uid, same[0].uid || '-']]);   // เก็บไอดีเดิมก่อนเขียนทับ
    f.users.getRange(same[0].row, 1, 1, 1).setValues([[uid]]); same[0].uid = uid; done++;
  });
  SpreadsheetApp.flush();
  console.log('✅ เปลี่ยนไอดีแล้ว ' + done + ' คน เริ่มใช้บอทใหม่ได้ทันที' + (skip.length ? '\n⚠️ ข้าม ' + skip.length + ' คน:\n' + skip.join('\n') : ''));
}
