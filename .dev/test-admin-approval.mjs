// เทสต์หน้าอนุมัติพนักงานของ TNK Assist2 (sales-insight/b-clone/AdminApproval.js): สิทธิ์ต้องตรวจที่เซิร์ฟเวอร์
//   node .dev/test-admin-approval.mjs
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const SRC = process.env.B_CLONE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'sales-insight', 'b-clone');
let pass = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { console.error('✗ ' + n + '\n  ' + e.message); process.exitCode = 1; } };
const mk = (o = {}) => {
  const now = Date.now(), tabs = {
    OneTimeSevice: [['h'], ['CHECKIN', 'TRUE', new Date(), '', 'UA', 'A1', 'แอดมิน', 'P', 'N', 'Out of Plan'], ['OLD', 'TRUE', new Date(now - 61 * 60e3), '', 'UA', 'A1', 'แอดมิน', '', '', 'ADMIN'], ['SALES', 'TRUE', new Date(), '', 'US', 'S1', 'เซลล์', '', '', 'ADMIN']],
    userId: [['h'], ['UA', 'A1', 'แอดมิน', '', 'Admin'], ['US', 'S1', 'เซลล์', '', 'Sales']],
    DashB_Data: [['id'], ['BDC'], ['TRI'], ['TNKI']], CustomerData: [['', 'c'], ...Array.from({ length: 5 }, (_, i) => ['', 'NIM.C' + i]), ['', 'TYPO.C1']],
    RegisterPending: [['h'], ['U1', '101', 'ก', 'ข', 'Pending'], ['U2', '102', '<img src=x>', 'ง', 'Pending'], ['U3', '103', 'จ', 'ฉ', 'Approved']] };
  const sh = (v) => ({ getDataRange: () => ({ getValues: () => v.map((r) => r.slice()) }), getLastRow: () => v.length, appendRow: (r) => v.push(r), getRange: (r, c, n, w) => ({ getValues: () => [v[r - 1].slice(c - 1, c - 1 + w)], setValues: (x) => x[0].forEach((y, i) => { v[r - 1][c - 1 + i] = y; }) }) });
  const pushes = [], ctx = vm.createContext({ ssId: 'X', console: { log() {}, warn() {} }, Utilities: { getUuid: () => 'NEW-' + tabs.OneTimeSevice.length }, SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => tabs[n] ? sh(tabs[n]) : null }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, sendPushMessage_: (u, m) => { if (o.pushFail) throw new Error('401'); pushes.push([u, m]); } });
  ctx.tnkProp_ = () => ''; for (const f of ['Access.js', 'AdminApproval.js']) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx);
  const code = fs.readFileSync(path.join(SRC, 'code.js'), 'utf8').replace(/\r/g, ''), i = code.indexOf('function createLinkToken_'); vm.runInContext(code.slice(i, code.indexOf('\n}', i) + 2), ctx);
  return { ctx, tabs, pushes, tok: () => /t=([^&]+)/.exec(ctx.createAdminUrl_('https://x/exec', 'UA', { code: 'A1', name: 'แอดมิน' }))[1] };
};
const ok = { row: 2, uid: 'U1', code: '101', name: 'ก', last: 'ข', type: 'company' };
t('ไม่มีลิงก์ / มั่ว / ลิงก์เช็คอิน / หมดอายุ / ไม่ใช่ Admin = ดูและอนุมัติไม่ได้ ไม่เขียนอะไร', () => {
  const h = mk(), was = JSON.stringify(h.tabs); for (const x of ['', undefined, null, 'zz', 'h', 'CHECKIN', 'OLD', 'SALES']) { assert.throws(() => h.ctx.getPendingList(x)); assert.throws(() => h.ctx.approveFromWeb(x, ok)); } assert.equal(JSON.stringify(h.tabs), was);
});
t('createLinkToken ที่หน้าเว็บเรียกได้ สร้างลิงก์ Admin ไม่ได้', () => { const h = mk(), x = h.ctx.createLinkToken_('UA', 'A1', 'n', '', '', 'ADMIN'); assert.throws(() => h.ctx.getPendingList(x)); assert.equal(h.tabs.OneTimeSevice.at(-1)[9], 'Out of Plan'); });
t('Admin: เห็นเฉพาะที่รออนุมัติ · อนุมัติแล้วเข้า userId เป็น Sales · แจ้งพนักงาน · กดซ้ำไม่ได้', () => {
  const h = mk(), k = h.tok(); assert.deepEqual(Array.from(h.ctx.getPendingList(k).list, (x) => x.uid), ['U1', 'U2']); assert.equal(h.ctx.approveFromWeb(k, { ...ok, name: 'แก้ชื่อ' }).notified, true);
  assert.deepEqual([...h.tabs.userId.at(-1)].slice(0, 5), ['U1', '101', 'แก้ชื่อ', 'ข', 'Sales TNK']); assert.equal(h.tabs.RegisterPending[1][4], 'Approved'); assert.equal(h.pushes.length, 1); assert.throws(() => h.ctx.approveFromWeb(k, ok)); assert.equal(h.tabs.userId.length, 4);
});
t('แถวไม่ตรงกับคน / แถวหัวตาราง / ข้อมูลว่าง = ปฏิเสธ', () => { const h = mk(), k = h.tok(); for (const d of [{ ...ok, row: 3 }, { ...ok, row: 1 }, { ...ok, row: 99 }, { ...ok, uid: 'UX' }, { ...ok, code: ' ' }, null]) assert.throws(() => h.ctx.approveFromWeb(k, d)); assert.equal(h.tabs.userId.length, 3); });
t('ถอดสิทธิ์ Admin แล้วลิงก์เดิมใช้ไม่ได้ทันที', () => { const h = mk(), k = h.tok(); h.tabs.userId[1][4] = 'Sales'; assert.throws(() => h.ctx.getPendingList(k), /ไม่มีสิทธิ์/); });
t('แจ้ง LINE ไม่ได้ ไม่ล้มการอนุมัติ · ค่าที่เป็นสูตรถูกทำเป็นข้อความ', () => { const h = mk({ pushFail: true }); assert.equal(h.ctx.approveFromWeb(h.tok(), { ...ok, name: '=IMPORTXML("x")' }).notified, false); assert.equal(h.tabs.userId.at(-1)[2][0], 'I'); });
t('หน้าเว็บไม่มีรหัสผ่าน และไม่ต่อชื่อเป็น HTML', () => { const p = fs.readFileSync(path.join(SRC, 'admin_approval.html'), 'utf8'); assert.ok(!/ADMIN_CODE|password|innerHTML/i.test(p)); for (const m of p.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]); });
t('สังกัด: ต้องเลือก · พนักงานศูนย์ต้องเป็นศูนย์ที่มีจริง · รหัสพนักงานซ้ำไม่ได้', () => {
  const h = mk(), k = h.tok(); assert.deepEqual(Array.from(h.ctx.getPendingList(k).centers), ['BDC', 'NIM', 'TRI']);
  for (const d of [{ type: '' }, { type: 'x' }, { type: 'center' }, { type: 'center', center: 'ZZZ' }, { type: 'center', center: 'TNKI' }]) assert.throws(() => h.ctx.approveFromWeb(k, { ...ok, ...d })); assert.equal(h.tabs.userId.length, 3);
  h.ctx.approveFromWeb(k, { ...ok, type: 'center', center: 'bdc' }); const r = h.tabs.userId.at(-1); assert.deepEqual([r[4], r[8]], ['Sales ศูนย์', 'BDC']); { const a = h.ctx.accessOf_(r); assert.deepEqual([a.all, a.company, Array.from(a.centers)], [false, false, ['BDC']]); }
});
t('รหัสเดิม ไอดีใหม่: ต้องยืนยันก่อน · แทนไอดีในแถวเดิม ค่าอื่นอยู่ครบ · แอดมินและรหัสซ้ำหลายแถวเปลี่ยนทางนี้ไม่ได้', () => {
  const h = mk(), k = h.tok(); h.tabs.userId = [['h'], ['UA', 'A1', 'แอดมิน', '', 'Admin'], ['OLD1', '101', 'เดิม', 'สกุล', 'Sales', 'd', 'ON', 'R2', 'BDC,TRI', 'x', ''], ['D1', '9', 'a', '', 'Sales'], ['D2', '9', 'b', '', 'Sales']];
  const r = h.ctx.approveFromWeb(k, ok); assert.deepEqual([r.needReplace, r.oldName], [true, 'เดิม สกุล']); assert.equal(h.tabs.userId[2][0], 'OLD1'); assert.equal(h.tabs.RegisterPending[1][4], 'Pending'); assert.equal(h.pushes.length, 0);
  for (const c of ['A1', '9']) assert.throws(() => h.ctx.approveFromWeb(k, { ...ok, code: c, replace: true })); h.ctx.approveFromWeb(k, { ...ok, replace: true }); assert.deepEqual([...h.tabs.userId[2]], ['U1', '101', 'เดิม', 'สกุล', 'Sales TNK', 'd', 'ON', 'R2', 'BDC,TRI', 'x', '']); assert.equal(h.tabs.userId.length, 5); assert.equal(h.tabs.RegisterPending[1][4], 'Approved'); assert.equal(h.pushes[0][0], 'U1');
});
console.log(pass + ' passed');
