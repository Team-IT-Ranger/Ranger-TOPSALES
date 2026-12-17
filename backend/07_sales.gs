/**
 * ===================== SALES (Mobile App — Cash Van) =====================
 * payload: {
 *   customerId, items:[{productId,qty,unitCode}], freeGoods:[{ruleId,productId,qty,applied}],
 *   paymentType, fulfillmentType('immediate'|'office_delivery', default immediate),
 *   latitude, longitude, googleMap
 * }
 *
 * ราคา/หน่วย/ส่วนลด/ของแถม คำนวณซ้ำเสมอฝั่งเซิร์ฟเวอร์จากข้อมูล master (products/product_units) —
 * ไม่เชื่อ price จาก client เด็ดขาด (client ส่งแค่ productId/qty/unitCode) กัน request ปลอมราคา
 *
 * หน่วยขาย: unitCode ว่าง/ตรงกับหน่วยฐาน → factor=1, ไม่งั้น lookup จาก product_units (เช่น "CT"=ลัง factor 12)
 * qty ที่เก็บใน order_items คือ "หน่วยที่ขายจริง" (ตรงกับที่ขึ้นบิล) — base_qty คือแปลงเป็นหน่วยฐานแล้ว
 * ใช้ตัดสต็อก/เช็คเงื่อนไขโปรโมชั่นเท่านั้น (แนวทางเดียวกับไฟล์ export ของ SmartVan BackOffice ที่เจอ
 * มี UnitCode+UnitFactor แยกจาก Qty)
 *
 * fulfillmentType='immediate'      → ตัดสต็อกบนรถทันที (คนขายมีของบนรถ ขายจบในที่)
 * fulfillmentType='office_delivery'→ ไม่ตัดสต็อกรถ บันทึกเป็น SO รอสำนักงานจัดส่ง (status='pending_delivery')
 */
// แปลงผลดิบจาก computeFreeGoods() (39_free_goods.gs — setId/tierGroup/reason) เป็นรูปที่ทั้ง client และ
// recordSale ใช้ตัดสินใจร่วมกัน: ruleId ผูกโปร+ขั้นที่ชนะไว้ตัวเดียว (ใช้จับคู่ตอน client ส่ง opt-out
// payload.freeGoods[].applied=false กลับมา ดู recordSale) — ★ ใช้ทั้งที่นี่และ quoteSale ต้องเรียกตัวเดียวกัน
// เสมอ ไม่งั้น ruleId ที่ quoteSale โชว์ให้ผู้ใช้เห็นจะไม่ตรงกับที่ recordSale คาดหวังตอนจะ opt-out จริง
function _shapeFreeGoods(raw) {
  return (raw || []).map(function(f) {
    return { ruleId: 'FG' + f.setId + '-' + f.tierGroup, ruleName: f.setName + ' — ' + f.reason,
      productId: f.productId, qty: f.qty, unitCode: f.unitCode, baseQty: f.baseQty, applied: true };
  });
}

// ── คิดราคาตะกร้าล้วนๆ ไม่แตะสต็อก/ไม่บันทึกอะไร — ใช้ร่วมกันทั้ง recordSale (มือถือ) และฝั่งแอดมิน (19_sales_admin.gs)
// rawItems: [{productId, qty, unitCode}]   คืน { success, items, calc, priceListUsed } หรือ { success:false, message, code? }
function _priceSaleCart(customerId, rawItems, paymentType, isVan, opts) {
  if (!rawItems || !rawItems.length) return { success: false, message: 'ไม่มีรายการสินค้า' };

  var productMap = {};
  centralObjects('products').forEach(function(p) { productMap[String(p.record_id)] = p; });
  var unitMap = {}, unitsByProduct = {};
  centralObjects('product_units').forEach(function(u) {
    unitMap[String(u.product_id) + '_' + normUnitCode(u.unit_code)] = u;
    (unitsByProduct[String(u.product_id)] = unitsByProduct[String(u.product_id)] || []).push(u);
  });

  /* สถานะภาษีของลูกค้า + อัตรา VAT — ต้องรู้ "ก่อน" ตั้งราคา ไม่ใช่แค่ตอนถอดภาษีท้ายฟังก์ชันเหมือนเดิม
     เพราะราคาที่เก็บในทะเบียนสินค้าเป็นราคา "ก่อน VAT" แล้ว ต้องบวกภาษีกลับเข้าไปตอนตั้งราคา (ดูในลูป)
     ลูกค้าที่ไม่อยู่ในระบบ VAT = ทั้งใบไม่มีภาษี ไม่ต้องดูรายสินค้าอีก */
  var custRow = null;
  if (customerId) centralObjects('customers').forEach(function(c) { if (String(c.record_id) === String(customerId)) custRow = c; });
  var custTax = String((custRow && custRow.tax_type) || '').trim().toLowerCase();
  var customerApplyVat = !(custTax === 'exempt' || custTax === 'zero');
  var vatRate = currentVatRate();

  var items = [];
  for (var ri = 0; ri < rawItems.length; ri++) {
    var raw = rawItems[ri];
    var p = productMap[String(raw.productId)];
    if (!p) return { success: false, message: 'ไม่พบสินค้า: ' + raw.productId };

    var qty = parseInt(raw.qty) || 0;
    if (qty <= 0) return { success: false, message: 'จำนวนสินค้าต้องมากกว่า 0' };

    var unitCode = normUnitCode(raw.unitCode, '');
    var unitFactor = 1, unitPrice = parseFloat(p.base_price) || 0;
    if (unitCode && !isBaseUnit(unitCode)) {
      var u = unitMap[String(raw.productId) + '_' + unitCode];
      if (!u) return { success: false, message: 'ไม่พบหน่วยขาย "' + unitLabelOf(unitCode) + '" ของสินค้า ' + p.name };
      unitFactor = parseFloat(u.unit_factor) || 1;
      unitPrice = parseFloat(u.price) || 0;
    } else {
      unitCode = UNIT_PC;                 // หน่วยฐานของทั้งระบบ = ชิ้น
      /* ★★ ราคาต่อชิ้นต้องคิดจากหน่วยขาย ไม่ใช่เอา base_price มาใช้ดิบๆ — ของจริงเก็บ "ราคาต่อลัง"
         ไว้ในช่องนั้น ขาย 1 ชิ้นจึงเก็บเงินเท่า 1 ลัง (เจ้าของระบบเจอเอง 8 ต.ค. 2026) ดู baseUnitPrice() */
      unitPrice = baseUnitPrice(p, unitsByProduct[String(raw.productId)]);
    }

    /* ★★ ราคาในทะเบียนสินค้าเป็น "ก่อน VAT" ตั้งแต่ 3 ต.ค. 2026 — ต้องบวก VAT กลับเข้าไปตรงนี้
       (`products.base_price` = ราคาต่อลังก่อน VAT · `product_units.price` ก็ก่อน VAT · เดิมทั้งคู่รวม VAT)
       ทั้งระบบคิดเงินด้วยราคา **รวม VAT**: `it.price`/`it.lineTotal` ถูกถอดภาษีออกทีหลังด้วย `/(1+rate)`
       ทั้งใน saleVatBreakdown() และตอนคิด subtotalAfterProductDiscountExVat ท้ายฟังก์ชันนี้
       → ใส่ราคาก่อน VAT ลงไปตรงๆ = โดนหาร 1.07 ซ้ำ = **เก็บเงินลูกค้าขาดไปเท่ากับ VAT ทั้งก้อน** เงียบๆ
       เส้นทางชุดราคาไม่โดน เพราะ priceCart() คืน cash_price_incl_vat ซึ่งรวม VAT มาแล้ว — โดนเฉพาะ
       ทางสำรองนี้ (ร้าน/ตัวแทนที่ยังไม่มีชุดราคาที่ใช้งานอยู่) ซึ่งบน prod ยังไม่มีใครตก จึงไม่มีอะไรฟ้อง
       ★ ต้องตัดสินสถานะภาษีด้วยตรรกะ**เดียวกันเป๊ะ**กับตอนถอดภาษี (ลูกค้าก่อน → แล้วจึงรายสินค้า)
       ไม่งั้นบวกเข้าแล้วไม่ถูกถอดออก (หรือกลับกัน) จะเพี้ยนคนละทางแทนที่จะหายเพี้ยน */
    if (customerApplyVat && productTaxStatus(p) === TAX_VAT) unitPrice = _round2(unitPrice * (1 + vatRate));

    /* ★★ กติกาหน่วยขาย (เจ้าของระบบสั่งสลับ 28 พ.ย. 2026): แพ็คขายได้กับทุกประเภทการขาย (รถ/สำนักงาน · สด/เชื่อ)
       แต่ "ขายแบบชิ้น" (หน่วยฐาน) อนุญาตเฉพาะ Cash Van = หน่วยรถ + เงินสด — เดิมกลับกัน (แพ็คจำกัด ชิ้นไม่จำกัด)
       ต้องเช็คตรงนี้ (ไม่ใช่แค่ใน priceCart) เพราะลูกค้าที่ยังไม่มีชุดราคาที่ใช้งานอยู่จะข้าม priceCart() ไปใช้ discount_rules
       ทีม BLITZ: ผู้ป้อนบิลถือเป็นหน่วยรถ (isVan) และ forceCash = ราคาเงินสดแม้ชำระเครดิต จึงนับเป็นเงินสดด้วย */
    if (unitCode === UNIT_PC) {
      var pieceCredit = isCreditPayment(paymentType) && !(opts && opts.forceCash);
      if (!isVan) return { success: false, code: 'PIECE_VAN_ONLY', productId: raw.productId, message: 'ขายแบบชิ้นได้เฉพาะ Cash Van เท่านั้น — ใช้หน่วยแพ็คหรือลังแทน' };
      if (pieceCredit) return { success: false, code: 'PIECE_CASH_ONLY', productId: raw.productId, message: 'ขายแบบชิ้นได้เฉพาะเงินสด (ขายเครดิตให้สั่งเป็นแพ็คหรือลัง)' };
    }

    items.push({
      productId: String(raw.productId), groupId: parseInt(p.group_id) || 0,
      unitCode: unitCode, unitFactor: unitFactor, qty: qty, price: unitPrice,
      lineTotal: unitPrice * qty, baseQty: qty * unitFactor, basePrice: unitFactor ? (unitPrice / unitFactor) : unitPrice
    });
  }

  // แปลงเป็นหน่วยฐานล้วนๆ ให้เครื่องยนต์โปรโมชั่น (ผลรวม price×qty เท่าเดิมเสมอ ไม่ว่าจะคิดหน่วยไหน)
  var itemsWithGroup = items.map(function(it) { return { productId: it.productId, qty: it.baseQty, price: it.basePrice, groupId: it.groupId }; });

  // ── ชุดราคาตามกลุ่มลูกค้า (17/18_pricing*.gs) ──
  // ร้านที่กลุ่มของร้านมีชุดราคา "ใช้งาน" ณ วันนี้ → ชุดราคาเป็นแหล่งราคาเดียว (ขั้นบันได/เงินสด-เครดิต/แพ็คเฉพาะ Cash Van/
  // โปรท้ายบิล) ห้ามซ้อนกับ discount_rules แบบเดิม (ส่วนลดจะเบิ้ล) และสินค้าที่ไม่อยู่ในชุดราคา = ขายไม่ได้ (ดีกว่าขายผิดราคา)
  // ไม่มีชุดราคาที่ใช้ได้ → ทำงานแบบเดิมทุกอย่าง
  var pricingCtx = getPricingContextForCustomer(customerId);   // ผ่านกฎสิทธิ์ (36_price_rules.gs)
  /* ★ ทีม BLITZ + ไม่มีชุดราคาของร้านนี้ (ลูกค้าทั่วไป/ร้านไม่มีกลุ่ม) → ใช้ชุดราคาเงินสดของกลุ่มหลักตัวแทน แทนราคาตั้งต่อหน่วย
     (เจอจริงช่วงแข่ง 29-30 พ.ย. 2026 — ดู getPricingContextForBlitzFallback) · เฉพาะ forceCash เท่านั้น พนักงานปกติไม่เปลี่ยน */
  if (!pricingCtx && opts && opts.forceCash && opts.tenantId) pricingCtx = getPricingContextForBlitzFallback(opts.tenantId);
  var priceListUsed = null;
  var calc;
  if (pricingCtx) {
    var priced = priceCart(pricingCtx,
      items.map(function(it) { return { productId: it.productId, unitCode: it.unitCode, qty: it.qty }; }),
      /* ★ แคมเปญ BLITZ RANGER บังคับ "ราคาเงินสดเสมอ" แม้ชำระเป็นเครดิต (62_blitz.gs · opts.forceCash)
         ใช้เฉพาะเลือกช่องราคาของชุดราคา — กติกาแพ็ค (ด้านบน) ยังดูวิธีชำระจริงตามเดิม */
      { isCredit: isCreditPayment(paymentType) && !(opts && opts.forceCash), isVan: !!isVan });
    if (!priced.success) return { success: false, message: priced.message, code: priced.code };
    items.forEach(function(it, i) {
      var pl = priced.lines[i];
      it.price = pl.unitPrice; it.lineTotal = pl.lineTotal; it.tierLabel = pl.tierLabel || '';
      // ★ ส่วนลดต่อบรรทัด (2026-09-30) — priceCart() คำนวณ/กระจายให้แล้ว แค่ก๊อบมาตรงๆ (ดู _allocateLineDiscount, 18_pricing_engine.gs)
      it.unitDiscount = pl.unitDiscount || 0; it.lineDiscount = pl.lineDiscount || 0;
      it.netTotal = pl.netTotal != null ? pl.netTotal : pl.lineTotal;
      it.listPriceExVat = pl.listPriceExVat;   // ★ (2) ราคาตั้งก่อนภาษี — ดู _lineListBreakdown ด้านล่าง
    });
    priceListUsed = pricingCtx.list;
    /* ★ discount ที่บันทึกลงบิลต้องเป็นส่วนลด "รวมทุกชั้น" ให้ subtotal - discount = total เสมอ
       priced.total หักทั้งโปรโมชั่นและส่วนลดท้ายบิลไปแล้ว ถ้าบันทึกแค่ billDiscount ตัวเลขบนบิลจะไม่ลงกัน */
    calc = { subtotal: priced.subtotal, discount: priced.discount, total: priced.total,
             // ★ ของแถมของเส้นทางชุดราคา มาจาก "ชุดแถม" (39_free_goods.gs) ไม่ใช่ discount_rules
             freeGoods: _shapeFreeGoods(priced.freeGoods),
             appliedRules: (priced.promoRules || []).concat(
               priced.billPercent ? [{ ruleId: 'BILL', ruleName: 'ส่วนลดท้ายบิล ' + priced.billPercent + '% (ยอดรวมครบ ' + priced.billMinExVat + ' บาท ไม่รวม VAT)', type: 'percent', value: priced.billDiscount }] : []) };
  } else {
    calc = applyPromotions(itemsWithGroup, customerId);
    // ★ ส่วนลดต่อบรรทัด (2026-09-30) — เส้นทางโปรโมชั่นเดิมไม่ได้แจกแจงต่อบรรทัดมาให้ ต้องกระจายเองที่นี่
    // ด้วยฟังก์ชันเดียวกับเส้นทางชุดราคา (_allocateLineDiscount) ไม่งั้นสองเส้นทางปัดเศษไม่ตรงกัน
    var noDiscOf = {};
    items.forEach(function(it) { noDiscOf[it.productId] = isNoDiscountProduct(productMap[it.productId]); });
    _allocateLineDiscount(items, calc.discount, noDiscOf);
  }

  /* แยกภาษีจากรายการจริง — ทำหลังได้ราคาสุดท้ายแล้ว ใช้ได้ทั้งสองทาง (ชุดราคา / โปรโมชั่นแบบเดิม)
     ภาษีตัดสินจากสองชั้น: ลูกค้า (customers.tax_type) แล้วจึงรายสินค้า (products.tax_status)
     ลูกค้าที่ไม่อยู่ในระบบ VAT = ทั้งใบไม่มีภาษี ไม่ต้องดูรายสินค้าอีก */
  /* custRow/customerApplyVat/vatRate อ่านไว้ตั้งแต่ต้นฟังก์ชันแล้ว (ต้องใช้ตอนตั้งราคา)
     ★ ส่ง vatRate ตัวเดียวกันเข้าไปด้วย ไม่ปล่อยให้ saleVatBreakdown ไปเรียก currentVatRate() เอง —
     อัตราที่ใช้ "บวกเข้า" กับที่ใช้ "ถอดออก" ต้องเป็นค่าเดียวกันเสมอ ไม่งั้นยอดไม่ลงกัน */
  calc.vat = saleVatBreakdown(items, calc.discount,
    function(pid) { return customerApplyVat ? productTaxStatus(productMap[String(pid)]) : TAX_EXEMPT; }, vatRate);
  calc.vat.applyVat = customerApplyVat && calc.vat.vat > 0;
  calc.vat.vatType = currentVatType();
  calc.vat.taxOf = function(pid) { return customerApplyVat ? productTaxStatus(productMap[String(pid)]) : TAX_EXEMPT; };

  /* ★ (2) ราคาก่อนภาษีเป็นตัวตั้งต้น (2026-09-30) — ยอดสรุปบิลแบบไม่รวม VAT ก่อน แล้วค่อยบวก VAT ทีเดียวตอนท้าย
     รวมหลังหักส่วนลดสินค้า (ก่อนโปร/ส่วนลดท้ายบิล) − ส่วนลดท้ายบิล = calc.vat.exVat (มีอยู่แล้ว) เสมอ โดยสร้าง
     "ส่วนลดท้ายบิล" เป็นเศษที่เหลือ ไม่คำนวณแยก กันปัดเศษสองทางไม่ตรงกัน */
  var preDiscountExVat = 0;
  items.forEach(function(it) {
    var taxed = customerApplyVat && productTaxStatus(productMap[String(it.productId)]) === TAX_VAT;
    var amt = Number(it.lineTotal) || 0;
    preDiscountExVat += taxed ? amt / (1 + calc.vat.rate) : amt;
    var taxedForList = taxed;
    it.listBreakdown = _lineListBreakdown(it.listPriceExVat, it.qty, it.lineTotal, taxedForList, calc.vat.rate);
  });
  calc.vat.subtotalAfterProductDiscountExVat = _round2(preDiscountExVat);
  calc.vat.billDiscountExVat = _round2(calc.vat.subtotalAfterProductDiscountExVat - calc.vat.exVat);

  return { success: true, items: items, calc: calc, priceListUsed: priceListUsed };
}

function recordSale(user, payload) {
  ensureTenantSheetsCurrent(user.tenantId);   // เหตุผลเดียวกับ recordSaleAdmin (19_sales_admin.gs)
  var fulfillmentType = payload.fulfillmentType === 'office_delivery' ? 'office_delivery' : 'immediate';

  /* ★★ BLITZ RANGER (28 พ.ย. 2026 — เจ้าของระบบสั่ง): ทีมไม่มีสต็อกของตัวเองอีกแล้ว
     ผู้ป้อนบิลของทีมขายสด/เชื่อแล้ว "ลงของให้ร้านหน้างานเลย" แต่ของออกจากคลังหลักตอนแอดมินศูนย์ยืนยัน
     (เส้นทางเดียวกับบิลส่งจากสำนักงาน: รับงาน → พร้อมจัดส่ง ตัดคลัง+ออกเอกสาร → รับชำระ) · บังคับที่เซิร์ฟเวอร์
     ไม่เชื่อค่าที่แอปส่งมา · คิดครั้งเดียวต้นฟังก์ชัน ราคา/สต็อก/ตราบนบิลต้องมาจากคำตอบเดียวกัน */
  var bz = blitzContextFor(user.lineUserId, user.tenantId);
  /* "ลงสินค้า" (ค่าเริ่มต้น) = ส่งมอบให้ร้านหน้างานแล้ว · "รอจัดส่ง" = ศูนย์ส่งให้ทีหลัง — ทั้งสองทางสต็อกเดินเส้นเดียวกัน (ตัดคลังหลักตอนศูนย์ยืนยัน)
     ต่างกันแค่บันทึกบนบิล/วันนัดส่ง · ปุ่มบนแอปส่ง immediate/office_delivery มา เซิร์ฟเวอร์อ่านเป็น "เจตนา" แล้วบังคับเป็น office_delivery */
  var bzOnSite = !!(bz && fulfillmentType === 'immediate');
  if (bz) fulfillmentType = 'office_delivery';

  // สถานะลูกค้าเป็นตัวกั้น: ปิดการใช้งาน = ขายไม่ได้ · ระงับเครดิต = ขายได้เฉพาะเงินสด (ดู 33_customers.gs)
  var custRow = null;
  if (payload.customerId) {
    centralObjects('customers').forEach(function(c) { if (String(c.record_id) === String(payload.customerId)) custRow = c; });
    var gate = customerSaleGate(custRow, payload.paymentType);
    if (gate) return gate;
  }

  /* ★ BLITZ RANGER (62_blitz.gs): ผู้ป้อนบิลของทีมในแคมเปญที่เดินอยู่ → ราคาเงินสดเสมอ (bz คิดไว้ต้นฟังก์ชันแล้ว)
     บิลทีมเป็นบิล office_delivery เสมอ จึงไม่แตะสต็อกรถ/สต็อกทีมเลย */
  var stockHolder = String(user.lineUserId);
  /* ★ ทีม BLITZ ถือเป็นหน่วยรถ (isVan) — ขายหน้างานเหมือนรถ role ไม่จำเป็นต้องเป็น van_sales
     ตอนนี้ isVan มีผลกับ "ขายแบบชิ้น" เท่านั้น (แพ็คขายได้ทุกประเภทการขายแล้ว 28 พ.ย. 2026) */
  var priced = _priceSaleCart(payload.customerId, payload.items || [], payload.paymentType, user.role === 'van_sales' || !!bz, { forceCash: !!(bz && bz.forceCash), tenantId: user.tenantId });
  if (!priced.success) return priced;
  var items = priced.items, calc = priced.calc, priceListUsed = priced.priceListUsed;

  /* ★ ที่อยู่ส่งของ + แผนแยกส่ง (65_ship_split.gs) — ตรวจทั้งหมดตรงนี้ก่อนเขียนอะไรลงชีต
     ขายจากรถส่งของตรงหน้าลูกค้าตั้งแต่กดบันทึก แยกส่งไม่ได้ จึงทิ้งแผน (ที่อยู่ส่งยังเก็บไว้ได้) */
  var shipPrep = shipPrepare(user.tenantId, payload.customerId, items, payload);
  if (!shipPrep.success) return shipPrep;
  if (fulfillmentType === 'immediate') shipPrep.plan = [];

  /* ★ ด่านวงเงินเครดิต (56_customer_credit.gs) — ต้องอยู่ **หลังคิดราคา** เพราะต้องรู้ยอดบิลก่อน
     แต่ **ก่อนตัดสต็อก/เขียนแถว** เพราะถ้าไม่ให้ผ่านต้องไม่เหลือร่องรอยอะไรเลย
     ปิดอยู่เป็นค่าเริ่มต้น → ไม่เสียเวลาอ่านชีตเพิ่มเลยจนกว่าจะเปิดใช้ */
  var creditWarning = '';
  if (payload.customerId && custRow) {
    /* แก้ใบเดิมไม่ต้องหักยอดตัวเองออก เพราะมือถือแก้ได้เฉพาะ "ร่าง" (SO_MOBILE_EDITABLE)
       ซึ่งไม่ถูกนับเป็นหนี้ค้างอยู่แล้ว — วันไหนเปิดให้แก้สถานะอื่นได้ ต้องส่ง excludeAmount ด้วย */
    var cg = creditSaleGate(user.tenantId, custRow, payload.paymentType, calc.total, {});
    if (cg && cg.success === false) return cg;
    if (cg && cg.warning) creditWarning = cg.warning;
  }

  var productMap = {};
  centralObjects('products').forEach(function(p) { productMap[String(p.record_id)] = p; });

  // เคารพการ "ยกเลิกรับของแถม" ที่ผู้ใช้ติ๊กออกจากฝั่ง client แต่ตัวของแถมเองต้องมาจากผลคำนวณฝั่งเซิร์ฟเวอร์เท่านั้น
  var requestedFreeOff = {};
  (payload.freeGoods || []).forEach(function(f) { if (f.applied === false) requestedFreeOff[String(f.ruleId) + '_' + String(f.productId)] = true; });
  var freeGoods = calc.freeGoods.filter(function(f) { return !requestedFreeOff[String(f.ruleId) + '_' + String(f.productId)]; });

  // สินค้าที่ไม่ตัดสต็อก (is_stock = FALSE เช่น ค่าบริการ/ค่าขนส่ง) ข้ามไปเลย ไม่ต้องกันของ/เช็คว่ามีพอไหม
  var need = {};
  items.forEach(function(it) { if (isStockProduct(productMap[String(it.productId)])) need[it.productId] = (need[it.productId] || 0) + it.baseQty; });
  // ของแถมตัดสต็อกด้วยหน่วยฐานเสมอ — f.qty อาจเป็น "ลัง" ถ้าใช้ f.qty ตรงๆ จะตัดสต็อกน้อยไปเป็นร้อยเท่า
  freeGoods.forEach(function(f) { if (isStockProduct(productMap[String(f.productId)])) need[String(f.productId)] = (need[String(f.productId)] || 0) + (Number(f.baseQty) || Number(f.qty) || 0); });

  var stockCheck = { success: true };
  if (fulfillmentType === 'immediate') {
    var allStock = tenantObjects(user.tenantId, 'van_stock');
    var myStock = {};
    allStock.filter(function(s) { return String(s.line_user_id) === stockHolder; })
      .forEach(function(s) { myStock[String(s.product_id)] = parseInt(s.qty) || 0; });

    var pids = Object.keys(need);
    for (var ci = 0; ci < pids.length; ci++) {
      var have = myStock[pids[ci]] || 0;
      if (have < need[pids[ci]]) return { success: false, message: (bz ? 'สต็อกทีม ' + bz.teamCode : 'สต็อกรถ') + 'ไม่พอ (สินค้า ' + pids[ci] + ' มี ' + have + ')' };
    }
  } else {
    // office_delivery: กันของไว้ตั้งแต่เปิดบิล (ยอดจอง — guide ข้อ 1.3) เหตุผลเดียวกับ recordSaleAdmin (19_sales_admin.gs)
    // ★ ของไม่พอ = แค่ warning ไม่บล็อกการบันทึก (ต่างจากขายจากรถด้านบน) ดูคอมเมนต์ที่ checkOfficeDeliveryStock (34_sales_status.gs)
    stockCheck = checkOfficeDeliveryStock(user.tenantId, need);
  }

  /* ★ แก้ไขใบร่าง = **เขียนทับใบเดิม ไม่ยกเลิก ไม่ออกเลขใหม่** (เจ้าของระบบสั่ง 2 ต.ค. 2026)
     ของเดิมใช้วิธียกเลิกแล้วเปิดใบใหม่ ซึ่งเสียทั้งเลขที่เอกสาร (เดินทิ้งไปใบละเลข) และเวลา
     (ยิงเพิ่ม 2 คำขอ × ~2 วินาที) ทั้งที่ใบร่างยังไม่มีใครเห็นและยังไม่กันของ จึงไม่มีเหตุต้องยกเลิกเลย
     เดินผ่าน recordSale ตัวเดิมทั้งเส้น จะได้ใช้การคิดราคา/ของแถม/ตรวจสิทธิ์ชุดเดียวกัน ไม่มีตรรกะที่สอง */
  var editing = null;
  if (payload.editOrderCode) {
    tenantObjects(user.tenantId, 'sales_orders').forEach(function(o) {
      if (String(o.order_code) === String(payload.editOrderCode) && String(o.sale_by) === String(user.lineUserId)) editing = o;
    });
    if (!editing) return { success: false, message: 'ไม่พบใบสั่งขายที่จะแก้ หรือไม่ใช่บิลของท่าน' };
    if (SO_MOBILE_EDITABLE.indexOf(_soStatusOf(editing)) === -1) {
      return { success: false, message: 'ใบนี้อยู่ขั้น "' + SO_STATUS_LABELS[_soStatusOf(editing)] + '" แล้ว แก้ไขเองไม่ได้' };
    }
  }
  var orderId = editing ? editing.record_id : tenantNextId(user.tenantId, 'sales_orders');
  /* ★ ใบร่างยังไม่กินเลขที่เอกสาร (เจ้าของระบบตกลงไว้ 1 ต.ค. 2026) — ร่างที่ถูกทิ้งจะทำให้เลขเดินข้ามเป็นช่วงๆ
     ซึ่งอธิบายกับสรรพากร/ผู้ตรวจไม่ได้ · ใช้รหัสชั่วคราว `DRAFT-<id>` ไปก่อน แล้วออกเลขจริงตอนกด "ยืนยัน"
     (ดู confirmSalesOrder ใน 34_sales_status.gs) · ขายจากรถออกเลขทันที เพราะจบเป็นการขายตั้งแต่กดบันทึก */
  /* ★ บิล BLITZ ใบใหม่ข้ามขั้น "ร่าง" ไปเป็น "รออนุมัติ" (confirmed) ทันที — ของส่งถึงมือร้านแล้ว ไม่มีอะไรให้ผู้ขายตรวจซ้ำ
     และศูนย์ต้องเห็นบิลทันทีเพื่อยืนยัน · ออกเลขที่เอกสารจริงตรงนี้ · แก้ใบร่างเก่าที่ค้างอยู่ยังเป็นร่างเหมือนเดิม */
  var autoConfirm = !!(bz && !editing);
  var newStatus = fulfillmentType === 'immediate' ? SO_COMPLETED : (autoConfirm ? SO_CONFIRMED : SO_DRAFT);
  var orderCode = editing ? editing.order_code
    : ((fulfillmentType === 'immediate' || autoConfirm) ? getNextDocNumber(user.tenantId, 'SO') : ('DRAFT-' + orderId));
  var createdAt = editing ? safeDateStr(editing.created_at) : nowStr();
  /* ★ ขายสดจากรถจบทั้ง "ส่งของ" และ "รับเงิน" ตั้งแต่กดบันทึก จึงต้องมีใบเสร็จ+ใบกำกับภาษีตรงนี้
     (บิลพวกนี้ไม่เคยเดินผ่านสถานะ "พร้อมจัดส่ง" ซึ่งเป็นจุดออกเลขของฝั่งสำนักงาน) ·
     ใบร่างและใบนัดส่งยังไม่ออก — ยังไม่ได้ส่งของและยังไม่ได้เงิน · แก้ใบร่างเดิมก็ไม่ออกซ้ำ */
  var saleDocs = (!editing && fulfillmentType === 'immediate')
    ? issueSaleDocNos(user.tenantId, null, ['receipt', 'tax']).fields : {};

  var vatSplit = calc.vat;   // แยกภาษีจากรายการจริง รองรับของยกเว้นภาษีปนในบิล (18_pricing_engine.gs)
  var postCashGl = !editing && fulfillmentType === 'immediate';   // ดูท้ายฟังก์ชัน (52_cash_sales_gl.gs)
  // แก้ไขใบร่าง = เขียนทับแถวเดิม (เลขที่เอกสารและวันที่เปิดบิลคงเดิม) · เปิดใบใหม่ = ต่อท้ายตามปกติ
  var writeOrder = editing
    ? function(row) { tenantUpdate(user.tenantId, 'sales_orders', orderId, row); }
    : function(row) { tenantAppend(user.tenantId, 'sales_orders', row); };
  shipCommitAll(shipPrep, user.displayName || user.lineUserId);      // จำที่อยู่เฉพาะกิจที่ขอเก็บไว้ลงทะเบียนร้าน (หลังตรวจครบแล้ว)
  var shipCols = shipOrderFields(shipPrep);
  writeOrder({
    ship_to_id: shipCols.ship_to_id, ship_to_name: shipCols.ship_to_name, ship_to_address: shipCols.ship_to_address,
    ship_to_contact: shipCols.ship_to_contact, ship_to_phone: shipCols.ship_to_phone, plan_rounds: shipCols.plan_rounds,
    record_id: orderId, order_code: orderCode, customer_id: payload.customerId || 0,
    subtotal: calc.subtotal, discount: calc.discount, total: calc.total,
    apply_vat: vatSplit.applyVat ? 'TRUE' : 'FALSE', vat_type: vatSplit.vatType,
    vat_rate: vatSplit.rate, subtotal_ex_vat: vatSplit.exVat, vat_amount: vatSplit.vat, exempt_amount: vatSplit.exemptAmount,
    payment_method: payload.paymentType || 'cash', fulfillment_type: fulfillmentType,
    status: editing ? SO_DRAFT : newStatus,
    payment_status: initialPaymentStatus(payload.paymentType, fulfillmentType),
    paid_amount: initialPaymentStatus(payload.paymentType, fulfillmentType) === 'paid' ? calc.total : 0,
    delivered_at: fulfillmentType === 'immediate' ? createdAt : '', paid_at: '',
    picking_no: saleDocs.picking_no || '', picking_at: saleDocs.picking_at || '',
    receipt_no: saleDocs.receipt_no || '', receipt_at: saleDocs.receipt_at || '',
    tax_invoice_no: saleDocs.tax_invoice_no || '', tax_invoice_at: saleDocs.tax_invoice_at || '',
    sale_by: user.lineUserId,
    // ตราแคมเปญ (ภาพนิ่ง) — ว่างทั้งหมดถ้าไม่ใช่บิลแคมเปญ · stock_holder ว่างแปลว่าตัดจากสต็อกรถของ sale_by เหมือนเดิม
    // stock_holder ว่างเสมอ — ทีม BLITZ ไม่มีสต็อกของตัวเองแล้ว (ของออกจากคลังหลักตอนศูนย์ยืนยัน) · บิลทีมเก่าที่เคยตัดสต็อกทีมยังคืนเข้า stock_holder เดิมตอนยกเลิก (19_sales_admin.gs)
    campaign_id: bz ? bz.campaignId : '', team_id: bz ? bz.teamId : '', stock_holder: '',
    price_basis: (bz && bz.forceCash && isCreditPayment(payload.paymentType)) ? 'cash' : '',
    lat: payload.latitude || '', lng: payload.longitude || '',
    map: payload.googleMap || '',
    note: (priceListUsed ? ('ชุดราคา: ' + priceListUsed.name) : '') + (bz ? ((priceListUsed ? ' · ' : '') + 'BLITZ ' + bz.teamCode + (bzOnSite ? ' ส่งมอบหน้างานแล้ว' : ' รอจัดส่ง')) : ''),
    created_at: createdAt,
    // วันนัดส่งโดยประมาณ รับเฉพาะรูปแบบ yyyy-MM-dd และเฉพาะใบนัดส่ง (ขายจากรถส่งของไปแล้ว ไม่มีวันนัด)
    // บิล BLITZ ที่ลงสินค้าหน้างาน → ส่งมอบวันเดียวกับที่เปิดบิล = วันนัดคือวันนี้ · เลือก "รอจัดส่ง" ใช้วันที่ที่กรอกตามปกติ
    requested_delivery_date: bzOnSite ? createdAt.substring(0, 10)
      : ((fulfillmentType === 'office_delivery' && /^\d{4}-\d{2}-\d{2}$/.test(String(payload.requestedDeliveryDate || '')))
        ? String(payload.requestedDeliveryDate) : '')
  });
  logOrderStatus(user.tenantId, orderId, editing ? SO_DRAFT : '', editing ? SO_DRAFT : newStatus,
    '', initialPaymentStatus(payload.paymentType, fulfillmentType),
    editing ? 'แก้ไขรายการในใบร่างจากแอปมือถือ'
      : (autoConfirm ? 'เปิดบิล BLITZ ' + bz.teamCode + ' จากแอปมือถือ — ' + (bzOnSite ? 'ส่งมอบหน้างานแล้ว' : 'รอจัดส่ง') + ' รอศูนย์ยืนยันตัดสต็อกและรับชำระ' : 'เปิดบิลจากแอปมือถือ'),
    user.displayName || user.lineUserId, _mobileRoleLabel(user.role));

  /* ยอดสรุปรายวัน: เปิดใบใหม่ = +1 ใบ +ยอด · แก้ใบเดิม = จำนวนใบเท่าเดิม ขยับเฉพาะส่วนต่างของยอด
     (ถ้าบวกเต็มจำนวนอีกครั้งตอนแก้ ยอดขายรายวันจะโตขึ้นทุกครั้งที่มีคนกดแก้ไข) */
  /* ★ ใบร่างยังไม่นับเข้ายอดขาย (เจ้าของระบบตกลงไว้ 1 ต.ค. 2026) — มันยังไม่ใช่การขาย
     พนักงานยังแก้/ทิ้งได้ และศูนย์ยังไม่เห็นด้วยซ้ำ · ไปนับตอนกด "ยืนยัน" แทน (confirmSalesOrder)
     ขายจากรถนับทันทีเหมือนเดิม เพราะของถึงมือลูกค้าไปแล้วตั้งแต่กดบันทึก
     แก้ใบร่าง = ไม่ต้องขยับอะไร เพราะยังไม่เคยถูกนับ */
  if (!editing && (fulfillmentType === 'immediate' || autoConfirm)) {
    bumpSalesDaily(user.tenantId, createdAt.substring(0, 10), 1, calc.total, vatSplit.exVat);
  }
  touchCustomerLastSale(payload.customerId, createdAt);                       // วันที่ซื้อล่าสุด (ไว้หาร้านที่หายไปนาน)

  // แก้ใบร่าง: ล้างบรรทัดเดิมทิ้งก่อนเขียนชุดใหม่ (ไม่งั้นของเก่ากับของใหม่ปนกันอยู่ในใบเดียว)
  if (editing) deleteRowsWhere(tenantSheet(user.tenantId, 'order_items'), 'order_id', orderId);

  /* ★ เขียนรายการสินค้า/ของแถม/ส่วนลดเป็นก้อนเดียวต่อตาราง (tenantAppendMany) — เดิมวนทีละแถว แถวละ "อ่านทั้งตารางหาเลขถัดไป + appendRow"
     บิลที่มีหลายรายการจึงช้า และช้าลงเรื่อยๆ ตามจำนวนบิลที่เคยขาย (ผู้ใช้แจ้งว่ากดบันทึกบิลแล้วรอนาน 28 พ.ย. 2026) */
  var itemRows = items.map(function(it) { return {
    order_id: orderId, product_id: it.productId,
    unit_code: it.unitCode, unit_factor: it.unitFactor, qty: it.qty, base_qty: it.baseQty,
    price: it.price, line_total: it.lineTotal, unit_discount: it.unitDiscount || 0, line_discount: it.lineDiscount || 0,
    list_price_ex_vat: it.listPriceExVat != null ? it.listPriceExVat : '',
    is_free: 0, tax_status: calc.vat.taxOf(it.productId)
  }; });
  freeGoods.forEach(function(f) {
    var baseQty = Number(f.baseQty) || Number(f.qty) || 0, qty = Number(f.qty) || 0;
    itemRows.push({
      order_id: orderId, product_id: f.productId,
      unit_code: f.unitCode || UNIT_PC, unit_factor: qty ? (baseQty / qty) : 1, qty: qty, base_qty: baseQty,
      price: 0, line_total: 0, is_free: 1
    });
  });
  tenantAppendMany(user.tenantId, 'order_items', itemRows);
  // แผนแยกส่ง: เขียนใหม่ทุกครั้ง (แก้ใบร่างต้องล้างแผนเดิมด้วย) · ใบที่ไม่เคยมีแผนและไม่ได้วางแผนใหม่ ข้ามไปเลย ไม่เปิดตาราง
  if (shipPrep.plan.length || (editing && parseInt(editing.plan_rounds) > 0)) shipWritePlan(user.tenantId, orderId, shipPrep.plan, user.displayName || user.lineUserId);
  tenantAppendMany(user.tenantId, 'order_discounts', calc.appliedRules.map(function(r) {
    return { order_id: orderId, rule_id: r.ruleId, rule_name: r.ruleName, type: r.type, value: r.value, free_product_id: '', free_qty: '' };
  }));

  if (fulfillmentType === 'immediate') {
    _cutVanStock(user.tenantId, stockHolder, need, orderId);
    /* ★ ต้นทุนขายของการขายจากรถ (55_van_stock_link.gs) — ใช้ต้นทุนที่รถพกมาตั้งแต่ตอนเบิก
       ไม่ใช่ต้นทุนคลัง ณ ตอนขาย · ปิดอยู่ก็แค่ข้ามไป ไม่กระทบการบันทึกบิล */
    postVanSaleCogs(user.tenantId, tenantRowById(user.tenantId, 'sales_orders', orderId), need, user.lineUserId);
  }
  /* ★ ขายจากรถลงบัญชีตรงนี้ เพราะใบกำกับภาษีออกไปพร้อมบิลแล้ว (52_cash_sales_gl.gs)
     บิลพวกนี้ปิดเป็น completed ทันที ไม่เคยเดินผ่าน "พร้อมจัดส่ง" ซึ่งเป็นจุดลงบัญชีของฝั่งสำนักงาน
     ★★ ลงไม่สำเร็จห้ามล้มการบันทึกบิล — ของลงจากรถให้ลูกค้าและรับเงินไปแล้ว
        ตัวฟังก์ชันจับ error เองและคืนเหตุผลมา · ปิดไว้เป็นค่าเริ่มต้น เปิดที่เมนู 5.9.1 */
  if (postCashGl) {
    postCashSaleGl(user.tenantId, tenantRowById(user.tenantId, 'sales_orders', orderId), user.lineUserId);
  }
  /* ★ 1 ต.ค. 2026 — ใบนัดส่งจากมือถือ **ไม่จองของตอนเปิดบิลอีกแล้ว**
     เจ้าของระบบสั่งให้จองตอน "ศูนย์รับงาน" (ดู DR_RESERVE_STATUSES ใน 48_delivery_rounds.gs)
     เพราะใบที่เพิ่งเปิดยังเป็นร่างที่พนักงานแก้/ยกเลิกเองได้ ยังไม่มีใครรับปากลูกค้า
     จองตั้งแต่ตอนนั้น = ของถูกกันไว้ด้วยใบที่อาจไม่เกิดขึ้นจริง แล้วใบอื่นขายไม่ได้ */

  // ล็อก product_code ของสินค้าที่เพิ่งขายจริง กัน admin เปลี่ยนรหัสย้อนหลังจนเอกสาร/รายงานเก่าอ้างรหัสผิดของ
  // เช็ค productMap ในหน่วยความจำก่อน (มีอยู่แล้วจากด้านบน) เขียนเฉพาะตัวที่ยังไม่เคยถูกล็อกเท่านั้น —
  // กันไม่ให้ทุกการขายต้องเขียน Central Sheet ซ้ำๆ ทั้งที่ตัวเลขเดิมเซ็ตไปแล้วตั้งแต่ครั้งแรก
  var soldProductIds = {};
  items.forEach(function(it) { soldProductIds[it.productId] = true; });
  freeGoods.forEach(function(f) { soldProductIds[String(f.productId)] = true; });
  Object.keys(soldProductIds).forEach(function(pid) {
    var p = productMap[pid];
    if (p && !isFlagOn(p.has_transactions)) centralUpdate('products', pid, { has_transactions: 'TRUE' });
  });

  cacheClearUser(user.lineUserId);

  return { success: true, orderCode: orderCode, total: calc.total, discount: calc.discount, fulfillmentType: fulfillmentType,
    stockWarning: stockCheck.warning || '', creditWarning: creditWarning };
}

// need: { productId: จำนวนหน่วยฐานที่จะตัดออกจากสต็อกรถ } — ค่าติดลบ = คืนสต็อกกลับ (ใช้ตอนยกเลิกบิล)
function _cutVanStock(tenantId, lineUserId, need, orderId, movementType) {
  var sh = tenantSheet(tenantId, 'van_stock');
  var data = sh.getDataRange().getValues();
  var hdr = data[0];
  var uidCol = hdr.indexOf('line_user_id'), pidCol = hdr.indexOf('product_id'), qtyCol = hdr.indexOf('qty');

  Object.keys(need).forEach(function(pid) {
    var found = false;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][uidCol]) === String(lineUserId) && String(data[i][pidCol]) === pid) {
        sh.getRange(i + 1, qtyCol + 1).setValue((parseInt(data[i][qtyCol]) || 0) - need[pid]);
        found = true; break;
      }
    }
    if (!found) sh.appendRow([lineUserId, pid, -need[pid]]);
    tenantAppend(tenantId, 'stock_movements', { record_id: tenantNextId(tenantId, 'stock_movements'), line_user_id: lineUserId, product_id: pid, change_qty: -need[pid], type: movementType || 'sale', ref_id: orderId, created_at: nowStr() });
  });
}

// ── ราคาในตะกร้า (Mobile) ก่อนกดขาย — เรียก _priceSaleCart() ตัวเดียวกับ recordSale เป๊ะ (ไม่ใช่แค่ "คล้ายกัน")
// payload: { customerId, paymentType, items:[{productId, unitCode, qty}] }
// ★ 2026-09-30 เขียนใหม่ทั้งฟังก์ชัน — ของเดิมเรียก priceCart() ตรงๆ ซึ่งมีช่องโหว่สองจุดที่ทำให้ "ราคาที่เห็น
// ก่อนกด" ไม่ตรงกับ "ราคาที่บันทึกจริง": (1) ไม่คำนวณ VAT เลยสักฟิลด์ (2) ร้านที่กลุ่มยังไม่มีชุดราคาที่ใช้งานอยู่
// จะได้ {success:true, priceList:null} เปล่าๆ กลับไป ไม่ผ่านเส้นทางโปรโมชั่นเดิม (applyPromotions) เหมือนตอน
// recordSale จริง — แอปจึงตกไปใช้ราคาตั้งต้นจากเครื่อง (estimate()) ซึ่งอาจต่างจากยอดที่จะออกบิลจริง
function quoteSale(user, payload) {
  var bz = blitzContextFor(user.lineUserId, user.tenantId);   // ราคาที่เห็นก่อนกดต้องเป็นชุดเดียวกับที่ recordSale จะบันทึก
  var priced = _priceSaleCart(payload.customerId, payload.items || [], payload.paymentType, user.role === 'van_sales' || !!bz, { forceCash: !!(bz && bz.forceCash), tenantId: user.tenantId });
  if (!priced.success) return priced;
  var calc = priced.calc, vat = calc.vat;
  return {
    success: true,
    lines: priced.items.map(function(it) { return { productId: it.productId, unitCode: it.unitCode, qty: it.qty,
      unitPrice: it.price, lineTotal: it.lineTotal, tierLabel: it.tierLabel || '',
      unitDiscount: it.unitDiscount || 0, lineDiscount: it.lineDiscount || 0, netTotal: it.netTotal != null ? it.netTotal : it.lineTotal,
      listBreakdown: it.listBreakdown || null }; }),
    freeGoods: calc.freeGoods, appliedRules: calc.appliedRules,
    subtotal: calc.subtotal, discount: calc.discount, total: calc.total,
    priceList: priced.priceListUsed ? { id: priced.priceListUsed.record_id, name: priced.priceListUsed.name } : null,
    applyVat: vat.applyVat, vatRate: vat.rate, vatAmount: vat.vat, subtotalExVat: vat.exVat,
    exemptAmount: vat.exemptAmount, taxableExVat: vat.taxableExVat, vatMixed: vat.mixed,
    subtotalAfterProductDiscountExVat: vat.subtotalAfterProductDiscountExVat, billDiscountExVat: vat.billDiscountExVat
  };
}
