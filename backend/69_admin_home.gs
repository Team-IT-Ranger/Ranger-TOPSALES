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
 * โครงแบ่งสองชั้นเพื่อให้เทสต์ได้โดยไม่ต้องมีชีต: `_ahRanges` / `_ahFromFacts` / `_ahPending` / `_ahAllTenants`
 * เป็นฟังก์ชันล้วน (รับข้อมูล คืนผล) · `getAdminHomeInsights` เป็นตัวต่อสายอ่านชีต + แคช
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
  var staff = {}, product = {}, group = {}, customer = {};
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
    bump(staff, sk, f.saleByName || sk || '(ไม่ระบุ)', { saleBy: sk }, net, isPrevSame, isCur);

    if (f.isFree) return;
    var pk = String(f.productId || '');
    bump(product, pk, (f.productCode ? f.productCode + ' · ' : '') + (f.productName || ''), { productCode: f.productCode || '', productName: f.productName || '' }, net, isPrevSame, isCur);
    var gk = String(f.groupId || '');
    bump(group, gk, (groupNames && groupNames[gk]) || '(ไม่มีกลุ่ม)', null, net, isPrevSame, isCur);
    var ck = String(f.customerId || '');
    bump(customer, ck, f.customerName || '(ลูกค้าทั่วไป)', { customerId: ck }, net, isPrevSame, isCur);
  });

  function rank(map, limit) {
    var rows = Object.keys(map).map(function(k) { return map[k]; })
      .filter(function(r) { return r.revenue !== 0 || r.prevRevenue !== 0; });
    rows.sort(function(a, b) { return b.revenue - a.revenue; });
    var total = _money(rows.reduce(function(s, r) { return s + r.revenue; }, 0));
    rows.forEach(function(r) { r.pct = _ahPct(r.revenue, r.prevRevenue); });
    return { total: total, rows: limit ? rows.slice(0, limit) : rows, count: rows.length };
  }
  return {
    month: { from: R.thisFrom, to: R.today, total: cur, prevSame: prevSame, prevAll: prevAll, pct: _ahPct(cur, prevSame) },
    daily: { thisMonth: thisDay, lastMonth: lastDay, today: R.day, thisDays: R.thisDays, lastDays: R.lastDays },
    ranks: { staff: rank(staff, 0), product: rank(product, AH_TOP_N), group: rank(group, AH_TOP_N), customer: rank(customer, AH_TOP_N) }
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

/**
 * action หลัก — payload: { tenantId?, refresh? }
 * ★ ผลลัพธ์เป็นก้อนเล็ก (ตัวเลขรายวัน ~62 ค่า + อันดับ ≤8 แถว) แคชข้ามคำขอ 2 นาทีต่อสมุด — สิทธิ์ตรวจก่อนแคชเสมอ
 *   (คนละสมุดคนละคีย์ ไม่รั่วข้ามตัวแทน) · ล้มเหลวตรงส่วนไหนต้องไม่ล้มทั้งก้อน: อันดับ/โดนัทหายได้ แต่กราฟต้องมา
 */
function getAdminHomeInsights(session, payload) {
  var err = _requirePermission(session, 'sales_report', 'view'); if (err) return err;
  payload = payload || {};
  var eff = _effectiveTenantId(session, payload);
  var scope = eff ? 'tenant' : 'owner';
  var salesTenant = _salesTenantId(session, payload);
  if (!salesTenant) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  var today = _ahToday();
  var cacheKey = 'ahome_v1_' + scope + '_' + String(salesTenant) + '_' + today;
  var cache = CacheService.getScriptCache();
  if (!payload.refresh) {
    try { var hit = cache.get(cacheKey); if (hit) { var o = JSON.parse(hit); o.cached = true; return o; } } catch (e) {}
  }

  var R = _ahRanges(today);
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
  catch (e) { Logger.log('getAdminHomeInsights pending: ' + e.message); out.pending = null; out.warnings.push('อ่านสถานะใบสั่งขายค้างไม่สำเร็จ'); }

  // 3) ฝั่งบริษัท: ยอดใบสั่งขายรวมทุกตัวแทนจาก sales_daily (ชีตกลาง — ถูก ไม่เปิดไฟล์ตัวแทน)
  if (scope === 'owner') {
    try {
      var rows = centralObjects('sales_daily').filter(function(r) { var d = _dOnly(r.sale_date); return d >= R.lastFrom && d <= R.today; });
      var tenants = centralObjects('tenants').filter(function(t) { return isFlagOn(t.is_active); });
      out.allTenants = _ahAllTenants(rows, tenants, R);
    } catch (e) { Logger.log('getAdminHomeInsights allTenants: ' + e.message); out.warnings.push('อ่านยอดรวมทุกตัวแทนไม่สำเร็จ'); }
  }

  try { cache.put(cacheKey, JSON.stringify(out), AH_CACHE_TTL); } catch (e) {}
  return out;
}
