// เทสต์ตัวดึงยอดขายจากชีตกลาง D365 → ONE FILE (sales-insight/b-clone/BridgeData.js) บนชีตจำลอง 2 มิติ
//   node .dev/test-sales-source.mjs
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const SRC = process.env.B_CLONE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'sales-insight', 'b-clone');
let pass = 0; const t = (n, f) => { try { f(); pass++; } catch (e) { console.error('✗ ' + n + '\n  ' + e.stack.split('\n').slice(0, 3).join('\n  ')); process.exitCode = 1; } };
const FH = ['tYear', 'InvoiceDate', 'InvoiceNumber', 'Customer_id', 'ProductNumber', 'qtyCT', 'Amt_actual', 'DiscountAmt', 'SalesUnit', 'Sales_type', 'Sell_FOC', 'Sales_channel', 'Sales_business', 'Category', 'subCategory', 'Entity'];
const F = (d, c, p, q, a, ch = 'GT', type = 'Sell-in', ent = 'TNKI', cat = 'COIL') => ['Y', d, 'INV', c, p, q, a, 0, 'CT60', type, a ? 'Sell' : 'FOC', ch, ch === 'RBS' ? 'RBS' : 'TD', cat, 'ขด', ent];
class Sheet { constructor(rows, max) { this.v = rows.map((r) => r.slice()); this.max = max || rows.length + 3; this.writes = 0; this.failAt = 0; }
  getLastRow() { let i = this.v.length; while (i && !(this.v[i - 1] || []).some((x) => x !== '' && x !== undefined)) i--; return i; }
  getLastColumn() { return Math.max(...this.v.map((r) => r.length)); } getMaxRows() { return this.max; } insertRowsAfter(_, n) { this.max += n; } setFrozenRows() {}
  getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r, c, n, w) { const s = this; assert.ok(r + n - 1 <= s.max, 'เขียน/อ่านเกินแถวของชีต'); return {
    getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: w }, (_, j) => (s.v[r - 1 + i] || [])[c - 1 + j] ?? '')),
    setNumberFormat: () => {}, clearContent: () => { s.writes++; for (let i = 0; i < n; i++) if (s.v[r - 1 + i]) for (let j = 0; j < w; j++) s.v[r - 1 + i][c - 1 + j] = ''; },
    setValues: (vals) => { s.writes++; assert.equal(vals.length, n); vals.forEach((x, i) => { assert.equal(x.length, w); s.v[r - 1 + i] = s.v[r - 1 + i] || []; x.forEach((y, j) => { s.v[r - 1 + i][c - 1 + j] = y; }); }); } }; } }
const boot = (o = {}) => {
  const src = ['Access.js', 'BridgeData.js'].map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n'), logs = [];
  const ctx = vm.createContext({ console: { log: (m) => logs.push(m), warn: (m) => logs.push('W ' + m) }, tnkProp_: (k, d) => ({ TNK_SS_BRIDGE: 'ONE' })[k] || d || '',
    Utilities: { formatDate: (d, z, f) => { const x = new Date(d.getTime() + 7 * 3600e3).toISOString(); return f === 'yyyyMM' ? x.slice(0, 7).replace('-', '') : x.slice(0, 10).replace(/-/g, '/'); } },
    LockService: { getScriptLock: () => ({ tryLock: () => !o.locked, releaseLock: () => { ctx.released = true; } }) }, updateSalesCache_: () => { ctx.cacheRuns = (ctx.cacheRuns || 0) + 1; return !o.cacheFails; },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ctx.props[k] || null, setProperty: (k, v) => { ctx.props[k] = v; } }) }, props: {} });
  vm.runInContext(src, ctx); const H = vm.runInContext('SALES_HEADERS', ctx), ix = (h) => H.indexOf(h);
  const old = (y, m, c, p, amt, sp, extra = {}) => { const r = H.map(() => ''); Object.entries({ tYear: 'Y ' + y, MonthID: 'YM ' + y + m, ProductNumber: p, ProductName: 'ชื่อ' + p, mkt_brand: 'Ranger', CustomerAccount: c, 'unicode.OrganizationName': 'ร้าน' + c, 'unicode.salesp.Name': sp, Province: 'ลำปาง', 'unicode.SalesSegmentId': 'GT', salesin_amt: amt, salesout_amt: 0, ...extra }).forEach(([k, v]) => { r[ix(k)] = v; }); return r; };
  const one = { DB_ACTUAL: new Sheet([[...H], old(2025, '01', 'CD1', 10114, 100, 'Pracha'), old(2025, '02', 'CD2', 10115, 50, 'Tee'), ...(o.current ? o.current(old) : [])], o.max), DB_TARGET: new Sheet([['']]), ...(o.owners ? { SalesOwner: new Sheet(o.owners) } : {}) };
  const facts = new Sheet([FH, ...(o.facts || [F('2025/01/05', 'CD1', 10114, 1, 100), F('2025/2/7', 'CD2', 10115, 1, 50), F('2026/01/03', 'CD1', 10114, 2, 200.5), F(new Date('2026-01-31T17:30:00Z'), 'CD1', 10114, 1, 10), F('2026/1/20', 'CD1', 10114, 1, 100),
    F('2026/02/01', 'CT9', 99999, 1, 70, 'GT', 'Sell-in', 'TNKI', 'PAO PAO'), F('2026/02/01', 'TRI.X', 10114, 0.5, 33, 'RBS', 'Sell-out', 'TRI'), F('2026/02/02', 'CD2', 10115, 1, 0)])]);
  const files = { ONE: { getSheetByName: (n) => one[n] || null, insertSheet: (n) => (one[n] = new Sheet([['']], 100)) } };
  ctx.SpreadsheetApp = { flush() {}, openById: (id) => files[id] || { getSheetByName: (n) => ({ FactSales: facts, Target_Data: o.noTarget ? null : new Sheet([['Month#', 'CustomerAccount', 'TargetDate', 'TargetAmt', '', '', '', '', 'Name'], [1, 'CD1', new Date('2026-01-01T00:00:00+07:00'), 500, '', '', '', '', 'x'], [2, 'CD2', '2026/02/01', 600, '', '', '', '', 'y']]), CustomerMaster: new Sheet([['Customer_id', 'Customer_name'], ['CT9', 'ร้านใหม่'], ['CD1', 'ชื่อล่าสุด']]) })[n] } };
  const get = (r, h) => r[ix(h)]; return { ctx, one, logs, get, H, rows: () => one.DB_ACTUAL.v.slice(1, one.DB_ACTUAL.getLastRow()) };
};
t('เขียนปี 2026 ต่อท้าย · ปีเก่าไม่ถูกแตะ · รวมรายเดือน · เวลาไทยข้ามเดือน · Sell-out ลงช่อง salesout', () => {
  const h = boot(), was = JSON.stringify(h.one.DB_ACTUAL.v.slice(0, 3)); h.ctx.syncBridgeDataToSheets_(); assert.equal(JSON.stringify(h.one.DB_ACTUAL.v.slice(0, 3)), was);
  const r = h.rows().slice(2), g = (m, c) => r.filter((x) => h.get(x, 'MonthID') === 'YM ' + m && h.get(x, 'CustomerAccount') === c);
  assert.equal(h.get(g('202601', 'CD1')[0], 'salesin_amt'), 300.5); assert.equal(h.get(g('202601', 'CD1')[0], 'salesin_qtyCT'), 3); assert.equal(h.get(g('202602', 'CD1')[0], 'salesin_amt'), 10);
  const o = g('202602', 'TRI.X')[0]; assert.equal(h.get(o, 'salesout_amt'), 33); assert.equal(h.get(o, 'salesin_amt'), 0); assert.equal(h.get(o, 'dataAreaId'), 'TRI'); assert.ok(h.ctx.released);
});
t('เติมชื่อเซลล์/จังหวัด/สินค้าจากแถวเดิม · ชื่อลูกค้าล่าสุดจาก Mix_user · สินค้าใหม่เดาแบรนด์จากหมวด', () => {
  const h = boot(); h.ctx.syncBridgeDataToSheets_(); const r = h.rows().slice(2), a = r.find((x) => h.get(x, 'CustomerAccount') === 'CD1'), n = r.find((x) => h.get(x, 'CustomerAccount') === 'CT9');
  assert.deepEqual(['unicode.salesp.Name', 'Province', 'ProductName', 'unicode.OrganizationName'].map((k) => h.get(a, k)), ['Pracha', 'ลำปาง', 'ชื่อ10114', 'ชื่อล่าสุด']); assert.deepEqual(['unicode.salesp.Name', 'mkt_brand', 'unicode.OrganizationName'].map((k) => h.get(n, k)), ['', 'PAO PAO', 'ร้านใหม่']);
});
t('SalesOwner: เพิ่มเฉพาะลูกค้าขายตรงที่ยังไม่มีเซลล์ · รันซ้ำไม่เพิ่มซ้ำ · ชื่อที่กรอกชนะของเดิม', () => {
  const h = boot(); h.ctx.syncBridgeDataToSheets_(); const s = h.one.SalesOwner; assert.deepEqual(s.v.slice(1, s.getLastRow()).map((x) => x[0]), ['CT9']); s.v[1][2] = 'Dao'; s.v[2] = ['cd1', '', 'Nop', ''];
  h.ctx.syncBridgeDataToSheets_(); assert.equal(s.getLastRow(), 3); const r = h.rows().slice(2), n = (c) => h.get(r.find((x) => h.get(x, 'CustomerAccount') === c), 'unicode.salesp.Name'); assert.equal(n('CT9'), 'Dao'); assert.equal(n('CD1'), 'Nop');
});
t('รันซ้ำได้ผลเดิม และแถวเก่าที่ยาวกว่าถูกล้างหลังเขียน', () => {
  const h = boot({ current: (o) => Array.from({ length: 9 }, () => o(2026, '01', 'CD1', 10114, 1, 'Pracha')) }); h.ctx.syncBridgeDataToSheets_(); const a = JSON.stringify(h.rows()); h.ctx.syncBridgeDataToSheets_(); assert.equal(JSON.stringify(h.rows()), a); assert.equal(h.rows().length, 2 + 5);
});
const untouched = (o, re) => { const h = boot(o); assert.throws(() => h.ctx.syncBridgeDataToSheets_(), re); assert.equal(h.one.DB_ACTUAL.writes, 0); assert.equal(h.one.DB_TARGET.writes, 0); };
t('ผิดปกติ = หยุดโดยไม่แตะชีต: ยอดหายเกิน 10% / ไม่มียอดปีใหม่ / ปีปนกัน / รันซ้อน', () => {
  untouched({ current: (o) => [o(2026, '01', 'CD1', 10114, 5000, 'P')] }, /น้อยกว่า/); untouched({ facts: [F('2025/01/01', 'CD1', 1, 1, 1)] }, /ไม่มียอดขาย/);
  untouched({ current: (o) => [o(2026, '01', 'CD1', 1, 1, 'P'), o(2025, '03', 'CD1', 1, 1, 'P')] }, /ปีเก่าปน/); untouched({ locked: true }, /รอบอื่น/);
});
t('หัวคอลัมน์ ONE FILE เปลี่ยน = หยุด', () => { const h = boot(); h.one.DB_ACTUAL.v[0][5] = 'X'; assert.throws(() => h.ctx.syncBridgeDataToSheets_(), /หัวคอลัมน์/); assert.equal(h.one.DB_ACTUAL.writes, 0); });
t('เป้าหมาย: วันที่เป็นข้อความ yyyy/MM/dd · ชีตกลางไม่มีเป้า = คงของเดิม', () => {
  const h = boot(); h.ctx.syncBridgeDataToSheets_(); assert.deepEqual(h.one.DB_TARGET.v.slice(1, 3).map((r) => r[2]), ['2026/01/01', '2026/02/01']);
  const b = h.ctx.salesBridgeResult_(); assert.equal(b.raw[0][28], 'salesin_amt'); assert.equal(b.raw[0][18], 'CustomerAccount'); assert.equal(b.raw[0][13], 'unicode.salesp.Name'); assert.equal(b.target[1][3], 500);
  const n = boot({ noTarget: true }); n.ctx.syncBridgeDataToSheets_(); assert.equal(n.one.DB_TARGET.writes, 0);
});
t('preview ไม่เขียนอะไร และบอกส่วนต่างปี 2025', () => {
  const h = boot(), x = h.ctx.salesPreviewText_(); assert.match(x, /ตรงกันทุกเดือน/); assert.equal(h.one.DB_ACTUAL.writes, 0); assert.ok(!h.one.SalesOwner);
  assert.match(boot({ facts: [F('2025/01/05', 'CD1', 10114, 1, 900), F('2026/01/05', 'CD1', 10114, 1, 9)] }).ctx.salesPreviewText_(), /ต่าง 202501\|GT : 800/);
});
t('ช่องทางว่าง: เติมจากรหัสลูกค้าเฉพาะกลุ่มที่ชัด · ที่เหลือปล่อยว่าง', () => {
  const f = (c, ...a) => Array.from(boot().ctx.salesChannel_(c, ...a)); assert.deepEqual(f('', '', 'CT00001', false), ['GT', 'TT']); assert.deepEqual(f('', '', 'CD00016', false), ['GT', 'TD']); assert.equal(f('', '', 'CM00001', false)[0], 'MT');
  assert.deepEqual(f('', '', 'BDC.C1', true), ['RBS', 'RBS']); for (const c of ['CX00004', 'CU00012', 'CW00001', 'CTX']) assert.equal(f('', '', c, false)[0], ''); assert.deepEqual(f('OL', 'OD', 'CD00001', false), ['OL', 'OD']);
});
t('รันซ้ำโดยข้อมูลไม่เปลี่ยน = ไม่เขียน DB_ACTUAL เลย', () => { const h = boot(); h.ctx.syncBridgeDataToSheets_(); const n = h.one.DB_ACTUAL.writes; h.ctx.syncBridgeDataToSheets_(); assert.equal(h.one.DB_ACTUAL.writes, n); assert.ok(h.logs.some((l) => /แก้จริง 0/.test(l))); });
t('หน้ายอดขาย + การ์ด LINE: ยอดที่ไม่มีเซลล์เข้ารายงานและยอดรวม · ช่องทางอื่นที่ไม่ใช่ทีม GT ไม่ปน', () => {
  const h = boot(), H = h.H, ix = (k) => H.indexOf(k), row = (acc, sp, ch, amt) => { const r = H.map(() => ''); r[1] = 'YM 202612'; r[ix('CustomerAccount')] = acc; r[ix('unicode.salesp.Name')] = sp; r[ix('unicode.SalesSegmentId')] = ch; r[ix('salesin_amt')] = amt; return r; };
  h.ctx.salesBridgeResult_ = () => ({ raw: [H, row('CT1', 'Pracha S', 'GT', 100), row('CT2', '', 'GT', 40), row('CD9', ' ', 'GT', 5), row('Z1', '', '', 7), row('OL1', '', 'OL', 999), row('CT3', 'Resigned', 'GT', 888)], target: [[], ['', 'CT1', '2026/12/01', 200], ['', 'CT2', '2026/12/01', 50]] });
  const cell = { v: '' }, users = [[], ['U', 'S1', 'Pracha', '', 'Sales', '', 'ON', 'R1', '', '', '']];
  h.ctx.Date = class extends Date { constructor(...a) { super(...(a.length ? a : ['2026-12-28T05:00:00Z'])); } }; h.ctx.tnkWebAppUrl_ = () => 'https://x'; h.ctx.tnkPageUrl_ = (q) => 'https://x?' + q; h.ctx.ssId = 'MAIN'; h.ctx.Logger = { log() {} };
  h.ctx.SpreadsheetApp.openById = () => ({ getSheetByName: (n) => n === 'userId' ? { getDataRange: () => ({ getValues: () => users }) } : n === 'Sales_Cache_DB' ? { getRange: () => ({ setValue: (v) => { cell.v = v; }, getValue: () => cell.v }) } : null });
  vm.runInContext(fs.readFileSync(path.join(SRC, 'Fetch(gs).js'), 'utf8'), h.ctx); assert.equal(h.ctx.updateSalesCache_(), true); const c = JSON.parse(cell.v), get = (l, n) => l.find((x) => x.name === n);
  assert.equal(get(c.salesRepsAll, 'ยังไม่ระบุเซลล์').mtd, 45); assert.equal(get(c.salesRepsAll, 'ยังไม่ระบุเซลล์').target, 50); assert.equal(get(c.salesRepsDirect, 'ยังไม่ระบุเซลล์').mtd, 40); assert.equal(get(c.salesRepsAll, 'ยังไม่ระบุช่องทาง').mtd, 7); assert.equal(c.summary.R1.mtd, 100); assert.equal(c.summary.NA.mtd, 52);
  const j = JSON.stringify(h.ctx.getSalesReportFlexPayload_()); assert.ok(j.includes('ยังไม่ระบุเซลล์') && j.includes('152 (60.8%)') && j.includes('ยังไม่มีเซลล์ดูแล'));
});
const clock = (h, min) => { const base = Date.now() + min * 60e3; h.ctx.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [base])); } static now() { return base; } }; };
t('รอบอัตโนมัติ: ดึง + อัปเดตหน้า · นัดสำรองข้าม · ช่วงถัดไปดึงใหม่', () => {
  const h = boot(), syncs = () => h.logs.filter((l) => /เขียนยอดขาย/.test(l)).length; h.ctx.salesAutoSync_(); assert.equal(syncs(), 1); assert.equal(h.ctx.cacheRuns, 1);
  clock(h, 40); h.ctx.salesAutoSync_(); assert.equal(syncs(), 1); assert.equal(h.ctx.cacheRuns, 1); clock(h, 240); h.ctx.salesAutoSync_(); assert.equal(syncs(), 2);
});
t('รอบอัตโนมัติ: ดึงล้ม = โยน error ไม่คำนวณหน้ายอดขาย และนัดสำรองดึงซ้ำ', () => {
  const o = { locked: true }, h = boot(o); assert.throws(() => h.ctx.salesAutoSync_(), /รอบอื่น/); assert.ok(!h.ctx.cacheRuns); assert.ok(!h.ctx.props.SALES_SYNC_STATE);
  o.locked = false; clock(h, 40); h.ctx.salesAutoSync_(); assert.equal(h.ctx.cacheRuns, 1);
});
t('รอบอัตโนมัติ: หน้ายอดขายยังค้าง = นัดสำรองอัปเดตหน้าอย่างเดียว ไม่ดึงซ้ำ', () => {
  const o = { cacheFails: true }, h = boot(o); h.ctx.salesAutoSync_(); assert.equal(JSON.parse(h.ctx.props.SALES_SYNC_STATE).cachePending, true); const n = h.logs.length;
  clock(h, 40); assert.throws(() => h.ctx.salesAutoSync_(), /ไม่สำเร็จ/); o.cacheFails = false; h.ctx.salesAutoSync_(); assert.ok(!h.logs.slice(n).some((l) => /เขียนยอดขาย/.test(l))); assert.equal(JSON.parse(h.ctx.props.SALES_SYNC_STATE).cachePending, false);
});
t('ตั้งเวลา: 6 นัด · รันซ้ำไม่ซ้อน · ไม่แตะ trigger อื่น · เรียกได้จาก trigger จริงเท่านั้น', () => {
  const h = boot(); let list = [{ fn: 'continueSync', id: 'x' }], seq = 0;
  h.ctx.ScriptApp = { getProjectTriggers: () => list.map((x) => ({ ...x, getHandlerFunction: () => x.fn, getUniqueId: () => x.id })), deleteTrigger: (x) => { list = list.filter((y) => y.id !== x.id); },
    newTrigger: (fn) => { const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, nearMinute: () => b, create: () => { list.push({ fn, id: 'T' + ++seq }); } }; return b; } };
  vm.runInContext(fs.readFileSync(path.join(SRC, 'Ops.js'), 'utf8'), h.ctx); h.ctx.salesSetupTriggers(); h.ctx.salesSetupTriggers();
  assert.equal(list.filter((x) => x.fn === 'salesAutoSync').length, 6); assert.equal(list.filter((x) => x.fn === 'continueSync').length, 1); assert.equal(typeof h.ctx[list[1].fn], 'function');
  h.ctx.salesAutoSync(); h.ctx.salesAutoSync({ triggerUid: 'fake' }); assert.equal(h.one.DB_ACTUAL.writes, 0); h.ctx.salesAutoSync({ triggerUid: list[1].id }); assert.ok(h.one.DB_ACTUAL.writes > 0);
});
t('แปลงวันที่เอง = เวลาไทยตรงกับ formatDate ทุกชั่วโมงช่วงข้ามเดือน/ปี', () => {
  const h = boot(); for (let i = 0; i < 24 * 400; i++) { const d = new Date(Date.UTC(2025, 11, 1) + i * 3600e3); assert.equal(h.ctx.salesYm_(d), Number(h.ctx.Utilities.formatDate(d, 'GMT+7', 'yyyyMM'))); }
});
t('สรุปยอดรายคน/ศูนย์: แยกคน แยกศูนย์ · เห็นเฉพาะของตัวเองและศูนย์ที่ดูแล · รันซ้ำไม่ซ้อน', () => {
  const h = boot(); h.ctx.syncBridgeDataToSheets_(); const n = h.one.SalesScope.v.filter((r) => r[0]).length; h.ctx.syncBridgeDataToSheets_(); assert.equal(h.one.SalesScope.v.filter((r) => r[0]).length, n); const c = h.one.SalesScope.v.find((r) => r[0] === 'C:TRI'); assert.equal(JSON.parse(c[4])['202602'].amt, 33);
  const R = (o) => { const r = h.H.map(() => ''); Object.entries({ MonthID: 'YM 202612', dataAreaId: 'TNKI', Sales_type: 'Sell-in', CustomerAccount: 'C1', 'unicode.OrganizationName': 'ร้าน', ProductNumber: 1, ProductName: 'ส', ...o }).forEach(([k, x]) => { r[h.H.indexOf(k)] = x; }); return r; };
  const so = { dataAreaId: 'SSP', Sales_type: 'Sell-out' }, E = 'EmployeeResponsibleNumber', N = 'unicode.salesp.Name';
  const sum = h.ctx.scopeSummarize_([R({ [E]: 10136, [N]: 'Supaporn MENGKUM', salesin_amt: 100 }), R({ [E]: 10158, [N]: 'Kalika WIANGKAEW', CustomerAccount: 'C2', salesin_amt: 7 }), R({ [E]: '', [N]: 'Supaporn  MENGKUM', CustomerAccount: 'C3', salesin_amt: 5 }), R({ ...so, [E]: 'SSP.SV13', [N]: 'SSP.SV08', salesout_amt: 40 }), R({ ...so, [E]: 'SSP.SV05', [N]: 'SSP.SV05', salesout_amt: 2 }), R({ ...so, salesout_amt: 1 }), R({ ...so, dataAreaId: 'TRI', [E]: 'TRI.SV01', [N]: 'TRI.SV01', salesout_amt: 900 })], [['h'], ['', 'C1', '2026/12/01', 50]]);
  h.ctx.scopeTable_ = () => Object.keys(sum).map((k) => ({ key: k, name: sum[k].name, area: sum[k].area, updatedAt: 'x', json: JSON.stringify(sum[k].months) }));
  const see = (code, first, type, c, d = '', k = '') => { const r = Array(11).fill(''); r[1] = code; r[2] = first; r[4] = type; r[8] = c; r[9] = d; r[10] = k; const s = h.ctx.accessScope_('U', h.ctx.accessOf_(r)); return s && h.ctx.mySales_(s).map((x) => x.title + '=' + (x.months['202612'] || {}).amt + (x.months['202612']?.tgt ? '/' + x.months['202612'].tgt : '')).join(' '); };
  assert.equal(see('10136', 'Supaporn', 'Sales TNK', 'SSP,PPP,', 'Supaporn MENGKUM'), 'ยอดขายของฉัน=105/50 ศูนย์ SSP=43 ศูนย์ PPP=undefined');
  assert.equal(see('10160', 'Kalika', 'Sales TNK', ''), 'ยอดขายของฉัน=7'); assert.equal(see('SSP.SV13', 'สมชาย', 'Sales ศูนย์', ''), 'ยอดขายของฉัน=40'); assert.equal(see('SSP.SV08', 'x', 'Sales ศูนย์', '', 'TRI.SV01'), 'ยอดขายของฉัน=40'); assert.equal(see('BDC.02', 'พสธร', 'Sales ศูนย์', 'BDC,WCS'), 'ยอดขายของฉัน=undefined'); assert.equal(see('1', 'x', 'Admin', ''), null); assert.equal(see('', '', 'Sales TNK', ''), 'ยอดขายของฉัน=undefined');
  const big = []; for (let mo = 1; mo <= 12; mo++) for (let i = 0; i < 400; i++) big.push(R({ ...so, MonthID: 'YM 2026' + String(mo).padStart(2, '0'), CustomerAccount: 'SSP.C' + i, 'unicode.OrganizationName': 'ร้าน' + 'ก'.repeat(80), ProductNumber: i % 60, ProductName: 'ข'.repeat(80), [N]: 'เซลล์' + (i % 30), salesout_amt: 1e6 + i }));
  assert.ok(JSON.stringify(h.ctx.scopeSummarize_(big, [])['C:SSP'].months).length < 45000);
});
console.log(pass + ' passed');
