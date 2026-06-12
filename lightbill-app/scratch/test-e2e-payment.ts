import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import fs from 'fs';
import path from 'path';

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db';
const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
const prisma = new PrismaClient({ adapter });

async function runE2ETest() {
  console.log('🧪 ========================================================');
  console.log('🧪 STARTING E2E MANUAL PAYMENT VERIFICATION & OCR UAT RUN');
  console.log('🧪 ========================================================\n');

  try {
    // 1. Fetch Tenant Context
    const tenant = await prisma.tenant.findUnique({
      where: { slug: 'light.bill-isp' }
    });
    if (!tenant) throw new Error('Tenant not found. Run seed script first.');
    console.log(`✅ [Step 1] Found Tenant: ${tenant.name} (${tenant.id})`);

    // 2. Fetch Isolated Customer
    const customer = await prisma.customer.findFirst({
      where: { id: 'cust-008', tenantId: tenant.id },
      include: { package: true }
    });
    if (!customer) throw new Error('Customer cust-008 not found.');
    console.log(`✅ [Step 2] Found Customer: ${customer.name} (Status: ${customer.status}, package: ${customer.package?.name})`);

    // 3. Find Unpaid Invoice
    const invoice = await prisma.invoice.findFirst({
      where: { customerId: customer.id, status: 'isolir' }
    });
    if (!invoice) {
      console.log('⚠️ Customer has no isolir invoice. Resetting invoice status for testing...');
      const firstInvoice = await prisma.invoice.findFirst({
        where: { customerId: customer.id }
      });
      if (!firstInvoice) throw new Error('No invoices found for customer cust-008.');
      
      await prisma.invoice.update({
        where: { id: firstInvoice.id },
        data: { status: 'isolir' }
      });
      await prisma.customer.update({
        where: { id: customer.id },
        data: { status: 'isolir' }
      });
      console.log('🔄 Re-aligned invoice and customer to status: isolir.');
    }

    const targetInvoice = await prisma.invoice.findFirst({
      where: { customerId: customer.id, status: 'isolir' }
    });
    if (!targetInvoice) throw new Error('Could not set up isolated invoice.');
    console.log(`✅ [Step 3] Target Invoice Found: ${targetInvoice.id} (Amount: Rp ${targetInvoice.amount.toLocaleString('id-ID')})`);

    // Cleanup existing pending verifications for clean test
    await prisma.manualPaymentVerification.deleteMany({
      where: { invoiceId: targetInvoice.id }
    });
    console.log('🧹 Cleaned up existing verification entries for target invoice.');

    // 4. Simulate Upload Receipt Endpoint Call
    console.log('\n📡 [Step 4] Simulating Client Upload Endpoint...');
    // Create base64 client token
    const clientToken = Buffer.from(`client_${customer.id}:${tenant.id}`).toString('base64');
    
    // Read a dummy file from public/Logo Light.Bill.png
    const sampleImagePath = path.join(process.cwd(), 'public', 'Logo Light.Bill.png');
    if (!fs.existsSync(sampleImagePath)) {
      throw new Error(`Sample image not found at ${sampleImagePath}`);
    }
    const sampleImageBuffer = fs.readFileSync(sampleImagePath);
    
    // We will call the Next.js API handler directly by importing its POST method
    // or simulate its core processing logic to verify the handler works.
    // Let's call the actual route handlers using fetch since the dev server is running!
    const clientUrl = 'http://localhost:3000/api/client/payment/verify';
    const formData = new FormData();
    formData.append('invoiceId', targetInvoice.id);
    // Convert buffer to file
    const fileBlob = new Blob([sampleImageBuffer], { type: 'image/png' });
    formData.append('file', fileBlob, 'payment_receipt.png');

    console.log(`Sending POST to ${clientUrl} with Authorization: Bearer ${clientToken}...`);
    const uploadRes = await fetch(clientUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${clientToken}`
      },
      body: formData
    });

    const uploadResult = await uploadRes.json();
    console.log('Upload API Response:', uploadResult);
    if (!uploadRes.ok || !uploadResult.success) {
      throw new Error(`Upload API failed: ${uploadResult.error || uploadRes.statusText}`);
    }
    console.log(`✅ Client Upload Successful. Detected nominal from OCR: Rp ${uploadResult.amount.toLocaleString('id-ID')}`);

    // Check Database State
    const verificationInDb = await prisma.manualPaymentVerification.findFirst({
      where: { invoiceId: targetInvoice.id, customerId: customer.id },
      include: { customer: true }
    });
    if (!verificationInDb) throw new Error('Verification record not created in DB.');
    console.log(`✅ Verification record created in DB. ID: ${verificationInDb.id}, Status: ${verificationInDb.status}, Amount: Rp ${verificationInDb.amount?.toLocaleString('id-ID')}`);

    // 5. Simulate Admin Approving Payment
    console.log('\n📡 [Step 5] Simulating Admin Approving Payment...');
    const adminUser = await prisma.staff.findFirst({
      where: { username: 'admin', tenantId: tenant.id }
    });
    if (!adminUser) throw new Error('Admin staff user not found.');
    
    const adminToken = Buffer.from(`${adminUser.id}:${tenant.id}`).toString('base64');
    const adminUrl = 'http://localhost:3000/api/finance/verifikasi';
    
    console.log(`Sending POST to ${adminUrl} with Authorization: Bearer ${adminToken}...`);
    const approveRes = await fetch(adminUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        verificationId: verificationInDb.id,
        action: 'approve',
        notes: 'UAT E2E Test Run: Payment proof valid and verified.'
      })
    });

    const approveResult = await approveRes.json();
    console.log('Admin API Response:', approveResult);
    if (!approveRes.ok || !approveResult.success) {
      throw new Error(`Admin API failed: ${approveResult.error || approveRes.statusText}`);
    }
    console.log(`✅ Admin Approval Successful. Router Reactivation Status: ${approveResult.mikrotik}`);

    // 6. Verify Database End-State
    console.log('\n🔍 [Step 6] Verifying Final Database State...');
    const updatedVerification = await prisma.manualPaymentVerification.findUnique({
      where: { id: verificationInDb.id }
    });
    const updatedInvoice = await prisma.invoice.findUnique({
      where: { id: targetInvoice.id }
    });
    const updatedCustomer = await prisma.customer.findUnique({
      where: { id: customer.id }
    });

    console.log(`- Updated Verification Status: ${updatedVerification?.status} (Expected: approved)`);
    console.log(`- Updated Invoice Status: ${updatedInvoice?.status} (Expected: lunas)`);
    console.log(`- Updated Customer Status: ${updatedCustomer?.status} (Expected: active)`);

    if (updatedVerification?.status === 'approved' && updatedInvoice?.status === 'lunas' && updatedCustomer?.status === 'active') {
      console.log('\n🎉 ========================================================');
      console.log('🎉 UAT RESULT: ALL TEST STEPS PASSED SUCCESSFULLY!');
      console.log('🎉 ========================================================');
    } else {
      throw new Error('Database states do not match expected values.');
    }

  } catch (err: any) {
    console.error('\n❌ UAT RUN FAILED WITH ERROR:', err.message || err);
    if (err.stack) console.error(err.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

runE2ETest();
