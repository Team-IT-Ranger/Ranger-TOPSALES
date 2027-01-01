// ทดสอบเครื่องยนต์ TNK ในบอท (tnklegacy.gs + gateway.gs) — รัน: node .dev/test-bot-tnk-legacy.mjs
// เน้น: ทุกคำสั่งของบอทเดิมรันผ่านจนจบโดยไม่มี ReferenceError/TypeError และตอบกลับทาง LINE
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import path from 'node:path';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bot-line');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n', e.stack || e.message); process.exitCode = 1; } };
const WEB = 'https://script.google.com/macros/s/AKfycbTNKWEB_1/exec';
const OWN = ['U_OK', 'สมชาย'];

function mk({ props = {}, regUser = true, role = 'Sales', fwd } = {}) {
  const P = { LINE_CHANNEL_ACCESS_TOKEN: 'tok', TNK_SS_MAIN: 'SSMAIN', TNK_WEBAPP_URL: WEB, ...props };
  const errs = [], fetches = [], appended = [], mails = [];
  const mkSheet = (name) => new Proxy({}, { get: (_, k) => {
    if (k === 'getDataRange' || k === 'getRange') return () => ({ getValues: () => rowsFor(name), getValue: () => '', setValue() {}, setValues() {}, getDisplayValues: () => rowsFor(name), getDisplayValue: () => '' });
    if (k === 'getLastRow') return () => rowsFor(name).length; if (k === 'getLastColumn') return () => 10;
    if (k === 'appendRow') return (r) => { appended.push({ name, r }); };
    if (k === 'getName') return () => name;
    return () => undefined; } });
  const rowsFor = (name) => name === 'userId'
    ? [['userId', 'Sales Code', 'Sales Name', 'Region', 'Role', 'Distributor'], ...(regUser ? [['U_OK', 'S01', 'สมชาย', 'R1', role, 'SSP']] : [])]
    : [['h1', 'h2', 'h3']];
  const ss = { getSheetByName: (n) => mkSheet(n), getSheets: () => [], getId: () => 'x', getUrl: () => 'https://x', getSheetId: () => 1 };
  const ctx = {
    console: { log() {}, error: (m) => errs.push(String(m)), warn() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => P[k] ?? null, getProperties: () => ({ ...P }) }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    UrlFetchApp: { fetch: (u, o) => { fetches.push({ u, o }); return { getResponseCode: () => 200, getContentText: () => '{}', getBlob: () => ({}) }; } },
    Utilities: { formatDate: () => '2026-11-05', getUuid: () => 'uuid-1', sleep() {}, base64Encode: () => '', newBlob: () => ({}) },
    ContentService: { createTextOutput: () => ({ setMimeType: () => ({}) }), MimeType: { JSON: 1 } },
    SpreadsheetApp: { openById: () => ss, create: () => ss, flush() {} },
    ScriptApp: { getOAuthToken: () => 'oauth', getService: () => ({ getUrl: () => 'https://BOT/exec' }), getProjectTriggers: () => [], newTrigger: () => { throw new Error('no triggers'); } },
    DriveApp: { getFolderById: () => ({ getFiles: () => ({ hasNext: () => false }), getFilesByName: () => ({ hasNext: () => false }), getFolders: () => ({ hasNext: () => false }) }), getFileById: () => ({}) },
    MailApp: { sendEmail: (o) => mails.push(o) }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  };
  vm.createContext(ctx);
  for (const f of ['code.js', 'gateway.gs', 'tnkauth.gs', 'chatlog.gs', 'tnklegacy.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  const replies = []; ctx.replyMessage_ = (tok, text) => replies.push({ tok, text }); ctx.replyMessages_ = (tok, m) => replies.push({ tok, m });
  ctx.logChat_ = () => {}; ctx.seenEvent_ = () => false;
  return { ctx, errs, fetches, appended, mails, replies };
}
const ev = (text, o = {}) => ({ type: 'message', webhookEventId: 'E' + Math.random(), replyToken: 'rt', source: { type: o.src || 'user', userId: o.uid || 'U_OK', groupId: 'G1' }, message: { type: 'text', text } });
const lineReplies = (h) => h.fetches.filter((f) => /api\.line\.me/.test(f.u));
const BAD = /is not defined|is not a function|Cannot read|undefined/i;

t('พร้อมใช้: tnkLocalReady_ true เมื่อมี TNK_SS_MAIN + https TNK_WEBAPP_URL', () => {
  assert.equal(mk().ctx.tnkLocalReady_(), true);
  assert.equal(mk({ props: { TNK_WEBAPP_URL: 'http://x' } }).ctx.tnkLocalReady_(), false);
  assert.equal(mk({ props: { TNK_SS_MAIN: '' } }).ctx.tnkLocalReady_(), false);
});
t('ไม่ตั้งค่า TNK = ไม่จัดการ (คืน false ให้ Ranger ทำต่อ)', () => {
  const h = mk({ props: { TNK_SS_MAIN: '' } }); assert.equal(h.ctx.gwRoute_(ev('C 1 x')), false); assert.equal(h.fetches.length, 0);
});
t('TNK_FORWARD_URL มาก่อนเครื่องยนต์ในบอท', () => {
  const h = mk({ props: { TNK_FORWARD_URL: 'https://script.google.com/macros/s/AKfyX/exec' } });
  h.ctx.gwRoute_(ev('reg')); assert.ok(h.fetches.some((f) => f.u.includes('AKfyX'))); assert.ok(!h.errs.length);
});
const CMDS = ['ไอดี', 'ลงทะเบียน 12345 สมชาย ใจดี', 'reg', 'C 359 นครปฐม', 'C X ร้านทดสอบ', 'cx ร้าน', 'ยอดขาย', 'sales', 'target', 'รายงานยอดขาย', 'ยอดขายจริง', 'blitz', 'บลิทซ์', 'รีพอร์ตพี่ยุ่น', 'plan', 'route', 'แผน', 'pro', 'โปร', 'health', 'freq', 'พื้นที่ของฉัน', 'สรุปสัปดาห์', 'weekly', 'weekly2', 'งานรายบุคคล', 'help', 'เมนู', 'groupid'];
for (const c of CMDS) t('บอทเดิม: ' + c + ' รันจนจบ ไม่มี error', () => {
  const h = mk(); const handled = h.ctx.gwRoute_(ev(c));
  assert.equal(handled, true, 'ต้องจัดการเอง'); const bad = h.errs.filter((e) => BAD.test(e)); assert.deepEqual(bad, [], bad.join('|'));
  assert.ok(!h.replies.some((r) => /ใช้งานไม่ได้|ขัดข้อง/.test(r.text || '')), 'ไม่ควรตกไปข้อความล่ม');
});
t('พิมพ์แค่ C → การ์ดให้ไปเลือกร้านในหน้าเช็คอิน (ไม่มีช่องข้อความว่าง ซึ่ง LINE จะปฏิเสธทั้งใบ)', () => {
  const h = mk(); assert.equal(h.ctx.gwRoute_(ev('C')), true); const p = lineReplies(h).map((f) => f.o.payload).join('');
  assert.ok(p.includes('เลือกร้านและเช็คอิน') && p.includes('linkToken=')); assert.ok(!/"text":"\s*"/.test(p));
});
t('reg ของ Admin: แชทส่วนตัวได้ลิงก์เฉพาะตัว · ในกลุ่มไม่ส่งลิงก์', () => {
  const h = mk({ role: 'Admin' }); h.ctx.gwRoute_(ev('reg')); const p = lineReplies(h).map((f) => f.o.payload).join('');
  assert.match(p, /page=admin&t=/); const g = mk({ role: 'Admin' }); g.ctx.gwRoute_(ev('/reg', { src: 'group' })); assert.ok(!lineReplies(g).map((f) => f.o.payload).join('').includes('page=admin'));
});
t('ลิงก์หน้าเว็บ: แชทส่วนตัวแนบสิทธิ์เฉพาะตัว · ในกลุ่มไม่แนบ · ไม่ส่ง LINE User ID ในลิงก์แล้ว', () => {
  const out = (c, o, m) => { const h = mk(m); h.ctx.gwRoute_(ev(c, o)); assert.ok(!h.errs.length, c + h.errs); return lineReplies(h).map((f) => f.o.payload).join(''); };
  for (const [c, q] of [['plan', 'route'], ['health', 'health'], ['พื้นที่ของฉัน', 'myarea'], ['portal', 'portal'], ['C', 'portal_edit']]) {
    const p = out(c); assert.match(p, new RegExp('page=' + q + '&t=uuid-1'), c); assert.ok(!/uid=/.test(p), c);
    assert.ok(!/page=\w+&t=/.test(out('/' + c, { src: 'group' })), c);
  }
  assert.ok(!/page=portal/.test(out('portal', { uid: 'U_NEW' }, { regUser: false })));
});
t('งานส่งเข้ากลุ่ม: เรียกจากหน้าเว็บไม่ได้ ต้องเป็น trigger จริง', () => {
  const h = mk({ props: { TNK_LINE_GROUP_ID: 'G1' } }); let n = 0; h.ctx.triggerPushSalesReportToGroup_ = () => { n++; }; h.ctx.ScriptApp.getProjectTriggers = () => [{ getUniqueId: () => '9' }];
  h.ctx.triggerPushSalesReportToGroup(); h.ctx.triggerPushSalesReportToGroup({ triggerUid: '1' }); assert.equal(n, 0); h.ctx.triggerPushSalesReportToGroup({ triggerUid: '9' }); assert.equal(n, 1);
});
t('id ตอบ User ID ของตัวเองแม้ยังไม่ลงทะเบียน', () => {
  const h = mk({ regUser: false }); h.ctx.gwRoute_(ev('ไอดี', { uid: 'U_NEW' }));
  const body = lineReplies(h).map((f) => f.o.payload).join(''); assert.ok(body.includes('U_NEW'));
});
t('แชทกลุ่มไม่มี "/" = ไม่แตะเครื่องยนต์ ไม่ตอบ ไม่ลง Track', () => {
  const h = mk(); assert.equal(h.ctx.gwRoute_(ev('C 1 x', { src: 'group' })), false); assert.equal(lineReplies(h).length, 0); assert.equal(h.appended.length, 0);
});
t('แชทกลุ่มมี "/" → ทำงาน และไม่เขียนแท็บ Track แล้ว', () => {
  const h = mk(); h.ctx.gwRoute_(ev('/ไอดี', { src: 'group' })); assert.ok(lineReplies(h).length >= 1);
  assert.ok(!h.appended.some((a) => a.name === 'Track'), 'เลิกเขียน Track แล้ว บันทึกที่ chatlog.gs');
});
t('คำสั่ง Ranger ไม่ตกมาที่เครื่องยนต์ TNK', () => {
  const h = mk(); for (const c of ['ยอดขายวันนี้', 'ของคงเหลือ', 'ยอดศูนย์', 'สต็อก 10143', 'ช่วยเหลือ']) assert.equal(h.ctx.gwRoute_(ev(c)), false, c);
});
t('เครื่องยนต์พัง → ตอบข้อความล่มในแชทเดี่ยว ไม่หลุด exception', () => {
  const h = mk(); h.ctx.tnkDoPost_ = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => h.ctx.gwRoute_(ev('C 1 x'))); assert.ok(h.replies.some((r) => /TNK ASSIS/.test(r.text || '')));
});
t('เครื่องยนต์พังในกลุ่ม → เงียบ', () => {
  const h = mk(); h.ctx.tnkDoPost_ = () => { throw new Error('boom'); }; h.ctx.gwRoute_(ev('/C 1 x', { src: 'group' })); assert.equal(h.replies.length, 0);
});
const PUSH = ['triggerPushWeeklyToGroup', 'triggerPushWeekly2ToGroup', 'triggerPushSalesReportToGroup', 'triggerPushBlitzReportToGroup', 'sendMonthlyCompetitorReport'];
for (const f of PUSH) t('งานตั้งเวลา ' + f + ' มีอยู่และรันโดยไม่ ReferenceError', () => {
  const h = mk({ props: { TNK_LINE_GROUP_ID: 'Cgroup' } }); assert.equal(typeof h.ctx[f], 'function');
  try { h.ctx[f](); } catch (e) { assert.ok(!/is not defined/.test(e.message), f + ': ' + e.message); }
  assert.deepEqual(h.errs.filter((e) => /is not defined/.test(e)), []);
});
t('gwCheckTnkSetup ไม่พิมพ์ค่า property', () => {
  const logs = []; const h = mk({ props: { TNK_SS_MAIN: 'SECRETSHEETID' } }); h.ctx.console.log = (m) => logs.push(String(m)); h.ctx.Logger = { log: (m) => logs.push(String(m)) };
  h.ctx.gwCheckTnkSetup(); assert.ok(!logs.join('\n').includes('SECRETSHEETID') && !logs.join('\n').includes(WEB));
});
t('gwCheckTnkSetup เตือนเมื่อ TNK_WEBAPP_URL ชี้ที่บอทเอง', () => {
  const logs = []; const h = mk(); h.ctx.console.log = (m) => logs.push(String(m)); h.ctx.Logger = { log: (m) => logs.push(String(m)) };
  h.ctx.ScriptApp.getService = () => ({ getUrl: () => WEB }); h.ctx.gwCheckTnkSetup(); assert.match(logs.join('\n'), /บอท|ตัวเอง|เอง/);
});
t('gwSetupTriggers: ไม่มีรายการ confirmed = ไม่สร้างอะไร', () => {
  const h = mk(); let made = 0; h.ctx.ScriptApp.newTrigger = () => { made++; throw new Error('x'); };
  try { h.ctx.gwSetupTriggers(); } catch (e) {} assert.equal(made, 0);
});
console.log('\n' + pass + ' passed');
