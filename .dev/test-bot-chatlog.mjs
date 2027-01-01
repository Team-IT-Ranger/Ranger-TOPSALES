// เทสต์บันทึกแชทไฟล์เดียว (bot-line/chatlog.gs)   node .dev/test-bot-chatlog.mjs
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bot-line');
let pass = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { console.error('✗ ' + n + '\n  ' + e.stack.split('\n').slice(0, 4).join('\n  ')); process.exitCode = 1; } };
class Sheet { constructor(rows = []) { this.v = rows; this.max = 5; }
  put(r, c, x) { (this.v[r - 1] = this.v[r - 1] || [])[c - 1] = typeof x === 'string' ? x.replace(/^'/, '') : x; if (typeof x === 'string') assert.ok(!/^[=+@]/.test(x), 'ข้อความถูกอ่านเป็นสูตร: ' + x); }
  appendRow(r) { const n = this.v.length + 1; r.forEach((x, j) => this.put(n, j + 1, x)); } getLastRow() { return this.v.length; } getLastColumn() { return Math.max(0, ...this.v.map((r) => r.length)); } getMaxRows() { return this.max; } insertRowsAfter(_, n) { this.max += n; }
  setName(n) { this.name = n; } setFrozenRows() {} sort(c) { const h = this.v.shift(); this.v.sort((a, b) => a[c - 1] - b[c - 1]); this.v.unshift(h); } getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r, c, n, w) { const s = this, o = { getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: w }, (_, j) => (s.v[r - 1 + i] || [])[c - 1 + j] ?? '')), setValues: (v) => { assert.ok(r + n - 1 <= s.max); v.forEach((x, i) => x.forEach((y, j) => s.put(r + i, c + j, y))); return o; }, setFontWeight: () => o, setNumberFormat: () => o }; return o; } }
const mk = (props = {}) => {
  const P = { LINE_CHANNEL_ACCESS_TOKEN: 'tok', TNK_SS_MAIN: 'TNK', TNK_WEBAPP_URL: 'https://script.google.com/x/exec', CENTRAL_SHEET_FILEID_UAT: 'UAT', ...props }, logs = [], created = [], sent = [];
  const files = { TNK: { userId: new Sheet([['userId', 'code', 'name'], ['U1', 'S1', 'สมชาย']]), Track: new Sheet([['U1', 'reg', new Date('2026-12-01T03:00:00Z'), 'text'], ['U1', '=1+1', new Date('2026-12-02T03:00:00Z'), 'text'], ['userId', 'msg', 'date', '']]) },
    UAT: { chatlog: new Sheet([['timestamp', 'line_user_id', 'line_display_name', 'user_message', 'response_message'], [new Date('2026-11-01T03:00:00Z'), 'U2', 'ดาว', 'สต็อก 1', 'มี 5']]) }, LOG: { chatlog: new Sheet([['เวลา']]) } };
  const wrap = (id) => ({ getId: () => id, getName: () => 'N', getUrl: () => 'https://sheet/' + id, getSheetByName: (n) => (files[id] || {})[n] || null, getSheets: () => Object.values(files[id]), insertSheet: (n) => (files[id][n] = new Sheet()) });
  const ctx = vm.createContext({ console: { log: (m) => logs.push(m), warn: (m) => logs.push('W' + m), error: (m) => logs.push('E' + m) }, files, P, logs, created, sent,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => P[k] ?? null, getProperties: () => P, setProperty: (k, v) => { P[k] = v; } }) }, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { openById: (id) => { if (!files[id]) throw new Error('ไม่พบ ' + id); return wrap(id); }, create: () => { const s = new Sheet(); files.NEW = { chatlog: s }; created.push(1); return wrap('NEW'); } }, DriveApp: { getFileById: () => { throw new Error('no drive'); } },
    UrlFetchApp: { fetch: (u) => (sent.push(u), { getResponseCode: () => (/\/profile\/.*NOFRIEND/.test(u) ? 404 : 200), getContentText: () => (/summary/.test(u) ? '{"groupName":"ทีมขาย"}' : /\/member\//.test(u) ? '{"displayName":"สมาชิกกลุ่ม"}' : /profile/.test(u) ? '{"displayName":"ชื่อ LINE"}' : '{}') }) } });
  for (const f of ['code.js', 'gateway.gs', 'chatlog.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx); ctx.tnkProp_ = (k) => P[k] || ''; ctx.seenEvent_ = () => false; ctx.gwAuthEnabled_ = () => false; return ctx;
};
const ev = (text, o = {}) => ({ type: 'message', replyToken: 'r', source: { type: 'user', userId: 'U1', ...o }, message: { type: 'text', text } });
const say = (c, url, messages) => c.tnkFetch_('https://api.line.me/v2/bot/message/' + url, { payload: JSON.stringify({ messages }) });
t('คำสั่ง TNK: เก็บชื่อ คำตอบทุกข้อความ และตัดลิงก์ลับ', () => {
  const c = mk({ BOT_CHATLOG_FILEID: 'LOG' }); c.tnkDoPost_ = () => { say(c, 'reply', [{ type: 'text', text: 'เปิด https://script.google.com/x/exec?page=admin&t=SECRET ได้เลย' }]); say(c, 'push', [{ type: 'flex', altText: 'เมนู' }]); };
  c.handleLineEvent_(ev('reg')); const r = c.files.LOG.chatlog.v[1]; assert.deepEqual(Array.from(r.slice(1)), ['TNK ASSIS', 'เดี่ยว', 'U1', 'สมชาย', 'reg', 'เปิด https://script.google.com/x/exec?… ได้เลย\n[flex] เมนู', '', '']); assert.equal(c.files.TNK.Track.v.length, 3);
});
t('กลุ่ม: เก็บ Group ID และชื่อกลุ่ม · คนที่ไม่อยู่ในทะเบียนใช้ชื่อในกลุ่ม', () => {
  const c = mk({ BOT_CHATLOG_FILEID: 'LOG' }); c.tnkDoPost_ = () => c.tnkFetch_('https://api.line.me/v2/bot/group/G9/summary', {}); const g = { type: 'group', groupId: 'G9', userId: 'U9' };
  c.handleLineEvent_(ev('/groupid', g)); assert.deepEqual(Array.from(c.files.LOG.chatlog.v[1].slice(2)), ['กลุ่ม', 'U9', 'สมาชิกกลุ่ม', '/groupid', '[ชื่อกลุ่ม] ทีมขาย', 'G9', 'ทีมขาย']); assert.equal(c.files.LOG.chatlog.v[0][8], 'ชื่อกลุ่ม');
  c.replyAndLog_('r', 'U1', 'ก', '/id', 'x'); assert.equal(c.files.LOG.chatlog.v[2][8], 'ทีมขาย'); c.chatSource_ = { type: 'room', roomId: 'R1', userId: 'U1' }; c.replyAndLog_('r', 'U1', 'ก', '/id', 'x'); assert.deepEqual(Array.from(c.files.LOG.chatlog.v[3].slice(7)), ['R1', '']);
});
t('คำสั่งล้ม: ยังบันทึก · log พังไม่กระทบการตอบ · งานตามเวลาไม่ถูกเก็บ', () => {
  const c = mk({ BOT_CHATLOG_FILEID: 'LOG' }); c.tnkDoPost_ = () => { throw new Error('x'); }; c.handleLineEvent_(ev('weekly')); assert.equal(c.files.LOG.chatlog.v[1][6], '(ไม่มีคำตอบ)'); say(c, 'push', [{ type: 'text', text: 'a' }]); assert.equal(c.files.LOG.chatlog.v.length, 2);
  const d = mk({ BOT_CHATLOG_FILEID: 'หาย' }); d.tnkDoPost_ = () => {}; assert.doesNotThrow(() => d.handleLineEvent_(ev('weekly')));
});
t('ฝั่ง Ranger ลงไฟล์เดียวกัน · ข้อความคล้ายสูตรไม่ถูกคำนวณ', () => { const c = mk({ BOT_CHATLOG_FILEID: 'LOG' }); c.replyAndLog_('r', 'U1', 'ก', '=HYPERLINK(1)', '-5 ชิ้น'); assert.deepEqual(Array.from(c.files.LOG.chatlog.v[1].slice(1, 7)), ['Ranger TOPSALES', 'เดี่ยว', 'U1', 'ก', '=HYPERLINK(1)', '-5 ชิ้น']); });
t('ยังไม่ตั้งค่า = เขียนลง chatlog เดิม', () => { const c = mk(); c.replyAndLog_('r', 'U1', 'ก', 'q', 'a'); assert.deepEqual(Array.from(c.files.UAT.chatlog.v[2].slice(1)), ['U1', 'ก', 'q', 'a']); });
t('setupChatLog: รวมของเก่าเรียงเวลา เติมชื่อ · รันซ้ำไม่ซ้ำและไม่สร้างไฟล์ใหม่ · เก็บตกแถวที่มาทีหลัง', () => {
  const c = mk(); c.setupChatLog(); const v = c.files.NEW.chatlog.v; assert.equal(c.P.BOT_CHATLOG_FILEID, 'NEW'); assert.deepEqual(v.map((r) => r[5]), ['ข้อความ', 'สต็อก 1', 'reg', '=1+1']); assert.deepEqual([v[1][4], v[2][4], v[2][1]], ['ดาว', 'สมชาย', 'TNK ASSIS']);
  c.files.TNK.Track.v.push(['U1', 'pro', new Date('2026-12-03T00:00:00Z'), 'text']); c.setupChatLog(); assert.equal(v.length, 5); assert.equal(c.created.length, 1); assert.ok(c.logs.some((l) => /Ranger 1 · TNK 2/.test(l))); assert.equal(c.files.TNK.Track.v.length, 4);
});
t('คุยกันเองในกลุ่ม: เก็บทุกข้อความ ไม่ตอบ ไม่เรียกคำสั่ง · รูปเก็บแค่ชนิด · ลิงก์ทั่วไปไม่ถูกตัด', () => {
  const c = mk({ BOT_CHATLOG_FILEID: 'LOG' }), g = { type: 'group', groupId: 'G9', userId: 'U9' }; c.tnkDoPost_ = () => { throw new Error('ห้ามเรียก'); };
  c.handleLineEvent_(ev('ยอดขายเป็นไง https://youtu.be/a?v=1', g)); c.handleLineEvent_({ ...ev('', g), message: { type: 'image', id: '1' } }); c.handleLineEvent_(ev('https://script.google.com/x/exec?t=SECRET', g)); c.handleLineEvent_(ev('reg', { type: 'room', roomId: 'R1', userId: 'U1' }));
  const v = c.files.LOG.chatlog.v.slice(1); assert.deepEqual(Array.from(v[0].slice(1)), ['คุยในกลุ่ม', 'กลุ่ม', 'U9', 'สมาชิกกลุ่ม', 'ยอดขายเป็นไง https://youtu.be/a?v=1', '', 'G9', 'ทีมขาย']); assert.deepEqual(v.map((r) => r[5]), ['ยอดขายเป็นไง https://youtu.be/a?v=1', '[รูปภาพ]', 'https://script.google.com/x/exec?…', 'reg']);
  assert.ok(!c.sent.some((u) => /message\/(reply|push)/.test(u)));
});
t('ปิดได้ด้วย BOT_GROUP_LOG=off · ยังไม่ตั้งไฟล์ = ไม่เก็บ · คำสั่ง / ยังทำงาน · แชทเดี่ยวไม่เข้าทางนี้', () => {
  const g = { type: 'group', groupId: 'G9', userId: 'U9' }, c = mk({ BOT_CHATLOG_FILEID: 'LOG', BOT_GROUP_LOG: 'off' }); c.handleLineEvent_(ev('คุย', g)); assert.equal(c.files.LOG.chatlog.v.length, 1); c.tnkDoPost_ = () => {}; c.handleLineEvent_(ev('/reg', g)); assert.equal(c.files.LOG.chatlog.v[1][1], 'TNK ASSIS');
  const d = mk(); d.handleLineEvent_(ev('คุย', g)); assert.equal(d.files.UAT.chatlog.v.length, 2); assert.equal(d.chatLogGroupTalk_(ev('reg')), false);
});
console.log(pass + ' passed');
