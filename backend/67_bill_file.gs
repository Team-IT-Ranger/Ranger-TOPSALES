/**
 * ผังเอกสาร — ทุกอย่างของบิลขายหนึ่งใบในคำขอเดียว (19 ธ.ค. 2026)
 * ตอบสี่คำถามที่เดิมต้องเปิด 6 เมนูถึงจะรู้: อยู่ขั้นไหน · ต้องทำอะไรต่อ · ค้างเงินเท่าไร · ออกเอกสารอะไรไปแล้วบ้าง
 *
 * ★ อ่านอย่างเดียว ไม่เขียนอะไรเลย · ไม่ใช่แหล่งความจริงใหม่ ประกอบจากตารางเดิมล้วนๆ
 * ★★ ตารางกลางทุกตัวต้องกรองด้วย "สมุด + เลขบิล" คู่กัน — record_id ของบิลซ้ำข้ามตัวแทนได้
 */
function getSalesOrderFile(session, payload) {
  var err = _requirePermission(session, 'sales', 'view'); if (err) return err;
  payload = payload || {};
  var tenantId = _salesTenantId(session, payload);
  if (!tenantId) return { success: false, message: 'กรุณาระบุตัวแทนจำหน่าย' };
  var order = tenantRowById(tenantId, 'sales_orders', payload.id);
  if (!order) return { success: false, message: 'ไม่พบบิลขายนี้' };

  var book = _normBook(tenantId), oid = String(order.record_id);
  var ofBill = function(r) { return String(r.sales_order_id || '') === oid && _normBook(r.tenant_id) === book; };
  var allInv = centralObjects('ar_invoices').filter(ofBill);
  var invs = allInv.filter(function(iv) { return String(iv.status) !== 'void' && String(iv.status) !== 'voided'; });
  var credits = centralObjects('ar_credit_notes').filter(ofBill);
  var debits = centralObjects('ar_debit_notes').filter(ofBill);
  var returns = centralObjects('goods_returns').filter(ofBill);
  var receipts = allInv.length ? receiptsOfInvoices(allInv) : [];
  var plan = saleOrderHasRounds(order) ? saleDeliveryPlan(tenantId, order) : null;
  var log = orderStatusLog(tenantId, order.record_id);
  var status = _soStatusOf(order);
  var m = billMoney(order, invs);
  var customer = null;
  centralObjects('customers').forEach(function(c) { if (String(c.record_id) === String(order.customer_id)) customer = c; });
  var isCredit = isCreditPayment(order.payment_method);
  var cashReturned = 0;
  if (!m.hasInvoices) credits.forEach(function(n) { if (String(n.status) !== 'voided' && String(n.status) !== 'void') cashReturned = _money(cashReturned + (Number(n.total) || 0)); });

  /* ── เอกสารเรียงตามเวลา ── */
  var rows = [];
  var add = function(at, date, level, kind, title, docs, amount, extra) {
    var r = { at: String(at || date || ''), date: String(date || at || '').substring(0, 10), level: level, kind: kind, title: title,
      docs: docs.filter(function(d) { return d && d.no; }), amount: amount === undefined ? null : amount };
    for (var k in (extra || {})) r[k] = extra[k];
    rows.push(r);
  };
  var dead = function(s) { return String(s) === 'voided' || String(s) === 'void' || String(s) === 'cancelled'; };
  var created = safeDateStr(order.created_at) || safeDateStr(order.sale_date);
  add(created, safeDateStr(order.sale_date) || created, 0, 'order', 'เปิดบิล', [{ no: order.order_code }], Number(order.total) || 0);
  var seenReceiptNo = false;
  log.forEach(function(h) {
    if (h.from !== h.to) {
      if (h.to === SO_ACCEPTED && h.from !== SO_READY && h.from !== SO_DELIVERING) add(h.at, h.at, 0, 'status', 'ศูนย์รับงาน', [], null, { by: h.by });
      else if (!plan && (h.to === SO_READY || h.to === SO_DELIVERING || h.to === SO_COMPLETED)) add(h.at, h.at, 0, 'ship', h.toLabel, [], null, { by: h.by });
      else if (h.to === SO_REJECTED) add(h.at, h.at, 0, 'status', 'ปฏิเสธการขาย', [], null, { by: h.by, note: h.note });
      else if (h.to === SO_CANCELLED) add(h.at, h.at, 0, 'cancel', 'ยกเลิกบิล', [], null, { by: h.by, note: h.note });
    }
    // เงินที่บันทึกบนบิลตรงๆ (ขายสด/ยังไม่ตั้งหนี้) — บิลที่ตั้งหนี้แล้วเห็นเป็นใบรับเงินอยู่แล้ว ไม่ซ้ำสองแถว
    if (!m.hasInvoices && h.fromPayment !== h.toPayment && h.toPayment) add(h.at, h.at, 0, 'billpay', 'การเงินบนบิล: ' + h.toPaymentLabel, [], null, { by: h.by });
  });
  if (!plan) {
    if (order.picking_no || order.delivery_order_no) add(safeDateStr(order.picking_at) || safeDateStr(order.delivery_order_at), '', 1, 'docs', 'ใบจัดของ / ใบส่งสินค้า',
      [{ no: order.picking_no }, { no: order.delivery_order_no }]);
  } else {
    plan.rounds.forEach(function(r) {
      var at = safeDateStr(r.shipped_at) || safeDateStr(r.delivering_at) || safeDateStr(r.ready_at) || safeDateStr(r.created_at);
      var st = String(r.status);
      add(at, '', 0, 'round', 'ครั้งที่ ' + r.round_no + ' — ' + (DR_STATUS_LABELS[st] || st), [{ no: r.picking_no }, { no: r.delivery_order_no }],
        r.total === '' || r.total === undefined || !Number(r.total) ? null : Number(r.total), { roundId: r.record_id, voided: st === DR_CANCELLED });
      if (r.tax_invoice_no) add(safeDateStr(r.tax_invoice_at) || safeDateStr(r.ready_at) || at, '', 1, 'tax', 'ใบกำกับภาษี ครั้งที่ ' + r.round_no, [{ no: r.tax_invoice_no }], Number(r.total) || null, { roundId: r.record_id });
    });
  }
  if (order.tax_invoice_no) add(safeDateStr(order.tax_invoice_at), '', 1, 'tax', 'ใบกำกับภาษี', [{ no: order.tax_invoice_no }], Number(order.total) || 0);
  allInv.forEach(function(iv) {
    add(safeDateStr(iv.created_at), _dOnly(iv.invoice_date), 1, 'invoice', 'ตั้งหนี้ (ใบแจ้งหนี้) ครบกำหนด ' + _dOnly(iv.due_date),
      [{ no: iv.invoice_no }], Number(iv.total) || 0, { voided: dead(iv.status) });
  });
  returns.forEach(function(g) {
    add(safeDateStr(g.created_at), _dOnly(g.return_date), 1, 'return', 'ร้านคืนของ' + (g.reason ? ' — ' + g.reason : ''), [{ no: g.return_no }], null,
      { id: g.record_id, voided: dead(g.status) });
  });
  credits.forEach(function(n) {
    add(safeDateStr(n.created_at), _dOnly(n.credit_date), 2, 'credit', 'ใบลดหนี้' + (n.reason ? ' — ' + n.reason : ''), [{ no: n.credit_note_no }],
      -(Number(n.total) || 0), { id: n.record_id, voided: dead(n.status) });
  });
  debits.forEach(function(n) {
    add(safeDateStr(n.created_at), _dOnly(n.credit_date), 2, 'debit', 'ใบเพิ่มหนี้' + (n.reason ? ' — ' + n.reason : ''), [{ no: n.debit_note_no }],
      Number(n.total) || 0, { id: n.record_id, voided: dead(n.status) });
  });
  receipts.forEach(function(r) {
    add(r.at, r.date, 1, 'receipt', 'รับชำระ (' + (r.method === 'cash' ? 'เงินสด' : r.method === 'cheque' ? 'เช็ค' : 'โอน') + ')' + (r.voidReason ? ' — ยกเลิก: ' + r.voidReason : ''),
      [{ no: r.receiptNo }], r.amount, { id: r.id, voided: r.status === 'voided' });
    seenReceiptNo = true;
  });
  if (order.receipt_no) add(safeDateStr(order.receipt_at), '', 1, 'rc', 'ออกใบเสร็จรับเงินของบิล', [{ no: order.receipt_no }]);
  if (invs.length) {
    var invIds = {}; invs.forEach(function(iv) { invIds[String(iv.record_id)] = 1; });
    var noteIds = {};
    centralObjects('billing_note_items').forEach(function(it) { if (invIds[String(it.invoice_id)]) noteIds[String(it.note_id)] = 1; });
    centralObjects('billing_notes').filter(function(b) { return noteIds[String(b.record_id)]; }).forEach(function(b) {
      add(safeDateStr(b.created_at), _dOnly(b.note_date), 1, 'billing', 'วางบิล', [{ no: b.note_no }], null, { voided: dead(b.status) });
    });
  }
  // แถวที่ไม่รู้เวลา (บิลเก่า) อยู่ตามลำดับที่ใส่ ต่อจากแถวก่อนหน้า — เรียงแบบคงลำดับเดิมเมื่อเวลาเท่ากัน
  var lastAt = created;
  rows.forEach(function(r, i) { r._i = i; if (!r.at) r.at = lastAt; else lastAt = r.at; if (!r.date) r.date = r.at.substring(0, 10); });
  // วันที่บนเอกสารเป็นหลัก (ที่คนอ่านเห็น) — ใบที่คีย์ย้อนหลังต้องไปอยู่ตามวันที่ของมัน ไม่ใช่ตามเวลาที่กด
  rows.sort(function(a, b) { return a.date.localeCompare(b.date) || a.at.localeCompare(b.at) || a._i - b._i; });
  rows.forEach(function(r) { delete r._i; });

  /* ── ขั้นตอน 5 ขั้น ── */
  var cancelled = status === SO_CANCELLED, rejected = status === SO_REJECTED;
  var rounds = plan ? plan.rounds.filter(function(r) { return String(r.status) !== DR_CANCELLED; }) : [];
  var shippedN = rounds.filter(function(r) { return String(r.status) === DR_SHIPPED; }).length;
  var unplanned = plan ? plan.lines.reduce(function(s, l) { return s + (l.outstanding > 0.0001 ? 1 : 0); }, 0) : 0;
  var shipped = status === SO_COMPLETED;
  var taxedN = rounds.filter(function(r) { return !!r.tax_invoice_no; }).length;
  var taxDone = plan ? (rounds.length > 0 && taxedN === rounds.length && !unplanned) : !!order.tax_invoice_no;
  var pay = orderPaymentStatus(order);
  var cashSaleSettled = !isCredit && !m.hasInvoices && pay === PAY_PAID;
  var moneyDone = m.hasInvoices ? (m.outstanding <= 0.009 && m.uninvoiced <= 0.009 && !m.surplus && !m.overpaid) : cashSaleSettled;
  var st = function(key, label, state, note) { return { key: key, label: label, state: state, note: note }; };
  var approved = [SO_ACCEPTED, SO_READY, SO_DELIVERING, SO_COMPLETED].indexOf(status) !== -1;
  var stages = [
    st('sale', 'สั่งขาย', approved ? 'done' : 'now', approved ? 'รับงานแล้ว' : (SO_STATUS_LABELS[status] || status)),
    st('ship', 'ส่งของ', shipped ? 'done' : (approved ? 'now' : 'wait'), plan ? shippedN + ' จาก ' + rounds.length + ' ครั้ง' : (shipped ? 'ส่งแล้ว' : approved ? SO_STATUS_LABELS[status] : 'ยังไม่ถึง')),
    st('tax', 'ใบกำกับ', taxDone ? 'done' : ((plan ? taxedN > 0 : approved) ? 'now' : 'wait'), plan ? taxedN + ' จาก ' + rounds.length + ' ครั้ง' : (order.tax_invoice_no ? 'ออกแล้ว' : 'ยังไม่ออก')),
    st('money', 'เก็บเงิน', moneyDone ? 'done' : ((m.hasInvoices || pay !== PAY_UNPAID) ? 'now' : 'wait'), moneyDone ? 'ครบ' : (pay === PAY_PARTIAL ? 'บางส่วน' : m.hasInvoices ? 'ค้าง' : SO_PAYMENT_LABELS[pay])),
    st('close', 'ปิดบิล', shipped && moneyDone && taxDone ? 'done' : 'wait', shipped && moneyDone && taxDone ? 'จบแล้ว' : 'ยังไม่ถึง')
  ];
  if (cancelled || rejected) stages.forEach(function(s) { s.state = 'off'; });

  /* ── ต้องทำอะไรต่อ (เรื่องของก่อน แล้วเรื่องเงิน) ── */
  var next = [];
  if (cancelled) next.push({ text: 'บิลนี้ถูกยกเลิกแล้ว ไม่ต้องทำอะไรต่อ', action: '' });
  else if (rejected) next.push({ text: 'ศูนย์ปฏิเสธการขาย — แก้แล้วส่งใหม่ หรือปล่อยไว้', action: '' });
  else {
    if (status === SO_DRAFT) next.push({ text: 'รอพนักงานขายยืนยันใบ', action: '' });
    else if (status === SO_CONFIRMED || status === SO_PENDING) next.push({ text: 'รอศูนย์กดรับงาน', action: 'items', label: 'ไปกดรับงาน' });
    else if (plan) {
      var first = function(s) { return rounds.filter(function(r) { return String(r.status) === s; })[0]; };
      var r1 = first(DR_OPEN), r2 = first(DR_READY), r3 = first(DR_DELIVERING);
      if (r3) next.push({ text: 'ครั้งที่ ' + r3.round_no + ' ถึงร้านแล้วให้กด "จัดส่งสำเร็จ"', action: 'round', roundId: r3.record_id, label: 'ไปที่ครั้งที่ ' + r3.round_no });
      if (r2) next.push({ text: 'ครั้งที่ ' + r2.round_no + ' ของออกจากร้านแล้วให้กด "กำลังจัดส่ง"', action: 'round', roundId: r2.record_id, label: 'ไปที่ครั้งที่ ' + r2.round_no });
      if (r1) next.push({ text: 'จัดของครั้งที่ ' + r1.round_no + ' แล้วกด "พร้อมจัดส่ง"', action: 'round', roundId: r1.record_id, label: 'ไปที่ครั้งที่ ' + r1.round_no });
      if (unplanned) next.push({ text: 'ยังมีของ ' + unplanned + ' รายการที่ไม่ได้จัดเข้าครั้งส่ง — เพิ่มครั้งส่ง', action: 'ship', label: 'ไปแท็บการจัดส่ง' });
    } else if (status === SO_ACCEPTED) next.push({ text: 'จัดของแล้วกด "พร้อมจัดส่ง"', action: 'items', label: 'ไปเลื่อนสถานะ' });
    else if (status === SO_READY) next.push({ text: 'ของออกจากร้านแล้วให้กด "กำลังจัดส่ง"', action: 'items', label: 'ไปเลื่อนสถานะ' });
    else if (status === SO_DELIVERING) next.push({ text: 'ของถึงร้านแล้วให้กด "จัดส่งสำเร็จ"', action: 'items', label: 'ไปเลื่อนสถานะ' });

    if (m.hasInvoices && m.outstanding > 0.009) {
      var due = invs.filter(function(iv) { return arInvoiceOutstanding(iv) > 0.009; }).map(function(iv) { return _dOnly(iv.due_date); }).sort()[0] || '';
      next.push({ text: 'เก็บเงิน ค้าง ' + m.outstanding.toLocaleString() + ' บาท' + (due ? ' (ครบกำหนด ' + due + (due < _todayStr() ? ' — เลยกำหนดแล้ว' : '') + ')' : ''), action: 'receive', label: 'รับชำระเงิน' });
    } else if (!m.hasInvoices && !isCredit && pay !== PAY_PAID && approved) {
      next.push({ text: 'ยังไม่ได้บันทึกรับเงินสดของบิลนี้', action: 'items', label: 'ไปบันทึกรับเงิน' });
    }
    if (shipped && !taxDone) next.push({ text: 'ส่งของแล้วแต่ยังไม่มีเลขใบกำกับภาษี — กด "พิมพ์เอกสาร" → ใบกำกับภาษี เพื่อออกเลข', action: '' });
    if (!next.length) next.push({ text: shipped && moneyDone ? 'บิลนี้จบครบแล้ว ไม่มีอะไรต้องทำ' : 'ไม่มีงานค้างที่ต้องกดตอนนี้', action: '' });
  }

  /* ── เรื่องที่ต้องระวัง ── */
  var problems = [];
  if (m.surplus > 0) problems.push({ kind: 'surplus', amount: m.surplus,
    text: 'บนบิลบันทึกว่ารับเงินแล้ว ' + m.billPaid.toLocaleString() + ' บาท แต่มีใบรับเงิน (ในบัญชี) ' + m.received.toLocaleString() + ' บาท — ต่างกัน ' + m.surplus.toLocaleString() });
  if (m.behind > 0) problems.push({ kind: 'behind', amount: m.behind,
    text: 'มีใบรับเงินรวม ' + m.received.toLocaleString() + ' บาท แต่บนบิลแสดง ' + m.billPaid.toLocaleString() + ' บาท' });
  if (m.overpaid > 0) problems.push({ kind: 'overpaid', amount: m.overpaid,
    text: 'รับเงินเกินยอดหลังลดหนี้ ' + m.overpaid.toLocaleString() + ' บาท — ต้องคืนเงินให้ร้าน (ระบบยังไม่มีใบคืนเงิน บันทึกการคืนนอกระบบและแจ้งฝ่ายบัญชี)' });
  if (!cancelled && isCredit && (shipped || (plan && shippedN > 0)) && !m.hasInvoices) problems.push({ kind: 'noinvoice',
    text: 'ส่งของแล้วแต่บิลเครดิตนี้ยังไม่ได้ตั้งหนี้ — ออกใบแจ้งหนี้ที่เมนู ลูกหนี้' });

  return {
    success: true,
    order: { id: order.record_id, code: order.order_code, customer: customer ? customerFullName(customer) : '', total: m.total,
      paymentMethod: order.payment_method || '', isCredit: isCredit, status: status, statusLabel: SO_STATUS_LABELS[status] || status,
      paymentStatus: pay, hasRounds: !!plan },
    money: { total: m.total, invoiced: m.invoiced, uninvoiced: m.uninvoiced, credited: _money(m.credited + cashReturned), debited: m.debited,
      received: m.hasInvoices ? m.received : m.billPaid, outstanding: m.hasInvoices ? m.outstanding : (isCredit ? _money(Math.max(0, m.total - m.billPaid)) : 0),
      hasInvoices: m.hasInvoices, surplus: m.surplus, behind: m.behind, overpaid: m.overpaid },
    stages: stages, next: next, problems: problems, rows: rows,
    canCancel: !cancelled && !m.hasInvoices
  };
}
