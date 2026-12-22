/**
 * ===================== ภาพรวมหน้า Home (กราฟ/อันดับ/สถานะค้าง) — 22 ธ.ค. 2026 =====================
 * เจ้าของระบบสั่ง: หน้า Home มีแต่ตัวเลขของ "วันนี้" ไม่มีภาพแนวโน้มเลย → เพิ่มกราฟรายวันเทียบเดือนก่อน ·
 * ป้ายเทียบช่วงเดียวกันของเดือนก่อน · โดนัทใบสั่งขายที่ค้างอยู่ · อันดับ (สินค้า/กลุ่มสินค้า/ร้านค้า/พนักงานขาย/ตัวแทน)
 *
 * ★★ ตัวเลขยอดขายตรงนี้ใช้ **ฐานเดียวกับรายงาน 1.8** ทุกประการ — `salesFactRows()` (60_sales_facts.gs):
 *   ออกใบกำกับภาษีแล้วเท่านั้น · หักใบลดหนี้ บวกใบเพิ่มหนี้ · ตามวันที่บนเอกสาร · **ก่อนภาษีเสมอ**
 *   **ห้ามไปอ่าน sales_orders เองอีกชุด** (CLAUDE.md หัวข้อ "ยอดขายมีนิยามเดียว") — การ์ดเดือนนี้กับกราฟต้องได้เลขเดียวกัน
 *
 * ★ ขอบเขตข้อมูล = "สมุดที่คำขอนี้ทำงานอยู่" (`_salesTenantId`) เหมือน 1.8.x และการ์ดยอดขายเดือนนี้ที่มีอยู่:
 *   ตัวแทน = ไฟล์ของตัวเอง · ฝั่งบริษัทที่ยังไม่ได้เลือกตัวแทน = สมุดขายตรงของบริษัท
 *   **ห้ามวนเปิดไฟล์ทุกตัวแทนเพื่อรวมข้ามตัวแทน** (เคยวัดได้ 16-18 วินาที — ดูหัวไฟล์ 41_sales_reports.gs)
 *
 * ★★ ข้อยกเว้นเดียวที่ข้ามตัวแทนได้: มุมมองฝั่งบริษัทเพิ่ม `allTenants` จาก `sales_daily` (ชีตกลางชีตเดียว อ่านถูก)
 *   — **เป็นยอดใบสั่งขายก่อนภาษี ไม่ใช่ยอดตามใบกำกับ** คนละนิยามกับส่วนอื่น (ตัวเลขเดียวกับการ์ด "ยอดใบสั่งขายวันนี้
 *   (รวมทุกตัวแทน)") จึงส่ง `basis:'order'` กำกับไว้ และหน้าจอต้องเขียนบอกไว้บนกราฟ · อยากให้ข้ามตัวแทนด้วยยอดตามใบกำกับ
 *   ต้องทำตารางสรุปที่ trigger เติมให้ (แบบ blitz_chart) ไม่ใช่วนเปิดไฟล์
 *
 * ★★ 22 ธ.ค. 2026: **ไม่คิดสดตอนผู้ใช้เปิดอีกแล้ว** — trigger คิดไว้ล่วงหน้าทุก 10 นาทีลงตาราง `home_summary` แล้ว action อ่านจากตารางนั้น
 *   (ไปกับ getAdminBootstrap ด้วย จึงไม่มีคำขอที่สอง) · ไม่มีสรุป/เก่าเกิน → คิดสดแล้วเขียนกลับ · ดูหัวข้อ "ตารางสรุป home_summary" ด้านล่าง
 *
 * โครงแบ่งสองชั้นเพื่อให้เทสต์ได้โดยไม่ต้องมีชีต: `_ahRanges` / `_ahFromFacts` / `_ahPending` / `_ahAllTenants`
 * เป็นฟังก์ชันล้วน (รับข้อมูล คืนผล) · `_ahBuild` ประกอบทั้งก้อน · `getAdminHomeInsights` ต่อสายสิทธิ์ + ตารางสรุป
 */

var AH_CACHE_TTL = 120;          // วินาที — ปุ่มรีเฟรช/refresh:true ข้ามแคช
var AH_TOP_N = 8;                // อันดับแสดงกี่แถว (พนักงานขายส่งครบทุกคน เพราะต้องใช้ติดป้ายบนการ์ดรายคน)
var AH_PENDING_STATUSES = ['confirmed', 'accepted', 'ready_to_ship', 'delivering'];   // งานที่ศูนย์ยังต้องทำต่อ (ร่าง/ปฏิเสธ/ยกเลิก/สำเร็จ ไม่ใช่งานค้าง)

/* ───────────── วันที่: ล้วน ไม่แตะ Date/เขตเวลา — ประกอบสตริงเอง (ไม่ผ่าน toISOString ที่แปลงเป็น UTC แล้ววันเลื่อน) ───────────── */
function _ahPad(n) { return (n < 10 ? '0' : '') + n; }
function _ahDaysIn(y, m) { return new Date(y, m, 0).getDate(); }   // m = 1..12 · getDate() เป็นเวลาท้องถิ่นล้วน

/**
 * ช่วงเวลาที่ใช้ทั้งหมดจาก "วันนี้" (yyyy-MM-dd)
 * compareDay = วันที่ในเดือนที่เทียบ = min(วันนี้, จำนวนวันของเดือนก่อน) — วันที่ 31 เทียบกับเดือนก่อนที่มี 30 วันต้องไม่ล้น
 */
function _ahRanges(today) {
  var y = parseInt(today.substr(0, 4), 10), m = parseInt(today.substr(5, 2), 10), d = parseInt(today.substr(8, 2), 10);
  var ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1;
  var thisDays = _ahDaysIn(y, m), lastDays = _ahDaysIn(ly, lm);
  var thisYm = y + '-' + _ahPad(m), lastYm = ly + '-' + _ahPad(lm);
  return {
    today: today, day: d,
    thisYm: thisYm, lastYm: lastYm, thisDays: thisDays, lastDays: lastDays,
    thisFrom: thisYm + '-01', lastFrom: lastYm + '-01',
    lastTo: lastYm + '-' + _ahPad(lastDays),
    compareDay: Math.min(d, lastDays),
    compareTo: lastYm + '-' + _ahPad(Math.min(d, lastDays))
  };
}

function _ahPct(cur, prev) { return prev > 0 ? _money((cur - prev) / prev * 100) : null; }   // เดือนก่อนเป็นศูนย์ = เทียบไม่ได้ (ไม่ใช่ +∞%)

function _ahEmptyDays(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }

/**
 * จากบรรทัดยอดขาย (facts ของ salesFactRows) → ยอดรายวัน + ยอดรวม + อันดับ
 * facts ต้องครอบเดือนก่อนถึงวันนี้ · ชนิด ขาย/ลดหนี้/เพิ่มหนี้ ปนกันได้ (ลดหนี้ netEx ติดลบอยู่แล้ว)
 * ★ ของแถม (isFree) มูลค่า 0 อยู่แล้ว แต่ไม่นับเข้าอันดับสินค้า — ไม่งั้นสินค้าที่แจกฟรีโผล่ในอันดับด้วยยอด 0
 */
function _ahFromFacts(facts, R, groupNames) {
  var thisDay = _ahEmptyDays(R.thisDays), lastDay = _ahEmptyDays(R.lastDays);
  var cur = 0, prevAll = 0, prevSame = 0;
  var staff = {}, product = {}, group = {}, customer = {}, staffDocs = {};
  function bump(map, key, label, extra, net, isPrevSame, isCur) {
    var r = map[key] || (map[key] = { key: key, label: label, revenue: 0, prevRevenue: 0 });
    if (extra) for (var k in extra) r[k] = extra[k];
    if (isCur) r.revenue = _money(r.revenue + net);
    if (isPrevSame) r.prevRevenue = _money(r.prevRevenue + net);
  }
  (facts || []).forEach(function(f) {
    var ds = String(f.docDate || ''), ym = ds.substr(0, 7), day = parseInt(ds.substr(8, 2), 10);
    if (!day) return;
    var net = Number(f.netEx) || 0;
    var isCur = ym === R.thisYm, isPrev = ym === R.lastYm;
    if (!isCur && !isPrev) return;
    var isPrevSame = isPrev && day <= R.compareDay;
    if (isCur) { thisDay[day - 1] = _money(thisDay[day - 1] + net); cur = _money(cur + net); }
    else { lastDay[day - 1] = _money(lastDay[day - 1] + net); prevAll = _money(prevAll + net); if (isPrevSame) prevSame = _money(prevSame + net); }

    // พนักงานขาย: ติดป้ายเทียบเดือนก่อนบนการ์ดรายคน → ต้องรู้ช่วงเดียวกันของเดือนก่อนด้วย
    var sk = String(f.saleBy || '');
    bump(staff, sk, f.saleByName || (typeof _saleByLabel === 'function' ? _saleByLabel(sk) : sk) || '(ไม่ระบุ)', { saleBy: sk }, net, isPrevSame, isCur);
    // จำนวนใบของเดือนนี้ต่อพนักงาน (นับเลขเอกสารไม่ซ้ำ ทุกชนิด รวมใบลดหนี้ — วิธีเดียวกับ salesReportByStaff/_sfCountDocs) → การ์ดยอดขายเดือนนี้อ่านจากสรุปได้
    if (isCur) (staffDocs[sk] || (staffDocs[sk] = {}))[String(f.docNo)] = 1;

    if (f.isFree) return;
    var pk = String(f.productId || '');
    bump(product, pk, (f.productCode ? f.productCode + ' · ' : '') + (f.productName || ''), { productCode: f.productCode || '', productName: f.productName || '' }, net, isPrevSame, isCur);
    var gk = String(f.groupId || '');
    bump(group, gk, (groupNames && groupNames[gk]) || '(ไม่มีกลุ่ม)', null, net, isPrevSame, isCur);
    var ck = String(f.customerId || '');
    bump(customer, ck, f.customerName || '(ลูกค้าทั่วไป)', { customerId: ck }, net, isPrevSame, isCur);
  });

  function rank(map, limit, keep) {
    var rows = Object.keys(map).map(function(k) { return map[k]; })
      .filter(function(r) { return r.revenue !== 0 || r.prevRevenue !== 0 || (keep && keep(r)); });
    rows.sort(function(a, b) { return b.revenue - a.revenue; });
    var total = _money(rows.reduce(function(s, r) { return s + r.revenue; }, 0));
    rows.forEach(function(r) { r.pct = _ahPct(r.revenue, r.prevRevenue); });
    return { total: total, rows: limit ? rows.slice(0, limit) : rows, count: rows.length };
  }
  /* ★ พนักงานที่ยอดสุทธิเป็นศูนย์แต่มีใบในเดือนนี้ (ขายแล้วลดหนี้เต็มจำนวน) ต้องยังอยู่ในรายการ — salesReportByStaff แสดงเขา การ์ดรายคนจึงต้องเท่ากัน */
  var staffRank = rank(staff, 0, function(r) { return !!staffDocs[r.key]; }), monthBills = 0;
  staffRank.rows.forEach(function(r) { r.bills = Object.keys(staffDocs[r.key] || {}).length; monthBills += r.bills; });
  return {
    month: { from: R.thisFrom, to: R.today, total: cur, bills: monthBills, prevSame: prevSame, prevAll: prevAll, pct: _ahPct(cur, prevSame) },
    daily: { thisMonth: thisDay, lastMonth: lastDay, today: R.day, thisDays: R.thisDays, lastDays: R.lastDays },
    ranks: { staff: staffRank, product: rank(product, AH_TOP_N), group: rank(group, AH_TOP_N), customer: rank(customer, AH_TOP_N) }
  };
}

/** ใบสั่งขายที่ค้างอยู่แยกตามสถานะ — นับทุกใบที่ยังไม่ปิด (ไม่จำกัดเดือน เพราะงานค้างคือของที่ยังต้องทำ ไม่ว่าเปิดมานานแค่ไหน) */
function _ahPending(orders) {
  var by = {};
  AH_PENDING_STATUSES.forEach(function(s) { by[s] = { status: s, label: SO_STATUS_LABELS[s] || s, count: 0, value: 0 }; });
  (orders || []).forEach(function(o) {
    var s = _soStatusOf(o);
    if (s === 'pending_delivery') s = 'confirmed';          // ชื่อเดิมของ confirmed (บิลเก่า)
    if (!by[s]) return;
    by[s].count++; by[s].value = _money(by[s].value + orderExVat(o));
  });
  var rows = AH_PENDING_STATUSES.map(function(s) { return by[s]; });
  return { total: rows.reduce(function(a, r) { return a + r.count; }, 0),
    value: _money(rows.reduce(function(a, r) { return a + r.value; }, 0)), rows: rows };
}

/**
 * ยอดใบสั่งขายก่อนภาษีรายวัน รวมทุกตัวแทน จาก sales_daily — **คนละนิยามกับ _ahFromFacts** (ดูหัวไฟล์)
 * `revenue_ex_vat` ว่าง (แถวเก่า) → ตกไปใช้ `revenue` ตามที่ salesDailyMap ทำอยู่
 */
function _ahAllTenants(rows, tenants, R) {
  var thisDay = _ahEmptyDays(R.thisDays), lastDay = _ahEmptyDays(R.lastDays);
  var cur = 0, prevSame = 0, byTenant = {};
  (rows || []).forEach(function(r) {
    var ds = _dOnly(r.sale_date), ym = ds.substr(0, 7), day = parseInt(ds.substr(8, 2), 10);
    if (!day) return;
    var v = Number(r.revenue_ex_vat) || Number(r.revenue) || 0;
    var tid = String(r.tenant_id || '');
    if (ym === R.thisYm) {
      thisDay[day - 1] = _money(thisDay[day - 1] + v); cur = _money(cur + v);
      byTenant[tid] = _money((byTenant[tid] || 0) + v);
    } else if (ym === R.lastYm) {
      lastDay[day - 1] = _money(lastDay[day - 1] + v);
      if (day <= R.compareDay) prevSame = _money(prevSame + v);
    }
  });
  var names = {};
  (tenants || []).forEach(function(t) { names[String(t.tenant_id)] = t.name || t.tenant_id; });
  var rank = Object.keys(byTenant).filter(function(k) { return byTenant[k] !== 0; }).map(function(k) {
    return { key: k, tenantId: k, label: names[k] ? (k + ' · ' + names[k]) : k, revenue: byTenant[k] };
  }).sort(function(a, b) { return b.revenue - a.revenue; });
  return {
    basis: 'order',
    month: { from: R.thisFrom, to: R.today, total: cur, prevSame: prevSame, pct: _ahPct(cur, prevSame) },
    daily: { thisMonth: thisDay, lastMonth: lastDay, today: R.day, thisDays: R.thisDays, lastDays: R.lastDays },
    tenants: { total: _money(rank.reduce(function(s, r) { return s + r.revenue; }, 0)), rows: rank.slice(0, AH_TOP_N), count: rank.length }
  };
}

function _ahToday() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/* ═══════════════════ ตารางสรุป home_summary (22 ธ.ค. 2026 — "หน้า Home ต้องเปิดปุ๊บติดปั๊บ") ═══════════════════
 * ★ ปัญหา: คิดสดทุกครั้งต้องเปิดไฟล์ตัวแทน + ไล่ใบกำกับ → 4-7 วินาทีขึ้นไป (ค่าคงที่ Apps Script ~2 วิ + เปิดไฟล์ ~2 วิ + อ่านหลายแท็บ)
 *   วิธีแก้เดิมที่ทำได้คือ "ทำให้เร็วขึ้น" ซึ่งมีเพดาน · ที่ถูกคือ **ไม่ต้องคิดตอนผู้ใช้เปิด** (แบบเดียวกับ blitz_chart / blitz_dash)
 * ★ โครง: trigger คิดไว้ล่วงหน้าทุก 10 นาที → เขียนลงตารางกลาง `home_summary` (1 แถว/ขอบเขต · JSON ในเซลล์เดียว)
 *   · คำขอของผู้ใช้อ่านแถวนั้นอย่างเดียว (ตารางอยู่ใน SHEET_CACHE_TABLES จึงอ่านจากแคชได้ ไม่เปิดชีต)
 *   · **ไปกับ getAdminBootstrap ด้วย** (กติกาความเร็วข้อ 1 — หน้าแรกยิงคำขอเดียว) จึงไม่มีคำขอที่สองเลยตอนเปิดแอป
 * ★★ ไม่พึ่ง trigger เพื่อให้ทำงานได้: สรุปไม่มี/เก่าเกิน AH_SUMMARY_MAX_AGE_MS/ไม่ใช่ของวันนี้ → action คิดสดเหมือนเดิม
 *   แล้ว "เขียนผลลงตารางให้" คนถัดไปจะได้ของเร็ว · trigger ตายก็แค่ช้าเหมือนเดิม ไม่พัง
 * ★ ราคาที่จ่าย: ตัวเลขอาจช้ากว่าความจริงได้ถึง ~10 นาที → payload พก generatedAt ไปให้หน้าจอโชว์ "ข้อมูลสรุป ณ HH:mm"
 *   + ปุ่ม "ดึงข้อมูลล่าสุด" (`refresh:true`) · **ห้ามซ่อนเวลาสรุป** ตัวเลขที่เก่าโดยไม่บอกคือตัวเลขที่ทำให้คนไม่เชื่อทั้งหน้า
 * ★ ขอบเขต (scope_key): 'O' = มุมมองฝั่งบริษัท (สมุดขายตรง + allTenants) · 'T:<รหัสตัวแทน>' = ตัวแทนรายนั้น
 */
var AH_SUMMARY_TABLE = 'home_summary';
var AH_SUMMARY_MAX_AGE_MS = 30 * 60 * 1000;     // เกินนี้ถือว่าเก่า → คิดสด (trigger ทุก 10 นาที จึงเผื่อ 3 รอบ)
var AH_SUMMARY_MAX = 45000;                     // เซลล์ Sheets จุ 50,000 ตัวอักษร — เกินนี้ไม่เขียน (ไม่ให้โดนตัดครึ่ง)
var AH_HOURS_FROM = 6, AH_HOURS_TO = 22;        // trigger ทำงานเฉพาะ 06:00-21:59 (เวลาไทย) — นอกเวลาไม่มีใครเปิดหน้า ไม่เปลืองโควตาเวลารัน
var AH_BUDGET_MS = 270 * 1000;                  // เพดานเวลารัน Apps Script คือ 6 นาที — เกินงบนี้หยุดแล้วเก็บของที่ทำเสร็จ ที่เหลือให้คิดสดตอนมีคนเปิด
var AH_HANDLER = 'refreshHomeSummary';

function _ahScopeKey(scope, salesTenant) { return scope === 'owner' ? 'O' : 'T:' + String(salesTenant); }

/** ประกอบผลลัพธ์ทั้งก้อนของหนึ่งขอบเขต — ไม่ตรวจสิทธิ์ ไม่แตะแคช (ผู้เรียกจัดการเอง) · ใช้ร่วมระหว่างคำขอสดกับ trigger */
function _ahBuild(scope, salesTenant, R, today) {
  var out = { success: true, scope: scope, tenantId: String(salesTenant), asOf: today,
    ranges: { thisFrom: R.thisFrom, today: R.today, lastFrom: R.lastFrom, compareTo: R.compareTo }, warnings: [] };

  // 1) ยอดขายตามใบกำกับ (ก้อนหลัก) — ครั้งเดียวครอบเดือนก่อนถึงวันนี้
  var sf = salesFactRows(_normBook(salesTenant), { dateFrom: R.lastFrom, dateTo: R.today });
  if (!sf.success) return { success: false, message: sf.message || 'อ่านยอดขายไม่สำเร็จ' };
  var groupNames = {};
  try { centralObjects('product_groups').forEach(function(g) { groupNames[String(g.record_id)] = g.name; }); } catch (e) {}
  var core = _ahFromFacts(sf.facts, R, groupNames);
  out.basis = 'invoice';
  out.month = core.month; out.daily = core.daily; out.ranks = core.ranks;
  if (sf.truncated) out.warnings.push('ข้อมูลเกินเพดานที่อ่านได้ ยอดอาจต่ำกว่าจริง');

  // 2) ใบสั่งขายค้าง — พังแล้วโดนัทหาย แต่ไม่ล้มกราฟ
  try { out.pending = _ahPending(tenantObjects(salesTenant, 'sales_orders')); }
  catch (e) { Logger.log('_ahBuild pending: ' + e.message); out.pending = null; out.warnings.push('อ่านสถานะใบสั่งขายค้างไม่สำเร็จ'); }

  /* 2.5) ★ ตัวเลข "วันนี้" ของแดชบอร์ดฝั่งตัวแทน (ยอดใบสั่งขายวันนี้ · พนักงาน · SO รอจัดส่ง · รายการล่าสุด) — 22 ธ.ค. 2026
     วัดบน UAT: getAdminDashboard ใช้ 3.0 วินาที จาก 3.04 วินาทีของ bootstrap ทั้งก้อน (เปิดไฟล์ตัวแทน + อ่าน sales_orders) → คิดไว้ล่วงหน้าที่นี่
     · tenantObjects ถูกจำต่อคำขอ จึงไม่จ่ายค่าอ่านซ้ำกับข้อ 2 · พังแล้วหน้าเว็บ/bootstrap คิดสดเอง ไม่ล้มกราฟ
     · ฝั่งบริษัท (owner) ไม่เก็บ: อ่านจาก sales_daily ชีตกลางอยู่แล้ว ไม่ได้ช้า */
  if (scope === 'tenant' && typeof _adminDashboardTenant === 'function') {
    try { out.dashboard = _adminDashboardTenant(String(salesTenant), today); }
    catch (e) { Logger.log('_ahBuild dashboard: ' + e.message); out.warnings.push('คิดตัวเลขวันนี้ของแดชบอร์ดไม่สำเร็จ'); }
  }

  // 3) ฝั่งบริษัท: ยอดใบสั่งขายรวมทุกตัวแทนจาก sales_daily (ชีตกลาง — ถูก ไม่เปิดไฟล์ตัวแทน)
  if (scope === 'owner') {
    try {
      var rows = centralObjects('sales_daily').filter(function(r) { var d = _dOnly(r.sale_date); return d >= R.lastFrom && d <= R.today; });
      var tenants = centralObjects('tenants').filter(function(t) { return isFlagOn(t.is_active); });
      out.allTenants = _ahAllTenants(rows, tenants, R);
    } catch (e) { Logger.log('_ahBuild allTenants: ' + e.message); out.warnings.push('อ่านยอดรวมทุกตัวแทนไม่สำเร็จ'); }
  }
  out.generatedAt = Date.now();
  out.generatedAtStr = nowStr();
  return out;
}

/* ── อ่าน/เขียนตารางสรุป ── */
/* วันที่ (yyyy-MM-dd) ของค่าในเซลล์ที่อาจเป็น Date, สตริง "2026-12-22", หรือสตริง ISO "2026-12-21T17:00:00.000Z"
   ★ แบบสุดท้ายมาจากแคชตาราง (centralObjects แคชด้วย JSON → Date กลายเป็น ISO ที่เป็น UTC) — ตัด 10 ตัวแรกตรงๆ จะได้ "เมื่อวาน" (เวลาไทยล่วงหน้า 7 ชม.) ต้องแปลงเป็น Date แล้วจัดรูปแบบตามเขตเวลาสคริปต์ */
function _ahDay(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(v)) { var d = new Date(v); if (!isNaN(d.getTime())) return _dOnly(d); }
  return _dOnly(v);
}
function _ahNorm(r) {          // ★ Sheets แปลงสตริง "2026-12-22" เป็นวันที่เองเมื่อคอลัมน์ไม่ใช่ข้อความ → อ่านกลับเป็น Date · ต้องแปลงกลับก่อนเทียบ/เขียนซ้ำเสมอ
  r.as_of = _ahDay(r.as_of); r.updated_at = safeDateStr(r.updated_at);
  return r;
}
function _ahRowsDirect() {     // อ่านสดจากชีต (ไม่ผ่านแคช) — ใช้ตอน "อ่านแล้วเขียนกลับ" เท่านั้น ไม่งั้นแคชเก่าทำให้เขียนทับแถวที่คนอื่นเพิ่งเขียน
  return sheetObjectsOf(centralSheet(AH_SUMMARY_TABLE)).map(_ahNorm);
}
function _ahTableWrite(rows) {  // เขียนทับทั้งตารางด้วย setValues ครั้งเดียว (แพทเทิร์นเดียวกับ _bzTableWrite) — คนอ่านจึงไม่เจอตารางว่างกลางทาง
  centralEnsureColumns(AH_SUMMARY_TABLE);
  var sh = centralSheet(AH_SUMMARY_TABLE);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var last = sh.getLastRow();
  if (rows.length) {
    /* ★★ as_of/updated_at/scope_key/payload ต้องเป็น "ข้อความ" — ไม่งั้น Sheets แปลง 2026-12-22 เป็นวันที่ แล้ว `as_of === today` ไม่เคยจริง
       → ทุกคำขอมองว่าสรุปไม่ใช่ของวันนี้ คิดสดใหม่ทุกครั้ง (อาการ: ตั้ง trigger แล้วหน้า Home ไม่เร็วขึ้นเลย — เจอ 22 ธ.ค. 2026) */
    ['scope_key', 'updated_at', 'as_of', 'payload'].forEach(function(h) {
      var ci = headers.indexOf(h);
      if (ci >= 0) sh.getRange(2, ci + 1, Math.max(rows.length, 1), 1).setNumberFormat('@');
    });
    var vals = rows.map(function(r) { return headers.map(function(h) { return r[h] !== undefined ? r[h] : ''; }); });
    if (typeof sh.getMaxRows === 'function' && sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
    sh.getRange(2, 1, rows.length, headers.length).setValues(vals);
  }
  if (last > rows.length + 1) sh.getRange(rows.length + 2, 1, last - rows.length - 1, headers.length).clearContent();
  centralInvalidate(AH_SUMMARY_TABLE);
}
function _ahRow(key, out) {
  var pj = JSON.stringify(out);
  if (pj.length > AH_SUMMARY_MAX) { Logger.log('home_summary: ขอบเขต ' + key + ' ใหญ่เกินเซลล์ (' + pj.length + ') — ไม่เขียน'); return null; }
  return { scope_key: key, updated_ms: out.generatedAt || Date.now(), updated_at: out.generatedAtStr || '', as_of: out.asOf || '', payload: pj };
}
function _ahRenumber(map, keys) {
  var rows = [], n = 0;
  keys.forEach(function(k) { if (map[k]) { n++; var r = {}; for (var f in map[k]) r[f] = map[k][f]; r.record_id = n; rows.push(r); } });
  return rows;
}

/** อ่านสรุปของขอบเขตนี้ — ใช้ได้เมื่อเป็นของ "วันนี้" และอายุไม่เกิน AH_SUMMARY_MAX_AGE_MS · ไม่งั้นคืน null (ผู้เรียกไปคิดสดเอง) */
function _ahSummaryGet(key, today) {
  try {
    var rows = centralObjects(AH_SUMMARY_TABLE);
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].scope_key) !== key) continue;
      if (_ahDay(rows[i].as_of) !== today) return null;
      if (Date.now() - (Number(rows[i].updated_ms) || 0) > AH_SUMMARY_MAX_AGE_MS) return null;
      var o = JSON.parse(rows[i].payload);
      o.fromSummary = true;
      return o;
    }
  } catch (e) { Logger.log('_ahSummaryGet: ' + e.message); }
  return null;
}

/** เขียนผลที่คิดสดกลับลงตาราง (แถวเดียว) เพื่อให้คนถัดไปได้ของเร็ว · ล็อกไม่ได้ = ข้ามเงียบๆ (เป็นแค่ของแถม ไม่ใช่งานหลัก) */
function _ahSummaryUpsert(key, out) {
  var row = _ahRow(key, out); if (!row) return false;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return false;
  try {
    var map = {}, keys = [];
    _ahRowsDirect().forEach(function(r) { var k = String(r.scope_key); if (!map[k]) keys.push(k); map[k] = r; });
    if (!map[key]) keys.push(key);
    map[key] = row;
    _ahTableWrite(_ahRenumber(map, keys));
    return true;
  } finally { lock.releaseLock(); }
}

/**
 * action หลัก — payload: { tenantId?, refresh? }
 * ลำดับ: (ไม่ refresh) อ่านสรุป → ไม่มี/เก่า/ปุ่มดึงสด → คิดสด + เขียนกลับตาราง
 * ★ สิทธิ์ตรวจก่อนทุกอย่าง · คีย์ขอบเขตแยกตามสมุด จึงไม่รั่วข้ามตัวแทน
 */
function getAdminHomeInsights(session, payload) {
  var err = _requirePermission(session, 'sales_report', 'view'); if (err) return err;
  payload = payload || {};
  var eff = _effectiveTenantId(session, payload);
  var scope = eff ? 'tenant' : 'owner';
  var salesTenant = _salesTenantId(session, payload);
  if (!salesTenant) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  var today = _ahToday(), key = _ahScopeKey(scope, salesTenant);
  if (!payload.refresh) {
    var hit = _ahSummaryGet(key, today);
    if (hit) {
      /* ฝั่งตัวแทน: ทับคิวงานด้วยของสด (เหมือนตอนมากับ bootstrap) · ทับไม่สำเร็จ = ไม่ส่งแดชบอร์ดไปเลย ให้หน้าเว็บคิดสดเอง ดีกว่าส่งคิวที่เก่าไป */
      if (hit.dashboard && !_ahDashFromSummary(hit, eff)) delete hit.dashboard;
      return hit;
    }
  }

  var out = _ahBuild(scope, salesTenant, _ahRanges(today), today);
  if (!out.success) return out;
  try { _ahSummaryUpsert(key, out); } catch (e) { Logger.log('getAdminHomeInsights upsert: ' + e.message); }
  out.fromSummary = false;
  return out;
}

/** แดชบอร์ดฝั่งตัวแทนที่พกมากับสรุป + ทับ "คิวงานที่ต้องกด" ด้วยของสด · null = ใช้ไม่ได้ (ผู้เรียกคิดสดเอง)
 * ★ ใช้ร่วมกันทั้งตอนมากับ bootstrap และตอนหน้าเว็บขอสรุปเอง — คิวงานต้องสดทั้งสองทาง: คนอนุมัติคำขอ/ตรวจรับของแล้วกลับมาหน้า Home ต้องเห็นคิวลดลงทันที
 * (คำขอเปิดร้าน/ใบรับของรอตรวจอ่านจากชีตกลาง ไม่ต้องเปิดไฟล์ตัวแทน จึงสดได้โดยไม่ช้า) · เป็นการแก้อ็อบเจกต์ที่ส่งเข้ามา (สรุปที่อ่านมาเป็นสำเนาของคำขอนี้) */
function _ahDashFromSummary(hi, effTenant) {
  if (!effTenant || !hi || !hi.success || hi.scope !== 'tenant' || !hi.dashboard || !hi.dashboard.success) return null;
  try {
    var d = hi.dashboard, q = _adminDashboardQueues(String(effTenant));
    d.pendingCustomerRequests = q.pendingCustomerRequests; d.pendingGoodsReceipts = q.pendingGoodsReceipts;
    d.fromSummary = true; d.generatedAtStr = hi.generatedAtStr || '';
    return d;
  } catch (e) { Logger.log('_ahDashFromSummary: ' + e.message); return null; }
}

/** ให้ getAdminBootstrap เรียก — อ่านจากสรุปอย่างเดียว **ไม่คิดสดเด็ดขาด** (bootstrap ต้องเร็วเสมอ) · ไม่มีสิทธิ์/ไม่มีสรุป = null */
function getAdminHomeInsightsCached(session, payload) {
  if (_requirePermission(session, 'sales_report', 'view')) return null;
  payload = payload || {};
  var eff = _effectiveTenantId(session, payload), salesTenant = _salesTenantId(session, payload);
  if (!salesTenant) return null;
  return _ahSummaryGet(_ahScopeKey(eff ? 'tenant' : 'owner', salesTenant), _ahToday());
}

/**
 * ตัวที่ trigger เรียกทุก 10 นาที — คิดสรุปของทุกขอบเขตล่วงหน้า
 * ★ ตัวแทนคนหนึ่งล้มต้องไม่ทำให้คนอื่นล้ม (try/catch ต่อขอบเขต) และแถวเดิมของคนที่ล้มยังอยู่ (เก่าแต่ยังดีกว่าว่าง)
 * ★ ตัวแทนที่ปิดใช้งานแล้วถูกตัดออกจากตาราง · หมดงบเวลาก่อนครบ = เก็บที่ทำเสร็จ ที่เหลือ action คิดสดให้เมื่อมีคนเปิด
 * ★ นอกเวลา 06:00-22:00 ไม่ทำ (ส่ง {force:true} หรือรัน refreshHomeSummaryNow จาก editor เพื่อบังคับ)
 */
function refreshHomeSummary(opts) {
  var force = !!(opts && opts.force === true);
  var cache = CacheService.getScriptCache();
  if (cache.get('ahsum_busy')) return { success: true, skipped: true, message: 'กำลังสรุปอยู่แล้ว' };
  var hour = parseInt(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'H'), 10);
  if (!force && (hour < AH_HOURS_FROM || hour >= AH_HOURS_TO)) return { success: true, skipped: true, message: 'นอกเวลาทำการ' };
  cache.put('ahsum_busy', '1', 300);
  try {
    var started = Date.now(), today = _ahToday(), R = _ahRanges(today);
    var house = _ensureHouseTenant();
    var jobs = [{ key: 'O', scope: 'owner', tenant: house }];
    centralObjects('tenants').forEach(function(t) {
      var id = String(t.tenant_id || '');
      if (!id || id === String(house) || isFlagOn(t.is_house) || !isFlagOn(t.is_active)) return;
      jobs.push({ key: 'T:' + id, scope: 'tenant', tenant: id });
    });
    var lock = LockService.getScriptLock();
    var map = {};
    _ahRowsDirect().forEach(function(r) { map[String(r.scope_key)] = r; });
    var done = 0, failed = [], skipped = [];
    jobs.forEach(function(j) {
      if (Date.now() - started > AH_BUDGET_MS) { skipped.push(j.key); return; }
      try {
        var out = _ahBuild(j.scope, j.tenant, R, today);
        if (!out.success) { failed.push(j.key + ': ' + out.message); return; }
        var row = _ahRow(j.key, out);
        if (row) { map[j.key] = row; done++; } else failed.push(j.key + ': ใหญ่เกินเซลล์');
      } catch (e) { failed.push(j.key + ': ' + e.message); }
    });
    if (done) {
      if (!lock.tryLock(20000)) return { success: false, message: 'ล็อกตารางสรุปไม่ได้ — รอบหน้าจะลองใหม่', done: 0 };
      try {
        // อ่านใหม่ใต้ล็อก: ระหว่างคิด (นานหลายวินาที) อาจมีคำขอสดเขียนแถวของขอบเขตที่เรายังไม่ได้คิดไว้ — ต้องไม่ทับทิ้ง
        var fresh = {};
        _ahRowsDirect().forEach(function(r) { fresh[String(r.scope_key)] = r; });
        var keys = jobs.map(function(j) { return j.key; });
        keys.forEach(function(k) { if (!(k in map) || (map[k] && fresh[k] && Number(fresh[k].updated_ms) > Number(map[k].updated_ms))) { if (fresh[k]) map[k] = fresh[k]; } });
        _ahTableWrite(_ahRenumber(map, keys));
      } finally { lock.releaseLock(); }
    }
    Logger.log('refreshHomeSummary: สำเร็จ ' + done + ' · ล้ม ' + failed.length + ' · ข้าม(หมดเวลา) ' + skipped.length +
      (failed.length ? ' · ' + failed.join(' | ') : ''));
    return { success: true, done: done, failed: failed, skipped: skipped, at: nowStr() };
  } finally { try { cache.remove('ahsum_busy'); } catch (e) {} }
}
/** รันจาก Apps Script editor เพื่อสรุปทันที (ข้ามเงื่อนไขเวลาทำการ) — ใช้ครั้งแรกหลัง Deploy */
function refreshHomeSummaryNow() { return refreshHomeSummary({ force: true }); }

/** ตั้ง trigger ทุก 10 นาที — เปิด Apps Script editor → เลือก installHomeSummaryTrigger → Run ครั้งเดียว (ทีละ env · trigger ไม่ติดไปกับ clasp push) */
function installHomeSummaryTrigger() {
  var removed = removeHomeSummaryTrigger().removed;
  ScriptApp.newTrigger(AH_HANDLER).timeBased().everyMinutes(10).create();
  Logger.log('ตั้งเวลาสรุปหน้า Home ทุก 10 นาทีแล้ว (ลบของเดิม ' + removed + ' ตัว)');
  return { success: true, everyMinutes: 10, removed: removed };
}
function removeHomeSummaryTrigger() {
  var old = ScriptApp.getProjectTriggers().filter(function(t) { return t.getHandlerFunction() === AH_HANDLER; });
  old.forEach(function(t) { ScriptApp.deleteTrigger(t); });
  return { success: true, removed: old.length };
}
