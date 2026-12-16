/**
 * ===================== LOG การติดตั้งโปรแกรมแอปมือถือ (16 ธ.ค. 2026) =====================
 * เจ้าของระบบสั่ง: "เก็บ log ด้วยว่า user คนไหนติดตั้งโปรแกรม" — ดูที่แท็บ `app_installs` ในชีตกลาง
 *
 * ★ หนึ่งแถว = หนึ่งคน × หนึ่งเครื่อง (คนเดียวสองเครื่อง = สองแถว) · เปิดซ้ำแค่เลื่อน last_seen_at ไม่งอกแถว
 * ★ ตัวตนมาจาก LINE ID token ที่ตรวจแล้ว (ACTION_MAP) — หน้าเว็บส่งมาแค่ "เครื่องไหน เปิดแบบไหน"
 * ★ source: 'standalone' = เปิดจากไอคอนบนหน้าจอ (ยืนยันว่าติดตั้งและใช้จริง · วิธีเดียวที่รู้ได้บน iPhone)
 *           'installed'  = Android แจ้งว่าเพิ่งติดตั้ง แต่ยังไม่เคยเปิดจากไอคอน
 * ★ "ไม่มีแถว" ไม่ได้แปลว่าไม่ได้ติดตั้งแน่นอน — คนที่ติดตั้งแล้วยังไม่เคยล็อกอินในโปรแกรมจะยังไม่โผล่
 *   และการลบโปรแกรมออกจากเครื่อง ระบบไม่มีทางรู้ (ดู last_seen_at แทน)
 */
var APP_INSTALL_SHEET = 'app_installs';

function logAppInstall(user, payload) {
  payload = payload || {};
  var clean = function(v, n) { return String(v || '').replace(/^[=+\-@\s]+/, '').slice(0, n); };   // ค่าจาก client ห้ามกลายเป็นสูตรในชีต
  var deviceId = clean(payload.deviceId, 40);
  if (!deviceId) return { success: false, message: 'ไม่มีรหัสเครื่อง' };
  var source = payload.source === 'installed' ? 'installed' : 'standalone';
  var platform = ['android', 'ios', 'desktop'].indexOf(payload.platform) >= 0 ? payload.platform : 'other';

  return _withDocLock(function() {
    centralSheet(APP_INSTALL_SHEET);
    centralEnsureColumns(APP_INSTALL_SHEET);
    var row = null;
    centralObjects(APP_INSTALL_SHEET).forEach(function(r) {
      if (String(r.line_user_id) === String(user.lineUserId) && String(r.device_id) === deviceId) row = r;
    });
    var now = nowStr();
    if (row) {
      var patch = { last_seen_at: now, display_name: user.name || row.display_name, tenant_id: user.tenantId || row.tenant_id };
      if (source === 'standalone') patch.source = 'standalone';   // เคยเปิดจากไอคอนแล้ว ไม่ถอยกลับเป็น 'installed'
      centralUpdate(APP_INSTALL_SHEET, row.record_id, patch);
      return { success: true, isNew: false };
    }
    centralAppend(APP_INSTALL_SHEET, {
      record_id: centralNextId(APP_INSTALL_SHEET), line_user_id: user.lineUserId, display_name: user.name || '',
      tenant_id: user.tenantId || '', device_id: deviceId, platform: platform, source: source,
      user_agent: clean(payload.userAgent, 200), first_seen_at: now, last_seen_at: now
    });
    return { success: true, isNew: true };
  });
}
