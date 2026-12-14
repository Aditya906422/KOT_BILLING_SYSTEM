import { PrismaClient, UserRole, KotStatus, BillStatus, ShiftStatus, PaymentMode, CashMovementType, AuditAction } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding KOT Billing & Cash Reconciliation System...");

  // Clear existing data in dependency order for idempotent seeding
  await prisma.auditLog.deleteMany();
  await prisma.cashMovement.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.kot.deleteMany();
  await prisma.bill.deleteMany();
  await prisma.cashShift.deleteMany();
  await prisma.menuItem.deleteMany();
  await prisma.user.deleteMany();

  // 1. Seed Users (4 roles with 4-digit PINs)
  const [ownerPin, managerPin, cashierPin, waiterPin] = await Promise.all([
    bcrypt.hash("1111", 10),
    bcrypt.hash("2222", 10),
    bcrypt.hash("3333", 10),
    bcrypt.hash("4444", 10),
  ]);

  const owner = await prisma.user.create({
    data: { name: "Aditya Das", username: "owner", role: UserRole.OWNER, pinHash: ownerPin, isActive: true },
  });
  const manager = await prisma.user.create({
    data: { name: "Priya Nair", username: "manager", role: UserRole.MANAGER, pinHash: managerPin, isActive: true },
  });
  const cashier = await prisma.user.create({
    data: { name: "Rohan Verma", username: "cashier", role: UserRole.CASHIER, pinHash: cashierPin, isActive: true },
  });
  const waiter = await prisma.user.create({
    data: { name: "Karan Singh", username: "waiter", role: UserRole.WAITER, pinHash: waiterPin, isActive: true },
  });

  // 2. Seed Indian Restaurant & Cafe Menu Items (INR)
  const menuData = [
    // Starters
    { name: "Paneer Tikka", category: "Starters", price: 280, taxRate: 5 },
    { name: "Chicken Malai Kebab", category: "Starters", price: 340, taxRate: 5 },
    { name: "Crispy Corn Pepper", category: "Starters", price: 210, taxRate: 5 },
    { name: "Hara Bhara Kebab", category: "Starters", price: 240, taxRate: 5 },
    // Main Course
    { name: "Butter Chicken", category: "Main Course", price: 390, taxRate: 5 },
    { name: "Paneer Butter Masala", category: "Main Course", price: 330, taxRate: 5 },
    { name: "Dal Makhani", category: "Main Course", price: 290, taxRate: 5 },
    { name: "Kadai Mushroom", category: "Main Course", price: 310, taxRate: 5 },
    // Breads & Rice
    { name: "Garlic Naan", category: "Breads & Rice", price: 75, taxRate: 5 },
    { name: "Butter Roti", category: "Breads & Rice", price: 45, taxRate: 5 },
    { name: "Hyderabadi Chicken Biryani", category: "Breads & Rice", price: 380, taxRate: 5 },
    { name: "Jeera Rice", category: "Breads & Rice", price: 180, taxRate: 5 },
    // Beverages
    { name: "Masala Chai", category: "Beverages", price: 60, taxRate: 5 },
    { name: "Filter Coffee", category: "Beverages", price: 90, taxRate: 5 },
    { name: "Fresh Lime Soda", category: "Beverages", price: 110, taxRate: 5 },
    { name: "Mango Lassi", category: "Beverages", price: 140, taxRate: 5 },
    // Desserts
    { name: "Gulab Jamun (2 pcs)", category: "Desserts", price: 120, taxRate: 5 },
    { name: "Rasmalai", category: "Desserts", price: 150, taxRate: 5 },
  ];

  const menuItems = await Promise.all(
    menuData.map((item) =>
      prisma.menuItem.create({
        data: {
          name: item.name,
          category: item.category,
          price: item.price,
          taxRate: item.taxRate,
          isAvailable: true,
        },
      })
    )
  );

  // 3. Seed Historical Closed Shifts (1 clean, 1 with intentional -₹120 variance)
  const now = new Date();
  const twoDaysAgoOpen = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const twoDaysAgoClose = new Date(now.getTime() - 40 * 60 * 60 * 1000);

  const cleanShift = await prisma.cashShift.create({
    data: {
      cashierId: cashier.id,
      openedAt: twoDaysAgoOpen,
      closedAt: twoDaysAgoClose,
      openingFloat: 2000,
      expectedCash: 3470,
      actualCountedCash: 3470,
      variance: 0,
      denominationsJson: { "500": 5, "200": 3, "100": 3, "50": 1, "20": 1, "10": 0, coins: 0 },
      status: ShiftStatus.CLOSED,
    },
  });

  const yesterdayOpen = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayClose = new Date(now.getTime() - 16 * 60 * 60 * 1000);

  // Intentional variance shift: expected 2820, actual 2700 -> variance = -120 (shortage)
  const varianceShift = await prisma.cashShift.create({
    data: {
      cashierId: cashier.id,
      openedAt: yesterdayOpen,
      closedAt: yesterdayClose,
      openingFloat: 2000,
      expectedCash: 2820,
      actualCountedCash: 2700,
      variance: -120,
      denominationsJson: { "500": 4, "200": 2, "100": 3, "50": 0, "20": 0, "10": 0, coins: 0 },
      status: ShiftStatus.CLOSED,
    },
  });

  // Historical Bills, KOTs, Payments, Cash Movements & Audit Logs
  const bill1 = await prisma.bill.create({
    data: {
      billNumber: "BILL-1001",
      tableNumber: "T-02",
      subtotal: 1400,
      taxAmount: 70,
      discountAmount: 0,
      totalAmount: 1470,
      status: BillStatus.PAID,
      createdAt: twoDaysAgoOpen,
    },
  });

  await prisma.kot.create({
    data: {
      tableNumber: "T-02",
      waiterId: waiter.id,
      billId: bill1.id,
      status: KotStatus.BILLED,
      createdAt: twoDaysAgoOpen,
      itemsJson: [
        { menuItemId: menuItems[4].id, name: "Butter Chicken", qty: 2, price: 390, taxRate: 5, notes: "Medium spice" },
        { menuItemId: menuItems[8].id, name: "Garlic Naan", qty: 4, price: 75, taxRate: 5 },
        { menuItemId: menuItems[0].id, name: "Paneer Tikka", qty: 1, price: 280, taxRate: 5 },
        { menuItemId: menuItems[12].id, name: "Masala Chai", qty: 2, price: 60, taxRate: 5 },
      ],
    },
  });

  await prisma.payment.create({
    data: {
      billId: bill1.id,
      shiftId: cleanShift.id,
      mode: PaymentMode.CASH,
      amount: 1470,
      cashTendered: 1500,
      changeGiven: 30,
      createdAt: twoDaysAgoOpen,
    },
  });

  const bill2 = await prisma.bill.create({
    data: {
      billNumber: "BILL-1002",
      tableNumber: "T-05",
      subtotal: 1200,
      taxAmount: 60,
      discountAmount: 60,
      totalAmount: 1200,
      status: BillStatus.PAID,
      createdAt: yesterdayOpen,
    },
  });

  await prisma.kot.create({
    data: {
      tableNumber: "T-05",
      waiterId: waiter.id,
      billId: bill2.id,
      status: KotStatus.BILLED,
      createdAt: yesterdayOpen,
      itemsJson: [
        { menuItemId: menuItems[10].id, name: "Hyderabadi Chicken Biryani", qty: 2, price: 380, taxRate: 5 },
        { menuItemId: menuItems[5].id, name: "Paneer Butter Masala", qty: 1, price: 330, taxRate: 5 },
        { menuItemId: menuItems[14].id, name: "Fresh Lime Soda", qty: 1, price: 110, taxRate: 5 },
      ],
    },
  });

  // Split payment on bill2: ₹200 QR + ₹1000 Cash
  await prisma.payment.createMany({
    data: [
      {
        billId: bill2.id,
        shiftId: varianceShift.id,
        mode: PaymentMode.QR,
        amount: 200,
        gatewayRef: "UPI-419823741290",
        createdAt: yesterdayOpen,
      },
      {
        billId: bill2.id,
        shiftId: varianceShift.id,
        mode: PaymentMode.CASH,
        amount: 1000,
        cashTendered: 1000,
        changeGiven: 0,
        createdAt: yesterdayOpen,
      },
    ],
  });

  // Petty cash payout on yesterday's shift (2000 + 1000 - 180 = 2820 expected)
  const payout = await prisma.cashMovement.create({
    data: {
      shiftId: varianceShift.id,
      type: CashMovementType.PAY_OUT,
      amount: 180,
      reason: "Bought fresh milk & ice cubes for cafe bar",
      approvedByUserId: manager.id,
      createdAt: yesterdayOpen,
    },
  });

  // Voided KOT example
  const voidedKot = await prisma.kot.create({
    data: {
      tableNumber: "T-03",
      waiterId: waiter.id,
      status: KotStatus.VOID,
      voidReason: "Guest changed order before kitchen started",
      createdAt: yesterdayOpen,
      itemsJson: [
        { menuItemId: menuItems[1].id, name: "Chicken Malai Kebab", qty: 1, price: 340, taxRate: 5 },
      ],
    },
  });

  // Audit logs for Owner Anti-Leakage Feed
  await prisma.auditLog.createMany({
    data: [
      {
        actorId: cashier.id,
        approverId: null,
        action: AuditAction.SHIFT_VARIANCE,
        entityId: varianceShift.id,
        metadataJson: {
          expectedCash: 2820,
          actualCountedCash: 2700,
          variance: -120,
          cashierName: cashier.name,
          threshold: 50,
        },
        createdAt: yesterdayClose,
      },
      {
        actorId: waiter.id,
        approverId: manager.id,
        action: AuditAction.VOID_KOT,
        entityId: voidedKot.id,
        metadataJson: {
          kotNumber: voidedKot.kotNumber,
          tableNumber: "T-03",
          reason: "Guest changed order before kitchen started",
          voidedAmount: 340,
        },
        createdAt: yesterdayOpen,
      },
      {
        actorId: cashier.id,
        approverId: manager.id,
        action: AuditAction.APPLY_DISCOUNT,
        entityId: bill2.id,
        metadataJson: {
          billNumber: "BILL-1002",
          discountAmount: 60,
          reason: "Regular patron 5% courtesy discount",
        },
        createdAt: yesterdayOpen,
      },
      {
        actorId: cashier.id,
        approverId: manager.id,
        action: AuditAction.CASH_PAYOUT,
        entityId: payout.id,
        metadataJson: {
          amount: 180,
          reason: "Bought fresh milk & ice cubes for cafe bar",
          shiftId: varianceShift.id,
        },
        createdAt: yesterdayOpen,
      },
    ],
  });

  console.log("Seed completed successfully!");
  console.log("Demo Accounts (4-digit PINs):");
  console.log("  OWNER   -> username: owner   | PIN: 1111");
  console.log("  MANAGER -> username: manager | PIN: 2222");
  console.log("  CASHIER -> username: cashier | PIN: 3333");
  console.log("  WAITER  -> username: waiter  | PIN: 4444");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
