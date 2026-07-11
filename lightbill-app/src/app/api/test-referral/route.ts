import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { processReferral, unlockReferralRewards, applyAccumulatedReferralDiscounts } from '@/lib/referral-service';

export async function GET(req: NextRequest) {
  try {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Forbidden in production' }, { status: 403 });
    }

    const logs: string[] = [];
    const addLog = (msg: string) => {
      console.log(msg);
      logs.push(msg);
    };

    addLog('--- START TEST REFERRAL FLOW ---');

    const testTenantSlug = 'test-isp-referral';
    
    // Helper to clean up database records associated with the test tenant slug
    const cleanUpTenant = async (slug: string) => {
      const oldTenant = await prisma.tenant.findUnique({ where: { slug } });
      if (oldTenant) {
        await prisma.referralReward.deleteMany({ where: { tenantId: oldTenant.id } });
        await prisma.invoice.deleteMany({ where: { tenantId: oldTenant.id } });
        await prisma.customer.deleteMany({ where: { tenantId: oldTenant.id } });
        await prisma.router.deleteMany({ where: { tenantId: oldTenant.id } });
        await prisma.package.deleteMany({ where: { tenantId: oldTenant.id } });
        await prisma.tenant.delete({ where: { id: oldTenant.id } });
      }
    };

    // 1. Clean up existing test data
    await cleanUpTenant(testTenantSlug);

    // 2. Create Tenant with referral settings
    addLog('Creating Tenant...');
    const tenant = await prisma.tenant.create({
      data: {
        name: 'Test ISP Referral',
        slug: testTenantSlug,
        phone: '081234567890',
        referralEnabled: true,
        referralRewardType: 'flat',
        referralRewardValue: 15000, // Referrer gets flat Rp 15.000 discount
        referralRefereeRewardEnabled: true,
        referralRefereeRewardType: 'percentage',
        referralRefereeRewardValue: 10 // Referee gets 10% discount on first invoice
      }
    });

    // 3. Create a Package
    addLog('Creating Package...');
    const pkg = await prisma.package.create({
      data: {
        tenantId: tenant.id,
        name: 'Paket Fast 20Mbps',
        price: 150000,
        speed: '20 Mbps',
        profileName: 'default'
      }
    });

    // 4. Create a Router
    addLog('Creating Router...');
    const router = await prisma.router.create({
      data: {
        tenantId: tenant.id,
        name: 'MikroTik Core Test',
        host: '127.0.0.1',
        username: 'admin',
        password: 'password',
        connectionMode: 'simulation'
      }
    });

    // 5. Create Referrer Customer
    addLog('Creating Referrer Customer...');
    const referrer = await prisma.customer.create({
      data: {
        tenantId: tenant.id,
        routerId: router.id,
        packageId: pkg.id,
        name: 'Referrer Ahmad',
        phone: '081111111111',
        address: 'Jalan Ahmad Yani No. 10',
        status: 'active',
        paymentType: 'pascabayar',
        billingMode: 'FIXED_DATE',
        billingDayFixed: 1
      }
    });

    addLog(`Referrer referralCode generated: ${referrer.referralCode}`);

    // 6. Create Referee Customer (simulating registration with referralCode)
    addLog('Creating Referee Customer...');
    const referee = await prisma.customer.create({
      data: {
        tenantId: tenant.id,
        routerId: router.id,
        packageId: pkg.id,
        name: 'Referee Budi',
        phone: '082222222222',
        address: 'Jalan Budi Utomo No. 20',
        status: 'active',
        paymentType: 'pascabayar',
        billingMode: 'FIXED_DATE',
        billingDayFixed: 1
      }
    });

    // 7. Process Referral Link
    addLog('Processing referral relation...');
    const refResult = await prisma.$transaction(async (tx: any) => {
      return await processReferral(tx, referee.id, referrer.referralCode);
    });

    addLog(`Referral Process Result: ${JSON.stringify(refResult)}`);
    if (refResult?.refereeDiscountAmount !== 15000) {
      throw new Error(`Expected referee discount Rp 15.000, got ${refResult?.refereeDiscountAmount}`);
    }

    // Check rewards in DB
    const rewards = await prisma.referralReward.findMany({
      where: { tenantId: tenant.id }
    });
    addLog(`Found ${rewards.length} rewards in database:`);
    for (const r of rewards) {
      addLog(`- Beneficiary: ${r.beneficiaryId === referrer.id ? 'Referrer' : 'Referee'}, Amount: Rp ${r.amount}, Status: ${r.status}`);
    }

    const referrerReward = rewards.find((r: any) => r.beneficiaryId === referrer.id);
    const refereeReward = rewards.find((r: any) => r.beneficiaryId === referee.id);

    if (!referrerReward || referrerReward.status !== 'PENDING' || referrerReward.amount !== 15000) {
      throw new Error('Invalid Referrer reward configuration in database');
    }
    if (!refereeReward || refereeReward.status !== 'REWARDED' || refereeReward.amount !== 15000) {
      throw new Error('Invalid Referee reward configuration in database');
    }

    // 8. Generate Referee first invoice and apply Referee Reward
    addLog('Generating Referee first invoice...');
    const currentPeriod = '2026-06';
    
    const refereeInvoice = await prisma.$transaction(async (tx: any) => {
      const inv = await tx.invoice.create({
        data: {
          tenantId: tenant.id,
          customerId: referee.id,
          period: currentPeriod,
          amount: pkg.price,
          baseAmount: pkg.price,
          totalAmount: pkg.price,
          discountAmount: 0,
          status: 'terbit',
          dueDate: new Date()
        }
      });

      const { discountAmount, finalAmount } = await applyAccumulatedReferralDiscounts(
        tx,
        referee.id,
        tenant.id,
        inv.id,
        pkg.price
      );

      addLog(`Referee Invoice Discount: Rp ${discountAmount}, Final Amount: Rp ${finalAmount}`);
      if (discountAmount !== 15000 || finalAmount !== 135000) {
        throw new Error(`Expected discount Rp 15.000 and final Rp 135.000, got ${discountAmount} / ${finalAmount}`);
      }

      return await tx.invoice.update({
        where: { id: inv.id },
        data: {
          totalAmount: finalAmount,
          discountAmount: discountAmount
        }
      });
    });

    const updatedRefereeReward = await prisma.referralReward.findFirst({
      where: { beneficiaryId: referee.id }
    });
    addLog(`Referee Reward updated status: ${updatedRefereeReward?.status}, linked invoice: ${updatedRefereeReward?.invoiceId}`);
    if (updatedRefereeReward?.status !== 'REDEEMED' || updatedRefereeReward?.invoiceId !== refereeInvoice.id) {
      throw new Error('Referee reward was not correctly marked as REDEEMED');
    }

    // 9. Simulate Referee paying first invoice, unlocking Referrer reward
    addLog('Simulating payment of Referee invoice...');
    await prisma.invoice.update({
      where: { id: refereeInvoice.id },
      data: { status: 'lunas' }
    });

    await unlockReferralRewards(refereeInvoice.id);

    const updatedReferrerReward = await prisma.referralReward.findFirst({
      where: { beneficiaryId: referrer.id }
    });
    addLog(`Referrer Reward updated status: ${updatedReferrerReward?.status}`);
    if (updatedReferrerReward?.status !== 'REWARDED') {
      throw new Error('Referrer reward was not correctly unlocked to REWARDED status after referee payment');
    }

    // 10. Simulate monthly invoice generation for Referrer, applying accumulated rewards
    addLog('Simulating monthly invoice generation for Referrer...');
    const referrerInvoice = await prisma.$transaction(async (tx: any) => {
      const inv = await tx.invoice.create({
        data: {
          tenantId: tenant.id,
          customerId: referrer.id,
          period: '2026-07',
          amount: pkg.price,
          baseAmount: pkg.price,
          totalAmount: pkg.price,
          discountAmount: 0,
          status: 'terbit',
          dueDate: new Date()
        }
      });

      const { discountAmount, finalAmount } = await applyAccumulatedReferralDiscounts(
        tx,
        referrer.id,
        tenant.id,
        inv.id,
        pkg.price
      );

      addLog(`Referrer Invoice Discount: Rp ${discountAmount}, Final Amount: Rp ${finalAmount}`);
      if (discountAmount !== 15000 || finalAmount !== 135000) {
        throw new Error(`Expected referrer discount Rp 15.000 and final Rp 135.000, got ${discountAmount} / ${finalAmount}`);
      }

      return await tx.invoice.update({
        where: { id: inv.id },
        data: {
          totalAmount: finalAmount,
          discountAmount: discountAmount
        }
      });
    });

    const finalReferrerReward = await prisma.referralReward.findFirst({
      where: { beneficiaryId: referrer.id }
    });
    addLog(`Referrer Reward final status: ${finalReferrerReward?.status}, linked invoice: ${finalReferrerReward?.invoiceId}`);
    if (finalReferrerReward?.status !== 'REDEEMED' || finalReferrerReward?.invoiceId !== referrerInvoice.id) {
      throw new Error('Referrer reward was not correctly marked as REDEEMED');
    }

    addLog('--- TEST REFERRAL FLOW SUCCESSFUL! ---');

    // Clean up
    await cleanUpTenant(testTenantSlug);

    return NextResponse.json({ success: true, logs });
  } catch (err: any) {
    console.error('Test failed:', err);
    return NextResponse.json({ success: false, error: err.message, stack: err.stack }, { status: 500 });
  }
}
