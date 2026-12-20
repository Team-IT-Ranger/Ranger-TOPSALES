// เทสต์ backup แยกเวอร์ชัน + นำเข้า UAT (backend/68_backup.gs) บน Drive/Sheets จำลอง — ไม่ยิงเน็ต
// ของที่ต้องจริงเสมอ: ไฟล์ prod และไฟล์ใน backup ไม่ถูกเขียน · UAT ไม่ชี้ไฟล์ prod/backup สักแถว · ล้มกลางคันแล้วยังใช้ชุดเดิม
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let failed = 0;
function ok(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

function makeWorld(opts) {
  opts = opts || {};
  const files = {};        // id → { name, parent, tabs: { name: rows[][] }, writes }
  const folders = {};
  let seq = 0;

  function folder(name, parent) {
    const f = { name, parent, children: {} };
    f.getName = () => name;
    f.getId = () => 'folder:' + name;
    f.getParents = () => iter(parent ? [parent] : []);
    f.getFoldersByName = (n) => iter(f.children[n] ? [f.children[n]] : []);
    f.getFolders = () => iter(Object.values(f.children));
    f.getFiles = () => iter(Object.values(files).filter(x => x.parent === f).map(x => ({ getName: () => x.name, getId: () => x.id })));
    f.createFolder = (n) => (f.children[n] = folder(n, f));
    folders[name] = f;
    return f;
  }
  function iter(list) { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; }

  const root = folder('root', null);
  const dbProd = root.createFolder('db_prod'), dbUat = root.createFolder('db_uat');

  function addFile(id, name, parent, tabs) { files[id] = { id, name, parent, tabs, writes: 0 }; return id; }

  function sheet(file, tab) {
    const rows = file.tabs[tab];
    const width = () => rows.reduce((m, r) => Math.max(m, r.length), 0);
    return {
      getName: () => tab,
      getLastRow: () => rows.length,
      getLastColumn: () => width(),
      getRange(r, c, nr = 1, nc = 1) {
        const read = () => Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (_, j) => { const v = (rows[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; }));
        const range = {
          getValues: read,
          getNumberFormats: () => read().map(row => row.map(() => '@')),
          setNumberFormats: () => range,
          setValues(vals) {
            file.writes++;
            vals.forEach((row, i) => {
              while (rows.length < r + i) rows.push([]);
              row.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; });
            });
            return range;
          },
          setValue(v) { return range.setValues([[v]]); },
        };
        return range;
      },
    };
  }

  const props = Object.assign({ ENV_NAME: 'uat', CENTRAL_SHEET_FILEID: 'uatC' }, opts.props || {});
  const cacheStore = {};
  const removed = [];

  let clock = 0;

  const DriveApp = {
    getFileById(id) {
      const f = files[id];
      if (!f) throw new Error('ไม่มีไฟล์ ' + id);
      return {
        getName: () => f.name,
        getParents: () => iter(f.parent ? [f.parent] : []),
        makeCopy(name, dest) {
          if (opts.failCopyOf === id) throw new Error('Drive ล่ม');
          const nid = 'copy' + (++seq);
          addFile(nid, name, dest, JSON.parse(JSON.stringify(f.tabs)));
          return { getId: () => nid };
        },
      };
    },
    getFolderById: () => root,
  };

  const ctx = {
    console,
    Logger: { log() {} },
    DriveApp,
    SpreadsheetApp: {
      openById(id) {
        const f = files[id];
        if (!f) throw new Error('ไม่มีชีต ' + id);
        return {
          getSheetByName: (t) => (f.tabs[t] ? sheet(f, t) : null),
          insertSheet: (t) => { f.writes++; f.tabs[t] = []; return sheet(f, t); },
          deleteSheet: (sh) => { f.writes++; delete f.tabs[sh.getName()]; },
        };
      },
      flush() {},
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: (k) => { delete props[k]; },
    }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => cacheStore[k] || null,
      put: (k, v) => { cacheStore[k] = v; },
      remove: (k) => { removed.push(k); delete cacheStore[k]; },
      removeAll: (ks) => ks.forEach(k => { removed.push(k); delete cacheStore[k]; }),
      getAll: () => ({}),
      putAll: () => {},
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      formatDate: (d, tz, fmt) => fmt.indexOf('HH:mm:ss') !== -1 ? '2026-12-20 12:00:00' : '2026-12-20_' + String(120000 + (++clock)),
      computeDigest: () => [1, 2, 3, 4, 5, 6, 7, 8],
      DigestAlgorithm: { MD5: 'md5' },
    },
    getConfig: () => ({ CENTRAL_SHEET_FILEID: props.CENTRAL_SHEET_FILEID }),
  };
  vm.createContext(ctx);
  ['02_helpers.gs', '03_cache.gs', '24_drive_layout.gs', '68_backup.gs'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'backend', f), 'utf8'), ctx, { filename: f }));
  ctx.TENANT_SHEET_TABS = { sales_orders: ['record_id'] };
  const synced = [];
  ctx.ensureSchemaCurrent = () => true;
  ctx.ensureTenantSheetsCurrent = (id) => synced.push(id);

  // ── ข้อมูลตั้งต้น ──
  const ADM = ['record_id', 'username', 'password_hash', 'role_code', 'tenant_id', 'line_user_id'];
  const STAFF = ['line_user_id', 'display_name', 'tenant_id', 'status'];
  const TEN = ['tenant_id', 'name', 'sheet_file_id'];
  const ROLES = ['role_code', 'role_label'];
  const PERM = ['role_code', 'module_code', 'can_view', 'can_edit'];
  addFile('prodC', 'TOPSALES — Central Sheet (production)', dbProd.createFolder('TNKI'), {
    tenants: [TEN, ['BDC', 'บีดีซี', 'prodBDC'], ['TNKI', 'บริษัท', 'prodTNKI'], ['NEW', 'ยังไม่มีไฟล์', '']],
    admin_users: [ADM, [1, 'admin', 'PROD-HASH', 'super_admin', '', 'Uboss'], [2, 'nok', 'h', 'tenant_admin', 'BDC', '']],
    liff_users: [STAFF, ['Ureal', 'พนักงานจริง', 'BDC', 'Yes']],
    roles: [ROLES, ['super_admin', 'ส'], ['tenant_admin', 'ต']],
    role_permissions: [PERM, ['tenant_admin', 'sales', 'TRUE', 'TRUE']],
    products: [['record_id', 'name'], [1, 'ของจริง']],
  });
  addFile('prodBDC', 'BDC', dbProd.createFolder('BDC'), { sales_orders: [['record_id'], [1], [2]] });
  addFile('prodTNKI', 'TNKI', dbProd, { sales_orders: [['record_id']] });
  addFile('uatC', 'TOPSALES UAT — Central Sheet', dbUat, {
    tenants: [TEN, ['BDC', 'บีดีซีทดสอบ', 'uatBDC'], ['UATP', 'ขยะทดสอบ', 'uatX']],
    admin_users: [ADM,
      [1, 'admin', 'UAT-HASH', 'super_admin', '', 'Uboss'],
      [2, 'dev2', 'd', 'qa_role', 'TNKI', 'Utester'],
      [3, 'junk', 'j', 'tenant_admin', 'UATP', 'Ujunk']],
    liff_users: [STAFF, ['Utestphone', 'มือถือทดสอบ', 'BDC', 'Yes'], ['Ureal', 'ชื่อเก่า', 'BDC', 'No']],
    roles: [ROLES, ['super_admin', 'ส'], ['qa_role', 'ทดสอบ']],
    role_permissions: [PERM, ['qa_role', 'sales', 'TRUE', 'FALSE']],
  });
  addFile('uatBDC', 'BDC uat', dbUat, { sales_orders: [['record_id']] });
  addFile('uatX', 'x', dbUat, { sales_orders: [['record_id']] });

  // backup ของ prod ถูกทำจากโปรเจกต์ prod (ค่าตั้งคนละชุด) แล้วสลับค่ากลับมาเป็น UAT
  function backupProd() {
    const mine = Object.assign({}, props);
    props.ENV_NAME = 'prod'; props.CENTRAL_SHEET_FILEID = 'prodC';
    const msg = ctx.backupDatabase();
    Object.keys(props).forEach(k => delete props[k]); Object.assign(props, mine);
    return msg;
  }
  if (!opts.noBackup) backupProd();

  return { ctx, files, props, removed, synced, backupProd, opts };
}

const col = (rows, name) => rows.slice(1).map(r => r[rows[0].indexOf(name)]);
const prodIds = ['prodC', 'prodBDC', 'prodTNKI'];
const snapshot = (w) => JSON.stringify(prodIds.map(i => w.files[i].tabs));

console.log('— backup —');
{
  const w = makeWorld({ noBackup: true });
  const prodBefore = snapshot(w);
  w.backupProd();
  const set = Object.values(w.files).filter(f => f.parent && f.parent.parent && f.parent.parent.name === 'prod');
  const central = set.find(f => f.name.indexOf('CENTRAL') === 0);
  ok('ได้ชีตกลาง + ไฟล์ตัวแทน 2 ไฟล์ ใน backups/prod/<เวอร์ชัน>', set.length === 3 && !!central, set.map(f => f.name));
  ok('ชีตกลางในชุดชี้ไฟล์ในชุดเดียวกัน ไม่ชี้ไฟล์จริง', col(central.tabs.tenants, 'sheet_file_id').filter(Boolean).every(id => set.some(f => f.id === id)));
  ok('มีป้าย _backup_info บอก env', (central.tabs._backup_info || [])[0][1] === 'prod', central.tabs._backup_info);
  ok('★★ ไฟล์ prod ไม่ถูกเขียน', snapshot(w) === prodBefore && prodIds.every(i => w.files[i].writes === 0));
  w.backupProd();
  ok('backup ซ้ำ = เวอร์ชันใหม่ ของเก่ายังอยู่', w.ctx.listBackups()[0] === 'prod: 2 เวอร์ชัน', w.ctx.listBackups());
}
{
  const w = makeWorld({ noBackup: true, failCopyOf: 'prodTNKI' });
  let msg = '';
  try { w.backupProd(); } catch (e) { msg = e.message; }
  w.props.CENTRAL_SHEET_FILEID = 'uatC'; w.props.ENV_NAME = 'uat';
  ok('backup ล้มกลางคัน = ไม่นับเป็นเวอร์ชัน', msg.indexOf('Drive ล่ม') !== -1 && w.ctx.listBackups()[0] === 'prod: 0 เวอร์ชัน', [msg, w.ctx.listBackups()]);
  let msg2 = '';
  try { w.ctx.importBackupToUat(); } catch (e) { msg2 = e.message; }
  ok('ไม่มีชุดครบ = นำเข้าไม่ได้', msg2.indexOf('ยังไม่มี backup') !== -1, msg2);
}

console.log('— ด่านกั้น —');
for (const [label, props, want] of [
  ['นำเข้าบน prod ไม่ได้', { ENV_NAME: 'prod' }, 'UAT เท่านั้น'],
  ['ไม่ได้ตั้ง ENV_NAME = ปฏิเสธ', { ENV_NAME: '' }, 'UAT เท่านั้น'],
  ['UAT ชี้ไฟล์ prod อยู่', { CENTRAL_SHEET_FILEID: 'prodC' }, 'ชี้ฐานข้อมูลของ prod'],
  ['ระบุเวอร์ชันที่ไม่มี', { IMPORT_BACKUP_VERSION: '1999-01-01' }, 'ไม่พบ backup เวอร์ชัน'],
]) {
  const w = makeWorld({ props });
  const n = Object.keys(w.files).length;
  let msg = '';
  try { w.ctx.importBackupToUat(); } catch (e) { msg = e.message; }
  ok(label, msg.indexOf(want) !== -1 && Object.keys(w.files).length === n, msg);
}

console.log('— ดูก่อน —');
{
  const w = makeWorld();
  const n = Object.keys(w.files).length, before = JSON.stringify(w.props);
  const out = w.ctx.previewImportBackup().join('\n');
  ok('preview บอกจำนวนบิลของตัวแทน', out.indexOf('ตัวแทน BDC — บิลขาย 2 ใบ') !== -1, out);
  ok('preview ไม่สร้างไฟล์ ไม่แตะค่าตั้ง', Object.keys(w.files).length === n && JSON.stringify(w.props) === before);
}

console.log('— ดึงข้อมูล —');
{
  const w = makeWorld();
  const prodBefore = snapshot(w);
  const backupIds = Object.keys(w.files).filter(i => /^copy/.test(i));
  const backupBefore = JSON.stringify(backupIds.map(i => w.files[i].tabs));
  w.ctx.importBackupToUat();
  const id = w.props.CENTRAL_SHEET_FILEID;
  const c = w.files[id].tabs;
  ok('สลับไปสำเนาใหม่ (ไม่ใช่ของ prod)', id !== 'uatC' && prodIds.indexOf(id) === -1, id);
  ok('จำชุดเดิมไว้ย้อนกลับ', w.props.PREV_CENTRAL_SHEET_FILEID === 'uatC');
  ok('★★ ไม่มีตัวแทนไหนชี้ไฟล์ prod หรือไฟล์ใน backup', col(c.tenants, 'sheet_file_id').every(x => prodIds.indexOf(x) === -1 && backupIds.indexOf(x) === -1), col(c.tenants, 'sheet_file_id'));
  ok('★★ ชุด backup ไม่ถูกเขียนตอนนำเข้า', JSON.stringify(backupIds.map(i => w.files[i].tabs)) === backupBefore);
  ok('ตัวแทนที่มีไฟล์ได้ไฟล์สำเนาของตัวเอง', col(c.tenants, 'sheet_file_id').slice(0, 2).every(x => /^copy/.test(x)) && col(c.tenants, 'sheet_file_id')[2] === '');
  ok('บิลของ prod ตามมา', w.files[col(c.tenants, 'sheet_file_id')[0]].tabs.sales_orders.length === 3);
  ok('★★ ไฟล์ prod ไม่ถูกเขียนสักครั้ง', snapshot(w) === prodBefore && prodIds.every(i => w.files[i].writes === 0));
  ok('ชุดเดิมของ UAT ไม่ถูกเขียน', ['uatC', 'uatBDC', 'uatX'].every(i => w.files[i].writes === 0));
  const names = col(c.admin_users, 'username');
  ok('บัญชีทดสอบที่ prod ไม่มีถูกเก็บไว้', names.indexOf('dev2') !== -1, names);
  ok('ชื่อซ้ำใช้ของ prod', names.filter(x => x === 'admin').length === 1 && col(c.admin_users, 'password_hash')[0] === 'PROD-HASH');
  ok('บัญชีของตัวแทนที่ prod ไม่มีถูกทิ้ง', names.indexOf('junk') === -1, names);
  ok('record_id ของบัญชีที่เก็บไว้ไม่ชน', new Set(col(c.admin_users, 'record_id')).size === names.length, col(c.admin_users, 'record_id'));
  ok('บทบาทและสิทธิ์ของบัญชีที่เก็บไว้ตามมา', col(c.roles, 'role_code').indexOf('qa_role') !== -1 && col(c.role_permissions, 'role_code').indexOf('qa_role') !== -1);
  const staff = col(c.liff_users, 'line_user_id');
  ok('มือถือทดสอบถูกเก็บ · คนจริงไม่ซ้ำแถว', staff.indexOf('Utestphone') !== -1 && staff.filter(x => x === 'Ureal').length === 1, staff);
  ok('ล้างแคชรหัสไฟล์ตัวแทนทั้งชุดเก่าและใหม่', ['BDC', 'UATP', 'NEW'].every(t => w.removed.indexOf('tenant_fileid_' + t) !== -1));
  ok('ล้างแคชตารางกลาง', w.removed.some(k => k.indexOf('sheet_tenants_') === 0));
  ok('เติมคอลัมน์ใหม่ให้ไฟล์ตัวแทน', w.synced.indexOf('BDC') !== -1 && w.synced.indexOf('NEW') === -1, w.synced);

  console.log('— กันส่งข้อความหาคนจริง —');
  ok('ส่งหาพนักงานจริงถูกกั้น', w.ctx.uatBlocksLinePush('Ureal') === true);
  ok('ส่งหาผู้ทดสอบได้', w.ctx.uatBlocksLinePush('Utester') === false, w.props.UAT_PUSH_ALLOW);
  ok('ส่งเข้ากลุ่มได้', w.ctx.uatBlocksLinePush('Cgroup') === false);

  console.log('— ดึงรอบสอง —');
  w.ctx.importBackupToUat();
  ok('รายชื่อผู้ทดสอบไม่กลายเป็นคนจริงทั้งบริษัท', w.ctx.uatBlocksLinePush('Ureal') === true && w.ctx.uatBlocksLinePush('Utester') === false, w.props.UAT_PUSH_ALLOW);
  ok('บัญชีทดสอบยังอยู่ ไม่ซ้ำ', col(w.files[w.props.CENTRAL_SHEET_FILEID].tabs.admin_users, 'username').filter(x => x === 'dev2').length === 1);

  console.log('— ย้อนกลับ —');
  w.ctx.rollbackBackupImport();
  ok('กลับไปชุดก่อนหน้า', w.props.CENTRAL_SHEET_FILEID === id);
  ok('ยังถือว่าเป็นข้อมูลจริง (ชุดก่อนหน้าก็เป็นสำเนา prod)', !!w.props.UAT_REAL_DATA);
}
{
  const w = makeWorld();
  w.ctx.importBackupToUat();
  w.ctx.rollbackBackupImport();
  ok('ย้อนจากรอบแรก = ฐาน UAT เดิมครบ', w.props.CENTRAL_SHEET_FILEID === 'uatC' && !w.props.UAT_REAL_DATA);
  ok('หลังย้อนกลับ ส่ง LINE ได้ตามปกติ', w.ctx.uatBlocksLinePush('Ureal') === false);
}
{
  const w = makeWorld({ props: { ENV_NAME: 'prod', UAT_REAL_DATA: 'x' } });
  ok('บน prod ไม่กั้นการส่งไม่ว่าค่าตั้งเป็นอะไร', w.ctx.uatBlocksLinePush('Ureal') === false);
}

console.log('— ล้มกลางคัน —');
{
  const w = makeWorld();
  // ให้การคัดลอกไฟล์ตัวแทนในชุด backup ล้ม
  w.opts.failCopyOf = Object.values(w.files).find(f => f.name.indexOf('TENANT TNKI') === 0).id;
  let msg = '';
  try { w.ctx.importBackupToUat(); } catch (e) { msg = e.message; }
  ok('คัดลอกไฟล์ตัวแทนไม่ได้ = ไม่สลับ', msg.indexOf('Drive ล่ม') !== -1 && w.props.CENTRAL_SHEET_FILEID === 'uatC' && !w.props.UAT_REAL_DATA, msg);
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED');
process.exit(failed ? 1 : 0);
