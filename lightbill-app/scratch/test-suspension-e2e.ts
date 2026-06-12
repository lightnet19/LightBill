import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`❌ Assertion Failed: ${message}`);
  }
  console.log(`✅ ${message}`);
}

async function runTests() {
  console.log('🧪 ========================================================');
  console.log('🧪 RUNNING TEMPORARY SUSPENSION & MULTI-TENANT E2E TESTS');
  console.log('🧪 ========================================================\n');

  let testCustomer: any = null;
  let invoiceA: any = null;
  let invoiceB: any = null;
  let originalGateway: string = 'none';
  let originalServerKey: string | null = null;
  let tenantIdToRestore: string | null = null;

  try {
    // 1. Setup Tenant and Auth Context
    const tenant = await prisma.tenant.findUnique({
      where: { slug: 'light.bill-isp' }
    });
    if (!tenant) throw new Error('Tenant not found. Run seed script first.');

    originalGateway = tenant.paymentGateway;
    originalServerKey = tenant.midtransServerKey;
    tenantIdToRestore = tenant.id;

    // Temporarily enable midtrans gateway for testing sequence validation
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        paymentGateway: 'midtrans',
        midtransServerKey: 'dummy-key-for-test'
      }
    });
    console.log(`🔧 Temporarily enabled midtrans gateway for testing.`);

    const admin = await prisma.staff.findFirst({
      where: { tenantId: tenant.id, username: 'admin' }
    });
    if (!admin) throw new Error('Admin user not found.');

    const adminToken = Buffer.from(`${admin.id}:${tenant.id}`).toString('base64');
    console.log(`🔑 Admin token generated successfully.`);

    // 2. Setup Test Customer and Invoices
    const currentPeriod = new Date().toISOString().slice(0, 7);
    const lastMonthDate = new Date();
    lastMonthDate.setMonth(lastMonthDate.getMonth() - 1);
    const prevPeriod = lastMonthDate.toISOString().slice(0, 7);

    console.log(`📅 Current Period: ${currentPeriod}, Prev Period: ${prevPeriod}`);

    // Create a new package if needed, or get one
    const pppoePackage = await prisma.package.findFirst({
      where: { tenantId: tenant.id, type: 'pppoe' }
    });
    if (!pppoePackage) throw new Error('PPPoE package not found.');

    const router = await prisma.router.findFirst({
      where: { tenantId: tenant.id }
    });
    if (!router) throw new Error('Router not found.');

    // Clean up any existing test records from previous failed runs
    await prisma.invoice.deleteMany({
      where: { customerId: 'cust-suspend-test' }
    });
    await prisma.customer.deleteMany({
      where: { id: 'cust-suspend-test' }
    });

    // Create test customer
    testCustomer = await prisma.customer.create({
      data: {
        id: 'cust-suspend-test',
        tenantId: tenant.id,
        routerId: router.id,
        packageId: pppoePackage.id,
        name: 'Test Customer Suspend',
        phone: '08999999999',
        address: 'Jl. Testing No. 123',
        pppoeUser: 'pppoe-suspend-test',
        pppoePass: 'secret123',
        status: 'active',
        paymentType: 'pascabayar'
      }
    });
    console.log(`👤 Created Test Customer: ${testCustomer.name} (${testCustomer.id})`);

    // Create Invoice A (Previous Period, unpaid)
    invoiceA = await prisma.invoice.create({
      data: {
        tenantId: tenant.id,
        customerId: testCustomer.id,
        period: prevPeriod,
        amount: 100000,
        totalAmount: 100000,
        status: 'terbit',
        dueDate: new Date()
      }
    });
    console.log(`📄 Created Invoice A (Previous month, unpaid): ${invoiceA.id}`);

    // Create Invoice B (Current Period, unpaid)
    invoiceB = await prisma.invoice.create({
      data: {
        tenantId: tenant.id,
        customerId: testCustomer.id,
        period: currentPeriod,
        amount: 100000,
        totalAmount: 100000,
        status: 'terbit',
        dueDate: new Date()
      }
    });
    console.log(`📄 Created Invoice B (Current month, unpaid): ${invoiceB.id}`);

    // -------------------------------------------------------------------------
    // TEST 1: Multi-tenant & Invalid Lookup Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- Test Case 1: Multi-Tenant & Invalid Lookup ---');
    
    // Non-existent tenant
    const resTenant404 = await fetch('http://localhost:3000/api/public/non-existent/invoices?customerId=cust-suspend-test');
    const dataTenant404 = await resTenant404.json();
    assert(resTenant404.status === 404, 'Lookup with invalid tenant slug returns 404');
    assert(dataTenant404.error.includes('tidak ditemukan'), 'Error message indicates tenant not found');

    // Wrong tenant for customer
    // Seed says only 'light.bill-isp' exists, but let's test lookup with non-existent customer on valid tenant
    const resCust404 = await fetch('http://localhost:3000/api/public/light.bill-isp/invoices?customerId=cust-nonexistent');
    const dataCust404 = await resCust404.json();
    assert(resCust404.status === 404, 'Lookup with non-existent customer ID returns 404');
    assert(dataCust404.error.includes('tidak ditemukan'), 'Error message indicates customer not found');

    // -------------------------------------------------------------------------
    // TEST 2: Invoice Priority locking & Sequential checkout validation
    // -------------------------------------------------------------------------
    console.log('\n--- Test Case 2: Invoice Payability & Locking ---');

    const resInvoices = await fetch(`http://localhost:3000/api/public/light.bill-isp/invoices?customerId=${testCustomer.id}`);
    const dataInvoices = await resInvoices.json();
    assert(resInvoices.ok, 'Fetched invoices successfully');

    const invAFromApi = dataInvoices.invoices.find((i: any) => i.id === invoiceA.id);
    const invBFromApi = dataInvoices.invoices.find((i: any) => i.id === invoiceB.id);

    assert(invAFromApi.isPayable === true, 'Oldest invoice (Invoice A) is payable');
    assert(invBFromApi.isPayable === false, 'Newer invoice (Invoice B) is locked');
    assert(invBFromApi.lockedReason.includes('terlebih dahulu'), 'Locked reason points to unpaid previous invoice');

    // Try checking out Invoice B alone (should fail sequence validation)
    console.log('Attempting checkout with locked Invoice B...');
    const resCheckoutFail = await fetch('http://localhost:3000/api/public/light.bill-isp/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: testCustomer.id,
        invoiceIds: [invoiceB.id]
      })
    });
    const dataCheckoutFail = await resCheckoutFail.json();
    console.log('Checkout failed response:', dataCheckoutFail);
    assert(resCheckoutFail.status === 400, 'Checkout of locked invoice returns 400');
    assert(dataCheckoutFail.error.includes('Urutan pembayaran tidak valid'), 'Checkout fails with sequential payment error');

    // -------------------------------------------------------------------------
    // TEST 3: Temporary Suspension (Berhenti Sementara) Action & Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- Test Case 3: Temporary Suspension Action ---');

    console.log('Sending suspend_temporary action...');
    const resSuspend = await fetch('http://localhost:3000/api/customers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        action: 'suspend_temporary',
        customerId: testCustomer.id,
        reason: 'UAT Temporary Suspend Test'
      })
    });
    const dataSuspend = await resSuspend.json();
    assert(resSuspend.ok, 'Suspend request returned success');
    assert(dataSuspend.customer.status === 'isolir', 'Customer status is now isolir');
    assert(dataSuspend.customer.suspendType === 'sementara', 'Customer suspendType is sementara');

    // Check that current period invoice (Invoice B) was isolated (exempted from payment)
    const updatedInvoiceB = await prisma.invoice.findUnique({
      where: { id: invoiceB.id }
    });
    assert(updatedInvoiceB?.status === 'isolir', 'Current period invoice (Invoice B) is isolated (status: isolir)');

    // Check payability now that current invoice is 'isolir' (which means it should be skipped in payability checks)
    const resInvoicesAfterSuspend = await fetch(`http://localhost:3000/api/public/light.bill-isp/invoices?customerId=${testCustomer.id}`);
    const dataInvoicesAfterSuspend = await resInvoicesAfterSuspend.json();

    const invAAfter = dataInvoicesAfterSuspend.invoices.find((i: any) => i.id === invoiceA.id);
    const invBAfter = dataInvoicesAfterSuspend.invoices.find((i: any) => i.id === invoiceB.id);

    assert(invAAfter.isPayable === true, 'Previous month invoice (Invoice A) remains payable');
    assert(invBAfter.status === 'isolir', 'Invoice B status is isolir');
    assert(invBAfter.isPayable === false, 'Isolated invoice B is not payable');

    // -------------------------------------------------------------------------
    // TEST 4: Reactivation (Aktifkan Kembali) Action
    // -------------------------------------------------------------------------
    console.log('\n--- Test Case 4: Reactivate From Suspension ---');

    console.log('Sending reactivate_from_suspend action...');
    const resReactivate = await fetch('http://localhost:3000/api/customers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        action: 'reactivate_from_suspend',
        customerId: testCustomer.id
      })
    });
    const dataReactivate = await resReactivate.json();
    assert(resReactivate.ok, 'Reactivate request returned success');
    assert(dataReactivate.customer.status === 'active', 'Customer status reverted to active');
    assert(dataReactivate.customer.suspendType === null, 'Customer suspendType is cleared (null)');

    console.log('\n🎉 ========================================================');
    console.log('🎉 ALL INTEGRATION AND E2E TEST SCENARIOS PASSED!');
    console.log('🎉 ========================================================');

  } catch (err: any) {
    console.error('\n❌ TEST RUN FAILED WITH ERROR:', err.message || err);
    if (err.stack) console.error(err.stack);
    process.exit(1);
  } finally {
    // 5. Cleanup
    console.log('\n🧹 Cleaning up test data...');
    if (invoiceA) {
      await prisma.invoice.delete({ where: { id: invoiceA.id } }).catch(() => {});
    }
    if (invoiceB) {
      await prisma.invoice.delete({ where: { id: invoiceB.id } }).catch(() => {});
    }
    if (testCustomer) {
      await prisma.customer.delete({ where: { id: testCustomer.id } }).catch(() => {});
    }
    if (tenantIdToRestore) {
      await prisma.tenant.update({
        where: { id: tenantIdToRestore },
        data: {
          paymentGateway: originalGateway,
          midtransServerKey: originalServerKey
        }
      }).catch(() => {});
      console.log('🔧 Restored original tenant gateway settings.');
    }
    await prisma.$disconnect();
    console.log('👋 Cleanup done.');
  }
}

runTests();
