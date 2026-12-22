/**
 * ===================== BOOTSTRAP / DASHBOARD (Mobile App) =====================
 * user: { lineUserId, tenantId, role, name } — ดู resolveUser() ใน 05_router.gs
 */

/**
 * รูปร่างของลูกค้าที่ส่งให้แอปมือถือ — ใช้ทั้งใน bootstrap และตอบกลับหลังเปิดร้านใหม่ (ให้แอปใส่ร้านเข้ารายการได้ทันทีโดยไม่โหลดใหม่)
 * ต้องเป็นรูปเดียวกันเสมอ ไม่งั้นร้านที่เปิดสดๆ กับร้านที่โหลดมาทีหลังหน้าตาไม่เหมือนกัน
 * d = สรุปหนี้ค้างของร้าน (customerOutstandingMap) หรือ null = ไม่มีหนี้
 */
function mobileCustomerRow(c, d) {
  return {
    id: parseInt(c.record_id), code: c.customer_code || '', name: customerFullName(c), groupId: parseInt(c.group_id) || 0,
    phone: c.phone || '', address: c.address || '',
    lat: parseFloat(c.lat) || 0, lng: parseFloat(c.lng) || 0,
    // วันที่ซื้อล่าสุด (ว่าง = ยังไม่มีประวัติในระบบ) — ใช้กับ "ร้านใกล้ฉัน" ว่าร้านไหนหายไปนาน
    lastSaleAt: c.last_sale_at ? safeDateStr(c.last_sale_at).substring(0, 10) : '',
    // เครดิตประจำร้าน + สถานะ: แอปมือถือใช้ตั้งค่าเริ่มต้นช่องชำระเงิน และกันการเปิดบิลเชื่อให้ร้านที่ถูกระงับ
    paymentType: c.payment_type || 'cash', termsDays: parseInt(c.payment_terms_days) || 0,
    creditBlocked: String(c.status || '').toLowerCase() === CUSTOMER_STATUS_BLOCKED,
    // ★ ร้านที่เซลส์เปิดเองหน้างาน ยังรอแอดมินอนุมัติ — ขายเงินสดได้ทันที เครดิตยังไม่ได้ (46_customer_requests.gs)
    provisional: customerIsProvisional(c),
    creditLimit: parseFloat(c.credit_limit) || 0,
    // ไม่มีหนี้ = ส่ง 0 ทั้งคู่ (ไม่ส่ง object ว่างมาให้แอปต้องเช็ค null ทุกจุด)
    debt: d ? d.outstanding : 0, debtOverdue: d ? d.overdue : 0, debtDocs: d ? d.docs : 0
  };
}

function getBootstrap(user) {
  var cached = cacheGet('bootstrap', user.lineUserId);
  if (cached) return cached;

  /* ★ ผู้ป้อนบิลของทีม BLITZ เห็น "สต็อกทีม" ในช่องของที่ขายได้ (62_blitz.gs) — คนอื่นเห็นสต็อกรถตัวเองเหมือนเดิม */
  var bzInfo = blitzMobileInfo(user);
  var stockHolder = bzInfo.blitz ? blitzStockHolder(user) : String(user.lineUserId);
  var allStock = tenantObjects(user.tenantId, 'van_stock');
  var myStock = {};
  allStock.filter(function(s) { return String(s.line_user_id) === stockHolder; })
    .forEach(function(s) { myStock[String(s.product_id)] = parseInt(s.qty) || 0; });

  var unitsByProduct = {};
  centralObjects('product_units')
    .filter(function(u) { return isNotOff(u.is_active); })
    .forEach(function(u) {
      var pid = String(u.product_id);
      if (!unitsByProduct[pid]) unitsByProduct[pid] = [];
      unitsByProduct[pid].push({ unitCode: u.unit_code, unitLabel: u.unit_label, unitFactor: parseFloat(u.unit_factor) || 1, price: parseFloat(u.price) || 0 });
    });

  var products = centralObjects('products')
    .filter(function(p) { return isNotOff(p.is_active); })
    .sort(_productCodeCmp)   // เรียงตามรหัสสินค้า (ลำดับตั้งต้นของรายการเลือกสินค้าในแอปมือถือ)
    .map(function(p) { return {
      /* ★ ราคาหน่วยฐานต้องคิดแบบเดียวกับตอนคิดเงินจริง (baseUnitPrice ใน 28_units.gs) ไม่งั้นการ์ดโชว์
         ราคาหนึ่ง เซิร์ฟเวอร์เก็บเงินอีกราคาหนึ่ง — คนขายจะไม่เชื่อหน้าจออีกเลย */
      id: String(p.record_id), code: String(p.product_code || ''), name: p.name,
      price: baseUnitPrice(p, unitsByProduct[String(p.record_id)]),
      unit: p.unit || 'ชิ้น', groupId: parseInt(p.group_id) || 0,
      vanStock: myStock[String(p.record_id)] || 0,
      // หน่วยขายเพิ่มเติม (แพ็ค/ลัง ฯลฯ) — หน่วยฐาน (unit/price ด้านบน) มี factor=1 เสมอ ไม่ต้องใส่ในลิสต์นี้
      units: unitsByProduct[String(p.record_id)] || []
    }; });

  /* ★ หนี้ค้างรายร้าน — ยัดมากับ bootstrap ตามกติกาข้อ 1 ("หน้าแรกยิงคำขอเดียว")
     พนักงานต้องเห็นว่าร้านนี้ค้างเท่าไหร่ **ตอนยืนอยู่หน้าร้าน** ไม่ใช่ตอนกลับมาถึงศูนย์
     อ่านชีตเพิ่ม 2 ตาราง แต่ผลถูกแคชไว้ 10 นาที (CACHE_TTL) และล้างทุกครั้งที่คนนี้เปิดบิล
     → ต้นทุนจริงคือครั้งเดียวต่อคนต่อรอบ ไม่ใช่ทุกครั้งที่กดหน้าจอ
     ★★ ตัวเลขนี้ใช้ "แสดง" เท่านั้น การกั้นจริงคิดใหม่ทุกครั้งตอนบันทึก (creditSaleGate) */
  var debtMap = customerOutstandingMap(user.tenantId);

  var customers = centralObjects('customers')
    .filter(function(c) { return String(c.tenant_id) === String(user.tenantId) && isNotOff(c.is_active); })
    .map(function(c) { return mobileCustomerRow(c, debtMap[String(c.record_id)] || null); });

  var rules = _activeRules();

  /* คำขอเปิดร้านใหม่ของเซลส์คนนี้ + ประเภทร้านให้เลือกตอนกรอก (46_customer_requests.gs)
     ★ ยัดมากับ bootstrap ตามกติกาข้อ 1 ("หน้าแรกยิงคำขอเดียว") แทนที่จะให้แอปยิงเพิ่มอีกสองคำขอตอนเปิด —
     ค่าคงที่ของ Apps Script ~2 วิ/คำขอ แค่ป้ายแจ้งเตือนไม่คุ้มที่จะจ่ายเพิ่มขนาดนั้น
     แคช bootstrap ถูกล้างตอนแอดมินอนุมัติอยู่แล้ว ผลจึงมาถึงเซลส์ในรอบถัดไปที่เปิดแอป */
  var myReq = listMyCustomerRequests(user, {});

  var result = { success: true, products: products, customers: customers, rules: rules,
    // ที่อยู่ส่งต่อร้าน (65_ship_split.gs) — ยัดมากับ bootstrap ตามกติกาข้อ 1 ไม่ยิงเพิ่มตอนเลือกร้าน · ร้านที่ไม่มีทะเบียนไม่มีคีย์
    shipTos: shipTosByCustomer(user.tenantId),
    shopTypes: _crShopTypes(),
    customerRequests: myReq.requests || [],
    customerRequestAlerts: myReq.unseenDecided || [],
    blitz: bzInfo.blitz, blitzViewer: bzInfo.blitzViewer };
  cachePut('bootstrap', user.lineUserId, result, CACHE_TTL);
  return result;
}

function getDashboard(user) {
  var cached = cacheGet('dashboard', user.lineUserId);
  if (cached) return cached;

  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  /* ★★ เทียบวันที่ด้วย _dOnly() ไม่ใช่ String(created_at).indexOf(today) — Sheets แปลงข้อความเวลาในชีตเป็น Date จริงตอนอ่าน
     String(Date) ขึ้นต้นด้วย "Sat Nov 28 …" ไม่เคยตรงกับ "2026-11-28" การ์ดบนหน้าแรกจึงเป็น 0 ทั้งที่มีบิลวันนี้แล้ว
     (เจ้าของระบบเจอบน UAT 28 พ.ย. 2026 · รายการ "บิลล่าสุด" ใช้ safeDateStr อยู่แล้วจึงไม่เป็นอะไร) */
  /* ★ อ่านเฉพาะ "ท้ายตาราง" จนเลยวันนี้ไปแล้ว — เดิมลากทั้งทะเบียนบิล (ทุกคอลัมน์ ทุกใบที่เคยขาย) มาทุกครั้งที่เปิดหน้าแรก
     บิลแถวใหม่อยู่ท้ายตารางเสมอ (แก้ในที่เดิม ไม่ย้ายแถว) แถวแรกของช่วงที่อ่านเก่ากว่าวันนี้ = วันนี้ครบแล้ว */
  var allToday = _tailUntil(user.tenantId, 'sales_orders', 400, function(rows) { return rows.length && _dOnly(rows[0].created_at) < today; });
  var orders = allToday.filter(function(o) { return String(o.sale_by) === String(user.lineUserId) && _dOnly(o.created_at) === today; });

  var bills = orders.length;
  /* ★★★ `revenue` = **ยอดขายก่อน VAT** (กติกาเจ้าของระบบ 24 ต.ค. 2026) — พนักงานขายดูเป้าจาก
     ยอดไม่รวมภาษี ตัวเลขบนหน้าแรกของแอปจึงต้องเป็นตัวเดียวกับที่หัวหน้าใช้วัดผลงาน
     ไม่งั้นเซลส์เห็น 107 แต่รายงานของศูนย์เห็น 100 แล้วเถียงกันทุกสิ้นเดือน
     ★ ยอดที่เก็บเงินมาจริงอยู่ที่ `revenueInclVat` (แอปโชว์เป็นบรรทัดรอง) */
  var revenue = _round2(orders.reduce(function(s, o) { return s + orderExVat(o); }, 0));
  var revenueInclVat = _round2(orders.reduce(function(s, o) { return s + (parseFloat(o.total) || 0); }, 0));

  var visits = tenantObjects(user.tenantId, 'visits')
    .filter(function(v) { return String(v.line_user_id) === String(user.lineUserId) && _dOnly(v.check_in_at) === today; }).length;

  var orderIds = {};
  orders.forEach(function(o) { orderIds[String(o.record_id)] = true; });
  /* รายการสินค้าของบิลวันนี้ก็อยู่ท้ายตารางเช่นกัน — อ่านท้ายจนเจอแถวของบิลที่เก่ากว่าบิลแรกของวันนี้ (หรือถึงหัวตาราง)
     มีบิลวันนี้ 0 ใบ = ไม่ต้องอ่านเลย · (บิลเก่าที่ถูกแก้ร่างทีหลังเขียนแถวใหม่ท้ายตาราง ไม่กระทบบิลวันนี้) */
  var minOrderId = Infinity;
  orders.forEach(function(o) { var id = parseInt(o.record_id) || 0; if (id < minOrderId) minOrderId = id; });
  var items = !orders.length ? [] : _tailUntil(user.tenantId, 'order_items', 800, function(rows) { return rows.length && (parseInt(rows[0].order_id) || 0) < minOrderId; })
    .filter(function(it) { return orderIds[String(it.order_id)] && String(it.is_free) !== '1'; });

  var soldMap = {};
  items.forEach(function(it) {
    var pid = String(it.product_id);
    soldMap[pid] = (soldMap[pid] || 0) + (parseInt(it.qty) || 0);
  });

  var allProducts = centralObjects('products');
  var topProducts = Object.keys(soldMap)
    .map(function(pid) { return [pid, soldMap[pid]]; })
    .sort(function(a, b) { return b[1] - a[1]; })
    .slice(0, 5)
    .map(function(e) {
      var p = allProducts.filter(function(x) { return String(x.record_id) === e[0]; })[0];
      return { name: p ? p.name : e[0], sold: e[1] };
    });

  var result = { success: true, bills: bills, revenue: revenue, revenueInclVat: revenueInclVat,
    visits: visits, topProducts: topProducts };
  cachePut('dashboard', user.lineUserId, result, CACHE_TTL_DASHBOARD);
  return result;
}

/**
 * ===================== ADMIN DASHBOARD (Admin App) =====================
 * tenant จริง หรือ Ultra Admin ที่สวมสิทธิ์ตัวแทน → สรุปของตัวแทนนั้นรายเดียว
 * บริษัทเจ้าของสินค้า (ไม่ได้สวมสิทธิ์ตัวแทนไหน) → สรุปรวมทุกตัวแทนที่ active
 */
/* จำนวนคำขอเปิดร้านใหม่ที่ยังรออนุมัติ (46_customer_requests.gs) — ขึ้นเป็นการ์ดบนหน้าภาพรวม
   นับที่นี่แทนที่จะให้หน้าเว็บยิงคำขอเพิ่ม เพราะหน้าแรกยิงคำขอเดียวตามกติกาความเร็วข้อ 1
   scope ว่าง (ฝั่งบริษัทที่ไม่ได้สวมสิทธิ์ตัวแทน) = เห็นของทุกตัวแทน */
function _dashPendingCustomerRequests(scope) {
  return centralObjects('customer_requests').filter(function(r) {
    if (scope && String(r.tenant_id) !== String(scope)) return false;
    return String(r.status || 'pending') === 'pending';
  }).length;
}

/* ใบรับของที่รอแอดมินตรวจรับ (status='pending_review' — สต็อกยังไม่ขยับจนกว่าจะกดรับ ดู 43_external_sales_import.gs)
   คืน { receipts: จำนวนใบ, items: จำนวนรายการสินค้าที่จะรับ }
   ★ นับ "รายการสินค้า" เป็นตัวเลขหลักตามที่เจ้าของระบบสั่ง — จำนวนใบไม่ได้บอกว่างานเยอะแค่ไหน
     ใบเดียวอาจมี 40 รายการ สองใบอาจมี 3 รายการ
   ★★ ไม่มีใบรอตรวจรับ = ไม่อ่าน gr_items เลย — แดชบอร์ดถูกเรียกทุกครั้งที่เปิดแอป และตารางเอกสาร
     แคชไม่ได้ (กติกาข้อ 3) จึงต้องไม่จ่ายค่าอ่านชีตที่สองในกรณีปกติที่ไม่มีอะไรค้าง */
function _dashPendingGoodsReceipts(scope) {
  var ids = {}, receipts = 0;
  centralObjects('goods_receipts').forEach(function(g) {
    if (String(g.status) !== 'pending_review') return;
    if (String(g.tenant_id || '') !== String(scope || '')) return;
    ids[String(g.record_id)] = 1; receipts++;
  });
  if (!receipts) return { receipts: 0, items: 0 };
  var items = centralObjects('gr_items').filter(function(it) { return ids[String(it.gr_id)]; }).length;
  return { receipts: receipts, items: items };
}

function getAdminDashboard(session, payload) {
  var err = _requirePermission(session, 'sales_report', 'view'); if (err) return err;
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var effTenantId = _effectiveTenantId(session, payload || {});

  if (effTenantId) return _adminDashboardTenant(effTenantId, today);

  // ── owner_admin / super_admin: รวมทุกตัวแทนที่ active ──
  // อ่านจากยอดสรุปรายวัน (sales_daily) ชีตเดียว — เดิมเปิดไฟล์ของทุกตัวแทน ใช้เวลา 16–18 วิ (ดู 31_sales_rollup.gs)
  var tenants = centralObjects('tenants').filter(function(t) { return isFlagOn(t.is_active); });
  var daily = salesDailyMap(today);
  var totalBills = 0, totalRevenue = 0, totalInclVat = 0, perTenant = [];
  tenants.forEach(function(t) {
    // salesDailyMap คืน revenue เป็นยอดก่อนภาษีแล้ว (31_sales_rollup.gs) — ความหมายเดียวกับฝั่งตัวแทน
    var d = daily[String(t.tenant_id)] || { bills: 0, revenue: 0, revenueInclVat: 0 };
    totalBills += d.bills; totalRevenue += d.revenue; totalInclVat += (d.revenueInclVat || 0);
    perTenant.push({ tenantId: t.tenant_id, name: t.name, bills: d.bills, revenue: d.revenue,
      revenueInclVat: d.revenueInclVat || 0 });
  });

  return {
    success: true, scope: 'owner',
    tenantCount: tenants.length,
    bills: totalBills, revenue: totalRevenue, revenueInclVat: _round2(totalInclVat),
    productCount: centralObjects('products').filter(function(p) { return isNotOff(p.is_active); }).length,
    activePromoCount: centralObjects('discount_rules').filter(function(r) { return isFlagOn(r.is_active); }).length,
    pendingCustomerRequests: _dashPendingCustomerRequests(null),
    pendingGoodsReceipts: _dashPendingGoodsReceipts(''),
    perTenant: perTenant
  };
}

/* ★ ตัวเลข "วันนี้" ของแดชบอร์ดฝั่งตัวแทน — แยกออกมาเป็นฟังก์ชันของตัวเอง (22 ธ.ค. 2026) เพื่อให้ trigger สรุปหน้า Home
   (69_admin_home.gs `_ahBuild`) เรียกคิดไว้ล่วงหน้าได้ · ไม่ตรวจสิทธิ์ (ผู้เรียกตรวจแล้ว) ·
   ส่วนที่หนักคือเปิดไฟล์ตัวแทน + อ่าน sales_orders ทั้งแท็บ ~3 วินาที (วัดบน UAT) จึงไม่ควรคิดสดตอนเปิดแอป */
function _adminDashboardTenant(effTenantId, today) {
  // ฝั่งตัวแทนเปิดไฟล์ของตัวเองไฟล์เดียวอยู่แล้ว (ต้องใช้รายการบิลล่าสุดด้วย) จึงไม่ต้องพึ่ง rollup
  /* ★ ใช้ saleCountsInDaily() ตัวเดียวกับยอดสรุปรายวัน (34_sales_status.gs) — ฝั่งตัวแทนอ่านบิลตรง
     ส่วนฝั่งบริษัทอ่าน sales_daily สองทางนี้ต้องนิยาม "ยอดขาย" เหมือนกัน ไม่งั้นเลขไม่ตรงกันเอง
     (ของเดิมกรองแค่ cancelled → ใบที่ศูนย์ปฏิเสธยังโผล่ในยอดขายวันนี้) */
  var orders = tenantObjects(effTenantId, 'sales_orders')
    .filter(function(o) { return _dOnly(o.created_at) === today && saleCountsInDaily(o.status); });
  var pendingSO = orders.filter(function(o) { return o.status === 'pending_delivery'; });

  var staff = centralObjects('liff_users').filter(function(u) { return String(u.tenant_id) === String(effTenantId); });
  var custName = {};
  centralObjects('customers').forEach(function(c) { custName[String(c.record_id)] = c.name; });

  var recentOrders = orders
    .sort(function(a, b) { return safeDateStr(b.created_at).localeCompare(safeDateStr(a.created_at)); })
    .slice(0, 6)
    .map(function(o) { return {
      code: o.order_code, customer: custName[String(o.customer_id)] || 'ลูกค้าทั่วไป',
      total: parseFloat(o.total) || 0, time: safeDateStr(o.created_at).substring(11, 16),
      /* สถานะ + คนขาย (เจ้าของระบบขอ 17 ต.ค. 2026) — เห็นรายการล่าสุดแล้วต้องรู้ทันทีว่าใบอยู่ขั้นไหน
         และใครขาย โดยไม่ต้องเปิดหน้าบิลขาย · ชื่อคนขายใช้ `_saleByLabel` ตัวเดียวกับรายงาน
         (41_sales_reports.gs) จะได้ไม่มีชุดแปลงชื่อที่สอง */
      status: String(o.status || '').toLowerCase(),
      saleByName: _saleByLabel(o.sale_by)
    }; });

  return {
    success: true, scope: 'tenant',
    bills: orders.length,
    /* ★★★ `revenue` = **ยอดขายก่อน VAT** (กติกาเจ้าของระบบ 24 ต.ค. 2026 — พนักงานขายดูเป้า
       จากยอดไม่รวมภาษี) · ยอดที่ต้องไปเก็บเงินจริงคือ `revenueInclVat` ซึ่งเป็นเรื่องของ
       รายงานการเก็บเงิน/ภาษี · ตัวแปลงเดียวคือ orderExVat (18_pricing_engine.gs) ห้ามหาร 1.07 เอง */
    revenue: orders.reduce(function(s, o) { return s + orderExVat(o); }, 0),
    revenueInclVat: orders.reduce(function(s, o) { return s + (parseFloat(o.total) || 0); }, 0),
    activeStaff: staff.filter(function(u) { return String(u.status) === 'Yes'; }).length,
    pendingStaff: staff.filter(function(u) { return String(u.status) !== 'Yes'; }).length,
    pendingDeliveryCount: pendingSO.length,
    pendingDeliveryValue: pendingSO.reduce(function(s, o) { return s + orderExVat(o); }, 0),
    pendingCustomerRequests: _dashPendingCustomerRequests(effTenantId),
    pendingGoodsReceipts: _dashPendingGoodsReceipts(effTenantId),
    recentOrders: recentOrders
  };
}

/* ตัวเลข "คิวงานที่ต้องกด" — คิดสดเสมอแม้ตัวเลขที่เหลือมาจากสรุป: คนอนุมัติคำขอ/ตรวจรับของแล้วกลับมาหน้า Home
   ต้องเห็นคิวลดลงทันที ไม่ใช่ค้างของ 10 นาทีก่อน · ตารางสองตัวนี้ไม่อยู่ใน SHEET_CACHE_TABLES (เป็นตารางเอกสาร) แต่ไม่ต้องเปิดไฟล์ตัวแทน */
function _adminDashboardQueues(effTenantId) {
  return { pendingCustomerRequests: _dashPendingCustomerRequests(effTenantId), pendingGoodsReceipts: _dashPendingGoodsReceipts(effTenantId) };
}

function getRecentSales(user, payload) {
  var limit = parseInt(payload.limit) || 20;
  var customers = centralObjects('customers');
  var custName = {};
  customers.forEach(function(c) { custName[String(c.record_id)] = c.name; });

  /* ★ อ่านท้ายตารางพอให้ได้ของ "ฉัน" ครบ limit ใบ (ขยาย ×4 ถ้ายังไม่ครบ) — เดิมลากทั้งทะเบียนบิลมาทุกครั้งที่เปิดหน้าแรก
     แถวใหม่อยู่ท้ายตารางเสมอ จึงได้ชุดเดียวกับการเรียงทั้งตารางแล้วตัด limit · ถึงหัวตารางแล้วไม่ครบก็คือครบเท่าที่มี */
  var mineOf = function(rows) { return rows.filter(function(o) { return String(o.sale_by) === String(user.lineUserId); }); };
  var mine = mineOf(_tailUntil(user.tenantId, 'sales_orders', 300, function(rows) { return mineOf(rows).length >= limit; }))
    .sort(function(a, b) { return safeDateStr(b.created_at).localeCompare(safeDateStr(a.created_at)); })
    .slice(0, limit);
  var orders = mine.map(function(o) { return {
      code: o.order_code,
      customer: custName[String(o.customer_id)] || 'ลูกค้าทั่วไป',
      payment: o.payment_method,
      total: parseFloat(o.total) || 0,
      time: safeDateStr(o.created_at).substring(11, 16),
      // สถานะไปแสดงในรายการบิลล่าสุดบนมือถือ (เจ้าของระบบสั่ง 1 ต.ค. 2026) — ป้ายมาจาก 34_sales_status.gs ชุดเดียว
      status: _soStatusOf(o), statusLabel: SO_STATUS_LABELS[_soStatusOf(o)] || '',
      /* ★ ธง "ศูนย์แก้ไขแล้ว" ต้องมากับ "รายการ" ไม่ใช่เฉพาะตอนเปิดใบ (6 ต.ค. 2026)
         หน้ารายละเอียดมีแถบเตือนอยู่แล้ว แต่เซลส์ไม่มีเหตุให้เปิดใบที่เขาคิดว่ารู้แล้วว่ามีอะไร
         — ธงที่ต้องเปิดเข้าไปดูถึงจะเห็น ไม่ได้เตือนใครเลย เพราะเขาถือใบที่พิมพ์ไปแล้วอยู่ในมือ */
      centerEditedAt: safeDateStr(o.center_edited_at)
    }; });

  var out = { success: true, data: orders };
  /* ★ แนบรายละเอียดของใบใหม่สุดไปด้วย (16 ธ.ค. 2026 — เปิดบิลช้ามาก) หน้าจอเปิดใบจากข้อมูลนี้ได้ทันที ไม่ต้องยิงรอใหม่ทีละใบ
     ดึงรายการสินค้าของทุกใบด้วยการอ่านครั้งเดียว · แนบไม่สำเร็จห้ามล้มรายการ หน้าจอเปิดใบแบบเดิมได้ */
  var want = Math.min(parseInt(payload.details) || 0, 10);
  if (want && mine.length) {
    try {
      var top = mine.slice(0, want);
      var itemsByOrder = {};
      tenantRowsWhereIn(user.tenantId, 'order_items', 'order_id', top.map(function(o) { return o.record_id; })).forEach(function(it) {
        (itemsByOrder[String(it.order_id)] || (itemsByOrder[String(it.order_id)] = [])).push(it);
      });
      var lookup = _saleDetailLookup(user);
      out.details = {};
      top.forEach(function(o) { out.details[o.order_code] = _saleDetailDto(user, o, itemsByOrder[String(o.record_id)] || [], lookup); });
    } catch (e) { Logger.log('getRecentSales details: ' + e.message); }
  }
  return out;
}

// รายละเอียดบิลใบเดียว (ดูซ้ำ/พิมพ์ซ้ำจากแอปมือถือ) — payload: { orderCode }
// ★ กันดูบิลของคนอื่น: กรอง sale_by === user.lineUserId เหมือน getRecentSales ด้านบน — คนขับเห็นได้แค่บิลตัวเอง
// (ไม่ใช้ getSalesOrderAdmin ของ 19_sales_admin.gs เพราะตัวนั้นตรวจสิทธิ์แบบ session/token ของแอดมิน
// คนละระบบยืนยันตัวตนกับมือถือที่ใช้ lineUserId — ดูรายละเอียดครบเอกสารทางการ (ผู้ออกบิล ฯลฯ) ยังต้องเปิดแอดมิน)
function getSaleDetail(user, payload) {
  /* ★ หาใบเดียวด้วย order_code (tenantRowsWhere อ่านคอลัมน์เดียวก่อน) แทนลากทั้งทะเบียนบิล · รายการสินค้าอ่านครั้งเดียวด้วย order_id
     (เดิมอ่านตาราง order_items ทั้งก้อน "สองรอบ" ในคำขอเดียว) */
  var order = null;
  tenantRowsWhere(user.tenantId, 'sales_orders', 'order_code', String(payload.orderCode || '')).forEach(function(o) {
    if (String(o.sale_by) === String(user.lineUserId)) order = o;
  });
  if (!order) return { success: false, message: 'ไม่พบบิลนี้ หรือไม่ใช่บิลของท่าน' };
  var orderItemRows = tenantRowsWhere(user.tenantId, 'order_items', 'order_id', order.record_id);
  return _saleDetailDto(user, order, orderItemRows, _saleDetailLookup(user));
}

/* ของที่ใช้ร่วมกันทุกใบ (อ่านครั้งเดียว) กับการประกอบคำตอบหนึ่งใบ — getSaleDetail และ getRecentSales ต้องได้รูปเดียวกันเป๊ะ */
function _saleDetailLookup(user) {
  var products = {};
  centralObjects('products').forEach(function(p) { products[String(p.record_id)] = p; });
  var customers = {};
  centralObjects('customers').forEach(function(c) { customers[String(c.record_id)] = c; });
  /* หัวใบสั่งขายที่ส่ง/พิมพ์ให้ร้าน (ตัวแทน = หัวของตัวแทน · ขายตรง = บริษัท) — ดึงไม่ได้ห้ามล้มการเปิดดูบิล หน้าจอมีทางสำรอง */
  var issuer = null;
  try {
    var co = _docIssuer(null, user.tenantId);
    issuer = { name: co.name || '', taxId: String(co.taxId || ''), branchCode: String(co.branchCode || ''), address: co.address || '', phone: co.phone || '', logoUrl: co.logoUrl || '' };
  } catch (e) { Logger.log('getSaleDetail issuer: ' + e.message); }
  return { products: products, customers: customers, issuer: issuer };
}

function _saleDetailPlan(user, order, products) {
  if (!(parseInt(order.plan_rounds) > 0)) return [];
  try { return shipPlanView(user.tenantId, order, products); } catch (e) { Logger.log('saleDetail plan: ' + e.message); return []; }
}

function _saleDetailDto(user, order, orderItemRows, lookup) {
  var products = lookup.products, cust = lookup.customers[String(order.customer_id)];

  var vat = _orderVat(order);   // อ่านภาพนิ่งภาษีที่บันทึกไว้ตอนขาย ไม่คำนวณใหม่ (guide VAT ข้อ 4)
  var items = orderItemRows
    .map(function(it) { var p = products[String(it.product_id)]; var taxStatus = String(it.tax_status || '') || productTaxStatus(p);
      var lineTotal = parseFloat(it.line_total) || 0; return {
      productId: it.product_id, code: p ? String(p.product_code || '') : '', name: p ? p.name : '(สินค้าถูกลบ)',
      unitCode: it.unit_code, qty: parseFloat(it.qty) || 0, price: parseFloat(it.price) || 0,
      lineTotal: lineTotal, isFree: String(it.is_free) === '1',
      // ส่วนลดต่อบรรทัด (2026-09-30) — บิลเก่าก่อนมีคอลัมน์นี้อ่านเป็น '' → parseFloat ได้ NaN → || 0 ดักไว้
      unitDiscount: parseFloat(it.unit_discount) || 0, lineDiscount: parseFloat(it.line_discount) || 0,
      netTotal: lineTotal - (parseFloat(it.line_discount) || 0),
      // ★ (2) ราคาตั้งก่อนภาษี — บิลเก่าก่อนมีคอลัมน์นี้ list_price_ex_vat ว่าง → listBreakdown เป็น null (ซ่อนคอลัมน์เอง)
      listBreakdown: _lineListBreakdown(it.list_price_ex_vat, it.qty, lineTotal, taxStatus === TAX_VAT, vat.rate)
    }; });
  // ★ (2) ราคารวมหลังหักส่วนลดสินค้า (ก่อนโปร/ส่วนลดท้ายบิล) ไม่รวมภาษี — ส่วนลดท้ายบิลเป็นเศษที่เหลือ กันปัดเศษไม่ตรงกัน
  var preDiscountExVat = 0;
  orderItemRows
    .forEach(function(it) { var p = products[String(it.product_id)]; var taxStatus = String(it.tax_status || '') || productTaxStatus(p);
      var lt = parseFloat(it.line_total) || 0; preDiscountExVat += taxStatus === TAX_VAT ? lt / (1 + vat.rate) : lt; });
  preDiscountExVat = _round2(preDiscountExVat);
  return { success: true,
    issuer: lookup.issuer,
    order: {
      code: order.order_code, customer: cust ? customerFullName(cust) : 'ลูกค้าทั่วไป', customerPhone: cust ? cust.phone : '',
      customerCode: cust ? String(cust.customer_code || '') : '', customerTaxId: cust ? String(cust.tax_id || '') : '', customerBranch: cust ? String(cust.tax_branch_code || '') : '',
      /* สถานะ + สิทธิ์ของพนักงานกับใบนี้ (1 ต.ค. 2026) — ให้หน้าจอรู้ว่าจะโชว์ปุ่มยืนยัน/ยกเลิกไหม
         ตัดสินจากค่าคงที่ฝั่ง backend (34_sales_status.gs) ไม่ให้หน้าจอตั้งกติกาชุดที่สองขึ้นมาเอง */
      customerId: order.customer_id,   // ใช้ตอน "แก้ไขร่าง" เพื่อเลือกร้านเดิมกลับให้ในหน้าขาย
      requestedDeliveryDate: safeDateStr(order.requested_delivery_date).substring(0, 10),
      // ศูนย์แก้ไขรายการในใบนี้หลังรับงาน (editSalesOrderAdmin) — มือถือแจ้งพนักงานให้ตรวจกับลูกค้า
      centerEditedAt: safeDateStr(order.center_edited_at), centerEditedBy: order.center_edited_by || '',
      deliveryOrderNo: order.delivery_order_no || '',
      /* ★ ใบที่ของไม่พอ ศูนย์แยกส่งเป็นรอบ (48_delivery_rounds.gs) — พนักงานขายต้องรู้ด้วย
         ไม่งั้นเขาเห็นสถานะ "ถอยกลับ" จากกำลังจัดส่ง → อนุมัติ/เตรียมจัดส่ง แล้วโทรถามศูนย์ว่าเกิดอะไรขึ้น
         (อ่านจากคอลัมน์บนแถวบิลที่อ่านมาแล้ว ไม่มีการอ่านชีตเพิ่มสักครั้ง) */
      shipRoundNo: parseInt(order.ship_round_no) || 0, shipRoundsDone: parseInt(order.ship_rounds_done) || 0, shipRoundsTotal: parseInt(order.ship_rounds_total) || 0,
      /* ★ ที่อยู่ส่งของบิล + แผนแยกส่งที่เซลส์วางไว้ (65_ship_split.gs) — แผนอ่านตารางเพิ่มเฉพาะใบที่มีธง plan_rounds
         ใบปกติ (เกือบทั้งหมด) ไม่เสียค่าอ่านชีตเพิ่มเลย · อ่านแผนไม่ได้ห้ามล้มการเปิดดูบิล */
      shipTo: shipOfOrder(order), splitPlan: _saleDetailPlan(user, order, products),
      customerAddress: cust ? (cust.address || '') : '',   // พิมพ์ลงใบที่ให้ลูกค้าถือไว้
      statusLabel: SO_STATUS_LABELS[_soStatusOf(order)] || '',
      canConfirm: _soStatusOf(order) === SO_DRAFT,
      canCancel: String(order.fulfillment_type) !== 'immediate' && SO_MOBILE_CANCELLABLE.indexOf(_soStatusOf(order)) !== -1,
      subtotal: parseFloat(order.subtotal) || 0, discount: parseFloat(order.discount) || 0, total: parseFloat(order.total) || 0,
      applyVat: vat.applyVat && vat.vat > 0, vatRate: vat.rate, vatAmount: vat.vat,
      subtotalExVat: vat.exVat, exemptAmount: vat.exemptAmount, taxableExVat: vat.taxableExVat, vatMixed: vat.mixed,
      // ★ (2) ราคาก่อนภาษีเป็นตัวตั้งต้น — ยอดสรุปบิลฝั่งไม่รวม VAT ก่อนบวก VAT ทีเดียวตอนท้าย
      subtotalAfterProductDiscountExVat: preDiscountExVat, billDiscountExVat: _round2(preDiscountExVat - vat.exVat),
      // ★ ผ่าน _soStatusOf() เพื่อกันค่าแปลกปลอม/ว่างในบิลเก่า (คืนค่าที่รู้จักเสมอ)
      //   ชื่อเดิม `pending_delivery` ยังส่งไปตามจริง — หน้าจอรู้จักทั้งสองชื่อและแปลเป็นป้ายเดียวกันอยู่แล้ว
      paymentMethod: order.payment_method, fulfillmentType: order.fulfillment_type, status: _soStatusOf(order),
      createdAt: safeDateStr(order.created_at)
    },
    items: items
  };
}
