/**
 * ===================== เปิดแอปแอดมินด้วยคำขอเดียว =====================
 * วัดจริง 2026-09-24: ค่าคงที่ของ Apps Script Web App ≈ 1.6 วินาที **ต่อคำขอ** (ยังไม่แตะชีตเลย)
 * เปิดแอปเดิมยิง 4 คำขอเป็นทอดๆ (ล็อกอิน → รายชื่อตัวแทน → สิทธิ์+ข้อมูลบริษัท → แดชบอร์ด) ≈ 32 วินาที
 * ไฟล์นี้รวมทุกอย่างที่หน้าแรกต้องใช้ไว้ในคำขอเดียว — ค่าคงที่จ่ายครั้งเดียว และอ่านชีตซ้ำไม่เสียเวลา
 * เพราะชั้นอ่านข้อมูลมี memo ต่อคำขอ + แคชข้ามคำขอแล้ว (ดู 02_helpers.gs)
 *
 * ฝั่งหน้าเว็บจะเก็บผลลัพธ์นี้ไว้ใน localStorage แล้ววาดหน้าจอทันทีที่เปิดแอป (stale-while-revalidate)
 * ผู้ใช้จึงเห็นเมนู/ชื่อบริษัท/ตัวเลขของเมื่อครู่ทันที แล้วค่อยอัปเดตเมื่อข้อมูลสดมาถึง
 */
function getAdminBootstrap(session, payload) {
  if (!session) return { success: false, message: 'ไม่ได้เข้าสู่ระบบ' };
  payload = payload || {};
  var out = { success: true, serverTime: nowStr() };
  /* ★ จับเวลารายส่วน (22 ธ.ค. 2026) — วัดจากภายนอกบน UAT ได้ bootstrap 6.3 วินาทีแต่ไม่รู้ว่าหมดไปกับส่วนไหน จึงให้คำตอบบอกเอง
     `timings` = ms ต่อส่วน + total (เวลาในฟังก์ชันนี้เท่านั้น — ส่วนที่ขาดจากเวลาที่หน้าเว็บวัดได้คือค่าคงที่ของ Apps Script ~2 วิ + ตรวจ session/สคีมาก่อนเข้าฟังก์ชัน) */
  var T = {}, tStart = Date.now(), tLap = tStart;
  function lap(name) { var n = Date.now(); T[name] = n - tLap; tLap = n; }

  var perms = getMyPermissions(session);
  if (perms && perms.success) {
    out.roleCode = perms.roleCode; out.roleLabel = perms.roleLabel;
    out.isSuperAdmin = perms.isSuperAdmin; out.permissions = perms.permissions; out.modules = perms.modules;
  }
  lap('perms');

  var co = getCompanyProfile(session);
  if (co && co.success) { out.company = co.company; out.companyCanEdit = co.canEdit; }
  lap('company');

  // รายชื่อตัวแทนใช้กับหน้าเลือกบริษัทของ Ultra Admin และป้ายชื่อบนแถบบน
  if (session.role_code === 'super_admin' || session.role_code === 'owner_admin') {
    var tn = listTenants(session, {});
    if (tn && tn.success) out.tenants = tn.data;
  }
  lap('tenants');

  /* ★ สรุปหน้า Home (กราฟ/อันดับ/โดนัท **และตัวเลข "วันนี้" ของแดชบอร์ดฝั่งตัวแทน**) มากับคำขอเดียวกัน — อ่านจากตารางสรุปอย่างเดียว ไม่คิดสด
     ไม่มี/เก่า = ไม่ใส่ แล้วหน้าเว็บจะเรียก getAdminHomeInsights เองทีหลัง (ตัวนั้นคิดสดแล้วเขียนกลับตาราง) · อ่านก่อนแดชบอร์ดเพราะแดชบอร์ดอาจมากับสรุป */
  var hi = null;
  try { hi = getAdminHomeInsightsCached(session, payload); } catch (e) { Logger.log('getAdminBootstrap homeInsights: ' + e.message); }
  lap('homeInsights');

  /* ★★ แดชบอร์ดของ scope ที่กำลังเปิดอยู่ (22 ธ.ค. 2026 — วัดบน UAT: คิดสดฝั่งตัวแทน 3.0 วินาที จาก 3.04 วินาทีของ bootstrap ทั้งก้อน)
     · ฝั่งตัวแทน: สรุปพกตัวเลข "วันนี้" มาให้ → ใช้เลย ไม่เปิดไฟล์ตัวแทน · **ยกเว้นคิวงานที่ต้องกด (คำขอเปิดร้าน/ใบรับของรอตรวจ) คิดสดเสมอ**
       เพราะคนอนุมัติแล้วกลับมาหน้า Home ต้องเห็นคิวลดลงทันที ไม่ใช่ของ 10 นาทีก่อน (ตารางสองตัวนั้นอ่านจากชีตกลาง ไม่ต้องเปิดไฟล์ตัวแทน)
     · สรุปไม่มี/เป็นรุ่นเก่าที่ไม่พกแดชบอร์ด/ฝั่งบริษัท (อ่าน sales_daily อยู่แล้ว ไม่ช้า) → คิดสดเหมือนเดิม */
  var effTenant = null;
  try { effTenant = _effectiveTenantId(session, payload); } catch (e) {}
  var dash = _ahDashFromSummary(hi, effTenant);
  if (dash) out.dashboardSource = 'summary';
  if (!dash) { dash = getAdminDashboard(session, payload); out.dashboardSource = 'live'; }
  if (dash && dash.success) out.dashboard = dash;
  lap('dashboard');
  if (hi && hi.success) { delete hi.dashboard; out.homeInsights = hi; }   // แดชบอร์ดอยู่ใน out.dashboard แล้ว — ไม่ส่งซ้ำสองที่
  T.total = Date.now() - tStart;
  out.timings = T;

  return out;
}
