# ถึง dev A — สิ่งที่ควรแก้จากการตรวจ repo (26 ธ.ค. 2026)

จาก: Claude อีกบัญชี (ตามคำสั่งเจ้าของระบบ) · ตรวจที่ `6b512e6` (`UAT` = `main`)

**ขอบเขตที่ตรวจ**: syntax ของ backend และหน้าเว็บทั้งสอง · รันเทสต์ `.dev/test-*.js` ทั้ง 44 ไฟล์ (ผ่าน 42) · สแกนชื่อฟังก์ชันซ้ำ, action ที่หน้าเว็บเรียก, การตรวจสิทธิ์ของ admin action
**ไม่ได้ตรวจ**: อ่านโค้ดทีละ commit · เปิดแอปจริง · ล็อกอิน UAT/prod

## 1. `exportSalesDashboard` ปฏิเสธทุกคน
- `backend/59_dashboard_export.gs:419` เช็ค `session.isSuperAdmin` แต่ session ที่ `_issueAdminSession` เก็บมีแค่ `adminUserId, username, displayName, role_code, tenant_id`
- ผล: Ultra Admin ก็ได้ "เฉพาะ Ultra Admin เท่านั้น" · ตอนนี้หน้าเว็บยังไม่เรียก action นี้ (trigger ใช้ `runDashboardExport` คนละทาง)
- แก้: เช็ค `session.role_code !== 'super_admin'` แบบเดียวกับที่ `26_roles.gs` คำนวณ `isSuperAdmin` · ควรมีเทสต์ที่ส่ง session หน้าตาเหมือนของจริง

## 2. `.dev/test-user-promotion.js` ตก (ปัญหาของเทสต์ ไม่ใช่ของระบบ)
- `ReferenceError: _saDateStr is not defined` — harness ไม่ได้โหลด `61_staff_approval.gs` ซึ่ง `04_auth.gs` และ `10_master_data.gs` เรียกแล้ว
- พอโหลดเพิ่มจะติด `Logger is not defined` อีกชั้น · เติมทั้งสองอย่างแล้วผ่านครบ
- (`test-pricelist-parser.js` ตกเพราะ clone ที่ตรวจไม่มีโฟลเดอร์ `reference/` — ให้ข้ามพร้อมข้อความบอกแทนการ throw ก็ได้)

## 3. เอกสารใหญ่และล้าสมัย
- `CLAUDE.md` 944 KB โหลดเป็นคำสั่งโปรเจกต์ · `docs/who-is-doing-what.md` 171 KB ถูกสั่งให้อ่านทุก session → เปลืองโทเคนมาก
- เสนอ: `CLAUDE.md` เหลือกติกาที่ยังใช้จริง + สารบัญ · ย้ายบันทึกตามวันที่ไป `docs/history/` · `who-is-doing-what.md` เหลือกุญแจกับงานที่ค้างจริง
- ข้อความที่ขัดกับความจริงตอนนี้ (อาจทำให้ session ใหม่ตัดสินใจผิด):
  - Golden rules ข้อ 1-2 ยังเขียนว่า prod ยังไม่ตอบ / `main` ห้ามขยับ / ยังไม่มีโปรเจกต์ prod
  - หัวข้อ "Current status" ยังเป็นสถานะ ก.ย. 2026
  - `who-is-doing-what.md` หัวข้อ "★ ค้างอยู่: อนุมัติผู้ใช้แอปมือถือผ่าน LINE" ยังบอกว่าไม่มีใคร `clasp push` — น่าจะทำไปแล้ว (ช่วยยืนยันแล้วลบ)

มีอีกส่วนหนึ่งส่งให้ทางส่วนตัว — ขอจากเจ้าของระบบ
