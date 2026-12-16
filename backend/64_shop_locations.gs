/**
 * ===================== พิกัดร้านค้า (16 ธ.ค. 2026 — ใช้กับ "ร้านใกล้ฉัน" ในแอปมือถือ) =====================
 * ไฟล์ร้านต้นทางมีพิกัดแค่ 138 จาก 2,040 ร้าน จึงเติมสองทาง (เจ้าของระบบเลือกทั้งคู่):
 *  (ก) ย้อนหลังจากพิกัดตอนเปิดบิลและเช็คอิน — รันใน Apps Script editor: previewFillShopLocations → ตรวจในแท็บ
 *      `customer_location_preview` (แก้ช่อง use ได้) → applyFillShopLocations
 *  (ข) พนักงานกด "บันทึกพิกัดร้านนี้" ตอนอยู่หน้าร้าน (action saveShopLocation)
 * ★ ทุกการเขียนพิกัดลง `customer_location_log` พร้อมค่าเดิม — เขียนผิดแล้วย้อนได้
 * ★ ย้อนหลังเขียนเฉพาะร้านที่ยังไม่มีพิกัด ไม่ทับของที่คนบันทึกไว้
 */
var SHOPLOC_LOG = 'customer_location_log';
var SHOPLOC_PREVIEW = 'customer_location_preview';
var SHOPLOC_MAX_ACCURACY_M = 100;   // GPS หยาบกว่านี้ไม่รับ (ในอาคารมักได้หลายร้อยเมตร)

function _shopPoint(lat, lng) {
  var a = Number(lat), b = Number(lng);
  return isFinite(a) && isFinite(b) && a >= 5.5 && a <= 20.7 && b >= 97.2 && b <= 105.8 ? { lat: a, lng: b } : null;   // กรอบประเทศไทย ตัด 0,0 และพิกัดเพี้ยน
}
function _shopDistM(p, q) {
  var R = 6371000, d = Math.PI / 180;
  var x = Math.sin((q.lat - p.lat) * d / 2), y = Math.sin((q.lng - p.lng) * d / 2);
  return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(p.lat * d) * Math.cos(q.lat * d) * y * y));
}

function saveShopLocation(user, payload) {
  payload = payload || {};
  var point = _shopPoint(payload.lat, payload.lng);
  if (!point) return { success: false, message: 'พิกัดไม่ถูกต้อง ลองจับใหม่อีกครั้ง' };
  var acc = Number(payload.accuracy);
  if (!(acc > 0 && acc <= SHOPLOC_MAX_ACCURACY_M)) return { success: false, message: 'สัญญาณ GPS ยังไม่แม่นพอ — ออกไปที่โล่งแล้วลองใหม่' };

  return _withDocLock(function() {
    var cust = null;
    centralObjects('customers').forEach(function(c) {
      if (String(c.record_id) === String(payload.customerId) && String(c.tenant_id) === String(user.tenantId)) cust = c;
    });
    if (!cust) return { success: false, message: 'ไม่พบร้านนี้' };
    var old = _shopPoint(cust.lat, cust.lng);
    if (old && !payload.overwrite) {
      return { success: false, needConfirm: true, message: 'ร้านนี้มีพิกัดอยู่แล้ว (ห่างจากจุดที่คุณยืน ' + Math.round(_shopDistM(old, point)) + ' เมตร) — ใช้ตำแหน่งใหม่แทนไหม' };
    }
    centralSheet(SHOPLOC_LOG);
    centralEnsureColumns(SHOPLOC_LOG);
    centralAppend(SHOPLOC_LOG, {
      record_id: centralNextId(SHOPLOC_LOG), customer_id: cust.record_id, tenant_id: user.tenantId,
      lat: point.lat, lng: point.lng, accuracy: Math.round(acc), old_lat: cust.lat || '', old_lng: cust.lng || '',
      source: 'staff', by_line_user_id: user.lineUserId, by_name: user.name || '', created_at: nowStr()
    });
    centralUpdate('customers', cust.record_id, { lat: point.lat, lng: point.lng, updated_at: nowStr(), updated_by: 'gps:' + user.lineUserId });
    cacheClear('bootstrap', user.lineUserId);
    return { success: true, lat: point.lat, lng: point.lng };
  });
}

/* เลือกจุดที่มีเพื่อนบ้านใกล้กันมากที่สุด (≤150 ม.) แล้วเฉลี่ยเฉพาะกลุ่มนั้น — บิลใบเดียวที่คีย์จากที่อื่นไม่ดึงจุดให้เพี้ยน */
function _shopCluster(pts) {
  var best = [];
  pts.forEach(function(p) {
    var near = pts.filter(function(q) { return _shopDistM(p, q) <= 150; });
    if (near.length > best.length) best = near;
  });
  var days = {}, lat = 0, lng = 0;
  best.forEach(function(p) { days[p.day] = 1; lat += p.lat; lng += p.lng; });
  return { lat: Math.round(lat / best.length * 1e6) / 1e6, lng: Math.round(lng / best.length * 1e6) / 1e6, n: best.length, total: pts.length, days: Object.keys(days).length };
}

function _shopLocCandidates() {
  var need = {};
  centralObjects('customers').forEach(function(c) {
    if (isNotOff(c.is_active) && !_shopPoint(c.lat, c.lng)) need[String(c.record_id)] = c;
  });
  var points = {};
  var add = function(tenantId, customerId, lat, lng, when) {
    var key = String(customerId), c = need[key], p = _shopPoint(lat, lng);
    if (!c || !p || String(c.tenant_id) !== String(tenantId)) return;   // customer_id 0 = ลูกค้าทั่วไป ไม่ตรงกับร้านไหน
    p.day = safeDateStr(when).substring(0, 10);
    (points[key] || (points[key] = [])).push(p);
  };
  centralObjects('tenants').forEach(function(t) {
    try {
      tenantObjects(t.tenant_id, 'sales_orders').forEach(function(o) {
        if (String(o.status) === 'cancelled' || String(o.status) === 'rejected') return;
        add(t.tenant_id, o.customer_id, o.lat, o.lng, o.created_at);
      });
      tenantObjects(t.tenant_id, 'visits').forEach(function(v) { add(t.tenant_id, v.customer_id, v.lat, v.lng, v.check_in_at); });
    } catch (e) { Logger.log('shop locations ข้าม ' + t.tenant_id + ': ' + e.message); }
  });
  var list = Object.keys(points).map(function(key) { var r = _shopCluster(points[key]); r.c = need[key]; return r; });
  list.forEach(function(r) {
    /* หลายร้านมาอยู่จุดเดียวกัน = น่าจะเป็นที่ที่คีย์บิล (ศูนย์/บ้านพนักงาน) ไม่ใช่หน้าร้าน */
    var same = list.filter(function(o) { return o !== r && _shopDistM(r, o) <= 50; }).length;
    if (same >= 4) { r.use = ''; r.confidence = 'ต่ำ: จุดเดียวกับอีก ' + same + ' ร้าน'; }
    else if (r.total > 1 && r.n * 2 <= r.total) { r.use = ''; r.confidence = 'ต่ำ: พิกัดกระจาย'; }
    else if (r.days >= 2) { r.use = 'Y'; r.confidence = 'สูง: ตรงกันหลายวัน'; }
    else { r.use = 'Y'; r.confidence = 'กลาง: ข้อมูลวันเดียว'; }
  });
  list.sort(function(a, b) {
    return (a.use === b.use ? 0 : a.use ? -1 : 1) || String(a.confidence).localeCompare(String(b.confidence)) ||
      String(a.c.tenant_id).localeCompare(String(b.c.tenant_id)) || String(a.c.customer_code).localeCompare(String(b.c.customer_code));
  });
  return { list: list, missing: Object.keys(need).length };
}

function previewFillShopLocations() {
  var r = _shopLocCandidates();
  var head = CENTRAL_SHEETS[SHOPLOC_PREVIEW];
  var safe = function(s) { return String(s || '').replace(/^[=+\-@]+/, ''); };
  var rows = r.list.map(function(x, i) {
    var o = { record_id: i + 1, use: x.use, customer_code: safe(x.c.customer_code), name: safe(customerFullName(x.c)), tenant_id: x.c.tenant_id,
      confidence: x.confidence, points: x.n + ' จาก ' + x.total, days: x.days, lat: x.lat, lng: x.lng,
      map_url: 'https://www.google.com/maps?q=' + x.lat + ',' + x.lng, customer_id: x.c.record_id };
    return head.map(function(h) { return o[h]; });
  });
  var sh = centralSheet(SHOPLOC_PREVIEW);
  sh.clearContents();
  var need = rows.length + 1;
  if (typeof sh.getMaxRows === 'function' && sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());   // setValues ไม่ขยายตารางให้เอง
  sh.getRange(1, 1, need, head.length).setValues([head].concat(rows));
  centralInvalidate(SHOPLOC_PREVIEW);
  var yes = r.list.filter(function(x) { return x.use === 'Y'; }).length;
  Logger.log('ร้านที่ยังไม่มีพิกัด ' + r.missing + ' ร้าน · หาพิกัดจากประวัติได้ ' + r.list.length + ' ร้าน · เสนอให้ใช้ (use = Y) ' + yes + ' ร้าน');
  Logger.log('ตรวจในแท็บ ' + SHOPLOC_PREVIEW + ' ของชีตกลาง แก้ช่อง use ได้ แล้วรัน applyFillShopLocations — ยังไม่ได้แก้ทะเบียนลูกค้า');
  return { missing: r.missing, found: r.list.length, proposed: yes };
}

function applyFillShopLocations() {
  var want = {};
  centralObjects(SHOPLOC_PREVIEW).forEach(function(r) {
    var p = _shopPoint(r.lat, r.lng);
    if (p && String(r.use).trim().toUpperCase() === 'Y') want[String(r.customer_id)] = p;
  });
  var logs = [];
  updateColumnsWhere(centralSheet('customers'), function(c) {
    var p = want[String(c.record_id)];
    if (!p || _shopPoint(c.lat, c.lng)) return false;   // มีคนบันทึกไว้แล้วหลังทำรายการ = ไม่ทับ
    logs.push({ customer_id: c.record_id, tenant_id: c.tenant_id, lat: p.lat, lng: p.lng, accuracy: '', old_lat: c.lat || '', old_lng: c.lng || '',
      source: 'history', by_line_user_id: '', by_name: 'system', created_at: nowStr() });
    return true;
  }, {
    lat: function(c) { return want[String(c.record_id)].lat; },
    lng: function(c) { return want[String(c.record_id)].lng; },
    updated_at: nowStr(), updated_by: 'system:gps-history'
  });
  if (logs.length) {
    centralSheet(SHOPLOC_LOG);
    centralEnsureColumns(SHOPLOC_LOG);
    var next = centralNextId(SHOPLOC_LOG);
    logs.forEach(function(l, i) { l.record_id = next + i; });
    centralAppendMany(SHOPLOC_LOG, logs);
  }
  Logger.log('เติมพิกัดลงทะเบียนลูกค้า ' + logs.length + ' ร้าน');
  return { updated: logs.length };
}
