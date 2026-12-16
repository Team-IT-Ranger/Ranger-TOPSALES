/**
 * ===================== AUTH =====================
 * Backend นี้เป็น JSON API ล้วนๆ — ไม่มี HtmlService/doGet เสิร์ฟหน้าเว็บอีกต่อไป
 * หน้าตาทั้งหมด (LIFF มือถือ + Admin App) อยู่คนละโปรเจกต์ (Admin App ขึ้น GitHub Pages, Mobile ขึ้น Vercel) แล้วเรียก API นี้ผ่าน fetch()
 *
 * doPost(e) เป็นทางเข้าเดียวของทุก action แยกเป็น 3 กลุ่มตามการยืนยันตัวตน:
 *  1) Public   — ยังไม่มีตัวตน (lineLoginUrl, lineExchangeCode, registerUser, checkUser, adminLogin)
 *  2) Mobile   — ต้องมีตัวตน LINE ที่ยืนยันแล้วและได้รับอนุมัติ (ดู ACTION_MAP + _handleMobileActionCore ใน 05_router.gs)
 *
 * ตัวตนของฝั่ง Mobile มาจาก `idToken` ที่ LIFF ออกให้ ไม่ใช่ `lineUserId` ที่หน้าเว็บพิมพ์มาเอง —
 * ทุกทางเข้าที่ผูกกับตัวตน LINE ต้องผ่าน resolveLineIdentity() ใน 27_line_auth.gs เสมอ
 *  3) Admin    — ต้องมี token ที่ valid (ดู ADMIN_ACTION_MAP + _handleAdminActionCore ใน 05_router.gs)
 */

// ===================== LINE LOGIN =====================
function buildLoginUrl(redirectUrl, state) {
  var cfg = getConfig();
  // state: หน้าเว็บสุ่มมาเองแล้วเทียบตอน LINE ส่งกลับ (กันคนอื่นยัด callback ให้) — ไม่ส่งมาก็ใช้ค่าเดิมของระบบเก่า
  var st = String(state || '').replace(/[^A-Za-z0-9_-]/g, '').substring(0, 64) || 'salesranger123';
  return 'https://access.line.me/oauth2/v2.1/authorize' +
    '?response_type=code' +
    '&client_id=' + cfg.LINE_CHANNEL_ID +
    '&redirect_uri=' + encodeURIComponent(redirectUrl) +
    '&state=' + encodeURIComponent(st) +
    '&scope=profile%20openid';
}

// แลก code (จาก LINE redirect กลับมาที่หน้าเว็บ frontend) เป็นโปรไฟล์ + สถานะผู้ใช้
// CHANNEL_SECRET อยู่ที่นี่เท่านั้น ไม่เคยส่งออกไปฝั่ง frontend/browser
function _lineExchangeCode(payload) {
  if (!payload.code) return { success: false, message: 'ไม่พบ code จาก LINE' };
  var redirectUrl = payload.redirectUrl || getConfig().ENDPOINT_URL;

  // กัน double-exchange ของ code เดิม (เช่น browser prefetch/refresh ซ้ำ)
  var cache = CacheService.getScriptCache();
  var cacheKey = 'code_' + String(payload.code).substring(0, 20);
  if (cache.get(cacheKey)) return { success: false, message: 'code นี้ถูกใช้ไปแล้ว กรุณาล็อกอินใหม่' };
  cache.put(cacheKey, '1', 60);

  var lineProfile = getLineProfile(payload.code, redirectUrl);
  if (!lineProfile || !lineProfile.userId) {
    return { success: false, message: 'ดึงโปรไฟล์ไม่ได้ กรุณาตรวจสอบ Channel ID หรือ Channel Secret' };
  }

  var userStatus = checkUser(lineProfile.userId);
  return { success: true, lineProfile: lineProfile, userStatus: userStatus };
}

function getLineProfile(code, redirectUrl) {
  var cfg = getConfig();
  var options = {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: redirectUrl,
      client_id: cfg.LINE_CHANNEL_ID,
      client_secret: cfg.LINE_CHANNEL_SECRET
    },
    muteHttpExceptions: true
  };
  var response = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/token', options);
  var tokenData = JSON.parse(response.getContentText());
  if (tokenData.error) throw new Error('LINE API ตอบกลับว่า: ' + tokenData.error_description);

  if (tokenData.id_token) {
    var payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(tokenData.id_token.split('.')[1])).getDataAsString();
    var jwt = JSON.parse(payload);
    return { userId: jwt.sub, displayName: jwt.name };
  }
  return null;
}

// liff_users: line_user_id, display_name, role, tenant_id, status, last_login
function checkUser(lineUid) {
  var sheet = centralSheet('liff_users');
  var data = sheet.getDataRange().getValues();
  /* ★ อ่านคอลัมน์ expires_at ตามชื่อหัว (25 พ.ย. 2026) — 6 ช่องแรกยังเป็นตำแหน่งเดิมเสมอ คอลัมน์ใหม่ต่อท้าย
     ชีตที่ยังไม่มีคอลัมน์นี้ = ไม่มีวันหมดอายุ ไม่ใช่ error (ก่อน deploy/ก่อนมีใครอนุมัติแบบใหม่) */
  var expCol = (data[0] || []).indexOf('expires_at');
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === lineUid) {
      /* last_login: เขียนลงชีตไม่เกิน 10 นาทีครั้ง — การเขียนทุกคำขอทำให้ทุกหน้าของแอปมือถือช้าลง */
      var seen = null;
      try { seen = CacheService.getScriptCache(); } catch (e) {}
      if (!seen || !seen.get('lastlogin_' + lineUid)) {
        sheet.getRange(i + 1, 6).setValue(new Date());
        if (seen) seen.put('lastlogin_' + lineUid, '1', 600);
      }
      var exp = expCol === -1 ? '' : _saDateStr(data[i][expCol]);
      return {
        exists: true,
        name: data[i][1],
        role: data[i][2],
        tenantId: data[i][3],
        status: data[i][4],
        /* ★ expired แยกจาก status โดยตั้งใจ — status ยังเป็น 'Yes' (ตรวจย้อนได้ว่าเคยอนุมัติ) แต่ใช้งานไม่ได้แล้ว
           ทุกด่านที่เช็ค "อนุมัติแล้วไหม" ต้องดู expired ด้วย (ดูหัวไฟล์ 61_staff_approval.gs) */
        expiresAt: exp,
        expired: !!exp && exp < _saToday()
      };
    }
  }
  return { exists: false };
}

// userData: { lineUid, name, schema(=tenantId) } — lineUid ถูกแทนที่ด้วยตัวตนที่ยืนยันแล้วใน doPost
function registerUser(userData) {
  if (!userData || !userData.lineUid) return { success: false, message: 'ไม่พบตัวตนผู้ใช้' };
  if (!String(userData.name || '').trim()) return { success: false, message: 'กรุณากรอกชื่อ-สกุล' };
  // ต้องเลือกสังกัด (ตัวแทนที่ยังเปิดใช้งาน) เสมอ — กติกาเดียวกับแอปแอดมิน ดู 29_admin_signup.gs
  if (!String(userData.schema || '').trim()) return { success: false, message: 'กรุณาเลือกสังกัด (ตัวแทนจำหน่าย) ก่อนลงทะเบียน' };
  if (!_activeTenantRow(userData.schema)) return { success: false, message: 'ไม่พบตัวแทนจำหน่ายที่เลือก (หรือถูกปิดการใช้งานอยู่)' };
  var existing = checkUser(userData.lineUid);   // กดสมัครซ้ำ/เน็ตกระตุก แล้วได้แถวซ้ำกันในชีต
  if (existing.exists) return { success: true, already: true, message: 'บัญชีนี้ลงทะเบียนไว้แล้ว (สถานะ: ' + (existing.status || '-') + ')' };
  centralEnsureColumns('liff_users');     // requested_at เป็นคอลัมน์ใหม่ — ไม่มีคอลัมน์ = ค่าถูกทิ้งเงียบๆ (ดู 02_helpers)
  centralAppend('liff_users', {
    line_user_id: userData.lineUid,
    display_name: userData.name,
    role: 'van_sales',
    tenant_id: userData.schema,
    status: 'No',                         // 'No' = รอผู้ดูแลอนุมัติ — ที่เมนู "พนักงานขาย" ของแอดมิน หรือหน้าอนุมัติในแอปมือถือ (61_staff_approval.gs)
    last_login: new Date(),
    requested_at: nowStr(),
    campaign: _saCampaignOf(userData.campaign)   // ป้ายแคมเปญ (sales blitz) — ไม่รู้จัก/ว่าง = สมัครปกติ
  });
  // ส่งการ์ดเข้ากลุ่ม LINE ของผู้อนุมัติ — ล้มเหลวต้องไม่ล้มการสมัคร (คนสมัครไปแล้ว) แอดมินยังเห็นในคิวเหมือนเดิม
  try { _saNotifyNewRequest(userData.lineUid, userData.name, userData.schema, _saCampaignOf(userData.campaign)); }
  catch (e) { Logger.log('registerUser notify: ' + (e && e.message || e)); }
  return { success: true, pending: true, message: 'ลงทะเบียนแล้ว — รอผู้ดูแลระบบอนุมัติก่อนเริ่มใช้งาน' };
}

// รายชื่อตัวแทนที่ active — frontend ใช้แสดง dropdown ตอนลงทะเบียนพนักงานใหม่
// เป็น action สาธารณะ (ยังไม่ล็อกอิน) → คืนเฉพาะ id/ชื่อ/ภาค ห้ามคืนทั้งแถว (มี sheet_file_id ของตัวแทน)
// is_active: เขียนเป็นข้อความ 'TRUE' แต่ Sheets แปลงเป็น boolean true เอง อ่านกลับมาได้ true → ใช้ _isTrue (17_pricing.gs)
function listActiveTenants() {
  var rows = centralObjects('tenants').filter(function(t) { return isFlagOn(t.is_active); });
  return { success: true, data: rows.map(function(t) { return { tenant_id: t.tenant_id, name: t.name, region: t.region || '' }; }) };
}

// ===================== ADMIN LOGIN =====================
function _hashPassword(password, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password);
  return raw.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}

// payload: { username, password }
function adminLogin(payload) {
  var username = String(payload.username || '').trim();
  var password = String(payload.password || '');
  if (!username || !password) return { success: false, message: 'กรุณากรอก username และ password' };

  var users = centralObjects('admin_users');
  var found = null;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].username).toLowerCase() === username.toLowerCase()) { found = users[i]; break; }
  }
  if (!found) return { success: false, message: 'ไม่พบผู้ใช้งานนี้' };
  if (String(found.status) === ADMIN_STATUS_PENDING) {
    return { success: false, pendingApproval: true, message: 'บัญชีนี้รอผู้ดูแลระบบอนุมัติอยู่ — เข้าใช้งานได้หลังได้รับอนุมัติและกำหนดสิทธิ์แล้ว' };
  }
  if (String(found.status) === ADMIN_STATUS_REJECTED) return { success: false, message: 'คำขอใช้งานของบัญชีนี้ถูกปฏิเสธ — ติดต่อผู้ดูแลระบบ' };
  if (String(found.status) !== ADMIN_STATUS_ACTIVE) return { success: false, message: 'บัญชีนี้ถูกระงับการใช้งาน' };
  if (!String(found.role_code || '').trim()) return { success: false, message: 'บัญชีนี้ยังไม่ได้กำหนดบทบาท — ติดต่อผู้ดูแลระบบ' };
  // บัญชีที่สมัครผ่าน LINE ไม่มีรหัสผ่านโดยตั้งใจ (ตัวตนยืนยันด้วย LINE แล้ว ไม่ตั้งรหัสซ้ำซ้อน)
  if (!String(found.password_hash || '').trim()) {
    return { success: false, lineOnly: true, message: 'บัญชีนี้เข้าสู่ระบบด้วยปุ่ม "เข้าสู่ระบบด้วย LINE" เท่านั้น' };
  }
  if (_hashPassword(password, found.salt) !== found.password_hash) return { success: false, message: 'รหัสผ่านไม่ถูกต้อง' };

  // ออก session ด้วยตัวเดียวกับการล็อกอินด้วย LINE (ensureSchemaCurrent อยู่ข้างใน) — ดู 30_admin_line_login.gs
  return _issueAdminSession(found);
}

function resolveAdminSession(token) {
  if (!token) return null;
  var raw = CacheService.getScriptCache().get('admin_session_' + token);
  if (!raw) return null;
  return JSON.parse(raw);
}

function adminLogout(token) {
  if (token) CacheService.getScriptCache().remove('admin_session_' + token);
  return { success: true };
}

// ===================== WEB APP ENTRYPOINTS =====================
// doGet เหลือไว้แค่ health-check — ไม่เสิร์ฟหน้าเว็บใดๆ ทั้งสิ้น
function doGet(e) {
  return _jsonOutput({ status: 'ok', service: 'salesranger-topshop backend API', time: nowStr() });
}

// content-type ฝั่ง client (fetch) ต้องเป็น text/plain โดยเจตนา — GAS Web App ไม่รองรับ
// preflighted CORS request (custom header/application-json) เชื่อถือได้ ส่ง text/plain
// แล้ว parse JSON เองใน e.postData.contents จะเลี่ยง preflight ได้
/* ★ บอท LINE **ไม่ได้อยู่ที่นี่** — เจ้าของระบบเลือก 21 ต.ค. 2026 ให้โปรเจกต์ `bot-line/` (RangerBot-TOPSALES)
   เป็นบอทตัวจริงตัวเดียว เพราะ LINE channel หนึ่งตัวชี้ webhook ได้ URL เดียว และ channel ที่ใช้อยู่
   ผูกกับโปรเจกต์นั้นมาก่อนแล้ว · doPost นี้จึงเป็นของ API ของแอปล้วนๆ เหมือนเดิม
   **ห้ามเอา webhook ของ LINE มาชี้ที่ URL นี้** (เคยมีโค้ดดัก `events` อยู่ครู่หนึ่ง ถอดออกแล้ว) */
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) {
    return _jsonOutput({ success: false, message: 'รูปแบบคำขอไม่ถูกต้อง (invalid JSON)' });
  }

  var action = body.action;
  var payload = body.payload || {};

  // ── 1) Public: ยังไม่มีตัวตน ──
  if (action === 'lineLoginUrl')    return _jsonOutput({ success: true, url: buildLoginUrl(payload.redirectUrl || getConfig().ENDPOINT_URL, payload.state) });
  if (action === 'adminLoginWithLine') return _jsonOutput(adminLoginWithLine(payload));
  if (action === 'lineExchangeCode') return _jsonOutput(_lineExchangeCode(payload));
  // checkUser/registerUser ผูกกับตัวตน LINE → ยึด lineUid ที่ยืนยันแล้วเท่านั้น (กันสมัครสวมรอยคนอื่น)
  if (action === 'checkUser' || action === 'registerUser') {
    var lineId = resolveLineIdentity(body);
    if (!lineId.ok) return _jsonOutput({ success: false, message: lineId.message, authError: !!lineId.authError, needLogin: !!lineId.needLogin });
    payload.lineUid = lineId.lineUserId;
    if (action === 'checkUser') return _jsonOutput(checkUser(payload.lineUid));
    if (lineId.verified && lineId.name && !payload.name) payload.name = lineId.name;
    return _jsonOutput(registerUser(payload));
  }
  if (action === 'listActiveTenants') return _jsonOutput(listActiveTenants());
  if (action === 'registerAdminUser') return _jsonOutput(registerAdminUser(payload));
  // สมัครด้วยตัวตน LINE ที่เพิ่งยืนยัน (ไม่ต้องตั้งรหัสผ่าน) — ดู 29_admin_signup.gs
  if (action === 'registerAdminUserWithLine') return _jsonOutput(registerAdminUserWithLine(payload));
  if (action === 'adminLogin')      return _jsonOutput(adminLogin(payload));
  if (action === 'adminLogout')     return _jsonOutput(adminLogout(body.token));

  // ── 2) Mobile: ต้องเป็นตัวตน LINE ที่ยืนยันแล้ว และได้รับอนุมัติ ──
  if (ACTION_MAP[action]) {
    var mobileId = resolveLineIdentity(body);
    if (!mobileId.ok) return _jsonOutput({ success: false, message: mobileId.message, authError: true, needLogin: !!mobileId.needLogin });
    return _jsonOutput(_handleMobileActionCore(mobileId.lineUserId, action, payload));
  }

  // ── 2.5) ผู้อนุมัติผู้ใช้ (หน้าอนุมัติในแอปมือถือ): ตัวตน LINE ที่ยืนยันแล้ว **แต่ไม่ต้องเป็นพนักงานที่อนุมัติแล้ว**
  //    — ผู้อนุมัติอาจเป็นแอดมินที่ไม่เคยขายของ · สิทธิ์ตัดสินที่ _saApproverCtx ทุกครั้ง (ดู 61_staff_approval.gs)
  if (APPROVER_ACTION_MAP[action] || action === 'getApproverContext') {
    var apId = resolveLineIdentity(body);
    if (!apId.ok) return _jsonOutput({ success: false, message: apId.message, authError: true, needLogin: !!apId.needLogin });
    return _jsonOutput(_handleApproverActionCore(apId.lineUserId, action, payload));
  }

  // ── 2.6) ผู้อำนวยการโครงการ BLITZ RANGER (แดชบอร์ดในแอปมือถือ): ตัวตน LINE ที่ยืนยันแล้ว แต่ไม่ต้องเป็นพนักงานที่อนุมัติแล้ว
  //    — ผู้อำนวยการมักไม่เคยขายของ (บางคนยังไม่เคยเข้าระบบ) · สิทธิ์ตัดสินที่ _bzViewerCampaigns ทุกครั้ง (62_blitz.gs)
  if (BLITZ_VIEWER_ACTION_MAP[action]) {
    var bzId = resolveLineIdentity(body);
    if (!bzId.ok) return _jsonOutput({ success: false, message: bzId.message, authError: true, needLogin: !!bzId.needLogin });
    return _jsonOutput(_handleBlitzViewerCore(bzId.lineUserId, action, payload));
  }

  // ── 3) Admin: ต้องมี token ที่ valid ──
  if (ADMIN_ACTION_MAP[action]) {
    var session = resolveAdminSession(body.token);
    if (!session) return _jsonOutput({ success: false, message: 'ไม่ได้เข้าสู่ระบบ หรือ session หมดอายุ กรุณาเข้าสู่ระบบใหม่', authError: true });
    return _jsonOutput(_handleAdminActionCore(session, action, payload));
  }

  return _jsonOutput({ success: false, message: 'ไม่พบ action: ' + action });
}

function _jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
