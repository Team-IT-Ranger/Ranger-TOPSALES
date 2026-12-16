/* เทสต์ log การติดตั้งโปรแกรม (backend/63_app_installs.gs) — node .dev/test-app-install.js
   ชีตจำลองเป็น array ของแถว · โหลดไฟล์จริง และเช็คว่าตาราง/action ลงทะเบียนไว้จริง */
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8');

let rows = [], clock = '2026-12-16 09:00:00', locked = 0, pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const ctx = {
  _withDocLock: fn => { locked++; return fn(); },
  centralSheet: () => ({}), centralEnsureColumns: () => {},
  centralObjects: () => rows.map(r => Object.assign({}, r)),
  centralAppend: (n, o) => rows.push(Object.assign({}, o)),
  centralUpdate: (n, id, patch) => Object.assign(rows.find(r => r.record_id === id), patch),
  centralNextId: () => rows.length + 1,
  nowStr: () => clock
};
vm.createContext(ctx);
vm.runInContext(read('63_app_installs.gs'), ctx);

const somchai = { lineUserId: 'Uaaa', name: 'สมชาย', tenantId: 'BDC' };
let r = ctx.logAppInstall(somchai, { deviceId: 'd1', source: 'installed', platform: 'android', userAgent: 'Mozilla/5.0' });
ok(r.success && r.isNew && rows.length === 1, 'ครั้งแรกได้หนึ่งแถว');
ok(rows[0].display_name === 'สมชาย' && rows[0].tenant_id === 'BDC' && rows[0].source === 'installed', 'ชื่อ/สังกัด/ที่มา ถูกต้อง');

clock = '2026-12-17 08:00:00';
r = ctx.logAppInstall(somchai, { deviceId: 'd1', source: 'standalone', platform: 'android' });
ok(r.success && !r.isNew && rows.length === 1, 'เครื่องเดิมไม่งอกแถว');
ok(rows[0].first_seen_at === '2026-12-16 09:00:00' && rows[0].last_seen_at === '2026-12-17 08:00:00', 'first_seen คงเดิม last_seen เลื่อน');
ok(rows[0].source === 'standalone', 'เปิดจากไอคอนแล้วยกเป็น standalone');
ctx.logAppInstall(somchai, { deviceId: 'd1', source: 'installed' });
ok(rows[0].source === 'standalone', 'ไม่ถอยกลับเป็น installed');

ctx.logAppInstall(somchai, { deviceId: 'd2', platform: 'ios' });
ctx.logAppInstall({ lineUserId: 'Ubbb', name: 'สมหญิง', tenantId: 'BDC' }, { deviceId: 'd1' });
ok(rows.length === 3, 'คนละเครื่อง/คนละคน = คนละแถว');

r = ctx.logAppInstall(somchai, { source: 'standalone' });
ok(!r.success && rows.length === 3, 'ไม่มีรหัสเครื่อง = ไม่เขียน');
ctx.logAppInstall(somchai, { deviceId: '=HYPERLINK("x")', userAgent: '+cmd', platform: 'hack', source: 'x' });
const bad = rows[rows.length - 1];
ok(!/^[=+\-@]/.test(bad.device_id) && !/^[=+\-@]/.test(bad.user_agent) && bad.platform === 'other' && bad.source === 'standalone', 'ค่าจาก client ถูกทำความสะอาด');
ok(locked >= 6, 'เขียนใต้ lock');

ok(/app_installs:\s*\['record_id','line_user_id','display_name','tenant_id','device_id','platform','source','user_agent','first_seen_at','last_seen_at'\]/.test(read('00_setup_sheets.gs')), 'ตารางอยู่ใน CENTRAL_SHEETS');
const router = read('05_router.gs');
ok(router.slice(router.indexOf('var ACTION_MAP'), router.indexOf('var APPROVER_ACTION_MAP')).includes('logAppInstall:'), 'action อยู่ใน ACTION_MAP ของมือถือ');

console.log(fail ? `\nFAILED ${fail} (passed ${pass})` : `\nALL PASSED (${pass})`);
process.exit(fail ? 1 : 0);
