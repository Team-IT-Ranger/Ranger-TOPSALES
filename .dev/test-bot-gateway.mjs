// ทดสอบ gateway.gs + จุดต่อใน code.js ด้วย Node vm (จำลอง Apps Script) — รัน: node .dev/test-bot-gateway.mjs
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import path from 'node:path';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bot-line');
const FWD = 'https://script.google.com/macros/s/AKfycbTEST_abc-123/exec?key=SECRETKEY';
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ', n); } catch (e) { console.log('FAIL', n, '\n', e.message); process.exitCode = 1; } };

function mk({ props = { TNK_FORWARD_URL: FWD, LINE_CHANNEL_ACCESS_TOKEN: 'tok' }, rangerUsers = {}, admins = {}, fetchImpl, logs = [], userRows = null, data = null } = {}) {
  const calls = { fetch: [], reply: [], rangerAnswer: [], ensure: [], err: logs };
  const cache = {};
  const ctx = {
    console: { log() {}, error: (m) => logs.push(String(m)) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    UrlFetchApp: { fetch: (u, o) => { calls.fetch.push({ u, o }); return fetchImpl ? fetchImpl(u, o) : { getResponseCode: () => 200, getContentText: () => '' }; } },
    Utilities: { formatDate: () => '2026-11-05' }, ContentService: { createTextOutput: () => ({ setMimeType: () => ({}) }), MimeType: { JSON: 1 } },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => (userRows && n === (props.TNK_USER_SHEET_TAB || 'userId') ? { getDataRange: () => ({ getValues: () => { calls.sheetReads++; if (userRows === 'boom') throw new Error('no access'); return userRows; } }) } : null) }) }, LockService: {},
  };
  calls.sheetReads = 0;
  vm.createContext(ctx);
  for (const f of ['code.js', 'gateway.gs', 'tnkauth.gs', 'chatlog.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  // แทนที่ส่วนที่แตะชีต/LINE ด้วยของจำลอง
  ctx.prodSheet_ = () => 'SHEET'; ctx.findLiffUser_ = (_s, uid) => rangerUsers[uid] || null;
  ctx.botAdminUser_ = (uid) => admins[uid] || null;
  ctx.ensureLiffUser_ = (uid) => { calls.ensure.push(uid); return false; };
  ctx.replyMessages_ = (tok, msgs) => calls.reply.push({ tok, msgs });
  ctx.replyMessage_ = (tok, text) => calls.reply.push({ tok, text });
  ctx.logChat_ = () => {};
  ctx._origAnswer = ctx.answerQuestion_;
  ctx.answerQuestion_ = (text) => { calls.rangerAnswer.push(text); return 'RANGER:' + text; };
  if (data) { ctx.sheetObjects_ = (sh) => data[sh] || []; ctx.prodSheet_ = (n) => n; }
  return { ctx, calls };
}
const msg = (text, o = {}) => ({ type: 'message', webhookEventId: 'E' + Math.random(), replyToken: 'rt', source: { type: o.src || 'user', userId: o.uid || 'U1', groupId: 'G1' }, message: { type: 'text', text } });
const run = (h, ev) => h.ctx.handleLineEvent_(ev);

t('ไม่ตั้ง TNK_FORWARD_URL = ทำงานเหมือนเดิม (ไม่ส่งต่อเลย)', () => {
  const h = mk({ props: { LINE_CHANNEL_ACCESS_TOKEN: 'x' }, rangerUsers: { U1: { status: 'Yes' } } });
  run(h, msg('C 359 นครปฐม')); assert.equal(h.calls.fetch.length, 0); assert.deepEqual(h.calls.rangerAnswer, ['C 359 นครปฐม']);
});
t('URL รูปแบบผิด = ปิดการส่งต่อ + log ไม่มี URL', () => {
  const h = mk({ props: { TNK_FORWARD_URL: 'http://evil.example.com/exec?key=SECRETKEY' }, rangerUsers: { U1: { status: 'Yes' } } });
  run(h, msg('C 1')); assert.equal(h.calls.fetch.length, 0); assert.ok(!h.calls.err.join('').includes('SECRETKEY'));
});
t('ตรวจรูปแบบ URL: รับ /macros/s/ และ /a/macros/<domain>/s/ ปฏิเสธอย่างอื่น', () => {
  const h = mk(); const re = h.ctx.GW_FORWARD_URL_RE;
  assert.ok(re.test('https://script.google.com/macros/s/AKfy-_1/exec'));
  assert.ok(re.test('https://script.google.com/a/macros/tnk.co.th/s/AKfy/exec?key=a'));
  for (const bad of ['https://script.google.com/macros/s/AKfy/dev', 'https://script.google.com.evil.com/macros/s/A/exec', 'https://evil.com/macros/s/A/exec', 'https://script.google.com/macros/s/A/exec#x', 'https://script.google.com/macros/s/A/exec?k= x'])
    assert.ok(!re.test(bad), bad);
});
for (const c of ['C 359 นครปฐม', 'c x นครปฐม', 'C1234 ร้าน', 'reg', 'ลงทะเบียน 12345 สมชาย ใจดี', 'plan', 'ไอดี', 'blitz', 'รายงานยอดขาย', 'weekly', 'menu', 'start', 'อะไรก็ไม่รู้', 'help', 'HELP', 'เมนู', 'ยอดขาย', 'sales', 'ยอดขาย 2026-10', 'รายงานยอดขาย']) {
  t('TNK → ส่งต่อ: ' + c, () => {
    const h = mk(); run(h, msg(c)); assert.equal(h.calls.fetch.length, 1); assert.equal(h.calls.rangerAnswer.length, 0); assert.equal(h.calls.ensure.length, 0);
  });
}
for (const c of ['ยอดขายวันนี้', 'ยอดขาย วันนี้', 'ของคงเหลือ', 'inventory ตัวแทน', 'inv', 'ยอดศูนย์', 'ยอดขายศูนย์ SSP', 'สต็อก ABC', 'stock abc', 'ยอดค้างชำระ ร้านA', 'สถานะบิล ร้านA', 'ช่วยเหลือ', 'คำสั่ง']) {
  t('Ranger เสมอ (แม้ไม่ใช่ผู้ใช้ Ranger): ' + c, () => {
    const h = mk(); run(h, msg(c)); assert.equal(h.calls.fetch.length, 0); assert.equal(h.ctx.gwIsRangerCommand_(c), true);
  });
}
t('แชทกลุ่มไม่มี "/" → ไม่ส่งต่อ ไม่ตอบ', () => {
  const h = mk(); run(h, msg('C 359', { src: 'group' })); assert.equal(h.calls.fetch.length, 0); assert.equal(h.calls.reply.length, 0); assert.equal(h.calls.rangerAnswer.length, 0);
});
t('แชทกลุ่มมี "/" → ส่งต่อ (ส่ง event เดิมไม่ตัด "/")', () => {
  const h = mk(); run(h, msg('/ไอดี', { src: 'group' })); assert.equal(h.calls.fetch.length, 1);
  assert.equal(JSON.parse(h.calls.fetch[0].o.payload).events[0].message.text, '/ไอดี');
});
t('รองรับ "／" เต็มความกว้างและ "/" ในแชทเดี่ยว', () => {
  const h = mk(); run(h, msg('／reg')); run(h, msg('/C 1 x')); assert.equal(h.calls.fetch.length, 2);
});
t('"/ยอดขายวันนี้" ในแชทเดี่ยว = Ranger', () => {
  const h = mk(); assert.equal(h.ctx.gwRoute_(msg('/ยอดขายวันนี้')), false);
});
t('payload ที่ส่งต่อ: POST JSON, events 1 ตัว, ยิง URL ที่ตั้งไว้ตรงตัว', () => {
  const h = mk(); const ev = msg('C 359 นครปฐม'); run(h, ev); const f = h.calls.fetch[0];
  assert.equal(f.u, FWD); assert.equal(f.o.method, 'post'); assert.equal(f.o.muteHttpExceptions, true);
  assert.deepEqual(JSON.parse(f.o.payload), { events: [ev] });
});
t('ปลายทางล่ม (HTTP 500) → ตอบผู้ใช้ในแชทเดี่ยว ไม่ retry ไม่ log URL', () => {
  const logs = []; const h = mk({ logs, fetchImpl: () => ({ getResponseCode: () => 500 }) }); run(h, msg('C 1'));
  assert.equal(h.calls.fetch.length, 1); assert.equal(h.calls.reply.length, 1); assert.match(h.calls.reply[0].text, /TNK ASSIS/);
  assert.ok(!logs.join('').includes('SECRETKEY'));
});
t('ปลายทางโยน exception → ตอบผู้ใช้ ไม่ log URL', () => {
  const logs = []; const h = mk({ logs, fetchImpl: () => { throw new Error('boom ' + FWD); } }); run(h, msg('reg'));
  assert.equal(h.calls.reply.length, 1);
});
t('ปลายทางล่มในกลุ่ม → เงียบ', () => {
  const h = mk({ fetchImpl: () => ({ getResponseCode: () => 500 }) }); run(h, msg('/ไอดี', { src: 'group' })); assert.equal(h.calls.reply.length, 0);
});
t('event ซ้ำ (webhookEventId เดิม) ไม่ส่งต่อซ้ำ', () => {
  const h = mk(); const ev = msg('C 1'); run(h, ev); run(h, ev); assert.equal(h.calls.fetch.length, 1);
});
t('postback / follow / ข้อความที่ไม่ใช่ text ไม่ถูกส่งต่อ', () => {
  const h = mk();
  assert.equal(h.ctx.gwRoute_({ type: 'postback', source: { userId: 'U1' }, postback: { data: 'cmd=inv&t=X' } }), false);
  assert.equal(h.ctx.gwRoute_({ type: 'follow', source: { userId: 'U1' } }), false);
  assert.equal(h.ctx.gwRoute_({ type: 'message', source: { userId: 'U1' }, message: { type: 'sticker' } }), false);
  assert.equal(h.calls.fetch.length, 0);
});
t('helpText_ ต่อท้ายส่วน TNK เฉพาะเมื่อเปิดส่งต่อ', () => {
  assert.ok(mk().ctx.helpText_().includes('ทีมขาย TNK ASSIS')); assert.ok(mk().ctx.helpText_().includes('ยอดศูนย์'));
  assert.ok(!mk({ props: {} }).ctx.helpText_().includes('TNK'));
});
t('ข้อความ follow เป็นกลาง (ไม่มีชื่อ RangerBot) และเดิมทำงานต่อ', () => {
  const h = mk(); h.ctx.ensureLiffUser_ = () => true; run(h, { type: 'follow', webhookEventId: 'F1', replyToken: 'rt', source: { userId: 'U5' } });
  assert.ok(h.calls.reply[0].text.includes('ขอบคุณที่เพิ่มเพื่อน')); assert.ok(!h.calls.reply[0].text.includes('RangerBot'));
});
t('doPost: events ว่าง / JSON พัง ยังตอบ ok', () => {
  const h = mk(); h.ctx.doPost({ postData: { contents: '{"events":[]}' } }); h.ctx.doPost({ postData: { contents: 'not json' } });
});
t('gwCheckSetup ไม่พิมพ์ URL', () => {
  const out = []; const h = mk(); h.ctx.console.log = (m) => out.push(String(m)); h.ctx.gwCheckSetup();
  assert.ok(out.length >= 2); assert.ok(!out.join('').includes('SECRETKEY')); assert.ok(out.join('').includes('มี key'));
});

// ───────── สิทธิ์จากทะเบียน TNK ASSIS (tnkauth.gs) ─────────
const HEAD = ['userId', 'Sales Code', 'Sales Name', 'Sales Lastname', 'Region', 'remark from sales', 'Report Status', 'Area R1-R2', 'Distributor', 'unicode.salesp.Name', 'MGR', '', '', '', '', '', 'Distributor'];
const urow = (uid, region, dist, name = 'N') => { const r = Array(17).fill(''); r[0] = uid; r[1] = '1'; r[2] = name; r[4] = region; r[8] = dist; return r; };
const USERS = [HEAD, urow('UADM', 'Admin', ''), urow('UONE', 'Sales Dis', 'SSP'), urow('UMUL', 'Sales TNK', 'ssp, PPP,'), urow('UNON', 'Sales TNK', ''), urow('UBAD', 'Sales TNK', 'ZZZ,'), urow('USEM', 'Sales TNK', '3B;SSP')];
const AP = { TNK_FORWARD_URL: FWD, LINE_CHANNEL_ACCESS_TOKEN: 'tok', TNK_USER_SHEET_ID: 'SHEETID' };
const D = () => ({
  tenants: [{ tenant_id: 'SSP', name: 'ศูนย์ SSP', is_active: 'TRUE' }, { tenant_id: 'PPP', name: 'ศูนย์ PPP', is_active: 'TRUE' }, { tenant_id: '3B', name: 'ศูนย์ 3B', is_active: 'TRUE' }, { tenant_id: 'OFF', name: 'ปิด', is_active: 'FALSE' }, { tenant_id: 'TNKI', name: 'บริษัท', is_active: 'TRUE' }],
  company_profile: [],
  sales_daily: [{ tenant_id: 'SSP', sale_date: '2026-11-05', bills: 2, revenue: 100 }, { tenant_id: 'PPP', sale_date: '2026-11-05', bills: 3, revenue: 1000 }, { tenant_id: '3B', sale_date: '2026-11-05', bills: 4, revenue: 10000 }, { tenant_id: '', sale_date: '2026-11-05', bills: 5, revenue: 100000 }, { tenant_id: 'SSP', sale_date: '2026-11-04', bills: 9, revenue: 9 }],
  customers: [{ record_id: 'c1', customer_code: 'CS1', name: 'ร้านเอสเอส', tenant_id: 'SSP' }, { record_id: 'c2', customer_code: 'CP1', name: 'ร้านพีพี', tenant_id: 'PPP' }, { record_id: 'c3', customer_code: 'CH1', name: 'ร้านบริษัท', tenant_id: '' }],
  ar_invoices: [{ customer_id: 'c1', invoice_no: 'INV-S', status: 'open', total: 500, received_amount: 0, due_date: '2026-12-01' }, { customer_id: 'c2', invoice_no: 'INV-P', status: 'open', total: 700, received_amount: 0, due_date: '2026-12-01' }, { customer_id: 'c3', invoice_no: 'INV-H', status: 'open', total: 900, received_amount: 0, due_date: '2026-12-01' }],
  products: [{ record_id: 'p1', product_code: 'P1', name: 'สินค้า' }], warehouse_stock: [{ tenant_id: '', product_id: 'p1', qty: 7, warehouse_id: 'w' }], stock_reservations: [], warehouses: [{ record_id: 'w', tenant_id: '', purpose: 'sale' }],
});
const mkA = (o = {}) => { const h = mk({ ...o, props: { ...AP, ...(o.props || {}) }, userRows: o.userRows === undefined ? USERS : o.userRows, data: D() }); h.ctx.answerQuestion_ = h.ctx._origAnswer; h.ctx.botInventoryFlex_ = (tid) => ({ type: 'flex', tenant: tid }); h.ctx.Utilities.formatDate = () => '2026-11-05'; return h; };
const J = (x) => JSON.parse(JSON.stringify(x));
const say = (h, uid, text) => { run(h, msg(text, { uid })); return h.calls.reply.map((r) => r.text || JSON.stringify(r.msgs)).join('\n'); };
const ans = (h, uid, text) => h.ctx.answerQuestion_(text, uid);

t('ทะเบียน: ไม่อยู่ในชีต = ปฏิเสธ + ไม่สร้างแถว liff_users', () => {
  const h = mkA(); assert.match(say(h, 'UXXX', 'ของคงเหลือ'), /ยังไม่พบบัญชี/); assert.equal(h.calls.ensure.length, 0); assert.equal(h.calls.rangerAnswer.length, 0);
});
t('ทะเบียน: ผู้ใช้ 1 ศูนย์ เห็นเฉพาะยอดของศูนย์ตัวเอง', () => {
  const h = mkA(); const a = ans(h, 'UONE', 'ยอดขายวันนี้'); assert.match(a, /บิล: 2 ใบ/); assert.match(a, /เฉพาะศูนย์ที่คุณดูแล/); assert.ok(!a.includes('1,000') && !a.includes('100,000'));
});
t('ทะเบียน: หลายศูนย์ (ตัวพิมพ์เล็ก/จุลภาคท้าย/ช่องว่าง) รวมเฉพาะศูนย์ที่ระบุ', () => {
  const h = mkA(); assert.match(ans(h, 'UMUL', 'ยอดขายวันนี้'), /บิล: 5 ใบ/); assert.match(ans(h, 'USEM', 'ยอดขายวันนี้'), /บิล: 6 ใบ/);
});
t('ทะเบียน: Admin เห็นทุกศูนย์รวมยอดบริษัท (tenant_id ว่าง)', () => {
  const h = mkA(); const a = ans(h, 'UADM', 'ยอดขายวันนี้'); assert.match(a, /บิล: 14 ใบ/); assert.ok(!a.includes('เฉพาะศูนย์'));
});
t('ทะเบียน: Distributor ว่าง (ไม่ใช่ Admin) = ไม่เห็นอะไรเลย', () => {
  const h = mkA(); for (const q of ['ยอดขายวันนี้', 'ยอดค้างชำระ CS1', 'สถานะบิล CS1']) assert.match(ans(h, 'UNON', q), /ยังไม่ได้ระบุศูนย์/);
});
t('ทะเบียน: รหัสศูนย์ที่ไม่มีในระบบ Ranger → แจ้งแอดมิน ไม่เห็นข้อมูล', () => {
  const h = mkA(); const a = ans(h, 'UBAD', 'ยอดขายวันนี้'); assert.match(a, /ZZZ/); assert.match(a, /ยังไม่พบในระบบ Ranger/);
});
t('ทะเบียน: ลูกค้านอกศูนย์ = ไม่พบ (ไม่รั่วว่ามีอยู่) · ในศูนย์ = เห็น · ลูกค้าบริษัทเห็นเฉพาะ Admin', () => {
  const h = mkA();
  assert.match(ans(h, 'UONE', 'ยอดค้างชำระ CS1'), /INV-S/); assert.match(ans(h, 'UONE', 'ยอดค้างชำระ CP1'), /ไม่พบลูกค้า/); assert.match(ans(h, 'UONE', 'ยอดค้างชำระ ร้านพีพี'), /ไม่พบลูกค้า/);
  assert.match(ans(h, 'UONE', 'ยอดค้างชำระ CH1'), /ไม่พบลูกค้า/); assert.match(ans(h, 'UMUL', 'ยอดค้างชำระ CP1'), /INV-P/);
  assert.match(ans(h, 'UADM', 'ยอดค้างชำระ CH1'), /INV-H/); assert.match(ans(h, 'UADM', 'ยอดค้างชำระ CP1'), /INV-P/);
});
t('ทะเบียน: สต็อกคลังกลาง เฉพาะ Admin หรือ ≥2 ศูนย์', () => {
  const h = mkA(); assert.match(ans(h, 'UONE', 'สต็อก P1'), /ใช้ได้เฉพาะผู้ดูแลระบบหรือผู้ดูแลหลายศูนย์/); assert.match(ans(h, 'UMUL', 'สต็อก P1'), /ขายได้จริง: 7/); assert.match(ans(h, 'UADM', 'สต็อก P1'), /ขายได้จริง: 7/);
});
t('ทะเบียน: ของคงเหลือ — 1 ศูนย์ได้การ์ดศูนย์นั้นทันที · หลายศูนย์ได้ตัวเลือกเฉพาะที่มีสิทธิ์ · ขอศูนย์นอกสิทธิ์ไม่ได้', () => {
  const h = mkA();
  assert.deepEqual(J(h.ctx.botInventoryMessages_('UONE', '')), [{ type: 'flex', tenant: 'SSP' }]);
  const pick = h.ctx.botInventoryMessages_('UMUL', ''); const labels = pick[0].quickReply.items.map((i) => i.action.data);
  assert.deepEqual(J(labels).sort(), ['cmd=inv&t=PPP', 'cmd=inv&t=SSP']);
  assert.match(h.ctx.botInventoryMessages_('UONE', 'PPP')[0].text, /ไม่พบตัวแทน/); assert.match(h.ctx.botInventoryMessages_('UONE', '3B')[0].text, /ไม่พบตัวแทน/);
  const adm = h.ctx.botInventoryMessages_('UADM', ''); assert.ok(adm[0].quickReply.items.length >= 4);
  assert.match(h.ctx.botInventoryMessages_('UXXX', '')[0].text, /ยังไม่พบบัญชี/); assert.match(h.ctx.botInventoryMessages_('UNON', '')[0].text, /ยังไม่ได้ระบุศูนย์/);
});
t('ทะเบียน: ยอดศูนย์ (รายงานรายเดือน) — เลือกได้เฉพาะศูนย์ตัวเอง · ตัวเลือกเป็นคำว่า ยอดศูนย์', () => {
  const h = mkA(); const one = ans(h, 'UONE', 'ยอดศูนย์'); assert.ok(JSON.stringify(one).includes('เดือน'));
  const pick = ans(h, 'UMUL', 'ยอดศูนย์'); assert.deepEqual(J(pick[0].quickReply.items.map((i) => i.action.data)).sort(), ['cmd=sal&t=PPP', 'cmd=sal&t=SSP']);
  assert.match(ans(h, 'UONE', 'ยอดศูนย์ PPP')[0].text, /ไม่พบตัวแทน/);
  assert.ok(pick[0].quickReply.items.every((i) => i.action.type === 'postback'));   // ปุ่มเป็น postback ไม่ส่งข้อความ ไม่ไปชนคำสั่ง TNK
});
t('ทะเบียน: ศูนย์ที่ปิดใช้งาน (is_active=FALSE) ไม่โผล่แม้อยู่ในชีต', () => {
  const rows = [HEAD, urow('UOFF', 'Sales TNK', 'OFF,SSP')]; const h = mkA({ userRows: rows });
  assert.deepEqual(J(h.ctx.botInventoryMessages_('UOFF', '')), [{ type: 'flex', tenant: 'SSP' }]);
});
t('ทะเบียน: TNK_CENTER_TENANT_MAP แปลงรหัสศูนย์ → tenant_id (รวมหลาย tenant)', () => {
  const rows = [HEAD, urow('UM', 'Sales TNK', 'NORTH')]; const h = mkA({ userRows: rows, props: { TNK_CENTER_TENANT_MAP: '{"north":["SSP","ppp"]}' } });
  assert.match(ans(h, 'UM', 'ยอดขายวันนี้'), /บิล: 5 ใบ/);
});
t('ทะเบียน: หัวคอลัมน์ Distributor ซ้ำ — อ่านตัวแรก (คอลัมน์ I) ไม่ใช่ตัวท้าย', () => {
  const h = mkA(); const rows = h.ctx.gwUserTable_(); assert.deepEqual(J(rows.find((r) => r.uid === 'UMUL').centers), ['SSP', 'PPP']);
});
t('ทะเบียน: ชีตอ่านพัง / ขาดหัวคอลัมน์ = ปฏิเสธ (fail closed) ตอบระบบขัดข้อง ไม่ปล่อยผ่าน', () => {
  const h = mkA({ userRows: 'boom' }); assert.match(say(h, 'UONE', 'ยอดขายวันนี้'), /ระบบขัดข้อง/); assert.equal(h.calls.rangerAnswer.length, 0);
  const h2 = mkA({ userRows: [['userId', 'Sales Code'], ['U1', '1']] }); assert.match(say(h2, 'U1', 'ยอดขายวันนี้'), /ระบบขัดข้อง/);
});
t('ทะเบียน: แคชทะเบียน — อ่านชีตครั้งเดียวต่อหลายข้อความ', () => {
  const h = mkA(); ans(h, 'UONE', 'ยอดขายวันนี้'); ans(h, 'UMUL', 'ยอดขายวันนี้'); ans(h, 'UADM', 'ยอดขายวันนี้'); assert.equal(h.calls.sheetReads, 1);
});
t('ทะเบียน: GW_LEGACY_FALLBACK=1 → คนนอกทะเบียนใช้ด่านเดิม · ปิด = ปฏิเสธ', () => {
  const on = mkA({ props: { GW_LEGACY_FALLBACK: '1' }, rangerUsers: { UOLD: { status: 'Yes' } } }); assert.equal(on.ctx.gwScope_('UOLD'), null);
  const off = mkA({ rangerUsers: { UOLD: { status: 'Yes' } } }); assert.equal(off.ctx.gwScope_('UOLD').registered, false);
});
t('ไม่ตั้ง TNK_USER_SHEET_ID = ด่านเดิม (gwScope_ เป็น null, ไม่อ่านชีตทะเบียน)', () => {
  const h = mk({ userRows: USERS }); assert.equal(h.ctx.gwScope_('UONE'), null); assert.equal(h.calls.sheetReads, 0);
});
t('ผ่านด่านทะเบียนแล้ว คำสั่ง Ranger ตอบได้ตามปกติผ่าน webhook (ไม่ส่งต่อ)', () => {
  const h = mkA(); const out = say(h, 'UONE', 'ยอดขายวันนี้'); assert.match(out, /บิล: 2 ใบ/); assert.equal(h.calls.fetch.length, 0);
});
t('follow ตอนเปิดทะเบียน TNK: ไม่สร้างแถว liff_users', () => {
  const h = mkA(); h.ctx.ensureLiffUser_ = (u) => { h.calls.ensure.push(u); return true; }; run(h, { type: 'follow', webhookEventId: 'FF', replyToken: 'rt', source: { userId: 'UQ' } });
  assert.equal(h.calls.ensure.length, 0); assert.match(h.calls.reply[0].text, /ลงทะเบียน/);
});
t('gwCheckAuthSetup: สรุปจำนวนและรหัสศูนย์ ไม่พิมพ์ userId/ชื่อ', () => {
  const out = []; const h = mkA(); h.ctx.console.log = (m) => out.push(String(m)); h.ctx.gwCheckAuthSetup();
  const txt = out.join('\n'); assert.match(txt, /ผู้ใช้ในทะเบียน 6 คน/); assert.match(txt, /ZZZ/); assert.ok(!txt.includes('UADM') && !txt.includes('SHEETID'));
});

t('★ id = การ์ดของ code.js เสมอ แม้เปิดโหมด TNK และแม้ผู้ใช้ยังไม่ลงทะเบียน (รวม /id ในกลุ่ม)', () => {
  for (const [text, src, want] of [['id', 'user', 'U1'], ['ID', 'user', 'U1'], ['/id', 'group', 'G1']]) {
    const h = mk(); run(h, msg(text, { src })); assert.equal(h.calls.rangerAnswer.length, 0);
    assert.ok(!h.calls.fetch.some((f) => f.u === FWD), 'ต้องไม่ส่งต่อไป TNK'); assert.equal(h.calls.reply.length, 1);
    assert.equal(h.calls.reply[0].msgs[0].type, 'flex'); assert.equal(h.calls.reply[0].msgs[1].text, want);
  }
});
t('★ สิทธิ์หมดอายุ (sales blitz) ยังถูกกั้นในด่านเดิมหลังผสาน', () => {
  const h = mk({ props: { LINE_CHANNEL_ACCESS_TOKEN: 'x' }, rangerUsers: { U1: { status: 'Yes', expires_at: '2026-11-01' } } });
  run(h, msg('ยอดขายวันนี้')); assert.equal(h.calls.rangerAnswer.length, 0); assert.match(JSON.stringify(h.calls.reply), /หมดอายุ/);
});

console.log(`\n${pass} passed`);
