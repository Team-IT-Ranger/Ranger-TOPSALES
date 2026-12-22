/**
 * ===================== ROUTER =====================
 * doPost() (04_auth.gs) เป็นทางเข้าเดียวของทุก action แยก ACTION_MAP กันชัดเจนเพราะรูปแบบ
 * การยืนยันตัวตนต่างกัน (Mobile = lineUserId, Admin = token)
 */

// ── Mobile App (LIFF, hosted แยกบน Vercel — เรียกผ่าน doPost) ──
var ACTION_MAP = {
  getBootstrap:   getBootstrap,
  getDashboard:   getDashboard,
  getRecentSales: getRecentSales,
  getSaleDetail:  getSaleDetail,
  recordSale:     recordSale,
  // ยืนยัน/ยกเลิกใบสั่งขายของตัวเองจากแอปมือถือ (34_sales_status.gs)
  confirmSalesOrder:  confirmSalesOrder,
  cancelMySalesOrder: cancelMySalesOrder,
  quoteSale:      quoteSale,
  restockVan:     restockVan,
  submitCount:    submitCount,
  checkInVisit:   checkInVisit,
  addVisitNote:   addVisitNote,
  addCompetitor:  addCompetitor,
  // ── คำขอเปิดร้านใหม่ (46_customer_requests.gs) ──
  // `addCustomer` เดิมสร้างร้านทันทีโดยไม่ผ่านการอนุมัติ — ปิดทางแล้ว 5 ต.ค. 2026 ทุกร้านใหม่ต้องผ่านคิวนี้
  // คง action ไว้เพื่อตอบข้อความที่อ่านรู้เรื่องให้แอปรุ่นเก่าที่ยังค้างในเครื่องพนักงาน (ไม่ใช่ "ไม่พบ action")
  addCustomer:             addCustomer,
  submitCustomerRequest:   submitCustomerRequest,
  listMyCustomerRequests:  listMyCustomerRequests,
  markCustomerRequestSeen: markCustomerRequestSeen,
  listShopTypesMobile:     listShopTypesMobile,
  // กราฟสรุปรายทีมของแคมเปญ BLITZ บนหน้าแรก — ทุกคนในตัวแทนที่มีแคมเปญเห็นได้ (62_blitz.gs · อ่านจากตาราง blitz_chart)
  getBlitzChart:           getBlitzChart,
  // log ว่าใครติดตั้งโปรแกรมลงเครื่อง (63_app_installs.gs)
  logAppInstall:           logAppInstall,
  // พนักงานบันทึกพิกัดร้านตอนอยู่หน้าร้าน (64_shop_locations.gs)
  saveShopLocation:        saveShopLocation
};

// ── อนุมัติผู้ใช้งานแอปมือถือ (61_staff_approval.gs) ──
// ยืนยันตัวตนด้วย LINE ID token เหมือน Mobile แต่ **ไม่บังคับว่าต้องเป็นพนักงานที่อนุมัติแล้ว** (ดู doPost ข้อ 2.5)
// getApproverContext จัดการเองใน _handleApproverActionCore (คนทั่วไปได้ isApprover:false ไม่ใช่ error)
var APPROVER_ACTION_MAP = {
  listStaffApprovals:   listStaffApprovals,
  decideStaffApproval:  decideStaffApproval
};

// เรียกจาก doPost() หลังตรวจแล้วว่า action อยู่ใน ACTION_MAP
function _handleMobileActionCore(lineUserId, action, payload) {
  try {
    if (!lineUserId) return { success: false, message: 'ไม่พบตัวตนผู้ใช้ (lineUserId)' };

    var userStatus = checkUser(lineUserId);
    if (!userStatus.exists || userStatus.status !== 'Yes') {
      return { success: false, message: 'บัญชียังไม่ได้รับอนุมัติให้ใช้งาน' };
    }
    // ทีมชั่วคราว (sales blitz) หมดสิทธิ์เองตามวันที่ผู้อนุมัติตั้งไว้ — status ยังเป็น Yes แต่ใช้ไม่ได้แล้ว
    if (userStatus.expired) {
      return { success: false, expired: true, message: 'สิทธิ์การใช้งานหมดอายุแล้ว (ถึงวันที่ ' + userStatus.expiresAt + ') — ติดต่อผู้อนุมัติถ้าต้องใช้งานต่อ' };
    }

    var user = { lineUserId: lineUserId, tenantId: userStatus.tenantId, role: userStatus.role, name: userStatus.name };
    // กันบันทึกซ้ำที่จุดเดียว: action ที่สร้างของใหม่ + หน้าเว็บแนบ requestId มา = ทำงานครั้งเดียวต่อ id (35_idempotency.gs)
    if (IDEMPOTENT_ACTIONS[action]) {
      return withIdempotency(_idemKey(lineUserId, action, payload), function() { return ACTION_MAP[action](user, payload || {}); });
    }
    return ACTION_MAP[action](user, payload || {});
  } catch (e) {
    Logger.log('ERROR [' + action + ']: ' + (e.stack || e.message));
    return { success: false, message: 'ระบบผิดพลาด: ' + e.message };
  }
}

// ── Admin App (hosted แยกบน GitHub Pages — username/password + token ผ่าน doPost) ──
var ADMIN_ACTION_MAP = {
  getAdminDashboard:      getAdminDashboard,
  getAdminHomeInsights:   getAdminHomeInsights,   // กราฟ/อันดับ/สถานะค้างบนหน้า Home (69_admin_home.gs)
  listAdminUsers:        listAdminUsers,
  listRoles:              listRoles,
  createAdminUser:        createAdminUser,
  updateAdminUser:        updateAdminUser,
  resetAdminUserPasswordByAdmin: resetAdminUserPasswordByAdmin,
  changeMyPassword:       changeMyPassword,

  getTenantProfile:       getTenantProfile,
  updateTenantProfile:    updateTenantProfile,
  uploadTenantLogo:       uploadTenantLogo,

  listStaffAdmin:         listStaffAdmin,
  updateStaffAdmin:       updateStaffAdmin,
  // รายชื่อผู้อนุมัติ "เพิ่ม" (ฝั่งบริษัทตั้ง) — ผู้อนุมัติตัวจริงใช้ APPROVER_ACTION_MAP ผ่านแอปมือถือ (61_staff_approval.gs)
  listStaffApprovers:     listStaffApprovers,
  saveStaffApprover:      saveStaffApprover,
  getBlitzRegisterLink:   getBlitzRegisterLink,
  // แคมเปญ BLITZ RANGER (62_blitz.gs): ตั้งค่า · ทีม · สมาชิก · สต็อกทีม · แดชบอร์ด — ผู้อำนวยการดูผ่าน BLITZ_VIEWER_ACTION_MAP
  getBlitzAdmin:          getBlitzAdmin,
  saveBlitzCampaign:      saveBlitzCampaign,
  saveBlitzTeam:          saveBlitzTeam,
  saveBlitzMember:        saveBlitzMember,
  removeBlitzMember:      removeBlitzMember,
  issueBlitzTeamStock:    issueBlitzTeamStock,
  returnBlitzTeamStock:   returnBlitzTeamStock,
  getBlitzDashboardAdmin: getBlitzDashboardAdmin,
  auditBlitzBillPrices: auditBlitzBillPrices,    // อ่านอย่างเดียว — หาบิลแคมเปญที่ราคาไม่ตรงกติกา BLITZ (62_blitz.gs)

  listCustomersAdmin:     listCustomersAdmin,
  addCustomerAdmin:       addCustomerAdmin,
  // คิวคำขอเปิดร้านใหม่จากมือถือ (46)
  // จังหวัด/อำเภอของลูกค้า (47)
  listAddressRefs:        listAddressRefs,
  importAddressRefs:      importAddressRefs,
  backfillCustomerAreas:  backfillCustomerAreas,
  listCustomerRequests:   listCustomerRequests,
  approveCustomerRequest: approveCustomerRequest,
  rejectCustomerRequest:  rejectCustomerRequest,
  listShopTypes:          listShopTypes,
  updateCustomerAdmin:    updateCustomerAdmin,

  listSalesOrdersAdmin:   listSalesOrdersAdmin,
  getSalesOrderAdmin:     getSalesOrderAdmin,
  previewSaleAdmin:       previewSaleAdmin,
  recordSaleAdmin:        recordSaleAdmin,
  cancelSalesOrderAdmin:  cancelSalesOrderAdmin,
  ensureSaleDocNo:        ensureSaleDocNo,          // ออกเลขเอกสารย้อนหลังตอนกดพิมพ์ (34_sales_status.gs)
  updateSalesOrderStatus: updateSalesOrderStatus,   // เปลี่ยนสถานะส่งของ/การเงิน (34_sales_status.gs)
  getSaleDeliveryPlan:    getSaleDeliveryPlan,      // แผนจัดส่ง + ของคงเหลือในคลัง (48_delivery_rounds.gs)
  getSalesOrderStockFlags: getSalesOrderStockFlags,  // ไฟเขียว/ส้ม "ส่งได้ครบไหม" ของทั้งหน้า (48_delivery_rounds.gs)
  saveDeliveryRound:      saveDeliveryRound,        // แยกของค้างส่งออกเป็นรอบถัดไป (48_delivery_rounds.gs)
  updateDeliveryRoundStatus: updateDeliveryRoundStatus, // เลื่อนสถานะของ "ครั้งส่งครั้งเดียว" อิสระต่อกัน (48_delivery_rounds.gs)
  cancelDeliveryRound:    cancelDeliveryRound,      // ยกเลิกครั้งส่งที่ยังไม่เริ่มตัดของ (48_delivery_rounds.gs)
  saveDeliveryPlan:       saveDeliveryPlan,         // วาง/แก้/ล้างแผนแยกส่งหลายรอบ (65_ship_split.gs)
  saveOrderShipTo:        saveOrderShipTo,          // เปลี่ยนที่อยู่ส่งของบิล/รอบ/แผน (65_ship_split.gs)
  listCustomerShipTos:    listCustomerShipTos,      // ทะเบียนที่อยู่ส่ง/สาขาของลูกค้า (65_ship_split.gs)
  saveCustomerShipTo:     saveCustomerShipTo,
  setCustomerShipToActive: setCustomerShipToActive,

  listProductsAdmin:      listProductsAdmin,
  addProduct:             addProduct,
  syncProductCategories:  syncProductCategories,
  editSalesOrderAdmin:    editSalesOrderAdmin,
  changeSalesOrderCustomer: changeSalesOrderCustomer,   // เปลี่ยนร้านค้าของบิลที่ยังไม่ออกเอกสารภาษี/ยังไม่รับเงิน (34_sales_status.gs)
  getCustomerAdmin:       getCustomerAdmin,
  updateProduct:          updateProduct,
  uploadProductImage:     uploadProductImage,
  listProductUnits:       listProductUnits,
  ensureDefaultSalesUnit: ensureDefaultSalesUnit,   // ตั้งหน่วย "ลัง" ให้สินค้าที่ยังไม่มีหน่วยขาย (10_master_data.gs)
  listUnconfirmedUnits:   listUnconfirmedUnits,
  addProductUnit:         addProductUnit,
  updateProductUnit:      updateProductUnit,
  listProductGroups:      listProductGroups,
  addProductGroup:        addProductGroup,
  listCustomerGroups:     listCustomerGroups,
  addCustomerGroup:       addCustomerGroup,
  listDistributionChannels: listDistributionChannels,
  addDistributionChannel:   addDistributionChannel,
  listPaymentTypes:         listPaymentTypes,
  addPaymentType:           addPaymentType,

  listPriceLists:         listPriceLists,
  getPriceList:           getPriceList,
  importPriceList:        importPriceList,
  updatePriceList:        updatePriceList,
  setPriceListStatus:     setPriceListStatus,
  listPriceListChanges:   listPriceListChanges,      // ประวัติการแก้ราคาของชุดที่ใช้งานอยู่ (17_pricing.gs)
  listPriceListRules:     listPriceListRules,        // สิทธิ์เข้าถึงชุดราคา (36_price_rules.gs)
  savePriceListRule:      savePriceListRule,
  deletePriceListRule:    deletePriceListRule,
  previewPriceListAudience: previewPriceListAudience,
  explainCustomerPricing: explainCustomerPricing,
  listCustomerLists:      listCustomerLists,         // รายชื่อร้านค้า (40_customer_lists.gs)
  saveCustomerList:       saveCustomerList,
  deleteCustomerList:     deleteCustomerList,
  listCustomerListMembers: listCustomerListMembers,
  addCustomerListMembers: addCustomerListMembers,
  removeCustomerListMember: removeCustomerListMember,
  listFreeGoodsSets:      listFreeGoodsSets,         // ชุดแถม (39_free_goods.gs)
  getFreeGoodsSet:        getFreeGoodsSet,
  saveFreeGoodsSet:       saveFreeGoodsSet,
  setFreeGoodsSetStatus:  setFreeGoodsSetStatus,
  saveFreeGoodsItem:      saveFreeGoodsItem,
  deleteFreeGoodsItem:    deleteFreeGoodsItem,
  previewFreeGoods:       previewFreeGoods,
  listPackageTenants:     listPackageTenants,        // จ่ายชุดราคา/โปรโมชั่นให้ตัวแทน (38_package_distribution.gs)
  savePackageTenants:     savePackageTenants,
  listMyPackages:         listMyPackages,
  migratePackageAssignments: migratePackageAssignments,
  previewCustomerBulkAssign: previewCustomerBulkAssign,  // จัดกลุ่มลูกค้าเป็นชุด (37_customer_bulk.gs)
  applyCustomerBulkAssign:   applyCustomerBulkAssign,
  deletePriceList:        deletePriceList,
  createPriceList:        createPriceList,
  clonePriceList:         clonePriceList,
  savePriceListLine:      savePriceListLine,
  deletePriceListLine:    deletePriceListLine,
  savePriceListBillPromos: savePriceListBillPromos,
  previewPricing:         previewPricing,

  listPromotions:         listPromotions,
  addPromotion:           addPromotion,
  updatePromotion:        updatePromotion,
  deactivatePromotion:    deactivatePromotion,

  listDocSeries:          listDocSeries,
  // saveDocSeries แทน addDocSeries/updateDocSeries เดิม — บันทึก = ออกเวอร์ชันใหม่ ปิดของเดิม (12_docnum.gs)
  // ตั้งเลขถัดไปตอนย้ายเล่มจากระบบเดิม (12_docnum.gs) — เดินหน้าได้อย่างเดียว
  setDocCounter:          setDocCounter,
  saveDocSeries:          saveDocSeries,
  previewDocNumber:       previewDocNumberAdmin,

  getCompanyProfile:      getCompanyProfile,
  saveCompanyProfile:     saveCompanyProfile,
  getMyPermissions:       getMyPermissions,
  listRolesWithPermissions: listRolesWithPermissions,
  listPendingAdminUsers:  listPendingAdminUsers,
  linkAdminLineId:        linkAdminLineId,
  approveAdminUser:       approveAdminUser,
  rejectAdminUser:        rejectAdminUser,
  promoteToAdmin:         promoteToAdmin,
  saveRole:               saveRole,
  deleteRole:             deleteRole,

  createTenant:           createTenant,
  getAdminBootstrap:      getAdminBootstrap,
  rebuildSalesDaily:      function(session) { return session.role_code === 'super_admin' ? rebuildSalesDaily() : { success: false, message: 'เฉพาะ super_admin' }; },
  migrateUnitCodes:       migrateUnitCodes,
  // ลงบัญชีย้อนหลังให้ใบรับของของตัวแทนที่รับไว้ก่อนมีสมุดของเขา (23_accounting.gs) — ไม่ส่ง commit = ดูอย่างเดียว
  backfillGrJournals:     backfillGrJournals,
  getDatabaseLayout:      getDatabaseLayout,
  organizeDatabaseFiles:  organizeDatabaseFiles,
  syncTenantSheets:       syncTenantSheets,
  migrateOwnerTenantCode: migrateOwnerTenantCode,   // ย้ายรหัสตัวแทนบ้าน HOUSE → TNKI (13_tenants.gs)
  previewTestTenantCleanup: previewTestTenantCleanup,   // ดู/ลบตัวแทนทดสอบที่ e2e ทิ้งไว้ (13_tenants.gs)
  deleteTestTenants:      deleteTestTenants,
  backfillUserAffiliations: backfillUserAffiliations,   // เติมสังกัดให้ครบทุกคน (13_tenants.gs)        // เติม tab/คอลัมน์ที่ขาดให้ไฟล์ตัวแทนทุกราย (13_tenants.gs)
  listTenants:            listTenants,
  updateTenantStatus:     updateTenantStatus,

  // ── งานซื้อ: ข้อมูลตั้งต้น (20) / ใบขอซื้อ (21) / ใบสั่งซื้อ + รับของ (22) ──
  listVendors:            listVendors,
  saveVendor:             saveVendor,
  listWarehouses:         listWarehouses,
  saveWarehouse:          saveWarehouse,
  mergeDuplicateWarehouses: mergeDuplicateWarehouses,
  listApprovalFlows:      listApprovalFlows,
  saveApprovalFlow:       saveApprovalFlow,
  deleteApprovalFlow:     deleteApprovalFlow,

  listPurchaseRequisitions: listPurchaseRequisitions,
  getPurchaseRequisition:   getPurchaseRequisition,
  savePurchaseRequisition:  savePurchaseRequisition,
  submitPurchaseRequisition: submitPurchaseRequisition,
  decidePurchaseRequisition: decidePurchaseRequisition,
  cancelPurchaseRequisition: cancelPurchaseRequisition,
  listApprovedPrLines:      listApprovedPrLines,

  listPurchaseOrders:     listPurchaseOrders,
  getPurchaseOrder:       getPurchaseOrder,
  savePurchaseOrder:      savePurchaseOrder,
  issuePurchaseOrder:     issuePurchaseOrder,
  cancelPurchaseOrder:    cancelPurchaseOrder,
  receiveGoods:           receiveGoods,
  listGoodsReceipts:      listGoodsReceipts,
  getGoodsReceipt:        getGoodsReceipt,
  cancelGoodsReceipt:     cancelGoodsReceipt,
  listWarehouseStock:     listWarehouseStock,
  listStockLedger:        listStockLedger,
  // ── ผู้รับผิดชอบตัวแทน (57_user_tenants.gs) — "บัญชีนี้ดูแลตัวแทนรายไหน" ──
  //    ใช้โดยบอท LINE (`bot-line/` อ่านตาราง `admin_user_tenants` ตรงจากชีต) — สองตัวนี้คือทางที่ใช้ตั้งค่า
  listTenantResponsibilities: listTenantResponsibilities,
  saveTenantResponsibilities: saveTenantResponsibilities,

  // ── นำเข้ารายการขายออกของบริษัท → PO+GR ของศูนย์ (43) ──
  previewExternalSalesImport:    previewExternalSalesImport,
  importExternalSalesInvoices:   importExternalSalesInvoices,
  listPendingExternalGoodsReceipts: listPendingExternalGoodsReceipts,
  confirmExternalGoodsReceipt:   confirmExternalGoodsReceipt,
  withdrawExternalGoodsReceipt:  withdrawExternalGoodsReceipt,
  listExternalGoodsReceiptHistory: listExternalGoodsReceiptHistory,
  getExternalSalesAutoImportStatus: getExternalSalesAutoImportStatus,

  // ── รายงานการขาย (41): 1.8.1 แยกพนักงาน / 1.8.2 แยกลูกค้า / 1.8.3 แยกสินค้า ──
  salesReportByStaff:     salesReportByStaff,
  salesReportBills:       salesReportBills,      // รายงานยอดขายรายใบ (หน้าต่างที่เปิดจากการ์ดยอดขายเดือนนี้)
  salesReportByCustomer:  salesReportByCustomer,
  salesReportByProduct:   salesReportByProduct,

  // ── บัญชี (23): แยกประเภท / เจ้าหนี้ / ลูกหนี้ ──
  listGlAccounts:         listGlAccounts,
  saveGlAccount:          saveGlAccount,
  postManualJournal:      postManualJournal,
  voidJournal:            voidJournal,
  listJournals:           listJournals,
  getJournal:             getJournal,
  getTrialBalance:        getTrialBalance,
  getIncomeStatement:     getIncomeStatement,
  getBalanceSheet:        getBalanceSheet,
  listApBills:            listApBills,
  createApBillFromGr:     createApBillFromGr,
  createApBillManual:     createApBillManual,
  payApBills:             payApBills,
  getApAging:             getApAging,
  listArInvoices:         listArInvoices,
  // ใบรับคืนสินค้า (54_goods_returns.gs) — เอกสารตั้งต้นของใบลดหนี้ · เป็นตัวที่ขยับสต็อก
  getGoodsReturnDraft:    getGoodsReturnDraft,
  createGoodsReturn:      createGoodsReturn,
  listGoodsReturns:       listGoodsReturns,
  getGoodsReturn:         getGoodsReturn,
  createCreditNoteFromReturn: createCreditNoteFromReturn,
  cancelGoodsReturn:      cancelGoodsReturn,
  // ใบวางบิล (53_billing_notes.gs) — รวมใบแจ้งหนี้ไปวางบิลครั้งเดียว ไม่ลงบัญชี
  listBillableInvoices:   listBillableInvoices,
  createBillingNote:      createBillingNote,
  listBillingNotes:       listBillingNotes,
  getBillingNote:         getBillingNote,
  cancelBillingNote:      cancelBillingNote,
  // รายงานภาษีขาย/ภาษีซื้อ สำหรับยื่น ภ.พ.30 (51_tax_reports.gs) — อ่านอย่างเดียว
  getVatSalesReport:      getVatSalesReport,
  getVatPurchaseReport:   getVatPurchaseReport,
  getVatSummary:          getVatSummary,
  // ตั้งค่าทางบัญชี: วิธีตัดต้นทุนขาย (50_cogs.gs)
  getAccountingSettings:  getAccountingSettings,
  saveAccountingSettings: saveAccountingSettings,
  // วงเงินเครดิตและหนี้ค้างของลูกค้า (56_customer_credit.gs)
  getCreditSettings:      getCreditSettings,
  saveCreditSettings:     saveCreditSettings,
  getCustomerCredit:      getCustomerCredit,
  listCustomerCredit:     listCustomerCredit,
  createArCreditNote:     createArCreditNote,      // ออกใบลดหนี้ (49_credit_notes.gs)
  createArDebitNote:      createArDebitNote,       // ออกใบเพิ่มหนี้ (คู่แฝด ใช้โค้ดเดินทางเดียวกัน)
  voidArAdjustNote:       voidArAdjustNote,        // ยกเลิกใบลดหนี้/ใบเพิ่มหนี้ = กลับรายการ ไม่ลบของเดิม
  // ซ่อมบิลที่พ้นร่างแล้วแต่เลขยังเป็น DRAFT- (super_admin · 34_sales_status.gs)
  repairDraftOrderCodes:  repairDraftOrderCodes,
  listArDebitNotes:       listArDebitNotes,
  getArDebitNote:         getArDebitNote,
  getArCreditNoteDraft:   getArCreditNoteDraft,    // รายการที่ลดหนี้ได้ของใบแจ้งหนี้ใบหนึ่ง
  listArCreditNotes:      listArCreditNotes,
  getArCreditNote:        getArCreditNote,         // ใบเดียวพร้อมรายการ — ใช้ตอนพิมพ์
  listTaxInvoices:        listTaxInvoices,
  // ส่งยอดขายออกเป็นไฟล์กลางของ Dashboard (59_dashboard_export.gs) — ปกติ trigger รันเอง ตัวนี้ไว้สั่งเดี๋ยวนี้
  exportSalesDashboard:   exportSalesDashboard,
  backfillCashSaleGl:     backfillCashSaleGl,
  createArInvoice:        createArInvoice,
  receiveArPayment:       receiveArPayment,
  getArAging:             getArAging,
  getSalesOrderFile:      getSalesOrderFile,   // ผังเอกสาร (67_bill_file.gs)
  receiveBillPayment:     receiveBillPayment,  // รับชำระจากหน้าบิล = ใบรับเงิน (66_bill_money.gs)
  voidArReceipt:          voidArReceipt,
  listArReceipts:         listArReceipts,
  syncBillMoney:          syncBillMoney,
  listUninvoicedSalesOrders: listUninvoicedSalesOrders,

  importExpressProducts:  importExpressProducts,
  importExpressCustomers: importExpressCustomers,
  exportExpressSales:     exportExpressSales,

  listHelpArticles:       listHelpArticles,          // คู่มือใช้งานระบบ (42_help_center.gs)
  saveHelpArticle:        saveHelpArticle,
  setHelpArticleActive:   setHelpArticleActive
};

/** คีย์กันซ้ำผูกกับผู้ใช้+action ด้วย เผื่อ requestId ของสองเครื่องบังเอิญชนกัน (และกันคนอื่นยิง id ทับ) */
function _idemKey(who, action, payload) {
  var rid = String((payload && (payload.requestId || payload.clientRequestId)) || '').trim();
  return rid ? (String(who || '') + '|' + action + '|' + rid) : '';
}

// เรียกจาก doPost() (04_auth.gs) หลัง resolve session แล้วเท่านั้น
function _handleAdminActionCore(session, action, payload) {
  try {
    var fn = ADMIN_ACTION_MAP[action];
    if (!fn) return { success: false, message: 'ไม่พบ action: ' + action };
    if (IDEMPOTENT_ACTIONS[action]) {
      return withIdempotency(_idemKey(session.adminUserId, action, payload), function() { return fn(session, payload || {}); });
    }
    return fn(session, payload || {});
  } catch (e) {
    Logger.log('ADMIN ERROR [' + action + ']: ' + (e.stack || e.message));
    return { success: false, message: 'ระบบผิดพลาด: ' + e.message };
  }
}
