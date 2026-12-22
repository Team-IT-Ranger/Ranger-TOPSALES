/**
 * ===================== SETUP: CENTRAL SHEET =====================
 * รันครั้งเดียวตอนเริ่มโปรเจกต์: setupCentralSheet()
 * Apps Script Editor → เลือกฟังก์ชัน setupCentralSheet → Run
 * รันซ้ำได้ปลอดภัย (สร้างเฉพาะ tab/คอลัมน์ที่ยังไม่มี ไม่แตะข้อมูลเดิม)
 */
// สิทธิ์เริ่มต้นของ role มาตรฐาน (owner_admin/tenant_admin) — ต้องอยู่นอกฟังก์ชันเพื่อให้ ensureSchemaCurrent()
// เอาไปรวมกับ CENTRAL_SHEETS คำนวณลายนิ้วมือด้วย (เพิ่มโมดูลใหม่ในนี้ = สคีมาเปลี่ยน ต้อง re-seed อัตโนมัติ)
// customers/staff/sales อยู่ในนี้ด้วย เพราะบริษัทเจ้าของสินค้าเองก็ต้องเปิดบิลขายแทนตัวแทนได้ (เลือกลูกค้า/พนักงานที่จะตัดสต็อกให้)
// docnum เพิ่มให้ฝั่งบริษัท 28 ก.ย. 2026 — บริษัทออกบิลขายตรงเอง (ตัวแทนบ้าน HOUSE) จึงต้องตั้งรูปแบบเลขที่ได้
var OWNER_MODULES = ['products', 'pricing', 'promotions', 'tenants', 'settings', 'users_roles', 'sales_report', 'customers', 'staff', 'sales',
  'vendors', 'purchasing', 'inventory', 'accounting', 'docnum'];
// ★ 7 ต.ค. 2026 เพิ่ม 'accounting' — เจ้าของระบบ: "ตัวแทนลงใบสำคัญของบริษัทตัวแทนได้เองทุกอย่าง"
// ปลอดภัยเพราะทุก action บัญชีกรองด้วย _inBook/_bookScope แล้ว (ดู CLAUDE.md "บัญชีแยกเล่มต่อตัวแทน")
// เขาจึงเห็นและแก้ได้เฉพาะสมุดของตัวเอง · การเพิ่มชื่อโมดูลที่นี่ทำให้ลายนิ้วมือสคีมาเปลี่ยน
// → ensureSchemaCurrent() เติมสิทธิ์ให้ tenant_admin เองตอนแอดมินล็อกอินครั้งถัดไป ไม่ต้องรัน setup ด้วยมือ
// (บทบาทที่ตัวแทนสร้างเองยังต้องไปติ๊กสิทธิ์ให้ที่หน้าบทบาทเอง — seed แตะเฉพาะ tenant_admin)
var TENANT_MODULES = ['staff', 'zones', 'customers', 'sales', 'docnum', 'stock_receive', 'stock_transfer', 'van_issue', 'shipping', 'sales_report', 'users_roles',
  'vendors', 'purchasing', 'inventory', 'accounting'];   // ตัวแทนจำหน่ายซื้อของเองได้ (ข้อมูลแยกกันด้วย tenant_id — ดู 20_purchasing_master.gs)
// ★ 2 ต.ค. 2026 — โมดูลที่ฝั่งตัวแทนได้ "ดูอย่างเดียว" (seed can_view=TRUE, can_edit=FALSE เสมอ) ต่างจาก
// TENANT_MODULES ข้างบนที่ seed ทั้งดู+แก้คู่กัน — แยกลิสต์ต่างหากเพราะ 'products' ยังอยู่ใน OWNER_MODULES ด้วย
// (บริษัทดู+แก้ได้เต็ม) การให้ตัวแทนแก้เองไม่ได้ตามกติกาเดิม (บริษัทเจ้าของสินค้าคุมราคา/สินค้าส่วนกลาง)
// 3 ต.ค. 2026 เพิ่ม pricing/promotions/settings — เจ้าของระบบสั่งให้แอดมินศูนย์เปิดดูเมนูที่เคยล็อกไว้ได้ทุกเมนู (ดูได้อย่างเดียว)
// ชุดราคา/โปรโมชั่น/ชุดแถมที่ศูนย์เห็นถูกกรองเหลือเฉพาะที่บริษัทจ่ายให้ศูนย์นั้น (38_package_distribution.gs · _pkgVisible)
var TENANT_VIEW_ONLY_MODULES = ['products', 'pricing', 'promotions', 'settings'];

var CENTRAL_SHEETS = {
  /* ★ 25 พ.ย. 2026 (อนุมัติผู้ใช้ผ่านแอปมือถือ — 61_staff_approval.gs) เพิ่มคอลัมน์ต่อท้าย 6 ช่อง: เวลาที่ขอ · วันหมดอายุ ·
     ใครตัดสิน · ชื่อคนตัดสิน · เวลาตัดสิน · หมายเหตุ — **ต่อท้ายเท่านั้น** เพราะโค้ดเดิมเขียน 6 ช่องแรกด้วยตำแหน่ง (04_auth/10_master_data)
     · `status`: No = รออนุมัติ · Yes = อนุมัติ · Rejected = ไม่อนุมัติ · `expires_at` = วันสุดท้ายที่ใช้ได้ (yyyy-MM-dd ข้อความล้วน) */
  liff_users: ['line_user_id','display_name','role','tenant_id','status','last_login',
    'requested_at','expires_at','decided_by','decided_by_name','decided_at','decision_note',
    'campaign'],   // 'BLITZ' = สมัครผ่านลิงก์/QR ของทีม sales blitz (61_staff_approval.gs) · ว่าง = สมัครตามปกติ
  /* ★ ประวัติการอนุมัติทุกครั้ง (ไม่ลบ ไม่ทับ) — แถวใน liff_users บอกได้แค่ "ตอนนี้เป็นอย่างไร" ไม่บอกว่าเปลี่ยนมากี่รอบ ใครเปลี่ยน */
  staff_approval_log: ['record_id','line_user_id','display_name','tenant_id','from_status','to_status','role','expires_at',
    'by_line_user_id','by_name','note','channel','created_at'],
  /* ★ รายชื่อผู้อนุมัติ "เพิ่ม" (นอกเหนือจากสิทธิ์โมดูล staff เดิม) — หนึ่งแถวต่อ (คน × ตัวแทน) · หนึ่งแถวใช้คีย์เดียว
     เหมือน admin_user_tenants: เป็นแอดมินกรอก admin_user_id · เป็นพนักงานขายกรอก line_user_id
     ★ คนละตารางกับ admin_user_tenants โดยตั้งใจ — อันนั้นแค่ "ย่อรายการ" ไม่ใช่ "ให้สิทธิ์" (ดูหัวไฟล์ 61_staff_approval.gs) */
  staff_approvers: ['record_id','admin_user_id','line_user_id','tenant_id','created_at','created_by'],
  /* ★ ใครติดตั้งโปรแกรมแอปมือถือ (63_app_installs.gs) — หนึ่งแถวต่อ (คน × เครื่อง) */
  app_installs: ['record_id','line_user_id','display_name','tenant_id','device_id','platform','source','user_agent','first_seen_at','last_seen_at'],
  /* ★ พิกัดร้าน (64_shop_locations.gs) — log ทุกการเขียนพร้อมค่าเดิม · preview = รายการเติมย้อนหลังให้คนตรวจก่อน (ล้างแล้วเขียนใหม่ทุกครั้ง) */
  customer_location_log: ['record_id','customer_id','tenant_id','lat','lng','accuracy','old_lat','old_lng','source','by_line_user_id','by_name','created_at'],
  customer_location_preview: ['record_id','use','customer_code','name','tenant_id','confidence','points','days','lat','lng','map_url','customer_id'],
  /* ★ แคมเปญ BLITZ RANGER (62_blitz.gs) — แคมเปญ → ทีม → สมาชิก · บิลถูกติด campaign_id/team_id ตอนบันทึก (ภาพนิ่ง)
     cash_price ว่าง = เปิด (บังคับราคาเงินสดทุกบิล) · สต็อกทีมอยู่ใน van_stock ของตัวแทน คีย์ `TEAM:<แคมเปญ>:<ทีม>` */
  blitz_campaigns: ['record_id','code','name','tenant_id','start_date','end_date','status','cash_price','created_at','created_by'],
  blitz_teams: ['record_id','campaign_id','code','name','target_sales','target_shops'],
  // role: seller = ผู้ป้อนบิล (1 คน/ทีม) · member = สมาชิกทีม (line_user_id ว่างได้) · director = ผู้อำนวยการโครงการ (team_id ว่าง)
  blitz_members: ['record_id','campaign_id','team_id','line_user_id','name','role','created_at'],
  /* ★ ตารางสรุปสำหรับ "กราฟหน้าแรกของแอปมือถือ" โดยเฉพาะ (30 พ.ย. 2026) — 1 แถว = 1 ทีมของ 1 แคมเปญ
     ไม่ใช่ข้อมูลต้นทาง: ถูกเขียนทับทั้งตารางโดย refreshBlitzChartSummary() (trigger ทุก 5 นาที) · ลบทิ้งได้ รอบถัดไปสร้างใหม่เอง
     แอปอ่านจากตารางนี้ตารางเดียว ไม่ไปเปิดไฟล์ตัวแทน/ไล่บิลเอง จึงเร็วเท่าอ่านชีตเล็กๆ */
  blitz_chart: ['record_id','campaign_id','campaign_name','tenant_id','running','start_date','end_date','team_id','code','name','shops','new_shops','visit_shops','sales','bills','updated_at'],
  blitz_dash: ['record_id','campaign_id','updated_at','payload'],   // แดชบอร์ด BLITZ เต็มรูป (JSON) 1 แถวต่อแคมเปญ — เตรียมไว้ทุก 5 นาทีพร้อมตาราง blitz_chart (62_blitz.gs)
  home_summary: ['record_id','scope_key','updated_ms','updated_at','as_of','payload'],   // สรุปหน้า Home (JSON ในเซลล์เดียว) 1 แถวต่อขอบเขต — trigger เติมทุก 10 นาที (69_admin_home.gs)
  // line_user_id = ตัวตน LINE ที่ผูกกับบัญชีนี้ (กติกา 2026-09-24: ทุกบัญชีของทุกแอปผูกกับ LINE user id เสมอ)
  admin_users: ['record_id','username','password_hash','salt','display_name','role_code','tenant_id','status','created_at','line_user_id'],
  /* ★ ผู้รับผิดชอบตัวแทน (57_user_tenants.gs) — "บัญชีฝั่งบริษัทคนนี้ดูแลตัวแทนรายไหนอยู่"
     เป็นความสัมพันธ์หลายต่อหลาย ซึ่ง `admin_users.tenant_id` (ช่องเดียว) เก็บไม่ได้
     · ใช้เลือกรายการให้บอท LINE (/inventory) และหน้าจอที่ต้องถามว่า "ของตัวแทนไหน"
     · **ไม่ใช่ตัวให้สิทธิ์** สิทธิ์รายโมดูลยังตรวจที่ role_permissions เหมือนเดิมทุก action
       และบัญชีที่สังกัดตัวแทนอยู่แล้วข้ามไปตัวแทนอื่นไม่ได้ ไม่ว่าตารางนี้จะเขียนอะไรไว้ */
  /* ★ 21 ต.ค. 2026 เพิ่ม `line_user_id` — **พนักงานขายของบริษัทก็ถูกแต่งตั้งเป็นผู้ดูแลตัวแทนได้**
     (เจ้าของระบบสั่ง) คนกลุ่มนี้มีแถวใน `liff_users` ไม่มีบัญชีแอดมิน จึงไม่มี admin_user_id ให้อ้าง
     · หนึ่งแถวใช้คีย์เดียว: เป็นแอดมินก็กรอก `admin_user_id` · เป็นพนักงานขายก็กรอก `line_user_id` */
  admin_user_tenants: ['record_id','admin_user_id','tenant_id','created_at','created_by','line_user_id'],
  tenants: ['tenant_id','name','sheet_file_id','region','is_active','created_at',
    'address','tax_id','branch_code','phone','email','logo_url','bank_name','bank_account_no','bank_account_name',
    'is_house',   // TRUE บนแถวเดียว = "ตัวแทนบ้าน" ของบริษัทเจ้าของสินค้าเอง ใช้เก็บยอดขายตรงที่ไม่ผ่านตัวแทนจำหน่าย (ดู _ensureHouseTenant ใน 13_tenants.gs)
    'customer_account'],  // รหัสลูกค้าของตัวแทนรายนี้ในระบบ D365 (Customer account) — เก็บไว้เผื่อเชื่อมข้อมูลกับ D365 ในอนาคต ไม่มีโค้ดฝั่งเราอ่านค่านี้ไปคำนวณอะไรเลย

  // product_code: รหัสประจำตัวสินค้า (เหมือนเลขบัตรประชาชนของสินค้า) — unique บังคับ, สำคัญอันดับ 1
  //   ผู้ใช้ตั้งเอง/แก้เองได้ ไม่ใช่ FK ไปหาอะไร คนละความหมายกับ external_code (รหัสจากไฟล์นำเข้า Express
  //   ใช้จับคู่ตอน import เท่านั้น อาจไม่ unique เพราะมาจากระบบภายนอก) — แนวคิดจาก item_code ของ Hippo Village
  // has_transactions: 'TRUE' เมื่อสินค้านี้เคยถูกขายจริงอย่างน้อยหนึ่งครั้ง (recordSale ใน 07_sales.gs เป็นคนเซ็ต)
  //   ใช้ล็อกไม่ให้เปลี่ยน product_code อีก กันเอกสาร/รายงานย้อนหลังอ้างรหัสผิดของ — เซ็ตครั้งเดียวไม่มีวันเคลียร์คืน
  // unit = ชื่อหน่วยฐาน (ไทย, default 'ชิ้น') / unit_code = รหัสหน่วยฐาน — ทั้งระบบใช้ 3 หน่วยเท่านั้น
  // CT=ลัง · PK=แพ็ค · PC=ชิ้น (หน่วยฐาน) ดู 28_units.gs · ข้อมูลเก่ารหัส CASE/PACK/pcs แปลงด้วย migrateUnitCodes()
  //   คู่กันแบบเดียวกับ unit_label/unit_code ใน product_units (หน่วยขายเพิ่มเติม) ด้านล่าง — ถ้าไม่ตั้งมาใช้ default,
  //   ถ้าตั้งมาแล้วใช้ค่าที่ตั้งเสมอ (บังคับ default ที่ addProduct/updateProduct ใน 10_master_data.gs)
  // barcode: บาร์โค้ด "ชุด" ของหน่วยฐาน unique เฉพาะสินค้า+หน่วยนี้เท่านั้น
  // group_barcode: บาร์โค้ด "กลุ่ม" ของหน่วยฐาน — ตั้งใจให้ซ้ำกันได้ข้ามหลาย record (สินค้าเดียวกันจริงแต่คนละรหัสสินค้า)
  // vat_type: 'none' | 'included' | 'excluded' (VAT ใช้อัตรา 7% คงที่ตามกฎหมายไทย ไม่ต้องเก็บอัตราแยกรายสินค้า)
  // alias_codes: รหัสอื่นของสินค้าตัวเดียวกัน คั่นด้วย , (เช่น ใบราคาเขียน "10189 / 10191" = product_code 10189 + alias 10191)
  //   ต้อง unique รวมกับ product_code ของสินค้าทุกตัว — ใช้จับคู่ตอนนำเข้าใบราคา/ไฟล์ขาย
  // tax_status: สถานะภาษีของสินค้าตัวนี้ — '' หรือ 'vat' = คิด VAT 7% ตามปกติ · 'exempt' = ยกเว้นภาษี · 'zero' = อัตราศูนย์
  //   ★ คนละคอลัมน์กับ vat_type ที่มีมาแต่เดิมโดยตั้งใจ — vat_type ค่า default คือ 'none' ซึ่งแปลว่า "ยังไม่ได้ตั้ง"
  //   ไม่ใช่ "ไม่มีภาษี" ถ้าเอามาใช้ตรงๆ สินค้าทุกตัวในระบบจะกลายเป็นยกเว้นภาษีทันที (ไม่มีโค้ดไหนอ่าน vat_type เลย)
  //   คอลัมน์ใหม่นี้ค่าว่าง = คิด VAT จึงไม่ต้อง migrate อะไร ของเดิมทำงานถูกตั้งแต่แถวแรก
  /* ── ฟิลด์ชุดที่ถอดจากทะเบียนสินค้าของ Express (STMAS.DBF) และแอป Smartsales (ชีต item) 2026-09-27 ──
     เอามาเฉพาะตัวที่ "มีโค้ดของเราใช้ได้ทันที" ไม่เอามาตั้งไว้เฉยๆ ให้กลายเป็นคอลัมน์ขยะ
       sales_unit_* / purchase_unit_*  ← ISSAL+SQUCOD+SFACTOR / ISPUR+PQUCOD+PFACTOR
          หน่วยตั้งต้นของแต่ละงาน: ขายเป็นลัง แต่ซื้อเป็นตัน เป็นเรื่องปกติของธุรกิจนี้
       carton_barcode  ← BARCOD ของหน่วยลัง (สแกนที่ปากคลังคนละตัวกับสแกนที่หน้าร้าน)
       packing_text    ← PACKING ("1x12", "1x4x3") ข้อความบรรจุที่พิมพ์บนใบราคา/เอกสาร
       weight_kg       ← NUM1 ใช้กับใบปะหน้าพัสดุและค่าขนส่ง
       is_stock        ← ISINV  สินค้านี้ตัดสต็อกไหม (ค่าบริการ/ค่าขนส่งขายได้แต่ไม่มีของ)
       is_sellable / is_purchasable ← ISSAL / ISPUR  โผล่ในหน้าเปิดบิล / หน้าสั่งซื้อไหม
       no_discount     ← NoDisc ของ Smartsales  ห้ามลดราคา (ส่วนลดท้ายบิลไม่กินรายการนี้)
       category / sub_category ← ชีตกลางบริษัท แท็บ lu_prodcate (Category / subCategory) = หมวดสินค้าหลัก 2 ชั้น (3 ต.ค. 2026) — ดู 44_product_categories.gs
       reorder_point   ← TOTREO  จุดสั่งซื้อ ใช้เตือนของใกล้หมดในหน้าคลัง
       last_purchase_* ← LPURPR/LPURDAT  ราคาซื้อครั้งล่าสุด (ระบบเติมให้เองตอนรับของ) ใช้ตอนเปิดใบสั่งซื้อ
     ค่าว่างของทุก is_* แปลว่า "ใช่" — สินค้าเดิมทุกตัวจึงทำงานเหมือนเดิมโดยไม่ต้อง migrate */
  products: ['record_id','product_code','name','base_price','unit','unit_code','group_id','category','sub_category','is_active','external_code',
    'barcode','group_barcode','cost_price','vat_type','image_url','has_transactions','alias_codes','tax_status',
    'name_en','sales_unit_code','sales_unit_factor','purchase_unit_code','purchase_unit_factor','carton_barcode',
    'packing_text','weight_kg','is_stock','is_sellable','is_purchasable','no_discount','reorder_point',
    'last_purchase_price','last_purchase_date','note','external_system','created_at','created_by','updated_at','updated_by'],
  product_groups: ['record_id','name','description'],
  // ── ชุดราคา/ส่วนลดตามกลุ่มลูกค้า (ใบรายการขายรายไตรมาส) — ดู 17_pricing.gs ──
  //  price_lists: 1 ชุด = 1 กลุ่มลูกค้า × 1 ช่วงเวลา, status: draft | active | archived (valid_from/to เป็นข้อความ yyyy-MM-dd)
  //  price_list_items: 1 แถว = 1 ขั้นราคาของ 1 สินค้า 1 หน่วยขาย — ราคาสุทธิรวม VAT เป็นตัวตั้ง (ส่วนลด % คำนวณเอา)
  //    line_id = กลุ่มแถวที่ใช้ตารางขั้นบันไดร่วมกัน (เช่น แซนดัลวูด+ลาเวนเดอร์) นับจำนวนหีบรวมกันทั้ง line
  //    unit_code CT=ลัง, PK=แพ็ค (van_only=TRUE ขายได้เฉพาะ Cash Van + เงินสด), max_qty ว่าง = ขึ้นไป
  price_lists: ['record_id','name','customer_group_id','valid_from','valid_to','status','source_file','note','created_at','activated_at'],
  price_list_items: ['record_id','price_list_id','line_id','product_id','unit_code','unit_factor','min_qty','max_qty',
    'list_price_ex_vat','cash_price_incl_vat','credit_price_incl_vat','van_only','suggested_price','retail_price','tier_label'],
  price_list_bill_promos: ['record_id','price_list_id','min_amount_ex_vat','percent'],
  // ประวัติการแก้ราคาของชุดที่ "เปิดใช้งานแล้ว" — เดิมห้ามแก้ชุดที่ใช้งานอยู่เพื่อให้ตอบได้ว่า
  // ราคา ณ วันนั้นคือเท่าไร · ตอนนี้แก้ได้แล้ว (ความยืดหยุ่นช่วงเริ่มใช้งาน) จึงต้องเก็บประวัติแทน
  // ไม่งั้นจะเสียความสามารถนั้นไปเฉยๆ · บิลเก่าไม่กระทบอยู่แล้วเพราะเก็บราคาไว้ในบรรทัดของตัวเอง
  price_list_change_log: ['record_id','price_list_id','action','detail','changed_by','changed_at'],
  // ── สิทธิ์เข้าถึงชุดราคา (36_price_rules.gs) ──
  // 1 ชุดราคามีได้หลายกฎ · กฎหนึ่ง = กลุ่มเป้าหมายหนึ่ง มีลำดับความสำคัญของตัวเอง (priority สูงชนะ)
  // ชุดที่ยังไม่มีกฎแต่มี customer_group_id = มีกฎซ่อน "กลุ่มลูกค้า = ค่านั้น" ลำดับ 0 (ของเดิมทำงานต่อได้)
  // target_type: price_list (ค่าว่าง = price_list เพื่อความเข้ากันได้กับแถวเดิม) | promo — กฎสิทธิ์ชุดเดียวกัน
  // ใช้ได้ทั้งกับชุดราคาและโปรโมชั่น · price_list_id เก็บ id ของเป้าหมายตามชนิดนั้น (ชื่อคอลัมน์คงไว้ไม่ให้ของเดิมพัง)
  price_list_rules: ['record_id','target_type','price_list_id','name','match_type','priority','is_active','note','created_at','created_by'],
  // match_type: all = ต้องผ่านทุกเงื่อนไข · any = ผ่านข้อใดข้อหนึ่ง
  // field รับได้เฉพาะที่อยู่ใน PLR_FIELDS หรือขึ้นต้น attr: (ไปอ่าน customers.attributes)
  price_list_rule_conditions: ['record_id','rule_id','field','op','value'],
  // หน่วยขายเพิ่มเติมของสินค้า นอกเหนือจากหน่วยฐาน (products.unit/base_price)
  // เช่น สินค้าเป็น "ชิ้น" ฐาน แต่ขายเป็น "แพ็ค" (factor 6) หรือ "ลัง" (factor 12) ได้ด้วย คนละราคา
  // อ้างอิงจากไฟล์ export จริงของ SmartVan BackOffice (Export_Express) ที่เก็บ UnitCode+UnitFactor แยกจากกัน
  // barcode: บาร์โค้ด "ชุด" ของหน่วยนี้โดยเฉพาะ unique เฉพาะสินค้า+หน่วยนี้ (หน่วยขายเพิ่มเติมไม่มี group_barcode เพราะ concept กลุ่มอยู่ที่ระดับหน่วยฐานเท่านั้น)
  product_units: ['record_id','product_id','unit_code','unit_label','unit_factor','price','is_active','barcode'],

  // ── ทะเบียนลูกค้า — ประกอบแถวผ่าน buildCustomerFields() ใน 33_customers.gs เท่านั้น ──
  // customer_code: รหัสลูกค้าที่คนอ่าน/พิมพ์บนเอกสาร (C0001…) unique ต่อตัวแทน · คนละเรื่องกับ record_id (คีย์ภายใน)
  //   และคนละเรื่องกับ external_code (รหัสจากระบบต้นทางตอนนำเข้า คู่กับ external_system ว่ามาจาก Express/BDC)
  // name_prefix แยกจาก name: ใบกำกับภาษีต้องพิมพ์ "บริษัท … จำกัด" ครบ แต่การค้นหา/เรียงต้องใช้ชื่อจริง
  // การจัดกลุ่ม 3 แกนที่ไม่ปนกัน: group_id = กลุ่มลูกค้า (ตัวกำหนดชุดราคา) · channel_id = ประเภทร้าน/ช่องทาง
  //   (→ distribution_channels) · sales_mode = van | preorder (ขายจากรถ vs รับออเดอร์ส่งทีหลัง)
  // tax_branch_code: 00000 = สำนักงานใหญ่ — กฎหมายไทยบังคับให้ระบุสาขาบนใบกำกับภาษี
  // payment_terms_days/credit_limit: เครดิตประจำร้าน — ใบแจ้งหนี้คิดวันครบกำหนดจากตรงนี้ (23_accounting.gs)
  // status: active | inactive | blocked (ระงับเครดิต ขายสดได้) · is_active คงไว้เพราะโค้ดเดิมทั้งระบบอ่านคอลัมน์นี้
  //   — buildCustomerFields() เขียนสองคอลัมน์นี้ให้ตรงกันเสมอ ห้ามเขียนแยกกันเอง
  // attributes: JSON สำหรับฟิลด์ที่ยังไม่ตกผลึก (แทนคอลัมน์สำรอง rs1..rs5 ของระบบเดิมที่กลายเป็นขยะ)
  // shop_type_id: ประเภทร้าน (มินิมาร์ท/โชห่วย/ค้าส่ง) — **คนละแกนกับ channel_id** ซึ่งเป็น "ช่องทางขาย"
  //   (Cash Van / Credit / ขายหน้าคลัง) และคนละแกนกับ group_id ซึ่งเป็น "กลุ่มราคา" (บน prod แบ่งตามภาค)
  //   สามแกนนี้เคยถูกยุบรวมกันมาแล้วตอนนำเข้า BDC — ดู CLAUDE.md หัวข้อทะเบียนลูกค้า
  customers: ['record_id','customer_code','name_prefix','name','name_2','tenant_id','group_id','channel_id','shop_type_id','sales_mode',
    'area_code','salesman_line_user_id','contact_name','phone','email','tax_id','tax_branch_code','tax_type',
    'address','subdistrict_id','district_id','province_id','postcode','lat','lng','ship_to_address',
    'payment_type','payment_terms_days','credit_limit','status','is_active','inactive_at',
    'note','attributes','external_code','external_system','last_sale_at',
    'created_at','created_by','updated_at','updated_by'],
  customer_groups: ['record_id','name','description'],
  // ข้อมูลอ้างอิงกลางเพิ่มเติม จัดการได้เฉพาะโหมด "บริษัทเจ้าของสินค้า" (module 'settings')
  distribution_channels: ['record_id','name','description','is_active'],
  shop_types: ['record_id','code','name','description','is_active'],
  payment_types: ['record_id','code','name','is_active'],

  /* ═══ คำขอเปิดร้านใหม่จากแอปมือถือ (46_customer_requests.gs) ═══
     เซลส์กรอกจากหน้าร้าน → แอดมินอนุมัติ → ระบบสร้างลูกค้าจริงแล้วออก customer_code ให้
     ★ เก็บ "ค่าที่ขอ" แยกจากตาราง customers โดยตั้งใจ — คำขอที่ยังไม่อนุมัติต้องไม่โผล่ในรายการลูกค้า
       ไม่งั้นเซลส์เปิดบิลใส่ร้านที่ยังไม่ได้ตรวจเครดิต (เคยเป็นแบบนั้นจริง: addCustomer เดิมสร้างทันที)
     decided_* = ใครอนุมัติ/ปฏิเสธ เมื่อไหร่ · seen_at = เซลส์รับทราบผลแล้ว (ใช้ตีตราแจ้งเตือนในแอป) */
  customer_requests: ['record_id','request_no','tenant_id','status','requested_by','requested_by_name','requested_at',
    'name','address','tax_id','contact_name','phone','payment_type','credit_limit','shop_type_id','lat','lng','note',
    'group_id','customer_id','customer_code','reject_reason','decided_by','decided_by_name','decided_at','seen_at',
    'created_at','updated_at'],

  // trigger_product_ids: รายการ product_id คั่นด้วย , — ใบอนุมัติโปรจริงคิดเป็น "ตระกูลสินค้า" (เช่น Ranger 12hrs
  //   ซึ่งมี 6 SKU) ซึ่งละเอียดกว่า product_group_id (กลุ่ม 7 = ยาจุดทั้งหมด รวม Extreme ที่คนละโปร)
  //   และกว้างกว่า product_id เดี่ยว — ถ้าไม่มีช่องนี้ต้องสร้างกฎซ้ำทีละ SKU แล้วแก้ตกหล่นแน่นอน
  discount_rules: ['record_id','name','scope','product_group_id','product_id','trigger_group_ids','trigger_product_ids','customer_group_id','min_qty','min_amount','type','value','free_product_id','free_qty','priority','stackable','date_start','date_end','is_active'],

  // ═══ การจ่ายชุดราคา/โปรโมชั่นให้ตัวแทน (38_package_distribution.gs) ═══
  // 1 แถว = ชุดนี้จ่ายให้ตัวแทนรายนี้ · ไม่มีแถว = ไม่มีตัวแทนรายไหนได้ใช้ (ไม่ใช่ "ทุกคน" — กติกาเจ้าของระบบ
  // 27 ก.ย. 2026 "จะไม่เอาทุกชุดไปโยนให้ตัวแทนแบบเหมารวม") · ชุดที่มีอยู่ก่อนกติกานี้เขียนย้อนหลังด้วย
  // migratePackageAssignments() ให้ครบทุกตัวแทน ของที่ขายอยู่จะได้ไม่สะดุด
  package_tenants: ['record_id','package_type','package_id','tenant_id','assigned_at','assigned_by'],

  // ═══ ชุดแถม (39_free_goods.gs) ═══
  // แยกจากชุดราคาโดยตั้งใจ: ช่วงเวลาไม่ตรงกัน (ใบอนุมัติจริงมี FOC 1-31 ก.ค. ในงวดราคา ก.ค.-ก.ย.)
  // และของแถมถูกยกเลิก/ต่ออายุระหว่างงวดเป็นปกติ — ฝังในชุดราคาจะต้องคัดลอกชุดราคาใหม่ทุกครั้ง
  // ═══ รายชื่อร้านค้า (40_customer_lists.gs) ═══
  // เกณฑ์อย่าง "ร้านค้าใหม่ที่ยังไม่เคยซื้อ" ตัดสินด้วยดุลพินิจของคนขาย ไม่ใช่วันที่ในฐานข้อมูล
  // แอดมินบริษัทหรือแอดมินตัวแทนทำตารางระบุเองว่าร้านไหนเข้าเกณฑ์ แล้วอ้างในกฎสิทธิ์ด้วย member_of_list
  // tenant_id ว่าง = รายชื่อของบริษัท ทุกตัวแทนใช้ได้ · มีค่า = ของตัวแทนรายนั้น
  /* ★ ทะเบียนที่อยู่ส่งของ/สาขาของลูกค้า (16 ธ.ค. 2026 — 65_ship_split.gs) · 1 ลูกค้ามีได้หลายที่
     แทนช่อง customers.ship_to_address ช่องเดียว (ยังอยู่ — ใช้เป็นที่อยู่ส่งตั้งต้นเมื่อลูกค้ายังไม่มีทะเบียนนี้)
     ที่อยู่บนบิลเป็นภาพนิ่ง ไม่อ้างย้อนหลัง — แก้/ปิดที่อยู่ที่นี่ไม่กระทบเอกสารที่ออกไปแล้ว */
  customer_ship_tos: ['record_id','customer_id','tenant_id','name','address','contact_name','phone','lat','lng','is_default','is_active','note','created_at','created_by','updated_at','updated_by'],
  customer_lists: ['record_id','name','tenant_id','note','created_at','created_by'],
  customer_list_members: ['record_id','list_id','customer_id','added_at'],

  free_goods_sets: ['record_id','name','status','valid_from','valid_to','customer_group_id','note','created_at','created_by'],
  // tier_group: บรรทัดที่อยู่กลุ่มเดียวกัน = กลไกเดียวกันหลายขั้น → ได้ขั้นสูงสุดที่ถึง "ขั้นเดียว"
  //   ("ซื้อ 12 ลัง FOC 1 ลัง · ซื้อ 6 ลัง FOC 6 แพ็ค" คือกลไกเดียว ไม่ใช่สองโปรที่ได้พร้อมกัน)
  free_goods_items: ['record_id','set_id','tier_group','trigger_product_ids','trigger_group_ids',
    'min_qty','min_unit_code','free_product_id','free_qty','free_unit_code','note','is_active'],

  // ═══════════ งานซื้อ (PR → PO → รับของเข้าคลัง) — ดู 20_purchasing_master.gs, 21_purchase_requisition.gs, 22_purchase_order.gs ═══════════
  // ทั้งหมดเป็นข้อมูล "ฝั่งบริษัทเจ้าของสินค้า" จึงอยู่ Central Sheet (ตัวแทนไม่ได้ซื้อของเอง)
  // tenant_id ในกลุ่มตารางงานซื้อ/คลัง: ว่าง = ของบริษัทเจ้าของสินค้า · มีค่า = ของตัวแทนรายนั้น (ข้อมูลไม่ปนกัน)
  vendors: ['record_id','tenant_id','vendor_code','name','tax_id','branch_code','contact_name','phone','email','address',
    'payment_terms_days','credit_limit','bank_name','bank_account_no','is_active','note','created_at'],
  /* purpose = หน้าที่ของคลัง · ว่าง = 'sale' (ของเดิมทุกคลังจึงเป็นคลังขายเหมือนเดิม ไม่ต้อง migrate) */
  warehouses: ['record_id','tenant_id','code','name','address','is_active','is_default','created_at','purpose'],
  // ยอดคงเหลือต่อคลัง+สินค้า (หน่วยฐาน) · avg_cost = ต้นทุนเฉลี่ยถ่วงน้ำหนัก อัปเดตตอนรับของ
  warehouse_stock: ['record_id','tenant_id','warehouse_id','product_id','qty','avg_cost','updated_at'],
  // บัญชีคุมการเคลื่อนไหวสต็อกคลัง (ledger) — 1 แถว = 1 การเคลื่อนไหว ย้อนรอยได้เสมอ
  stock_ledger: ['record_id','tenant_id','warehouse_id','product_id','change_qty','balance_after','unit_cost','move_type','ref_type','ref_id','note','created_by','created_at'],
  // ยอดจอง (reserved) ของบิลขายแบบ office_delivery ที่ยังไม่ถึงจุดตัดสต็อกจริง (guide ข้อ 1.3, 34_sales_status.gs)
  // 1 แถว = 1 (บิล, สินค้า) ไม่ใช่ตัวเลขรวม — จะได้รู้ว่าใบไหนจองอะไรไว้ และปลดทีละใบได้
  // status: 'active' (ยังกันของอยู่) | 'released' (ปลดแล้ว — เพราะตัดของจริงแล้ว หรือบิลถูกยกเลิก/ปลดก่อนถึงจุดตัด)
  stock_reservations: ['record_id','tenant_id','warehouse_id','product_id','qty','order_id','status','created_at','released_at'],
  /* ค่าตั้งทางบัญชีต่อ "สมุด" (tenant_id ว่าง = สมุดบริษัท) — ตอนนี้มีเรื่องเดียวคือการตัดต้นทุนขาย
     ★ ไม่มีแถว = ปิดอยู่ (cost_method 'none') เปิดใช้ต้องตั้งใจเลือกเอง ดู 50_cogs.gs */
  accounting_settings: ['record_id','tenant_id','cost_method','cogs_from','cash_sales','cash_from',
    'van_issue','updated_at','updated_by'],
  /* การคุมวงเงินเครดิตต่อ "ตัวแทนที่ขาย" (tenant_id ว่าง = บริษัท) — 56_customer_credit.gs
     ★ คนละมิติกับ accounting_settings ข้างบน: ตัวนั้นเป็น "สมุดบัญชี" ตัวนี้เป็น "ขอบเขตการขาย"
       หน้าตาเหมือนกันจนหลงได้ง่าย แต่ถ้าเอาไปรวมแถวเดียวกัน ตัวแทนที่ไม่มีสมุดบัญชีของตัวเอง
       จะตั้งนโยบายเครดิตของตัวเองไม่ได้เลย
     ★ ไม่มีแถว = ไม่ตรวจ (mode 'off') — วงเงินที่กรอกไว้ในทะเบียนลูกค้ายังไม่เคยมีใครตรวจสอบ
       เปิดด่านให้เองตอน deploy = เช้าวันถัดมาเปิดบิลไม่ได้ทั้งศูนย์ */
  credit_settings: ['record_id','tenant_id','mode','overdue_days','updated_at','updated_by'],

  // ── สายอนุมัติ: ออกแบบขั้นตอน (steps) เงื่อนไข (ช่วงวงเงิน) และจำนวนผู้อนุมัติต่อขั้นได้ ──
  // approval_flows: 1 สาย = 1 ประเภทเอกสาร (PR) × ช่วงวงเงิน [min_amount, max_amount] (max ว่าง = ไม่จำกัด)
  approval_flows: ['record_id','tenant_id','doc_type','name','min_amount','max_amount','is_active','note','created_at'],
  // approver_type: 'role' (ทุกคนที่ถือ role นี้) | 'user' (ระบุ admin_users.record_id)
  // approver_ref: role_code หรือ user id — ใส่หลายคนคั่นด้วย , ได้ · required_approvals = ต้องอนุมัติกี่คนจึงผ่านขั้นนี้
  approval_flow_steps: ['record_id','flow_id','step_no','name','approver_type','approver_ref','required_approvals'],

  purchase_requisitions: ['record_id','tenant_id','pr_no','requester_user_id','department','need_by_date','note','status',
    'flow_id','current_step','total_ex_vat','created_at','submitted_at','decided_at','closed_at'],
  pr_items: ['record_id','pr_id','line_no','product_id','description','qty','unit_code','unit_price','amount','po_qty','note'],
  // ประวัติการตัดสินใจทุกครั้ง (ไม่ลบ ไม่ทับ) — ใช้ดูว่าใครอนุมัติขั้นไหนเมื่อไหร่
  pr_approvals: ['record_id','pr_id','step_no','approver_user_id','decision','comment','decided_at'],

  // source_ref: เลขที่ใบกำกับภาษีจากชีตขายออกของบริษัท (FactSales.InvoiceNumber) เมื่อ PO ใบนี้ถูกสร้างจากการนำเข้า
  // อัตโนมัติ (43_external_sales_import.gs) — ว่างสำหรับ PO ปกติที่เปิดมือ ใช้กันนำเข้าซ้ำ (เช็คว่าเคยมี PO
  // ที่ source_ref นี้แล้วหรือยังก่อนสร้างใหม่)
  purchase_orders: ['record_id','tenant_id','po_no','vendor_id','pr_id','warehouse_id','status','order_date','expected_date',
    'vat_type','subtotal_ex_vat','discount_ex_vat','vat_amount','total','note','created_by','created_at','closed_at','source_ref'],
  po_items: ['record_id','po_id','line_no','pr_item_id','product_id','description','qty','unit_code','unit_factor','unit_price','amount','received_qty'],

  // status ปกติ = 'posted' (เข้าสต็อกทันทีตอนรับของมือ) · 'pending_review' = ใบรับของกึ่งสำเร็จรูปที่นำเข้า
  // อัตโนมัติจากชีตขายออกของบริษัท ยังไม่เข้าสต็อกจนกว่าแอดมินศูนย์จะตรวจรับ (ดู confirmExternalGoodsReceipt,
  // 43_external_sales_import.gs) · source_ref เหมือน purchase_orders ด้านบน
  goods_receipts: ['record_id','tenant_id','gr_no','po_id','vendor_id','warehouse_id','receive_date','note','status','journal_id','created_by','created_at','source_ref'],
  gr_items: ['record_id','gr_id','po_item_id','product_id','qty','unit_code','unit_factor','base_qty','unit_cost','amount'],

  // ═══════════ บัญชี (แยกประเภท / ลูกหนี้ / เจ้าหนี้) — ดู 23_accounting.gs ═══════════
  // ผังบัญชีมาตรฐานอย่างย่อ seed ให้ตอน setup (แก้/เพิ่มเองได้) · acct_type: asset|liability|equity|income|expense
  gl_accounts: ['code','name','acct_type','parent_code','is_active','note'],
  // สมุดรายวัน: ทุกใบต้องเดบิต=เครดิต (postJournal บังคับ) · source: GL|AP|AR|INV
  /* tenant_id = "สมุดของใคร" · ว่าง = สมุดบริษัทเจ้าของสินค้า (แถวเดิมทั้งหมดจึงถูกต้องอยู่แล้วไม่ต้อง migrate)
     ตัวแทนซื้อขาดไปจากบริษัท รายได้จากการขายต่อเป็นของเขา ต้องลงสมุดของเขาเอง (ดู docs/tenant-books-design.md)
     ★ เก็บที่ "หัวใบสำคัญ" ใบเดียว บรรทัด (gl_journal_lines) ไม่เก็บซ้ำ — สืบทอดจากใบเสมอ
       เก็บสองที่เมื่อไหร่ก็มีวันไม่ตรงกัน แล้วงบจะเพี้ยนโดยไม่มีอะไรฟ้อง */
  gl_journals: ['record_id','tenant_id','journal_no','journal_date','source','ref_type','ref_id','memo','status','total_debit','total_credit','created_by','created_at','voided_at'],
  gl_journal_lines: ['record_id','journal_id','line_no','account_code','description','debit','credit','party_type','party_id'],

  // เจ้าหนี้: ใบแจ้งหนี้จากผู้ขาย (ตั้งหนี้) + การจ่ายเงิน (1 การจ่าย ตัดได้หลายใบ)
  ap_bills: ['record_id','tenant_id','bill_no','vendor_invoice_no','vendor_id','po_id','gr_id','bill_date','due_date',
    'subtotal_ex_vat','vat_amount','total','paid_amount','status','journal_id','note','created_by','created_at'],
  ap_payments: ['record_id','tenant_id','payment_no','vendor_id','payment_date','amount','method','bank_account','note','status','journal_id','created_by','created_at'],
  ap_payment_allocations: ['record_id','payment_id','bill_id','amount'],

  // ลูกหนี้: ใบแจ้งหนี้ลูกค้า (ออกจากบิลขายเครดิตได้) + การรับชำระ
  /* delivery_round_id — ★ 15 ต.ค. 2026 บิลที่แยกรอบจัดส่งออกใบแจ้งหนี้ **ใบละรอบ** ตามของที่ส่งจริง
     ว่าง = ใบของทั้งบิล (บิลที่ไม่ได้แยกรอบ และใบเก่าทุกใบ) · กันซ้ำจึงเป็นคู่ (บิล, รอบ) ไม่ใช่บิลอย่างเดียว */
  /* credited_amount — ★ 15 ต.ค. 2026 ยอดที่ถูกลดด้วยใบลดหนี้ · ยอดค้างจริง = total − received − credited
     ต้องหักทุกที่ที่คิดยอดค้าง (listArInvoices · ตอนรับชำระ · รายงานอายุหนี้) ไม่งั้นตามเก็บเงินที่ลดไปแล้ว */
  ar_invoices: ['record_id','invoice_no','customer_id','tenant_id','sales_order_id','delivery_round_id','invoice_date','due_date',
    'subtotal_ex_vat','vat_amount','total','received_amount','credited_amount','debited_amount','status','journal_id','note','created_by','created_at'],
  /* ═══ ใบลดหนี้ (49_credit_notes.gs) — เอกสารภาษีตามมาตรา 86/10 ไม่ใช่แค่รายการบัญชี
     ต้องเก็บให้ครบ: อ้างใบกำกับเดิม · เหตุผล · มูลค่าที่ลด · ภาษีที่ลด · คืนของเข้าคลังหรือไม่
     ★ ยกเลิกใบลดหนี้ = ออกใบกลับรายการ (status 'void') ไม่ลบแถว — หลักเดียวกับใบสำคัญทุกชนิดในระบบนี้ ═══ */
  ar_credit_notes: ['record_id','credit_note_no','ar_invoice_id','invoice_no','customer_id','tenant_id',
    'sales_order_id','delivery_round_id','credit_date','reason_code','reason','vat_rate',
    'subtotal_ex_vat','vat_amount','total','stock_returned','journal_id','status','created_by','created_at',
    /* ภาพนิ่งตอนออกใบ — ตอนพิมพ์ไม่ต้องเปิดไฟล์ของตัวแทนเพื่อหาเลขบิล/เลขใบกำกับเดิม (ช้า ~2 วิ) */
    'order_code','tax_invoice_no'],
  ar_credit_note_items: ['record_id','note_id','credit_note_id','order_item_id','product_id','unit_code','unit_factor','qty','unit_price','amount','tax_status'],
  /* ใบเพิ่มหนี้ (ม.86/9) — คู่แฝดของใบลดหนี้ ใช้โค้ดเดินทางเดียวกัน (AR_ADJ ใน 49_credit_notes.gs)
     แยกตารางเพราะเป็นคนละเล่มเอกสารกัน (เลข DN ของตัวเอง) และรายงานต้องแยกกันได้ */
  ar_debit_notes: ['record_id','debit_note_no','ar_invoice_id','invoice_no','customer_id','tenant_id',
    'sales_order_id','delivery_round_id','credit_date','reason_code','reason','vat_rate',
    'subtotal_ex_vat','vat_amount','total','stock_returned','journal_id','status','created_by','created_at',
    /* ภาพนิ่งตอนออกใบ — ตอนพิมพ์ไม่ต้องเปิดไฟล์ของตัวแทนเพื่อหาเลขบิล/เลขใบกำกับเดิม (ช้า ~2 วิ) */
    'order_code','tax_invoice_no'],
  ar_debit_note_items: ['record_id','note_id','debit_note_id','order_item_id','product_id','unit_code','unit_factor','qty','unit_price','amount','tax_status'],
  /* ═══ ใบวางบิล (53_billing_notes.gs) — รวมใบแจ้งหนี้หลายใบของลูกค้ารายเดียวไปวางบิลครั้งเดียว
     ★ ไม่ใช่เอกสารภาษีและไม่ลงบัญชี เป็นแค่ "ซองรวมใบแจ้งหนี้" — ภาระหนี้เกิดที่ใบแจ้งหนี้ไปแล้ว
       เผลอลงบัญชีเมื่อไหร่ ลูกหนี้โตเป็นสองเท่าทันที · รับชำระยังทำที่ใบแจ้งหนี้เหมือนเดิม */
  /* ═══ ใบรับคืนสินค้า (54_goods_returns.gs) — เอกสารตั้งต้นของการคืนของ ออกก่อนใบลดหนี้
     ★★ ใบรับคืนเป็นตัวที่ขยับสต็อก ใบลดหนี้ที่ออกจากมันจะไม่ขยับซ้ำ (moveStock=false)
       สองที่ขยับของชิ้นเดียวกันเมื่อไหร่ สต็อกงอกเป็นสองเท่าโดยไม่มีใครเห็น
     ★ `condition` ตัดสินว่าของกลับเข้าคลังขายได้ไหม — ของเสียต้องไม่เข้าคลัง ไม่งั้นถูกขายอีกรอบ */
  goods_returns: ['record_id','tenant_id','return_no','sales_order_id','order_code','customer_id',
    'return_date','reason_code','reason','item_count','amount','restock_qty','scrap_qty',
    'credit_note_id','status','note','received_by','created_at'],
  /* warehouse_id = คลังปลายทางที่ของบรรทัดนี้เข้าไปจริง (ว่าง = แถวเก่าก่อน 23 ต.ค. 2026) */
  goods_return_items: ['record_id','return_id','order_item_id','product_id','unit_code','unit_factor',
    'qty','base_qty','condition','restock','unit_price','amount','tax_status','warehouse_id'],
  billing_notes: ['record_id','tenant_id','note_no','customer_id','note_date','due_date',
    'invoice_count','total','status','note','created_by','created_at'],
  billing_note_items: ['record_id','note_id','invoice_id','invoice_no','invoice_date','due_date','amount',
    'order_code','round_no','delivery_order_no'],   // ภาพนิ่งที่มาของใบแจ้งหนี้ (บิลแยกส่ง = ใบละครั้ง)
  ar_receipts: ['record_id','tenant_id','receipt_no','customer_id','receipt_date','amount','method','bank_account','note','status','journal_id','created_by','created_at','voided_at','void_reason'],
  ar_receipt_allocations: ['record_id','receipt_id','invoice_id','amount'],

  // ตัวนับเลขที่เอกสารระดับบริษัท (เอกสารของตัวแทนใช้ doc_number_counters ใน tenant sheet — ดู 12_docnum.gs)
  // ยอดขายรายวันต่อตัวแทน — แดชบอร์ดอ่านตารางนี้แทนการเปิดไฟล์ของทุกตัวแทน (ดู 31_sales_rollup.gs)
  /* revenue = ยอดรวมภาษี (ยอดบนเอกสาร) · revenue_ex_vat = ยอดขายก่อน VAT ซึ่งเป็นตัวที่หน้าจอ
     แสดงเป็น "ยอดขาย" (กติกา 24 ต.ค. 2026) — เก็บทั้งสองตัวเพราะถอดกลับไม่ได้: บิลที่มีสินค้า
     ยกเว้นภาษีปนอยู่ หาร 1.07 ย้อนหลังได้เลขผิด และอัตราภาษีของบิลเก่าอาจไม่เท่าวันนี้ */
  sales_daily: ['record_id','tenant_id','sale_date','bills','revenue','revenue_ex_vat','updated_at'],
  central_doc_counters: ['doc_type','period_key','last_number'],   // doc_type ของตัวแทนจะเป็น 'PR@TNKN' แยกเลขรันของใครของมัน

  // ข้อมูลบริษัทเจ้าของสินค้า (แถวเดียว record_id=1) — ใช้เป็นชื่อบริษัทที่โชว์ในตัวเลือกบริษัท หัวเอกสาร และใบกำกับภาษี
  // คนละเรื่องกับ tenants (ข้อมูลตัวแทนแต่ละราย) และคนละเรื่องกับ tenant 'HOUSE' ที่เป็นแค่บัญชีขายตรงของบริษัท
  // vat_rate เก็บเป็น "เปอร์เซ็นต์" (7) — การคำนวณใช้ทศนิยม (0.07) แปลงที่ currentVatRate() จุดเดียว
  //   อัตราภาษีเปลี่ยนได้จริง (ไทยเคยลด 10% เหลือ 7% แล้วต่ออายุเป็นช่วงๆ) จึงห้ามฮาร์ดโค้ดในโค้ด
  // default_vat_type: inclusive = ราคาที่กรอกรวม VAT แล้ว (ค่าตั้งต้นของเรา ใบราคาบริษัทพิมพ์ราคารวมภาษีมาตลอด)
  company_profile: ['record_id','name','legal_name','tax_id','branch_code','address','phone','email','website',
    'logo_url','bank_name','bank_account_no','bank_account_name','note','updated_at','updated_by',
    'vat_rate','default_vat_type'],

  // roles.tenant_id ว่าง = บทบาทกลางของระบบ (super_admin/owner_admin/tenant_admin)
  // มีค่า = บทบาทที่แอดมินของตัวแทนรายนั้นสร้างเอง เห็น/แก้ได้เฉพาะตัวแทนนั้น (ดู 26_roles.gs)
  roles: ['role_code','role_label','is_system','tenant_id','description'],
  role_permissions: ['role_code','module_code','can_view','can_edit'],

  provinces: ['id','name','name_en','region'],
  districts: ['id','name','name_en','province_id'],
  subdistricts: ['id','name','name_en','district_id','zipcode'],

  // คู่มือใช้งานระบบ (module 8, เจ้าของระบบสั่ง 2026-09-29) — "Training-Free" สำหรับแอดมินตัวแทน
  // เก็บเป็นข้อมูลใน Sheet โดยตั้งใจ (ไม่ hardcode ใน index.html) เพราะแอปนี้ UI เปลี่ยนแทบทุกวัน
  // เนื้อหาต้องแก้ได้ทันทีโดยไม่ต้อง push โค้ด — เจ้าของระบบ/super_admin/owner_admin แก้ได้ผ่านหน้าจอ 8.1.1 เอง
  // body: ข้อความล้วน — บรรทัดขึ้นต้น "1." "2." ฯลฯ = ขั้นตอน · บรรทัด [ภาพ: ...] = ช่องใส่ภาพหน้าจอ
  //   (ถ้าข้อความหลัง "ภาพ:" เป็น URL แสดงเป็นรูปจริง ถ้าไม่ใช่ URL แสดงเป็นกรอบเตือน "ยังไม่มีภาพ" พร้อมคำอธิบาย
  //   ให้รู้ว่าต้องไปถ่ายหน้าจออะไรมาใส่ — ดู helpRenderBody() ใน index.html)
  help_articles: ['record_id','code','category','title','summary','body','sort_order','is_active','updated_at','updated_by']
};

// สคีมาเปลี่ยน (เพิ่มตาราง/คอลัมน์ใน CENTRAL_SHEETS หรือเพิ่มโมดูลสิทธิ์ใหม่ใน OWNER_MODULES/TENANT_MODULES)
// → รัน setupCentralSheet() ให้เองอัตโนมัติ "ครั้งเดียว" ตอนแอดมินล็อกอิน
// เทียบลายนิ้วมือ (MD5) กับที่เคยใช้ไว้ใน Script Properties — ไม่ต้องจำไปรัน setup ด้วยมืออีก
// ล้มเหลวไม่ทำให้ล็อกอินพัง (แค่ไม่บันทึกลายนิ้วมือ จะลองใหม่ครั้งหน้า)
/**
 * @param force true = ไม่สนลายนิ้วมือ ลงมือเติมเลย — ใช้ตอนถูกเรียกเพราะ "หาชีตไม่เจอ" (centralSheet)
 *   ซึ่งแปลว่าของจริงกับลายนิ้วมือไม่ตรงกันอยู่แล้ว การเช็คลายนิ้วมือจะทำให้ไม่ยอมซ่อม
 */
function ensureSchemaCurrent(force) {
  try {
    var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify({ sheets: CENTRAL_SHEETS, ownerModules: OWNER_MODULES, tenantModules: TENANT_MODULES, tenantViewOnlyModules: TENANT_VIEW_ONLY_MODULES }));
    var fp = digest.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
    var props = PropertiesService.getScriptProperties();
    if (!force && props.getProperty('SCHEMA_FINGERPRINT') === fp) return false;
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return false;
    try {
      if (!force && props.getProperty('SCHEMA_FINGERPRINT') === fp) return false;
      setupCentralSheet();
      props.setProperty('SCHEMA_FINGERPRINT', fp);
      return true;
    } finally { lock.releaseLock(); }
  } catch (e) { Logger.log('ensureSchemaCurrent ล้มเหลว: ' + e.message); return false; }
}

function _setTextColumns(ss, sheetName, headers) {
  var sh = ss.getSheetByName(sheetName); if (!sh) return;
  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  headers.forEach(function(h) {
    var c = hdr.indexOf(h); if (c === -1) return;
    sh.getRange(2, c + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
  });
}

function setupCentralSheet() {
  var cfg = getConfig();
  var ss = SpreadsheetApp.openById(cfg.CENTRAL_SHEET_FILEID);
  Logger.log('=== TOPSALES Central Sheet Setup ===');

  var created = [], existed = [];
  Object.keys(CENTRAL_SHEETS).forEach(function(tabName) {
    var headers = CENTRAL_SHEETS[tabName];
    var sh = ss.getSheetByName(tabName);
    if (!sh) {
      sh = ss.insertSheet(tabName);
      sh.getRange(1, 1, 1, headers.length).setValues([headers])
        .setFontWeight('bold').setBackground('#1741C6').setFontColor('#ffffff');
      sh.setFrozenRows(1);
      sh.setColumnWidths(1, headers.length, 150);
      created.push(tabName);
    } else {
      _ensureColumns(sh, headers);
      existed.push(tabName);
    }
  });

  _seedProductGroups();
  _seedCustomerGroups();
  _seedDistributionChannels();
  _seedShopTypes();
  _seedPaymentTypes();
  _seedProvinces();
  _seedRolesAndPermissions();
  _seedGlAccounts();
  _seedCompanyProfile();
  _seedDefaultWarehouse();

  _setTextColumns(ss, 'price_lists', ['valid_from', 'valid_to']);   // กัน Sheets แปลงวันที่เป็น Date เอง (เขตเวลาไม่ตรงกัน = วันเลื่อน)
  // เลขผู้เสียภาษี 13 หลักขึ้นต้นด้วย 0 ได้ — Sheets จะกลืนศูนย์นำหน้าทิ้งถ้าปล่อยเป็นตัวเลข
  // แล้วใบกำกับภาษีจะผิดแบบเงียบๆ (0105552018639 → 105552018639) · กันสองชั้นคู่กับการเติมศูนย์ตอนอ่าน
  _setTextColumns(ss, 'customers', ['tax_id', 'tax_branch_code', 'postcode', 'phone']);
  _setTextColumns(ss, 'company_profile', ['tax_id', 'branch_code']);
  _setTextColumns(ss, 'tenants', ['tax_id', 'branch_code']);
  _setTextColumns(ss, 'vendors', ['tax_id', 'branch_code']);
  clearRolePermissionsCache(); // ให้สิทธิ์ที่เพิ่งเติม (เช่น settings) มีผลทันที ไม่ต้องรอแคช 5 นาที
  SpreadsheetApp.flush();
  Logger.log('Created: ' + created.join(', '));
  Logger.log('Already existed (columns synced): ' + existed.join(', '));
  Logger.log('✅ Central Sheet setup เสร็จแล้ว — ขั้นตอนถัดไป: สร้าง super_admin คนแรกด้วย createFirstSuperAdmin() ใน 99_dev_tools.gs');
}

// เพิ่มคอลัมน์ที่ขาดต่อท้าย โดยไม่แตะข้อมูลเดิม (schema migration ปลอดภัยสำหรับ sheet ที่มีข้อมูลแล้ว)
function _ensureColumns(sh, expectedHeaders) {
  var lastCol = sh.getLastColumn();
  var currentHeaders = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  var missing = expectedHeaders.filter(function(h) { return currentHeaders.indexOf(h) === -1; });
  if (!missing.length) return;
  sh.getRange(1, currentHeaders.length + 1, 1, missing.length).setValues([missing])
    .setFontWeight('bold').setBackground('#1741C6').setFontColor('#ffffff');
}

function _seedProductGroups() {
  var sh = centralSheet('product_groups');
  if (sh.getLastRow() > 1) return;
  [
    [1, 'เครื่องดื่ม', 'น้ำดื่ม น้ำอัดลม ชา กาแฟ'],
    [2, 'ขนมขบเคี้ยว', 'ขนมถุง บิสกิต เวเฟอร์'],
    [3, 'ของใช้ในบ้าน', 'ผงซักฟอก น้ำยา สบู่'],
    [4, 'อาหารสำเร็จรูป', 'บะหมี่กึ่ง ข้าวกล่อง'],
    [5, 'ผลิตภัณฑ์นม', 'นม โยเกิร์ต เนย'],
    [6, 'อื่นๆ', '']
  ].forEach(function(r) { sh.appendRow(r); });
}

function _seedCustomerGroups() {
  var sh = centralSheet('customer_groups');
  if (sh.getLastRow() > 1) return;
  [
    [1, 'Modern Trade', 'ห้างสรรพสินค้า ซูเปอร์มาร์เก็ต'],
    [2, 'Traditional Trade', 'ร้านโชห่วย ร้านขายของชำ'],
    [3, 'HoReCa', 'โรงแรม ร้านอาหาร ภัตตาคาร'],
    [4, 'Wholesale', 'ร้านค้าส่ง'],
    [5, 'Convenience', 'ร้านสะดวกซื้อ'],
    [6, 'Online', 'ร้านค้าออนไลน์'],
    [7, 'อื่นๆ', '']
  ].forEach(function(r) { sh.appendRow(r); });
}

function _seedDistributionChannels() {
  var sh = centralSheet('distribution_channels');
  if (sh.getLastRow() > 1) return;
  [
    [1, 'Cash Van Sales', 'พนักงานขับรถขายเสนอขายหน้าร้าน ตัดสต็อกบนรถ', 'TRUE'],
    [2, 'Credit Sales', 'พนักงานเข้าเยี่ยมจด Sales Order ส่งสำนักงานจัดส่งทีหลัง', 'TRUE'],
    [3, 'ขายหน้าคลัง', 'ลูกค้ามารับสินค้าที่คลังตัวแทนโดยตรง', 'TRUE']
  ].forEach(function(r) { sh.appendRow(r); });
}

// ผังบัญชีมาตรฐานอย่างย่อ (ภาษาไทย) — seed ครั้งเดียว แก้/เพิ่มบัญชีเองได้ทีหลัง
// รหัสที่ระบบใช้อ้างอิงเองอยู่ใน GL_ACCT (23_accounting.gs) ถ้าจะเปลี่ยนรหัส ต้องแก้ที่นั่นด้วย
function _seedGlAccounts() {
  var sh = centralSheet('gl_accounts');
  if (sh.getLastRow() > 1) return;
  [
    ['1000', 'สินทรัพย์', 'asset', '', 'TRUE', 'หมวดหลัก'],
    ['1100', 'เงินสดและเงินฝากธนาคาร', 'asset', '1000', 'TRUE', ''],
    ['1110', 'เงินสดในมือ', 'asset', '1100', 'TRUE', ''],
    ['1120', 'เงินฝากธนาคาร', 'asset', '1100', 'TRUE', 'บัญชีรับ-จ่ายหลัก'],
    ['1200', 'ลูกหนี้การค้า', 'asset', '1000', 'TRUE', 'คุมยอดจากระบบลูกหนี้'],
    ['1300', 'สินค้าคงเหลือ', 'asset', '1000', 'TRUE', 'คุมยอดจากคลังสินค้า'],
    ['1400', 'ภาษีซื้อ', 'asset', '1000', 'TRUE', 'VAT ซื้อ 7%'],
    ['2000', 'หนี้สิน', 'liability', '', 'TRUE', 'หมวดหลัก'],
    ['2100', 'เจ้าหนี้การค้า', 'liability', '2000', 'TRUE', 'คุมยอดจากระบบเจ้าหนี้'],
    ['2150', 'รับของแล้วยังไม่ได้รับใบแจ้งหนี้', 'liability', '2000', 'TRUE', 'GR/NI — ตั้งตอนรับของ ล้างตอนตั้งหนี้'],
    ['2200', 'ภาษีขาย', 'liability', '2000', 'TRUE', 'VAT ขาย 7%'],
    ['3000', 'ส่วนของเจ้าของ', 'equity', '', 'TRUE', 'หมวดหลัก'],
    ['3100', 'ทุนจดทะเบียน', 'equity', '3000', 'TRUE', ''],
    ['3900', 'กำไรสะสม', 'equity', '3000', 'TRUE', ''],
    ['4000', 'รายได้', 'income', '', 'TRUE', 'หมวดหลัก'],
    ['4100', 'รายได้จากการขาย', 'income', '4000', 'TRUE', ''],
    ['5000', 'ค่าใช้จ่าย', 'expense', '', 'TRUE', 'หมวดหลัก'],
    ['5100', 'ต้นทุนขาย', 'expense', '5000', 'TRUE', ''],
    ['5900', 'ค่าใช้จ่ายอื่น', 'expense', '5000', 'TRUE', 'ใช้กับใบแจ้งหนี้ที่ไม่ผูกสินค้า']
  ].forEach(function(r) { sh.appendRow(r); });
}

// ข้อมูลบริษัทเริ่มต้น 1 แถว — ผู้ใช้เข้าไปแก้ชื่อจริง/เลขผู้เสียภาษีได้ที่เมนู ตั้งค่าระบบ → ข้อมูลบริษัท
function _seedCompanyProfile() {
  var sh = centralSheet('company_profile');
  if (sh.getLastRow() > 1) return;
  sh.appendRow([1, 'บริษัทเจ้าของสินค้า', '', '', '', '', '', '', '', '', '', '', '', '', nowStr(), '']);
}

// คลังกลาง 1 แห่งให้เริ่มใช้งานได้ทันที (เพิ่มคลังเองได้ที่เมนูคลังสินค้า)
function _seedDefaultWarehouse() {
  var sh = centralSheet('warehouses');
  if (sh.getLastRow() > 1) return;
  // เขียนด้วยชื่อคอลัมน์ ไม่ใช่ตำแหน่ง — ชีตเก่าที่เพิ่ง migrate จะมี tenant_id ต่อท้ายแถวหัว ไม่ได้อยู่คอลัมน์ที่ 2
  centralAppend('warehouses', { record_id: 1, tenant_id: '', code: 'MAIN', name: 'คลังกลาง', address: '',
    is_active: 'TRUE', is_default: 'TRUE', created_at: nowStr() });
}

/* ประเภทร้านค้า — เจ้าของระบบระบุ 3 ค่าตั้งต้น 5 ต.ค. 2026 (ตอนสั่งทำคำขอเปิดร้านจากมือถือ)
   ★ เป็นแกนที่สามของการจัดประเภทลูกค้า เพิ่มมาเพราะไม่มีที่เก็บมาก่อน — `channel_id` เป็นช่องทางขาย
   (Cash Van/Credit/ขายหน้าคลัง) และ `group_id` เป็นกลุ่มราคา ซึ่งบน prod แบ่งตามภาค ไม่ใช่ตามชนิดร้าน
   เอาประเภทร้านไปใส่สองช่องนั้นเมื่อไหร่ = ราคาเพี้ยนหรือรายงานช่องทางเพี้ยนทันที
   เพิ่มค่าใหม่ได้ที่ชีตนี้ตรงๆ (ยังไม่มีหน้าจอจัดการ — ทำเมื่อมีคนขอ) · ค่าเดิมของ BDC (`ShopTypeCode`
   PS/MM/ไม่แน่ใจ) ยังไม่ได้ map มาที่นี่ รอเจ้าของระบบบอกว่ารหัสไหนตรงกับอะไร */
function _seedShopTypes() {
  var sh = centralSheet('shop_types');
  if (sh.getLastRow() > 1) return;
  [
    [1, 'MINIMART', 'มินิมาร์ท', 'ร้านสะดวกซื้อ/มินิมาร์ท', 'TRUE'],
    [2, 'GROCERY', 'โชห่วย', 'ร้านขายของชำแบบดั้งเดิม', 'TRUE'],
    [3, 'WHOLESALE', 'ค้าส่ง', 'ร้านค้าส่ง', 'TRUE']
  ].forEach(function(r) { sh.appendRow(r); });
}

function _seedPaymentTypes() {
  var sh = centralSheet('payment_types');
  if (sh.getLastRow() > 1) return;
  [
    [1, 'cash', 'เงินสด', 'TRUE'],
    [2, 'transfer', 'เงินโอน', 'TRUE'],
    [3, 'cheque', 'เช็ค', 'TRUE'],
    [4, 'credit_term', 'เครดิตเทอม', 'TRUE']
  ].forEach(function(r) { sh.appendRow(r); });
}

function _seedProvinces() {
  var sh = centralSheet('provinces');
  if (sh.getLastRow() > 1) return;
  var data = [
    [10,'กรุงเทพมหานคร','Bangkok','กลาง'],[11,'สมุทรปราการ','Samut Prakan','กลาง'],[12,'นนทบุรี','Nonthaburi','กลาง'],
    [13,'ปทุมธานี','Pathum Thani','กลาง'],[14,'พระนครศรีอยุธยา','Phra Nakhon Si Ayutthaya','กลาง'],[15,'อ่างทอง','Ang Thong','กลาง'],
    [16,'ลพบุรี','Lop Buri','กลาง'],[17,'สิงห์บุรี','Sing Buri','กลาง'],[18,'ชัยนาท','Chai Nat','กลาง'],[19,'สระบุรี','Saraburi','กลาง'],
    [20,'ชลบุรี','Chon Buri','กลาง'],[21,'ระยอง','Rayong','กลาง'],[22,'จันทบุรี','Chanthaburi','กลาง'],[23,'ตราด','Trat','กลาง'],
    [24,'ฉะเชิงเทรา','Chachoengsao','กลาง'],[25,'ปราจีนบุรี','Prachin Buri','กลาง'],[26,'นครนายก','Nakhon Nayok','กลาง'],[27,'สระแก้ว','Sa Kaeo','กลาง'],
    [30,'นครราชสีมา','Nakhon Ratchasima','ตะวันออกเฉียงเหนือ'],
    [50,'เชียงใหม่','Chiang Mai','เหนือ'],[51,'ลำพูน','Lamphun','เหนือ'],[52,'ลำปาง','Lampang','เหนือ'],[53,'อุตรดิตถ์','Uttaradit','เหนือ'],
    [54,'แพร่','Phrae','เหนือ'],[55,'น่าน','Nan','เหนือ'],[56,'พะเยา','Phayao','เหนือ'],[57,'เชียงราย','Chiang Rai','เหนือ'],
    [58,'แม่ฮ่องสอน','Mae Hong Son','เหนือ'],[60,'นครสวรรค์','Nakhon Sawan','เหนือ'],[61,'อุทัยธานี','Uthai Thani','เหนือ'],
    [62,'กำแพงเพชร','Kamphaeng Phet','เหนือ'],[63,'ตาก','Tak','เหนือ'],[64,'สุโขทัย','Sukhothai','เหนือ'],[65,'พิษณุโลก','Phitsanulok','เหนือ'],
    [66,'พิจิตร','Phichit','เหนือ'],[67,'เพชรบูรณ์','Phetchabun','เหนือ'],
    [31,'บุรีรัมย์','Buri Ram','ตะวันออกเฉียงเหนือ'],[32,'สุรินทร์','Surin','ตะวันออกเฉียงเหนือ'],[33,'ศรีสะเกษ','Si Sa Ket','ตะวันออกเฉียงเหนือ'],
    [34,'อุบลราชธานี','Ubon Ratchathani','ตะวันออกเฉียงเหนือ'],[35,'ยโสธร','Yasothon','ตะวันออกเฉียงเหนือ'],[36,'ชัยภูมิ','Chaiyaphum','ตะวันออกเฉียงเหนือ'],
    [37,'อำนาจเจริญ','Amnat Charoen','ตะวันออกเฉียงเหนือ'],[38,'บึงกาฬ','Bueng Kan','ตะวันออกเฉียงเหนือ'],[39,'หนองบัวลำภู','Nong Bua Lam Phu','ตะวันออกเฉียงเหนือ'],
    [40,'ขอนแก่น','Khon Kaen','ตะวันออกเฉียงเหนือ'],[41,'อุดรธานี','Udon Thani','ตะวันออกเฉียงเหนือ'],[42,'เลย','Loei','ตะวันออกเฉียงเหนือ'],
    [43,'หนองคาย','Nong Khai','ตะวันออกเฉียงเหนือ'],[44,'มหาสารคาม','Maha Sarakham','ตะวันออกเฉียงเหนือ'],[45,'ร้อยเอ็ด','Roi Et','ตะวันออกเฉียงเหนือ'],
    [46,'กาฬสินธุ์','Kalasin','ตะวันออกเฉียงเหนือ'],[47,'สกลนคร','Sakon Nakhon','ตะวันออกเฉียงเหนือ'],[48,'นครพนม','Nakhon Phanom','ตะวันออกเฉียงเหนือ'],
    [49,'มุกดาหาร','Mukdahan','ตะวันออกเฉียงเหนือ'],
    [70,'ราชบุรี','Ratchaburi','ตะวันตก'],[71,'กาญจนบุรี','Kanchanaburi','ตะวันตก'],[72,'สุพรรณบุรี','Suphan Buri','ตะวันตก'],
    [73,'นครปฐม','Nakhon Pathom','ตะวันตก'],[74,'สมุทรสาคร','Samut Sakhon','ตะวันตก'],[75,'สมุทรสงคราม','Samut Songkhram','ตะวันตก'],
    [76,'เพชรบุรี','Phetchaburi','ตะวันตก'],[77,'ประจวบคีรีขันธ์','Prachuap Khiri Khan','ตะวันตก'],
    [80,'นครศรีธรรมราช','Nakhon Si Thammarat','ใต้'],[81,'กระบี่','Krabi','ใต้'],[82,'พังงา','Phangnga','ใต้'],[83,'ภูเก็ต','Phuket','ใต้'],
    [84,'สุราษฎร์ธานี','Surat Thani','ใต้'],[85,'ระนอง','Ranong','ใต้'],[86,'ชุมพร','Chumphon','ใต้'],[90,'สงขลา','Songkhla','ใต้'],
    [91,'สตูล','Satun','ใต้'],[92,'ตรัง','Trang','ใต้'],[93,'พัทลุง','Phatthalung','ใต้'],[94,'ปัตตานี','Pattani','ใต้'],
    [95,'ยะลา','Yala','ใต้'],[96,'นราธิวาส','Narathiwat','ใต้']
  ];
  sh.getRange(2, 1, data.length, data[0].length).setValues(data);
}

// สิทธิ์เริ่มต้น: super_admin (bypass ทุกอย่างในโค้ด ไม่ต้อง seed แถว) / owner_admin / tenant_admin
function _seedRolesAndPermissions() {
  var rolesSh = centralSheet('roles');
  if (rolesSh.getLastRow() === 1) {
    [
      ['super_admin', 'ผู้ดูแลระบบสูงสุด (บริษัท)', 'TRUE', '', 'เห็นและแก้ได้ทุกเมนู กำหนดผ่าน Apps Script เท่านั้น'],
      ['owner_admin', 'แอดมินบริษัทเจ้าของสินค้า', 'TRUE', '', 'ดูแลข้อมูลกลาง สินค้า ราคา งานซื้อ บัญชี'],
      ['tenant_admin', 'แอดมินตัวแทนจำหน่าย', 'TRUE', '', 'ดูแลงานขาย พนักงาน ลูกค้า ของตัวแทนตัวเอง']
    ].forEach(function(r) { rolesSh.appendRow(r); });
  }

  // เช็คทีละ (role, module) แทนที่จะดูว่า sheet ว่างเปล่าไหม — กัน rerun setupCentralSheet()
  // ครั้งถัดๆ ไป ไม่เพิ่มสิทธิ์ของ module ที่เพิ่งเพิ่มใหม่ให้ role เดิมที่ seed ไปแล้วก่อนหน้า
  var permSh = centralSheet('role_permissions');
  var existingPerms = {};
  permSh.getDataRange().getValues().slice(1).forEach(function(row) { existingPerms[row[0] + '|' + row[1]] = true; });

  OWNER_MODULES.forEach(function(m) { if (!existingPerms['owner_admin|' + m]) permSh.appendRow(['owner_admin', m, 'TRUE', 'TRUE']); });
  TENANT_MODULES.forEach(function(m) { if (!existingPerms['tenant_admin|' + m]) permSh.appendRow(['tenant_admin', m, 'TRUE', 'TRUE']); });
  TENANT_VIEW_ONLY_MODULES.forEach(function(m) { if (!existingPerms['tenant_admin|' + m]) permSh.appendRow(['tenant_admin', m, 'TRUE', 'FALSE']); });
}
