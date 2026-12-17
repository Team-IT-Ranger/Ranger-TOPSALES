/**
 * ===================== ที่อยู่ส่งของ (ship-to) + แผนแยกส่ง (split ship) — 16 ธ.ค. 2026 =====================
 * เซลส์ขอ: ร้านสั่ง 1 ใบ แต่ให้ส่ง 2-3 ครั้ง ไปที่อยู่เดียวกันหรือต่างสาขากัน
 *
 * ★ ต่อยอดจากรอบจัดส่ง (48_delivery_rounds.gs) ไม่ได้เขียนระบบแยกส่งชุดที่สอง:
 *     บิล = ข้อตกลงกับลูกค้า (ยอด/ส่วนลด/ภาษี คงเดิม) · รอบ = ของออกจากคลังเมื่อไหร่ ส่งที่ไหน
 *   สิ่งที่เพิ่ม: (1) ทะเบียนที่อยู่ส่งต่อลูกค้า (2) ที่อยู่ส่งบนบิลและบนแต่ละรอบ (3) "แผน" ที่เซลส์วางไว้ตอนเปิดบิล
 *
 * ★★ แผนเก็บแยกตาราง (delivery_plans / delivery_plan_items) ไม่ใช่รอบ "รอคิว" ใน delivery_rounds
 *   รอบจริงมีเอกสาร/สต็อก/ยอดเงินผูกอยู่และมีผู้อ่านเกือบสิบจุด (บัญชี ภาษี รายงาน ใบลดหนี้…) ที่เข้าใจว่า
 *   "รอบทุกแถวคือของที่ออกจริงหรือกำลังจะออก" — เติมสถานะรอคิวเข้าไปแล้วทุกจุดนั้นต้องตามแก้ ลืมที่ไหนยอดเพี้ยนเงียบๆ
 *   แผนจึงอยู่นอกสายนั้น และกลายเป็นรอบจริง "ทีละรอบ" ตอนถึงคิว:
 *     ศูนย์รับงาน (accepted) ──▶ เปิดรอบที่ 1 จากแผนข้อ 1
 *     กด "จัดส่งสำเร็จ" ขณะยังมีของค้าง ──▶ ปิดรอบ · เปิดรอบถัดไปจากแผนข้อถัดไป (ไม่มีแผน = ของค้างทั้งหมดเหมือนเดิม)
 *   → รอบเดินทีละรอบเรียงกัน (เจ้าของระบบเลือก 16 ธ.ค. 2026) ตัดสต็อก/ออกใบกำกับ/ใบแจ้งหนี้ตามรอบด้วยโค้ดเดิมทั้งหมด
 *
 * ★ บรรทัดแผนอ้างด้วย product_id + unit_code ไม่ใช่ record_id ของ order_items — order_items ถูกลบแล้วสร้างใหม่
 *   ทุกครั้งที่แก้ใบ (เจอเรื่องเดียวกันนี้กับ delivery_round_items มาแล้ว)
 * ★ ที่อยู่เป็นภาพนิ่ง (ชื่อ/ที่อยู่/ผู้ติดต่อ/เบอร์) บนบิลและบนรอบ — แก้หรือปิดที่อยู่ในทะเบียนทีหลัง
 *   ต้องไม่ทำให้ใบจัดของ/ใบส่งสินค้าที่พิมพ์ไปแล้วเปลี่ยนความหมาย
 * ★ ใบกำกับภาษี/ใบแจ้งหนี้ยังออกในนามลูกค้า (ผู้ซื้อ) ตามเดิม — ที่อยู่ส่งมีผลกับ "เอกสารที่ไปกับของ" เท่านั้น
 *   (ใบจัดของ · ใบส่งสินค้า · ป้ายพัสดุ) สาขาที่เป็นนิติบุคคลคนละราย (เลขภาษีต่างกัน) ต้องเป็นลูกค้าอีกราย ไม่ใช่ที่อยู่ส่ง
 */

var SHIP_MAX_ROUNDS = 6;
var DP_PENDING = 'pending', DP_USED = 'used', DP_CANCELLED = 'cancelled';
var SHIP_ADDR_MIN = 6;

/* ───────────── ตัวช่วยเล็ก ───────────── */

function _shipTrim(v, max) { var s = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); return max ? s.substring(0, max) : s; }

/** รูปมาตรฐานของที่อยู่ส่ง 1 จุด (ภาพนิ่ง) */
function _shipSnap(o) {
  o = o || {};
  return { id: _shipTrim(o.id, 20), name: _shipTrim(o.name, 120), address: _shipTrim(o.address, 400),
    contact: _shipTrim(o.contact, 120), phone: _shipTrim(o.phone, 40) };
}
function _shipHas(s) { return !!(s && String(s.address || '').trim()); }

/** ที่อยู่ส่งหลักที่บันทึกบนแถวบิล */
function shipOfOrder(order) {
  return _shipSnap({ id: order && order.ship_to_id, name: order && order.ship_to_name, address: order && order.ship_to_address,
    contact: order && order.ship_to_contact, phone: order && order.ship_to_phone });
}
/** ที่อยู่ส่งของแถวรอบ/แถวแผน (ว่าง = ใช้ที่อยู่หลักของบิล) */
function shipOfRow(row) {
  return _shipSnap({ id: row && row.ship_to_id, name: row && row.ship_to_name, address: row && row.ship_to_address,
    contact: row && row.ship_to_contact, phone: row && row.ship_to_phone });
}
/** ที่อยู่ที่ใช้พิมพ์จริงของรอบ: ของรอบเอง → ของบิล (ไม่มีทั้งคู่ = ว่าง ให้ผู้เรียกใช้ที่อยู่ลูกค้าเอง) */
function shipEffectiveForRound(order, round) {
  var r = shipOfRow(round);
  return _shipHas(r) ? r : shipOfOrder(order);
}
/** คอลัมน์ ship_to_* สำหรับเขียนลงแถวบิล/รอบ/แผน */
function shipRowFields(ship, plannedDate) {
  var s = _shipSnap(ship);
  var f = { ship_to_id: s.id, ship_to_name: s.name, ship_to_address: s.address, ship_to_contact: s.contact, ship_to_phone: s.phone };
  if (plannedDate !== undefined) f.planned_date = plannedDate || '';
  return f;
}

function _shipDateOk(v) { return v === undefined || v === null || String(v) === '' || /^\d{4}-\d{2}-\d{2}$/.test(String(v)); }

/* ───────────── ทะเบียนที่อยู่ส่งต่อลูกค้า ───────────── */

function _shipApiRow(r) {
  return { id: String(r.record_id), customerId: String(r.customer_id), name: r.name || '', address: r.address || '',
    contact: r.contact_name || '', phone: r.phone || '', lat: r.lat || '', lng: r.lng || '',
    isDefault: isFlagOn(r.is_default), isActive: isNotOff(r.is_active), note: r.note || '' };
}

/** ที่อยู่ส่งที่ใช้งานอยู่ของลูกค้าทั้งตัวแทน — ไว้ใส่ bootstrap มือถือ (คืน {customerId: [..]}) */
function shipTosByCustomer(tenantId) {
  var out = {};
  centralObjects('customer_ship_tos').forEach(function(r) {
    if (String(r.tenant_id) !== String(tenantId) || !isNotOff(r.is_active)) return;
    var k = String(r.customer_id);
    (out[k] = out[k] || []).push(_shipApiRow(r));
  });
  Object.keys(out).forEach(function(k) {
    out[k].sort(function(a, b) { return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || String(a.name).localeCompare(String(b.name), 'th'); });
  });
  return out;
}

/** แอดมินดูทะเบียนที่อยู่ส่งของลูกค้า 1 ราย (รวมที่ปิดใช้งาน) */
function listCustomerShipTos(session, payload) {
  var err = _requirePermission(session, 'customers', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  var cust = _customerInTenant(payload.customerId, tenantId);
  if (!cust) return { success: false, message: 'ไม่พบลูกค้ารายนี้ในตัวแทนที่เลือก' };
  var rows = centralObjects('customer_ship_tos').filter(function(r) {
    return String(r.customer_id) === String(cust.record_id) && String(r.tenant_id) === String(tenantId);
  }).map(_shipApiRow);
  rows.sort(function(a, b) { return (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0) || (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || String(a.name).localeCompare(String(b.name), 'th'); });
  return { success: true, shipTos: rows, legacyShipTo: cust.ship_to_address || '' };
}

/** เพิ่ม/แก้ที่อยู่ส่ง — payload: { customerId, id?, name, address, contactName?, phone?, isDefault?, note?, tenantId? } */
function saveCustomerShipTo(session, payload) {
  var err = _requirePermission(session, 'customers', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  var cust = _customerInTenant(payload.customerId, tenantId);
  if (!cust) return { success: false, message: 'ไม่พบลูกค้ารายนี้ในตัวแทนที่เลือก' };
  var name = _shipTrim(payload.name, 120), address = _shipTrim(payload.address, 400);
  if (!name) return { success: false, message: 'ตั้งชื่อสาขา/จุดส่งก่อน (เช่น "สาขาบางนา")' };
  if (address.length < SHIP_ADDR_MIN) return { success: false, message: 'ที่อยู่ส่งสั้นเกินไป' };

  return _withDocLock(function() {
    centralSheet('customer_ship_tos'); centralEnsureColumns('customer_ship_tos');
    var now = nowStr(), by = String(session.displayName || session.username || ''), cid = String(cust.record_id);
    var all = centralObjects('customer_ship_tos').filter(function(r) { return String(r.customer_id) === cid && String(r.tenant_id) === String(tenantId); });
    var existing = null;
    if (payload.id) all.forEach(function(r) { if (String(r.record_id) === String(payload.id)) existing = r; });
    if (payload.id && !existing) return { success: false, message: 'ไม่พบที่อยู่ส่งนี้' };
    var dup = all.filter(function(r) { return isNotOff(r.is_active) && (!existing || String(r.record_id) !== String(existing.record_id)) &&
      _shipTrim(r.name).toLowerCase() === name.toLowerCase(); })[0];
    if (dup) return { success: false, message: 'ลูกค้ารายนี้มีจุดส่งชื่อ "' + name + '" อยู่แล้ว' };

    var wantDefault = payload.isDefault === true || payload.isDefault === 'TRUE' || payload.isDefault === 1;
    var fields = { name: name, address: address, contact_name: _shipTrim(payload.contactName, 120), phone: _shipTrim(payload.phone, 40),
      note: _shipTrim(payload.note, 200), is_default: wantDefault ? 'TRUE' : 'FALSE', updated_at: now, updated_by: by };
    var id;
    if (existing) { id = existing.record_id; centralUpdate('customer_ship_tos', id, fields); }
    else {
      id = centralNextId('customer_ship_tos');
      fields.record_id = id; fields.customer_id = cid; fields.tenant_id = String(tenantId); fields.is_active = 'TRUE';
      fields.created_at = now; fields.created_by = by;
      centralAppend('customer_ship_tos', fields);
    }
    // ตั้งค่าเริ่มต้นได้จุดเดียวต่อลูกค้า — ตั้งจุดนี้แล้วต้องปลดจุดอื่น ไม่งั้นแอปเลือกให้ตามลำดับแถวซึ่งเดาไม่ได้
    if (wantDefault) all.forEach(function(r) {
      if (String(r.record_id) !== String(id) && isFlagOn(r.is_default)) centralUpdate('customer_ship_tos', r.record_id, { is_default: 'FALSE', updated_at: now, updated_by: by });
    });
    return { success: true, id: String(id), message: existing ? 'บันทึกที่อยู่ส่งแล้ว' : 'เพิ่มที่อยู่ส่ง "' + name + '" แล้ว' };
  });
}

/** เปิด/ปิดใช้งานที่อยู่ส่ง (ไม่ลบ — บิลเก่าอ้างชื่อ/ที่อยู่เป็นภาพนิ่งอยู่แล้ว แต่ประวัติควรยังเปิดดูได้) */
function setCustomerShipToActive(session, payload) {
  var err = _requirePermission(session, 'customers', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  var row = null;
  centralObjects('customer_ship_tos').forEach(function(r) { if (String(r.record_id) === String(payload.id)) row = r; });
  if (!row || String(row.tenant_id) !== String(tenantId)) return { success: false, message: 'ไม่พบที่อยู่ส่งนี้' };
  var on = payload.active === true || payload.active === 'TRUE' || payload.active === 1 || payload.active === '1';
  centralUpdate('customer_ship_tos', row.record_id, { is_active: on ? 'TRUE' : 'FALSE', is_default: on ? row.is_default : 'FALSE',
    updated_at: nowStr(), updated_by: String(session.displayName || session.username || '') });
  return { success: true, message: on ? 'เปิดใช้งานที่อยู่ส่งแล้ว' : 'ปิดใช้งานที่อยู่ส่งแล้ว' };
}

/* ───────────── รับค่าจากหน้าจอ → ที่อยู่ส่ง (ตรวจก่อน เขียนทีหลัง) ───────────── */

/**
 * spec: { id } เลือกจากทะเบียน · { name, address, contact, phone, saveToCustomer } พิมพ์เฉพาะกิจ · ว่าง = ไม่ระบุ
 * คืน { success, ship } โดย ship = null ถ้าไม่ได้ระบุ
 * ★ ยังไม่เขียนทะเบียนตรงนี้ (saveToCustomer เป็นแค่ธง `_save`) — ตรวจทั้งใบให้ผ่านก่อนแล้ว shipCommitRegistry ค่อยเขียน
 *   ไม่งั้นบิลที่ถูกปฏิเสธทีหลังทิ้งที่อยู่ค้างในทะเบียนของร้านไว้
 */
function shipToResolve(tenantId, customerId, spec) {
  if (!spec || typeof spec !== 'object') return { success: true, ship: null };
  var id = _shipTrim(spec.id);
  if (id) {
    var row = null;
    centralObjects('customer_ship_tos').forEach(function(r) { if (String(r.record_id) === id) row = r; });
    if (!row || !isNotOff(row.is_active)) return { success: false, message: 'ไม่พบที่อยู่ส่งนี้ หรือถูกปิดใช้งานแล้ว' };
    if (String(row.tenant_id) !== String(tenantId) || (customerId && String(customerId) !== '0' && String(row.customer_id) !== String(customerId))) {
      return { success: false, message: 'ที่อยู่ส่งนี้ไม่ใช่ของลูกค้ารายนี้' };
    }
    return { success: true, ship: _shipSnap({ id: row.record_id, name: row.name, address: row.address, contact: row.contact_name, phone: row.phone }) };
  }
  var addr = _shipTrim(spec.address, 400);
  if (!addr) return { success: true, ship: null };
  if (addr.length < SHIP_ADDR_MIN) return { success: false, message: 'ที่อยู่ส่งสั้นเกินไป' };
  var ship = _shipSnap({ id: '', name: spec.name, address: addr, contact: spec.contact, phone: spec.phone });
  if (spec.saveToCustomer && customerId && String(customerId) !== '0') {
    if (!ship.name) return { success: false, message: 'ตั้งชื่อสาขา/จุดส่งก่อนบันทึกเป็นที่อยู่ของร้าน' };
    ship._save = { customerId: String(customerId), tenantId: String(tenantId) };
  }
  return { success: true, ship: ship };
}

/** เขียนที่อยู่เฉพาะกิจที่ขอให้จำไว้ลงทะเบียน แล้วใส่ id กลับเข้า ship (เรียกหลังตรวจครบแล้วเท่านั้น) */
function shipCommitRegistry(ship, actor) {
  if (!ship || !ship._save) return ship;
  var now = nowStr();
  centralSheet('customer_ship_tos'); centralEnsureColumns('customer_ship_tos');
  var dup = null;
  centralObjects('customer_ship_tos').forEach(function(r) {
    if (String(r.customer_id) === ship._save.customerId && isNotOff(r.is_active) && _shipTrim(r.name).toLowerCase() === ship.name.toLowerCase() &&
      _shipTrim(r.address) === ship.address) dup = r;
  });
  if (dup) { ship.id = String(dup.record_id); }
  else {
    var id = centralNextId('customer_ship_tos');
    centralAppend('customer_ship_tos', { record_id: id, customer_id: ship._save.customerId, tenant_id: ship._save.tenantId, name: ship.name,
      address: ship.address, contact_name: ship.contact, phone: ship.phone, is_default: 'FALSE', is_active: 'TRUE',
      created_at: now, created_by: String(actor || ''), updated_at: now, updated_by: String(actor || '') });
    ship.id = String(id);
  }
  delete ship._save;
  return ship;
}

/* ───────────── แผนแยกส่ง ───────────── */

function _planKey(productId, unitCode) { return String(productId) + '|' + normUnitCode(unitCode); }

/**
 * ตรวจแผนที่เซลส์ส่งมาเทียบกับรายการที่คิดราคาแล้ว
 * items: [{ productId, unitCode, qty }] (สินค้าที่คิดเงิน ไม่รวมของแถม)
 * planSpec: [{ shipTo?, plannedDate?, note?, lines: [{ productId, unitCode, qty }] }]  — ว่าง/ไม่ส่ง = ไม่แยก
 * ★ ผลรวมต่อบรรทัดของทุกรอบต้อง "เท่ากับ" จำนวนที่สั่งเป๊ะ — แผนที่ไม่ครบแล้วปล่อยผ่านจะกลายเป็นของที่ไม่มีรอบไหนส่ง
 *   ซึ่งมองเห็นยากกว่าปฏิเสธตอนบันทึกมาก
 */
function shipPlanValidate(tenantId, customerId, items, planSpec) {
  if (planSpec === undefined || planSpec === null || (Array.isArray(planSpec) && !planSpec.length)) return { success: true, plan: [] };
  if (!Array.isArray(planSpec)) return { success: false, message: 'แผนแยกส่งไม่ถูกต้อง' };
  if (planSpec.length < 2) return { success: false, message: 'แยกส่งต้องมีอย่างน้อย 2 รอบ (ส่งรอบเดียวไม่ต้องใช้แผน)' };
  if (planSpec.length > SHIP_MAX_ROUNDS) return { success: false, message: 'แยกส่งได้ไม่เกิน ' + SHIP_MAX_ROUNDS + ' รอบ' };

  var want = {}, unitOf = {};
  (items || []).forEach(function(it) {
    var k = _planKey(it.productId, it.unitCode);
    want[k] = (want[k] || 0) + (parseFloat(it.qty) || 0); unitOf[k] = it.unitCode;
  });
  var got = {}, out = [];
  for (var i = 0; i < planSpec.length; i++) {
    var r = planSpec[i] || {}, lines = [], byKey = {};
    (r.lines || []).forEach(function(l) {
      var q = parseFloat(String(l.qty === undefined || l.qty === null || l.qty === '' ? 0 : l.qty).replace(/,/g, ''));
      if (isNaN(q) || q < 0) { byKey.__bad = true; return; }
      if (!(q > 0)) return;
      var k = _planKey(l.productId, l.unitCode);
      if (!(k in want)) { byKey.__unknown = true; return; }
      byKey[k] = (byKey[k] || 0) + q;
    });
    if (byKey.__bad) return { success: false, message: 'จำนวนที่แยกส่งต้องเป็นตัวเลขไม่ติดลบ (รอบที่ ' + (i + 1) + ')' };
    if (byKey.__unknown) return { success: false, message: 'รอบที่ ' + (i + 1) + ' มีสินค้าที่ไม่อยู่ในบิล' };
    Object.keys(byKey).forEach(function(k) {
      got[k] = (got[k] || 0) + byKey[k];
      var p = k.split('|');
      lines.push({ productId: p[0], unitCode: unitOf[k], qty: byKey[k] });
    });
    if (!lines.length) return { success: false, message: 'รอบที่ ' + (i + 1) + ' ไม่มีสินค้า — ลบรอบนี้ออก หรือใส่จำนวนอย่างน้อย 1 รายการ' };
    if (!_shipDateOk(r.plannedDate)) return { success: false, message: 'วันนัดส่งรอบที่ ' + (i + 1) + ' ต้องเป็นรูปแบบ yyyy-MM-dd' };
    var rs = shipToResolve(tenantId, customerId, r.shipTo);
    if (!rs.success) return { success: false, message: 'รอบที่ ' + (i + 1) + ': ' + rs.message };
    out.push({ seq: i + 1, ship: rs.ship, plannedDate: r.plannedDate ? String(r.plannedDate) : '', note: _shipTrim(r.note, 200), lines: lines });
  }
  var keys = Object.keys(want);
  for (var j = 0; j < keys.length; j++) {
    if (Math.abs((got[keys[j]] || 0) - want[keys[j]]) > 0.0001) {
      return { success: false, message: 'จำนวนที่แยกส่งรวมกันทุกรอบต้องเท่ากับที่สั่ง (ตรวจสินค้ารหัส ' + keys[j].split('|')[0] + ': สั่ง ' + want[keys[j]] + ' · แยกไว้ ' + (got[keys[j]] || 0) + ')' };
    }
  }
  return { success: true, plan: out };
}

/** ตรวจที่อยู่ส่งหลัก + แผน ในคราวเดียว (ยังไม่เขียนอะไร) */
function shipPrepare(tenantId, customerId, items, payload) {
  payload = payload || {};
  var s = shipToResolve(tenantId, customerId, payload.shipTo);
  if (!s.success) return s;
  var p = shipPlanValidate(tenantId, customerId, items, payload.splitPlan);
  if (!p.success) return p;
  return { success: true, ship: s.ship, plan: p.plan };
}

/** เอาไปใส่ในแถวบิลที่กำลังเขียน — เรียกหลัง shipCommitRegistry เพื่อให้ ship_to_id เป็นของจริง */
function shipOrderFields(prep) {
  var f = shipRowFields(prep && prep.ship);
  f.plan_rounds = (prep && prep.plan && prep.plan.length) ? prep.plan.length : '';
  return f;
}

/** ลงทะเบียนที่อยู่เฉพาะกิจที่ขอจำไว้ (ทั้งของบิลและของแต่ละรอบ) · เรียกก่อนเขียนแถวบิล */
function shipCommitAll(prep, actor) {
  if (!prep) return prep;
  if (prep.ship) shipCommitRegistry(prep.ship, actor);
  (prep.plan || []).forEach(function(r) { if (r.ship) shipCommitRegistry(r.ship, actor); });
  return prep;
}

/** เขียนแผนของบิล — prep.plan ว่าง = ล้างแผน
 *  ★ ความเร็ว (18 ธ.ค. 2026 — เซลส์แจ้งว่ากดบันทึกแล้วช้ามาก): บน Apps Script แต่ละการอ่าน/เขียนชีตราว 0.3-0.5 วินาที
 *    รุ่นแรกเขียนทีละรอบ (หารหมายเลข + append + appendMany ต่อรอบ = ~4 ชุดคำสั่ง × จำนวนรอบ) และลบของเดิมทุกครั้งทั้งที่เป็นบิลใหม่
 *    (deleteRowsWhere อ่านทั้งตาราง ซึ่งโตตามทุกบิลที่เคยแยกส่ง) → ตอนนี้ เขียน "ก้อนเดียวต่อตาราง" จำนวนครั้งที่แตะชีตคงที่ไม่ขึ้นกับจำนวนรอบ
 *    และข้ามการลบเมื่อไม่มีแผนเดิมให้ลบ (hadPlan=false: บิลใหม่ / ใบที่ไม่เคยมีแผน)
 *  hadPlan: true = บิลนี้เคยมีแผนอยู่ ต้องลบของเดิมก่อน · ไม่ส่ง = ถือว่ามี (ปลอดภัยไว้ก่อน) */
function shipWritePlan(tenantId, orderId, plan, actor, hadPlan) {
  if (hadPlan !== false) {
    deleteRowsWhere(tenantSheet(tenantId, 'delivery_plan_items'), 'order_id', orderId);
    deleteRowsWhere(tenantSheet(tenantId, 'delivery_plans'), 'order_id', orderId);
  }
  if (!plan || !plan.length) return;
  var now = nowStr(), base = tenantNextId(tenantId, 'delivery_plans');
  var planRows = [], itemRows = [];
  plan.forEach(function(r, i) {
    var pid = base + i;
    var row = shipRowFields(r.ship, r.plannedDate);
    row.record_id = pid; row.order_id = orderId; row.seq = r.seq; row.status = DP_PENDING; row.note = r.note || '';
    row.round_id = ''; row.created_at = now; row.created_by = String(actor || '');
    planRows.push(row);
    r.lines.forEach(function(l) { itemRows.push({ plan_id: pid, order_id: orderId, product_id: l.productId, unit_code: l.unitCode, qty: l.qty }); });
  });
  tenantAppendMany(tenantId, 'delivery_plans', planRows);
  tenantAppendMany(tenantId, 'delivery_plan_items', itemRows);
}

/** แผนทั้งหมดของบิลพร้อมบรรทัด เรียงตามลำดับ · อ่านเฉพาะเมื่อบิลมีธง plan_rounds */
function shipPlansOf(tenantId, order) {
  if (!(parseInt(order && order.plan_rounds) > 0)) return [];
  var plans = tenantRowsWhere(tenantId, 'delivery_plans', 'order_id', order.record_id);
  if (!plans.length) return [];
  var its = tenantRowsWhere(tenantId, 'delivery_plan_items', 'order_id', order.record_id);
  var byPlan = {};
  its.forEach(function(it) { (byPlan[String(it.plan_id)] = byPlan[String(it.plan_id)] || []).push(it); });
  plans.forEach(function(p) { p.items = byPlan[String(p.record_id)] || []; });
  plans.sort(function(a, b) { return (parseInt(a.seq) || 0) - (parseInt(b.seq) || 0); });
  return plans;
}

/**
 * แจกจำนวนในแผนลงบรรทัดบิลจริง โดยไม่เกินที่เหลือของแต่ละบรรทัด
 * cands: [{ itemId, productId, unitCode, factor }] · remaining: { itemId: จำนวนที่ยังส่งได้ } (ถูกหักตามที่แจกไป)
 * ★ แผนอาจไม่ตรงกับบิลแล้ว (ศูนย์แก้รายการ/ส่งไปไม่เท่าที่วางไว้) — จึง "ตัดให้พอดี" ไม่ใช่ปฏิเสธ
 *   ส่วนที่แผนไม่ครอบคลุมยังเป็นของค้างส่งตามปกติ แล้วรอบถัดไปรับไป ไม่หาย
 */
function shipAllocate(planItems, cands, remaining) {
  var got = {};
  (planItems || []).forEach(function(pl) {
    var need = parseFloat(pl.qty) || 0, k = _planKey(pl.product_id, pl.unit_code);
    cands.forEach(function(c) {
      if (need <= 0.0001 || _planKey(c.productId, c.unitCode) !== k) return;
      var rem = remaining[String(c.itemId)] || 0, take = Math.min(need, rem);
      if (take > 0.0001) { got[String(c.itemId)] = (got[String(c.itemId)] || 0) + take; remaining[String(c.itemId)] = rem - take; need -= take; }
    });
  });
  var lines = [];
  cands.forEach(function(c) {
    var q = got[String(c.itemId)];
    if (q > 0.0001) lines.push({ itemId: c.itemId, productId: c.productId, unitCode: c.unitCode, factor: c.factor, qty: q });
  });
  return lines;
}

function _shipMarkPlan(tenantId, planId, status, roundId) {
  tenantUpdate(tenantId, 'delivery_plans', planId, { status: status, round_id: roundId || '' });
}

/**
 * ศูนย์กดรับงาน → ถ้าเซลส์วางแผนแยกส่งไว้ เปิดรอบที่ 1 ตามแผนข้อแรกที่ยังมีของให้ส่ง
 * คืน null = ไม่มีแผน/ไม่ต้องทำอะไร (บิลเดินทางเดิมทั้งใบ)
 * ★ ของแถมไปกับรอบแรกทั้งหมด — แผนของเซลส์พูดถึงแต่สินค้าที่คิดเงิน และลูกค้าควรได้ของแถมพร้อมการส่งครั้งแรก
 */
function shipMaterializeFirstRound(tenantId, order, by) {
  if (!(parseInt(order.plan_rounds) > 0) || saleOrderHasRounds(order)) return null;
  var plans = shipPlansOf(tenantId, order).filter(function(p) { return String(p.status) === DP_PENDING; });
  if (!plans.length) return null;
  var items = tenantRowsWhere(tenantId, 'order_items', 'order_id', order.record_id);
  var cands = [], remaining = {}, frees = [];
  items.forEach(function(it) {
    var c = { itemId: it.record_id, productId: String(it.product_id), unitCode: it.unit_code || '', factor: _drLineFactor(it) };
    if (String(it.is_free) === '1') { frees.push({ itemId: it.record_id, productId: c.productId, unitCode: c.unitCode, factor: c.factor, qty: parseFloat(it.qty) || 0 }); return; }
    cands.push(c); remaining[String(it.record_id)] = parseFloat(it.qty) || 0;
  });
  for (var i = 0; i < plans.length; i++) {
    var lines = shipAllocate(plans[i].items, cands, remaining);
    if (!lines.length) { _shipMarkPlan(tenantId, plans[i].record_id, DP_CANCELLED); continue; }   // ของในแผนข้อนี้ไม่เหลือแล้ว (ศูนย์แก้รายการ)
    frees.forEach(function(f) { if (f.qty > 0) lines.push(f); });
    var ship = shipOfRow(plans[i]);
    var extra = shipRowFields(_shipHas(ship) ? ship : shipOfOrder(order), plans[i].planned_date || '');
    var opened = _drOpenRound(tenantId, order, 1, lines, by, extra);
    _shipMarkPlan(tenantId, plans[i].record_id, DP_USED, opened.id);
    return { opened: opened, planCount: plans.length, shipName: extra.ship_to_name || '' };
  }
  return null;
}

/**
 * จะเปิดรอบถัดไป (หลังรอบปัจจุบันส่งสำเร็จ) — ถ้ามีแผนข้อที่ยังรออยู่ ใช้ตามแผน ไม่ใช่ของค้างทั้งหมดรวดเดียว
 * rest: [{ itemId, productId, unitCode, factor, qty }] ของที่ยังไม่ได้ส่งหลังรอบนี้
 * คืน null = ไม่มีแผนเหลือ → ผู้เรียกใช้ของค้างทั้งหมดตามเดิม
 */
function shipPlanNextRound(tenantId, order, rest) {
  if (!(parseInt(order.plan_rounds) > 0)) return null;
  var plans = shipPlansOf(tenantId, order).filter(function(p) { return String(p.status) === DP_PENDING; });
  var cands = rest.map(function(r) { return { itemId: r.itemId, productId: r.productId, unitCode: r.unitCode, factor: r.factor }; });
  var remaining = {};
  rest.forEach(function(r) { remaining[String(r.itemId)] = r.qty; });
  for (var i = 0; i < plans.length; i++) {
    var rem2 = {}; Object.keys(remaining).forEach(function(k) { rem2[k] = remaining[k]; });
    var lines = shipAllocate(plans[i].items, cands, rem2);
    if (!lines.length) { _shipMarkPlan(tenantId, plans[i].record_id, DP_CANCELLED); continue; }
    var ship = shipOfRow(plans[i]);
    return { planId: plans[i].record_id, lines: lines,
      extra: shipRowFields(_shipHas(ship) ? ship : shipOfOrder(order), plans[i].planned_date || '') };
  }
  return null;
}

/** ศูนย์แก้รายการหลังรับงาน → รอบที่ถูกล้างต้องคืนแผนให้กลับมาเป็น "รอ" แล้วเปิดรอบที่ 1 ใหม่ตามแผน */
function shipResetPlansAfterRoundsCleared(tenantId, order) {
  if (!(parseInt(order.plan_rounds) > 0)) return;
  shipPlansOf(tenantId, order).forEach(function(p) {
    if (String(p.status) !== DP_PENDING) _shipMarkPlan(tenantId, p.record_id, DP_PENDING);
  });
}

/* ───────────── หน้าตาที่ส่งให้หน้าจอ ───────────── */

/** แผนของบิล → รูปที่หน้าจอใช้ (แอดมิน/มือถือ) · productMap: { productId: product row } */
function shipPlanView(tenantId, order, productMap) {
  var out = [];
  shipPlansOf(tenantId, order).forEach(function(p) {
    var ship = shipOfRow(p);
    out.push({ id: String(p.record_id), seq: parseInt(p.seq) || 0, status: String(p.status || ''), roundId: p.round_id || '',
      shipTo: ship, inheritsShipTo: !_shipHas(ship), plannedDate: String(p.planned_date || '').substring(0, 10), note: p.note || '',
      lines: p.items.map(function(it) {
        var pr = (productMap || {})[String(it.product_id)] || {};
        return { productId: String(it.product_id), productCode: pr.product_code || '', productName: pr.name || '',
          unitCode: it.unit_code || '', qty: parseFloat(it.qty) || 0 };
      }) });
  });
  return out;
}

/* ───────────── ศูนย์แก้ที่อยู่ส่ง / แผน จากหน้าแอดมิน ───────────── */

var SHIP_EDITABLE_STATUSES = ['draft', 'confirmed', 'pending_delivery', 'accepted', 'ready_to_ship', 'delivering'];

/**
 * เปลี่ยนที่อยู่ส่งของ "ทั้งบิล" · "รอบที่ยังไม่ส่ง" · หรือ "แผนข้อที่ยังรอ"
 * payload: { id (บิล), target: 'order'|'round'|'plan', targetId?, shipTo: {id}|{name,address,contact,phone,saveToCustomer}|null(ล้าง) }
 * ★ เปลี่ยนที่อยู่บิลแล้ว รอบที่ยังไม่ส่งซึ่งใช้ที่อยู่เดิมอยู่ตามไปด้วย — ไม่งั้นแก้ที่บิลแล้วใบส่งสินค้ายังพิมพ์ที่อยู่เก่า
 */
function saveOrderShipTo(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);
  return _withDocLock(function() {
    var order = tenantRowById(tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    var st = _soStatusOf(order);
    if (SHIP_EDITABLE_STATUSES.indexOf(st) === -1) return { success: false, message: 'บิลที่ ' + (SO_STATUS_LABELS[st] || st) + ' แล้วเปลี่ยนที่อยู่ส่งไม่ได้' };
    var rs = shipToResolve(tenantId, order.customer_id, payload.shipTo);
    if (!rs.success) return rs;
    var ship = rs.ship ? shipCommitRegistry(rs.ship, session.displayName || session.username) : null;
    var by = String(session.displayName || session.username || ''), now = nowStr(), what = '';
    var target = String(payload.target || 'order');

    if (target === 'order') {
      var old = shipOfOrder(order);
      _updateOrderRow(tenantId, order.record_id, Object.assign(shipRowFields(ship), { updated_at: now, updated_by: String(session.adminUserId || '') }));
      // รอบที่ยังไม่ส่ง + ใช้ที่อยู่หลักเดิมอยู่ (หรือยังว่าง) ให้ตามไปด้วย
      if (saleOrderHasRounds(order)) {
        _drRoundsOf(tenantId, order.record_id).forEach(function(r) {
          if (String(r.status) !== DR_OPEN) return;
          var rs0 = shipOfRow(r);
          if (!_shipHas(rs0) || rs0.address === old.address) tenantUpdate(tenantId, 'delivery_rounds', r.record_id, shipRowFields(ship));
        });
      }
      what = 'ที่อยู่ส่งของบิล';
    } else if (target === 'round') {
      var rd = null;
      _drRoundsOf(tenantId, order.record_id).forEach(function(r) { if (String(r.record_id) === String(payload.targetId)) rd = r; });
      if (!rd) return { success: false, message: 'ไม่พบรอบจัดส่งนี้' };
      if (String(rd.status) !== DR_OPEN) return { success: false, message: 'รอบที่ส่งแล้ว/ยกเลิกแล้วเปลี่ยนที่อยู่ไม่ได้ (ใบที่พิมพ์ไปแล้วอ้างที่อยู่เดิม)' };
      tenantUpdate(tenantId, 'delivery_rounds', rd.record_id, Object.assign(shipRowFields(ship), { updated_at: now, updated_by: by }));
      what = 'ที่อยู่ส่งของรอบที่ ' + rd.round_no;
    } else if (target === 'plan') {
      var pl = null;
      shipPlansOf(tenantId, order).forEach(function(p) { if (String(p.record_id) === String(payload.targetId)) pl = p; });
      if (!pl) return { success: false, message: 'ไม่พบแผนข้อนี้' };
      if (String(pl.status) !== DP_PENDING) return { success: false, message: 'แผนข้อนี้เปิดเป็นรอบจริงแล้ว — ไปแก้ที่รอบนั้น' };
      tenantUpdate(tenantId, 'delivery_plans', pl.record_id, shipRowFields(ship));
      what = 'ที่อยู่ส่งของแผนรอบที่ ' + pl.seq;
    } else return { success: false, message: 'ระบุเป้าหมายไม่ถูกต้อง' };

    logOrderStatus(tenantId, order.record_id, st, st, orderPaymentStatus(order), orderPaymentStatus(order),
      'เปลี่ยน' + what + ': ' + (ship ? ((ship.name ? ship.name + ' · ' : '') + ship.address) : '(ล้าง — ใช้ที่อยู่ตามร้าน)'), by, _adminRoleLabel(session));
    return { success: true, shipTo: ship || _shipSnap({}), message: 'บันทึก' + what + 'แล้ว' };
  });
}

/**
 * ศูนย์วาง/แก้/ล้าง "แผนแยกส่ง" ของบิล (ใช้เมื่อเซลส์ไม่ได้วางไว้ หรือวางผิด)
 * payload: { id, splitPlan: [...] } · splitPlan ว่าง = ล้างแผน (ส่งทั้งใบตามเดิม)
 * ★ ทำได้ก่อนส่งของออกไปแล้วเท่านั้น และถ้าบิลรับงานแล้ว (มีรอบเปิดอยู่) ต้องยังไม่มีรอบไหนส่งสำเร็จ
 *   รอบที่ยังไม่ส่งถูกล้างแล้วเปิดใหม่ตามแผนใหม่ (เหมือนตอนแก้รายการ) · เลย "รับงาน" ไปแล้ว (ตัดสต็อก/ออกใบกำกับ) ต้องถอยขั้นก่อน
 */
function saveDeliveryPlan(session, payload) {
  var err = _requirePermission(session, 'sales', 'edit'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  ensureTenantSheetsCurrent(tenantId);
  return _withDocLock(function() {
    var order = tenantRowById(tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    if (String(order.fulfillment_type) === 'immediate') return { success: false, message: 'บิลขายจากรถส่งของไปแล้วตั้งแต่เปิดบิล แยกส่งไม่ได้' };
    var st = _soStatusOf(order);
    if (['confirmed', 'pending_delivery', 'accepted'].indexOf(st) === -1) {
      return { success: false, message: 'วางแผนแยกส่งได้เฉพาะบิลที่ "รออนุมัติ" หรือ "อนุมัติ/เตรียมจัดส่ง" (ตอนนี้ ' + (SO_STATUS_LABELS[st] || st) + ') — ถอยขั้นกลับมาก่อนถ้าจะแก้' };
    }
    var cleared = false;
    if (saleOrderHasRounds(order)) {
      var dp = saleDeliveryPlan(tenantId, order);
      if (dp.lines.some(function(l) { return l.shipped > 0.0001; })) return { success: false, message: 'บิลนี้ส่งของไปแล้วบางส่วน แก้แผนไม่ได้ — ที่เหลือจัดการที่รอบปัจจุบัน' };
      // รอบที่ออกใบกำกับ/ใบแจ้งหนี้ไปแล้ว (เกิดได้เมื่อถอยจากพร้อมจัดส่ง) ลบไม่ได้ — ใบที่ออกไปแล้วจะกลายเป็นเศษที่ไม่อ้างอะไร
      if (dp.rounds.some(function(r) { return String(r.tax_invoice_no || '').trim() || String(r.ar_invoice_no || '').trim(); })) {
        return { success: false, message: 'รอบจัดส่งของใบนี้ออกใบกำกับภาษี/ใบแจ้งหนี้ไปแล้ว แก้แผนไม่ได้ — ต้องให้ฝ่ายบัญชียกเลิกใบนั้นก่อน' };
      }
      cleared = true;
    } else if (String(order.tax_invoice_no || '').trim()) {
      return { success: false, message: 'ใบนี้ออกใบกำกับภาษีเต็มจำนวนไปแล้ว (' + order.tax_invoice_no + ') แยกส่งไม่ได้ — ต้องให้ฝ่ายบัญชียกเลิกใบกำกับนั้นก่อน' };
    }
    var items = tenantRowsWhere(tenantId, 'order_items', 'order_id', order.record_id)
      .filter(function(it) { return String(it.is_free) !== '1'; })
      .map(function(it) { return { productId: String(it.product_id), unitCode: it.unit_code, qty: parseFloat(it.qty) || 0 }; });
    var v = shipPlanValidate(tenantId, order.customer_id, items, payload.splitPlan);
    if (!v.success) return v;

    var by = String(session.displayName || session.username || ''), now = nowStr();
    shipCommitAll(v, by);
    if (cleared) {
      deleteRowsWhere(tenantSheet(tenantId, 'delivery_round_items'), 'order_id', order.record_id);
      deleteRowsWhere(tenantSheet(tenantId, 'delivery_rounds'), 'order_id', order.record_id);
      order.ship_round_no = '';
    }
    shipWritePlan(tenantId, order.record_id, v.plan, by, parseInt(order.plan_rounds) > 0);
    order.plan_rounds = v.plan.length || '';
    var fields = { plan_rounds: v.plan.length || '', updated_at: now, updated_by: String(session.adminUserId || '') };
    if (cleared) { fields.ship_round_no = ''; fields.backorder_lines = 0; }
    var note = v.plan.length ? 'วางแผนแยกส่ง ' + v.plan.length + ' รอบ' : 'ล้างแผนแยกส่ง (ส่งทั้งใบ)';
    if (st === 'accepted' && v.plan.length) {
      var mat = shipMaterializeFirstRound(tenantId, order, by);
      if (mat) {
        order.ship_round_no = 1;
        var hint = _drOrderHintFields(saleDeliveryPlan(tenantId, order));
        for (var hk in hint) fields[hk] = hint[hk];
        note += ' · เปิดรอบที่ 1' + (mat.shipName ? ' (ส่งที่ ' + mat.shipName + ')' : '');
      }
    }
    _updateOrderRow(tenantId, order.record_id, fields);
    if (st === 'accepted') syncSaleReservations(tenantId, order, st);
    logOrderStatus(tenantId, order.record_id, st, st, orderPaymentStatus(order), orderPaymentStatus(order), note, by, _adminRoleLabel(session));
    return { success: true, rounds: v.plan.length, message: note };
  });
}
