import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // Deploys run this on every start; leave a database that already has users alone.
  if (process.argv.includes('--if-empty') && (await prisma.user.count()) > 0) return;

  console.log('Seeding StationeryPro database with clearly labelled demo data...');

  // 1. Shop Settings
  await prisma.shopSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      shopName: 'StationeryPro Retail',
      tagline: 'Smart Stationery, Books & Office Supplies',
      address: 'Shop 12, Laxmi Road, Near City Library',
      city: 'Pune',
      state: 'Maharashtra',
      stateCode: '27',
      pincode: '411030',
      phone: '+91 98765 43210',
      email: 'billing@stationerypro.in',
      gstin: '27AABCS1429B1ZB',
      invoicePrefix: 'SP/2026-27',
      nextInvoiceSeq: 12,
      invoiceTerms:
        'Goods once sold will not be taken back without original invoice. Digital payments are valid only upon verified server confirmation.',
      currency: 'INR',
      defaultInterState: false,
      allowNegativeStock: false,
      paymentProvider: 'SANDBOX',
      paymentMode: 'SANDBOX',
      upiVpa: 'stationerypro@upi',
      upiMerchantName: 'StationeryPro Retail',
    },
  });

  // 2. Users (Owner + Cashier)
  const ownerHash = await bcrypt.hash(process.env.SEED_OWNER_PASSWORD || 'Owner@123', 10);
  const cashierHash = await bcrypt.hash(process.env.SEED_CASHIER_PASSWORD || 'Cashier@123', 10);

  const owner = await prisma.user.upsert({
    where: { email: 'owner@stationerypro.in' },
    update: {},
    create: {
      name: 'Rajesh Kulkarni',
      email: 'owner@stationerypro.in',
      phone: '+91 98765 43210',
      passwordHash: ownerHash,
      role: 'OWNER',
      permissions: JSON.stringify([
        'dashboard', 'pos', 'products', 'categories', 'inventory', 'transactions',
        'payments', 'customers', 'credit', 'suppliers', 'purchases', 'expenses',
        'reports', 'notifications', 'settings', 'users',
      ]),
    },
  });

  const cashier = await prisma.user.upsert({
    where: { email: 'cashier@stationerypro.in' },
    update: {},
    create: {
      name: 'Priya Deshmukh',
      email: 'cashier@stationerypro.in',
      phone: '+91 98220 11223',
      passwordHash: cashierHash,
      role: 'CASHIER',
      permissions: JSON.stringify([
        'dashboard', 'pos', 'products', 'categories', 'inventory',
        'transactions', 'payments', 'customers', 'notifications',
      ]),
    },
  });

  // 3. Categories (all 8 requested)
  const categoryData = [
    { name: 'Pens and pencils', description: 'Ball pens, gel pens, fountain pens, wooden & mechanical pencils', color: '#4f46e5' },
    { name: 'Notebooks and registers', description: 'Ruled, unruled, spiral notebooks, ledgers and registers', color: '#0891b2' },
    { name: 'Paper and files', description: 'A4 copier reams, folders, box files, sleeves and clipboards', color: '#059669' },
    { name: 'Art and craft materials', description: 'Paints, brushes, sketchbooks, crayons, glue and craft paper', color: '#d97706' },
    { name: 'Office supplies', description: 'Staplers, tape, scissors, calculators, sticky notes and pins', color: '#7c3aed' },
    { name: 'School accessories', description: 'Geometry boxes, pouches, water bottles, rulers and erasers', color: '#db2777' },
    { name: 'Printing and photocopy materials', description: 'Toner, ink bottles, thermal rolls and lamination pouches', color: '#2563eb' },
    { name: 'Other stationery items', description: 'Gift wraps, labels, stamps, diaries and miscellaneous items', color: '#64748b' },
  ];

  const categories: Record<string, string> = {};
  for (const cat of categoryData) {
    const saved = await prisma.category.upsert({
      where: { name: cat.name },
      update: {},
      create: cat,
    });
    categories[cat.name] = saved.id;
  }

  // 4. Suppliers
  const existingSuppliers = await prisma.supplier.count();
  let sup1: any, sup2: any, sup3: any;
  if (existingSuppliers === 0) {
    sup1 = await prisma.supplier.create({
      data: {
        name: 'Navneet Paper & Books Distributors',
        contactPerson: 'Suresh Mehta',
        phone: '+91 98230 55441',
        email: 'orders@navneetdist.example',
        address: 'Market Yard, Pune 411037',
        gstin: '27AAACN1234F1Z2',
        balancePaise: 450000, // ₹4,500 due
      },
    });
    sup2 = await prisma.supplier.create({
      data: {
        name: 'Reynolds & Cello Wholesale Hub',
        contactPerson: 'Anil Sharma',
        phone: '+91 98670 88219',
        email: 'sales@reynoldshub.example',
        address: 'Budhwar Peth, Pune 411002',
        gstin: '27AABCR9876K1Z9',
        balancePaise: 0,
      },
    });
    sup3 = await prisma.supplier.create({
      data: {
        name: 'Camlin Art & Office Depot',
        contactPerson: 'Meena Joshi',
        phone: '+91 99210 33445',
        email: 'depot@camlinart.example',
        address: 'Kothrud Industrial Estate, Pune 411038',
        gstin: '27AAACC5432D1Z4',
        balancePaise: 220000, // ₹2,200 due
      },
    });
  } else {
    const all = await prisma.supplier.findMany();
    sup1 = all[0];
    sup2 = all[1] || all[0];
    sup3 = all[2] || all[0];
  }

  // 5. Products (18 realistic Indian stationery items)
  const productsData = [
    { name: 'Cello Butterflow Ball Pen (Blue)', sku: 'PEN-CB-BLU', barcode: '8901234000011', hsnCode: '9608', brand: 'Cello', unit: 'pcs', purchasePricePaise: 650, sellingPricePaise: 1000, gstRate: 12, quantity: 180, minStockLevel: 40, cat: 'Pens and pencils', sup: sup2.id },
    { name: 'Reynolds Trimax Gel Pen (Black)', sku: 'PEN-RT-BLK', barcode: '8901234000028', hsnCode: '9608', brand: 'Reynolds', unit: 'pcs', purchasePricePaise: 3200, sellingPricePaise: 4500, gstRate: 12, quantity: 65, minStockLevel: 20, cat: 'Pens and pencils', sup: sup2.id },
    { name: 'Apsara Platinum Extra Dark Pencils (Pack of 10)', sku: 'PNC-AP-10', barcode: '8901234000035', hsnCode: '9609', brand: 'Apsara', unit: 'pack', purchasePricePaise: 3800, sellingPricePaise: 5500, gstRate: 12, quantity: 42, minStockLevel: 15, cat: 'Pens and pencils', sup: sup3.id },
    { name: 'Classmate Pulse Notebook 172 Pages (Unruled)', sku: 'NBK-CM-172U', barcode: '8901234000042', hsnCode: '4820', brand: 'Classmate', unit: 'pcs', purchasePricePaise: 4200, sellingPricePaise: 6000, gstRate: 12, quantity: 95, minStockLevel: 25, cat: 'Notebooks and registers', sup: sup1.id },
    { name: 'Navneet Youva Long Book 240 Pages (Ruled)', sku: 'NBK-NY-240R', barcode: '8901234000059', hsnCode: '4820', brand: 'Navneet', unit: 'pcs', purchasePricePaise: 5600, sellingPricePaise: 8000, gstRate: 12, quantity: 8, minStockLevel: 20, cat: 'Notebooks and registers', sup: sup1.id },
    { name: 'Hardcover Account Register 400 Pages', sku: 'REG-HC-400', barcode: '8901234000066', hsnCode: '4820', brand: 'Sundaram', unit: 'pcs', purchasePricePaise: 12500, sellingPricePaise: 18500, gstRate: 12, quantity: 24, minStockLevel: 10, cat: 'Notebooks and registers', sup: sup1.id },
    { name: 'JK Copier A4 Paper Ream (500 Sheets, 75 GSM)', sku: 'PAP-JK-A4', barcode: '8901234000073', hsnCode: '4802', brand: 'JK Copier', unit: 'ream', purchasePricePaise: 24500, sellingPricePaise: 32000, gstRate: 12, quantity: 6, minStockLevel: 12, cat: 'Paper and files', sup: sup1.id },
    { name: 'Solo Executive Lever Arch Box File', sku: 'FIL-SL-BOX', barcode: '8901234000080', hsnCode: '3926', brand: 'Solo', unit: 'pcs', purchasePricePaise: 9500, sellingPricePaise: 14500, gstRate: 18, quantity: 30, minStockLevel: 10, cat: 'Paper and files', sup: sup1.id },
    { name: 'Transparent Display Clear Folder (20 Pockets)', sku: 'FIL-TD-20', barcode: '8901234000097', hsnCode: '3926', brand: 'Solo', unit: 'pcs', purchasePricePaise: 6200, sellingPricePaise: 9500, gstRate: 18, quantity: 48, minStockLevel: 12, cat: 'Paper and files', sup: sup1.id },
    { name: 'Camlin Kokuyo Poster Colours (12 Shades)', sku: 'ART-CK-P12', barcode: '8901234000103', hsnCode: '3213', brand: 'Camlin', unit: 'box', purchasePricePaise: 13500, sellingPricePaise: 19500, gstRate: 12, quantity: 19, minStockLevel: 8, cat: 'Art and craft materials', sup: sup3.id },
    { name: 'Fevicol MR Craft Adhesive (100g)', sku: 'ART-FM-100', barcode: '8901234000110', hsnCode: '3506', brand: 'Pidilite', unit: 'bottle', purchasePricePaise: 3200, sellingPricePaise: 4800, gstRate: 18, quantity: 5, minStockLevel: 15, cat: 'Art and craft materials', sup: sup3.id },
    { name: 'Faber-Castell Wax Crayons (24 Shades)', sku: 'ART-FC-C24', barcode: '8901234000127', hsnCode: '9609', brand: 'Faber-Castell', unit: 'pack', purchasePricePaise: 6800, sellingPricePaise: 9900, gstRate: 12, quantity: 33, minStockLevel: 10, cat: 'Art and craft materials', sup: sup3.id },
    { name: 'Kangaro HD-10D Stapler with Free Pins', sku: 'OFF-KG-HD10', barcode: '8901234000134', hsnCode: '8472', brand: 'Kangaro', unit: 'pcs', purchasePricePaise: 7800, sellingPricePaise: 11500, gstRate: 18, quantity: 27, minStockLevel: 10, cat: 'Office supplies', sup: sup2.id },
    { name: 'Casio MJ-12D Desktop Calculator (12 Digit)', sku: 'OFF-CS-MJ12', barcode: '8901234000141', hsnCode: '8470', brand: 'Casio', unit: 'pcs', purchasePricePaise: 36000, sellingPricePaise: 49500, gstRate: 18, quantity: 4, minStockLevel: 6, cat: 'Office supplies', sup: sup2.id },
    { name: '3M Post-it Sticky Notes (3x3 Neon, 100 Sheets)', sku: 'OFF-3M-SN', barcode: '8901234000158', hsnCode: '4820', brand: '3M', unit: 'pad', purchasePricePaise: 3500, sellingPricePaise: 5500, gstRate: 12, quantity: 52, minStockLevel: 15, cat: 'Office supplies', sup: sup3.id },
    { name: 'Camlin Scholar Mathematical Geometry Box', sku: 'SCH-CS-GEO', barcode: '8901234000165', hsnCode: '9017', brand: 'Camlin', unit: 'box', purchasePricePaise: 8500, sellingPricePaise: 12500, gstRate: 12, quantity: 28, minStockLevel: 10, cat: 'School accessories', sup: sup3.id },
    { name: 'Epson 003 Ink Bottle (Black, 65ml)', sku: 'PRT-EP-003B', barcode: '8901234000172', hsnCode: '3215', brand: 'Epson', unit: 'bottle', purchasePricePaise: 24500, sellingPricePaise: 33000, gstRate: 18, quantity: 9, minStockLevel: 6, cat: 'Printing and photocopy materials', sup: sup2.id },
    { name: 'Spiral Binding Combs & Cover Kit (Pack of 10)', sku: 'OTH-SB-K10', barcode: '8901234000189', hsnCode: '3926', brand: 'Generic', unit: 'pack', purchasePricePaise: 9000, sellingPricePaise: 14000, gstRate: 18, quantity: 22, minStockLevel: 8, cat: 'Other stationery items', sup: sup1.id },
  ];

  const products: any[] = [];
  for (const p of productsData) {
    const saved = await prisma.product.upsert({
      where: { sku: p.sku },
      update: {},
      create: {
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        hsnCode: p.hsnCode,
        brand: p.brand,
        unit: p.unit,
        purchasePricePaise: p.purchasePricePaise,
        sellingPricePaise: p.sellingPricePaise,
        gstRate: p.gstRate,
        quantity: p.quantity,
        minStockLevel: p.minStockLevel,
        categoryId: categories[p.cat],
        supplierId: p.sup,
      },
    });
    products.push(saved);
  }

  // 6. Customers
  const cust1 = await prisma.customer.upsert({
    where: { phone: '9822112233' },
    update: {},
    create: {
      name: 'St. Xavier High School',
      phone: '9822112233',
      email: 'accounts@stxavier.example',
      address: 'Camp Area, Pune 411001',
      gstin: '27AAATS4521G1Z8',
      creditAuthorized: true,
      creditLimitPaise: 1500000, // ₹15,000
      creditBalancePaise: 0,
    },
  });

  const cust2 = await prisma.customer.upsert({
    where: { phone: '9850123456' },
    update: {},
    create: {
      name: 'Amit Patel (CA Office)',
      phone: '9850123456',
      email: 'amit@patelca.example',
      address: 'FC Road, Pune 411004',
      creditAuthorized: true,
      creditLimitPaise: 800000, // ₹8,000
      creditBalancePaise: 0,
    },
  });

  await prisma.customer.upsert({
    where: { phone: '9764098765' },
    update: {},
    create: {
      name: 'Neha Joshi',
      phone: '9764098765',
      email: 'neha.joshi@example.com',
      address: 'Kothrud, Pune 411038',
      creditAuthorized: false,
      creditLimitPaise: 0,
      creditBalancePaise: 0,
    },
  });

  // 7. Historical demo sales + payments + expenses (only if empty)
  const existingSales = await prisma.sale.count();
  if (existingSales === 0) {
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000);

    const demoSales = [
      { inv: 'SP/2026-27/0001', days: 6, method: 'CASH', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: null, items: [{ idx: 0, qty: 20 }, { idx: 3, qty: 5 }] },
      { inv: 'SP/2026-27/0002', days: 5, method: 'UPI', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: cust1.id, items: [{ idx: 6, qty: 4 }, { idx: 7, qty: 3 }] },
      { inv: 'SP/2026-27/0003', days: 4, method: 'CREDIT', status: 'COMPLETED', payStatus: 'PENDING', cust: cust1.id, items: [{ idx: 4, qty: 15 }, { idx: 15, qty: 6 }] },
      { inv: 'SP/2026-27/0004', days: 3, method: 'UPI', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: null, items: [{ idx: 9, qty: 2 }, { idx: 11, qty: 3 }, { idx: 1, qty: 4 }] },
      { inv: 'SP/2026-27/0005', days: 2, method: 'CASH', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: cust2.id, items: [{ idx: 13, qty: 1 }, { idx: 12, qty: 2 }, { idx: 14, qty: 5 }] },
      { inv: 'SP/2026-27/0006', days: 1, method: 'UPI', status: 'PENDING_PAYMENT', payStatus: 'PENDING', cust: null, items: [{ idx: 6, qty: 2 }, { idx: 16, qty: 1 }] },
      { inv: 'SP/2026-27/0007', days: 1, method: 'UPI', status: 'COMPLETED', payStatus: 'FAILED', cust: null, items: [{ idx: 10, qty: 3 }, { idx: 2, qty: 2 }] },
      { inv: 'SP/2026-27/0008', days: 0, method: 'CASH', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: null, items: [{ idx: 0, qty: 10 }, { idx: 3, qty: 3 }, { idx: 15, qty: 1 }] },
      { inv: 'SP/2026-27/0009', days: 0, method: 'UPI', status: 'COMPLETED', payStatus: 'SUCCESSFUL', cust: cust2.id, items: [{ idx: 5, qty: 2 }, { idx: 8, qty: 4 }] },
    ];

    for (const ds of demoSales) {
      let subtotal = 0;
      let taxTotal = 0;
      const itemCreates = ds.items.map((it) => {
        const prod = products[it.idx];
        const gross = prod.sellingPricePaise * it.qty;
        const tax = Math.round((gross * prod.gstRate) / 100);
        const cgst = Math.floor(tax / 2);
        const sgst = tax - cgst;
        subtotal += gross;
        taxTotal += tax;
        return {
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          hsnCode: prod.hsnCode,
          quantity: it.qty,
          unitPricePaise: prod.sellingPricePaise,
          purchasePricePaise: prod.purchasePricePaise,
          discountPaise: 0,
          taxablePaise: gross,
          gstRate: prod.gstRate,
          cgstPaise: cgst,
          sgstPaise: sgst,
          igstPaise: 0,
          taxPaise: tax,
          totalPaise: gross + tax,
        };
      });

      const exactTotal = subtotal + taxTotal;
      const roundedTotal = Math.round(exactTotal / 100) * 100;
      const roundOff = roundedTotal - exactTotal;
      const isCredit = ds.method === 'CREDIT';
      const isPaid = ds.payStatus === 'SUCCESSFUL';
      const cgstTotal = Math.floor(taxTotal / 2);
      const sgstTotal = taxTotal - cgstTotal;
      const createdAt = daysAgo(ds.days);

      const sale = await prisma.sale.create({
        data: {
          invoiceNumber: ds.inv,
          idempotencyKey: `seed-${ds.inv}`,
          customerId: ds.cust,
          cashierId: ds.days % 2 === 0 ? owner.id : cashier.id,
          status: ds.status,
          paymentStatus: ds.payStatus,
          paymentMethod: ds.method,
          subtotalPaise: subtotal,
          discountPaise: 0,
          taxablePaise: subtotal,
          cgstPaise: cgstTotal,
          sgstPaise: sgstTotal,
          igstPaise: 0,
          taxPaise: taxTotal,
          roundOffPaise: roundOff,
          totalPaise: roundedTotal,
          paidPaise: isPaid ? roundedTotal : 0,
          creditPaise: isCredit ? roundedTotal : 0,
          isInterState: false,
          placeOfSupply: 'Maharashtra (27)',
          notes: 'DEMO DATA',
          createdAt,
          items: { create: itemCreates },
        },
      });

      const payment = await prisma.payment.create({
        data: {
          saleId: sale.id,
          customerId: ds.cust,
          method: ds.method,
          provider: ds.method === 'CASH' ? 'MANUAL_CASH' : 'SANDBOX',
          mode: 'SANDBOX',
          status: isCredit ? 'PENDING' : ds.payStatus,
          expectedAmountPaise: roundedTotal,
          receivedAmountPaise: isPaid ? roundedTotal : 0,
          currency: 'INR',
          providerOrderId: ds.method === 'UPI' ? `order_sbx_${sale.id.slice(-8)}` : null,
          providerPaymentId: ds.method === 'UPI' && isPaid ? `pay_sbx_${sale.id.slice(-8)}` : null,
          idempotencyKey: `seed-pay-${ds.inv}`,
          verifiedAt: isPaid ? createdAt : null,
          verifiedBy: isPaid ? (ds.method === 'CASH' ? 'CASHIER_CONFIRM' : 'WEBHOOK') : null,
          failureReason: ds.payStatus === 'FAILED' ? 'UPI collect expired / declined by customer bank (SANDBOX)' : null,
          createdAt,
        },
      });

      if (ds.method === 'UPI' && ds.payStatus !== 'PENDING') {
        await prisma.paymentEvent.create({
          data: {
            paymentId: payment.id,
            eventId: `evt_seed_${sale.id.slice(-8)}`,
            provider: 'SANDBOX',
            eventType: isPaid ? 'payment.captured' : 'payment.failed',
            source: 'WEBHOOK',
            signature: 'seed_hmac_demo',
            signatureValid: true,
            amountPaise: roundedTotal,
            currency: 'INR',
            statusResult: ds.payStatus,
            rawPayload: JSON.stringify({ demo: true, status: ds.payStatus, amountPaise: roundedTotal }),
            processedAt: createdAt,
          },
        });
      }

      if (isCredit && ds.cust) {
        await prisma.customer.update({
          where: { id: ds.cust },
          data: { creditBalancePaise: { increment: roundedTotal } },
        });
        await prisma.creditTransaction.create({
          data: {
            customerId: ds.cust,
            saleId: sale.id,
            type: 'CREDIT_SALE',
            amountPaise: roundedTotal,
            balanceAfterPaise: roundedTotal,
            dueDate: new Date(now.getTime() + 10 * 86400000),
            notes: `Demo credit bill ${ds.inv}`,
            userId: owner.id,
            createdAt,
          },
        });
      }
    }

    // 8. Demo Expenses
    await prisma.expense.createMany({
      data: [
        { category: 'RENT', amountPaise: 1800000, date: daysAgo(15), description: 'Shop monthly rent (Demo)', paymentMethod: 'BANK_TRANSFER', createdById: owner.id },
        { category: 'ELECTRICITY', amountPaise: 245000, date: daysAgo(10), description: 'MSEDCL electricity bill (Demo)', paymentMethod: 'UPI', createdById: owner.id },
        { category: 'SALARIES', amountPaise: 1200000, date: daysAgo(5), description: 'Staff salary advance (Demo)', paymentMethod: 'BANK_TRANSFER', createdById: owner.id },
        { category: 'TRANSPORTATION', amountPaise: 65000, date: daysAgo(2), description: 'Auto delivery from Market Yard (Demo)', paymentMethod: 'CASH', createdById: owner.id },
        { category: 'PACKAGING', amountPaise: 42000, date: daysAgo(1), description: 'Carry bags and brown packing paper (Demo)', paymentMethod: 'CASH', createdById: owner.id },
      ],
    });

    // 9. Low-stock & payment notifications
    const lowStockProducts = products.filter((p) => p.quantity <= p.minStockLevel);
    for (const lp of lowStockProducts) {
      await prisma.notification.create({
        data: {
          type: 'LOW_STOCK',
          severity: 'WARNING',
          title: `Low stock: ${lp.name}`,
          message: `${lp.name} (${lp.sku}) has ${lp.quantity} unit(s) left (min: ${lp.minStockLevel}).`,
          entityType: 'PRODUCT',
          entityId: lp.id,
          dedupKey: `SEED_LOW_${lp.id}`,
        },
      });
    }
    await prisma.notification.create({
      data: {
        type: 'PAYMENT_FAILED',
        severity: 'ERROR',
        title: 'Payment failed for SP/2026-27/0007',
        message: 'Customer UPI payment failed (SANDBOX demo). Verify before handing over goods.',
        entityType: 'PAYMENT',
        dedupKey: 'SEED_PAY_FAIL_0007',
      },
    });
    await prisma.notification.create({
      data: {
        type: 'PAYMENT_PENDING',
        severity: 'INFO',
        title: 'Pending UPI verification: SP/2026-27/0006',
        message: 'Awaiting signed provider webhook confirmation before releasing order.',
        entityType: 'PAYMENT',
        dedupKey: 'SEED_PAY_PEND_0006',
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: owner.id,
        userName: owner.name,
        action: 'SEED_INITIALIZED',
        entityType: 'SYSTEM',
        details: JSON.stringify({ note: 'Initial clearly-labelled demo dataset loaded' }),
      },
    });
  }

  console.log('Seed completed successfully.');
  console.log('Demo Accounts:');
  console.log('  Owner  : owner@stationerypro.in');
  console.log('  Cashier: cashier@stationerypro.in');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
