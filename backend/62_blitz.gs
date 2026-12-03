/**
 * ===================== แคมเปญ BLITZ RANGER (26 พ.ย. 2026) =====================
 *
 * เกิดจากงานจริง: ออกขายแข่งกันเป็นทีม (Team A–E) ในเขตของตัวแทนหนึ่งราย ช่วงวันที่ตั้งไว้ (ครั้งแรก 28–29 พ.ย. 2026)
 *   · ทุกบิลของทีมคิดราคา "เงินสด" เสมอ ไม่ว่าจะเลือกชำระเงินสดหรือเครดิต
 *   · ทีมมีผู้ป้อนบิล (บทบาท seller) ได้หลายคน (29 พ.ย. 2026 เจ้าของระบบสั่ง — เดิมจำกัดทีมละ 1 คน) · คนอื่นในทีมเป็น member (ไม่ต้องมีบัญชีแอป)
 *   · สต็อก "ผูกกับทีม" ไม่ผูกกับตัวคน — เบิกจากคลังกลางให้ทีม ขายจากสต็อกทีม คืนของที่เหลือตอนปิดวัน
 *   · ผู้อำนวยการโครงการ (director) ดูแดชบอร์ดเทียบทีมบนมือถือได้ทันที — ไม่ต้องเป็นพนักงานขายที่อนุมัติแล้ว
 *
 * ★★ การตัดสินใจที่ห้ามกลับทิศ
 *   1) สต็อกทีมใช้ตาราง `van_stock` เดิม โดยใช้ "รหัสผู้ถือ" เป็น `TEAM:<แคมเปญ>:<ทีม>` แทน LINE id
 *      — ทุกอย่างที่ผูกกับสต็อกรถ (ตัดสต็อก · ต้นทุนที่พกมา · COGS · ยกเลิกบิลแล้วคืนของ) ใช้ซ้ำได้โดยไม่มีตรรกะชุดที่สอง
 *      · บิลเก็บ `stock_holder` ไว้บนแถว → ยกเลิกแล้วของคืนเข้าทีมที่ตัดไป แม้ภายหลังเปลี่ยนคนป้อนบิลแล้ว
 *   2) บิลถูกติดแคมเปญ/ทีม **ณ วินาทีที่บันทึก** (ภาพนิ่ง) — ย้ายคนทีหลังไม่กระทบยอดเดิม
 *   3) ราคาเงินสดบังคับที่ฝั่งเซิร์ฟเวอร์ (`forceCash` ใน _priceSaleCart) ไม่ใช่ปุ่มบนมือถือ
 *   4) ยอดขายในแดชบอร์ดเป็น **ก่อนภาษี** เสมอ (กติกาของระบบ — orderExVat)
 */

var BZ_CAMPAIGNS = 'blitz_campaigns', BZ_TEAMS = 'blitz_teams', BZ_MEMBERS = 'blitz_members';
var BZ_ROLES = { seller: 'ผู้ป้อนบิล', member: 'สมาชิกทีม', director: 'ผู้อำนวยการโครงการ' };
var BZ_TEAM_CODES = ['A', 'B', 'C', 'D', 'E'];
var BZ_KEY_PREFIX = 'TEAM:';

function _bzD(v) { return String(safeDateStr(v) || '').substring(0, 10); }
function _bzActive(c, today) {
  if (String(c.status || 'active') !== 'active') return false;
  var s = _bzD(c.start_date), e = _bzD(c.end_date);
  return (!s || s <= today) && (!e || today <= e);
}
function _bzKey(campaignId, teamId) { return BZ_KEY_PREFIX + String(campaignId) + ':' + String(teamId); }
function _bzIsTeamKey(k) { return String(k || '').indexOf(BZ_KEY_PREFIX) === 0; }

/**
 * ตอนนี้ LINE id นี้เป็นผู้ป้อนบิลของทีมไหนในแคมเปญที่กำลังเดินอยู่ — null = ขายตามปกติ
 * ★ ถูกเรียกทุกครั้งที่คิดราคา/บันทึกบิล/เปิดแอป จึงอ่านเฉพาะตารางเล็กที่แคชไว้ และเลิกทันทีถ้าไม่มีแคมเปญที่เดินอยู่
 */
function blitzContextFor(lineUserId, tenantId, today) {
  var lid = String(lineUserId || '');
  if (!lid) return null;
  today = today || _todayStr();
  var camps = {}, any = false;
  centralObjects(BZ_CAMPAIGNS).forEach(function(c) {
    if (String(c.tenant_id) === String(tenantId) && _bzActive(c, today)) { camps[String(c.record_id)] = c; any = true; }
  });
  if (!any) return null;
  var mem = null;
  centralObjects(BZ_MEMBERS).forEach(function(m) {
    if (String(m.line_user_id) === lid && String(m.role) === 'seller' && camps[String(m.campaign_id)]) mem = m;
  });
  if (!mem) return null;
  var team = null;
  centralObjects(BZ_TEAMS).forEach(function(t) { if (String(t.record_id) === String(mem.team_id)) team = t; });
  if (!team) return null;
  var c = camps[String(mem.campaign_id)];
  return { campaignId: String(c.record_id), campaignName: String(c.name || ''), teamId: String(team.record_id),
    teamCode: String(team.code || ''), teamName: String(team.name || ''), stockKey: _bzKey(c.record_id, team.record_id),
    forceCash: isNotOff(c.cash_price), endDate: _bzD(c.end_date) };
}

/** รหัสผู้ถือสต็อกของคนนี้ — ★ 28 พ.ย. 2026: ทีม BLITZ ไม่มีสต็อกของตัวเองแล้ว (บิลทีมเป็นบิลส่งจากสำนักงาน ของออกคลังหลักตอนศูนย์ยืนยัน)
 *  จึงคืนสต็อกรถของตัวเองเสมอ · ฟังก์ชันเบิก/คืนสต็อกทีมด้านล่างยังอยู่ไว้ให้ศูนย์เคลียร์ของที่เคยเบิกไว้ก่อนเปลี่ยนวิธี */
function blitzStockHolder(user, ctx) {
  return String(user.lineUserId);
}

/** ส่งให้แอปมือถือ (bootstrap) — ป้ายทีม + คนนี้ดูแดชบอร์ดได้ไหม */
function blitzMobileInfo(user) {
  var ctx = blitzContextFor(user.lineUserId, user.tenantId);
  return {
    blitz: ctx ? { campaignName: ctx.campaignName, teamCode: ctx.teamCode, teamName: ctx.teamName, forceCash: ctx.forceCash, endDate: ctx.endDate } : null,
    blitzViewer: _bzViewerCampaigns(user.lineUserId).length > 0
  };
}

// ───────────────────────── แอดมิน: ตั้งค่าแคมเปญ ทีม สมาชิก ─────────────────────────
function _bzTenant(session, payload) {
  var t = String(_effectiveTenantId(session, payload) || '').trim() || String((payload && payload.tenantId) || '').trim();
  if (!t || t === OWNER_TENANT_ID) return { err: { success: false, message: 'เลือกตัวแทนที่ทำแคมเปญก่อน (แคมเปญทำในเขตของตัวแทนรายหนึ่ง)' } };
  if (!_isCompanySide(session) && String(session.tenant_id) !== t) return { err: { success: false, message: 'ไม่มีสิทธิ์ในตัวแทนนี้' } };
  var row = _activeTenantRow(t);
  if (!row) return { err: { success: false, message: 'ไม่พบตัวแทน (หรือปิดใช้งานแล้ว)' } };
  return { tenantId: t, tenantName: String(row.name || row.display_name || t) };
}
function _bzCampaignOf(id) {
  var out = null;
  centralObjects(BZ_CAMPAIGNS).forEach(function(c) { if (String(c.record_id) === String(id)) out = c; });
  return out;
}
function _bzTeamOf(id) {
  var out = null;
  centralObjects(BZ_TEAMS).forEach(function(t) { if (String(t.record_id) === String(id)) out = t; });
  return out;
}
function _bzCampaignForSession(session, id) {
  var c = _bzCampaignOf(id);
  if (!c) return { err: { success: false, message: 'ไม่พบแคมเปญนี้' } };
  if (!_isCompanySide(session) && String(session.tenant_id) !== String(c.tenant_id)) return { err: { success: false, message: 'ไม่พบแคมเปญนี้' } };
  return { camp: c };
}
function _bzEnsureCols() { [BZ_CAMPAIGNS, BZ_TEAMS, BZ_MEMBERS].forEach(centralEnsureColumns); }
function _bzClearMember(lineUserId) { if (lineUserId) { try { cacheClear('bootstrap', lineUserId); cacheClearUser(lineUserId); } catch (e) {} } }

function _bzNameOfLine(lid) {
  var name = '';
  centralObjects('liff_users').forEach(function(u) { if (String(u.line_user_id) === lid && !name) name = String(u.display_name || ''); });
  if (!name) centralObjects('admin_users').forEach(function(u) { if (String(u.line_user_id || '') === lid && !name) name = String(u.display_name || u.username || ''); });
  return name;
}

/** คนที่เลือกได้ (ผูก LINE แล้ว): พนักงานแอปมือถือที่อนุมัติแล้ว + แอดมินที่ผูก LINE
 *  ★ คนเดียวที่มีทั้งสองบัญชี (LINE เดียวกัน) ต้องโผล่ทั้งสองแถว — ห้ามตัดซ้ำข้ามชนิด: ผู้ป้อนบิลต้องเป็น "พนักงานขาย" (บัญชีที่เปิดบิลในแอปได้จริง)
 *  เดิมแถวแอดมินมาก่อนแล้วกินแถวพนักงานของ LINE เดียวกันทิ้ง คนนั้นจึงหายจากรายชื่อผู้ป้อนบิล (เจอ 27 พ.ย. 2026) · ตัดซ้ำเฉพาะภายในชนิดเดียวกัน
 *  (หน้าเว็บตัดซ้ำตาม LINE id เองตอนเลือกผู้อำนวยการ ซึ่งไม่สนชนิดบัญชี) */
function _bzPeople() {
  var seenAdmin = {}, seenStaff = {}, out = [];
  centralObjects('admin_users').forEach(function(u) {
    var lid = String(u.line_user_id || '').trim();
    if (!lid || String(u.status) !== ADMIN_STATUS_ACTIVE || seenAdmin[lid]) return;
    seenAdmin[lid] = 1;
    out.push({ lineUserId: lid, name: String(u.display_name || u.username || lid), sub: 'แอดมิน', tenantId: String(u.tenant_id || '') });
  });
  centralObjects('liff_users').forEach(function(u) {
    var lid = String(u.line_user_id || '').trim();
    var st = _saNorm(u.status);
    if (!lid || seenStaff[lid] || (st !== SA_ST_YES && st !== SA_ST_PENDING) || (st === SA_ST_YES && _saExpired(u.expires_at))) return;
    seenStaff[lid] = 1;
    /* ★ ผู้สมัครที่ยังรออนุมัติ (pending:true) ถูกส่งมาให้หน้าแอดมินเลือกด้วย (เจ้าของระบบสั่ง 29 พ.ย. 2026 — เดิมรายชื่อมีแต่คนที่อนุมัติแล้ว
       Ultra Admin จึงไม่เห็นชื่อคนที่เพิ่งสมัครเลย) · ผู้ที่เรียกใช้ต่อ (มือถือ/ผู้อำนวยการ) ต้องกรอง pending ออกเอง */
    out.push({ lineUserId: lid, name: String(u.display_name || lid), sub: 'พนักงานขาย', tenantId: String(u.tenant_id || ''), pending: st === SA_ST_PENDING });
  });
  return out.sort(function(a, b) { return String(a.name).localeCompare(String(b.name), 'th'); });
}

/** payload: { tenantId?, campaignId? } — สถานะทั้งหมดของหน้าตั้งค่าในคำขอเดียว */
function getBlitzAdmin(session, payload) {
  var err = _requirePermission(session, 'staff', 'view'); if (err) return err;
  payload = payload || {};
  var T = _bzTenant(session, payload); if (T.err) return T.err;
  var camps = centralObjects(BZ_CAMPAIGNS).filter(function(c) { return String(c.tenant_id) === T.tenantId; })
    .sort(function(a, b) { return (Number(b.record_id) || 0) - (Number(a.record_id) || 0); });
  var today = _todayStr();
  var pick = null;
  camps.forEach(function(c) { if (String(c.record_id) === String(payload.campaignId || '')) pick = c; });
  if (!pick) camps.forEach(function(c) { if (!pick && _bzActive(c, today)) pick = c; });
  if (!pick) pick = camps[0] || null;
  var out = { success: true, tenantId: T.tenantId, tenantName: T.tenantName,
    campaigns: camps.map(function(c) { return { id: String(c.record_id), name: String(c.name || ''), startDate: _bzD(c.start_date), endDate: _bzD(c.end_date), status: String(c.status || 'active'), running: _bzActive(c, today) }; }),
    campaign: null, teams: [], members: [], people: _bzPeople(), roles: BZ_ROLES,
    viewerLink: _bzViewerLink(), env: String(PropertiesService.getScriptProperties().getProperty('ENV_NAME') || 'prod') };
  if (!pick) return out;

  out.campaign = { id: String(pick.record_id), code: String(pick.code || ''), name: String(pick.name || ''), startDate: _bzD(pick.start_date),
    endDate: _bzD(pick.end_date), status: String(pick.status || 'active'), cashPrice: isNotOff(pick.cash_price), running: _bzActive(pick, today) };
  var teams = centralObjects(BZ_TEAMS).filter(function(t) { return String(t.campaign_id) === String(pick.record_id); })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); });
  var names = {};
  centralObjects('products').forEach(function(p) { names[String(p.record_id)] = { name: p.name, code: p.product_code }; });
  /* ตัวคูณหน่วยของแต่ละสินค้า (ลัง/แพ็ค = กี่หน่วยฐาน) ไว้ให้หน้ารับคืนของแตกยอดที่ทีมถืออยู่เป็น "ลัง แพ็ค ชิ้น" ให้คนอ่านออก
     · หน้าเว็บไม่คิดตัวคูณเอง (ตัวคูณอยู่ที่ product_units ที่เดียว) แค่เอาไปแตกยอดแสดงผล · ไม่มีตัวคูณ = 0 (หน้าเว็บข้ามหน่วยนั้น) */
  var factorsBy = {};
  centralObjects('product_units').forEach(function(u) {
    var f = parseFloat(u.unit_factor) || 0; if (f <= 1) return;
    var o = (factorsBy[String(u.product_id)] = factorsBy[String(u.product_id)] || { ct: 0, pk: 0 });
    if (isCaseUnit(u.unit_code) && !o.ct) o.ct = f;
    else if (isPackUnit(u.unit_code) && !o.pk) o.pk = f;
  });
  var stockBy = {};
  tenantObjectsIfExists(T.tenantId, 'van_stock').forEach(function(s) {
    var k = String(s.line_user_id || '');
    if (!_bzIsTeamKey(k)) return;
    var q = Number(s.qty) || 0;
    if (!q) return;
    var fx = factorsBy[String(s.product_id)] || { ct: 0, pk: 0 };
    (stockBy[k] = stockBy[k] || []).push({ productId: String(s.product_id), code: (names[String(s.product_id)] || {}).code || '', name: (names[String(s.product_id)] || {}).name || ('สินค้า ' + s.product_id), qty: q, cost: Number(s.avg_cost) || 0,
      ctFactor: fx.ct, pkFactor: fx.pk });
  });
  out.teams = teams.map(function(t) {
    return { id: String(t.record_id), code: String(t.code || ''), name: String(t.name || ''), targetSales: Number(t.target_sales) || 0,
      targetShops: Number(t.target_shops) || 0, stock: (stockBy[_bzKey(pick.record_id, t.record_id)] || []).sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); }) };
  });
  out.members = centralObjects(BZ_MEMBERS).filter(function(m) { return String(m.campaign_id) === String(pick.record_id); })
    .map(function(m) { return { id: String(m.record_id), teamId: String(m.team_id || ''), lineUserId: String(m.line_user_id || ''), name: String(m.name || ''), role: String(m.role || 'member') }; });
  return out;
}

function _bzViewerLink() {
  var liffId = getConfig().LIFF_ID;
  return liffId ? ('https://liff.line.me/' + liffId + '?go=blitz') : '';
}

/** payload: { tenantId?, id?, name, startDate, endDate, status?, cashPrice? } — สร้างใหม่ = สร้างทีม A–E ให้เลย */
function saveBlitzCampaign(session, payload) {
  var err = _requirePermission(session, 'staff', 'edit'); if (err) return err;
  payload = payload || {};
  var T = _bzTenant(session, payload); if (T.err) return T.err;
  var name = String(payload.name || '').trim();
  var s = String(payload.startDate || '').trim(), e = String(payload.endDate || '').trim();
  var status = payload.status === 'closed' ? 'closed' : 'active';
  if (!name) return { success: false, message: 'ใส่ชื่อแคมเปญ' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return { success: false, message: 'ใส่วันเริ่ม–วันสิ้นสุดให้ครบ' };
  if (e < s) return { success: false, message: 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม' };

  return _withDocLock(function() {
    _bzEnsureCols();
    var id = payload.id ? String(payload.id) : '';
    var clash = null;
    centralObjects(BZ_CAMPAIGNS).forEach(function(c) {
      if (String(c.tenant_id) !== T.tenantId || String(c.record_id) === id || String(c.status || 'active') !== 'active') return;
      if (status === 'active' && !(e < _bzD(c.start_date) || s > _bzD(c.end_date))) clash = c;
    });
    if (clash) return { success: false, message: 'ช่วงวันที่ซ้อนกับแคมเปญ "' + clash.name + '" ที่ยังเปิดอยู่ — ระบบแยกทีมไม่ได้ถ้าสองแคมเปญเดินพร้อมกันในตัวแทนเดียว' };
    var row = { name: name, tenant_id: T.tenantId, start_date: s, end_date: e, status: status, cash_price: payload.cashPrice === false ? 'FALSE' : 'TRUE' };
    if (id) {
      var cur = _bzCampaignOf(id);
      if (!cur || String(cur.tenant_id) !== T.tenantId) return { success: false, message: 'ไม่พบแคมเปญนี้' };
      centralUpdate(BZ_CAMPAIGNS, id, row);
      _bzDashDrop(id);
      // ผู้ป้อนบิลของแคมเปญนี้ต้องเห็นสถานะใหม่ทันที (เปิด/ปิดแคมเปญเปลี่ยนราคาและสต็อกที่ใช้)
      centralObjects(BZ_MEMBERS).forEach(function(m) { if (String(m.campaign_id) === id) _bzClearMember(String(m.line_user_id || '')); });
      return { success: true, id: id, message: 'บันทึกแคมเปญแล้ว' };
    }
    id = String(centralNextId(BZ_CAMPAIGNS));
    row.record_id = id; row.code = 'BLITZ-' + id; row.created_at = nowStr(); row.created_by = String(session.adminUserId || '');
    centralAppend(BZ_CAMPAIGNS, row);
    var nextTeam = centralNextId(BZ_TEAMS);
    centralAppendMany(BZ_TEAMS, BZ_TEAM_CODES.map(function(code, i) {
      return { record_id: nextTeam + i, campaign_id: id, code: code, name: 'Team ' + code, target_sales: 0, target_shops: 0 };
    }));
    return { success: true, id: id, message: 'สร้างแคมเปญแล้ว พร้อมทีม ' + BZ_TEAM_CODES.join(', ') };
  });
}

/** payload: { id, name?, targetSales?, targetShops? } */
function saveBlitzTeam(session, payload) {
  var err = _requirePermission(session, 'staff', 'edit'); if (err) return err;
  payload = payload || {};
  var t = _bzTeamOf(payload.id);
  if (!t) return { success: false, message: 'ไม่พบทีมนี้' };
  var G = _bzCampaignForSession(session, t.campaign_id); if (G.err) return G.err;
  var row = {};
  if (payload.name !== undefined) { row.name = String(payload.name || '').trim(); if (!row.name) return { success: false, message: 'ชื่อทีมต้องไม่ว่าง' }; }
  if (payload.targetSales !== undefined) row.target_sales = Math.max(0, Number(payload.targetSales) || 0);
  if (payload.targetShops !== undefined) row.target_shops = Math.max(0, Math.floor(Number(payload.targetShops) || 0));
  return _withDocLock(function() {
    centralUpdate(BZ_TEAMS, t.record_id, row);
    _bzDashDrop(t.campaign_id);
    centralObjects(BZ_MEMBERS).forEach(function(m) { if (String(m.team_id) === String(t.record_id)) _bzClearMember(String(m.line_user_id || '')); });
    return { success: true, message: 'บันทึกทีมแล้ว' };
  });
}

/**
 * payload: { campaignId, teamId?, lineUserId?, name?, role: seller|member|director, replace? }
 * · seller = หลายคนต่อทีมได้ (ไม่มีการปลดคนเดิมแล้ว · payload.replace ถูกเมินเพื่อให้แอปรุ่นเก่ายังเรียกได้) และต้องเป็นพนักงานที่อนุมัติแล้วของตัวแทนนี้ — เขาต้องเปิดบิลในแอปได้จริง
 * · member = ไม่ต้องมีบัญชี ใส่แค่ชื่อได้ · director = ต้องมี LINE id (กรอกเองได้ เพราะบางคนยังไม่เคยเข้าระบบ) ไม่ผูกทีม
 * · คนหนึ่งอยู่ได้ทีมเดียวต่อแคมเปญ (ที่มี LINE id) — ย้ายทีมโดยบันทึกใหม่ ไม่ต้องลบก่อน
 */
function saveBlitzMember(session, payload) {
  var err = _requirePermission(session, 'staff', 'edit'); if (err) return err;
  payload = payload || {};
  var G = _bzCampaignForSession(session, payload.campaignId); if (G.err) return G.err;
  /* ★ ผู้สมัครที่ยังรออนุมัติ: Ultra Admin อนุมัติ + จัดเข้าทีมในขั้นเดียวได้ (payload.approvePending) — เจ้าของระบบสั่ง 29 พ.ย. 2026
     ใช้ decideStaffApproval ตัวเดียวกับหน้าอนุมัติ (ลงประวัติ + แจ้งผู้สมัครผ่าน LINE ให้เหมือนกัน) ไม่เขียนกติกาอนุมัติชุดที่สอง
     จำกัดเฉพาะ super_admin และตัวแทนของผู้สมัครต้องตรงกับแคมเปญ (กันอนุมัติคนของตัวแทนอื่นผ่านเมนูนี้) */
  var lid0 = String(payload.lineUserId || '').trim();
  if (payload.approvePending && lid0 && String(payload.role || '') !== 'director') {
    var pend = null;
    centralObjects('liff_users').forEach(function(u) { if (String(u.line_user_id) === lid0) pend = u; });
    if (pend && _saNorm(pend.status) === SA_ST_PENDING) {
      if (String(session.role_code) !== 'super_admin') return { success: false, message: 'คนนี้ยังรออนุมัติ — เฉพาะ Ultra Admin อนุมัติพร้อมจัดเข้าทีมได้ (หรือให้ผู้อนุมัติกดอนุมัติก่อน)' };
      if (String(pend.tenant_id) !== String(G.camp.tenant_id)) return { success: false, message: 'คนนี้สังกัดตัวแทนอื่น — ผู้ป้อนบิลต้องอยู่ตัวแทนเดียวกับแคมเปญ' };
      var ctxA = { lineUserId: '', name: String(session.displayName || session.username || ''), all: true, tenants: {}, adminUserId: String(session.adminUserId || ''), viaRole: true, viaList: false };
      var ap = decideStaffApproval(ctxA, { lineUserId: lid0, decision: 'approve', role: SA_DEFAULT_ROLE, expiresAt: '', note: 'อนุมัติพร้อมจัดเข้าทีม BLITZ (เมนู 1.9.1)', expectStatus: SA_ST_PENDING });
      if (!ap || !ap.success) return ap || { success: false, message: 'อนุมัติไม่สำเร็จ' };
    }
  }
  return _bzSaveMemberCore(G.camp, payload);
}
/** แกนเดียวของการตั้งสมาชิกทีม — หน้าแอดมิน (saveBlitzMember) และมือถือผู้อำนวยการ (saveBlitzMemberMobile) เรียกตัวเดียวกัน
 *  กติกาทั้งหมด (ผู้ป้อนบิลต้องอนุมัติแล้ว/ไม่หมดอายุ/ตัวแทนเดียวกับแคมเปญ · 1 คน 1 ทีมต่อแคมเปญ · ทีมมีผู้ป้อนบิลได้หลายคน) จึงเป็นชุดเดียว
 *  ★ ฟังก์ชันนี้ไม่ตรวจ "ใครมีสิทธิ์เรียก" — ผู้เรียกต้องตรวจสิทธิ์และหาแคมเปญให้เรียบร้อยก่อนเสมอ */
function _bzSaveMemberCore(camp, payload) {
  var role = String(payload.role || 'member');
  if (!BZ_ROLES[role]) return { success: false, message: 'บทบาทไม่ถูกต้อง' };
  var lid = String(payload.lineUserId || '').trim();
  var name = String(payload.name || '').trim();
  // ตรวจรูปแบบเฉพาะ ID ที่ "กรอกเอง" (ผู้อำนวยการที่ยังไม่เคยเข้าระบบ) — คนที่ระบบรู้จักอยู่แล้วมาจากรายชื่อจริง ไม่ต้องเดา
  if (lid && !_bzNameOfLine(lid) && !/^U[0-9a-f]{32}$/i.test(lid)) return { success: false, message: 'LINE User ID ต้องเป็น U ตามด้วยตัวอักษร 32 ตัว (พิมพ์ id ในแชทกับบอทเพื่อดู)' };
  if (role !== 'member' && !lid) return { success: false, message: role === 'seller' ? 'ผู้ป้อนบิลต้องผูก LINE (เลือกจากรายชื่อพนักงานที่อนุมัติแล้ว)' : 'ผู้อำนวยการต้องมี LINE User ID' };
  if (!name && lid) name = _bzNameOfLine(lid);
  if (!name) return { success: false, message: 'ใส่ชื่อ' };
  var team = null;
  if (role !== 'director') {
    team = _bzTeamOf(payload.teamId);
    if (!team || String(team.campaign_id) !== String(camp.record_id)) return { success: false, message: 'เลือกทีม' };
  }
  if (role === 'seller') {
    var staff = null;
    centralObjects('liff_users').forEach(function(u) { if (String(u.line_user_id) === lid) staff = u; });
    if (!staff || _saNorm(staff.status) !== SA_ST_YES) return { success: false, message: 'คนนี้ยังไม่ได้รับอนุมัติให้ใช้แอปมือถือ — อนุมัติที่เมนู 9.4.1 ก่อน แล้วค่อยตั้งเป็นผู้ป้อนบิล' };
    if (_saExpired(staff.expires_at)) return { success: false, message: 'สิทธิ์ใช้แอปของคนนี้หมดอายุแล้ว — ต่ออายุที่เมนู 9.4.1 ก่อน' };
    if (String(staff.tenant_id) !== String(camp.tenant_id)) return { success: false, message: 'คนนี้สังกัดตัวแทนอื่น — ผู้ป้อนบิลต้องอยู่ตัวแทนเดียวกับแคมเปญ' };
  }

  return _withDocLock(function() {
    _bzEnsureCols();
    var mine = centralObjects(BZ_MEMBERS).filter(function(m) { return String(m.campaign_id) === String(camp.record_id); });
    var row = { campaign_id: String(camp.record_id), team_id: team ? String(team.record_id) : '', line_user_id: lid, name: name, role: role };
    var existing = null;
    if (lid) mine.forEach(function(m) { if (String(m.line_user_id) === lid && String(m.role) !== 'director') existing = m; });
    if (role === 'director') { existing = null; mine.forEach(function(m) { if (String(m.line_user_id) === lid && String(m.role) === 'director') existing = m; }); }
    if (existing) centralUpdate(BZ_MEMBERS, existing.record_id, row);
    else { row.record_id = centralNextId(BZ_MEMBERS); row.created_at = nowStr(); centralAppend(BZ_MEMBERS, row); }
    _bzClearMember(lid);
    _bzDashDrop(camp.record_id);
    return { success: true, message: 'บันทึก ' + name + ' เป็น' + BZ_ROLES[role] + (team ? ' ทีม ' + team.code : '') + ' แล้ว' };
  });
}

function removeBlitzMember(session, payload) {
  var err = _requirePermission(session, 'staff', 'edit'); if (err) return err;
  var m = null;
  centralObjects(BZ_MEMBERS).forEach(function(x) { if (String(x.record_id) === String((payload || {}).id)) m = x; });
  if (!m) return { success: false, message: 'ไม่พบรายการนี้' };
  var G = _bzCampaignForSession(session, m.campaign_id); if (G.err) return G.err;
  return _bzRemoveMemberCore(m);
}
/** แกนเดียวของการถอดสมาชิก — ผู้เรียกตรวจสิทธิ์และตรวจว่าแถวนี้อยู่ในแคมเปญที่ตัวเองดูแลก่อนเสมอ (เหมือน _bzSaveMemberCore) */
function _bzRemoveMemberCore(m) {
  return _withDocLock(function() {
    deleteRowsWhere(centralSheet(BZ_MEMBERS), 'record_id', m.record_id);
    _bzClearMember(String(m.line_user_id || ''));
    _bzDashDrop(m.campaign_id);
    return { success: true, message: 'ถอด ' + (m.name || '') + ' ออกแล้ว' };
  });
}

// ───────────────────────── สต็อกทีม: เบิก / คืน ─────────────────────────
/** หน่วยที่ส่งมา (CT/PK/PC) → หน่วยฐาน · ไม่รู้จักหน่วย = ปฏิเสธ ไม่เดา (เบิกผิดสิบเท่าแก้ทีหลังยาก) */
function _bzBaseQty(productId, qty, unitCode, unitsByProduct) {
  var u = normUnitCode(unitCode, UNIT_PC);
  if (isBaseUnit(u)) return { ok: true, base: qty };
  var list = unitsByProduct[String(productId)] || [];
  for (var i = 0; i < list.length; i++) {
    if (normUnitCode(list[i].unit_code) === u) {
      var f = parseFloat(list[i].unit_factor) || 0;
      if (f > 0) return { ok: true, base: qty * f };
    }
  }
  return { ok: false };
}

/** payload: { teamId, items:[{productId, units:[{unitCode, qty}]}] } (หรือรูปเดิม {productId, qty, unitCode}) — เบิกจากคลังกลางเข้าสต็อกทีม
 *  (ตามหน่วยที่เลือก แปลงเป็นหน่วยฐานให้ · หลายหน่วยของสินค้าเดียวกันรวมเป็นก้อนเดียว) */
function issueBlitzTeamStock(session, payload) {
  var err = _requirePermission(session, 'inventory', 'edit'); if (err) return err;
  payload = payload || {};
  var team = _bzTeamOf(payload.teamId);
  if (!team) return { success: false, message: 'ไม่พบทีมนี้' };
  var G = _bzCampaignForSession(session, team.campaign_id); if (G.err) return G.err;
  var camp = G.camp;
  if (String(camp.status || 'active') !== 'active') return { success: false, message: 'แคมเปญนี้ปิดแล้ว เบิกของเพิ่มไม่ได้' };
  var unitsByProduct = {};
  centralObjects('product_units').forEach(function(u) { (unitsByProduct[String(u.product_id)] = unitsByProduct[String(u.product_id)] || []).push(u); });
  /* ★ หนึ่งสินค้าเบิกได้หลายหน่วยในบรรทัดเดียว (ลัง + เศษแพ็ค + เศษชิ้น) — it.units = [{unitCode, qty}, …]
     · รูปเดิม { productId, qty, unitCode } ยังใช้ได้ (เป็นรายการหน่วยเดียว) · ทุกหน่วยของสินค้าเดียวกันถูก "รวมเป็นหน่วยฐาน"
       ก่อนส่งต่อ เพราะตัวบวกสต็อกทีมอ่านตารางครั้งเดียวแล้ววนบวกทีละรายการ — ส่งสินค้าเดียวกันสองรายการแยกกันจะเขียนทับกันเอง */
  var items = [];
  var byProduct = {};
  var bad = null;
  (payload.items || []).forEach(function(it) {
    if (bad) return;
    var parts = Array.isArray(it.units) ? it.units : [{ unitCode: it.unitCode, qty: it.qty }];
    parts.forEach(function(pt) {
      var q = parseFloat(pt.qty) || 0;
      if (q <= 0 || bad) return;
      var c = _bzBaseQty(it.productId, q, pt.unitCode, unitsByProduct);
      if (!c.ok) { bad = 'ไม่พบหน่วย "' + unitLabelOf(pt.unitCode) + '" ของสินค้า ' + it.productId; return; }
      var pid = String(it.productId);
      if (!byProduct[pid]) { byProduct[pid] = { productId: pid, base: 0 }; items.push(byProduct[pid]); }
      byProduct[pid].base += c.base;
    });
  });
  if (bad) return { success: false, message: bad };
  items = items.map(function(x) { return { productId: x.productId, qty: Math.round(x.base) }; }).filter(function(x) { return x.qty > 0; });
  if (!items.length) return { success: false, message: 'ไม่มีรายการเบิก' };
  return _withDocLock(function() {
    var r = _restockHolder(String(camp.tenant_id), _bzKey(camp.record_id, team.record_id), items,
      'เบิกให้ทีม ' + team.code + ' (BLITZ) โดย ' + (session.displayName || session.username || session.adminUserId), 'blitz_issue');
    if (r.success) _bzDashDrop(camp.record_id);
    return r.success ? { success: true, message: 'เบิกของให้ทีม ' + team.code + ' แล้ว' + (r.skippedWarehouse ? ' (ยังไม่ได้ตัดคลังกลาง — ปิดการเชื่อมสต็อกรถกับคลังกลางอยู่)' : '') } : r;
  });
}

/** payload: { teamId, all?:true, items?:[{productId, units:[{unitCode, qty}]}] } — คืนของที่เหลือเข้าคลังกลาง (ตอนปิดวัน)
 *  รูปเดิม items:[{productId, qty}] (หน่วยฐาน) ยังใช้ได้ · หลายหน่วยของสินค้าเดียวกันรวมเป็นหน่วยฐานก้อนเดียว (แบบเดียวกับตอนเบิก) */
function returnBlitzTeamStock(session, payload) {
  var err = _requirePermission(session, 'inventory', 'edit'); if (err) return err;
  payload = payload || {};
  var team = _bzTeamOf(payload.teamId);
  if (!team) return { success: false, message: 'ไม่พบทีมนี้' };
  var G = _bzCampaignForSession(session, team.campaign_id); if (G.err) return G.err;
  var camp = G.camp, tenantId = String(camp.tenant_id), key = _bzKey(camp.record_id, team.record_id);
  var unitsByProduct = {};
  centralObjects('product_units').forEach(function(u) { (unitsByProduct[String(u.product_id)] = unitsByProduct[String(u.product_id)] || []).push(u); });
  return _withDocLock(function() {
    var have = vanStockCost(tenantId, key);
    var want = {}, bad = null;
    if (payload.all) Object.keys(have).forEach(function(pid) { if (have[pid].qty > 0) want[pid] = have[pid].qty; });
    else (payload.items || []).forEach(function(it) {
      if (bad) return;
      var parts = Array.isArray(it.units) ? it.units : [{ unitCode: UNIT_PC, qty: it.qty }];   // รูปเดิม = หน่วยฐานตรงๆ
      parts.forEach(function(pt) {
        var q = parseFloat(pt.qty) || 0;
        if (q <= 0 || bad) return;
        var c = _bzBaseQty(it.productId, q, pt.unitCode, unitsByProduct);
        if (!c.ok) { bad = 'ไม่พบหน่วย "' + unitLabelOf(pt.unitCode) + '" ของสินค้า ' + it.productId; return; }
        want[String(it.productId)] = (want[String(it.productId)] || 0) + c.base;
      });
    });
    if (bad) return { success: false, message: bad };
    Object.keys(want).forEach(function(pid) { want[pid] = Math.floor(want[pid] + 1e-9); if (want[pid] <= 0) delete want[pid]; });   // ปัดลง เหมือนของเดิม — คืนเกินที่ขอไม่ได้
    var pids = Object.keys(want);
    if (!pids.length) return { success: false, message: 'ไม่มีของให้คืน' };
    for (var i = 0; i < pids.length; i++) {
      var h = (have[pids[i]] || {}).qty || 0;
      if (want[pids[i]] > h) return { success: false, message: 'คืนเกินของที่ทีมถืออยู่ (สินค้า ' + pids[i] + ' มี ' + h + ' คืน ' + want[pids[i]] + ')' };
    }
    var scope = _saleStockScope(tenantId), back = vanIssueOn(scope);
    _cutVanStock(tenantId, key, want, 'RET-' + key, 'blitz_return');
    if (back) {
      var wh = _ensureScopeWarehouse(scope);
      pids.forEach(function(pid) {
        // คืนด้วยต้นทุนที่ทีมพกมา — ไม่ใช่ต้นทุนคลังตอนนี้ ไม่งั้นต้นทุนเฉลี่ยคลังเพี้ยนจากของที่ไม่เคยเปลี่ยนมือจริง
        _applyStockIn(scope, wh, pid, want[pid], (have[pid] || {}).cost || 0, 'van_return', 'VAN_RETURN', 'RET-' + key, 'คืนของจากทีม ' + team.code + ' (BLITZ)', session.adminUserId);
      });
    }
    centralObjects(BZ_MEMBERS).forEach(function(m) { if (String(m.team_id) === String(team.record_id)) _bzClearMember(String(m.line_user_id || '')); });
    _bzDashDrop(camp.record_id);
    return { success: true, message: 'รับของคืนจากทีม ' + team.code + ' แล้ว ' + pids.length + ' รายการ' + (back ? '' : ' (ยังไม่ได้บวกคลังกลาง — ปิดการเชื่อมสต็อกรถกับคลังกลางอยู่)') };
  });
}

// ───────────────────────── แดชบอร์ด ─────────────────────────
/** อ่านท้ายตารางของไฟล์ตัวแทนเฉพาะส่วนที่ต้องใช้ (29 พ.ย. 2026 — แดชบอร์ดช้ามาก)
 *  เดิมแดชบอร์ดลากทะเบียนบิล + รายการสินค้า + เช็คอินทั้งเล่มทุกครั้งที่แคชหมด (ต้นทุนโตตามจำนวนบิลทั้งหมดของตัวแทน ไม่ใช่ของแคมเปญ)
 *  แถวต่อท้ายตามเวลาและไม่ย้ายที่ จึงอ่านจากท้ายขึ้นมาจนพ้นวันเริ่มแคมเปญแล้วหยุดได้ (ดู _tailUntil ใน 02_helpers.gs)
 *  ไม่มีแท็บ/อ่านท้ายไม่ได้ = ตกกลับไปอ่านทั้งแท็บเหมือนเดิม ดีกว่าตอบว่างเปล่า */
function _bzTail(tenantId, tab, startN, enough) {
  try { return _tailUntil(tenantId, tab, startN, enough); }
  catch (e) { return tenantObjectsIfExists(tenantId, tab); }
}
/** ล้างแดชบอร์ดของแคมเปญนี้ — ใช้ทุกครั้งที่แก้ทีม/สมาชิก/แคมเปญ (ชื่อ เป้า คนในทีมอยู่ในแดชบอร์ด)
 *  ★ นอกจากแคช 45 วิแล้วต้องทำให้ "ตารางสรุป blitz_dash" ถือว่าเก่าด้วย — ไม่งั้นแก้เป้าทีมแล้วแดชบอร์ดยังโชว์ของเดิมได้ถึง 5 นาที
 *  วิธี: จดเวลาที่แก้ไว้ใน cache · สรุปที่ถูกเขียนก่อนเวลานั้นไม่ถูกใช้ (ดู _bzDashFast) จนกว่ารอบสรุปถัดไปจะเขียนใหม่ */
function _bzDashDrop(campId) {
  try {
    var cache = CacheService.getScriptCache();
    cache.remove('bzdash_' + campId);
    cache.put('bzdash_dirty_' + campId, String(Date.now()), 1800);   // 30 นาที > BZ_CHART_STALE_MIN — พ้นช่วงนั้นสรุปที่เก่าเกินถูกปฏิเสธด้วยอายุอยู่แล้ว
  } catch (e) {}
}
/** แดชบอร์ดจากตารางสรุป (blitz_dash) — ไม่เปิดไฟล์ตัวแทน ไม่ไล่บิล · คืน null = ใช้ไม่ได้ (ไม่มีแถว/เก่าเกิน/มีการแก้หลังสรุป/ใหญ่เกินเซลล์) ให้ผู้เรียกคิดสดแทน */
function _bzDashFast(camp) {
  try {
    var cid = String(camp.record_id), row = null;
    centralObjects(BZ_DASH).forEach(function(r) { if (String(r.campaign_id) === cid) row = r; });
    if (!row || !String(row.payload || '')) return null;
    var ts = Date.parse(String(row.updated_at || '').substring(0, 19).replace(' ', 'T') + '+07:00');
    if (isNaN(ts) || _bzAgeMin(row.updated_at) > BZ_CHART_STALE_MIN) return null;
    var dirty = Number(CacheService.getScriptCache().get('bzdash_dirty_' + cid)) || 0;
    if (ts <= dirty) return null;
    var o = JSON.parse(String(row.payload));
    if (!o || !o.teams) return null;
    o.cached = true; o.fromSummary = true;
    if (o.campaign) o.campaign.running = _bzActive(camp, _todayStr());   // คิดสดจากวันที่ ไม่เชื่อค่าที่เขียนไว้ (ข้ามเที่ยงคืนแล้วค่านั้นเก่าได้ถึง 5 นาที)
    return o;
  } catch (e) { return null; }
}
/** แดชบอร์ดของแคมเปญ: fresh = คิดสดเดี๋ยวนี้ (ปุ่มรีเฟรช) · ไม่งั้นอ่านตารางสรุปก่อน ใช้ไม่ได้ค่อยคิดสด (มีแคช 45 วิของมันเอง) */
function _bzDashGet(camp, fresh) {
  if (fresh) return _bzBuildDashboard(camp, true);
  return _bzDashFast(camp) || _bzBuildDashboard(camp, false);
}

/** ร้านที่ทีม "ไปถึง" ในช่วงแคมเปญ = ร้านที่เปิดใหม่ (คำขอที่ไม่ถูกตีกลับ) ∪ ร้านที่เช็คอิน — ใช้ร่วมกันระหว่างตัวเลขบนแดชบอร์ดกับรายงาน "ร้านเยี่ยม"
 *  ★ ห้ามเขียนวิธีนับชุดที่สอง: สองที่นี้ต้องได้จำนวนเท่ากันเสมอ · ผู้เรียกตัดร้านที่ซื้อแล้วออกเอง (_bzDropBought)
 *  lineToTeam = { lineUserId: teamId } · คืน { shops: { teamId: { คีย์ร้าน: { customerId, req, visits:[] } } }, newShops: { teamId: จำนวนคำขอ } } */
function _bzCollectVisits(tenantId, s, e, lineToTeam) {
  var shops = {}, newShops = {};
  var inRange = function(d) { return (!s || d >= s) && (!e || d <= e); };
  var entry = function(team, key, customerId) {
    var m = shops[team] || (shops[team] = {});
    return m[key] || (m[key] = { customerId: customerId, req: null, visits: [] });
  };
  centralObjects('customer_requests').forEach(function(r) {
    if (String(r.status) === CR_REJECTED || String(r.tenant_id) !== tenantId) return;
    var team = lineToTeam[String(r.requested_by || '')];
    if (!team || !inRange(_bzD(r.requested_at))) return;
    newShops[team] = (newShops[team] || 0) + 1;
    var rc = String(r.customer_id || ''), has = rc && rc !== '0';
    var en = entry(team, has ? 'c' + rc : 'r' + String(r.record_id || newShops[team]), has ? rc : '');   // ร้านที่เปิดใหม่ = ไปถึงร้านแล้ว
    if (!en.req) en.req = r;
  });
  var olderThanStart = function(rows) { return !s || (rows.length > 0 && _bzD(rows[0].check_in_at) < s); };
  _bzTail(tenantId, 'visits', 300, olderThanStart).forEach(function(v) {
    var team = lineToTeam[String(v.line_user_id || '')];
    var cu = String(v.customer_id || '');
    if (!team || !cu || cu === '0' || !inRange(_bzD(v.check_in_at))) return;
    entry(team, 'c' + cu, cu).visits.push(v);
  });
  return { shops: shops, newShops: newShops };
}
/** ตัดร้านที่ทีมนั้นซื้อแล้วออกจากรายการร้านที่ไปถึง (ร้านที่ซื้อแล้วอยู่ในช่อง "ร้านที่ซื้อ" ไม่นับซ้ำ) */
function _bzDropBought(set, bought) {
  Object.keys(set).forEach(function(key) { if (key.charAt(0) === 'c' && bought[key.substring(1)]) delete set[key]; });
  return set;
}

function _bzBuildDashboard(camp, fresh) {
  var cache = CacheService.getScriptCache(), ck = 'bzdash_' + camp.record_id;
  if (!fresh) { try { var hit = cache.get(ck); if (hit) { var o = JSON.parse(hit); o.cached = true; return o; } } catch (e) {} }

  var tenantId = String(camp.tenant_id), cid = String(camp.record_id);
  var s = _bzD(camp.start_date), e = _bzD(camp.end_date);
  var teams = centralObjects(BZ_TEAMS).filter(function(t) { return String(t.campaign_id) === cid; })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); });
  var members = centralObjects(BZ_MEMBERS).filter(function(m) { return String(m.campaign_id) === cid; });

  var T = {};
  teams.forEach(function(t) {
    var mem = members.filter(function(m) { return String(m.team_id) === String(t.record_id); });
    var sellerNames = mem.filter(function(m) { return String(m.role) === 'seller'; }).map(function(m) { return String(m.name || ''); });
    T[String(t.record_id)] = { id: String(t.record_id), code: String(t.code || ''), name: String(t.name || ''),
      seller: sellerNames.join(', '), sellers: sellerNames, members: mem.filter(function(m) { return String(m.role) !== 'seller'; }).map(function(m) { return String(m.name || ''); }),
      lineIds: mem.map(function(m) { return String(m.line_user_id || ''); }).filter(Boolean),
      sales: 0, bills: 0, cases: 0, drafts: 0, draftSales: 0, newShops: 0, shopSet: {}, visitSet: {}, byDay: {},
      targetSales: Number(t.target_sales) || 0, targetShops: Number(t.target_shops) || 0 };
  });

  // เก่าสุดของท่อนที่อ่านมาต้องเก่ากว่าวันเริ่มแคมเปญ ถึงจะแน่ใจว่าไม่ตกหล่น · ไม่มีวันเริ่ม = อ่านทั้งหมด
  var olderThanStart = function(rows, key) { return !s || (rows.length > 0 && _bzD(rows[0][key]) < s); };
  var orders = _bzTail(tenantId, 'sales_orders', 300, function(rows) { return olderThanStart(rows, 'created_at'); })
    .filter(function(o) { return String(o.campaign_id || '') === cid; });
  var okIds = {};
  var hourly = {}, allShops = {};
  orders.forEach(function(o) {
    var t = T[String(o.team_id)];
    if (!t) return;
    var st = String(o.status || '');
    if (st === 'cancelled' || st === 'rejected') return;
    var ex = orderExVat(o);
    if (st === 'draft') { t.drafts++; t.draftSales += ex; return; }
    okIds[String(o.record_id)] = t;
    t.sales += ex; t.bills++;
    var cu = String(o.customer_id || '');
    if (cu && cu !== '0') { t.shopSet[cu] = 1; allShops[cu] = 1; }
    var when = safeDateStr(o.created_at);
    var day = when.substring(0, 10), hr = when.substring(0, 13);
    t.byDay[day] = (t.byDay[day] || 0) + ex;
    if (hr.length === 13) hourly[hr] = (hourly[hr] || 0) + ex;
  });

  if (Object.keys(okIds).length) {
    var ct = {};
    centralObjects('product_units').forEach(function(u) { if (isCaseUnit(u.unit_code)) ct[String(u.product_id)] = parseFloat(u.unit_factor) || 0; });
    var minOrderId = Math.min.apply(null, Object.keys(okIds).map(function(k) { return parseInt(k) || 0; }));
    // รายการสินค้าก็ต่อท้ายตามบิล — อ่านจากท้ายจนพ้นเลขบิลที่เก่าที่สุดของแคมเปญ
    _bzTail(tenantId, 'order_items', 600, function(rows) { return rows.length > 0 && (parseInt(rows[0].order_id) || 0) < minOrderId; }).forEach(function(it) {
      var t = okIds[String(it.order_id)];
      if (!t || isFlagOn(it.is_free) || Number(it.is_free) === 1) return;
      var f = ct[String(it.product_id)];
      if (f > 0) t.cases += (parseFloat(it.base_qty) || 0) / f;
    });
  }

  // ร้านเปิดใหม่ = คำขอเปิดร้านที่ผู้ป้อนบิล/สมาชิกของทีมยื่นในช่วงแคมเปญ — นับตั้งแต่ "วันที่ยื่น" ไม่รอแอดมินอนุมัติ
  // (26 พ.ย. 2026: ร้านใหม่ขายเงินสดได้ทันทีโดยไม่ต้องรอแอดมิน จึงนับทันทีด้วย) · คำขอที่ถูกตีกลับไม่นับ
  // ★ ร้านเยี่ยม = ร้านที่ไปถึงแล้วแต่ "ยังไม่ซื้อ" ไม่ว่าร้านเก่าหรือร้านใหม่ (เจ้าของระบบสั่ง 29 พ.ย. 2026 — ครั้งแรกเขียนเป็น "เปิดใหม่ทุกร้าน + เยี่ยมไม่ซื้อ" ซึ่งผิด)
  //   = (ร้านที่เปิดใหม่ ∪ ร้านที่เช็คอิน) − ร้านที่ซื้อแล้ว · ร้านเดียวกันนับครั้งเดียวต่อทีม (คีย์ร้าน) — กติกาอยู่ใน _bzCollectVisits ตัวเดียวกับรายงาน "ร้านเยี่ยม"
  var lineToTeam = {};
  Object.keys(T).forEach(function(k) { T[k].lineIds.forEach(function(l) { lineToTeam[l] = k; }); });
  var seen = _bzCollectVisits(tenantId, s, e, lineToTeam);
  Object.keys(T).forEach(function(k) {
    T[k].newShops = seen.newShops[k] || 0;
    T[k].visitSet = _bzDropBought(seen.shops[k] || {}, T[k].shopSet);
  });

  var list = Object.keys(T).map(function(k) {
    var t = T[k];
    var shops = Object.keys(t.shopSet).length;
    return { id: t.id, code: t.code, name: t.name, seller: t.seller, sellers: t.sellers, members: t.members, sales: Math.round(t.sales * 100) / 100,
      bills: t.bills, shops: shops, newShops: t.newShops, visitShops: Object.keys(t.visitSet).length, cases: Math.round(t.cases * 10) / 10, drafts: t.drafts,
      draftSales: Math.round(t.draftSales * 100) / 100, avgBill: t.bills ? Math.round(t.sales / t.bills * 100) / 100 : 0,
      targetSales: t.targetSales, targetShops: t.targetShops, byDay: t.byDay };
  });
  // ลำดับที่ (เท่ากัน = ลำดับเดียวกัน) · ใช้ทั้งยอดขายและจำนวนร้าน เพราะแข่งสองรางวัล
  var rank = function(key, out) {
    var sorted = list.slice().sort(function(a, b) { return b[key] - a[key]; });
    sorted.forEach(function(t, i) { t[out] = (i > 0 && sorted[i - 1][key] === t[key]) ? sorted[i - 1][out] : i + 1; });
  };
  rank('sales', 'rankSales'); rank('shops', 'rankShops');

  var tot = { sales: 0, bills: 0, cases: 0, newShops: 0, visitShops: 0, drafts: 0, shops: Object.keys(allShops).length };
  list.forEach(function(t) { tot.sales += t.sales; tot.bills += t.bills; tot.cases += t.cases; tot.newShops += t.newShops; tot.visitShops += t.visitShops; tot.drafts += t.drafts; });
  tot.sales = Math.round(tot.sales * 100) / 100; tot.cases = Math.round(tot.cases * 10) / 10;
  tot.avgBill = tot.bills ? Math.round(tot.sales / tot.bills * 100) / 100 : 0;
  tot.targetSales = list.reduce(function(a, t) { return a + t.targetSales; }, 0);
  tot.targetShops = list.reduce(function(a, t) { return a + t.targetShops; }, 0);

  var out = { success: true, campaign: { id: cid, name: String(camp.name || ''), startDate: s, endDate: e, status: String(camp.status || 'active'), running: _bzActive(camp, _todayStr()) },
    teams: list, totals: tot,
    hourly: Object.keys(hourly).sort().map(function(h) { return { hour: h, sales: Math.round(hourly[h] * 100) / 100 }; }),
    asOf: nowStr(), basis: 'ยอดขายก่อนภาษี · นับบิลที่ยืนยันแล้ว ไม่รวมบิลยกเลิก/ปฏิเสธ (บิลร่างแยกไว้ต่างหาก)' };
  try { cache.put(ck, JSON.stringify(out), 45); } catch (e2) {}
  return out;
}

/** แอดมินดูแดชบอร์ด (หน้า 9.x / พรีวิว) — payload: { campaignId, refresh? } */
function getBlitzDashboardAdmin(session, payload) {
  var err = _requirePermission(session, 'staff', 'view'); if (err) return err;
  payload = payload || {};
  var G = _bzCampaignForSession(session, payload.campaignId); if (G.err) return G.err;
  return _bzDashGet(G.camp, !!payload.refresh);
}

// ───────────────────────── ผู้อำนวยการโครงการ (แอปมือถือ — ตัวตน LINE ที่ยืนยันแล้ว ไม่ต้องเป็นพนักงานที่อนุมัติแล้ว) ─────────────────────────
/** แคมเปญที่ LINE id นี้ดูได้: เป็น director ของแคมเปญนั้น หรือเป็น super_admin ที่ผูก LINE */
function _bzViewerCampaigns(lineUserId) {
  var lid = String(lineUserId || '');
  if (!lid) return [];
  var camps = centralObjects(BZ_CAMPAIGNS);
  if (!camps.length) return [];
  var mine = {}, isSuper = false;
  centralObjects(BZ_MEMBERS).forEach(function(m) { if (String(m.line_user_id) === lid && String(m.role) === 'director') mine[String(m.campaign_id)] = 1; });
  centralObjects('admin_users').forEach(function(u) {
    if (String(u.line_user_id || '') === lid && String(u.status) === ADMIN_STATUS_ACTIVE && String(u.role_code) === 'super_admin') isSuper = true;
  });
  return camps.filter(function(c) { return isSuper || mine[String(c.record_id)]; })
    .sort(function(a, b) { return (Number(b.record_id) || 0) - (Number(a.record_id) || 0); });
}

/** เรียกจาก doPost ข้อ 2.6 หลัง resolveLineIdentity แล้วเท่านั้น */
function getBlitzDashboard(lineUserId, payload) {
  payload = payload || {};
  var camps = _bzViewerCampaigns(lineUserId);
  if (!camps.length) return { success: false, notViewer: true, message: 'บัญชี LINE นี้ไม่ได้เป็นผู้ดูแดชบอร์ด BLITZ RANGER — ให้ผู้ดูแลระบบเพิ่มเป็น "ผู้อำนวยการโครงการ"' };
  var today = _todayStr(), pick = null;
  camps.forEach(function(c) { if (String(c.record_id) === String(payload.campaignId || '')) pick = c; });
  if (!pick) camps.forEach(function(c) { if (!pick && _bzActive(c, today)) pick = c; });
  if (!pick) pick = camps[0];
  var out = _bzDashGet(pick, !!payload.refresh);
  out.campaigns = camps.map(function(c) { return { id: String(c.record_id), name: String(c.name || '') }; });
  return out;
}
// ───────────────────────── เมนูผู้อำนวยการบนมือถือ + จัดทีมจากมือถือ (ผู้อำนวยการใช้แค่แอปมือถือ) ─────────────────────────
/* ★ สิทธิ์ตัดสินที่นี่ทุกครั้งจากตัวตน LINE ที่ยืนยันแล้ว (_bzViewerCampaigns) ไม่ใช่จากหน้าจอ · ผู้อำนวยการ "จัดทีม" ได้เฉพาะแคมเปญที่ตัวเองดูแล
   ★ มือถือตั้งได้แค่ผู้ป้อนบิลกับสมาชิก — ไม่ตั้ง/ถอดผู้อำนวยการ ไม่เบิก-คืนสต็อก ไม่แก้แคมเปญ (ยังเป็นงานหน้าแอดมิน) ตามขอบเขตที่เจ้าของระบบเลือก
   ★ กติกาการตั้งสมาชิกเป็นชุดเดียวกับหน้าแอดมิน (_bzSaveMemberCore) */
function _bzTenantName(tenantId) {
  var name = '';
  centralObjects('tenants').forEach(function(t) { if (String(t.tenant_id) === String(tenantId) && !name) name = String(t.name || t.display_name || ''); });
  return name || String(tenantId || '');
}
function _bzCampOut(c, today) {
  return { id: String(c.record_id), name: String(c.name || ''), startDate: _bzD(c.start_date), endDate: _bzD(c.end_date),
    status: String(c.status || 'active'), running: _bzActive(c, today), tenantId: String(c.tenant_id || ''), tenantName: _bzTenantName(c.tenant_id) };
}
/** หน้าแรกของผู้อำนวยการ: แคมเปญที่ดูแล + เป็นผู้อนุมัติผู้สมัครไหม (กี่คำขอค้าง) — คนที่ไม่ใช่ทั้งสองได้ isViewer:false ไม่ใช่ error (แอปถามตอนเปิด ต้องเงียบ) */
function getBlitzDirectorHome(lineUserId, payload) {
  var camps = _bzViewerCampaigns(lineUserId), today = _todayStr();
  var out = { success: true, isViewer: camps.length > 0, campaigns: camps.map(function(c) { return _bzCampOut(c, today); }),
    approver: { isApprover: false, pendingCount: 0 } };
  try {
    var a = getApproverContext(_saApproverCtx(lineUserId));
    if (a && a.isApprover) out.approver = { isApprover: true, pendingCount: a.pendingCount || 0 };
  } catch (e) { /* ตรวจสิทธิ์อนุมัติไม่ได้ ไม่ทำให้หน้าแรกล้ม — แค่ไม่โชว์เมนูอนุมัติ */ }
  return out;
}
/** แคมเปญที่ผู้เรียกดูแล — exact:true = ต้องตรงกับ campaignId ที่ส่งมา (ใช้กับการเขียน) · ไม่ exact = เลือกอันที่กำลังแข่งก่อน (ใช้กับการอ่าน) */
function _bzMobileCamp(lineUserId, campaignId, exact) {
  var camps = _bzViewerCampaigns(lineUserId);
  if (!camps.length) return { err: { success: false, notViewer: true, message: 'บัญชี LINE นี้ไม่ได้เป็นผู้อำนวยการของแคมเปญ BLITZ RANGER' } };
  var pick = null, today = _todayStr();
  camps.forEach(function(c) { if (String(c.record_id) === String(campaignId || '')) pick = c; });
  if (!pick && exact) return { err: { success: false, message: 'ไม่พบแคมเปญนี้ หรือคุณไม่ได้ดูแลแคมเปญนี้' } };
  if (!pick) camps.forEach(function(c) { if (!pick && _bzActive(c, today)) pick = c; });
  if (!pick) pick = camps[0];
  return { camp: pick, camps: camps };
}
/** payload: { campaignId? } — ทีม A–E · ผู้ป้อนบิล/สมาชิกของแต่ละทีม · รายชื่อพนักงานที่เลือกได้ (อนุมัติแล้ว ตัวแทนเดียวกับแคมเปญ) · ลิงก์สมัครสำหรับแชร์ให้ทีม */
function getBlitzTeamsMobile(lineUserId, payload) {
  var G = _bzMobileCamp(lineUserId, (payload || {}).campaignId, false); if (G.err) return G.err;
  var camp = G.camp, cid = String(camp.record_id), today = _todayStr();
  var members = centralObjects(BZ_MEMBERS).filter(function(m) { return String(m.campaign_id) === cid; });
  var teams = centralObjects(BZ_TEAMS).filter(function(t) { return String(t.campaign_id) === cid; })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); })
    .map(function(t) {
      var mem = members.filter(function(m) { return String(m.team_id) === String(t.record_id) && String(m.role) !== 'director'; });
      var one = function(m) { return { id: String(m.record_id), lineUserId: String(m.line_user_id || ''), name: String(m.name || '') }; };
      var sellers = mem.filter(function(m) { return String(m.role) === 'seller'; }).map(one);
      return { id: String(t.record_id), code: String(t.code || ''), name: String(t.name || ''), seller: sellers[0] || null, sellers: sellers,
        members: mem.filter(function(m) { return String(m.role) !== 'seller'; }).map(one) };
    });
  var assigned = {};
  members.forEach(function(m) { if (m.line_user_id && String(m.role) !== 'director') assigned[String(m.line_user_id)] = { teamId: String(m.team_id || ''), role: String(m.role) }; });
  var candidates = _bzPeople().filter(function(p) { return p.sub === 'พนักงานขาย' && !p.pending && String(p.tenantId) === String(camp.tenant_id); })
    .map(function(p) { return { lineUserId: p.lineUserId, name: p.name, assigned: assigned[p.lineUserId] || null }; });
  var link = ''; try { link = _saRegisterLink('BLITZ', String(camp.tenant_id)) || ''; } catch (e) {}
  return { success: true, campaign: _bzCampOut(camp, today), campaigns: G.camps.map(function(c) { return { id: String(c.record_id), name: String(c.name || '') }; }),
    teams: teams, candidates: candidates, registerLink: link };
}
/** payload: { campaignId, teamId, role: seller|member, lineUserId?, name?, replace? } — ตั้งผู้ป้อนบิล/สมาชิกทีม (ย้ายทีมโดยตั้งใหม่ได้ ไม่ต้องถอดก่อน) */
function saveBlitzMemberMobile(lineUserId, payload) {
  payload = payload || {};
  var G = _bzMobileCamp(lineUserId, payload.campaignId, true); if (G.err) return G.err;
  if (String(G.camp.status || 'active') !== 'active') return { success: false, message: 'แคมเปญนี้ปิดแล้ว แก้ทีมไม่ได้' };
  var role = String(payload.role || 'member');
  if (role !== 'seller' && role !== 'member') return { success: false, message: 'ตั้งผู้อำนวยการได้ที่หน้าแอดมินเท่านั้น — จากมือถือตั้งได้เฉพาะผู้ป้อนบิลและสมาชิกทีม' };
  return _bzSaveMemberCore(G.camp, payload);
}
/** payload: { id } — ถอดผู้ป้อนบิล/สมาชิกออกจากทีม (ผู้อำนวยการถอดจากมือถือไม่ได้) */
function removeBlitzMemberMobile(lineUserId, payload) {
  var m = null;
  centralObjects(BZ_MEMBERS).forEach(function(x) { if (String(x.record_id) === String((payload || {}).id)) m = x; });
  if (!m) return { success: false, message: 'ไม่พบรายการนี้' };
  var G = _bzMobileCamp(lineUserId, m.campaign_id, true); if (G.err) return G.err;
  if (String(m.role) === 'director') return { success: false, message: 'ถอดผู้อำนวยการได้ที่หน้าแอดมินเท่านั้น' };
  if (String(G.camp.status || 'active') !== 'active') return { success: false, message: 'แคมเปญนี้ปิดแล้ว แก้ทีมไม่ได้' };
  return _bzRemoveMemberCore(m);
}
/**
 * ติดตามทีมบนแผนที่ (28 พ.ย. 2026 — เจ้าของระบบสั่ง): ทีมอยู่ตรงไหน = พิกัดของ "บิลล่าสุดที่มีพิกัด" ของทีมนั้น
 * พิกัดมาจากตอนผู้ป้อนบิลกดบันทึก (recordSale เก็บ lat/lng ลง sales_orders) — ไม่มีการติดตามตัวบุคคลต่อเนื่อง
 * ★ จึงบอกได้แค่ "ตอนเปิดบิลใบล่าสุดอยู่ตรงนี้ เมื่อกี่นาทีก่อน" ไม่ใช่ตำแหน่งสด · แอปต้องแสดงเวลาของบิลกำกับเสมอ
 * ★ ทีมที่ยังไม่เปิดบิลที่มีพิกัดเลยจะได้ lat/lng เป็น null (ไม่ใช่ 0,0) · บิลที่ยกเลิก/ปฏิเสธไม่นับ · บิลร่างนับ (เป็นการเปิดบิลหน้างานจริง)
 * ★ อ่านท้ายตาราง sales_orders ขยายจนทุกทีมเจอพิกัด หรือพ้นวันเริ่มแคมเปญ — ไม่ลากทั้งทะเบียนบิล (ดู _tailUntil)
 * payload: { campaignId? } · สิทธิ์: ผู้อำนวยการของแคมเปญนั้น (ตัวตน LINE ที่ยืนยันแล้ว)
 */
function _bzGeo(o) {
  var la = parseFloat(o.lat), ln = parseFloat(o.lng);
  if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return null;
  return { lat: la, lng: ln };
}
function getBlitzTeamLocations(lineUserId, payload) {
  var G = _bzMobileCamp(lineUserId, (payload || {}).campaignId, false); if (G.err) return G.err;
  var camp = G.camp, cid = String(camp.record_id), tenantId = String(camp.tenant_id), start = _bzD(camp.start_date);
  var teams = centralObjects(BZ_TEAMS).filter(function(t) { return String(t.campaign_id) === cid; })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); });
  var members = centralObjects(BZ_MEMBERS).filter(function(m) { return String(m.campaign_id) === cid; });
  var mine = function(o) {
    var st = String(o.status || '');
    return String(o.campaign_id || '') === cid && String(o.team_id || '') !== '' && st !== 'cancelled' && st !== 'rejected';
  };
  var teamIds = {}; teams.forEach(function(t) { teamIds[String(t.record_id)] = 1; });
  var enough = function(rows) {
    var got = {};
    rows.forEach(function(o) { if (mine(o) && teamIds[String(o.team_id)] && _bzGeo(o)) got[String(o.team_id)] = 1; });
    if (Object.keys(got).length >= teams.length) return true;
    return !!(rows.length && start && _bzD(rows[0].created_at) < start);   // ถึงบิลก่อนแคมเปญเริ่มแล้ว ไม่มีของเก่ากว่านี้ที่เกี่ยว
  };
  var rows = _tailUntil(tenantId, 'sales_orders', 300, enough);
  var lastAny = {}, lastGeo = {};
  rows.forEach(function(o) {                       // เรียงเก่า → ใหม่ · ตัวหลังทับตัวก่อน = ใบล่าสุด
    if (!mine(o)) return;
    var k = String(o.team_id);
    lastAny[k] = o;
    if (_bzGeo(o)) lastGeo[k] = o;
  });
  var custName = {};
  var need = {}; Object.keys(lastGeo).forEach(function(k) { need[String(lastGeo[k].customer_id || '')] = 1; });
  if (Object.keys(need).length) centralObjects('customers').forEach(function(c) { if (need[String(c.record_id)]) custName[String(c.record_id)] = String(c.name || ''); });
  var out = teams.map(function(t) {
    var k = String(t.record_id), g = lastGeo[k] ? _bzGeo(lastGeo[k]) : null, o = lastGeo[k] || null;
    var seller = members.filter(function(m) { return String(m.team_id) === k && String(m.role) === 'seller'; }).map(function(m) { return String(m.name || ''); }).join(', ');
    return { id: k, code: String(t.code || ''), name: String(t.name || ''), seller: seller,
      lat: g ? g.lat : null, lng: g ? g.lng : null,
      at: o ? safeDateStr(o.created_at) : '', orderCode: o ? String(o.order_code || '') : '',
      customer: o ? (String(o.customer_id || '') && String(o.customer_id) !== '0' ? (custName[String(o.customer_id)] || '') : 'ลูกค้าทั่วไป') : '',
      total: o ? (parseFloat(o.total) || 0) : 0,
      lastBillAt: lastAny[k] ? safeDateStr(lastAny[k].created_at) : '' };   // บิลล่าสุดแม้ไม่มีพิกัด — ให้รู้ว่าทีมยังขายอยู่
  });
  return { success: true, campaign: _bzCampOut(camp, _todayStr()), campaigns: G.camps.map(function(c) { return { id: String(c.record_id), name: String(c.name || '') }; }),
    teams: out, asOf: nowStr(),
    basis: 'ตำแหน่ง = พิกัดตอนเปิดบิลใบล่าสุดของทีม (ไม่ใช่ตำแหน่งสด) — ดูเวลาของบิลกำกับเสมอ' };
}
// ───────────────────────── กราฟสรุปหน้าแรก (30 พ.ย. 2026) ─────────────────────────
/* เจ้าของระบบสั่ง: กราฟรายทีมต้องแสดง "ทันที" และทุกคนเห็น → เตรียมสรุปไว้ในตาราง blitz_chart ล่วงหน้า (trigger ทุก 5 นาที)
   แอปอ่านตารางเล็กตารางเดียว ไม่เปิดไฟล์ตัวแทน ไม่ไล่บิล (เดิมกราฟเรียก _bzBuildDashboard สดทุกครั้ง = เปิดไฟล์ตัวแทน ~2 วิ + อ่านหลายแท็บ)
   ★ ใช้ _bzBuildDashboard ตัวเดียวกับแดชบอร์ดผู้อำนวยการ — ตัวเลขจึงตรงกันเสมอ ห้ามเขียนสูตรนับชุดที่สอง
   ★ ถ้า trigger ยังไม่ได้ติดตั้ง/ตาย: getBlitzChart สรุปให้เองในคำขอนั้น (อย่างมากนาทีละครั้ง) ระบบจึงไม่พึ่ง trigger เพื่อให้ทำงานได้ */
var BZ_CHART = 'blitz_chart';
var BZ_DASH = 'blitz_dash';          // แดชบอร์ดเต็มรูปต่อแคมเปญ (JSON ในเซลล์เดียว) — เตรียมพร้อมกับ blitz_chart ในรอบเดียวกัน
var BZ_DASH_MAX = 45000;             // เซลล์ของ Google Sheets จุได้ 50,000 ตัวอักษร · เกินนี้ไม่เก็บ (ผู้เรียกคิดสดแทน)
var BZ_CHART_HANDLER = 'refreshBlitzChartSummary';
var BZ_CHART_STALE_MIN = 12;     // เก่ากว่านี้ = trigger น่าจะไม่ทำงาน → สรุปสดให้เอง
var BZ_CHART_KEEP_DAYS = 3;      // แคมเปญที่จบแล้วยังโชว์ผลต่ออีกกี่วัน

/** วันที่ (yyyy-MM-dd) ที่ห่างจากวันนี้ n วัน — คิดจากสตริงวันที่ของ _todayStr() ตรงๆ ไม่ผ่านเขตเวลาของเครื่อง */
function _bzDayShift(n) {
  var p = _todayStr().split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 86400000).toISOString().substring(0, 10);
}
/** แคมเปญที่ควรมีสรุป: เปิดอยู่ · เริ่มแล้ว · ยังไม่จบเกิน BZ_CHART_KEEP_DAYS วัน */
function _bzChartWanted(c, today, minEnd) {
  if (String(c.status || 'active') !== 'active') return false;
  var s = _bzD(c.start_date), e = _bzD(c.end_date);
  if (s && s > today) return false;
  if (e && e < minEnd) return false;
  return true;
}
function _bzAgeMin(str) {
  var t = Date.parse(String(str || '').substring(0, 19).replace(' ', 'T') + '+07:00');
  return isNaN(t) ? 1e9 : (Date.now() - t) / 60000;
}
/** เขียนทับทั้งตาราง (setValues ครั้งเดียว แล้วล้างแถวส่วนเกิน) — ไม่ลบก่อนเขียน คนอ่านจึงไม่เจอช่วงตารางว่าง */
function _bzChartWrite(rows) { _bzTableWrite(BZ_CHART, rows); }
function _bzTableWrite(table, rows) {
  centralEnsureColumns(table);
  var sh = centralSheet(table);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var last = sh.getLastRow();
  if (rows.length) {
    var vals = rows.map(function(r) { return headers.map(function(h) { return r[h] !== undefined ? r[h] : ''; }); });
    if (typeof sh.getMaxRows === 'function' && sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
    sh.getRange(2, 1, rows.length, headers.length).setValues(vals);
  }
  if (last > rows.length + 1) sh.getRange(rows.length + 2, 1, last - rows.length - 1, headers.length).clearContent();
  centralInvalidate(table);
}

/** ตัวที่ trigger เรียกทุก 5 นาที (และ getBlitzChart เรียกเองเมื่อสรุปเก่าเกิน) — คำนวณสรุปรายทีมของทุกแคมเปญที่ควรโชว์แล้วเขียนลง blitz_chart */
function refreshBlitzChartSummary() {
  var cache = CacheService.getScriptCache();
  if (cache.get('bzchart_busy')) return { success: true, skipped: true, message: 'กำลังสรุปอยู่แล้ว' };
  cache.put('bzchart_busy', '1', 120);
  try {
    var today = _todayStr(), minEnd = _bzDayShift(-BZ_CHART_KEEP_DAYS), at = nowStr(), out = [], dash = [], camps = 0;
    centralObjects(BZ_CAMPAIGNS).forEach(function(c) {
      if (!_bzChartWanted(c, today, minEnd)) return;
      camps++;
      var d = _bzBuildDashboard(c, true), running = _bzActive(c, today) ? 1 : 0;
      var pj = JSON.stringify(d);
      if (pj.length > BZ_DASH_MAX) { Logger.log('refreshBlitzChartSummary: แดชบอร์ดแคมเปญ ' + c.record_id + ' ใหญ่เกินเซลล์ (' + pj.length + ') — ไม่เก็บสรุป ให้คิดสดแทน'); pj = ''; }
      dash.push({ record_id: dash.length + 1, campaign_id: String(c.record_id), updated_at: at, payload: pj });
      (d.teams || []).forEach(function(t) {
        out.push({ record_id: out.length + 1, campaign_id: String(c.record_id), campaign_name: String(c.name || ''), tenant_id: String(c.tenant_id || ''),
          running: running, start_date: _bzD(c.start_date), end_date: _bzD(c.end_date), team_id: String(t.id), code: String(t.code || ''), name: String(t.name || ''),
          shops: t.shops || 0, new_shops: t.newShops || 0, visit_shops: t.visitShops || 0, sales: t.sales || 0, bills: t.bills || 0, updated_at: at });
      });
    });
    _bzChartWrite(out);
    // แดชบอร์ดเต็มรูปเขียนต่อท้าย — ล้มเหลวต้องไม่ทำให้กราฟที่เขียนไปแล้วเสีย (กราฟกับแดชบอร์ดเป็นของคนละหน้า)
    try { _bzTableWrite(BZ_DASH, dash); } catch (e) { Logger.log('refreshBlitzChartSummary: เขียน blitz_dash ไม่สำเร็จ ' + e.message); }
    Logger.log('refreshBlitzChartSummary: ' + camps + ' แคมเปญ · ' + out.length + ' ทีม');
    return { success: true, campaigns: camps, rows: out.length, at: at };
  } finally { try { cache.remove('bzchart_busy'); } catch (e) {} }
}

/** ตั้ง trigger ทุก 5 นาที — เปิด Apps Script editor → เลือก installBlitzChartTrigger → Run ครั้งเดียว (ต้องทำทีละ env) · รันซ้ำได้ (ลบของเดิมก่อน) */
function installBlitzChartTrigger() {
  var removed = removeBlitzChartTrigger().removed;
  ScriptApp.newTrigger(BZ_CHART_HANDLER).timeBased().everyMinutes(5).create();
  Logger.log('ตั้งเวลาสรุปกราฟ BLITZ ทุก 5 นาทีแล้ว (ลบของเดิม ' + removed + ' ตัว)');
  return { success: true, everyMinutes: 5, removed: removed };
}
function removeBlitzChartTrigger() {
  var old = ScriptApp.getProjectTriggers().filter(function(t) { return t.getHandlerFunction() === BZ_CHART_HANDLER; });
  old.forEach(function(t) { ScriptApp.deleteTrigger(t); });
  return { success: true, removed: old.length };
}

/**
 * แอปมือถือ (ACTION_MAP — พนักงานที่อนุมัติแล้วทุกคน ไม่ต้องเป็นผู้อำนวยการ) · อ่านตาราง blitz_chart ตารางเดียว
 * คืน show:false เมื่อตัวแทนของผู้ใช้ไม่มีแคมเปญที่ควรโชว์ (หน้าจอซ่อนกราฟ) · เลือกแคมเปญที่กำลังแข่งก่อน ไม่งั้นอันล่าสุดที่เพิ่งจบ
 */
function getBlitzChart(user, payload) {
  var tenant = String(user.tenantId || ''), today = _todayStr(), minEnd = _bzDayShift(-BZ_CHART_KEEP_DAYS);
  /* ★ ใครเห็นแคมเปญไหน: (1) พนักงานของตัวแทนที่ทำแคมเปญนั้น (2) พนักงานฝั่งบริษัท (สังกัด TNKI/ว่าง) เห็นทุกแคมเปญ — เขาดูแลทุกตัวแทนอยู่แล้ว
     (3) ผู้อำนวยการของแคมเปญนั้น/Ultra Admin ที่ผูก LINE ไม่ว่าสังกัดไหน · รอบแรกกรองแค่ข้อ (1) → พนักงานบริษัทที่ถูกตั้งเป็นผู้อำนวยการ
     เห็นการ์ดแต่ไม่เห็นกราฟเลย (เจอจริงบน prod 30 พ.ย. 2026: บัญชี TNKI ดูแคมเปญของ BDC) */
  var companySide = !tenant || tenant === OWNER_TENANT_ID, mine = {};
  _bzViewerCampaigns(user.lineUserId).forEach(function(c) { mine[String(c.record_id)] = 1; });
  var wanted = {}, nWanted = 0;
  centralObjects(BZ_CAMPAIGNS).forEach(function(c) {
    if ((companySide || String(c.tenant_id) === tenant || mine[String(c.record_id)]) && _bzChartWanted(c, today, minEnd)) { wanted[String(c.record_id)] = c; nWanted++; }
  });
  if (!nWanted) return { success: true, show: false };
  var read = function() {
    var rows = [];
    try { rows = centralObjects(BZ_CHART); } catch (e) { rows = []; }
    return rows.filter(function(r) { return wanted[String(r.campaign_id)]; });   // wanted คัดสิทธิ์แล้ว ไม่ต้องกรองตัวแทนซ้ำ (ซ้ำจะตัดแคมเปญข้ามตัวแทนทิ้ง)
  };
  var rows = read();
  var stale = function(rs) {
    var have = {}, oldest = 0;
    rs.forEach(function(r) { have[String(r.campaign_id)] = 1; oldest = Math.max(oldest, _bzAgeMin(r.updated_at)); });
    return Object.keys(wanted).some(function(k) { return !have[k]; }) || oldest > BZ_CHART_STALE_MIN;
  };
  if (stale(rows)) {
    var cache = CacheService.getScriptCache();
    if (!cache.get('bzchart_inline')) {   // อย่างมากนาทีละครั้ง — กัน trigger ตายแล้วทุกคำขอสรุปสดซ้ำ
      cache.put('bzchart_inline', '1', 60);
      try { refreshBlitzChartSummary(); rows = read(); } catch (e) { Logger.log('getBlitzChart: สรุปสดไม่สำเร็จ ' + e.message); }
    }
  }
  var pick = null;
  rows.forEach(function(r) {
    var k = String(r.campaign_id), run = _bzActive(wanted[k], today);   // running คิดสดจากวันที่ของแคมเปญ ไม่เชื่อค่าที่เขียนไว้ในแถว (ข้ามเที่ยงคืนแล้วค่านั้นเก่าได้ถึง 5 นาที)
    if (!pick || (run && !pick.run) || (run === pick.run && (Number(k) || 0) > (Number(pick.id) || 0))) pick = { id: k, run: run };
  });
  if (!pick) return { success: true, show: false };
  var mine = rows.filter(function(r) { return String(r.campaign_id) === pick.id; })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); });
  var asOf = '';
  mine.forEach(function(r) { if (String(r.updated_at) > asOf) asOf = String(r.updated_at); });
  var f = mine[0];
  return { success: true, show: true,
    campaign: { id: pick.id, name: String(f.campaign_name || ''), startDate: _bzD(f.start_date), endDate: _bzD(f.end_date), running: pick.run },
    teams: mine.map(function(r) { return { id: String(r.team_id), code: String(r.code || ''), name: String(r.name || ''), shops: Number(r.shops) || 0,
      newShops: Number(r.new_shops) || 0, visitShops: Number(r.visit_shops) || 0, sales: Number(r.sales) || 0, bills: Number(r.bills) || 0 }; }),
    asOf: asOf };
}

// ───────────────────────── ตรวจราคาบิลแคมเปญ (1 ธ.ค. 2026) ─────────────────────────
/** ตรวจบิลของแคมเปญว่า "ราคาที่บันทึกไว้" ตรงกับ "ราคาที่ควรได้ตามกติกา BLITZ (ชุดราคาเงินสด)" ไหม — อ่านอย่างเดียว ไม่แก้อะไร
 *  เกิดจากบั๊กที่ผู้ป้อนบิลเลือก "ลูกค้าทั่วไป" แล้วตกไปราคาตั้งต่อหน่วย (ดู getPricingContextForBlitzFallback)
 *  ★ คิดซ้ำผ่าน `_priceSaleCart` ตัวเดียวกับตอนขาย (forceCash + tenantId) จึงตัดสินด้วยกติกาเดียวกันเป๊ะ ไม่ใช่เขียนสูตรเทียบชุดที่สอง
 *  ★ ของแถมไม่ส่งเข้าไปคิด (ระบบคิดของแถมให้เองจากรายการที่ซื้อ) · บิลที่ยังเป็นร่าง/ยกเลิก/ปฏิเสธไม่ตรวจ
 *  fixPath บอกว่าซ่อมทางไหนได้: 'edit' = ยังอยู่ขั้น "รออนุมัติ/อนุมัติ" และยังไม่รับเงิน/ไม่มีใบกำกับ → แก้รายการคิดราคาใหม่ได้เลย โดยไม่ขยับสถานะ
 *  (ตัวซ่อมส่ง allowConfirmed ให้ _editSalesOrderCore · ไม่ต้องให้ศูนย์กดอนุมัติก่อน — การอนุมัติคือการตัดสินใจจะส่งของ ไม่ใช่ขั้นตอนของการแก้ราคา) ·
 *  'note' = ออกใบกำกับ/รับเงิน/เลยขั้นอนุมัติไปแล้ว ต้องใช้ใบลดหนี้/เพิ่มหนี้ */
function auditBlitzBillPrices(session, payload) {
  var err = _requirePermission(session, 'staff', 'view'); if (err) return err;
  payload = payload || {};
  var G = _bzCampaignForSession(session, payload.campaignId); if (G.err) return G.err;
  return _bzAuditCore(G.camp, Number(payload.tolerance) || 0.5);
}
/** แกนตรวจราคา — ไม่ตรวจสิทธิ์ (ผู้เรียกตรวจเอง) ใช้ร่วมกับฟังก์ชันที่รันจาก Apps Script editor */
function _bzAuditCore(camp, tol) {
  var tenantId = String(camp.tenant_id), cid = String(camp.record_id);

  var custGroup = {};
  centralObjects('customers').forEach(function(c) { custGroup[String(c.record_id)] = String(c.group_id || ''); });
  var itemsBy = {};
  tenantObjectsIfExists(tenantId, 'order_items').forEach(function(it) {
    if (isFlagOn(it.is_free) || Number(it.is_free) === 1) return;
    (itemsBy[String(it.order_id)] = itemsBy[String(it.order_id)] || []).push(it);
  });
  var out = [], checked = 0, sumGap = 0;
  tenantObjectsIfExists(tenantId, 'sales_orders').forEach(function(o) {
    if (String(o.campaign_id || '') !== cid) return;
    var st = String(o.status || '');
    if (st === 'draft' || st === 'cancelled' || st === 'rejected') return;
    var raw = (itemsBy[String(o.record_id)] || []).map(function(it) { return { productId: String(it.product_id), qty: parseInt(it.qty) || 0, unitCode: it.unit_code }; });
    if (!raw.length) return;
    checked++;
    var cu = String(o.customer_id || ''), noShop = !cu || cu === '0';
    var priced = _priceSaleCart(cu, raw, o.payment_method, true, { forceCash: true, tenantId: tenantId });
    var stored = Number(o.total) || 0;
    if (!priced.success) { out.push({ id: String(o.record_id), code: String(o.order_code || ''), status: st, customerId: cu, noShop: noShop, stored: stored, expected: null, gap: null, reason: priced.message || 'คิดราคาใหม่ไม่ได้' }); return; }
    var expected = Number(priced.calc.total) || 0, gap = Math.round((stored - expected) * 100) / 100;
    if (Math.abs(gap) <= tol) return;
    sumGap += gap;
    out.push({ id: String(o.record_id), code: String(o.order_code || ''), createdAt: safeDateStr(o.created_at), status: st, customerId: cu, noShop: noShop,
      noGroup: !noShop && !custGroup[cu], paid: Number(o.paid_amount) || 0, taxInvoiceNo: String(o.tax_invoice_no || ''), stored: stored, expected: expected, gap: gap,
      fixPath: (Number(o.paid_amount) > 0 || String(o.tax_invoice_no || '')) ? 'note' : ((st === 'accepted' || st === 'confirmed' || st === 'pending_delivery') ? 'edit' : 'note'),
      teamId: String(o.team_id || '') });
  });
  out.sort(function(a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
  return { success: true, campaign: { id: cid, name: String(camp.name || '') }, checked: checked, wrong: out.length, totalGap: Math.round(sumGap * 100) / 100,
    editable: out.filter(function(x) { return x.fixPath === 'edit'; }).length, bills: out,
    basis: 'ยอดที่บันทึก (รวมภาษี) เทียบกับยอดที่คิดใหม่ด้วยกติกา BLITZ (ชุดราคาเงินสด) · gap บวก = เก็บเกินกว่าที่ควร' };
}

// ───────────────────────── รันจาก Apps Script editor (ไม่ต้องล็อกอิน ไม่ต้อง Deploy) ─────────────────────────
/* วิธีใช้: เปิด Apps Script editor ของ env นั้น → เลือกฟังก์ชัน → Run → ดูผลที่ "Execution log"
   · runAuditBlitzBillPrices   = ดูอย่างเดียว ไม่แก้อะไร
   · runRepairBlitzBillPrices  = ซ่อมใบที่แก้ได้ — **ไม่เขียนอะไรจนกว่าจะแก้ BZ_FIX.commit เป็น true** (ค่าเริ่มต้นแสดงว่าจะซ่อมอะไรบ้าง)
   editor รันโค้ดที่ HEAD ของโปรเจกต์ (หลัง clasp push) จึงไม่ต้อง Deploy → New version
   ★ ซ่อมได้เฉพาะ fixPath='edit' (ยังอยู่ขั้นรออนุมัติ/อนุมัติ ยังไม่รับเงิน ไม่มีใบกำกับ) ผ่าน _editSalesOrderCore ตัวเดียวกับที่ศูนย์ใช้ (ไม่ต้องกดอนุมัติก่อน)
   ใบที่ออกใบกำกับ/รับเงินแล้วไม่แตะ — ต้องออกใบลดหนี้ที่เมนู 1.1.3 */
var BZ_FIX = {
  campaignId: '',   // ว่าง = แคมเปญที่กำลังแข่ง ไม่มี = แคมเปญล่าสุด
  onlyCode: '',     // ซ่อมเฉพาะเลขบิลนี้ (เช่น 'SO-202611-0007') — ลองใบเดียวก่อนเสมอ
  commit: false     // true = ซ่อมจริง
};
function _bzPickCampaignForFix() {
  var camps = centralObjects(BZ_CAMPAIGNS), pick = null, today = _todayStr();
  camps.forEach(function(c) {
    if (BZ_FIX.campaignId) { if (String(c.record_id) === String(BZ_FIX.campaignId)) pick = c; return; }
    if (!pick || (_bzActive(c, today) && !_bzActive(pick, today)) || (_bzActive(c, today) === _bzActive(pick, today) && (Number(c.record_id) || 0) > (Number(pick.record_id) || 0))) pick = c;
  });
  return pick;
}
function _bzFmt(n) { return n == null ? '-' : (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function _bzLogAudit(r) {
  Logger.log('แคมเปญ ' + r.campaign.name + ' · ตรวจ ' + r.checked + ' บิล · ราคาไม่ตรง ' + r.wrong + ' บิล · ส่วนต่างรวม ' + _bzFmt(r.totalGap) + ' บาท (บวก = เก็บเกิน)');
  Logger.log('ซ่อมด้วยการแก้รายการได้เลย (edit) ' + r.editable + ' · ต้องใช้ใบลดหนี้/เพิ่มหนี้ (note) ' + (r.wrong - r.editable));
  r.bills.forEach(function(b) {
    Logger.log([b.code, String(b.createdAt || '').substring(0, 16), b.status, b.noShop ? 'ลูกค้าทั่วไป' : (b.noGroup ? 'ร้านไม่มีกลุ่ม #' + b.customerId : '#' + b.customerId),
      'บันทึก ' + _bzFmt(b.stored), 'ควรได้ ' + _bzFmt(b.expected), 'ต่าง ' + _bzFmt(b.gap), b.reason ? 'คิดไม่ได้: ' + b.reason : b.fixPath].join(' | '));
  });
}
function runAuditBlitzBillPrices() {
  var camp = _bzPickCampaignForFix();
  if (!camp) { Logger.log('ไม่พบแคมเปญ'); return { success: false, message: 'ไม่พบแคมเปญ' }; }
  var r = _bzAuditCore(camp, 0.5);
  _bzLogAudit(r);
  return { success: true, checked: r.checked, wrong: r.wrong, editable: r.editable, totalGap: r.totalGap };
}
function runRepairBlitzBillPrices() {
  var camp = _bzPickCampaignForFix();
  if (!camp) { Logger.log('ไม่พบแคมเปญ'); return { success: false, message: 'ไม่พบแคมเปญ' }; }
  var tenantId = String(camp.tenant_id), r = _bzAuditCore(camp, 0.5);
  _bzLogAudit(r);
  var todo = r.bills.filter(function(b) { return b.fixPath === 'edit' && !b.reason && (!BZ_FIX.onlyCode || b.code === BZ_FIX.onlyCode); });
  Logger.log('— ' + (BZ_FIX.commit ? 'ซ่อมจริง ' : 'ยังไม่ได้ซ่อม (BZ_FIX.commit = false) · จะซ่อม ') + todo.length + ' บิล' + (BZ_FIX.onlyCode ? ' (เฉพาะ ' + BZ_FIX.onlyCode + ')' : ''));
  if (!BZ_FIX.commit || !todo.length) return { success: true, committed: false, wouldRepair: todo.length };
  ensureTenantSheetsCurrent(tenantId);
  var sess = { displayName: 'ซ่อมราคา BLITZ (ระบบ)', username: 'system', adminUserId: 'system:blitz-price-fix', role_code: 'super_admin' };
  var ok = 0, bad = 0;
  todo.forEach(function(b) {
    var items = tenantRowsWhere(tenantId, 'order_items', 'order_id', b.id).filter(function(it) { return !(isFlagOn(it.is_free) || Number(it.is_free) === 1); })
      .map(function(it) { return { productId: String(it.product_id), unitCode: it.unit_code, qty: parseInt(it.qty) || 0 }; });
    var res = _withDocLock(function() { return _editSalesOrderCore(sess, { id: b.id, items: items }, tenantId, { allowConfirmed: true }); });
    if (res && res.success) { ok++; Logger.log('  ✓ ' + b.code + ' ' + _bzFmt(b.stored) + ' → ' + _bzFmt(res.total)); }
    else { bad++; Logger.log('  ✗ ' + b.code + ' ' + ((res && res.message) || 'ไม่สำเร็จ')); }
  });
  Logger.log('สำเร็จ ' + ok + ' · ไม่สำเร็จ ' + bad + ' — รัน runAuditBlitzBillPrices ซ้ำเพื่อตรวจว่าไม่เหลือใบที่ราคาไม่ตรง');
  return { success: true, committed: true, repaired: ok, failed: bad };
}

// ───────────────────────── ผูกบิล "ลูกค้าทั่วไป" กับร้านที่เซลส์เปิดสด (1 ธ.ค. 2026) ─────────────────────────
/* เกิดจากเซลส์ขายก่อนแล้วค่อยเปิดร้าน (หรือเปิดร้านแล้วลืมเลือก) บิลจึงค้างเป็น "ลูกค้าทั่วไป" ทั้งที่ร้านมีอยู่ในระบบแล้ว
   ผลเสีย: ยอด/ร้านที่ซื้อในแดชบอร์ดแคมเปญไม่ตรง · ใบกำกับออกให้ "ลูกค้าทั่วไป" · ประวัติซื้อของร้านขาด
   วิธีจับคู่: เวลาสร้างบิล เทียบกับเวลาสร้างร้าน (ภายใน BZ_SHOP.windowMin นาที) + คนเปิดร้านเป็นคนเดียวกับคนขายบิล
   ★ ระบบ "เสนอ" ให้ดูเท่านั้น ไม่ผูกเอง — เวลาใกล้กันไม่ได้แปลว่าร้านเดียวกัน (เซลส์เปิดหลายร้านติดกันได้) ต้องมีคนยืนยันทีละใบ
   ขั้น 1: runMatchBlitzBillShops  = ดูอย่างเดียว · ขั้น 2: ใส่คู่ที่ยืนยันแล้วใน BZ_SHOP.map แล้ว Run runAssignBlitzBillShops (commit:false = ดูก่อน)
   ผูกแล้วยอดบิลไม่เปลี่ยน (ราคาถูกคิดไว้แล้ว) ต่างแค่ว่าบิลเป็นของร้านไหน · ใบกำกับที่ออกไปแล้วไม่ถูกแก้ (ผูกไม่ได้ถ้าออกใบกำกับแล้ว) */
var BZ_SHOP = {
  windowMin: 240,   // ร้านที่สร้างห่างจากเวลาบิลไม่เกินกี่นาที (ก่อนหรือหลัง)
  radiusM: 150,     // พิกัดบิลอยู่ห่างพิกัดร้านไม่เกินกี่เมตรถึงนับว่าใกล้
  visitWindowMin: 90,   // เช็คอินร้านห่างจากเวลาบิลไม่เกินกี่นาที
  codes: [],        // จำกัดเฉพาะเลขบิลเหล่านี้ (ว่าง = ทุกบิลแคมเปญที่เป็นลูกค้าทั่วไป)
  commit: false,    // true = ผูกจริง
  map: {}           // { 'SO-202611-0068': 123, ... }  เลขบิล → record_id ของร้าน (ได้จากผล runMatchBlitzBillShops)
};
function _bzTs(str) { var t = Date.parse(String(str || '').substring(0, 19).replace(' ', 'T') + '+07:00'); return isNaN(t) ? null : t; }
function _bzNoShop(o) { var c = String(o.customer_id || ''); return !c || c === '0'; }
function _bzNoShopBills(camp) {
  var cid = String(camp.record_id), tenantId = String(camp.tenant_id), want = {};
  (BZ_SHOP.codes || []).forEach(function(c) { want[String(c)] = 1; });
  return tenantObjectsIfExists(tenantId, 'sales_orders').filter(function(o) {
    var st = String(o.status || '');
    if (String(o.campaign_id || '') !== cid || st === 'draft' || st === 'cancelled' || st === 'rejected' || !_bzNoShop(o)) return false;
    return !(BZ_SHOP.codes && BZ_SHOP.codes.length) || want[String(o.order_code)];
  }).sort(function(a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
}
/** ระยะทางเป็นเมตร (haversine) */
function _bzDistM(a, b) {
  var R = 6371000, rad = Math.PI / 180, dLa = (b.lat - a.lat) * rad, dLn = (b.lng - a.lng) * rad;
  var x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLn / 2) * Math.sin(dLn / 2);
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(x))));
}
/** ร้านที่น่าจะเป็นร้านของบิลนี้ — ใช้สามสัญญาณ (อย่างน้อยหนึ่งอย่างถึงจะเป็นตัวเลือก):
 *   เวลา = ร้านถูกสร้างใกล้เวลาบิล (ร้านเปิดสด) · พิกัด = พิกัดบิลอยู่ใกล้พิกัดร้าน (ร้านเก่าที่เซลส์ลืมเลือก) · เช็คอิน = คนขายคนเดียวกันเช็คอินร้านนี้ใกล้เวลาบิล
 *  คะแนน: พิกัดใกล้ +2 · เช็คอิน +2 · คนเปิดร้านเป็นคนขาย +1 · เวลาสร้างใกล้ +1 — เรียงคะแนนมากก่อน แล้วค่อยดูระยะ/เวลา */
function _bzShopCandidates(camp, order, ctx) {
  var bt = _bzTs(order.created_at), win = (Number(BZ_SHOP.windowMin) || 240) * 60000, vwin = (Number(BZ_SHOP.visitWindowMin) || 90) * 60000, rad = Number(BZ_SHOP.radiusM) || 150;
  var og = _bzGeo(order), seller = String(order.sale_by || ''), by = {};
  var add = function(c) { var k = String(c.record_id); return by[k] || (by[k] = { id: k, code: String(c.customer_code || ''), name: String(c.name || ''), createdAt: String(c.created_at || ''),
    gapMin: null, timeNear: false, distM: null, visitGapMin: null, sameSeller: false, openedBy: '', used: ctx.usedBy[k] || 0, score: 0 }); };
  ctx.customers.forEach(function(c) {
    if (String(c.tenant_id) !== String(camp.tenant_id)) return;
    var hit = null, ct = _bzTs(c.created_at), opened = ctx.openedBy[String(c.record_id)] || String(c.salesman_line_user_id || '');
    if (bt !== null && ct !== null && Math.abs(ct - bt) <= win) { hit = add(c); hit.timeNear = true; hit.gapMin = Math.round((ct - bt) / 60000); hit.score += 1; }
    var cg = og ? _bzGeo(c) : null;
    if (cg) { var d = _bzDistM(og, cg); if (d <= rad) { hit = hit || add(c); hit.distM = d; hit.score += 2; } }
    if (hit) { hit.openedBy = opened; hit.sameSeller = !!opened && opened === seller; if (hit.sameSeller && hit.timeNear) hit.score += 1; }
  });
  if (bt !== null && seller) (ctx.visitsBy[seller] || []).forEach(function(v) {
    var vt = _bzTs(v.check_in_at), cu = String(v.customer_id || '');
    if (vt === null || Math.abs(vt - bt) > vwin || !cu || cu === '0' || !ctx.byId[cu] || String(ctx.byId[cu].tenant_id) !== String(camp.tenant_id)) return;
    var h = add(ctx.byId[cu]), g = Math.round((vt - bt) / 60000);
    if (h.visitGapMin === null || Math.abs(g) < Math.abs(h.visitGapMin)) { if (h.visitGapMin === null) h.score += 2; h.visitGapMin = g; }
  });
  var out = Object.keys(by).map(function(k) { return by[k]; });
  out.sort(function(a, b) {
    return (b.score - a.score) || ((a.distM === null ? 1e9 : a.distM) - (b.distM === null ? 1e9 : b.distM)) || (Math.abs(a.gapMin === null ? 1e9 : a.gapMin) - Math.abs(b.gapMin === null ? 1e9 : b.gapMin));
  });
  return out;
}
function _bzShopCtx(camp) {
  var openedBy = {}, usedBy = {}, byId = {}, visitsBy = {};
  var customers = centralObjects('customers');
  customers.forEach(function(c) { byId[String(c.record_id)] = c; });
  centralObjects('customer_requests').forEach(function(r) { if (r.customer_id && String(r.customer_id) !== '0') openedBy[String(r.customer_id)] = String(r.requested_by || ''); });
  tenantObjectsIfExists(String(camp.tenant_id), 'sales_orders').forEach(function(o) {
    if (String(o.campaign_id || '') === String(camp.record_id) && !_bzNoShop(o) && String(o.status || '') !== 'cancelled') usedBy[String(o.customer_id)] = (usedBy[String(o.customer_id)] || 0) + 1;
  });
  tenantObjectsIfExists(String(camp.tenant_id), 'visits').forEach(function(v) { var l = String(v.line_user_id || ''); if (l) (visitsBy[l] = visitsBy[l] || []).push(v); });
  return { customers: customers, byId: byId, openedBy: openedBy, usedBy: usedBy, visitsBy: visitsBy };
}
function runMatchBlitzBillShops() {
  var camp = _bzPickCampaignForFix();
  if (!camp) { Logger.log('ไม่พบแคมเปญ'); return { success: false, message: 'ไม่พบแคมเปญ' }; }
  var bills = _bzNoShopBills(camp), ctx = _bzShopCtx(camp), res = [];
  Logger.log('แคมเปญ ' + camp.name + ' · บิลที่ยังเป็น "ลูกค้าทั่วไป" ' + bills.length + ' ใบ · สัญญาณ: ร้านสร้างใกล้เวลาบิล ≤' + BZ_SHOP.windowMin + ' นาที · พิกัดบิลใกล้ร้าน ≤' + BZ_SHOP.radiusM + ' ม. · คนขายเช็คอินร้านใกล้เวลาบิล ≤' + BZ_SHOP.visitWindowMin + ' นาที');
  bills.forEach(function(o) {
    var cands = _bzShopCandidates(camp, o, ctx), hasGeo = !!_bzGeo(o);
    Logger.log('▶ ' + o.order_code + ' | ' + String(o.created_at || '').substring(0, 16) + ' | ผู้ขาย ' + (_bzNameOfLine(String(o.sale_by || '')) || o.sale_by || '-') + ' | ยอด ' + _bzFmt(o.total) + ' | ' + o.status + ' | ' + (hasGeo ? 'บิลมีพิกัด' : 'บิลไม่มีพิกัด'));
    if (!cands.length) Logger.log('    (ไม่พบร้านที่ตรงสัญญาณใดเลย)');
    cands.slice(0, 5).forEach(function(c) {
      var sig = [];
      if (c.distM !== null) sig.push('พิกัดห่าง ' + c.distM + ' ม.');
      if (c.visitGapMin !== null) sig.push('คนขายเช็คอินร้านนี้ ' + (c.visitGapMin >= 0 ? '+' : '') + c.visitGapMin + ' นาที');
      if (c.timeNear) sig.push('ร้านสร้าง ' + c.createdAt.substring(0, 16) + ' (' + (c.gapMin >= 0 ? '+' : '') + c.gapMin + ' นาที)' + (c.sameSeller ? ' คนเปิดร้าน=คนขาย' : ''));
      Logger.log('    id ' + c.id + ' | ' + c.code + ' ' + c.name + ' | คะแนน ' + c.score + ' | ' + sig.join(' · ') + (c.used ? ' | มีบิลแคมเปญแล้ว ' + c.used + ' ใบ' : ''));
    });
    res.push({ code: String(o.order_code), hasGeo: hasGeo, candidates: cands.slice(0, 5) });
  });
  Logger.log('ยืนยันคู่ที่ถูกแล้วใส่ใน BZ_SHOP.map เช่น { \'' + (bills[0] ? bills[0].order_code : 'SO-…') + '\': <id ร้าน> } แล้วรัน runAssignBlitzBillShops');
  return { success: true, bills: res.length, matches: res };
}
function runAssignBlitzBillShops() {
  var camp = _bzPickCampaignForFix();
  if (!camp) { Logger.log('ไม่พบแคมเปญ'); return { success: false, message: 'ไม่พบแคมเปญ' }; }
  var tenantId = String(camp.tenant_id), cid = String(camp.record_id), pairs = Object.keys(BZ_SHOP.map || {});
  if (!pairs.length) { Logger.log('BZ_SHOP.map ว่าง — รัน runMatchBlitzBillShops ดูร้านที่ตรงก่อน แล้วใส่คู่ที่ยืนยันแล้ว'); return { success: true, committed: false, planned: 0 }; }
  var shops = {}; centralObjects('customers').forEach(function(c) { shops[String(c.record_id)] = c; });
  var orders = {}; tenantObjectsIfExists(tenantId, 'sales_orders').forEach(function(o) { orders[String(o.order_code)] = o; });
  var plan = [], bad = [];
  pairs.forEach(function(code) {
    var o = orders[code], c = shops[String(BZ_SHOP.map[code])];
    var why = !o ? 'ไม่พบบิลนี้' : String(o.campaign_id || '') !== cid ? 'ไม่ใช่บิลของแคมเปญนี้' : !_bzNoShop(o) ? 'บิลนี้มีลูกค้าแล้ว (#' + o.customer_id + ')'
      : (String(o.status) === 'cancelled' || String(o.status) === 'rejected') ? 'บิลถูกยกเลิก/ปฏิเสธ'
      : (String(o.tax_invoice_no || '') ? 'ออกใบกำกับภาษีแล้ว (' + o.tax_invoice_no + ') — ผูกชื่อลูกค้าไม่ได้ ต้องใช้ใบลดหนี้'
      : (!c ? 'ไม่พบร้าน id ' + BZ_SHOP.map[code] : String(c.tenant_id) !== tenantId ? 'ร้านนี้ไม่ใช่ของตัวแทนของแคมเปญ' : ''));
    if (why) { bad.push(code); Logger.log('  ✗ ' + code + ' ' + why); } else plan.push({ o: o, c: c });
  });
  plan.forEach(function(p) { Logger.log('  ' + (BZ_SHOP.commit ? '' : '(ยังไม่ผูก) ') + p.o.order_code + ' : ลูกค้าทั่วไป → #' + p.c.record_id + ' ' + (p.c.customer_code || '') + ' ' + p.c.name); });
  if (!BZ_SHOP.commit) { Logger.log('— ดูอย่างเดียว (BZ_SHOP.commit = false) · จะผูก ' + plan.length + ' ใบ · ผิดเงื่อนไข ' + bad.length); return { success: true, committed: false, planned: plan.length, rejected: bad.length }; }
  var by = 'ผูกลูกค้าให้บิล (ระบบ)', ok = 0;
  plan.forEach(function(p) {
    var st = String(p.o.status || ''), pay = orderPaymentStatus(p.o);
    tenantUpdate(tenantId, 'sales_orders', p.o.record_id, { customer_id: p.c.record_id, updated_at: nowStr(), updated_by: 'system:blitz-shop-link' });
    logOrderStatus(tenantId, p.o.record_id, st, st, pay, pay, 'ผูกลูกค้าให้บิล: ลูกค้าทั่วไป → ' + (p.c.customer_code || p.c.record_id) + ' ' + p.c.name + ' (จับคู่จากเวลาสร้างบิลกับเวลาสร้างร้าน)', by, 'ระบบ');
    try { touchCustomerLastSale(p.c.record_id, _dOnly(p.o.created_at)); } catch (e) {}
    ok++; Logger.log('  ✓ ' + p.o.order_code + ' → ' + p.c.name);
  });
  _bzDashDrop(cid);
  Logger.log('ผูกแล้ว ' + ok + ' ใบ · ผิดเงื่อนไข ' + bad.length + ' — ตัวเลข "ร้านที่ซื้อ" ในแดชบอร์ดอัปเดตตามรอบสรุปถัดไป (≤5 นาที)');
  return { success: true, committed: true, linked: ok, rejected: bad.length };
}

// ───────────────────────── ใบสรุปยอดขายโครงการ (พิมพ์จากมือถือ — 1 ธ.ค. 2026) ─────────────────────────
/** ใบสรุปยอดเงินที่ขายได้ของแคมเปญ: ก่อน VAT · VAT · รวม VAT (ทั้งโครงการและรายทีม) + จำนวนสินค้าที่ขายไป (แยก ลัง/แพ็ค/ชิ้น และของแถม)
 *  ★ ตัวเลขเงินมาจากภาพนิ่งภาษีที่บิลเก็บไว้ตอนขาย (_orderVat) ไม่คิดจากอัตราปัจจุบัน — ก่อนภาษี = ตัวเดียวกับแดชบอร์ด (orderExVat) จึงตรงกันเสมอ
 *  ★ รวม VAT = ก่อนภาษี + VAT ที่บวกกันบนใบนี้ (ไม่ใช่ผลรวม total ของบิลที่อาจต่างกันเศษสตางค์) — ตัวเลขสามช่องบนกระดาษบวกกันลงตัวเป๊ะ
 *  ★ นับบิลชุดเดียวกับแดชบอร์ด: ไม่ใช่ร่าง/ยกเลิก/ปฏิเสธ · บิลร่างแยกจำนวนไว้บอกท้ายใบ
 *  ★ จำนวนสินค้านับ "จำนวนตามหน่วยที่ขายจริง" (ลัง/แพ็ค/ชิ้น แยกคอลัมน์ ไม่แปลงรวมกัน — แปลงแล้วคนอ่านเทียบกับใบสั่งขายไม่ได้) + รวมเป็นหน่วยฐาน · ของแถมแยกคอลัมน์ ไม่ปนจำนวนที่ขาย
 *  สิทธิ์: ผู้อำนวยการของแคมเปญ (หรือ super_admin ที่ผูก LINE) ผ่าน _bzMobileCamp · payload: { campaignId? } */
function getBlitzSalesSummary(lineUserId, payload) {
  payload = payload || {};
  var G = _bzMobileCamp(lineUserId, payload.campaignId, false); if (G.err) return G.err;
  /* ★ แคช 45 วิต่อแคมเปญ (เหมือนแดชบอร์ด) — อ่านบิล+รายการสินค้าจากไฟล์ตัวแทนช้า ~3-5 วิ · สิทธิ์ตรวจก่อนแคชเสมอ (ผ่าน _bzMobileCamp ข้างบน)
     ใบสรุปที่พิมพ์ส่งผู้บริหารต้องไม่เก่าเกินนาที: refresh:true = ข้ามแคช · เวลาที่พิมพ์บนใบ (printedAt) คือเวลาที่คำนวณจริง ไม่ใช่เวลาที่เปิดดู */
  var cache = CacheService.getScriptCache(), ck = 'bzsum_' + G.camp.record_id;
  if (!payload.refresh) { try { var hit = cache.get(ck); if (hit) { var o = JSON.parse(hit); o.cached = true; return o; } } catch (e) {} }
  var out = _bzBuildSalesSummary(G.camp);
  try { cache.put(ck, JSON.stringify(out), 45); } catch (e2) {}
  return out;
}
function _bzBuildSalesSummary(camp) {
  var tenantId = String(camp.tenant_id), cid = String(camp.record_id), s = _bzD(camp.start_date);
  var teams = centralObjects(BZ_TEAMS).filter(function(t) { return String(t.campaign_id) === cid; })
    .sort(function(a, b) { return String(a.code).localeCompare(String(b.code)); });
  var T = {}, order = [];
  teams.forEach(function(t) { T[String(t.record_id)] = { id: String(t.record_id), code: String(t.code || ''), name: String(t.name || ''), bills: 0, exVat: 0, vat: 0 }; order.push(T[String(t.record_id)]); });
  var tot = { bills: 0, exVat: 0, vat: 0, drafts: 0 };

  var olderThanStart = function(rows) { return !s || (rows.length > 0 && _bzD(rows[0].created_at) < s); };
  var okIds = {}, minId = 0;
  _bzTail(tenantId, 'sales_orders', 300, olderThanStart).forEach(function(o) {
    if (String(o.campaign_id || '') !== cid) return;
    var st = String(o.status || '');
    if (st === 'cancelled' || st === 'rejected') return;
    if (st === 'draft') { tot.drafts++; return; }
    var v = _orderVat(o), t = T[String(o.team_id)] || (T[String(o.team_id)] = { id: String(o.team_id), code: '', name: '(ไม่ระบุทีม)', bills: 0, exVat: 0, vat: 0 });
    if (order.indexOf(t) < 0) order.push(t);
    t.bills++; t.exVat += v.exVat; t.vat += v.vat; tot.bills++; tot.exVat += v.exVat; tot.vat += v.vat;
    var id = parseInt(o.record_id) || 0; okIds[String(o.record_id)] = 1; if (!minId || id < minId) minId = id;
  });

  var prodMeta = {};
  centralObjects('products').forEach(function(p) { prodMeta[String(p.record_id)] = p; });
  /* ★ ขนาดลัง/แพ็คต่อสินค้า (หน่วยฐานต่อ 1 หน่วย) — ใช้แปลงยอดขายทุกหน่วยเป็น "ลัง (เต็ม) + เศษเป็นแพ็ค + เศษชิ้น" ไม่ใช้ทศนิยม (เคลียร์ของหลังบ้านไม่ได้)
     ไม่มีขนาดลัง = แปลงไม่ได้ ไม่เดา (แสดงตามหน่วยที่ขายจริง) */
  var ctF = {}, pkF = {};
  centralObjects('product_units').forEach(function(u) {
    var f = parseFloat(u.unit_factor) || 0; if (f <= 0) return;
    if (isCaseUnit(u.unit_code)) ctF[String(u.product_id)] = f; else if (isPackUnit(u.unit_code)) pkF[String(u.product_id)] = f;
  });
  var P = {};
  if (tot.bills) {
    _bzTail(tenantId, 'order_items', 600, function(rows) { return rows.length > 0 && (parseInt(rows[0].order_id) || 0) < minId; }).forEach(function(it) {
      if (!okIds[String(it.order_id)]) return;
      var pid = String(it.product_id), free = isFlagOn(it.is_free) || Number(it.is_free) === 1;
      var p = P[pid] || (P[pid] = { productId: pid, code: String((prodMeta[pid] || {}).product_code || ''), name: String((prodMeta[pid] || {}).name || '(สินค้าถูกลบ)'),
        CT: 0, PK: 0, PC: 0, freeCT: 0, freePK: 0, freePC: 0, baseQty: 0, freeBase: 0, ctFactor: ctF[pid] || 0, pkFactor: pkF[pid] || 0 });
      var u = normUnitCode(it.unit_code), q = parseFloat(it.qty) || 0, b = parseFloat(it.base_qty) || 0;
      var key = (u === 'CT' || u === 'PK') ? u : 'PC';
      if (free) { p['free' + key] += q; p.freeBase += b; } else { p[key] += q; p.baseQty += b; }
    });
  }
  var r2 = function(n) { return Math.round(n * 100) / 100; };
  var products = Object.keys(P).map(function(k) { return P[k]; }).sort(function(a, b) { return String(a.code).localeCompare(String(b.code), undefined, { numeric: true }) || String(a.name).localeCompare(String(b.name), 'th'); });
  var ptot = { CT: 0, PK: 0, PC: 0, freeCT: 0, freePK: 0, freePC: 0, baseQty: 0, freeBase: 0, ctn: 0, pack: 0, pcs: 0, noFactor: 0 };
  products.forEach(function(p) {
    ['CT', 'PK', 'PC', 'freeCT', 'freePK', 'freePC', 'baseQty', 'freeBase'].forEach(function(k) { ptot[k] += p[k]; });
    /* ลัง = จำนวนเต็มลังจากยอดรวมหน่วยฐาน · แพ็ค = เศษที่เหลือหารขนาดแพ็ค (ปัดลง) · ชิ้น = เศษสุดท้าย (หน้าจอต่อท้ายในช่องแพ็ค) · ไม่นับของแถม */
    var n = Math.round(p.baseQty * 1e6) / 1e6;
    if (p.ctFactor > 0) {
      p.ctn = Math.floor(n / p.ctFactor); var rem = Math.round((n - p.ctn * p.ctFactor) * 1e6) / 1e6;
      if (p.pkFactor > 0) { p.pack = Math.floor(rem / p.pkFactor); p.pcs = Math.round((rem - p.pack * p.pkFactor) * 1e6) / 1e6; } else { p.pack = 0; p.pcs = rem; }
    } else { p.ctn = p.CT; p.pack = p.PK; p.pcs = p.PC; if (n > 0) ptot.noFactor++; }
    ptot.ctn += p.ctn; ptot.pack += p.pack; ptot.pcs += p.pcs;
  });
  var money = function(x) { var ex = r2(x.exVat), vat = r2(x.vat); return { bills: x.bills, exVat: ex, vat: vat, total: r2(ex + vat) }; };
  return { success: true, campaign: { id: cid, name: String(camp.name || ''), startDate: s, endDate: _bzD(camp.end_date), tenantName: _bzTenantName(tenantId) },
    totals: money(tot), drafts: tot.drafts, teams: order.filter(function(t) { return t.bills; }).map(function(t) { var m = money(t); m.code = t.code; m.name = t.name; return m; }),
    products: products, productTotals: ptot, printedAt: nowStr(),
    basis: 'บิลที่ยืนยันแล้วของแคมเปญ ไม่รวมบิลร่าง/ยกเลิก/ปฏิเสธ · ก่อน VAT + VAT = รวม VAT · VAT ตามอัตราที่บิลเก็บไว้ตอนขาย' };
}

/** ═══ รายงานรายละเอียดการขายของโครงการ (ส่งออก CSV) — ผู้อำนวยการเปิดจากแอปมือถือ (เจ้าของระบบสั่ง 3 ธ.ค. 2026) ═══
 *  1 แถว = 1 บรรทัดสินค้าในบิล · นับบิลชุดเดียวกับใบสรุป/แดชบอร์ด (ไม่ร่าง/ยกเลิก/ปฏิเสธ) · สิทธิ์เดียวกัน (_bzMobileCamp)
 *  ★ ราคาขายสุทธิ = "ยอดของบรรทัด" หลังหักส่วนลดทุกชั้น ก่อนภาษี — ใช้ soldNetByItem + lineExVat ตัวเดียวกับรายงานยอดขาย ไม่คิดสูตรเอง
 *    เศษสตางค์จากการถอดภาษีรายบรรทัดไปลงบรรทัดสุดท้ายที่มีเงิน → ผลรวมของใบ = ยอดก่อนภาษีบนบิลเป๊ะ (ตรงกับใบสรุป)
 *    ต่างกันเกินกว่าเศษปัด = ข้อมูลบรรทัดไม่ครบ ไม่กลบ — นับใน mismatchBills ให้หน้าจอเตือน
 *  ★ ของแถมออกเป็นแถวด้วย (ยอด 0 · free:true)
 *  ★ อำเภอ/จังหวัด: ใช้ของในทะเบียนก่อน · ไม่มี (ร้านที่เซลส์เปิดสด/ลูกค้าทั่วไป) → หาจากพิกัดร้าน แล้วจึงพิกัดตอนบันทึกบิล (geoAreaResolver) · ไม่มีพิกัด = ว่าง ไม่เดาจากข้อความที่อยู่
 *  ★ ความเร็ว (ผู้ใช้แจ้งว่าช้ามาก 3 ธ.ค. 2026): จำผลทั้งรายงานไว้ใน cache (แข่งอยู่ 60 วิ · จบแล้ว 30 นาที · refresh:true ข้าม) · สิทธิ์ตรวจก่อนแคชเสมอ
 *    คำขอปกติใช้เฉพาะอำเภอ/จังหวัดที่เคยหาไว้ ไม่ถามแผนที่ — จุดที่ค้างหน้าจอขอซ้ำด้วย geo:true เบื้องหลัง
 *  payload: { campaignId?, refresh?, geo? } */
function getBlitzSalesDetail(lineUserId, payload) {
  payload = payload || {};
  var G = _bzMobileCamp(lineUserId, payload.campaignId, false); if (G.err) return G.err;
  var key = 'bzrep2_' + G.camp.record_id;   // เลขท้าย = รุ่นรูปแบบผลลัพธ์ (เพิ่ม visits แล้วต้องไม่หยิบผลรุ่นเก่าจาก cache)
  if (!payload.refresh && !payload.geo) {
    try { var hit = _cacheBigGet(key); if (hit) { var o = JSON.parse(hit); o.cached = true; return o; } } catch (e) {}
  }
  var started = Date.now();
  var out = _bzBuildSalesDetail(G.camp, !!payload.geo);
  out.ms = Date.now() - started;
  try { _cacheBigPut(key, JSON.stringify(out), _bzActive(G.camp, _todayStr()) ? 60 : 1800); } catch (e2) { Logger.log('bzrep cache: ' + e2.message); }
  return out;
}
function _bzBuildSalesDetail(camp0, geoLookup) {
  var camp = camp0, tenantId = String(camp.tenant_id), cid = String(camp.record_id), s = _bzD(camp.start_date);
  var r2 = function(n) { return Math.round(n * 100) / 100; };

  var teamName = {}, teamCode = {};
  centralObjects(BZ_TEAMS).forEach(function(t) {
    if (String(t.campaign_id) !== cid) return;
    teamName[String(t.record_id)] = String(t.name || t.code || ''); teamCode[String(t.record_id)] = String(t.code || '');
  });

  var olderThanStart = function(rows) { return !s || (rows.length > 0 && _bzD(rows[0].created_at) < s); };
  var orders = [], byId = {}, minId = 0;
  _bzTail(tenantId, 'sales_orders', 300, olderThanStart).forEach(function(o) {
    if (String(o.campaign_id || '') !== cid) return;
    var st = String(o.status || '');
    if (st === 'cancelled' || st === 'rejected' || st === 'draft') return;
    orders.push(o); byId[String(o.record_id)] = o;
    var id = parseInt(o.record_id) || 0; if (!minId || id < minId) minId = id;
  });

  var items = {};
  if (orders.length) {
    _bzTail(tenantId, 'order_items', 600, function(rows) { return rows.length > 0 && (parseInt(rows[0].order_id) || 0) < minId; }).forEach(function(it) {
      var k = String(it.order_id);
      if (byId[k]) (items[k] = items[k] || []).push(it);
    });
  }

  var prod = {}, cust = {}, prov = {}, dist = {};
  centralObjects('products').forEach(function(p) { prod[String(p.record_id)] = p; });
  centralObjects('customers').forEach(function(c) { cust[String(c.record_id)] = c; });
  centralObjects('provinces').forEach(function(p) { prov[String(p.id)] = String(p.name || ''); });
  centralObjects('districts').forEach(function(d) { dist[String(d.id)] = String(d.name || ''); });

  orders.sort(function(a, b) {
    return String(teamCode[String(a.team_id)] || '').localeCompare(String(teamCode[String(b.team_id)] || '')) ||
      String(safeDateStr(a.created_at)).localeCompare(String(safeDateStr(b.created_at))) || (Number(a.record_id) || 0) - (Number(b.record_id) || 0);
  });

  var rows = [], mismatch = 0, total = 0, gpsRows = 0;
  var area = geoAreaResolver(geoLookup);
  orders.forEach(function(o) {
    var list = items[String(o.record_id)] || [];
    var net = list.length ? soldNetByItem(o, list) : {};
    var c = cust[String(o.customer_id)] || null;
    var noShop = !o.customer_id || String(o.customer_id) === '0';
    var sum = 0, lastPaid = -1;
    var amphoe = c ? (dist[String(c.district_id)] || '') : '', province = c ? (prov[String(c.province_id)] || '') : '', fromGps = false;
    if (list.length && (!amphoe || !province)) {
      var g = (c && area.get(c.lat, c.lng)) || area.get(o.lat, o.lng);
      // จังหวัดในทะเบียนกับจังหวัดจากพิกัดต้องไม่ขัดกัน ไม่งั้นได้คู่อำเภอ/จังหวัดที่ไม่มีอยู่จริง
      if (g && (!province || !g.province || _geoBare(province) === _geoBare(g.province))) {
        if (!amphoe && g.district) { amphoe = g.district; fromGps = true; }
        if (!province && g.province) { province = g.province; fromGps = true; }
      }
    }
    var lines = list.map(function(it) {
      var free = isFlagOn(it.is_free) || Number(it.is_free) === 1;
      var amt = free ? 0 : lineExVat(o, { line_total: net[String(it.record_id)] || 0, tax_status: it.tax_status });
      sum = r2(sum + amt);
      var p = prod[String(it.product_id)] || {};
      return {
        teamId: String(o.team_id || ''), team: teamName[String(o.team_id)] || '(ไม่ระบุทีม)',
        docNo: String(o.order_code || ''), date: _bzD(o.created_at),
        recordedBy: _saleByLabel(o.sale_by),   // ผู้บันทึกบิล (sale_by) — ป้ายชื่อตัวเดียวกับรายงานยอดขาย
        shopName: c ? customerFullName(c) : (noShop ? 'ลูกค้าทั่วไป' : '(ไม่พบร้านในทะเบียน)'),
        shopCode: c ? String(c.customer_code || '') : '',
        district: amphoe, province: province, areaFromGps: fromGps,
        address: c ? String(c.address || '') : '',
        productCode: String(p.product_code || ''), productName: String(p.name || '(สินค้าถูกลบ)'),
        qty: parseFloat(it.qty) || 0, unit: unitLabelOf(it.unit_code), net: amt, free: free
      };
    });
    lines.forEach(function(l, i) { if (!l.free && l.net > 0) lastPaid = i; });
    var target = orderExVat(o), diff = r2(target - sum);
    if (diff !== 0) {
      if (lastPaid >= 0 && Math.abs(diff) <= 0.02 * lines.length + 0.02) lines[lastPaid].net = r2(lines[lastPaid].net + diff);
      else mismatch++;
    }
    lines.forEach(function(l) { total = r2(total + l.net); rows.push(l); if (l.areaFromGps) gpsRows++; });
    if (!lines.length) mismatch++;
  });

  var visits = _bzVisitRows(camp, orders, { teamName: teamName, teamCode: teamCode, cust: cust, prov: prov, dist: dist, area: area });

  return { success: true, campaign: { id: cid, name: String(camp.name || ''), startDate: s, endDate: _bzD(camp.end_date), tenantName: _bzTenantName(tenantId) },
    visits: visits,
    rows: rows, bills: orders.length, total: total, mismatchBills: mismatch, gpsRows: gpsRows, geoPending: area.stats.pending, asOf: nowStr() };
}

/** แถวของแท็บ "ร้านเยี่ยม" — ร้านชุดเดียวกับที่แดชบอร์ดนับ (หนึ่งแถว = หนึ่งร้านต่อทีม) · orders = บิลที่นับของแคมเปญ (ใช้ตัดร้านที่ซื้อแล้ว) */
function _bzVisitRows(camp, orders, ctx) {
  var tenantId = String(camp.tenant_id), cid = String(camp.record_id);
  var s = _bzD(camp.start_date), e = _bzD(camp.end_date);
  var lineToTeam = {};
  centralObjects(BZ_MEMBERS).forEach(function(m) {
    var l = String(m.line_user_id || '');
    if (String(m.campaign_id) === cid && l && ctx.teamName.hasOwnProperty(String(m.team_id))) lineToTeam[l] = String(m.team_id);
  });
  var bought = {};
  orders.forEach(function(o) {
    var cu = String(o.customer_id || '');
    if (cu && cu !== '0') (bought[String(o.team_id)] || (bought[String(o.team_id)] = {}))[cu] = 1;
  });
  var seen = _bzCollectVisits(tenantId, s, e, lineToTeam);
  var notes = {};
  var ids = {};
  Object.keys(seen.shops).forEach(function(k) { Object.keys(seen.shops[k]).forEach(function(key) { seen.shops[k][key].visits.forEach(function(v) { ids[String(v.record_id)] = 1; }); }); });
  if (Object.keys(ids).length) {
    _bzTail(tenantId, 'visit_notes', 300, function(rows) { return !s || (rows.length > 0 && _bzD(rows[0].created_at) < s); }).forEach(function(n) {
      var k = String(n.visit_id), t = String(n.note || '').trim();
      if (ids[k] && t) (notes[k] || (notes[k] = [])).push(t);
    });
  }

  var rows = [];
  Object.keys(seen.shops).forEach(function(teamId) {
    var set = _bzDropBought(seen.shops[teamId], bought[teamId] || {});
    Object.keys(set).forEach(function(key) {
      var en = set[key], c = en.customerId ? ctx.cust[String(en.customerId)] : null, req = en.req;
      var events = en.visits.map(function(v) { return { at: String(safeDateStr(v.check_in_at)), by: v.line_user_id, lat: v.lat, lng: v.lng }; });
      if (req) events.push({ at: String(safeDateStr(req.requested_at)), by: req.requested_by, lat: req.lat, lng: req.lng });
      events.sort(function(a, b) { return a.at.localeCompare(b.at); });
      var first = events[0] || { at: '', by: '' };
      var amphoe = c ? (ctx.dist[String(c.district_id)] || '') : '', province = c ? (ctx.prov[String(c.province_id)] || '') : '', fromGps = false;
      if (!amphoe || !province) {
        var g = c ? ctx.area.get(c.lat, c.lng) : null;
        for (var i = 0; !g && i < events.length; i++) g = ctx.area.get(events[i].lat, events[i].lng);
        if (g && (!province || !g.province || _geoBare(province) === _geoBare(g.province))) {
          if (!amphoe && g.district) { amphoe = g.district; fromGps = true; }
          if (!province && g.province) { province = g.province; fromGps = true; }
        }
      }
      var note = [req ? String(req.note || '').trim() : ''];
      en.visits.forEach(function(v) { note = note.concat(notes[String(v.record_id)] || []); });
      rows.push({
        teamId: teamId, team: ctx.teamName[teamId] || '(ไม่ระบุทีม)', recordedBy: _saleByLabel(first.by),
        date: first.at.substring(0, 10), time: first.at.substring(11, 16),
        shopName: c ? customerFullName(c) : (req ? String(req.name || '') : '(ไม่พบร้านในทะเบียน)'),
        shopCode: c ? String(c.customer_code || '') : (req ? String(req.customer_code || '') : ''),
        district: amphoe, province: province, areaFromGps: fromGps,
        source: req ? (en.visits.length ? 'เปิดร้านใหม่ + เช็คอิน' : 'เปิดร้านใหม่') : 'เช็คอิน',
        isNew: !!req, checkins: en.visits.length,
        note: note.filter(String).join(' · '),
        address: c ? String(c.address || '') : (req ? String(req.address || '') : '')
      });
    });
  });
  var code = ctx.teamCode;
  return rows.sort(function(a, b) {
    return String(code[a.teamId] || '').localeCompare(String(code[b.teamId] || '')) || (a.date + a.time).localeCompare(b.date + b.time) || a.shopName.localeCompare(b.shopName, 'th');
  });
}

var BLITZ_VIEWER_ACTION_MAP = { getBlitzSalesDetail: 1, getBlitzSalesSummary: 1, getBlitzDashboard: 1, getBlitzDirectorHome: 1, getBlitzTeamsMobile: 1, saveBlitzMemberMobile: 1, removeBlitzMemberMobile: 1, getBlitzTeamLocations: 1 };
function _handleBlitzViewerCore(lineUserId, action, payload) {
  try {
    if (action === 'getBlitzDashboard') return getBlitzDashboard(lineUserId, payload || {});
    if (action === 'getBlitzDirectorHome') return getBlitzDirectorHome(lineUserId, payload || {});
    if (action === 'getBlitzTeamsMobile') return getBlitzTeamsMobile(lineUserId, payload || {});
    if (action === 'saveBlitzMemberMobile') return saveBlitzMemberMobile(lineUserId, payload || {});
    if (action === 'removeBlitzMemberMobile') return removeBlitzMemberMobile(lineUserId, payload || {});
    if (action === 'getBlitzTeamLocations') return getBlitzTeamLocations(lineUserId, payload || {});
    if (action === 'getBlitzSalesSummary') return getBlitzSalesSummary(lineUserId, payload || {});
    if (action === 'getBlitzSalesDetail') return getBlitzSalesDetail(lineUserId, payload || {});
    return { success: false, message: 'ไม่พบ action: ' + action };
  } catch (e) {
    Logger.log('ERROR [' + action + ']: ' + (e.stack || e.message));
    return { success: false, message: 'ระบบผิดพลาด: ' + e.message };
  }
}
