// เทสต์ตัวเลือกร้านในหน้าเช็คอินของ TNK Assist2 (sales-insight/b-clone/StorePicker.js)
//   node .dev/test-store-picker.mjs   (ชี้ b-clone ที่อื่นได้ด้วย env B_CLONE_DIR)
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const SRC = process.env.B_CLONE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'sales-insight', 'b-clone');
let pass = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { console.error('✗ ' + n + '\n  ' + e.message); process.exitCode = 1; } };
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' });
const Utilities = { formatDate: (d, tz, f) => f === 'yyyy' ? today.format(d).slice(0, 4) : today.format(d) };
const mk = (over = {}, file = 'StorePicker.js', extra = {}) => {
  const now = new Date();
  const tabs = Object.assign({
    OneTimeSevice: [['h'], ['OLD', '', new Date(Date.now() - 13 * 3600e3), '', 'U', 'S1'], ['TOK', 'TRUE', now, '', 'U', 'S1']],
    userId: [['h'], ['U', 'S1', 'n', '', 'Sales TNK']],
    CustomerData: [['s', 'code', 'name', 'prov'], ['', 'LSG.C1', 'ร้านเจริญทรัพย์', 'ลำปาง'], ['', 'LSG.C2', 'บจก. เจริญทรัพย์ คอนวีเนียน', 'ลำปาง'], ['', 'LSG.C3', 'สมชายพานิช', 'แพร่'], ['', 'LSG.C4', 'ไม่เคยไป', 'แพร่'], ['', 'LSG.C5', 'พิกัดกระจาย', 'แพร่']],
    DataCheckin: [['h'], ...[['LSG.C1', '18.2900,99.4900'], ['LSG.C1', '18.2901,99.4901'], ['LSG.C1', '13.75,100.5'], ['LSG.C3', '18.3000,99.5000'], ['LSG.C2', '0,0'], ['Office', '18.29,99.49'],
      ['LSG.C5', '18.29,99.49'], ['LSG.C5', '15.0,100.0'], ['LSG.C5', '16.0,101.0']].map(([c, g]) => [now, 'U', 'S1', 'n', c, '', '', g])],
    SalesPlanner: [['h'], ['1', 'S1', now, '', 'R1'], ['2', 'S1', new Date(Date.now() - 3 * 864e5), '', 'R9'], ['3', 'S2', now, '', 'R2']],
    RouteGroups: [['R', '', 'code', '', '', 'st'], ['R1', '', 'LSG.C3', '', '', 'ON'], ['R1', '', 'LSG.C1', '', '', 'OFF'], ['R1', '', 'OTH-1::ประชุม', '', '', 'on'], ['R2', '', 'LSG.C2', '', '', 'ON'], ['R9', '', 'LSG.C4', '', '', 'ON']],
  }, over);
  const cache = {};
  const sheet = (rows) => ({ getDataRange: () => ({ getValues: () => rows }), getLastRow: () => rows.length,
    getRange: (r, c, n, w) => ({ getValues: () => rows.slice(r - 1, r - 1 + n).map((x) => Array.from({ length: w }, (_, i) => x[c - 1 + i] ?? '')) }) });
  const ctx = vm.createContext(Object.assign({ ssId: 'x', console, Utilities, SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => tabs[n] ? sheet(tabs[n]) : null }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { if (v.length > 1e5) throw new Error('too large'); cache[k] = v; } }) } }, extra));
  ctx.tnkProp_ = () => ''; vm.runInContext(fs.readFileSync(path.join(SRC, 'Access.js'), 'utf8'), ctx); vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), ctx); return ctx;
};
const J = (x) => JSON.parse(JSON.stringify(x));
t('ไม่มี token / token มั่ว / token เก่าเกินกำหนด = ดึงข้อมูลร้านไม่ได้ทั้งสามฟังก์ชัน', () => {
  const c = mk(); for (const tok of ['', undefined, 'nope', 'OLD', 'h']) { assert.throws(() => c.pickerSearch(tok, 'เจริญ')); assert.throws(() => c.pickerGetNearby(tok, 18.29, 99.49)); assert.throws(() => c.pickerGetPlan(tok)); }
});
t('ใกล้ฉัน: เรียงใกล้→ไกล · ตัดเช็คอินที่หลุดพิกัด · ไม่มีร้านพิกัด 0,0 / กระจาย / ไม่เคยไป / Office', () => {
  const r = J(mk().pickerGetNearby('TOK', 18.29, 99.49)); assert.deepEqual(r.map((x) => x.code), ['LSG.C1', 'LSG.C3']); assert.ok(r[0].meters < 20 && r[1].meters > 1000 && r[1].meters < 2000);
});
t('ใกล้ฉัน: ไกลเกิน 5 กม. หรือพิกัดใช้ไม่ได้ = ว่าง', () => { const c = mk(); assert.equal(c.pickerGetNearby('TOK', 13.75, 100.5).length, 0); assert.equal(c.pickerGetNearby('TOK', '', '').length, 0); assert.equal(c.pickerGetNearby('TOK', 'x', 1).length, 0); });
t('แผนวันนี้: เฉพาะเซลล์คนนี้ วันนี้ สถานะ ON · OTH- แสดงชื่อกิจกรรม', () => {
  assert.deepEqual(J(mk().pickerGetPlan('TOK')), [{ code: 'LSG.C3', name: 'สมชายพานิช' }, { code: 'OTH-1::ประชุม', name: 'ประชุม' }]);
});
t('ค้นหา: ชื่อตรงมาก่อน · รหัส · หลายคำ · สั้นไป/ไม่เจอ = ว่าง', () => {
  const c = mk(), q = (s) => J(c.pickerSearch('TOK', s)).map((x) => x.code);
  assert.deepEqual(q('เจริญทรัพย์'), ['LSG.C1', 'LSG.C2']); assert.deepEqual(q('lsg.c3'), ['LSG.C3']); assert.deepEqual(q('คอนวี ลำปาง'), ['LSG.C2']); assert.deepEqual(q('a'), []); assert.deepEqual(q('zzzz'), []);
});
t('พนักงานศูนย์: ค้นหา/ใกล้ฉัน เห็นเฉพาะร้านของศูนย์ตัวเอง · ถูกลบจากทะเบียน = ใช้ไม่ได้', () => {
  const me = (c) => ({ userId: [['h'], ['U', 'S1', 'n', '', 'Sales ศูนย์', '', '', '', c]] }), a = mk(me('LSG')), b = mk(me('BDC'));
  assert.equal(a.pickerSearch('TOK', 'เจริญ').length, 2); assert.equal(a.pickerGetNearby('TOK', 18.29, 99.49).length, 2); assert.equal(b.pickerSearch('TOK', 'เจริญ').length, 0); assert.equal(b.pickerGetNearby('TOK', 18.29, 99.49).length, 0);
  assert.throws(() => mk({ userId: [['h']] }).pickerSearch('TOK', 'เจริญ'), /ทะเบียน/);
});
console.log(pass + ' passed');
