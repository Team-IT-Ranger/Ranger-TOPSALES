/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  จังหวัด / อำเภอ ของลูกค้า (2026-10-06)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ทะเบียนลูกค้ามีช่อง `province_id` / `district_id` มาตั้งแต่ต้น แต่**ว่างทั้ง 2,039 ราย**
 * เพราะตอนนำเข้าจาก BDC เก็บที่อยู่เป็นก้อนเดียว (ดู CLAUDE.md หัวข้อทะเบียนลูกค้า)
 * ทำให้ตั้งกฎราคาตามภูมิภาคไม่ได้ และเวลาส่งออกไฟล์ Express ต้องไปพึ่งไฟล์ xlsx ภายนอกทุกครั้ง
 *
 * ★ รหัสอำเภอมาจากชีต `amphur` ของ Smartsales — ตรวจแล้วว่า **ไม่ซ้ำกันทั้งประเทศ** (982 รหัส/982 แถว)
 *   จึงใช้เป็น `districts.id` ตรงๆ ได้ ไม่ต้องสร้างรหัสใหม่ให้ต้องมาแปลงกลับทีหลัง
 * ★ `customers.district_id` เก็บรหัสเดียวกันนี้ · `province_id` เก็บรหัสจังหวัดมาตรฐาน (20 = ชลบุรี)
 *   ซึ่งตรงกับ `_seedProvinces()` ที่ลงไว้ตั้งแต่ตั้งระบบ
 */

/** จังหวัด+อำเภอทั้งหมด — หน้าเว็บเอาไปทำ dropdown และแปลงรหัสเป็นชื่อในตาราง */
function listAddressRefs(session, payload) {
  var err = _requirePermission(session, 'customers', 'view'); if (err) return err;
  var provinces = centralObjects('provinces').map(function(p) {
    return { id: String(p.id), name: p.name || '', region: p.region || '' };
  });
  var districts = centralObjects('districts').map(function(d) {
    return { id: String(d.id), name: d.name || '', provinceId: String(d.province_id || '') };
  });
  return { success: true, provinces: provinces, districts: districts };
}

/**
 * เติมตารางอ้างอิงจังหวัด/อำเภอ (ครั้งเดียว — ข้อมูลอ้างอิง ไม่ใช่ข้อมูลธุรกรรม)
 * payload: { provinces?: [{id,name}], districts?: [{id,name,provinceId}] }
 * ★ เขียนทับทั้งตาราง ไม่ใช่เติมต่อท้าย — รันซ้ำแล้วไม่เกิดแถวซ้ำ และแก้ชื่อที่พิมพ์ผิดได้ด้วยการรันใหม่
 */
function importAddressRefs(session, payload) {
  var err = _requirePermission(session, 'settings', 'edit'); if (err) return err;
  payload = payload || {};
  var out = {};

  if (payload.provinces && payload.provinces.length) {
    var ps = payload.provinces.filter(function(p) { return p && String(p.id || '').trim(); });
    var sh = centralSheet('provinces');
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    centralInvalidate('provinces');
    centralAppendMany('provinces', ps.map(function(p) {
      return { id: String(p.id).trim(), name: String(p.name || '').trim(),
               name_en: String(p.nameEn || '').trim(), region: String(p.region || '').trim() };
    }));
    out.provinces = ps.length;
  }

  if (payload.districts && payload.districts.length) {
    var ds = payload.districts.filter(function(d) { return d && String(d.id || '').trim(); });
    var sh2 = centralSheet('districts');
    if (sh2.getLastRow() > 1) sh2.getRange(2, 1, sh2.getLastRow() - 1, sh2.getLastColumn()).clearContent();
    centralInvalidate('districts');
    centralAppendMany('districts', ds.map(function(d) {
      return { id: String(d.id).trim(), name: String(d.name || '').trim(),
               name_en: String(d.nameEn || '').trim(), province_id: String(d.provinceId || '').trim() };
    }));
    out.districts = ds.length;
  }

  if (!out.provinces && !out.districts) return { success: false, message: 'ไม่มีข้อมูลให้เติม' };
  return { success: true, message: 'เติมข้อมูลอ้างอิงแล้ว', counts: out };
}

/**
 * เติมจังหวัด/อำเภอให้ลูกค้าที่ยังว่าง — จับคู่ด้วย `external_code` (รหัสจากระบบเดิมของตัวแทน)
 * payload: { items: [{ externalCode, provinceId, districtId }], overwrite?: bool, tenantId? }
 *
 * ★ เขียนด้วย `updateColumnsWhere` ซึ่งเขียนครั้งเดียวต่อ "คอลัมน์" ไม่ใช่ต่อแถว —
 *   `centralUpdate` ทีละแถว 2,000 ครั้งชนเพดาน 6 นาทีของ Apps Script แน่นอน (บทเรียนจาก 37_customer_bulk.gs)
 * ★ ค่าตั้งต้นคือ **ไม่ทับของเดิม** — เติมเฉพาะแถวที่ยังว่าง · ส่ง overwrite:true ถึงจะทับ
 *   (ถ้าใครแก้จังหวัดด้วยมือไว้ การรันสคริปต์ซ้ำไม่ควรลบงานเขานิ่งๆ)
 */
function backfillCustomerAreas(session, payload) {
  var err = _requirePermission(session, 'customers', 'edit'); if (err) return err;
  payload = payload || {};
  var items = payload.items || [];
  if (!items.length) return { success: false, message: 'ไม่มีรายการให้เติม' };

  var scope = _effectiveTenantId(session, payload);
  var overwrite = !!payload.overwrite;

  var map = {};
  items.forEach(function(it) {
    var k = String(it.externalCode || '').trim();
    if (k) map[k] = { p: String(it.provinceId || '').trim(), d: String(it.districtId || '').trim() };
  });

  // ตรวจว่ารหัสที่ส่งมามีอยู่จริงในตารางอ้างอิง — รหัสผิดแล้วเงียบคือสิ่งที่เจ็บที่สุดของงานแบบนี้
  var okProv = {}, okDist = {};
  centralObjects('provinces').forEach(function(p) { okProv[String(p.id)] = 1; });
  centralObjects('districts').forEach(function(d) { okDist[String(d.id)] = 1; });
  var badProv = {}, badDist = {};
  Object.keys(map).forEach(function(k) {
    if (map[k].p && !okProv[map[k].p]) badProv[map[k].p] = 1;
    if (map[k].d && !okDist[map[k].d]) badDist[map[k].d] = 1;
  });
  var bp = Object.keys(badProv), bd = Object.keys(badDist);
  if (bp.length || bd.length) {
    return { success: false, message: 'มีรหัสที่ไม่มีในตารางอ้างอิง — เติมตารางก่อน (importAddressRefs) · ' +
      (bp.length ? 'จังหวัด: ' + bp.slice(0, 5).join(',') + ' ' : '') +
      (bd.length ? 'อำเภอ: ' + bd.slice(0, 5).join(',') : '') };
  }

  var matched = 0, filled = 0;
  var res = updateColumnsWhere(centralSheet('customers'), function(row) {
    if (scope && String(row.tenant_id) !== String(scope)) return false;
    var m = map[String(row.external_code || '').trim()];
    if (!m) return false;
    matched++;
    return true;
  }, {
    province_id: function(row) {
      var m = map[String(row.external_code || '').trim()];
      if (!m || !m.p) return undefined;
      if (!overwrite && String(row.province_id || '').trim()) return undefined;
      return m.p;
    },
    district_id: function(row) {
      var m = map[String(row.external_code || '').trim()];
      if (!m || !m.d) return undefined;
      if (!overwrite && String(row.district_id || '').trim()) return undefined;
      filled++;
      return m.d;
    }
  });

  centralInvalidate('customers');
  return { success: true, matched: matched, columnsWritten: res.columns,
    message: 'เติมจังหวัด/อำเภอให้ลูกค้า ' + matched + ' ราย' };
}

/* ═══════════ พิกัด GPS → อำเภอ/จังหวัด (3 ธ.ค. 2026) ═══════════
 * ร้านที่เซลส์เปิดจากมือถือเก็บแค่พิกัดกับข้อความที่อยู่ ไม่มี district_id/province_id
 * ใช้บริการแผนที่ในตัว Apps Script (Maps.newGeocoder — ไม่ต้องมี API key แต่มีโควตาต่อวัน)
 * ★ อ่านอย่างเดียวจากมุมของทะเบียนลูกค้า — ไม่เขียนกลับลง customers
 * ★ ผลต่อจุด (ปัดพิกัด 4 ตำแหน่ง ≈ 11 ม.) จำไว้ใน Script Properties จึงถามแผนที่จุดละครั้งเดียว
 * ★ ชื่อที่ได้ถูกจับคู่กับตาราง provinces/districts ให้สะกดแบบเดียวกับร้านในทะเบียน · จับคู่ไม่ได้ใช้ชื่อจากแผนที่ */
var GEO_PREFIX = 'GEO_';
var GEO_BUDGET_MS = 25000;   // หน้าจอรอได้ 60 วิ — จุดที่เหลือเติมในการเปิดครั้งถัดไป

function _geoValid(lat, lng) {
  var a = parseFloat(lat), b = parseFloat(lng);
  return !isNaN(a) && !isNaN(b) && (a !== 0 || b !== 0) && Math.abs(a) <= 90 && Math.abs(b) <= 180;
}
function _geoBare(s) { return String(s || '').trim().replace(/^(จังหวัด|จ\.|กิ่งอำเภอ|อำเภอ|อ\.|เขต)\s*/, '').trim(); }

/** ถามแผนที่หนึ่งจุด — คืนชื่อดิบ { district, province } · โควตาหมด/ล้ม = โยน error (ห้ามจำผลว่าง) */
function _geoLookupRaw(lat, lng) {
  var res = Maps.newGeocoder().setLanguage('th').reverseGeocode(parseFloat(lat), parseFloat(lng));
  if (res && res.status === 'ZERO_RESULTS') return { district: '', province: '' };
  if (!res || res.status !== 'OK') throw new Error('geocode: ' + ((res && res.status) || 'no response'));
  var parts = [];
  (res.results || []).forEach(function(r) { (r.address_components || []).forEach(function(c) { parts.push(c); }); });
  var pick = function(test) { for (var i = 0; i < parts.length; i++) if (test(parts[i].types || [], String(parts[i].long_name || ''))) return String(parts[i].long_name); return ''; };
  var province = pick(function(t) { return t.indexOf('administrative_area_level_1') >= 0; });
  // อำเภอ: ชื่อที่ขึ้นต้นด้วยอำเภอ/เขตก่อน (กรุงเทพฯ แผนที่ให้ "เขต" เป็นระดับย่อย ไม่ใช่ level_2)
  var district = pick(function(t, n) { return /^(อำเภอ|อ\.|กิ่งอำเภอ|เขต(?!เทศบาล))/.test(n); }) ||
    pick(function(t) { return t.indexOf('administrative_area_level_2') >= 0; });
  return { district: district, province: province };
}

/** ตัวช่วยต่อหนึ่งคำขอ: get(lat, lng) → { district, province } หรือ null (ไม่มีพิกัด/ยังหาไม่ได้) · stats.pending = จุดที่ยังไม่ได้ถาม
 *  lookup=false = ใช้เฉพาะผลที่จำไว้ ไม่ถามแผนที่ (ตอบหน้าจอก่อน แล้วค่อยถามในคำขอถัดไป) · budgetMs = เวลาที่ยอมใช้ถามแผนที่ */
function geoAreaResolver(lookup, budgetMs) {
  var props = PropertiesService.getScriptProperties();
  var stored = props.getProperties() || {};   // อ่านครั้งเดียวทั้งก้อน — getProperty ทีละจุดช้าเมื่อมีหลายสิบจุด
  var provinces = centralObjects('provinces'), districts = centralObjects('districts');
  var memo = {}, stats = { pending: 0 }, fails = 0, deadline = Date.now() + (budgetMs || GEO_BUDGET_MS);

  function named(raw) {
    var pb = _geoBare(raw.province), db = _geoBare(raw.district), prov = null, dist = null;
    provinces.forEach(function(p) { if (!prov && pb && _geoBare(p.name) === pb) prov = p; });
    if (prov) districts.forEach(function(d) { if (!dist && db && String(d.province_id) === String(prov.id) && _geoBare(d.name) === db) dist = d; });
    return {
      district: dist ? String(dist.name) : (db ? (/กรุงเทพ/.test(pb) ? 'เขต' : 'อ.') + db : ''),
      province: prov ? _geoBare(prov.name) : pb
    };
  }

  return {
    stats: stats,
    get: function(lat, lng) {
      if (!_geoValid(lat, lng)) return null;
      var key = GEO_PREFIX + parseFloat(lat).toFixed(4) + ',' + parseFloat(lng).toFixed(4);
      if (memo.hasOwnProperty(key)) return memo[key];
      var saved = stored[key], raw = null;
      if (saved !== null && saved !== undefined) {
        var a = String(saved).split('|'); raw = { district: a[0] || '', province: a[1] || '' };
      } else if (lookup && fails < 3 && Date.now() < deadline) {
        try {
          raw = _geoLookupRaw(lat, lng);
          fails = 0;   // นับเฉพาะล้มติดกัน — สะดุดประปรายไม่ทำให้หยุดทั้งชุด
          try { props.setProperty(key, raw.district + '|' + raw.province); } catch (e1) { /* ที่เก็บเต็ม — ใช้ผลรอบนี้ได้ ครั้งหน้าถามใหม่ */ }
        } catch (e) { fails++; Logger.log('geo ' + key + ': ' + e.message); }
      }
      if (!raw) { stats.pending++; memo[key] = null; return null; }
      var out = named(raw);
      memo[key] = (out.district || out.province) ? out : null;
      return memo[key];
    }
  };
}

/* ═══════════ เติมอำเภอ/จังหวัดลงทะเบียนลูกค้าถาวร จากพิกัดร้าน (เจ้าของระบบสั่ง 3 ธ.ค. 2026) ═══════════
 * รันจาก Apps Script editor (ไม่ต้อง Deploy):
 *   1) previewFillCustomerAreas()  — ดูรายการใน Execution log ไม่แตะทะเบียน
 *   2) applyFillCustomerAreas()    — เขียนจริง · รันซ้ำได้ (หมดเวลา/โควตาแผนที่กลางทาง รันต่อได้)
 * ★ เติมเฉพาะช่องที่ว่าง ไม่ทับของเดิม · จังหวัดจากพิกัดขัดกับจังหวัดในทะเบียน = ข้ามทั้งราย
 * ★ เขียนเฉพาะรหัสที่จับคู่กับตาราง provinces/districts ได้ — อำเภอจับคู่ไม่ได้ เติมแค่จังหวัดและรายงานชื่อไว้
 * ★ ร้านไม่มีพิกัดเติมไม่ได้ (ยกเว้นมีรหัสอำเภออยู่แล้ว เติมจังหวัดจากตารางอำเภอ) */
var GEO_FILL_BUDGET_MS = 4 * 60 * 1000;   // editor ตัดที่ 6 นาที

function _fillCustomerAreasCore(commit) {
  var provById = {}, distById = {};
  var provinces = centralObjects('provinces'), districts = centralObjects('districts');
  provinces.forEach(function(p) { provById[String(p.id)] = p; });
  districts.forEach(function(d) { distById[String(d.id)] = d; });

  var resolver = geoAreaResolver(true, GEO_FILL_BUDGET_MS);
  var plan = {}, lines = [], notes = [];
  var st = { total: 0, missing: 0, planned: 0, noGps: 0, noAnswer: 0, conflict: 0, noDistrictMatch: 0, written: 0 };

  centralObjects('customers').forEach(function(c) {
    st.total++;
    var p = String(c.province_id || '').trim(), d = String(c.district_id || '').trim();
    if (p && d) return;
    st.missing++;
    var who = String(c.customer_code || c.record_id) + ' ' + String(c.name || '');
    var set = {};
    if (d && !p && distById[d] && provById[String(distById[d].province_id)]) {
      set.province = provById[String(distById[d].province_id)].id;
    } else {
      if (!_geoValid(c.lat, c.lng)) { st.noGps++; return; }
      var g = resolver.get(c.lat, c.lng);
      if (!g) { st.noAnswer++; return; }
      var prov = null, dist = null;
      provinces.forEach(function(x) { if (!prov && _geoBare(x.name) === _geoBare(g.province)) prov = x; });
      if (!prov) { st.noAnswer++; notes.push(who + ': จับคู่จังหวัดไม่ได้ "' + g.province + '"'); return; }
      if (p && p !== String(prov.id)) { st.conflict++; notes.push(who + ': จังหวัดในทะเบียน (' + ((provById[p] || {}).name || p) + ') ไม่ตรงกับพิกัด (' + g.province + ') — ข้าม'); return; }
      if (!p) set.province = prov.id;
      if (!d) {
        districts.forEach(function(x) { if (!dist && String(x.province_id) === String(prov.id) && _geoBare(x.name) === _geoBare(g.district)) dist = x; });
        if (dist) set.district = dist.id;
        else { st.noDistrictMatch++; notes.push(who + ': จับคู่อำเภอไม่ได้ "' + g.district + '" (' + g.province + ')'); }
      }
    }
    if (set.province === undefined && set.district === undefined) return;
    plan[String(c.record_id)] = set;
    st.planned++;
    var pid = set.province !== undefined ? set.province : p, did = set.district !== undefined ? set.district : d;
    lines.push(who + ' → ' + ((distById[String(did)] || {}).name || '(ไม่มีอำเภอ)') + ' · ' + ((provById[String(pid)] || {}).name || ''));
  });

  if (commit && st.planned) {
    _withDocLock(function() {
      var at = nowStr();
      var pick = function(row) { return plan[String(row.record_id)]; };
      var willP = function(row) { return pick(row).province !== undefined && !String(row.province_id || '').trim(); };
      var willD = function(row) { return pick(row).district !== undefined && !String(row.district_id || '').trim(); };
      var changing = {};
      updateColumnsWhere(centralSheet('customers'), function(row) {
        if (!pick(row)) return false;
        if (willP(row) || willD(row)) { changing[String(row.record_id)] = 1; st.written++; }
        return true;
      }, {
        province_id: function(row) { return willP(row) ? pick(row).province : undefined; },
        district_id: function(row) { return willD(row) ? pick(row).district : undefined; },
        updated_at: function(row) { return changing[String(row.record_id)] ? at : undefined; },
        updated_by: function(row) { return changing[String(row.record_id)] ? 'system:gps' : undefined; }
      });
      centralInvalidate('customers');
    });
  }
  return { success: true, commit: !!commit, stats: st, lines: lines, notes: notes, geoPending: resolver.stats.pending };
}

function _logFillCustomerAreas(r) {
  var s = r.stats;
  Logger.log((r.commit ? '★ เขียนจริงแล้ว ' + s.written + ' ราย' : 'ดูอย่างเดียว — ยังไม่ได้แก้ทะเบียน') +
    '\nลูกค้าทั้งหมด ' + s.total + ' · ช่องว่าง ' + s.missing + ' · เติมได้ ' + s.planned +
    ' · ไม่มีพิกัด ' + s.noGps + ' · แผนที่ยังไม่ตอบ/ตอบว่าง ' + s.noAnswer + ' · จังหวัดขัดกัน ' + s.conflict + ' · อำเภอจับคู่ไม่ได้ ' + s.noDistrictMatch);
  if (r.geoPending) Logger.log('ยังไม่ได้ถามแผนที่อีก ' + r.geoPending + ' จุด (หมดเวลา/โควตา) — รันฟังก์ชันเดิมซ้ำ');
  for (var i = 0; i < r.lines.length; i += 50) Logger.log(r.lines.slice(i, i + 50).join('\n'));
  if (r.notes.length) Logger.log('— ต้องดูเอง —\n' + r.notes.slice(0, 100).join('\n'));
}

function previewFillCustomerAreas() { _logFillCustomerAreas(_fillCustomerAreasCore(false)); }
function applyFillCustomerAreas() { _logFillCustomerAreas(_fillCustomerAreasCore(true)); }
/** ทดสอบจาก Apps Script editor (ไม่ต้อง Deploy): เลือกฟังก์ชันนี้แล้ว Run ดู Execution log — ถ้าขอสิทธิ์/ฟ้องโควตาจะเห็นตรงนี้ */
function testReverseGeocode() {
  var raw = _geoLookupRaw(13.3611, 100.9847);   // ตัวเมืองชลบุรี
  Logger.log(JSON.stringify(raw));
}
