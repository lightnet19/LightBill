import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthClient, unauthorizedClient } from '@/lib/auth-client';
import { generateReferralCode } from '@/lib/referral-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const client = await getAuthClient(req);
  if (!client) return unauthorizedClient();

  try {
    // 1. Get customer and tenant details
    let customer = await prisma.customer.findUnique({
      where: { id: client.id },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            referralEnabled: true,
            referralRewardType: true,
            referralRewardValue: true,
            referralRefereeRewardEnabled: true,
            referralRefereeRewardType: true,
            referralRefereeRewardValue: true,
          }
        }
      }
    });

    if (!customer) {
      return NextResponse.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    // 2. Generate referral code if missing
    if (!customer.referralCode && customer.tenant?.referralEnabled) {
      const code = await generateReferralCode(customer.name);
      customer = await prisma.customer.update({
        where: { id: customer.id },
        data: { referralCode: code },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
              slug: true,
              referralEnabled: true,
              referralRewardType: true,
              referralRewardValue: true,
              referralRefereeRewardEnabled: true,
              referralRefereeRewardType: true,
              referralRefereeRewardValue: true,
            }
          }
        }
      });
    }

    // 3. Fetch rewards
    const rewards = await prisma.referralReward.findMany({
      where: {
        tenantId: customer.tenantId,
        OR: [
          { beneficiaryId: customer.id },
          { referrerId: customer.id }
        ]
      },
      include: {
        referrer: {
          select: {
            id: true,
            name: true, // no phone: the other party's number is not this customer's to see
          }
        },
        referee: {
          select: {
            id: true,
            name: true, // no phone: the other party's number is not this customer's to see
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // 4. Calculate stats (only rewards where user is the beneficiary)
    const beneficiaryRewards = rewards.filter((r: { beneficiaryId: string }) => r.beneficiaryId === customer!.id);
    const pendingAmount = beneficiaryRewards
      .filter((r: { status: string }) => r.status === 'PENDING')
      .reduce((sum: number, r: { amount: number }) => sum + r.amount, 0);
    const activeAmount = beneficiaryRewards
      .filter((r: { status: string }) => r.status === 'REWARDED')
      .reduce((sum: number, r: { amount: number }) => sum + r.amount, 0);
    const redeemedAmount = beneficiaryRewards
      .filter((r: { status: string }) => r.status === 'REDEEMED')
      .reduce((sum: number, r: { amount: number }) => sum + r.amount, 0);

    // One friend can have several rewards: both sides' bonus, and the rest of a partly used one.
    const totalReferralsCount = new Set(rewards.filter((r) => r.referrerId === customer!.id).map((r) => r.refereeId)).size;

    return NextResponse.json({
      success: true,
      referralCode: customer.referralCode,
      tenantSlug: customer.tenant?.slug || customer.tenant?.id || 'default',
      tenantSettings: {
        referralEnabled: customer.tenant?.referralEnabled || false,
        referralRewardType: customer.tenant?.referralRewardType || 'flat',
        referralRewardValue: customer.tenant?.referralRewardValue || 0,
        referralRefereeRewardEnabled: customer.tenant?.referralRefereeRewardEnabled || false,
        referralRefereeRewardType: customer.tenant?.referralRefereeRewardType || 'flat',
        referralRefereeRewardValue: customer.tenant?.referralRefereeRewardValue || 0,
      },
      stats: {
        pendingAmount,
        activeAmount,
        redeemedAmount,
        totalReferralsCount
      },
      rewards
    });

  } catch (err) {
    console.error('[Client Referral API Error]', err);
    return NextResponse.json({ error: 'Gagal memuat data referral.' }, { status: 500 });
  }
}
