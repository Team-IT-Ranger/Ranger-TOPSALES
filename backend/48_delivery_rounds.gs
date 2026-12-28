/**
 * ★★★ 18 ธ.ค. 2026 — แต่ละครั้งที่ส่งเดินสถานะ "ของตัวเอง" อิสระต่อกัน (เจ้าของระบบสั่ง: ไม่ต้องรอเรียงคิว)
 *   ก่อนหน้านี้มีรอบเปิดอยู่ได้ทีละรอบ และสถานะ/การตัดสต็อก/ใบกำกับภาษี ผูกกับ "สถานะของบิล" ตัวเดียว
 *   ตอนนี้ **รอบ (delivery_rounds) มีสถานะของตัวเอง**:
 *     open (เตรียมการจัดส่ง) → ready (พร้อมจัดส่ง) → delivering (กำลังจัดส่ง) → shipped (จัดส่งสำเร็จ) · cancelled
 *   ครั้งที่ 2 ส่งก่อนครั้งที่ 1 ก็ได้ · หลายครั้งเดินพร้อมกันได้ · แต่ละครั้งมีใบจัดของ/ใบส่งสินค้า/ใบกำกับภาษี/ใบแจ้งหนี้ของตัวเอง
 *   - **ตัดสต็อกตอนครั้งนั้นเข้า "พร้อมจัดส่ง"** (ของครั้งนั้นเท่านั้น) · ย้อนกลับ = คืนของเข้าคลัง
 *   - **สถานะของบิลคำนวณจากรอบ** (saleDerivedStatus): ยังมีครั้งที่ค้างอยู่ = ขั้นที่ล้ำหน้าที่สุดของครั้งที่ยังไม่จบ ·
 *     ไม่มีครั้งค้างและของครบ = จัดส่งสำเร็จ · ไม่มีครั้งค้างแต่ยังมีของไม่ได้จัดครั้ง = อนุมัติ/เตรียมจัดส่ง
 *   - บิลที่แยกส่งแล้ว **เลื่อนสถานะที่ระดับบิลไม่ได้** (กั้นที่ updateSalesOrderStatus) ต้องเลื่อนที่ครั้งส่งนั้น
 *   - ยอดจอง = ของที่สั่ง − ที่ส่งสำเร็จ − ที่ถูกตัดออกจากคลังไปแล้ว (ครั้งที่ ready/delivering)
 *   - บิลเก่าที่ยังค้างอยู่ตามโมเดลเดิม (รอบเดียวเปิดอยู่ + สถานะบิล พร้อมจัดส่ง/กำลังจัดส่ง) อ่านเป็นสถานะของรอบนั้นให้เอง
 *     (_drStageNormalize) แล้วเขียนลงรอบจริงเมื่อมีการกดครั้งถัดไป — ไม่ต้อง migrate
 *
 * ★ ส่วนที่เหลือของคอมเมนต์ด้านล่างเขียนไว้ตอนโมเดล "ทีละรอบ" (14-15 ต.ค. 2026) — หลักการเรื่องยอดเงิน/เอกสารยังใช้ได้ทุกข้อ
 *   ยกเว้นส่วน "สายงานที่ได้" ซึ่งถูกแทนที่ด้วยข้อความด้านบน
 */
/**
 * ===================== รอบจัดส่ง · ของค้างส่ง (แอดมินศูนย์ขอ 14 ต.ค. 2026) =====================
 *
 * ปัญหาจริงที่แก้: ของในคลังไม่พอส่งทั้งใบในรอบเดียว
 *   วิธีเดิมที่คนทำกันคือ "ตัดรายการที่ไม่พอออกจากบิล" ซึ่ง **ทำลายยอดบิล** — ยอดตกลงมาไม่ถึงขั้น
 *   ส่วนลดท้ายบิล ลูกค้าเสียส่วนลดที่ตกลงกันไว้ แล้วต้องไปเปิดบิลใหม่ให้ของที่เหลือซึ่งก็ไม่ถึงขั้นอีก
 *   → บิลขายต้องคงสภาพเดิมทุกบรรทัดทุกบาท แล้วแยก "รอบจัดส่ง" ออกมาเป็นอีกชั้นหนึ่งใต้บิล
 *
 * ★★ หลักที่ห้ามหลุด: **รอบจัดส่งไม่แตะยอดเงินของบิลเลยสักบาท**
 *   บิล = ข้อตกลงกับลูกค้า (ยอด · ส่วนลด · ภาษี) · รอบจัดส่ง = ของออกจากคลังเมื่อไหร่กี่ชิ้น
 *   ยอดขายรายวัน ยอดลูกหนี้ ใบกำกับภาษี ใบแจ้งหนี้ ใบเสร็จ อ่านจากบิลเสมอ ไม่ได้อ่านจากรอบ
 *
 * ★ เอกสารที่ "แยกตามรอบ": ใบจัดของ (PICK) · ใบส่งสินค้า (DO) · **ใบกำกับภาษี (TAX-IV) · ใบแจ้งหนี้ (INV)**
 *   ตามของที่ส่งได้จริงในรอบนั้น · เอกสารที่ "ใบเดียวของทั้งบิล" เหลือ **ใบเสร็จรับเงิน** อย่างเดียว
 *   (ผูกกับการรับชำระ ไม่ใช่การส่งของ)
 *   ★★ กลับมติเมื่อ 15 ต.ค. 2026 — 14 ต.ค. เคยกำหนดว่าใบกำกับ/ใบแจ้งหนี้เป็นใบเดียวของทั้งบิล
 *   แต่ภาระภาษีเกิดตอน "ส่งมอบ" การออกใบกำกับเต็มจำนวนทั้งที่ส่งไปครึ่งเดียวคือใบที่ระบุของเกินจริง
 *   ของที่เหลือได้ใบใหม่เมื่อรอบถัดไปเข้าสถานะพร้อมจัดส่ง (ดู issueRoundInvoices)
 *
 * ★★ บิลที่ไม่เคยแยกรอบ = ไม่มีแถวในสองตารางนี้เลย และ "รอบ = ทั้งใบ" (saleDeliveryPlan คืนค่าแบบนั้นให้เอง)
 *   บิลเก่าทุกใบในระบบจึงเดินทางเดิมเป๊ะ ไม่ต้อง migrate อะไร และโค้ดมีทางเดินเดียวไม่ต้องแยก if
 *
 * สายงานที่ได้:
 *   รับงาน (accepted) ──กด "แยกของค้างส่ง"──▶ รอบ 1 = ของที่ส่งได้  ·  ที่เหลือ = ค้างส่ง
 *     ──▶ พร้อมจัดส่ง (ตัดสต็อก **เฉพาะของรอบ 1**) ──▶ กำลังจัดส่ง ──▶ กด "จัดส่งสำเร็จ"
 *            ยังมีของค้าง? ──▶ ปิดรอบ 1 เป็น "ส่งสำเร็จ" · เปิดรอบ 2 (เลข PICK/DO ใหม่) · บิลกลับไป accepted
 *            ไม่มีของค้าง? ──▶ ปิดรอบสุดท้าย · บิลเป็น completed ตามปกติ
 *   → **ไม่เพิ่มสถานะบิลใหม่เลย** กระดาน/ตัวกรอง/รายงาน/การกั้นปุ่มพิมพ์ ใช้ของเดิมทั้งหมด
 */

var DR_OPEN = 'open', DR_READY = 'ready', DR_DELIVERING = 'delivering', DR_SHIPPED = 'shipped', DR_CANCELLED = 'cancelled';
var DR_STATUS_LABELS = { open: 'เตรียมการจัดส่ง', ready: 'พร้อมจัดส่ง', delivering: 'กำลังจัดส่ง', shipped: 'จัดส่งสำเร็จ', cancelled: 'ยกเลิกครั้งนี้' };
/* ยังไม่จบ = open/ready/delivering · "ถูกตัดออกจากคลังแล้วแต่ยังไม่ถึงลูกค้า" = ready/delivering */
var DR_ACTIVE = [DR_OPEN, DR_READY, DR_DELIVERING];
var DR_CUT = [DR_READY, DR_DELIVERING];
/* ขั้นที่เดินไปได้จากแต่ละสถานะ (ไปข้างหน้า 1 ขั้น หรือย้อน 1 ขั้น) — ไม่ข้ามขั้น เพราะจุดตัดสต็อกกับจุดออกใบกำกับอยู่ที่ขั้น ready */
var DR_TRANSITIONS = { open: [DR_READY], ready: [DR_OPEN, DR_DELIVERING], delivering: [DR_READY, DR_SHIPPED], shipped: [DR_DELIVERING], cancelled: [] };

/* ช่วงสถานะที่ "ต้องกันของไว้ให้บิลนี้" — ยอดที่กันไว้คือของที่ยังไม่ได้ตัดออกจากคลัง (ดู saleReserveBaseByProduct)
   ★ รวม pending_delivery/confirmed เพราะ recordSaleAdmin จองไว้ตั้งแต่เปิดบิลอยู่แล้ว ไม่ใช่เริ่มที่ accepted
     (ถ้าไม่รวม การเดินสถานะครั้งแรกจะปลดของที่จองไว้ทิ้ง แล้วบิลที่รอศูนย์รับงานจะไม่มีใครกันของให้) */
var DR_RESERVE_STATUSES = ['pending_delivery', 'confirmed', 'accepted', 'ready_to_ship', 'delivering'];

/** บิลใบนี้เคยแยกรอบไหม — อ่านจากคอลัมน์บนแถวบิลเลย ไม่ต้องเปิดอ่านตารางรอบ
 *  (บิล 99% ไม่เคยแยก การเปิดดูบิลจึงไม่จ่ายค่าอ่านชีตเพิ่มเลย — หลักเดียวกับ arInvoiceNo ใน getSalesOrderAdmin) */
function saleOrderHasRounds(order) {
  return !!String((order && order.ship_round_no) || '').trim();
}

/** หน่วยฐานต่อ 1 หน่วยขายของบรรทัดบิล — เชื่อ base_qty/qty ก่อน เพราะเป็นภาพนิ่งที่บันทึกตอนขายจริง
 *  (unit_factor ของบิลเก่าบางใบว่าง หรือถูกแก้ทีหลังตอน rescale หน่วย — ดู 45_unit_rescale.gs) */
function _drLineFactor(it) {
  var qty = parseFloat(it.qty) || 0, base = parseFloat(it.base_qty) || 0;
  if (qty > 0 && base > 0) return base / qty;
  return parseFloat(it.unit_factor) || 1;
}

function _drRoundsOf(tenantId, orderId) {
  return tenantObjectsIfExists(tenantId, 'delivery_rounds')
    .filter(function(r) { return String(r.order_id) === String(orderId); })
    .sort(function(a, b) { return (parseInt(a.round_no) || 0) - (parseInt(b.round_no) || 0); });
}

function _drItemsOf(tenantId, orderId) {
  return tenantObjectsIfExists(tenantId, 'delivery_round_items')
    .filter(function(r) { return String(r.order_id) === String(orderId); });
}

/**
 * บิลที่ยังค้างตามโมเดลเดิม (รอบเดียวที่เปิดอยู่ + สถานะระดับบิลเป็น พร้อมจัดส่ง/กำลังจัดส่ง) → อ่านเป็นสถานะของรอบนั้น
 * ตัดสินเฉพาะตอนไม่มีรอบไหนมีสถานะใหม่ (ready/delivering) อยู่เลย — บิลที่เดินตามโมเดลใหม่มีสถานะอยู่ที่รอบเสมอ
 * แก้ในหน่วยความจำอย่างเดียว (r._legacy = true) · ผู้เรียกที่ "เขียน" ต้องเรียก _drPersistStage ก่อน
 */
function _drStageNormalize(order, rounds) {
  var os = _soStatusOf(order);
  if (os !== SO_READY && os !== SO_DELIVERING) return;
  /* ★★★ เดาได้เฉพาะบิลรุ่นเก่าที่ "ไม่เคย" มีครั้งไหนถูกกดตามโมเดลใหม่ (ไม่มีเวลาประทับเลยสักครั้ง) · บั๊ก prod SO-202612-0067 (25 ธ.ค. 2026):
     ครั้งก่อนหน้าเพิ่งส่งสำเร็จ สถานะบิลยังไม่ทันคำนวณใหม่ เหลือครั้งเดียวที่ยังเตรียมจัด → ถูกเดาว่า "กำลังจัดส่ง"
     แล้วกดส่งสำเร็จได้โดยไม่ตัดสต็อก ไม่ออกใบกำกับ ไม่ตั้งลูกหนี้ · เกิดตอนย้อนครั้งเดียวที่พร้อมจัดส่งกลับด้วย */
  if (rounds.some(function(r) { return !!(String(r.ready_at || '') || String(r.delivering_at || '')); })) return;
  var moved = rounds.some(function(r) { return String(r.status) === DR_READY || String(r.status) === DR_DELIVERING; });
  if (moved) return;
  var open = rounds.filter(function(r) { return String(r.status) === DR_OPEN; });
  if (open.length !== 1) return;
  open[0].status = os === SO_READY ? DR_READY : DR_DELIVERING;
  open[0]._legacy = true;
}
function _drPersistStage(tenantId, plan) {
  (plan.rounds || []).forEach(function(r) {
    if (!r._legacy) return;
    var f = { status: r.status, updated_at: nowStr() };
    if (r.status === DR_READY) f.ready_at = nowStr();
    if (r.status === DR_DELIVERING) f.delivering_at = nowStr();
    tenantUpdate(tenantId, 'delivery_rounds', r.record_id, f);
    r._legacy = false;
  });
}
function _drRoundById(plan, id) {
  var f = null;
  (plan.rounds || []).forEach(function(r) { if (String(r.record_id) === String(id)) f = r; });
  return f;
}

/**
 * แผนจัดส่งของบิล 1 ใบ — **ตัวกลางเดียว**ที่ตอบว่า "สั่งเท่าไร ส่งแล้วเท่าไร ถูกตัดออกจากคลังแล้วเท่าไร อยู่ในครั้งไหน ค้างอีกเท่าไร"
 * ทุกจุด (ตัดสต็อก · กันของ · พิมพ์เอกสาร · หน้าจอ) อ่านจากที่นี่ที่เดียว จะได้ไม่มีสองนิยาม
 *
 * @param items ส่งบรรทัดบิลที่อ่านไว้แล้วเข้ามาได้ (getSalesOrderAdmin มีอยู่ในมือแล้ว) — ไม่ส่ง = อ่านเอง
 * @return {
 *   hasRounds, rounds: [แถวรอบ], activeRounds: [ครั้งที่ยังไม่จบ เรียงตามเลขครั้ง], currentRound (= ครั้งแรกที่ยังไม่จบ ไว้แสดงผลเท่านั้น),
 *   lines: [{ itemId, productId, unitCode, factor, ordered, shipped (ครั้งที่ส่งสำเร็จ), cut (ครั้งที่ ready/delivering),
 *             planned (ครั้งที่ยังเตรียมจัด), round (= cut + planned = อยู่ในครั้งไหนสักครั้ง), outstanding (ยังไม่ได้จัดเข้าครั้งไหน), isFree }],
 *   shipBase: {pid: หน่วยฐานที่ "ถูกตัดออกจากคลังแล้วและต้องคืนถ้ายกเลิก"} (บิลที่ไม่แยกครั้ง = ทั้งใบ),
 *   linesByRound, roundQty, unshippedLines, shortLines
 * }
 */
function saleDeliveryPlan(tenantId, order, items) {
  items = items || tenantRowsWhere(tenantId, 'order_items', 'order_id', order.record_id);

  var rounds = [], roundItems = [];
  if (saleOrderHasRounds(order)) {
    rounds = _drRoundsOf(tenantId, order.record_id);
    roundItems = _drItemsOf(tenantId, order.record_id);
    _drStageNormalize(order, rounds);
  }
  var active = rounds.filter(function(r) { return DR_ACTIVE.indexOf(String(r.status)) !== -1; });
  var current = active[0] || null;

  var byRound = {};
  rounds.forEach(function(r) { byRound[String(r.record_id)] = r; });
  var shipped = {}, cutQ = {}, planned = {}, linesByRound = {};
  roundItems.forEach(function(ri) {
    var r = byRound[String(ri.round_id)];
    if (!r || String(r.status) === DR_CANCELLED) return;        // ครั้งที่ยกเลิกไม่นับทั้งขาส่งและขาจอง
    var key = String(ri.item_id), q = parseFloat(ri.qty) || 0, st = String(r.status);
    if (st === DR_SHIPPED) shipped[key] = (shipped[key] || 0) + q;
    else if (st === DR_READY || st === DR_DELIVERING) cutQ[key] = (cutQ[key] || 0) + q;
    else planned[key] = (planned[key] || 0) + q;
    (linesByRound[String(r.record_id)] = linesByRound[String(r.record_id)] || []).push(ri);
  });

  var lines = [], shipBase = {}, unshippedLines = 0, shortLines = 0, roundQty = 0;
  items.forEach(function(it) {
    var key = String(it.record_id), ordered = parseFloat(it.qty) || 0;
    var sh = shipped[key] || 0, ct = cutQ[key] || 0, pl = planned[key] || 0, pid = String(it.product_id);
    /* ★ ไม่มีรอบเลย = "ครั้งนี้" ส่งทั้งใบ (ของที่เหลือทั้งหมด) — บิลปกติทุกใบเดินเส้นนี้
       มีรอบแล้ว = อยู่ในครั้งไหนสักครั้ง (ตัดแล้วหรือยังเตรียมจัด) · ที่เหลือคือของที่ยังไม่ได้จัดเข้าครั้งไหน */
    var inRound = rounds.length ? (ct + pl) : Math.max(0, ordered - sh);
    var out = Math.max(0, ordered - sh - inRound);
    var factor = _drLineFactor(it), baseOrdered = parseFloat(it.base_qty) || 0;
    /* ★★ ใบที่ไม่เคยแยกรอบ ใช้ `base_qty` ที่บันทึกไว้ตอนขาย **ตรงๆ** ไม่คูณ qty × factor ใหม่
       เพื่อให้ผลเท่ากับโค้ดเดิมทุกหน่วยทุกใบ (เศษจากการคูณ/หารหน่วย และบิลเก่าที่ qty ว่างแต่ base_qty มี
       จะได้ไม่เปลี่ยนค่าไปจากที่ตัดสต็อกกันมาตลอด) · ใบที่แยกรอบแล้ว shipBase = ของที่ถูกตัดออกจากคลังแล้วเท่านั้น */
    if (!rounds.length) { if (baseOrdered) shipBase[pid] = (shipBase[pid] || 0) + baseOrdered; }
    else if (ct > 0) shipBase[pid] = (shipBase[pid] || 0) + ct * factor;
    if (ordered - sh > 0.0001) unshippedLines++;
    if (out > 0.0001) shortLines++;
    roundQty += inRound;
    lines.push({ itemId: it.record_id, productId: pid, unitCode: it.unit_code || '',
      factor: factor, ordered: ordered, baseOrdered: baseOrdered, shipped: sh, cut: ct, planned: pl, round: inRound, outstanding: out,
      isFree: String(it.is_free) === '1',
      /* ภาพนิ่งราคาที่บันทึกไว้ตอนขาย — ใช้คิด "ยอดของรอบนี้" ตอนออกใบกำกับภาษี/ใบแจ้งหนี้
         lineDiscount รวมส่วนลดท้ายบิลที่เฉลี่ยลงบรรทัดแล้ว (_allocateLineDiscount ใน 18_pricing_engine.gs)
         จึงหารตามสัดส่วนของที่ส่งได้เลย ไม่ต้องเฉลี่ยส่วนลดท้ายบิลใหม่ */
      lineTotal: parseFloat(it.line_total) || 0, lineDiscount: parseFloat(it.line_discount) || 0,
      taxStatus: String(it.tax_status || '') });
  });

  return {
    hasRounds: rounds.length > 0, currentRound: current, activeRounds: active, rounds: rounds, linesByRound: linesByRound,
    lines: lines, shipBase: shipBase, roundQty: roundQty,
    unshippedLines: unshippedLines, shortLines: shortLines
  };
}

/** หน่วยฐานต่อสินค้าของ "ครั้งส่งครั้งเดียว" — ตัวที่ตัด/คืนสต็อกตอนครั้งนั้นเข้า-ออกขั้น พร้อมจัดส่ง */
function saleRoundBaseByProduct(plan, roundId) {
  var out = {};
  (plan.linesByRound[String(roundId)] || []).forEach(function(ri) {
    var b = parseFloat(ri.base_qty);
    if (isNaN(b)) b = (parseFloat(ri.qty) || 0) * (parseFloat(ri.unit_factor) || 1);
    if (b > 0) out[String(ri.product_id)] = (out[String(ri.product_id)] || 0) + b;
  });
  return out;
}

/** สถานะของบิลที่แยกส่ง — คำนวณจากรอบ (ไม่มีใครตั้งเองที่ระดับบิล) */
function saleDerivedStatus(plan) {
  var rank = { open: 1, ready: 2, delivering: 3 }, best = 0;
  (plan.activeRounds || []).forEach(function(r) { best = Math.max(best, rank[String(r.status)] || 0); });
  if (best === 3) return SO_DELIVERING;
  if (best === 2) return SO_READY;
  if (best === 1) return SO_ACCEPTED;
  // ไม่มีครั้งไหนค้างอยู่: ของครบทุกบรรทัด = ส่งสำเร็จ · ยังมีของที่ไม่ได้ส่ง (ยังไม่ได้จัดครั้งใหม่) = รอจัดครั้งถัดไป
  var open = (plan.lines || []).some(function(l) { return l.ordered - l.shipped > 0.0001; });
  return open ? SO_ACCEPTED : SO_COMPLETED;
}

/** หน่วยฐานต่อสินค้าที่ "รอบปัจจุบันจะตัดออกจากคลัง" — ตัวที่ applySaleWarehouseStock ใช้ตัด/คืน
 *  ★ ตัดกับคืนต้องอ่านจากตัวเดียวกันเสมอ และรอบที่เลยขั้น accepted ไปแล้ว **แก้จำนวนไม่ได้** (saveDeliveryRound กันไว้)
 *    ไม่งั้นคืนของไม่เท่าที่ตัดไป แล้วสต็อกเพี้ยนแบบไม่มีอะไรฟ้อง */
function saleShipBaseByProduct(tenantId, order, items) {
  return saleDeliveryPlan(tenantId, order, items).shipBase;
}

/** หน่วยฐานที่ "ต้องกันไว้ให้บิลนี้" ณ สถานะที่กำลังจะเป็น = ของที่ยังไม่ได้ตัดออกจากคลัง
 *  ของที่ส่งไปแล้ว (รอบที่ปิดแล้ว) ไม่ต้องกัน — มันออกจากคลังไปถึงมือลูกค้าแล้ว
 *  ของที่รอบปัจจุบันเพิ่งถูกตัด ก็ไม่ต้องกัน — ถูกหักจาก on-hand ไปแล้ว กันอีกคือนับซ้ำสองทาง */
function saleReserveBaseByProduct(tenantId, order, statusAfter, items) {
  if (!order || String(order.fulfillment_type) === 'immediate') return {};
  var st = String(statusAfter || order.status || '').toLowerCase();
  if (DR_RESERVE_STATUSES.indexOf(st) === -1) return {};
  var cutNow = saleStockTaken({ fulfillment_type: order.fulfillment_type, status: st });
  var plan = saleDeliveryPlan(tenantId, order, items);
  var need = {};
  plan.lines.forEach(function(l) {
    // ใบที่ไม่เคยแยกรอบ: ยังไม่ตัด = กันไว้ทั้งใบตาม base_qty (เท่ากับโค้ดเดิมเป๊ะ) · ตัดแล้ว = ไม่ต้องกัน
    if (!plan.hasRounds) {
      if (!cutNow && l.baseOrdered) need[l.productId] = (need[l.productId] || 0) + l.baseOrdered;
      return;
    }
    // ใบที่แยกครั้ง: กันของที่ยังไม่ได้ออกจากคลัง = สั่ง − ส่งสำเร็จแล้ว − ที่ถูกตัดไปแล้ว (ครั้งที่ ready/delivering) · ไม่ขึ้นกับสถานะระดับบิล
    var q = l.ordered - l.shipped - l.cut;
    if (q > 0.0001) need[l.productId] = (need[l.productId] || 0) + q * l.factor;
  });
  return need;
}

/**
 * ทำให้ยอดจองของบิลตรงกับ "ที่ควรเป็น" ณ สถานะนั้น — เขียนเฉพาะตอนไม่ตรง
 *
 * ★★ ของเดิมคิดแบบ "เทียบก่อน/หลังแล้วค่อยจอง-ปลด" (wasRes !== willRes) ซึ่งพลาดเมื่อยอดจองมีอยู่แล้ว
 *   ก่อนเข้าสถานะที่คิดว่าเป็นจุดเริ่มจอง: บิลที่แอดมินเปิด จองไว้ตั้งแต่ recordSaleAdmin แล้ว พอกด "รับงาน"
 *   ระบบจองซ้ำอีกชุด → ของถูกกันไว้สองเท่า "ขายได้จริง" ติดลบทั้งที่ของยังอยู่ครบ
 *   → เปลี่ยนมาคิดแบบ **สถานะปลายทางควรมียอดจองเท่าไร** แล้วทำให้เท่านั้น (idempotent เรียกซ้ำกี่ครั้งก็เท่าเดิม)
 */
function syncSaleReservations(tenantId, order, statusAfter, items) {
  var want = saleReserveBaseByProduct(tenantId, order, statusAfter, items);
  var scope = _saleStockScope(tenantId);
  var have = {};
  _scoped('stock_reservations', scope).forEach(function(r) {
    if (String(r.status) !== 'active' || String(r.order_id) !== String(order.record_id)) return;
    have[String(r.product_id)] = (have[String(r.product_id)] || 0) + (Number(r.qty) || 0);
  });
  var keys = {};
  Object.keys(want).forEach(function(k) { keys[k] = 1; });
  Object.keys(have).forEach(function(k) { keys[k] = 1; });
  var same = Object.keys(keys).every(function(k) { return Math.abs((have[k] || 0) - (want[k] || 0)) < 0.0001; });
  if (same) return { changed: false };

  releaseStockReservation(tenantId, order.record_id);
  var n = Object.keys(want).length;
  if (n) reserveStockForSale(tenantId, _ensureScopeWarehouse(scope), want, order.record_id);
  return { changed: true, reserved: n ? want : null };
}

/** คอลัมน์บอกใบ้บนแถวบิล ให้ตาราง/กระดานรู้เรื่องรอบโดยไม่ต้องอ่านตารางรอบ (ดู saleOrderHasRounds)
 *  ship_round_no = เลขครั้งแรกที่ยังไม่จบ (ไม่มี = จำนวนครั้งทั้งหมด — ต้องไม่ว่าง ไม่งั้นบิลนี้จะถูกมองว่าไม่เคยแยกครั้ง) */
function _drOrderHintFields(plan) {
  var act = plan.activeRounds || [];
  var live = plan.rounds.filter(function(r) { return String(r.status) !== DR_CANCELLED; });
  var done = live.filter(function(r) { return String(r.status) === DR_SHIPPED; }).length;
  return {
    ship_round_no: act.length ? (parseInt(act[0].round_no) || 1) : (plan.rounds.length ? plan.rounds.length : ''),
    backorder_lines: plan.shortLines || 0,
    ship_rounds_done: done, ship_rounds_total: live.length
  };
}

/** เขียนบรรทัดของรอบใหม่ทั้งชุด (ลบของเดิมของรอบนั้นก่อน) — บรรทัดของรอบคือ "แผนจะส่ง" ไม่ใช่ยอดเงิน */
function _drWriteRoundItems(tenantId, roundId, orderId, lines) {
  var sh = tenantSheet(tenantId, 'delivery_round_items');
  deleteRowsWhere(sh, 'round_id', roundId);
  lines.forEach(function(l) {
    if (!(l.qty > 0)) return;
    tenantAppend(tenantId, 'delivery_round_items', {
      record_id: tenantNextId(tenantId, 'delivery_round_items'), round_id: roundId, order_id: orderId,
      item_id: l.itemId, product_id: l.productId, unit_code: l.unitCode || '',
      unit_factor: l.factor, qty: l.qty, base_qty: Math.round(l.qty * l.factor * 10000) / 10000
    });
  });
}

/** เปิดรอบใหม่ 1 รอบ — รอบ 1 ใช้เลข PICK/DO ที่ออกไว้แล้วตอนรับงาน (อาจพิมพ์ไปแล้ว ห้ามเปลี่ยน)
 *  รอบ 2 ขึ้นไปออกเลขใหม่ของตัวเอง เพราะเป็นของอีกเที่ยวรถ ลูกค้าเซ็นรับอีกใบ */
/* extra = ที่อยู่ส่ง/วันนัดของรอบนี้ (shipRowFields ใน 65_ship_split.gs) · ไม่ส่ง = ใช้ที่อยู่ส่งหลักของบิล
   ★ เก็บเป็นภาพนิ่งบนแถวรอบ — ใบจัดของ/ใบส่งสินค้า/ป้ายพัสดุของรอบอ่านจากที่นี่ ไม่ย้อนไปอ่านทะเบียนทีหลัง */
function _drOpenRound(tenantId, order, roundNo, lines, by, extra) {
  var now = nowStr();
  var pick = (roundNo === 1 && String(order.picking_no || '').trim()) ? String(order.picking_no) : getNextDocNumber(tenantId, 'PICK');
  var dlv = (roundNo === 1 && String(order.delivery_order_no || '').trim()) ? String(order.delivery_order_no) : getNextDocNumber(tenantId, 'DO');
  var id = tenantNextId(tenantId, 'delivery_rounds');
  var roundRow = {
    record_id: id, order_id: order.record_id, round_no: roundNo, status: DR_OPEN,
    picking_no: pick, picking_at: now, delivery_order_no: dlv, delivery_order_at: now,
    shipped_at: '', note: '', created_at: now, created_by: by, updated_at: now, updated_by: by
  };
  var shipFields = extra || shipRowFields(shipOfOrder(order), '');
  for (var sk in shipFields) roundRow[sk] = shipFields[sk];
  tenantAppend(tenantId, 'delivery_rounds', roundRow);
  _drWriteRoundItems(tenantId, id, order.record_id, lines);
  return { id: id, roundNo: roundNo, pickingNo: pick, deliveryOrderNo: dlv, at: now };
}

/**
 * หลังเปลี่ยนอะไรในรอบ — คำนวณ "สถานะบิล" ใหม่จากรอบ แล้วเขียนสถานะ/ตัวบอกใบ้/ยอดจอง + บันทึกประวัติ
 * ★ สถานะบิลที่แยกครั้งไม่มีใครตั้งเอง (updateSalesOrderStatus กั้นไว้) — เปลี่ยนได้ทางนี้ทางเดียว จึงไม่มีทางที่สถานะบิลกับรอบขัดกัน
 * ★ ยอดจองต้อง sync **หลัง**เขียนสถานะรอบแล้วเสมอ ไม่งั้นยังเห็นของที่เพิ่งถูกตัดเป็นของที่ต้องกันไว้
 * note: ข้อความ หรือ function(plan) → ข้อความ (ให้ประกอบข้อความจากแผนล่าสุดได้) · extra: ฟิลด์ของบิลที่ต้องเขียนพร้อมกัน
 */
function drRollupOrder(tenantId, order, session, note, extra) {
  var by = String(session.displayName || session.username || '');
  if (!saleOrderHasRounds(order)) order.ship_round_no = 1;   // เพิ่งเปิดครั้งแรก — ให้แผนมองเห็นรอบที่เพิ่งสร้าง
  var plan = saleDeliveryPlan(tenantId, order);
  var from = _soStatusOf(order), to = saleDerivedStatus(plan);
  var fields = _drOrderHintFields(plan);
  if (extra) for (var xk in extra) fields[xk] = extra[xk];
  if (to !== from) { fields.status = to; fields.delivered_at = (to === SO_COMPLETED) ? nowStr() : ''; }
  fields.updated_at = nowStr();
  fields.updated_by = String(session.adminUserId || session.username || '');
  _updateOrderRow(tenantId, order.record_id, fields);
  var after = {}; for (var ok in order) after[ok] = order[ok];
  for (var fk in fields) after[fk] = fields[fk];
  var rs = syncSaleReservations(tenantId, after, to);
  logOrderStatus(tenantId, order.record_id, from, to, orderPaymentStatus(order), orderPaymentStatus(order),
    typeof note === 'function' ? note(plan) : String(note || ''), by, _adminRoleLabel(session));
  return { plan: plan, from: from, to: to, fields: fields, reservations: rs };
}

/** ครั้งนี้ออกใบกำกับภาษี/ใบแจ้งหนี้ไปแล้วหรือยัง — ถ้าออกแล้ว แก้ของ/ยกเลิกไม่ได้ (ใบที่ออกไปแล้วจะกลายเป็นใบที่ระบุของไม่ตรงความจริง) */
function _drRoundInvoiced(r) {
  return String(r.total || '') !== '' || !!String(r.tax_invoice_no || '').trim() || !!String(r.ar_invoice_no || '').trim();
}

/**
 * แอดมินกำหนดว่า "ครั้งส่งนี้ส่งอะไรเท่าไร" — เพิ่มครั้งใหม่ (ไม่ส่ง roundId) หรือแก้ครั้งที่ยังอยู่ขั้น "เตรียมการจัดส่ง" (ส่ง roundId)
 * payload: { id, tenantId?, roundId?, lines: [{ itemId, qty }], note? }
 *
 * ★ ครั้งที่เลยขั้นเตรียมจัดไปแล้ว (พร้อมจัดส่ง/กำลังจัดส่ง/ส่งสำเร็จ) **แก้จำนวนไม่ได้** — ของถูกตัดออกจากคลังตามจำนวนนั้นแล้ว
 *   แก้ตอนนี้คือทำให้ยอดที่คืนไม่เท่ากับยอดที่ตัด (ย้อนครั้งนั้นกลับมาขั้นเตรียมจัดก่อนถ้าจะแก้)
 * ★ เพิ่มครั้งใหม่ได้ตลอดตราบที่ยังมีของที่ไม่ได้จัดเข้าครั้งไหน — ไม่ต้องรอครั้งก่อนส่งเสร็จ (เจ้าของระบบสั่ง 18 ธ.ค. 2026)
 * ★ ครั้งที่ออกใบกำกับภาษี/ใบแจ้งหนี้ไปแล้ว (เคย พร้อมจัดส่ง แล้วย้อนกลับมา) แก้ของไม่ได้ — ยอดในใบถูกแช่ไว้ตอนออกใบ
 */
function saveDeliveryRound(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);

  return _withDocLock(function() {
    var order = tenantRowById(tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    if (String(order.fulfillment_type) === 'immediate') return { success: false, message: 'บิลขายจากรถส่งของไปแล้วตั้งแต่เปิดบิล แยกครั้งส่งไม่ได้' };
    var status = _soStatusOf(order), hadRounds = saleOrderHasRounds(order);
    if (!(status === SO_ACCEPTED || (hadRounds && (status === SO_READY || status === SO_DELIVERING)))) {
      return { success: false, message: 'จัดครั้งส่งได้เฉพาะบิลที่ "' + SO_STATUS_LABELS[SO_ACCEPTED] + '" แล้ว (ใบนี้อยู่ขั้น "' + (SO_STATUS_LABELS[status] || status) + '") — ย้อนขั้นกลับมาก่อนถ้าจะแก้' };
    }

    /* ★★ ใบที่ออกใบกำกับภาษี "เต็มจำนวนทั้งบิล" ไปแล้ว (บิลเก่าก่อน 15 ต.ค. 2026 หรือบิลที่เคยเดินถึง
       พร้อมจัดส่งโดยไม่แยกรอบ) แยกครั้งย้อนหลังไม่ได้ — ใบกำกับที่ออกไปจะกลายเป็นใบที่ระบุของเกินจริง
       ต้องยกเลิกใบนั้นก่อน ซึ่งเป็นงานฝั่งบัญชี ไม่ใช่สิ่งที่หน้าจอนี้ตัดสินใจแทนได้ */
    if (!hadRounds && String(order.tax_invoice_no || '').trim()) {
      return { success: false, message: 'ใบนี้ออกใบกำกับภาษีเต็มจำนวนไปแล้ว (' + order.tax_invoice_no + ') ' +
        'แยกครั้งส่งไม่ได้ — ต้องให้ฝ่ายบัญชียกเลิกใบกำกับภาษีใบนั้นก่อน' };
    }

    var plan = saleDeliveryPlan(tenantId, order);
    _drPersistStage(tenantId, plan);
    var editing = null;
    if (payload.roundId !== undefined && payload.roundId !== null && String(payload.roundId) !== '') {
      editing = _drRoundById(plan, payload.roundId);
      if (!editing) return { success: false, message: 'ไม่พบครั้งส่งนี้' };
      if (String(editing.status) !== DR_OPEN) {
        return { success: false, message: 'แก้ของในครั้งที่ ' + editing.round_no + ' ไม่ได้ — ครั้งนี้อยู่ขั้น "' + (DR_STATUS_LABELS[String(editing.status)] || editing.status) +
          '" แล้ว (ย้อนครั้งนี้กลับไปขั้น "' + DR_STATUS_LABELS[DR_OPEN] + '" ก่อน)' };
      }
      if (_drRoundInvoiced(editing)) return { success: false, message: 'ครั้งที่ ' + editing.round_no + ' ออกใบกำกับภาษี/ใบแจ้งหนี้ไปแล้ว แก้ของไม่ได้ — ยอดในใบถูกแช่ไว้ตอนออกใบ' };
    }
    var inEdit = {};
    if (editing) (plan.linesByRound[String(editing.record_id)] || []).forEach(function(ri) {
      inEdit[String(ri.item_id)] = (inEdit[String(ri.item_id)] || 0) + (parseFloat(ri.qty) || 0);
    });
    var byItem = {};
    plan.lines.forEach(function(l) { byItem[String(l.itemId)] = l; });

    var want = [], total = 0, bad = '';
    (payload.lines || []).forEach(function(row) {
      var l = byItem[String(row.itemId)];
      if (!l) return;
      var q = parseFloat(String(row.qty === undefined || row.qty === null || row.qty === '' ? 0 : row.qty).replace(/,/g, ''));
      if (isNaN(q) || q < 0) { bad = bad || 'จำนวนที่จะส่งต้องเป็นตัวเลขไม่ติดลบ'; return; }
      // จัดได้ไม่เกิน: สั่ง − ส่งสำเร็จแล้ว − ที่อยู่ในครั้งอื่นแล้ว (ที่อยู่ในครั้งที่กำลังแก้นับว่าว่าง)
      var max = l.ordered - l.shipped - l.cut - l.planned + (inEdit[String(l.itemId)] || 0);
      if (q > max + 0.0001) {
        bad = bad || ('จัดเกินที่เหลือไม่ได้ (เหลือจัดเข้าครั้งนี้ได้ ' + sodRound4(max) + ' ' + (l.unitCode || 'หน่วย') + ')');
        return;
      }
      if (q > 0) { want.push({ itemId: l.itemId, productId: l.productId, unitCode: l.unitCode, factor: l.factor, qty: q }); total += q; }
    });
    if (bad) return { success: false, message: bad };
    if (!total) return { success: false, message: 'ต้องมีของที่จะส่งในครั้งนี้อย่างน้อย 1 รายการ' };

    var by = String(session.displayName || session.username || '');
    var now = nowStr(), roundNo, roundId, pickingNo, deliveryOrderNo, extra = {};
    if (editing) {
      roundNo = parseInt(editing.round_no) || 1; roundId = editing.record_id;
      pickingNo = editing.picking_no; deliveryOrderNo = editing.delivery_order_no;
      _drWriteRoundItems(tenantId, roundId, order.record_id, want);
      tenantUpdate(tenantId, 'delivery_rounds', roundId, { note: String(payload.note || ''), updated_at: now, updated_by: by });
    } else {
      /* ★ ส่งครบทุกบรรทัดในใบที่ยังไม่เคยแยกครั้ง = ไม่มีของค้าง → **ไม่สร้างแถวรอบเลย**
         บิลเดินทางเดิม (ครั้งเดียว = ทั้งใบ) และไม่มีตารางรอบว่างๆ ค้างไว้ให้คนอ่านสับสน */
      if (!hadRounds) {
        var allOut = plan.lines.every(function(l) {
          var w = want.filter(function(x) { return String(x.itemId) === String(l.itemId); })[0];
          return Math.abs((w ? w.qty : 0) - (l.ordered - l.shipped)) < 0.0001;
        });
        if (allOut) return { success: true, noSplitNeeded: true, message: 'ครั้งนี้ส่งครบทั้งใบ ไม่ต้องแยกครั้งส่ง' };
      }
      var maxNo = 0;
      plan.rounds.forEach(function(r) { maxNo = Math.max(maxNo, parseInt(r.round_no) || 0); });
      var opened = _drOpenRound(tenantId, order, maxNo + 1, want, by);
      roundNo = opened.roundNo; roundId = opened.id; pickingNo = opened.pickingNo; deliveryOrderNo = opened.deliveryOrderNo;
      if (roundNo === 1) { extra.picking_no = opened.pickingNo; extra.picking_at = opened.at; extra.delivery_order_no = opened.deliveryOrderNo; extra.delivery_order_at = opened.at; }
    }

    /* ประวัติต้องอ่านรู้เรื่องโดยไม่ต้องเปิดทะเบียนสินค้าเทียบ — ใช้รหัสสินค้าที่คนใช้คุยกันจริง
       (ทะเบียนสินค้าอยู่ในชุดที่แคชไว้แล้ว ไม่ได้เพิ่มรอบอ่านชีต) */
    var pcode = {};
    centralObjects('products').forEach(function(pr) { pcode[String(pr.record_id)] = pr.product_code || pr.record_id; });
    var ru = drRollupOrder(tenantId, order, session, function(after) {
      var shortTxt = after.lines.filter(function(l) { return l.outstanding > 0.0001; })
        .map(function(l) { return pcode[l.productId] + '×' + sodRound4(l.outstanding) + ' ' + (l.unitCode || ''); }).join(', ');
      return (editing ? 'แก้' : 'เพิ่ม') + 'ครั้งส่งที่ ' + roundNo + ': ' + total + ' หน่วย' + (shortTxt ? ' · ยังไม่ได้จัดเข้าครั้งไหน ' + shortTxt : ' · จัดของครบทุกรายการแล้ว');
    }, extra);

    return { success: true, roundNo: roundNo, roundId: roundId, pickingNo: pickingNo, deliveryOrderNo: deliveryOrderNo,
      shortLines: ru.plan.shortLines, status: ru.to,
      message: (editing ? 'แก้ครั้งส่งที่ ' : 'เพิ่มครั้งส่งที่ ') + roundNo + ' แล้ว' + (ru.plan.shortLines ? ' · ยังไม่ได้จัดเข้าครั้งไหน ' + ru.plan.shortLines + ' รายการ' : '') };
  });
}
function sodRound4(n) { return Math.round((Number(n) || 0) * 10000) / 10000; }

/**
 * เลื่อนสถานะของ "ครั้งส่งครั้งเดียว" — ครั้งไหนก็ได้ ไม่ต้องรอครั้งอื่น (เจ้าของระบบสั่ง 18 ธ.ค. 2026)
 * payload: { id (บิล), tenantId?, roundId, status: 'open'|'ready'|'delivering'|'shipped' }
 *
 * เดินทีละขั้น (DR_TRANSITIONS) ไปหน้าหรือย้อนหลังก็ได้:
 *   open → ready      ★ ตัดสต็อก "ของครั้งนี้" ออกจากคลัง + ออกใบกำกับภาษี/ใบแจ้งหนี้/ลงบัญชีขายสดของครั้งนี้ (จุดส่งมอบ = จุดที่ภาระภาษีเกิด)
 *   ready → open      ★ คืนของครั้งนี้เข้าคลัง (ใบกำกับที่ออกไปแล้วอยู่ต่อ — ออกครั้งเดียวต่อครั้ง เดินหน้าใหม่ได้เลขเดิม)
 *   ready ↔ delivering · delivering ↔ shipped   (ไม่แตะสต็อก — ของอยู่นอกคลังแล้ว)
 * ★ ตัดสต็อกไม่พอ = ไม่ขยับอะไรเลย (ตัดครบหรือไม่ตัดเลย) · ตั้งลูกหนี้ไม่สำเร็จ **ห้ามล้ม** (ของขึ้นรถไปแล้ว) รายงานเป็นคำเตือนแทน
 */
function updateDeliveryRoundStatus(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);

  return _withDocLock(function() {
    var order = tenantRowById(tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    if (String(order.fulfillment_type) === 'immediate') return { success: false, message: 'บิลขายจากรถไม่มีครั้งส่ง' };
    if (!saleOrderHasRounds(order)) return { success: false, message: 'บิลนี้ยังไม่ได้แยกครั้งส่ง — ใช้ปุ่มสถานะของบิลตามปกติ' };
    var os = _soStatusOf(order);
    if ([SO_ACCEPTED, SO_READY, SO_DELIVERING, SO_COMPLETED].indexOf(os) === -1) {
      return { success: false, message: 'บิลอยู่ขั้น "' + (SO_STATUS_LABELS[os] || os) + '" — ต้องรับงาน (ขั้น "' + SO_STATUS_LABELS[SO_ACCEPTED] + '") ก่อน จึงจะเดินสถานะของแต่ละครั้งได้' };
    }
    var plan = saleDeliveryPlan(tenantId, order);
    _drPersistStage(tenantId, plan);
    var round = _drRoundById(plan, payload.roundId);
    if (!round) return { success: false, message: 'ไม่พบครั้งส่งนี้' };
    var from = String(round.status), to = String(payload.status || '').toLowerCase();
    if (!DR_STATUS_LABELS[to] || to === DR_CANCELLED) return { success: false, message: 'สถานะไม่ถูกต้อง' };
    if (from === to) return { success: false, message: 'ครั้งนี้อยู่ขั้น "' + DR_STATUS_LABELS[from] + '" อยู่แล้ว' };
    if ((DR_TRANSITIONS[from] || []).indexOf(to) === -1) {
      return { success: false, message: 'เปลี่ยนครั้งส่งจาก "' + (DR_STATUS_LABELS[from] || from) + '" เป็น "' + DR_STATUS_LABELS[to] + '" ไม่ได้ — เดินทีละขั้น' };
    }
    var roundNo = parseInt(round.round_no) || 1;
    var items = plan.linesByRound[String(round.record_id)] || [];
    if (to === DR_READY && !items.length) return { success: false, message: 'ครั้งที่ ' + roundNo + ' ยังไม่ได้ระบุของที่จะส่ง — กดแก้ของในครั้งนี้ก่อน' };

    var by = String(session.displayName || session.username || ''), now = nowStr();
    var changes = [], warn = '', orderExtra = {};

    // ── สต็อก: ตัด/คืนเฉพาะ "ของครั้งนี้" · ล้มแล้วยังไม่ได้แตะอะไรเลย ──
    if (from === DR_OPEN && to === DR_READY) {
      var mvOut = applySaleWarehouseStock(tenantId, order, -1, 'บิล ' + order.order_code + ' ครั้งที่ ' + roundNo + ' -> พร้อมจัดส่ง', session.adminUserId,
        { need: saleRoundBaseByProduct(plan, round.record_id), roundNo: roundNo,
          allowNegative: payload.allowNegative === true, approvedBy: by });
      if (!mvOut.success) return mvOut;
      changes.push('ตัดสต็อกของครั้งนี้ออกจากคลังแล้ว');
      if (mvOut.negativeNote) changes.push(mvOut.negativeNote);
    } else if (from === DR_READY && to === DR_OPEN) {
      var mvIn = applySaleWarehouseStock(tenantId, order, 1, 'บิล ' + order.order_code + ' ครั้งที่ ' + roundNo + ' ย้อนกลับ', session.adminUserId,
        { need: saleRoundBaseByProduct(plan, round.record_id), roundNo: roundNo });
      if (!mvIn.success) return mvIn;
      changes.push('คืนของครั้งนี้เข้าคลังแล้ว');
    }

    var rf = { status: to, updated_at: now, updated_by: by };
    if (to === DR_READY) rf.ready_at = now;
    if (to === DR_DELIVERING) rf.delivering_at = now;
    if (to === DR_SHIPPED) rf.shipped_at = now;
    if (from === DR_SHIPPED) rf.shipped_at = '';
    tenantUpdate(tenantId, 'delivery_rounds', round.record_id, rf);
    round.status = to;

    // ── เอกสารเงินของครั้งนี้ (ครั้งเดียวต่อครั้ง ข้ามถ้าออกไปแล้ว) ──
    if (from === DR_OPEN && to === DR_READY) {
      var inv = issueRoundInvoices(session, tenantId, order, plan, round);
      inv.changes.forEach(function(c) { changes.push(c); });
      warn = inv.warning || '';
      // แถวบิลสะท้อนเลขใบกำกับใบแรกที่ออก — ให้เมนูพิมพ์/เงื่อนไขพิมพ์ของบิลทั้งใบทำงานได้ (เลขของแต่ละครั้งอยู่ที่แถวรอบ)
      if (inv.taxInvoiceNo && !String(order.tax_invoice_no || '').trim()) { orderExtra.tax_invoice_no = inv.taxInvoiceNo; orderExtra.tax_invoice_at = now; }
    }

    changes.push('ครั้งที่ ' + roundNo + ': ' + DR_STATUS_LABELS[from] + ' → ' + DR_STATUS_LABELS[to]);
    var ru = drRollupOrder(tenantId, order, session, changes.join(' · '), orderExtra);
    if (ru.to !== ru.from) changes.push('สถานะบิล: ' + SO_STATUS_LABELS[ru.from] + ' → ' + SO_STATUS_LABELS[ru.to]);

    return { success: true, roundId: round.record_id, roundNo: roundNo, status: to, statusLabel: DR_STATUS_LABELS[to],
      orderStatus: ru.to, orderStatusLabel: SO_STATUS_LABELS[ru.to], warning: warn || undefined,
      message: changes.join(' · ') };
  });
}

/** ยกเลิกครั้งส่งที่ยังไม่เริ่มตัดของ (ขั้นเตรียมการจัดส่ง) — ของในครั้งนั้นกลับไปเป็น "ยังไม่ได้จัดเข้าครั้งไหน" */
function cancelDeliveryRound(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);
  return _withDocLock(function() {
    var order = tenantRowById(tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    if (!saleOrderHasRounds(order)) return { success: false, message: 'บิลนี้ยังไม่ได้แยกครั้งส่ง' };
    var plan = saleDeliveryPlan(tenantId, order);
    _drPersistStage(tenantId, plan);
    var round = _drRoundById(plan, payload.roundId);
    if (!round) return { success: false, message: 'ไม่พบครั้งส่งนี้' };
    var roundNo = parseInt(round.round_no) || 1;
    if (String(round.status) !== DR_OPEN) {
      return { success: false, message: 'ยกเลิกครั้งที่ ' + roundNo + ' ไม่ได้ — ครั้งนี้อยู่ขั้น "' + (DR_STATUS_LABELS[String(round.status)] || round.status) + '" (ย้อนกลับไปขั้น "' + DR_STATUS_LABELS[DR_OPEN] + '" ก่อน)' };
    }
    if (_drRoundInvoiced(round)) return { success: false, message: 'ครั้งที่ ' + roundNo + ' ออกใบกำกับภาษี/ใบแจ้งหนี้ไปแล้ว ยกเลิกไม่ได้' };
    tenantUpdate(tenantId, 'delivery_rounds', round.record_id, { status: DR_CANCELLED, updated_at: nowStr(), updated_by: String(session.displayName || session.username || '') });
    round.status = DR_CANCELLED;
    var ru = drRollupOrder(tenantId, order, session, 'ยกเลิกครั้งส่งที่ ' + roundNo + ' (ของกลับไปเป็นยังไม่ได้จัดเข้าครั้งไหน)');
    return { success: true, roundNo: roundNo, orderStatus: ru.to, shortLines: ru.plan.shortLines, message: 'ยกเลิกครั้งส่งที่ ' + roundNo + ' แล้ว' };
  });
}

/**
 * ออกเอกสารเงินของ "รอบนี้" — ใบกำกับภาษี + ใบแจ้งหนี้ลูกหนี้ ตามของที่ส่งจริงในรอบ
 * เรียกตอนรอบเข้าสถานะ "พร้อมจัดส่ง" = จุดส่งมอบ = จุดที่ภาระภาษีเกิดจริง
 *
 * ★ ออกครั้งเดียวต่อรอบ — เดินถอยแล้วเดินหน้าใหม่ต้องได้เลขเดิม (หลักเดียวกับเอกสารอื่นทั้งระบบ)
 * ★ ยอดเงินถูกแช่ไว้ที่แถวรอบตอนออกใบ ไม่คิดใหม่ตอนเปิดดู/พิมพ์ซ้ำ
 * ★★ ตั้งลูกหนี้ไม่สำเร็จ **ห้ามล้มการเปลี่ยนสถานะ** — ของแพ็คขึ้นรถไปแล้ว ย้อนไม่ได้ · รายงานเป็นคำเตือน
 */
function issueRoundInvoices(session, tenantId, order, plan, round) {
  var out = { changes: [], warning: '', fields: {} };
  if (!round) return out;
  var amt = deliveryRoundAmounts(tenantId, order, plan, round);
  var fields = {};

  if (!String(round.tax_invoice_no || '').trim()) {
    fields.tax_invoice_no = getNextDocNumber(tenantId, 'TAX-IV');
    fields.tax_invoice_at = nowStr();
    out.changes.push('ออกใบกำกับภาษี ' + fields.tax_invoice_no + ' (รอบที่ ' + round.round_no + ' ยอด ' + amt.total + ')');
  }
  if (String(round.total || '') === '') {
    fields.subtotal = amt.subtotal; fields.discount = amt.discount; fields.total = amt.total;
    fields.subtotal_ex_vat = amt.exVat; fields.vat_amount = amt.vat; fields.exempt_amount = amt.exempt;
    fields.invoiced_at = nowStr();
  }
  /* ★★ ขายสด: ไม่มีลูกหนี้ให้ตั้ง แต่ **ต้องลงบัญชี** (Dr เงินสด / Cr รายได้ + ภาษีขาย)
     ลงรายรอบ เพราะใบกำกับของรอบออกตามของที่ส่งจริงรอบนั้น (52_cash_sales_gl.gs)
     ★ เดิมไม่มีบรรทัดนี้ ตัวลงบัญชีไปดูเลขใบกำกับที่ "หัวบิล" ซึ่งบิลแยกรอบไม่มี
       → ขายสดที่แยกรอบจึงไม่เคยถูกลงบัญชีเลย (เจอจริงบน UAT 23 ต.ค. 2026) */
  if (!isCreditPayment(order.payment_method) && String(fields.tax_invoice_no || round.tax_invoice_no || '').trim()) {
    var rdForGl = {};
    Object.keys(round).forEach(function(k) { rdForGl[k] = round[k]; });
    Object.keys(fields).forEach(function(k) { rdForGl[k] = fields[k]; });   // ยอด/เลขที่เพิ่งออกในรอบนี้
    var cashGl = postCashSaleGl(tenantId, order, session.adminUserId, rdForGl);
    if (cashGl && cashGl.posted) out.changes.push('ลงบัญชีขายสด ' + cashGl.journalNo);
  }

  /* ใบแจ้งหนี้ลูกหนี้: ขายเชื่อเท่านั้น (ขายสดเก็บเงินแล้ว ไม่มีหนี้ให้แจ้ง — กติกาเดิมทั้งระบบ) */
  if (isCreditPayment(order.payment_method) && !String(round.ar_invoice_no || '').trim()) {
    var ar = _createArInvoiceCore(session, {
      tenantId: tenantId, salesOrderId: order.record_id, deliveryRoundId: round.record_id,
      subtotalExVat: amt.exVat, vatAmount: amt.vat,
      note: 'บิลขาย ' + (order.order_code || order.record_id) + ' รอบจัดส่งที่ ' + round.round_no
    }, typeof _normBook === 'function' ? _normBook(tenantId) : '');
    if (ar && ar.success) {
      fields.ar_invoice_id = ar.invoiceId; fields.ar_invoice_no = ar.invoiceNo;
      out.changes.push('ตั้งลูกหนี้ ' + ar.invoiceNo);
    } else if (ar && ar.duplicate) {
      fields.ar_invoice_id = ar.invoiceId; fields.ar_invoice_no = ar.invoiceNo;
    } else {
      out.warning = 'ยังไม่ได้ตั้งลูกหนี้ของรอบที่ ' + round.round_no + ': ' + ((ar && ar.message) || 'ไม่ทราบสาเหตุ');
    }
  }
  if (Object.keys(fields).length) tenantUpdate(tenantId, 'delivery_rounds', round.record_id, fields);
  out.fields = fields;
  out.amounts = amt;
  out.taxInvoiceNo = fields.tax_invoice_no || round.tax_invoice_no || '';
  out.arInvoiceNo = fields.ar_invoice_no || round.ar_invoice_no || '';
  return out;
}

/* ═══════════ ไฟเขียว/ส้ม: บิลไหนส่งได้ครบ (15 ต.ค. 2026 — จากระบบจริงของบริษัทอื่นที่น้องแอดมินเอามาให้ดู) ═══════════
 * คำถามแรกของทุกเช้าคือ "วันนี้ใบไหนส่งได้บ้าง" — ถ้าต้องเปิดทีละใบ (ใบละ 4-6 วินาที) งานค้าง 20 ใบ
 * ก็หมดไปสองนาทีกับการเปิดดูเฉยๆ · จุดสีท้ายแถวตอบตั้งแต่ยังไม่เปิดใบ
 *
 * ★ อ่านทุกตารางครั้งเดียวแล้วคิดให้ทุกใบรวดเดียว — ไม่ใช่วนเรียก getSaleDeliveryPlan ทีละใบ
 *   (แบบนั้นคือเปิดไฟล์ตัวแทนซ้ำ N รอบ ซึ่งเป็นของแพงที่สุดในระบบนี้ ~2.2 วิ ต่อครั้ง)
 * ★★ "ของที่กันไว้ให้ใบนี้เอง" ต้องบวกกลับ — ไม่งั้นบิลที่ระบบกันของให้แล้วจะขึ้นส้มทั้งที่ของรอมันอยู่
 *   ส่วนของที่กันไว้ให้ "ใบอื่น" ต้องหักออก ไม่งั้นสองใบแย่งของชิ้นเดียวกันจะขึ้นเขียวทั้งคู่
 *   (นี่คือสถานการณ์ที่คู่มือเตือนไว้ตั้งแต่ข้อ 1.3 — สัญญากับลูกค้าสองรายด้วยของชิ้นเดียว)
 */
var SO_STOCK_FLAG_STATUSES = [SO_PENDING, SO_CONFIRMED, SO_ACCEPTED];
function getSalesOrderStockFlags(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  var orders = tenantObjects(tenantId, 'sales_orders').filter(function(o) {
    if (String(o.fulfillment_type) === 'immediate') return false;
    var st = _soStatusOf(o);
    if (SO_STOCK_FLAG_STATUSES.indexOf(st) !== -1) return true;
    // บิลที่แยกครั้ง: สถานะบิลล้ำหน้า (พร้อมจัดส่ง/กำลังจัดส่ง) เพราะบางครั้งไปแล้ว แต่ยังมีครั้งอื่นรอตัดของอยู่
    return saleOrderHasRounds(o) && (st === SO_READY || st === SO_DELIVERING);
  });
  if (!orders.length) return { success: true, flags: {} };

  var wanted = {};
  orders.forEach(function(o) { wanted[String(o.record_id)] = o; });

  // บรรทัดบิลทั้งแท็บครั้งเดียว แล้วจัดกลุ่มเอง (ถูกกว่าไล่อ่านทีละใบมาก)
  var itemsOf = {};
  tenantObjects(tenantId, 'order_items').forEach(function(it) {
    var oid = String(it.order_id);
    if (!wanted[oid]) return;
    (itemsOf[oid] = itemsOf[oid] || []).push(it);
  });

  /* ของที่ส่งไปแล้วในรอบที่ปิดแล้ว — อ่านเฉพาะเมื่อมีบิลที่แยกรอบจริงๆ (ปกติไม่มี จึงไม่จ่ายค่าอ่าน) */
  var shippedOf = {};
  if (orders.some(function(o) { return saleOrderHasRounds(o); })) {
    var closed = {};
    tenantObjectsIfExists(tenantId, 'delivery_rounds').forEach(function(r) {
      // ของที่ออกจากคลังไปแล้ว = ครั้งที่ส่งสำเร็จ + ครั้งที่ถูกตัดแล้ว (พร้อมจัดส่ง/กำลังจัดส่ง) — ไม่ต้องหยิบอีก
      var rs = String(r.status);
      if (rs === DR_SHIPPED || rs === DR_READY || rs === DR_DELIVERING) closed[String(r.record_id)] = String(r.order_id);
    });
    tenantObjectsIfExists(tenantId, 'delivery_round_items').forEach(function(ri) {
      var oid = closed[String(ri.round_id)];
      if (!oid || !wanted[oid]) return;
      var key = oid + '|' + String(ri.item_id);
      shippedOf[key] = (shippedOf[key] || 0) + (parseFloat(ri.qty) || 0);
    });
  }

  var scope = _saleStockScope(tenantId), warehouseId = _ensureScopeWarehouse(scope);
  var onHand = {};
  _scoped('warehouse_stock', scope).forEach(function(r) {
    if (String(r.warehouse_id) !== String(warehouseId)) return;
    onHand[String(r.product_id)] = Number(r.qty) || 0;
  });
  var resAll = {}, resMine = {};
  _scoped('stock_reservations', scope).forEach(function(r) {
    if (String(r.status) !== 'active' || String(r.warehouse_id) !== String(warehouseId)) return;
    var pid = String(r.product_id), q = Number(r.qty) || 0, oid = String(r.order_id);
    resAll[pid] = (resAll[pid] || 0) + q;
    if (wanted[oid]) { resMine[oid] = resMine[oid] || {}; resMine[oid][pid] = (resMine[oid][pid] || 0) + q; }
  });

  var flags = {};
  orders.forEach(function(o) {
    var oid = String(o.record_id), its = itemsOf[oid] || [];
    var need = {};
    its.forEach(function(it) {
      var qty = parseFloat(it.qty) || 0, base = parseFloat(it.base_qty) || 0;
      var sh = shippedOf[oid + '|' + String(it.record_id)] || 0;
      var left = qty > 0 ? Math.max(0, (qty - sh) / qty) : 1;      // สัดส่วนที่ยังไม่ได้ส่ง
      var b = base * left;
      if (b > 0) need[String(it.product_id)] = (need[String(it.product_id)] || 0) + b;
    });
    var pids = Object.keys(need);
    if (!pids.length) { flags[oid] = { flag: 'full', short: 0 }; return; }
    var short = 0, any = false;
    pids.forEach(function(pid) {
      var mine = (resMine[oid] || {})[pid] || 0;
      var avail = (onHand[pid] || 0) - ((resAll[pid] || 0) - mine);   // ของที่ใบนี้หยิบได้จริง
      if (avail + 0.0001 < need[pid]) short++;
      if (avail > 0.0001) any = true;
    });
    flags[oid] = { flag: short === 0 ? 'full' : (any ? 'partial' : 'none'), short: short };
  });
  return { success: true, flags: flags, warehouse: warehouseId };
}

/* ═══════════ ยอดเงินของรอบจัดส่ง — หัวใจของการออกใบกำกับภาษี/ใบแจ้งหนี้ตามรอบ (15 ต.ค. 2026) ═══════════
 * ★ คิดจาก **ราคาและส่วนลดที่บิลบันทึกไว้ตอนขาย** คูณสัดส่วนของที่ส่งจริงในรอบนั้น
 *   ไม่คิดราคาใหม่ ไม่เรียกเครื่องคิดราคาซ้ำ — ชุดราคาอาจเปลี่ยนไปแล้วระหว่างรอของเข้า
 *   และ `line_discount` ที่บันทึกไว้รวมส่วนลดท้ายบิลที่เฉลี่ยลงบรรทัดแล้ว การหารตามสัดส่วนจึงยุติธรรมทั้งสองฝ่าย
 *   (ลูกค้าได้ส่วนลดท้ายบิลตามสัดส่วนของที่รับจริง ไม่ใช่รอบแรกกินส่วนลดหมดแล้วรอบสองไม่เหลือ)
 * ★★ **รอบสุดท้ายรับเศษ** — ผลรวมทุกรอบต้องเท่ากับยอดบิลเป๊ะทั้งสี่ตัว (รวม/ก่อนภาษี/ภาษี/ยกเว้นภาษี)
 *   คิดแยกรอบแล้วปัดเศษทีละรอบ ผลรวมจะขาด/เกินทีละสตางค์ แล้วงบไม่ลงตัว (หลักเดียวกับ saleVatBreakdown)
 */
function deliveryRoundAmounts(tenantId, order, plan, round) {
  var ov = _orderVat(order), rate = ov.rate, applyVat = ov.applyVat;
  var qtyOf = {};
  (plan.linesByRound[String(round.record_id)] || []).forEach(function(ri) {
    qtyOf[String(ri.item_id)] = (qtyOf[String(ri.item_id)] || 0) + (parseFloat(ri.qty) || 0);
  });

  var listGross = 0, discount = 0, taxable = 0, exempt = 0;
  plan.lines.forEach(function(l) {
    var q = qtyOf[String(l.itemId)] || 0;
    if (!q || !(l.ordered > 0)) return;
    var share = q / l.ordered;
    var net = _round2((l.lineTotal - l.lineDiscount) * share);
    listGross += _round2(l.lineTotal * share);
    discount += _round2(l.lineDiscount * share);
    if (applyVat && (l.taxStatus === TAX_VAT || l.taxStatus === '')) taxable += net; else exempt += net;
  });
  var sv = splitVat(_round2(taxable), rate);
  var out = { subtotal: _round2(listGross), discount: _round2(discount), total: _round2(taxable + exempt),
    exVat: _round2(sv.exVat + exempt), vat: sv.vat, exempt: _round2(exempt) };

  /* ครั้งนี้เป็น "ใบสุดท้ายที่ต้องออก" หรือยัง — คือของที่ยังไม่ถูกออกใบในครั้งอื่น ทั้งหมดอยู่ในครั้งนี้ → ให้รับเศษที่เหลือจากยอดบิลไปทั้งหมด
     ★ ตัดสินจาก "ครั้งอื่นที่ออกใบไปแล้ว" ไม่ใช่ "ครั้งอื่นที่ส่งสำเร็จแล้ว" — ครั้งส่งเดินอิสระต่อกัน ใบกำกับออกตอนพร้อมจัดส่ง
       ซึ่งลำดับไม่ตรงกับลำดับส่งสำเร็จ · ถ้ายึดลำดับส่ง ผลรวมใบทุกครั้งจะไม่เท่ายอดบิลเมื่อครั้งท้ายสุดออกก่อน */
  var invoicedElsewhere = {};
  plan.rounds.forEach(function(r) {
    if (String(r.record_id) === String(round.record_id) || String(r.status) === DR_CANCELLED || String(r.total || '') === '') return;
    (plan.linesByRound[String(r.record_id)] || []).forEach(function(ri) {
      invoicedElsewhere[String(ri.item_id)] = (invoicedElsewhere[String(ri.item_id)] || 0) + (parseFloat(ri.qty) || 0);
    });
  });
  var closesAll = plan.lines.every(function(l) {
    return (l.ordered - (invoicedElsewhere[String(l.itemId)] || 0) - (qtyOf[String(l.itemId)] || 0)) < 0.0001;
  });
  if (!closesAll) return out;

  var prev = { subtotal: 0, discount: 0, total: 0, exVat: 0, vat: 0, exempt: 0 };
  plan.rounds.forEach(function(r) {
    if (String(r.record_id) === String(round.record_id)) return;
    if (String(r.total || '') === '') return;            // รอบที่ยังไม่ได้ออกใบ ไม่มียอดให้หัก
    prev.subtotal += Number(r.subtotal) || 0; prev.discount += Number(r.discount) || 0;
    prev.total += Number(r.total) || 0; prev.exVat += Number(r.subtotal_ex_vat) || 0;
    prev.vat += Number(r.vat_amount) || 0; prev.exempt += Number(r.exempt_amount) || 0;
  });
  return { subtotal: _round2((Number(order.subtotal) || 0) - prev.subtotal),
    discount: _round2((Number(order.discount) || 0) - prev.discount),
    total: _round2((Number(order.total) || 0) - prev.total),
    exVat: _round2(ov.exVat - prev.exVat), vat: _round2(ov.vat - prev.vat),
    exempt: _round2(ov.exemptAmount - prev.exempt) };
}

/**
 * แผนจัดส่ง + ของคงเหลือในคลัง สำหรับหน้ารายละเอียดบิล
 * (แอดมินศูนย์ขอ 14 ต.ค. 2026: "ต้องการเห็นยอดสินค้าคงเหลือในบิลที่เตรียมการจัดส่ง เพื่อรู้ว่าของพอส่งไหม")
 *
 * ★★ แยกเป็น action ของตัวเอง ไม่ยัดเข้า getSalesOrderAdmin — หน้าเว็บยิงขนานกับใบรายละเอียด
 *   คำขอขนานกันราคาเท่าคำขอเดียว (CLAUDE.md ข้อ 7 วัดไว้แล้ว) การเปิดดูบิลจึงไม่ช้าลงเลยแม้แต่มิลลิวินาที
 *   ส่วนการยัดเข้าใบเดิมจะบวกการอ่าน warehouse_stock + stock_reservations (สองตารางที่ **แคชไม่ได้**)
 *   เข้าไปในเส้นทางที่ผู้ใช้บ่นว่าช้าอยู่แล้ว
 */
function getSaleDeliveryPlan(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };

  var order = null;
  order = tenantRowById(tenantId, 'sales_orders', payload.id);
  if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
  // ขายจากรถตัดของจากรถไปแล้วตั้งแต่กดบันทึก ไม่มีคลังกลางให้ดูและแยกรอบไม่ได้
  if (String(order.fulfillment_type) === 'immediate') return { success: true, applicable: false, lines: [], rounds: [] };

  var plan = saleDeliveryPlan(tenantId, order);
  var scope = _saleStockScope(tenantId);
  var warehouseId = _ensureScopeWarehouse(scope);

  var onHand = {}, resMine = {}, resOther = {};
  _scoped('warehouse_stock', scope).forEach(function(r) {
    if (String(r.warehouse_id) !== String(warehouseId)) return;
    onHand[String(r.product_id)] = Number(r.qty) || 0;
  });
  _scoped('stock_reservations', scope).forEach(function(r) {
    if (String(r.status) !== 'active' || String(r.warehouse_id) !== String(warehouseId)) return;
    var pid = String(r.product_id), q = Number(r.qty) || 0;
    if (String(r.order_id) === String(order.record_id)) resMine[pid] = (resMine[pid] || 0) + q;
    else resOther[pid] = (resOther[pid] || 0) + q;
  });

  var products = {};
  centralObjects('products').forEach(function(p) { products[String(p.record_id)] = p; });
  var wName = '';
  centralObjects('warehouses').forEach(function(w) { if (String(w.record_id) === String(warehouseId)) wName = w.name || ''; });

  var lines = plan.lines.map(function(l) {
    var p = products[l.productId] || {};
    var oh = onHand[l.productId] || 0, ro = resOther[l.productId] || 0;
    /* ขายได้จริง = ของในคลัง − ที่กันไว้ให้ "ใบอื่น" · ไม่หักที่กันไว้ให้ใบนี้เอง
       ไม่งั้นแอดมินอ่านว่า "ขายได้ 0" ทั้งที่ของที่เห็นเป็นศูนย์คือของที่ระบบกันไว้ให้ใบที่เขากำลังเปิดอยู่ */
    var avail = oh - ro;
    var needBase = Math.max(0, l.ordered - l.shipped - l.cut) * l.factor;   // ของที่ยังไม่ได้ออกจากคลัง (ที่ถูกตัดไปแล้วในครั้งอื่นไม่ต้องหยิบอีก)
    return { itemId: l.itemId, productId: l.productId, productCode: p.product_code || '', productName: p.name || '(สินค้าถูกลบ)',
      unitCode: l.unitCode, factor: l.factor, baseUnit: p.unit || '',
      ordered: l.ordered, shipped: l.shipped, cut: l.cut, planned: l.planned, round: l.round, outstanding: l.outstanding, isFree: l.isFree,
      /* ราคาที่บันทึกไว้ตอนขาย — หน้าเว็บใช้คิดยอดรายบรรทัดบนใบกำกับภาษีของรอบ (ยอดรวมใช้ภาพนิ่งของรอบ) */
      lineTotal: l.lineTotal, lineDiscount: l.lineDiscount, taxStatus: l.taxStatus,
      onHand: oh, reservedOther: ro, reservedMine: resMine[l.productId] || 0, available: avail,
      /* "ส่งได้กี่หน่วยขาย" จากของที่ขายได้จริง — ปัดลงเป็นจำนวนเต็มหน่วยขาย (ส่งครึ่งลังไม่ได้)
         ★ ไม่บวกยอดที่กันไว้ให้ใบนี้กลับเข้าไป — ของที่กันไว้ยังนอนอยู่ใน on-hand อยู่แล้ว บวกอีกคือนับซ้ำ */
      canShip: l.factor > 0 ? Math.max(0, Math.floor(avail / l.factor)) : 0,
      shortBase: Math.max(0, needBase - avail) };
  });

  var rounds = plan.rounds.map(function(r) {
    var its = (plan.linesByRound[String(r.record_id)] || []).map(function(ri) {
      var p = products[String(ri.product_id)] || {};
      return { itemId: ri.item_id, productId: ri.product_id, productCode: p.product_code || '', productName: p.name || '',
        unitCode: ri.unit_code || '', qty: parseFloat(ri.qty) || 0 };
    });
    var rst = String(r.status || ''), rinv = _drRoundInvoiced(r);
    return { id: r.record_id, roundNo: parseInt(r.round_no) || 0, status: rst,
      statusLabel: DR_STATUS_LABELS[rst] || rst,
      /* ★ ขั้นที่กดได้ของ "ครั้งนี้" (ไปหน้า/ย้อน 1 ขั้น) — หน้าจอไม่ก๊อปตารางสถานะไว้เอง เอาจากที่นี่ที่เดียว (DR_TRANSITIONS)
         ครั้งที่ ready/delivering ย้อนไป open ได้ = คืนของเข้าคลัง · canEditItems/canCancel เฉพาะขั้นเตรียมจัดที่ยังไม่ออกใบ */
      nextStatuses: (DR_TRANSITIONS[rst] || []).map(function(c) { return { code: c, label: DR_STATUS_LABELS[c], back: DR_ACTIVE.concat([DR_SHIPPED]).indexOf(c) < DR_ACTIVE.concat([DR_SHIPPED]).indexOf(rst) }; }),
      canEditItems: rst === DR_OPEN && !rinv, canCancel: rst === DR_OPEN && !rinv, canEditShipTo: rst === DR_OPEN,
      readyAt: safeDateStr(r.ready_at), deliveringAt: safeDateStr(r.delivering_at),
      pickingNo: r.picking_no || '', deliveryOrderNo: r.delivery_order_no || '',
      /* เอกสารเงินของรอบ + ภาพนิ่งยอดเงิน (15 ต.ค. 2026) — ว่าง = รอบนี้ยังไม่ถึงจุดส่งมอบ จึงยังไม่ออกใบ */
      taxInvoiceNo: r.tax_invoice_no || '', taxInvoiceAt: safeDateStr(r.tax_invoice_at),
      arInvoiceNo: r.ar_invoice_no || '', arInvoiceId: r.ar_invoice_id || '',
      invoiced: String(r.total || '') !== '',
      subtotal: Number(r.subtotal) || 0, discount: Number(r.discount) || 0, total: Number(r.total) || 0,
      subtotalExVat: Number(r.subtotal_ex_vat) || 0, vatAmount: Number(r.vat_amount) || 0,
      exemptAmount: Number(r.exempt_amount) || 0,
      shippedAt: safeDateStr(r.shipped_at), createdAt: safeDateStr(r.created_at), note: r.note || '', items: its,
      shipTo: shipOfRow(r), shipToEffective: shipEffectiveForRound(order, r), plannedDate: String(r.planned_date || '').substring(0, 10) };
  });

  // วางบิลตามครั้งส่ง — อ่านตารางกลางเฉพาะบิลที่มีครั้งส่งตั้งหนี้แล้ว บิลอื่นไม่เสียเวลาเพิ่ม
  var arIds = rounds.map(function(r) { return String(r.arInvoiceId || ''); }).filter(function(x) { return x !== ''; });
  if (arIds.length && typeof billingNotesOfInvoices === 'function') {
    var notes = billingNotesOfInvoices(arIds), openOf = {};
    centralObjects('ar_invoices').forEach(function(iv) {
      var st = String(iv.status);
      if (arIds.indexOf(String(iv.record_id)) !== -1 && st !== 'void' && st !== 'voided') openOf[String(iv.record_id)] = arInvoiceOutstanding(iv);
    });
    rounds.forEach(function(r) {
      var n = notes[String(r.arInvoiceId)];
      r.billingNoteId = n ? n.id : ''; r.billingNoteNo = n ? n.no : '';
      r.arOutstanding = openOf[String(r.arInvoiceId)] || 0;
    });
  }

  /* ★ ประวัติสถานะมาด้วยกับคำขอนี้ (15 ต.ค. 2026) — ไฟล์ตัวแทนถูกเปิดอยู่แล้วตรงนี้
     ย้ายมาจาก getSalesOrderAdmin เพื่อให้เส้นทางวิกฤต (หัวบิล + รายการสินค้า) สั้นลงหนึ่งแท็บ
     สองคำขอนี้ยิงขนานกัน เวลารวมจึงเท่ากับตัวที่ช้ากว่า ไม่ใช่ผลบวก */
  return { success: true, applicable: true, warehouse: wName || warehouseId,
    statusLog: orderStatusLog(tenantId, order.record_id),
    status: _soStatusOf(order), customerId: order.customer_id || '',
    /* เพิ่มครั้งส่งได้เมื่อบิลรับงานแล้ว (หรือแยกครั้งอยู่แล้วและยังไม่จบ) — ไม่ต้องรอครั้งอื่นส่งเสร็จ · canSplit คือชื่อเดิม เก็บไว้ให้หน้าจอรุ่นเก่า */
    canAddRound: (_soStatusOf(order) === SO_ACCEPTED || (plan.hasRounds && (_soStatusOf(order) === SO_READY || _soStatusOf(order) === SO_DELIVERING))) && hasPermission(session, 'sales', 'edit'),
    canSplit: _soStatusOf(order) === SO_ACCEPTED && hasPermission(session, 'sales', 'edit'),
    canAct: hasPermission(session, 'sales', 'edit') && plan.hasRounds && [SO_ACCEPTED, SO_READY, SO_DELIVERING, SO_COMPLETED].indexOf(_soStatusOf(order)) !== -1,
    hasRounds: plan.hasRounds, currentRoundNo: plan.currentRound ? (parseInt(plan.currentRound.round_no) || 1) : 0,
    shortLines: plan.shortLines, unshippedLines: plan.unshippedLines, lines: lines, rounds: rounds,
    /* ★ ที่อยู่ส่งหลักของบิล + แผนแยกส่งที่ยังไม่เป็นรอบจริง (65_ship_split.gs) — ว่าง = ไม่ได้วางแผน */
    shipTo: shipOfOrder(order),
    // ที่อยู่ส่งที่ใช้งานอยู่ของลูกค้า (เลือกในหน้าเปลี่ยนที่อยู่/วางแผน) — มากับคำขอนี้เลย แอดมินฝ่ายขายไม่ต้องมีสิทธิ์ดูทะเบียนลูกค้า
    shipTos: (String(order.customer_id || '') !== '' && String(order.customer_id) !== '0') ? (shipTosByCustomer(tenantId)[String(order.customer_id)] || []) : [],
    pendingPlans: shipPlanView(tenantId, order, products).filter(function(p) { return p.status === DP_PENDING; }),
    canPlan: ['confirmed', 'pending_delivery', 'accepted'].indexOf(_soStatusOf(order)) !== -1 && hasPermission(session, 'sales', 'edit') };
}

/* ═══════════ ซ่อมครั้งส่งที่ถูกข้ามขั้น "พร้อมจัดส่ง" (บั๊ก SO-202612-0067) — รันจาก Apps Script editor เท่านั้น ═══════════
 * อาการ: ครั้งส่งอยู่ พร้อมจัดส่ง/กำลังจัดส่ง/ส่งสำเร็จ แต่ไม่มีใบกำกับและยอดของครั้ง ทั้งที่ครั้งอื่นในบิลเดียวกันเดินตามขั้นปกติ
 * ซ่อม = ตัดสต็อกของครั้งนั้น (ถ้าประวัติบิลบอกว่ายังไม่ได้ตัด) + ออกใบกำกับ/ตั้งลูกหนี้ (ขายสด: ลงบัญชี) · สถานะไม่ถูกขยับ
 * ★ ใบกำกับลงวันที่วันที่ซ่อม ไม่ใช่วันส่งของจริง — ให้บัญชีรับทราบก่อน
 * ★ ต้องมีครั้งอื่นในบิลที่ผ่าน "พร้อมจัดส่ง" ตามโมเดลใหม่แล้ว (บิลรุ่นเก่าตัดของที่ระดับบิลไปแล้ว ซ่อมจะกลายเป็นตัดซ้ำ) */
var REPAIR_ROUND = { tenantId: 'BDC', orderCode: 'SO-202612-0067' };

/** ประวัติบิลบอกว่าของครั้งนี้ถูกตัดออกจากคลังอยู่หรือไม่ (ตัด หัก คืน) */
function _drStockWasCut(tenantId, orderId, roundNo) {
  var net = 0;
  tenantRowsWhere(tenantId, 'order_status_log', 'order_id', orderId).forEach(function(l) {
    var note = String(l.note || '');
    if (note.indexOf('ครั้งที่ ' + roundNo + ':') === -1) return;
    if (note.indexOf('ตัดสต็อกของครั้งนี้') !== -1) net++;
    if (note.indexOf('คืนของครั้งนี้') !== -1) net--;
  });
  return net > 0;
}

/**
 * ★★★ กันตัดสต็อกซ้ำ — ดูจาก "บัญชีเคลื่อนไหวสต็อกจริง" (stock_ledger) ของบิลนี้ ไม่เชื่อข้อความในประวัติบิลอย่างเดียว
 *   ควรออกจากคลังแล้ว = ของทุกครั้งที่เลยขั้นเตรียมจัด · ออกไปแล้วจริง = ตัด หัก คืน ของบิลนี้
 *   ตัดเพิ่มได้ไม่เกินส่วนต่าง และไม่เกินของครั้งที่กำลังซ่อม (ตัดค้างครึ่งทางแล้วรันใหม่ = ตัดเฉพาะตัวที่เหลือ)
 */
function _drStockCheck(tenantId, order, plan, round) {
  var scope = _saleStockScope(tenantId), out = {}, entries = 0;
  centralObjects('stock_ledger').forEach(function(l) {
    if (String(l.tenant_id || '') !== scope || String(l.ref_type) !== 'SALES_ORDER' || String(l.ref_id) !== String(order.record_id)) return;
    entries++;
    out[String(l.product_id)] = (out[String(l.product_id)] || 0) - (Number(l.change_qty) || 0);
  });
  var should = {};
  plan.rounds.forEach(function(r) {
    if ([DR_READY, DR_DELIVERING, DR_SHIPPED].indexOf(String(r.status)) === -1) return;
    var n = saleRoundBaseByProduct(plan, r.record_id);
    for (var k in n) should[k] = (should[k] || 0) + n[k];
  });
  var codes = {};
  centralObjects('products').forEach(function(p) { codes[String(p.record_id)] = p.product_code; });
  var need = saleRoundBaseByProduct(plan, round.record_id), due = {}, lines = [];
  Object.keys(need).forEach(function(pid) {
    var qty = Math.max(0, Math.min(need[pid], (should[pid] || 0) - (out[pid] || 0)));
    if (qty > 0) due[pid] = qty;
    // หน่วยฐาน (ชิ้น)
    lines.push({ product: codes[pid] || pid, shouldBeOut: should[pid] || 0, alreadyOut: out[pid] || 0, willCut: qty });
  });
  return { entries: entries, due: due, lines: lines };
}

/** opts: { orderCode?, commit?, allowNegative? } · ไม่ส่ง commit = ดูอย่างเดียว ไม่เขียนอะไร · commit ต้องระบุเลขบิล */
function repairSkippedRounds(tenantId, opts) {
  opts = opts || {};
  var want = String(opts.orderCode || '');
  if (opts.commit && !want) return { success: false, message: 'ซ่อมจริงต้องระบุเลขบิล', found: [], fixed: [], errors: [] };
  if (opts.commit) ensureTenantSheetsCurrent(tenantId);
  var session = { adminUserId: 'repair', username: 'repair', displayName: 'ซ่อมระบบ', role_code: 'super_admin', tenant_id: '' };

  var run = function() {
    var found = [], fixed = [], errors = [];
    var rounds = tenantObjectsIfExists(tenantId, 'delivery_rounds');
    var walked = {};   // บิล → ครั้งที่เคยผ่าน "พร้อมจัดส่ง" ตามโมเดลใหม่
    rounds.forEach(function(r) {
      if (String(r.ready_at || '')) (walked[String(r.order_id)] = walked[String(r.order_id)] || []).push(String(r.record_id));
    });
    rounds.forEach(function(r) {
      var st = String(r.status);
      if (st !== DR_READY && st !== DR_DELIVERING && st !== DR_SHIPPED) return;
      if (String(r.tax_invoice_no || '').trim() || String(r.total || '') !== '') return;
      if (!(walked[String(r.order_id)] || []).some(function(id) { return id !== String(r.record_id); })) return;
      var order = tenantRowById(tenantId, 'sales_orders', r.order_id);
      if (!order || _soStatusOf(order) === 'cancelled') return;
      if (want && String(order.order_code) !== want) return;

      var roundNo = parseInt(r.round_no) || 1;
      var plan = saleDeliveryPlan(tenantId, order);
      var round = _drRoundById(plan, r.record_id);
      var chk = _drStockCheck(tenantId, order, plan, round);
      var needStock = Object.keys(chk.due).length > 0;
      var item = { orderCode: order.order_code, roundNo: roundNo, status: st, needStock: needStock,
        total: deliveryRoundAmounts(tenantId, order, plan, round).total, stock: chk.lines };
      found.push(item);
      // หลักฐานไม่ครบ/ขัดกัน = หยุด ไม่ตัดและไม่ออกใบ (ตัดซ้ำแก้ยากกว่าปล่อยค้าง)
      if (!chk.entries) { errors.push(order.order_code + ': ไม่พบรายการสต็อกของบิลนี้เลย ทั้งที่ครั้งอื่นควรตัดไปแล้ว — ไม่ซ่อม'); return; }
      if (needStock && _drStockWasCut(tenantId, order.record_id, roundNo)) {
        errors.push(order.order_code + ' ครั้งที่ ' + roundNo + ': ประวัติบิลบอกว่าตัดแล้ว แต่บัญชีสต็อกยังไม่ครบ — ไม่ซ่อม ให้ตรวจก่อน'); return;
      }
      if (!opts.commit) return;

      var label = 'ครั้งที่ ' + roundNo + ': ' + DR_STATUS_LABELS[st] + ' (ซ่อมครั้งส่งที่ข้ามขั้นพร้อมจัดส่ง)';
      var log = function(note) {
        logOrderStatus(tenantId, order.record_id, _soStatusOf(order), _soStatusOf(order),
          orderPaymentStatus(order), orderPaymentStatus(order), note, session.displayName, 'ระบบ');
      };
      if (needStock) {
        var mv = applySaleWarehouseStock(tenantId, order, -1, 'บิล ' + order.order_code + ' ครั้งที่ ' + roundNo + ' (ซ่อม: ตัดของที่ตกหล่น)',
          session.adminUserId, { need: chk.due, roundNo: roundNo, allowNegative: opts.allowNegative === true, approvedBy: 'เจ้าของระบบ (รันจาก editor)' });
        if (!mv.success) {
          errors.push(order.order_code + ' ครั้งที่ ' + roundNo + ': ' + mv.message +
            (mv.needNegativeConfirm ? ' — ถ้าของออกจากคลังจริงแล้วและยอมให้สต็อกติดลบ ให้รัน runRepairSkippedRoundAllowNegative' : ''));
          return;
        }
        // เขียนทันที รันซ้ำจะได้ไม่ตัดซ้ำ
        log(['ตัดสต็อกของครั้งนี้ออกจากคลังแล้ว', mv.negativeNote, label].filter(function(x) { return x; }).join(' · '));
        tenantUpdate(tenantId, 'delivery_rounds', round.record_id, { ready_at: nowStr(), updated_at: nowStr(), updated_by: session.displayName });
      }
      var inv = issueRoundInvoices(session, tenantId, order, plan, round);
      if (inv.taxInvoiceNo && !String(order.tax_invoice_no || '').trim()) {
        _updateOrderRow(tenantId, order.record_id, { tax_invoice_no: inv.taxInvoiceNo, tax_invoice_at: nowStr() });
      }
      if (inv.warning) errors.push(order.order_code + ': ' + inv.warning);
      log(inv.changes.concat([label]).join(' · '));
      item.taxInvoiceNo = inv.taxInvoiceNo;
      item.arInvoiceNo = inv.arInvoiceNo;
      fixed.push(item);
    });
    return { success: !errors.length, found: found, fixed: fixed, errors: errors };
  };
  return opts.commit ? _withDocLock(run) : run();
}

/** ดูอย่างเดียว: ทุกตัวแทน มีครั้งส่งไหนตกหล่นบ้าง — ผลอยู่ที่ Execution log */
function runCheckSkippedRounds() {
  centralObjects('tenants').filter(function(t) { return isFlagOn(t.is_active); }).forEach(function(t) {
    try {
      var r = repairSkippedRounds(String(t.tenant_id), {});
      Logger.log(t.tenant_id + ': ' + (r.found.length ? JSON.stringify(r.found) : 'ไม่พบ'));
    } catch (e) { Logger.log(t.tenant_id + ': อ่านไม่ได้ — ' + e); }
  });
}

/** ★ ซ่อมจริง บิลเดียวตาม REPAIR_ROUND ด้านบน (ตัดสต็อก + ออกใบกำกับ + ตั้งลูกหนี้) */
function runRepairSkippedRound() {
  Logger.log(JSON.stringify(repairSkippedRounds(REPAIR_ROUND.tenantId, { orderCode: REPAIR_ROUND.orderCode, commit: true })));
}

/** ★ เหมือนข้างบน แต่ของในคลังไม่พอก็ตัดจนติดลบ — ใช้เมื่อยืนยันแล้วว่าของออกจากคลังไปจริง การกดรันฟังก์ชันนี้คือการอนุมัติ */
function runRepairSkippedRoundAllowNegative() {
  Logger.log(JSON.stringify(repairSkippedRounds(REPAIR_ROUND.tenantId, { orderCode: REPAIR_ROUND.orderCode, commit: true, allowNegative: true })));
}
