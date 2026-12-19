/**
 * เงินของบิลขาย = ชุดเดียว (19 ธ.ค. 2026 — เจ้าของระบบ: "ระบบขาดตอนเป็นต่อนๆ ทำให้คนทำงานงง")
 *
 * ปัญหาเดิม: รับเงินได้สองที่และไม่รู้จักกัน — ปุ่มบนหน้าบิลแก้แค่แถวบิล (ไม่ลงบัญชี ไม่ลดลูกหนี้)
 * ส่วนหน้าลูกหนี้ลดลูกหนี้และลงบัญชีแต่ไม่กลับมาบอกบิล · บิลเดียวกันจึง "จ่ายแล้ว" หน้าหนึ่งและ "ค้าง" อีกหน้าได้
 *
 * ★ กติกา: **บิลที่ตั้งหนี้แล้ว (มีใบแจ้งหนี้) เงินทุกบาทต้องเป็นใบรับเงิน (ar_receipts)**
 *   แล้วสะท้อนกลับมาที่แถวบิลด้วย `syncBillFromInvoices` · บิลที่ยังไม่ตั้งหนี้/ขายสด ทำงานเหมือนเดิมทุกอย่าง
 * ★★ ยอดเก่าที่สองฝั่งไม่ตรงกัน **ไม่แก้เอง** — ผู้ทำบัญชีอาจลงมือไว้นอกระบบแล้ว ลงซ้ำ = นับสองรอบ
 *   ผังเอกสารชี้ให้เห็น แล้วคนเลือกเองว่าจะ "ออกใบรับเงิน" หรือ "ปรับยอดบนบิลให้ตรงใบรับเงิน" (syncBillMoney)
 */

/** ใบแจ้งหนี้ที่ยังมีผลของบิลหนึ่งใบ — เทียบสมุดด้วยเสมอ (record_id ของบิลซ้ำข้ามตัวแทนได้) */
function _billInvoices(tenantId, orderId) {
  var book = _normBook(tenantId);
  return centralObjects('ar_invoices').filter(function(iv) {
    return String(iv.sales_order_id || '') === String(orderId) && String(orderId) !== '' && _normBook(iv.tenant_id) === book &&
      String(iv.status) !== 'void' && String(iv.status) !== 'voided';
  }).sort(function(a, b) { return (parseInt(a.record_id) || 0) - (parseInt(b.record_id) || 0); });
}

/** สรุปเงินของบิล — นิยามเดียวที่ผังเอกสาร ตัวรับเงิน และตัวปรับยอดใช้ร่วมกัน */
function billMoney(order, invs) {
  var total = _money(Number(order.total) || 0), billPaid = _money(Number(order.paid_amount) || 0);
  var m = { total: total, hasInvoices: invs.length > 0, invoiced: 0, credited: 0, debited: 0, received: 0, outstanding: 0, overpaid: 0, billPaid: billPaid };
  invs.forEach(function(iv) {
    var left = arInvoiceOutstanding(iv);
    m.invoiced = _money(m.invoiced + (Number(iv.total) || 0));
    m.credited = _money(m.credited + (Number(iv.credited_amount) || 0));
    m.debited = _money(m.debited + (Number(iv.debited_amount) || 0));
    m.received = _money(m.received + (Number(iv.received_amount) || 0));
    if (left > 0.009) m.outstanding = _money(m.outstanding + left);
    else if (left < -0.009) m.overpaid = _money(m.overpaid - left);   // รับไว้เกินยอดหลังลดหนี้ = ต้องคืนร้าน
  });
  m.uninvoiced = m.hasInvoices ? _money(Math.max(0, total - m.invoiced)) : total;
  m.surplus = m.hasInvoices && billPaid - m.received > 0.009 ? _money(billPaid - m.received) : 0;   // บนบิลมากกว่าใบรับเงิน
  m.behind = m.hasInvoices && m.received - billPaid > 0.009 ? _money(m.received - billPaid) : 0;    // ใบรับเงินมากกว่าบนบิล
  return m;
}

/**
 * เขียนยอดจากใบแจ้งหนี้กลับลงแถวบิล — **ผู้เรียกต้องถือ lock มาแล้ว**
 * opts: { note, voidedAmount (ยอดใบรับเงินที่เพิ่งยกเลิก), forceExact (ปรับให้เท่าใบรับเงินเป๊ะ) }
 * ★ ไม่เคยลดยอดที่บันทึกไว้บนบิลเองถ้ายอดนั้นมากกว่าใบรับเงิน (อาจเป็นเงินที่รับก่อนมีระบบนี้) — มีแต่ forceExact ที่คนกดเอง
 */
function syncBillFromInvoices(tenantId, orderId, session, opts) {
  opts = opts || {};
  if (!tenantId || !orderId) return null;
  var invs = _billInvoices(tenantId, orderId);
  if (!invs.length && !opts.forceExact) return null;
  ensureTenantSheetsCurrent(tenantId);
  var order = tenantRowById(tenantId, 'sales_orders', orderId);
  if (!order || String(order.status) === 'cancelled') return null;
  var m = billMoney(order, invs), old = m.billPaid, paid;
  if (opts.forceExact) paid = m.received;
  else if (opts.voidedAmount) paid = old <= m.received + opts.voidedAmount + 0.009 ? m.received : old;
  else paid = Math.max(old, m.received);
  paid = _money(paid);
  var due = _money(m.total + m.debited - m.credited);
  var pay = paid <= 0.009 ? PAY_UNPAID : ((paid >= due - 0.009 && m.uninvoiced <= 0.009) ? PAY_PAID : PAY_PARTIAL);
  var fromPay = orderPaymentStatus(order), fields = {}, changes = [];
  if (Math.abs(paid - old) > 0.009) { fields.paid_amount = paid; changes.push('ยอดรับบนบิล ' + paid.toLocaleString()); }
  if (pay !== fromPay) {
    fields.payment_status = pay;
    fields.paid_at = pay === PAY_UNPAID ? '' : (String(order.paid_at || '') || nowStr());
    changes.push(SO_PAYMENT_LABELS[fromPay] + ' → ' + SO_PAYMENT_LABELS[pay]);
  }
  if (paid > 0.009) {
    var iss = issueSaleDocNos(tenantId, order, ['receipt']);
    for (var k in iss.fields) fields[k] = iss.fields[k];
    iss.issued.forEach(function(t) { changes.push('ออก' + t); });
  }
  if (!Object.keys(fields).length) return { changed: false, paid: old, paymentStatus: fromPay };
  fields.updated_at = nowStr();
  fields.updated_by = String((session && (session.adminUserId || session.username)) || 'system');
  if (!_updateOrderRow(tenantId, order.record_id, fields)) return null;
  logOrderStatus(tenantId, order.record_id, _soStatusOf(order), _soStatusOf(order), fromPay, pay,
    [opts.note || '', changes.join(' · ')].filter(function(x) { return x; }).join(' — '),
    (session && (session.displayName || session.username)) || 'system', session ? _adminRoleLabel(session) : '');
  return { changed: true, paid: paid, paymentStatus: pay };
}

/** สะท้อนยอดลงทุกบิลที่ใบแจ้งหนี้ชุดนี้อ้างถึง — ล้มเหลวไม่ย้อนเอกสารเงิน (ลงบัญชีไปแล้ว) คืนคำเตือนแทน */
function _syncBillsOfInvoices(invoices, session, opts) {
  var seen = {}, warn = [];
  invoices.forEach(function(x) {
    var iv = x.inv;
    if (!iv || !iv.sales_order_id) return;
    var tid = String(iv.tenant_id || '') || (typeof OWNER_TENANT_ID !== 'undefined' ? OWNER_TENANT_ID : '');
    var key = tid + '|' + iv.sales_order_id;
    if (!seen[key]) seen[key] = { tenantId: tid, orderId: iv.sales_order_id, amount: 0 };
    seen[key].amount = _money(seen[key].amount + (Number(x.amount) || 0));
  });
  Object.keys(seen).forEach(function(k) {
    var s = seen[k];
    try {
      var o = { note: opts.note };
      if (opts.voided) o.voidedAmount = s.amount;
      syncBillFromInvoices(s.tenantId, s.orderId, session, o);
    } catch (e) {
      Logger.log('syncBillFromInvoices ' + k + ': ' + e);
      warn.push('บันทึกเงินแล้ว แต่ปรับยอดบนบิลไม่สำเร็จ — เปิดผังเอกสารแล้วกดปรับยอดให้ตรง');
    }
  });
  return warn.join(' ');
}

function _billGate(session, payload) {
  var err = _requirePermission(session, 'accounting', 'edit'); if (err) return { error: err };
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { error: { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' } };
  var book = _bookScope(session, payload);
  var blocked = _arBookGate(tenantId, book); if (blocked) return { error: blocked };
  ensureTenantSheetsCurrent(tenantId);
  return { tenantId: tenantId, book: book };
}

/* จ่ายลงใบที่ครบกำหนดก่อน (แล้วค่อยเลขน้อยก่อน) — บิลแยกส่งมีใบแจ้งหนี้หลายใบ คนรับเงินไม่ควรต้องแบ่งเอง */
function _allocateOldestFirst(invs, amount) {
  var left = amount, out = [];
  invs.slice().sort(function(a, b) {
    return String(_dOnly(a.due_date)).localeCompare(String(_dOnly(b.due_date))) || ((parseInt(a.record_id) || 0) - (parseInt(b.record_id) || 0));
  }).forEach(function(iv) {
    var o = arInvoiceOutstanding(iv);
    if (left <= 0.009 || !(o > 0.009)) return;
    var a = _money(Math.min(o, left));
    out.push({ invoiceId: String(iv.record_id), amount: a });
    left = _money(left - a);
  });
  return out;
}

/** รับชำระจากหน้าบิล (บิลที่ตั้งหนี้แล้ว) — payload { id, amount, method, receiptDate?, bankAccount?, note? } */
function receiveBillPayment(session, payload) {
  payload = payload || {};
  var g = _billGate(session, payload); if (g.error) return g.error;
  return _withDocLock(function() {
    var order = tenantRowById(g.tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    if (String(order.status) === 'cancelled') return { success: false, message: 'บิลนี้ถูกยกเลิกแล้ว' };
    var invs = _billInvoices(g.tenantId, order.record_id);
    if (!invs.length) return { success: false, message: 'บิลนี้ยังไม่ได้ตั้งหนี้ (ยังไม่มีใบแจ้งหนี้)' };
    var m = billMoney(order, invs), amount = _money(_numOrNull(payload.amount));
    if (m.surplus > 0) return { success: false, message: 'บิลนี้มีเงินที่บันทึกไว้บนบิล ' + m.surplus.toLocaleString() + ' บาท ซึ่งยังไม่มีใบรับเงิน — จัดการยอดนี้ที่ผังเอกสารก่อน (กันลงรับซ้ำ)' };
    if (!(amount > 0)) return { success: false, message: 'ยอดรับต้องมากกว่า 0' };
    if (amount > m.outstanding + 0.009) return { success: false, message: 'รับได้ไม่เกิน ' + m.outstanding.toLocaleString() + ' บาท (ยอดค้างตามใบแจ้งหนี้)' };
    return _receiveArPaymentCore(session, { customerId: order.customer_id, receiptDate: payload.receiptDate, method: payload.method,
      bankAccount: payload.bankAccount, note: payload.note, allocations: _allocateOldestFirst(invs, amount) }, g.book);
  });
}

/** ยกเลิกใบรับเงิน (บันทึกผิด) = กลับรายการ ไม่ลบแถว — payload { id, reason, voidDate? } */
function voidArReceipt(session, payload) {
  var err = _requirePermission(session, 'accounting', 'edit'); if (err) return err;
  payload = payload || {};
  var reason = String(payload.reason || '').trim();
  if (!reason) return { success: false, message: 'ต้องระบุเหตุผลที่ยกเลิกใบรับเงิน' };
  return _withDocLock(function() {
    var book = _bookScope(session, payload);
    var rc = _findById('ar_receipts', payload.id);
    if (!rc || !_inBook(rc, book)) return { success: false, message: 'ไม่พบใบรับเงินนี้' };
    if (String(rc.status) === 'voided') return { success: false, message: 'ใบรับเงินนี้ถูกยกเลิกไปแล้ว' };
    var j = rc.journal_id ? _findById('gl_journals', rc.journal_id) : null;
    if (j && String(j.status) === 'posted') {
      var rev = _reverseJournalCore(session, rc.journal_id, 'ยกเลิกใบรับเงิน ' + rc.receipt_no + ' — ' + reason, payload.voidDate);
      if (!rev.success) return rev;
    }
    centralEnsureColumns('ar_receipts');
    centralUpdate('ar_receipts', rc.record_id, { status: 'voided', voided_at: nowStr(), void_reason: reason });
    var touched = [];
    centralObjects('ar_receipt_allocations').filter(function(a) { return String(a.receipt_id) === String(rc.record_id); }).forEach(function(a) {
      var iv = _findById('ar_invoices', a.invoice_id);
      if (!iv) return;
      var amt = Number(a.amount) || 0, recv = _money(Math.max(0, (Number(iv.received_amount) || 0) - amt));
      var patch = { received_amount: recv };
      if (String(iv.status) !== 'void' && String(iv.status) !== 'voided') {
        var left = _money((Number(iv.total) || 0) + (Number(iv.debited_amount) || 0) - recv - (Number(iv.credited_amount) || 0));
        patch.status = left <= 0.009 ? (recv > 0.009 ? 'paid' : 'credited') : (recv > 0.009 ? 'partial' : 'open');
      }
      centralUpdate('ar_invoices', iv.record_id, patch);
      touched.push({ inv: iv, amount: amt });
    });
    var warn = _syncBillsOfInvoices(touched, session, { note: 'ยกเลิกใบรับเงิน ' + rc.receipt_no + ' — ' + reason, voided: true });
    return { success: true, receiptNo: rc.receipt_no, warning: warn || undefined,
      message: 'ยกเลิกใบรับเงิน ' + rc.receipt_no + ' แล้ว — ยอดค้างและบัญชีกลับเป็นก่อนรับ' };
  });
}

/** ใบรับเงินของใบแจ้งหนี้ใบหนึ่ง — ใช้ที่หน้าลูกหนี้ (รวมใบที่กรอกเอง ไม่ผูกบิลขาย) */
function listArReceipts(session, payload) {
  var err = _requirePermission(session, 'accounting', 'view'); if (err) return err;
  payload = payload || {};
  var iv = _findById('ar_invoices', payload.invoiceId);
  if (!iv || !_inBook(iv, _bookScope(session, payload))) return { success: false, message: 'ไม่พบใบแจ้งหนี้นี้' };
  return { success: true, data: receiptsOfInvoices([iv]) };
}

/** ใบรับเงินทุกใบ (รวมที่ยกเลิกแล้ว) ที่จ่ายเข้าใบแจ้งหนี้ชุดนี้ · amount = ส่วนที่ลงใบชุดนี้ */
function receiptsOfInvoices(invs) {
  var ids = {}, byReceipt = {};
  invs.forEach(function(iv) { ids[String(iv.record_id)] = 1; });
  centralObjects('ar_receipt_allocations').forEach(function(a) {
    if (!ids[String(a.invoice_id)]) return;
    byReceipt[String(a.receipt_id)] = _money((byReceipt[String(a.receipt_id)] || 0) + (Number(a.amount) || 0));
  });
  return centralObjects('ar_receipts').filter(function(r) { return byReceipt[String(r.record_id)] !== undefined; }).map(function(r) {
    return { id: r.record_id, receiptNo: r.receipt_no, date: _dOnly(r.receipt_date), at: safeDateStr(r.created_at), method: r.method || '',
      amount: byReceipt[String(r.record_id)], receiptTotal: Number(r.amount) || 0, status: String(r.status || ''), voidReason: r.void_reason || '' };
  });
}

/**
 * ปรับยอดที่สองฝั่งไม่ตรงกันของบิลเก่า — **คนกดเองเท่านั้น**
 * payload { id, mode: 'postReceipt' (ออกใบรับเงินให้ยอดบนบิลที่ยังไม่ลงบัญชี) | 'useReceipts' (ปรับยอดบนบิลให้เท่าใบรับเงิน), method?, receiptDate? }
 */
function syncBillMoney(session, payload) {
  payload = payload || {};
  var g = _billGate(session, payload); if (g.error) return g.error;
  var mode = String(payload.mode || '');
  if (mode !== 'postReceipt' && mode !== 'useReceipts') return { success: false, message: 'ไม่ทราบวิธีปรับยอด' };
  return _withDocLock(function() {
    var order = tenantRowById(g.tenantId, 'sales_orders', payload.id);
    if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };
    var invs = _billInvoices(g.tenantId, order.record_id);
    if (!invs.length) return { success: false, message: 'บิลนี้ยังไม่ได้ตั้งหนี้' };
    var m = billMoney(order, invs);
    if (mode === 'useReceipts') {
      if (!(m.surplus > 0 || m.behind > 0)) return { success: false, message: 'ยอดบนบิลตรงกับใบรับเงินอยู่แล้ว' };
      syncBillFromInvoices(g.tenantId, order.record_id, session, { forceExact: true, note: 'ปรับยอดบนบิลให้ตรงกับใบรับเงิน (เดิม ' + m.billPaid.toLocaleString() + ')' });
      return { success: true, message: 'ปรับยอดรับบนบิลเป็น ' + m.received.toLocaleString() + ' บาท ตามใบรับเงิน' };
    }
    if (!(m.surplus > 0)) return { success: false, message: 'ไม่มีเงินบนบิลที่ค้างออกใบรับเงิน' };
    var amount = _money(Math.min(m.surplus, m.outstanding));
    if (!(amount > 0)) return { success: false, message: 'ใบแจ้งหนี้ของบิลนี้ไม่มียอดค้างแล้ว — ออกใบรับเงินเพิ่มไม่ได้' };
    return _receiveArPaymentCore(session, { customerId: order.customer_id, receiptDate: payload.receiptDate || _dOnly(order.paid_at) || undefined,
      method: payload.method, note: payload.note || 'ลงรับย้อนหลังตามยอดที่บันทึกไว้บนบิล', allocations: _allocateOldestFirst(invs, amount) }, g.book);
  });
}
