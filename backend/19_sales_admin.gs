/**
 * ===================== SALES (Admin App) =====================
 * ให้แอดมิน/แอดมินตัวแทนเปิดบิลขาย (Sales Order) เองได้โดยตรง — ไม่ต้องผ่านมือถือ
 * ใช้เครื่องยนต์คิดราคาชุดเดียวกับมือถือ (_priceSaleCart ใน 07_sales.gs) ผลจึงตรงกันเป๊ะ
 *
 * fulfillmentType:
 *  'office_delivery' (ค่าเริ่มต้น) → ไม่ตัดสต็อกรถ บันทึกเป็น SO รอสำนักงานจัดส่ง — ใช้กับเครดิต/ออเดอร์ที่ไม่ผูกกับรถคันไหน
 *  'immediate'        → ต้องระบุ soldByLineUserId (พนักงานขับรถ) ด้วย เพื่อตัดสต็อกรถของคนนั้นทันที — ใช้กับ PACK (ขายได้เฉพาะ Cash Van)
 */

// รายการบิลขายของตัวแทน (payload: { tenantId?, status?, customerId?, limit? })
function listSalesOrdersAdmin(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  /* ★ รหัสลูกค้าต้องมากับรายการบิลด้วย (เจ้าของระบบสั่ง 8 ต.ค. 2026) — ชื่อร้านซ้ำกันได้
     และคนทำงานจำร้านจากรหัสมากกว่าชื่อ (ใบราคา/ใบกำกับใช้รหัส) · อ่านจากชีตเดียวกันรอบเดียว
     ไม่ได้เพิ่มคำขอหรือรอบอ่านใหม่ */
  var custName = {}, custCode = {};
  centralObjects('customers').forEach(function(c) {
    custName[String(c.record_id)] = c.name;
    custCode[String(c.record_id)] = c.customer_code || '';
  });

  var rows = tenantObjects(tenantId, 'sales_orders');
  if (payload.status) rows = rows.filter(function(o) { return String(o.status) === String(payload.status); });
  if (payload.customerId) rows = rows.filter(function(o) { return String(o.customer_id) === String(payload.customerId); });

  var limit = parseInt(payload.limit) || 300;
  var data = rows
    .sort(function(a, b) { return safeDateStr(b.created_at).localeCompare(safeDateStr(a.created_at)); })
    .slice(0, limit)
    .map(function(o) { return {
      id: o.record_id, code: o.order_code, customerId: o.customer_id,
      customer: custName[String(o.customer_id)] || 'ลูกค้าทั่วไป',
      customerCode: custCode[String(o.customer_id)] || '',
      subtotal: parseFloat(o.subtotal) || 0, discount: parseFloat(o.discount) || 0, total: parseFloat(o.total) || 0,
      paymentMethod: o.payment_method, fulfillmentType: o.fulfillment_type, status: o.status,
      paymentStatus: orderPaymentStatus(o), paidAmount: parseFloat(o.paid_amount) || 0,
      deliveredAt: safeDateStr(o.delivered_at),
      // ★ แอดมินขอมา 6 ต.ค. 2026: ต้องรู้ว่าบิลมาจากพนักงานคนไหน · sale_by เก็บเป็น LINE user id
      // ซึ่งอ่านไม่ออก จึงแปลงเป็นชื่อด้วย _saleByLabel() ตัวเดียวกับที่รายงานการขายใช้ (41_sales_reports.gs)
      saleBy: o.sale_by, saleByName: _saleByLabel(o.sale_by),
      deliveryOrderNo: o.delivery_order_no || '',
      // ★ รอบจัดส่ง/ของค้างส่ง (14 ต.ค. 2026) — อ่านจากคอลัมน์บอกใบ้บนแถวบิล ไม่ได้เปิดตารางรอบ (48_delivery_rounds.gs)
      shipRoundNo: parseInt(o.ship_round_no) || 0, backorderLines: parseInt(o.backorder_lines) || 0,
      shipRoundsDone: parseInt(o.ship_rounds_done) || 0, shipRoundsTotal: parseInt(o.ship_rounds_total) || 0,
      /* ★ ส่งขั้นถัดไปมากับรายการด้วย เพื่อให้กระดานลากการ์ด (dragboard.js) รู้ว่าลากไปไหนได้บ้าง
         **โดยไม่ต้องก๊อป SO_TRANSITIONS ไปไว้ในหน้าเว็บ** — ตารางสถานะมีที่เดียวคือ 34_sales_status.gs
         ก๊อปไปแล้ววันหนึ่งสองฝั่งจะไม่ตรงกัน แล้วผู้ใช้จะลากได้แต่โดนปฏิเสธ หรือลากไม่ได้ทั้งที่ควรได้
         (รูปแบบเดียวกับที่หน้ารายละเอียดใช้อยู่แล้ว) */
      nextStatuses: soNextStatusesFor(o, null),   // บิลที่แยกครั้งส่ง: ลากเลื่อนสถานะที่กระดานไม่ได้ (เลื่อนที่ครั้งส่งนั้น)
      note: o.note || '', createdAt: safeDateStr(o.created_at)
    }; });
  return { success: true, data: data };
}

// รายละเอียดบิลขาย 1 ใบ (payload: { id, tenantId? })
function getSalesOrderAdmin(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  ensureTenantSheetsCurrent(tenantId);   // ไฟล์ที่สร้างก่อนมี tab ประวัติ/คอลัมน์สถานะการเงิน ต้องเติมก่อนอ่าน
  var order = null;
  order = tenantRowById(tenantId, 'sales_orders', payload.id);
  if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };

  var products = {};
  centralObjects('products').forEach(function(p) { products[String(p.record_id)] = p; });
  var customers = {};
  centralObjects('customers').forEach(function(c) { customers[String(c.record_id)] = c; });

  var orderVat = _orderVat(order);
  var rawItems = tenantRowsWhere(tenantId, 'order_items', 'order_id', order.record_id);
  var items = rawItems
    .map(function(it) { var p = products[String(it.product_id)]; var taxStatus = String(it.tax_status || '') || productTaxStatus(p);
      var lineTotal = parseFloat(it.line_total) || 0; return {
      itemId: it.record_id,
      productId: it.product_id, productCode: p ? p.product_code : '', productName: p ? p.name : '(สินค้าถูกลบ)',
      unitCode: it.unit_code, unitFactor: it.unit_factor, qty: parseFloat(it.qty) || 0, baseQty: parseFloat(it.base_qty) || 0,
      price: parseFloat(it.price) || 0, lineTotal: lineTotal, isFree: String(it.is_free) === '1',
      taxStatus: taxStatus,
      // ส่วนลดต่อบรรทัด (2026-09-30) — บิลเก่าก่อนมีคอลัมน์นี้อ่านเป็น '' → parseFloat ได้ NaN → || 0 ดักไว้
      unitDiscount: parseFloat(it.unit_discount) || 0, lineDiscount: parseFloat(it.line_discount) || 0,
      netTotal: lineTotal - (parseFloat(it.line_discount) || 0),
      // ★ (2) ราคาตั้งก่อนภาษี — บิลเก่าก่อนมีคอลัมน์นี้ list_price_ex_vat ว่าง → listBreakdown เป็น null (ซ่อนคอลัมน์เอง)
      listBreakdown: _lineListBreakdown(it.list_price_ex_vat, it.qty, lineTotal, taxStatus === TAX_VAT, orderVat.rate)
    }; });
  /* ★ 15 ต.ค. 2026 — ตัดการอ่าน `order_discounts` ออก (วัดแล้วการอ่านแท็บหนึ่งในไฟล์ตัวแทน ≈ 0.45 วิ)
     ไล่ดูทั้งหน้าเว็บแล้วไม่มีที่ไหนอ่าน `discounts` เลยสักจุด — ส่วนลดที่คนดูจริงคือยอดรวมในหัวบิล
     กับส่วนลดรายบรรทัดใน items ซึ่งมาจากภาพนิ่งที่บันทึกตอนขาย · อยากได้รายละเอียดกฎส่วนลดเมื่อไหร่
     ค่อยทำเป็นคำขอแยกตอนกดดู ไม่ใช่จ่ายค่าอ่านทุกครั้งที่เปิดบิล */
  // ★ (2) ราคารวมหลังหักส่วนลดสินค้า (ก่อนโปร/ส่วนลดท้ายบิล) ไม่รวมภาษี — ส่วนลดท้ายบิลเป็นเศษที่เหลือ กันปัดเศษไม่ตรงกัน
  var preDiscountExVat = 0;
  items.forEach(function(it) { preDiscountExVat += it.taxStatus === TAX_VAT ? it.lineTotal / (1 + orderVat.rate) : it.lineTotal; });
  preDiscountExVat = _round2(preDiscountExVat);
  var billDiscountExVat = _round2(preDiscountExVat - orderVat.exVat);

  /* ★ รอบจัดส่ง · ของค้างส่ง (14 ต.ค. 2026 — 48_delivery_rounds.gs)
     ★★ บิลที่ไม่เคยแยกรอบ (เกือบทุกใบ) `saleOrderHasRounds` เป็น false → ไม่อ่านตารางรอบเลย
       การเปิดดูบิลจึงไม่ช้าลงแม้แต่มิลลิวินาที · ของคงเหลือในคลังเป็นอีก action ที่หน้าเว็บยิงขนานกัน
       (getSaleDeliveryPlan) เพราะ warehouse_stock/stock_reservations แคชไม่ได้ */
  var shippedAnyRound = false;
  if (saleOrderHasRounds(order)) {
    // ★ ส่งบรรทัดที่อ่านมาแล้วเข้าไป — ไม่งั้นแท็บ order_items ถูกอ่านซ้ำรอบสองในคำขอเดียวกัน (~0.45 วิ)
    var dplan = saleDeliveryPlan(tenantId, order, rawItems);
    var dmap = {};
    dplan.lines.forEach(function(l) { dmap[String(l.itemId)] = l; });
    items.forEach(function(it) {
      var dl = dmap[String(it.itemId)];
      if (!dl) return;
      it.shippedQty = dl.shipped; it.roundQty = dl.round; it.outstandingQty = dl.outstanding;
    });
    shippedAnyRound = dplan.lines.some(function(l) { return l.shipped > 0.0001; });
  }

  var cust = customers[String(order.customer_id)];
  var status = String(order.status || '');
  return { success: true,
    order: {
      id: order.record_id, code: order.order_code, customerId: order.customer_id,
      customer: cust ? customerFullName(cust) : 'ลูกค้าทั่วไป', customerCode: cust ? (cust.customer_code || '') : '',
      customerPhone: cust ? cust.phone : '', customerAddress: cust ? cust.address : '',
      customerShipTo: cust ? (cust.ship_to_address || '') : '', customerTaxId: cust ? (cust.tax_id || '') : '',
      // ที่อยู่ส่งหลักของบิล (65_ship_split.gs) + จำนวนรอบที่เซลส์วางแผนแยกส่งไว้ — ว่าง = ส่งตามที่อยู่ลูกค้า/ไม่ได้วางแผน
      shipTo: shipOfOrder(order), planRounds: parseInt(order.plan_rounds) || 0,
      customerTaxBranch: cust ? (cust.tax_branch_code || '') : '',
      subtotal: parseFloat(order.subtotal) || 0, discount: parseFloat(order.discount) || 0, total: parseFloat(order.total) || 0,
      vatRate: orderVat.rate, subtotalExVat: orderVat.exVat, vatAmount: orderVat.vat,
      exemptAmount: orderVat.exemptAmount, taxableExVat: orderVat.taxableExVat, vatMixed: orderVat.mixed,
      applyVat: orderVat.applyVat && orderVat.vat > 0, vatType: orderVat.vatType,
      // ★ (2) ราคาก่อนภาษีเป็นตัวตั้งต้น — ยอดสรุปบิลฝั่งไม่รวม VAT ก่อนบวก VAT ทีเดียวตอนท้าย (ดู subtotalExVat/vatAmount ด้านบน)
      subtotalAfterProductDiscountExVat: preDiscountExVat, billDiscountExVat: billDiscountExVat,
      paymentMethod: order.payment_method, fulfillmentType: order.fulfillment_type, status: status,
      statusLabel: SO_STATUS_LABELS[status] || status,
      paymentStatus: orderPaymentStatus(order), paymentLabel: SO_PAYMENT_LABELS[orderPaymentStatus(order)] || '',
      paidAmount: parseFloat(order.paid_amount) || 0,
      deliveredAt: safeDateStr(order.delivered_at), paidAt: safeDateStr(order.paid_at),
      nextStatuses: soNextStatusesFor(order, dplan)
        .map(function(x) { return { code: x, label: SO_STATUS_LABELS[x] }; }),
      saleBy: order.sale_by, saleByName: _saleByLabel(order.sale_by),
      note: order.note || '', createdAt: safeDateStr(order.created_at),
      requestedDeliveryDate: safeDateStr(order.requested_delivery_date).substring(0, 10),
      centerEditedAt: safeDateStr(order.center_edited_at), centerEditedBy: order.center_edited_by || '',
      // เลขที่ใบส่งสินค้า — เอกสารคนละใบกับใบสั่งขาย ออกตอน "พร้อมจัดส่ง" (6 ต.ค. 2026)
      deliveryOrderNo: order.delivery_order_no || '', deliveryOrderAt: safeDateStr(order.delivery_order_at),
      pickingNo: order.picking_no || '', receiptNo: order.receipt_no || '',
      taxInvoiceNo: order.tax_invoice_no || '', taxInvoiceAt: safeDateStr(order.tax_invoice_at),
      /* ★ เลขใบแจ้งหนี้ (INV) มาจากตารางลูกหนี้กลาง ไม่ได้อยู่ในไฟล์ของตัวแทน — คนละเอกสารกับใบกำกับภาษี
         ใบแจ้งหนี้ = "เรียกเก็บเงิน" (ขายเชื่อเท่านั้น) · ใบกำกับภาษี = "หลักฐานภาษีตอนส่งมอบของ"
         แอดมินสับสนสองตัวนี้มาแล้ว เอกสารจึงต้องพิมพ์เลขให้ครบทั้งคู่ ไม่ใช่เลือกมาโชว์ตัวเดียว */
      /* ★ ใบแจ้งหนี้ลูกหนี้ถูกตั้งตอนเข้าสถานะ "พร้อมจัดส่ง" — ใบที่ยังไม่ถึงขั้นนั้นไม่มีทางมีเลข
         ข้ามการอ่านทั้งชีต ar_invoices ไปเลย ซึ่งเป็นกรณีของบิลใหม่ทุกใบ (ที่คนเปิดดูบ่อยที่สุด) */
      /* ★ 14 ต.ค. 2026 — บิลที่แยกรอบจัดส่งจะ "ถอยกลับ" มาขั้นรับงานหลังส่งรอบหนึ่งเสร็จ (48_delivery_rounds.gs)
         ทั้งที่ตั้งลูกหนี้/ออกใบกำกับภาษีไปแล้ว · ดูสถานะอย่างเดียวจึงไม่พอ เลขใบแจ้งหนี้จะหายจากหน้าจอ
         และปุ่มพิมพ์ใบแจ้งหนี้จะถูกกั้นทั้งที่ใบมีอยู่จริง → ใบที่มีเลขใบกำกับภาษีแล้ว แปลว่าเคยถึงขั้นนั้นแน่นอน */
      arInvoiceId: (_soReachedReady(order.status) || String(order.tax_invoice_no || '').trim())
        ? (function(){ var iv = _arInvoiceOf(tenantId, order.record_id); return iv ? String(iv.record_id) : ''; })() : '',
      arInvoiceNo: (_soReachedReady(order.status) || String(order.tax_invoice_no || '').trim())
        ? _arInvoiceNoOf(tenantId, order.record_id) : '',
      // แก้รายการได้เฉพาะขั้น "บันทึกรับงานแล้ว" และยังไม่มีการรับชำระ (ดู editSalesOrderAdmin ใน 34_sales_status.gs)
      /* รอบจัดส่ง: ว่าง/0 = ใบนี้ส่งรอบเดียวทั้งใบตามปกติ (หน้าเว็บไม่ต้องแสดงอะไรเพิ่ม) */
      shipRoundNo: parseInt(order.ship_round_no) || 0, backorderLines: parseInt(order.backorder_lines) || 0,
      shipRoundsDone: parseInt(order.ship_rounds_done) || 0, shipRoundsTotal: parseInt(order.ship_rounds_total) || 0,
      shippedAnyRound: shippedAnyRound,
      canSplitDelivery: status === SO_ACCEPTED && String(order.fulfillment_type) !== 'immediate' && hasPermission(session, 'sales', 'edit'),
      // ★ ส่งของไปแล้วบางส่วน = แก้รายการไม่ได้ (บรรทัดบิลถูกสร้างใหม่ทั้งชุด id จะไม่ตรงกับรอบที่ส่งไปแล้ว)
      canEditLines: status === SO_ACCEPTED && !(parseFloat(order.paid_amount) > 0) && !shippedAnyRound && hasPermission(session, 'sales', 'edit'),
      // เปลี่ยนร้านค้าได้เมื่อยังไม่มีเอกสารภาษี/ใบเสร็จ/เงิน/รอบจัดส่ง (ตัวกั้นจริงอยู่ที่ changeSalesOrderCustomer — ตัวนี้แค่ซ่อนปุ่ม)
      canChangeCustomer: !_custChangeBlockReason(order) && hasPermission(session, 'sales', 'edit')
    },
    issuer: _docIssuer(session, tenantId),
    /* ★ ประวัติสถานะย้ายไปอยู่กับ `getSaleDeliveryPlan` ซึ่งหน้าเว็บยิงขนานกันอยู่แล้ว (15 ต.ค. 2026)
       การ์ดประวัติอยู่ล่างสุดของหน้า ไม่ใช่ของที่ต้องเห็นทันที และการอ่านแท็บนั้นอยู่ในเส้นทางวิกฤตเดิม
       ★ ยังตอบกลับเป็น [] ไว้ ไม่ใช่ตัดคีย์ทิ้ง — หน้าเว็บรุ่นเก่าที่ยังค้างในเบราว์เซอร์ผู้ใช้จะได้ไม่พัง */
    statusLog: [],
    items: items
  };
}

/**
 * หัวเอกสาร = "ใครเป็นคนออกบิลนี้" — ตัวแทนออกในนามตัวแทน · บริษัทขายตรง (HOUSE) ออกในนามบริษัท
 * รวมมากับ getSalesOrderAdmin เลย เพื่อไม่ให้หน้าพิมพ์ต้องยิงคำขอเพิ่ม (ค่าคงที่ต่อคำขอ ~1.6 วิ)
 */
/* หาเลขใบแจ้งหนี้ลูกหนี้ของบิลขายใบนี้ (ถ้ามี) — ใบที่ถูกยกเลิกไม่นับ
   ★ อ่านจาก ar_invoices ของสมุดที่บิลสังกัดเท่านั้น (เทียบ tenant_id ด้วย) ไม่งั้นบิลคนละตัวแทน
     ที่บังเอิญ record_id ชนกันจะดึงเลขของอีกบริษัทมาพิมพ์ลงเอกสาร */
/* ★ อ่านทั้งชีต ar_invoices ทุกครั้งที่เปิดดูบิล — ตารางเอกสารจึงแคชไม่ได้ (ความถูกต้องสำคัญกว่า)
   ผู้เรียกต้องกันไว้เองว่าใบนี้ "มีโอกาสมีใบแจ้งหนี้แล้วหรือยัง" ก่อนเรียก ดู getSalesOrderAdmin */
function _arInvoiceOf(tenantId, salesOrderId) {
  var hit = null;
  centralObjects('ar_invoices').forEach(function(iv) {
    // ★ รับทั้ง 'void' และ 'voided' — สองคำนี้ปนกันอยู่ในระบบ (ดูหมายเหตุใน 49_credit_notes.gs)
    if (hit || String(iv.status) === 'void' || String(iv.status) === 'voided') return;
    if (String(iv.sales_order_id) !== String(salesOrderId)) return;
    if (String(iv.tenant_id || '') !== String(tenantId || '')) return;
    hit = iv;
  });
  return hit;
}
function _arInvoiceNoOf(tenantId, salesOrderId) {
  var iv = _arInvoiceOf(tenantId, salesOrderId);
  return iv ? String(iv.invoice_no || '') : '';
}

/* ใบนี้เคยไปถึงขั้น "พร้อมจัดส่ง" แล้วหรือยัง — ใช้ตัดสินว่าต้องไปหาเลขใบแจ้งหนี้หรือไม่
   ★ รวม cancelled ด้วย — ใบที่เคยตั้งหนี้แล้วค่อยยกเลิกมีเลขใบแจ้งหนี้จริง ต้องยังเห็นเลขนั้นอยู่ */
// ชื่อเดิมที่ไฟล์นี้ใช้อยู่ — นิยามจริงอยู่ที่ 34_sales_status.gs (soReachedReady)
function _soReachedReady(status) { return soReachedReady(status); }
function _docIssuer(session, tenantId) {
  var tenant = null;
  centralObjects('tenants').forEach(function(t) { if (String(t.tenant_id) === String(tenantId)) tenant = t; });
  var co = _companyDto(_companyRow());
  if (!tenant || isFlagOn(tenant.is_house)) {
    return { name: co.legalName || co.name, taxId: co.taxId, branchCode: co.branchCode, address: co.address,
      phone: co.phone, email: co.email, logoUrl: co.logoUrl,
      bankName: co.bankName, bankAccountNo: co.bankAccountNo, bankAccountName: co.bankAccountName };
  }
  return { name: tenant.name || '', taxId: tenant.tax_id || '', branchCode: tenant.branch_code || '',
    address: tenant.address || '', phone: tenant.phone || '', email: tenant.email || '', logoUrl: tenant.logo_url || '',
    bankName: tenant.bank_name || '', bankAccountNo: tenant.bank_account_no || '', bankAccountName: tenant.bank_account_name || '' };
}

// ทดลองคิดราคาก่อนกดบันทึกจริง — เครื่องยนต์เดียวกับ recordSaleAdmin เป๊ะ (payload เหมือน recordSaleAdmin แต่ไม่บันทึก)
function previewSaleAdmin(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  if (!payload.customerId) return { success: false, message: 'กรุณาระบุลูกค้า' };

  var cust = _customerInTenant(payload.customerId, tenantId);
  if (!cust) return { success: false, message: 'ไม่พบลูกค้านี้ในตัวแทนจำหน่ายที่เลือก' };

  var isVan = payload.fulfillmentType === 'immediate';
  var priced = _priceSaleCart(payload.customerId, payload.items || [], payload.paymentType, isVan);
  if (!priced.success) return priced;

  return { success: true,
    lines: priced.items.map(function(it) { return { productId: it.productId, unitCode: it.unitCode, qty: it.qty, unitPrice: it.price, lineTotal: it.lineTotal,
      tierLabel: it.tierLabel || '', unitDiscount: it.unitDiscount || 0, lineDiscount: it.lineDiscount || 0, netTotal: it.netTotal != null ? it.netTotal : it.lineTotal,
      listBreakdown: it.listBreakdown || null }; }),
    freeGoods: priced.calc.freeGoods, subtotal: priced.calc.subtotal, discount: priced.calc.discount, total: priced.calc.total,
    // ให้คนเปิดบิลเห็นภาษีก่อนกดบันทึก — ตัวเลขชุดเดียวกับที่จะถูกบันทึกลงบิลจริง
    vatRate: priced.calc.vat.rate, subtotalExVat: priced.calc.vat.exVat, vatAmount: priced.calc.vat.vat,
    exemptAmount: priced.calc.vat.exemptAmount, taxableExVat: priced.calc.vat.taxableExVat, vatMixed: priced.calc.vat.mixed,
    applyVat: priced.calc.vat.applyVat, vatType: priced.calc.vat.vatType,
    // ★ (2) ราคาก่อนภาษีเป็นตัวตั้งต้น — ยอดสรุปบิลฝั่งไม่รวม VAT ก่อนบวก VAT ทีเดียวตอนท้าย
    subtotalAfterProductDiscountExVat: priced.calc.vat.subtotalAfterProductDiscountExVat, billDiscountExVat: priced.calc.vat.billDiscountExVat,
    priceListName: priced.priceListUsed ? priced.priceListUsed.name : null
  };
}

function _customerInTenant(customerId, tenantId) {
  var found = null;
  centralObjects('customers').forEach(function(c) { if (String(c.record_id) === String(customerId) && String(c.tenant_id) === String(tenantId)) found = c; });
  return found;
}

// เปิดบิลขายจากแอดมินโดยตรง
// payload: { tenantId?, customerId, items:[{productId,unitCode,qty}], paymentType, fulfillmentType('office_delivery'|'immediate'),
//            soldByLineUserId? (จำเป็นถ้า fulfillmentType='immediate' — พนักงานที่จะถูกตัดสต็อกรถ), freeGoods?, note? }
function recordSaleAdmin(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  if (!payload.customerId) return { success: false, message: 'กรุณาระบุลูกค้า' };
  var custRow = _customerInTenant(payload.customerId, tenantId);
  if (!custRow) return { success: false, message: 'ไม่พบลูกค้านี้ในตัวแทนจำหน่ายที่เลือก' };
  var custGate = customerSaleGate(custRow, payload.paymentType);   // ปิดการใช้งาน / ระงับเครดิต (ดู 33_customers.gs)
  if (custGate) return custGate;

  ensureTenantSheetsCurrent(tenantId);   // ไฟล์ตัวแทนที่สร้างก่อนมีคอลัมน์สถานะการเงิน/ประวัติ ต้องเติมให้ก่อนเขียน
  var fulfillmentType = payload.fulfillmentType === 'immediate' ? 'immediate' : 'office_delivery';
  var soldByLineUserId = String(payload.soldByLineUserId || '').trim();
  if (fulfillmentType === 'immediate') {
    if (!soldByLineUserId) return { success: false, message: 'ตัดสต็อกทันทีต้องเลือกพนักงานขับรถที่จะตัดสต็อกให้ด้วย' };
    var staffOk = false;
    centralObjects('liff_users').forEach(function(u) { if (String(u.line_user_id) === soldByLineUserId && String(u.tenant_id) === String(tenantId)) staffOk = true; });
    if (!staffOk) return { success: false, message: 'ไม่พบพนักงานคนนี้ในตัวแทนจำหน่ายที่เลือก' };
  }

  var priced = _priceSaleCart(payload.customerId, payload.items || [], payload.paymentType, fulfillmentType === 'immediate');
  if (!priced.success) return priced;
  var items = priced.items, calc = priced.calc, priceListUsed = priced.priceListUsed;

  // ที่อยู่ส่งของ + แผนแยกส่ง (65_ship_split.gs) — ตรวจก่อนเขียนอะไร · ขายจากรถแยกส่งไม่ได้ จึงทิ้งแผน
  var shipPrep = shipPrepare(tenantId, payload.customerId, items, payload);
  if (!shipPrep.success) return shipPrep;
  if (fulfillmentType === 'immediate') shipPrep.plan = [];

  /* ด่านวงเงินเครดิต — ด่านเดียวกับฝั่งมือถือ (creditSaleGate ใน 56_customer_credit.gs)
     ★ ฝั่งแอดมินก็ต้องผ่านด่านนี้ ไม่งั้นพนักงานถูกกั้นแต่ศูนย์เปิดให้แทนได้โดยไม่มีใครรู้ว่าทำไม
       ถ้าต้องการขายเกินวงเงินจริงๆ ให้ไปปรับวงเงินที่ทะเบียนลูกค้า ซึ่งมีคนรับผิดชอบและมี audit */
  var creditWarning = '';
  var cgate = creditSaleGate(tenantId, custRow, payload.paymentType, calc.total, {});
  if (cgate && cgate.success === false) return cgate;
  if (cgate && cgate.warning) creditWarning = cgate.warning;

  var requestedFreeOff = {};
  (payload.freeGoods || []).forEach(function(f) { if (f.applied === false) requestedFreeOff[String(f.ruleId) + '_' + String(f.productId)] = true; });
  var freeGoods = calc.freeGoods.filter(function(f) { return !requestedFreeOff[String(f.ruleId) + '_' + String(f.productId)]; });

  var need = {};
  items.forEach(function(it) { need[it.productId] = (need[it.productId] || 0) + it.baseQty; });
  // หน่วยฐานเสมอ (ดูเหตุผลใน 07_sales.gs) — ของแถมเป็น "ลัง" แล้วตัดเป็นชิ้นคือตัดน้อยไปเป็นร้อยเท่า
  freeGoods.forEach(function(f) { need[String(f.productId)] = (need[String(f.productId)] || 0) + (Number(f.baseQty) || Number(f.qty) || 0); });

  var stockCheck = { success: true };
  if (fulfillmentType === 'immediate') {
    var myStock = {};
    tenantObjects(tenantId, 'van_stock').filter(function(s) { return String(s.line_user_id) === soldByLineUserId; })
      .forEach(function(s) { myStock[String(s.product_id)] = parseInt(s.qty) || 0; });

    var pids = Object.keys(need);
    for (var ci = 0; ci < pids.length; ci++) {
      var have = myStock[pids[ci]] || 0;
      if (have < need[pids[ci]]) return { success: false, message: 'สต็อกรถของพนักงานคนนี้ไม่พอ (สินค้า ' + pids[ci] + ' มี ' + have + ')' };
    }
  } else {
    // office_delivery: ตัดสต็อกจริงตอนเข้า "กำลังจัดส่ง" (34_sales_status.gs) แต่ต้องกันของไว้ตั้งแต่ตอนนี้ (ยอดจอง — guide ข้อ 1.3)
    // ไม่งั้นอีกบิลหนึ่งยืนยันของชิ้นเดียวกันได้พร้อมกัน แล้วไปเจอตอนจะตัดว่าของไม่พอ (สัญญากับลูกค้าไปแล้วทั้งสองราย)
    // ★ ของไม่พอ = แค่ warning ไม่บล็อกการบันทึก (ต่างจากขายจากรถด้านบน) ดูคอมเมนต์ที่ checkOfficeDeliveryStock (34_sales_status.gs)
    stockCheck = checkOfficeDeliveryStock(tenantId, need);
  }

  var orderCode = getNextDocNumber(tenantId, 'SO');
  var orderId = tenantNextId(tenantId, 'sales_orders');
  var createdAt = nowStr();
  // เหตุผลเดียวกับ recordSale (07_sales.gs): ขายสดจบตั้งแต่กดบันทึก จึงออกใบเสร็จ+ใบกำกับภาษีตรงนี้
  var saleDocs = fulfillmentType === 'immediate'
    ? issueSaleDocNos(tenantId, null, ['receipt', 'tax']).fields : {};
  var saleBy = soldByLineUserId || ('admin:' + session.username);
  var noteParts = [];
  if (priceListUsed) noteParts.push('ชุดราคา: ' + priceListUsed.name);
  noteParts.push('เปิดจากแอดมินโดย ' + (session.displayName || session.username));
  if (payload.note) noteParts.push(String(payload.note));

  var vatSplit = calc.vat;   // เหตุผลเดียวกับ recordSale (07_sales.gs)
  shipCommitAll(shipPrep, session.displayName || session.username);
  var shipCols = shipOrderFields(shipPrep);
  tenantAppend(tenantId, 'sales_orders', {
    ship_to_id: shipCols.ship_to_id, ship_to_name: shipCols.ship_to_name, ship_to_address: shipCols.ship_to_address,
    ship_to_contact: shipCols.ship_to_contact, ship_to_phone: shipCols.ship_to_phone, plan_rounds: shipCols.plan_rounds,
    record_id: orderId, order_code: orderCode, customer_id: payload.customerId,
    subtotal: calc.subtotal, discount: calc.discount, total: calc.total,
    apply_vat: vatSplit.applyVat ? 'TRUE' : 'FALSE', vat_type: vatSplit.vatType,
    vat_rate: vatSplit.rate, subtotal_ex_vat: vatSplit.exVat, vat_amount: vatSplit.vat, exempt_amount: vatSplit.exemptAmount,
    payment_method: payload.paymentType || 'cash', fulfillment_type: fulfillmentType,
    status: fulfillmentType === 'immediate' ? 'completed' : 'pending_delivery',
    payment_status: initialPaymentStatus(payload.paymentType, fulfillmentType),
    paid_amount: initialPaymentStatus(payload.paymentType, fulfillmentType) === 'paid' ? calc.total : 0,
    delivered_at: fulfillmentType === 'immediate' ? createdAt : '', paid_at: '',
    receipt_no: saleDocs.receipt_no || '', receipt_at: saleDocs.receipt_at || '',
    tax_invoice_no: saleDocs.tax_invoice_no || '', tax_invoice_at: saleDocs.tax_invoice_at || '',
    sale_by: saleBy, lat: '', lng: '', map: '', note: noteParts.join(' · '), created_at: createdAt
  });
  logOrderStatus(tenantId, orderId, '', fulfillmentType === 'immediate' ? 'completed' : 'pending_delivery',
    '', initialPaymentStatus(payload.paymentType, fulfillmentType), 'เปิดบิลจากแอดมิน',
    session.displayName || session.username, _adminRoleLabel(session));

  // ★ ส่งยอดก่อนภาษีไปด้วย — แดชบอร์ดแสดง "ยอดขาย" เป็นยอดก่อน VAT (31_sales_rollup.gs)
  bumpSalesDaily(tenantId, createdAt.substring(0, 10), 1, calc.total, vatSplit.exVat);

  /* ★ ขายสดลงบัญชีตรงนี้ เพราะใบกำกับภาษีเพิ่งออกไปพร้อมบิล (52_cash_sales_gl.gs)
     บิลพวกนี้ไม่เคยเดินผ่าน "พร้อมจัดส่ง" ซึ่งเป็นจุดลงบัญชีของฝั่งสำนักงาน
     ★★ ลงไม่สำเร็จห้ามล้มการบันทึกบิล — ของส่งให้ลูกค้าไปแล้วและเงินรับมาแล้ว
        ตัวฟังก์ชันจับ error เองและคืนเหตุผลมา (ดูได้ที่ใบสำคัญที่ไม่มี) */
  if (fulfillmentType === 'immediate') {
    postCashSaleGl(tenantId, tenantRowById(tenantId, 'sales_orders', orderId), session.adminUserId);
  }
  touchCustomerLastSale(payload.customerId, createdAt);                  // วันที่ซื้อล่าสุด (ไว้หาร้านที่หายไปนาน)

  items.forEach(function(it) {
    tenantAppend(tenantId, 'order_items', {
      record_id: tenantNextId(tenantId, 'order_items'), order_id: orderId, product_id: it.productId,
      unit_code: it.unitCode, unit_factor: it.unitFactor, qty: it.qty, base_qty: it.baseQty,
      price: it.price, line_total: it.lineTotal, unit_discount: it.unitDiscount || 0, line_discount: it.lineDiscount || 0,
      list_price_ex_vat: it.listPriceExVat != null ? it.listPriceExVat : '',
      is_free: 0, tax_status: calc.vat.taxOf(it.productId)
    });
  });
  freeGoods.forEach(function(f) {
    var fBase = Number(f.baseQty) || Number(f.qty) || 0, fQty = Number(f.qty) || 0;
    tenantAppend(tenantId, 'order_items', {
      record_id: tenantNextId(tenantId, 'order_items'), order_id: orderId, product_id: f.productId,
      unit_code: f.unitCode || UNIT_PC, unit_factor: fQty ? (fBase / fQty) : 1, qty: fQty, base_qty: fBase,
      price: 0, line_total: 0, is_free: 1
    });
  });
  if (shipPrep.plan.length) shipWritePlan(tenantId, orderId, shipPrep.plan, session.displayName || session.username, false);   // บิลใหม่ ไม่มีของเดิมให้ลบ
  calc.appliedRules.forEach(function(r) {
    tenantAppend(tenantId, 'order_discounts', { record_id: tenantNextId(tenantId, 'order_discounts'), order_id: orderId, rule_id: r.ruleId, rule_name: r.ruleName, type: r.type, value: r.value, free_product_id: '', free_qty: '' });
  });

  if (fulfillmentType === 'immediate') {
    _cutVanStock(tenantId, soldByLineUserId, need, orderId, 'sale');
    cacheClearUser(soldByLineUserId);
  } else {
    reserveStockForSale(tenantId, stockCheck.warehouseId, need, orderId);
  }

  // ล็อก product_code ของสินค้าที่เพิ่งขายจริง (เหมือน recordSale มือถือ)
  var productMap = {};
  centralObjects('products').forEach(function(p) { productMap[String(p.record_id)] = p; });
  var soldProductIds = {};
  items.forEach(function(it) { soldProductIds[it.productId] = true; });
  freeGoods.forEach(function(f) { soldProductIds[String(f.productId)] = true; });
  Object.keys(soldProductIds).forEach(function(pid) {
    var p = productMap[pid];
    if (p && !isFlagOn(p.has_transactions)) centralUpdate('products', pid, { has_transactions: 'TRUE' });
  });

  return { success: true, orderId: orderId, orderCode: orderCode, total: calc.total, discount: calc.discount, fulfillmentType: fulfillmentType,
    stockWarning: stockCheck.warning || '', creditWarning: creditWarning };
}

// ยกเลิกบิลขาย — คืนของเข้าที่เดิมให้อัตโนมัติถ้าบิลนี้เลยจุดตัดสต็อกไปแล้ว (สต็อกรถ หรือ คลังกลาง)
// payload: { id, tenantId?, note? }
// อยู่ใต้ _withDocLock เพราะเขียนทั้งสต็อกคลังและยอดสรุปรายวัน — ต้องไม่ชนกับคำขออื่นที่กำลังขยับสต็อกอยู่
function cancelSalesOrderAdmin(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);
  return _withDocLock(function() { return _cancelSalesOrderCore(session, payload, tenantId); });
}

function _cancelSalesOrderCore(session, payload, tenantId) {
  var order = null;
  order = tenantRowById(tenantId, 'sales_orders', payload.id);
  if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
  if (order.status === 'cancelled') return { success: false, message: 'บิลนี้ถูกยกเลิกไปแล้ว' };

  /* ★★ ออกใบแจ้งหนี้/ใบกำกับภาษีให้ลูกค้าไปแล้ว = ยกเลิกบิลไม่ได้ ต้องออกใบลดหนี้แทน
     (เจ้าของระบบสั่ง 22 ต.ค. 2026 — "ให้ไปทำในระบบใบลดหนี้เท่านั้น")
     เหตุผล: ใบกำกับภาษีที่ออกไปแล้วอยู่ในมือลูกค้าและอยู่ใน ภ.พ.30 ของงวดนั้นแล้ว การกดยกเลิกฝั่งเรา
     ไม่ได้ดึงเอกสารนั้นกลับมา · **ของเดิมยกเลิกได้โดยไม่มีอะไรเตือน** แล้วใบแจ้งหนี้ค้างเปิดอยู่ในระบบลูกหนี้
     (รายงานยังทวงเงินลูกค้า ภาษีขายยังอยู่ในสมุด) โดยไม่มีอะไรฟ้องเลย
     ★ ขายสดจากรถไม่เข้าด่านนี้ เพราะไม่มีใบแจ้งหนี้ลูกหนี้ให้ลดหนี้ — กั้นแล้วจะกลายเป็นทางตัน
       (ออกใบกำกับให้ตั้งแต่กดบันทึก) จึงปล่อยให้ยกเลิกได้ แต่เตือนให้เก็บต้นฉบับใบกำกับคืน ดูท้ายฟังก์ชัน */
  var openInv = _arInvoiceOf(tenantId, order.record_id);
  if (openInv) {
    return { success: false, needCreditNote: true,
      invoiceId: String(openInv.record_id), invoiceNo: String(openInv.invoice_no || ''),
      // ★ สั้นๆ พอ — ข้อความเด้งตอนกดเท่านั้น ส่วนวิธีทำอยู่ในคู่มือ "ยกเลิกบิลขาย" ที่ปุ่มข้างกัน
      message: 'ออกใบแจ้งหนี้ ' + openInv.invoice_no + ' แล้ว — ยกเลิกไม่ได้ ต้องออกใบลดหนี้แทน' };
  }

  // คืนของเข้าที่เดิม ถ้าบิลนี้เลยจุดตัดสต็อกไปแล้ว — saleStockTaken() คือนิยามเดียวกับที่ใช้ตอนตัดของ
  // ย้ายจุดตัดเมื่อไหร่ ตรงนี้ขยับตามเองทันที (guide ข้อ 1.4 · ดู 34_sales_status.gs)
  // ไม่คืน = ของหายจากระบบถาวรทั้งที่ยังวางอยู่ และไม่มีอะไรเตือนเลย เพราะยอดขายกับยอดสต็อกลดพร้อมกันดูสมเหตุสมผล
  if (String(order.fulfillment_type) !== 'immediate' && saleOrderHasRounds(order)) {
    /* ★ บิลที่แยกครั้งส่ง (18 ธ.ค. 2026): ของถูกตัดออกจากคลังตามแต่ละครั้ง — คืนเฉพาะครั้งที่ "ตัดแล้วแต่ยังไม่ถึงลูกค้า" (ready/delivering)
       คืนทีละครั้งด้วยเลขครั้งเดิม ต้นทุนขายของแต่ละครั้งจึงกลับรายการตรงกับที่เคยลง · ครั้งที่ส่งสำเร็จแล้วอยู่กับลูกค้า ไม่คืน (มีคำเตือนด้านล่าง) */
    var cutPlan = saleDeliveryPlan(tenantId, order);
    var cutRounds = cutPlan.rounds.filter(function(r) { return DR_CUT.indexOf(String(r.status)) !== -1; });
    for (var ci = 0; ci < cutRounds.length; ci++) {
      var cr = cutRounds[ci];
      var backR = applySaleWarehouseStock(tenantId, order, 1, 'ยกเลิกบิล ' + order.order_code + ' ครั้งที่ ' + cr.round_no, session.adminUserId,
        { need: saleRoundBaseByProduct(cutPlan, cr.record_id), roundNo: parseInt(cr.round_no) || 1 });
      if (!backR.success) return backR;
    }
    releaseStockReservation(tenantId, order.record_id);
  } else if (saleStockTaken(order)) {
    if (String(order.fulfillment_type) === 'immediate') {
      // ขายจากรถ: คืนเข้าสต็อกรถของคนที่ขาย (บิลที่แอดมินเปิดเองแบบไม่ผูกกับรถคันไหน ไม่มีอะไรให้คืน)
      if (order.sale_by && String(order.sale_by).indexOf('admin:') !== 0) {
        var need = {};
        tenantObjects(tenantId, 'order_items').filter(function(it) { return String(it.order_id) === String(order.record_id); })
          .forEach(function(it) { need[String(it.product_id)] = (need[String(it.product_id)] || 0) - (parseFloat(it.base_qty) || 0); });
        // ★ บิลแคมเปญ BLITZ ตัดจากสต็อกทีม (stock_holder) — คืนเข้าที่เดิมที่ตัดไป ไม่ใช่สต็อกรถของคนขาย
        if (Object.keys(need).length) { _cutVanStock(tenantId, order.stock_holder || order.sale_by, need, order.record_id, 'cancel'); cacheClearUser(order.sale_by); }
        /* ★ ของกลับขึ้นรถแล้ว ต้นทุนที่เคยลงต้องกลับรายการด้วย ไม่งั้นต้นทุนขายค้างอยู่ในสมุด
           ทั้งที่บิลถูกยกเลิก (หลักเดียวกับขายจากคลัง — reverseSaleCogs) */
        reverseVanSaleCogs(tenantId, order, session.adminUserId, 'ยกเลิกบิล');
      }
    } else {
      // สำนักงานจัดส่ง: ของถูกตัดจากคลังกลางตอนเข้าสถานะ "กำลังจัดส่ง" — คืนกลับเข้าคลังเดิม
      var back = applySaleWarehouseStock(tenantId, order, 1, 'ยกเลิกบิล ' + order.order_code, session.adminUserId);
      if (!back.success) return back;
    }
  } else {
    // ยังไม่ถึงจุดตัด (office_delivery ที่ยัง pending_delivery) — ของยังอยู่ในคลังเดิมเป๊ะ แค่ปลดจองก็พอ (guide ข้อ 1.4)
    // saleStockTaken() คืน true เสมอสำหรับ immediate จึงมาถึง else นี้ได้เฉพาะ office_delivery เท่านั้น
    releaseStockReservation(tenantId, order.record_id);
  }

  /* ★ บิลที่ส่งของไปแล้วบางส่วน (แยกรอบจัดส่ง — 48_delivery_rounds.gs) ยกเลิกได้ แต่ต้องบอกให้ชัด
     ของที่ส่งไปแล้วไม่ถูกคืนเข้าคลัง (มันอยู่กับลูกค้าแล้วจริงๆ) แต่ยอดขายถูกหักคืนทั้งใบ
     → ต้องมีคนตามเก็บของคืนหรือออกใบลดหนี้ ไม่ใช่เรื่องที่ระบบตัดสินใจแทนได้ */
  /* ★ ขายสดที่ลงบัญชีไปแล้ว ต้องกลับรายการด้วย ไม่งั้นรายได้กับภาษีขายค้างอยู่ในสมุด
     ทั้งที่บิลถูกยกเลิกไปแล้ว — แล้วจะไปโผล่ในรายงานภาษีของเดือนนั้นโดยไม่มีบิลรองรับ
     (บิลเครดิตไม่ต้องทำตรงนี้ ใบแจ้งหนี้ลูกหนี้มีเส้นทางยกเลิกของตัวเองอยู่แล้ว) */
  var cashRev = reverseCashSaleGl(tenantId, order, session.adminUserId, 'ยกเลิกบิล');

  var shippedWarn = '';
  /* ★ มาถึงตรงนี้ได้แปลว่า "ไม่มีใบแจ้งหนี้ลูกหนี้" (ด่านข้างบนกั้นไปแล้ว) แต่ยังอาจมีใบกำกับภาษีอยู่:
     ขายสดจากรถออกให้ตั้งแต่กดบันทึก และบิลเงินสดฝั่งสำนักงานออกตอนเข้าขั้น "พร้อมจัดส่ง"
     ยกเลิกได้เพราะไม่มีใบแจ้งหนี้ให้ลดหนี้ แต่เอกสารอยู่ในมือลูกค้าแล้ว ต้องเก็บคืนตามแนวปฏิบัติทางบัญชี */
  if (String(order.tax_invoice_no || '').trim()) {
    shippedWarn = 'บิลนี้ออกใบกำกับภาษี ' + order.tax_invoice_no + ' ให้ลูกค้าไปแล้ว — ' +
      'ต้องเก็บต้นฉบับคืนมาเขียน "ยกเลิก" คาดไว้กับสำเนา ถ้าเก็บคืนไม่ได้ให้แจ้งฝ่ายบัญชี';
  }
  if (saleOrderHasRounds(order)) {
    var cp = saleDeliveryPlan(tenantId, order);
    var shippedLines = cp.lines.filter(function(l) { return l.shipped > 0.0001; });
    if (shippedLines.length) {
      shippedWarn = (shippedWarn ? shippedWarn + ' · ' : '') + 'ใบนี้ส่งของไปแล้ว ' + shippedLines.length + ' รายการ — ของที่ส่งไปแล้วไม่ถูกคืนเข้าคลัง ' +
        'แต่ยอดขายถูกหักคืนทั้งใบ กรุณาตามเก็บของคืนหรือออกใบลดหนี้ให้ลูกค้า';
    }
  }

  var sh = tenantSheet(tenantId, 'sales_orders');
  var data = sh.getDataRange().getValues();
  var hdr = data[0], idCol = hdr.indexOf('record_id'), statusCol = hdr.indexOf('status');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][idCol]) === String(order.record_id)) { sh.getRange(i + 1, statusCol + 1).setValue('cancelled'); break; }
  }
  // หักออกจากยอดสรุปรายวันทั้งสองยอด — ยอดก่อนภาษีอ่านจากภาพนิ่งที่บิลเก็บไว้
  bumpSalesDaily(tenantId, _dOnly(order.created_at), -1, -(parseFloat(order.total) || 0), -orderExVat(order));
  logOrderStatus(tenantId, order.record_id, String(order.status || ''), 'cancelled', orderPaymentStatus(order), orderPaymentStatus(order),
    String(payload.note || 'ยกเลิกบิล') + (shippedWarn ? ' · ' + shippedWarn : ''),
    session.displayName || session.username, _adminRoleLabel(session));
  return { success: true, warning: shippedWarn || undefined };
}
