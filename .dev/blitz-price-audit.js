/**
 * ตรวจ (และซ่อม) บิลแคมเปญ BLITZ ที่ราคาไม่ตรงกติกา "ราคาเงินสดขั้นลัง" — เกิดจากผู้ป้อนบิลเลือก "ลูกค้าทั่วไป"
 * แล้วระบบตกไปราคาตั้งต่อหน่วย (แก้ที่ระบบแล้ว 1 ธ.ค. 2026 ดู getPricingContextForBlitzFallback ใน 18_pricing_engine.gs)
 *
 *   # ดูอย่างเดียว (ค่าเริ่มต้น — ไม่แก้อะไรเลย)
 *   BACKEND_URL='<exec url>' ADMIN_USER='<user>' ADMIN_PASS='<pass>' TENANT_ID=BDC node .dev/blitz-price-audit.js [--campaign <id>]
 *
 *   # ซ่อมใบที่ยังแก้ได้ (ต้องใส่ --commit · ใบเดียวก่อนด้วย --only SO-202611-0001)
 *   ... node .dev/blitz-price-audit.js --repair --commit [--only SO-xxxx]
 *
 * ★ ต้อง Deploy backend ที่มี auditBlitzBillPrices + ตัวแก้ราคาลูกค้าทั่วไป ก่อน — ไม่งั้น "ราคาที่ควรได้" จะคิดผิดเหมือนตอนขาย
 * ★ ซ่อมได้เฉพาะ fixPath = 'edit' (ยังอยู่ขั้น "อนุมัติ/เตรียมจัดส่ง" ยังไม่รับเงิน ยังไม่ออกใบกำกับ) — ผ่าน editSalesOrderAdmin ตัวเดียวกับที่ศูนย์ใช้
 *   คิดราคาใหม่ด้วยกติกา BLITZ · ยอดบิล/ภาษี/ของแถม/ยอดขายรายวันขยับตามเอง และมีประวัติ "ศูนย์แก้ไขรายการ" ติดไว้
 * ★ ใบที่ออกใบกำกับ/รับเงินแล้ว (fixPath = 'note') สคริปต์นี้ไม่แตะ — ต้องออกใบลดหนี้ที่เมนู 1.1.3 (ผู้ทำบัญชีตัดสิน)
 */
const ENDPOINT = process.env.BACKEND_URL, USER = process.env.ADMIN_USER, PASS = process.env.ADMIN_PASS, TENANT = process.env.TENANT_ID || '';
/* บัญชีที่ล็อกอินด้วย LINE ไม่มีรหัสผ่าน → ใช้ ADMIN_TOKEN แทน (ก๊อปจากเบราว์เซอร์ที่ล็อกอินอยู่ ดูวิธีท้ายไฟล์นี้) */
const PRESET_TOKEN = process.env.ADMIN_TOKEN || '';
if (!ENDPOINT || (!PRESET_TOKEN && (!USER || !PASS))) { console.error('ต้องตั้ง BACKEND_URL กับ (ADMIN_TOKEN หรือ ADMIN_USER+ADMIN_PASS) · TENANT_ID ถ้าล็อกอินเป็นฝั่งบริษัท'); process.exit(1); }
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? (process.argv[i + 1] || true) : null; };
const REPAIR = process.argv.includes('--repair'), COMMIT = process.argv.includes('--commit');
const ONLY = arg('--only'), CAMPAIGN = arg('--campaign');
if (REPAIR && !COMMIT) console.log('(โหมด --repair แต่ยังไม่ใส่ --commit → ดูอย่างเดียวเหมือนเดิม)\n');

let TOKEN = null;
const call = async (action, payload) => {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, token: TOKEN, payload: Object.assign({}, payload || {}, TENANT ? { tenantId: TENANT } : {}) }) });
  const t = await res.text();
  try { return JSON.parse(t); } catch (e) { return { success: false, message: t.slice(0, 200) }; }
};
const baht = n => n == null ? '-' : Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

(async () => {
  if (PRESET_TOKEN) {
    TOKEN = PRESET_TOKEN;
    const me = await call('getMyPermissions', {});
    if (!me.success) { console.error('token ใช้ไม่ได้/หมดอายุ: ' + (me.message || '') + ' → ล็อกอินในเบราว์เซอร์ใหม่แล้วก๊อป token อีกครั้ง'); process.exit(1); }
    console.log('ใช้ token ของ: ' + (me.displayName || me.username || '(ไม่ระบุชื่อ)') + ' (' + (me.roleCode || '') + ')\n');
  } else {
    const l = await call('adminLogin', { username: USER, password: PASS });
    if (!l.success) { console.error('ล็อกอินไม่สำเร็จ: ' + l.message); process.exit(1); }
    TOKEN = l.token;
    console.log('ล็อกอิน: ' + l.displayName + ' (' + l.roleCode + ')\n');
  }

  let cid = CAMPAIGN;
  if (!cid) {
    const a = await call('getBlitzAdmin', {});
    if (!a.success) { console.error('ดึงแคมเปญไม่ได้: ' + a.message); process.exit(1); }
    const camps = a.campaigns || [];
    console.log('แคมเปญ: ' + camps.map(c => c.id + ' ' + c.name).join(' | '));
    cid = (a.campaign && a.campaign.id) || (camps[0] && camps[0].id);
    if (!cid) { console.error('ไม่พบแคมเปญ'); process.exit(1); }
  }
  const r = await call('auditBlitzBillPrices', { campaignId: String(cid) });
  if (!r.success) { console.error('ตรวจไม่สำเร็จ: ' + r.message + (/ไม่พบ action/.test(r.message || '') ? '\n→ backend ยังไม่ได้ Deploy ของใหม่' : '')); process.exit(1); }

  console.log('\nแคมเปญ ' + r.campaign.name + ' · ตรวจ ' + r.checked + ' บิล · ราคาไม่ตรง ' + r.wrong + ' บิล · ส่วนต่างรวม ' + baht(r.totalGap) + ' บาท (บวก = เก็บเกิน)');
  console.log('แก้ได้เลย (edit) ' + r.editable + ' · ต้องใช้ใบลดหนี้/เพิ่มหนี้ (note) ' + (r.wrong - r.editable) + '\n');
  console.log(['เลขบิล', 'วันที่', 'สถานะ', 'ลูกค้า', 'ที่บันทึก', 'ที่ควรได้', 'ต่าง', 'ซ่อมทาง'].join('\t'));
  r.bills.forEach(b => console.log([b.code, (b.createdAt || '').slice(0, 16), b.status, b.noShop ? 'ลูกค้าทั่วไป' : (b.noGroup ? 'ร้านไม่มีกลุ่ม #' + b.customerId : '#' + b.customerId),
    baht(b.stored), baht(b.expected), baht(b.gap), b.reason ? 'คิดไม่ได้: ' + b.reason : b.fixPath].join('\t')));

  if (!REPAIR) { console.log('\nดูอย่างเดียว — จะซ่อมใบที่ "edit" ให้ใส่ --repair --commit (ลองใบเดียวก่อนด้วย --only <เลขบิล>)'); return; }
  const todo = r.bills.filter(b => b.fixPath === 'edit' && !b.reason && (!ONLY || b.code === ONLY));
  if (!todo.length) { console.log('\nไม่มีใบที่ซ่อมได้ตามเงื่อนไข'); return; }
  console.log('\n' + (COMMIT ? 'ซ่อม ' : 'จะซ่อม (ไม่ได้เขียน) ') + todo.length + ' บิล');
  let ok = 0, bad = 0;
  for (const b of todo) {
    const d = await call('getSalesOrderAdmin', { id: b.id });
    if (!d.success) { console.log('  ✗ ' + b.code + ' อ่านบิลไม่ได้: ' + d.message); bad++; continue; }
    const o = d.order || d;
    const items = (o.items || []).filter(it => !it.isFree).map(it => ({ productId: String(it.productId), unitCode: it.unitCode, qty: it.qty }));
    if (!COMMIT) { console.log('  · ' + b.code + ' ' + items.length + ' รายการ ' + baht(b.stored) + ' → ' + baht(b.expected)); continue; }
    const e = await call('editSalesOrderAdmin', { id: b.id, items });
    if (e.success) { ok++; console.log('  ✓ ' + b.code + ' ' + baht(b.stored) + ' → ' + baht(e.total != null ? e.total : b.expected)); }
    else { bad++; console.log('  ✗ ' + b.code + ' ' + e.message); }
  }
  if (COMMIT) console.log('\nสำเร็จ ' + ok + ' · ไม่สำเร็จ ' + bad + ' — รันโหมดดูอย่างเดียวซ้ำเพื่อตรวจว่าไม่เหลือใบที่ราคาไม่ตรง');
})().catch(e => { console.error(e); process.exit(1); });

/* วิธีเอา ADMIN_TOKEN (บัญชี LINE ไม่มีรหัสผ่าน):
 *   1) เปิดแอปแอดมิน prod ในเบราว์เซอร์ ล็อกอินด้วย LINE ตามปกติ
 *   2) กด F12 → แท็บ Console → พิมพ์  localStorage.getItem('topshop_prod_admin_token')  แล้วก๊อปค่าที่ได้ (ไม่ต้องเอาเครื่องหมายคำพูด)
 *   3) ในเทอร์มินัล:  $env:ADMIN_TOKEN='<ค่าที่ก๊อป>'   (token เป็นกุญแจเข้าระบบ อย่าส่งให้ใคร/อย่าวางในแชท · ปิดเทอร์มินัลแล้วหาย)
 */
