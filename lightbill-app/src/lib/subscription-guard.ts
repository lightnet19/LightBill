import prisma from '@/lib/prisma';
import { getPlanById } from '@/lib/plans';

// Fallback limits if subscription not found
const DEFAULT_LIMITS = {
  maxCustomers: 50,
  maxStaff: 3,
  maxRouters: 2,
};

/**
 * Get active subscription for a tenant, automatically checking/handling trial expiration.
 */
export async function getTenantSubscription(tenantId: string) {
  const sub = await prisma.subscription.findUnique({
    where: { tenantId }
  });

  if (!sub) return null;

  // Auto-check trial expiration on read
  if (sub.status === 'trial' && sub.trialEndsAt && new Date() > sub.trialEndsAt) {
    // Perform update in database asynchronously or dynamically reflect status
    const updatedSub = await prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'suspended' }
    });
    return updatedSub;
  }

  // Auto-check active subscription period expiration
  if (sub.status === 'active' && sub.currentPeriodEnd && new Date() > sub.currentPeriodEnd) {
    const updatedSub = await prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'suspended' }
    });
    return updatedSub;
  }

  return sub;
}

/**
 * Verify if tenant can add more customers.
 */
export async function verifyCustomerLimit(tenantId: string) {
  const sub = await getTenantSubscription(tenantId);
  const max = sub ? sub.maxCustomers : DEFAULT_LIMITS.maxCustomers;
  
  const count = await prisma.customer.count({
    where: { tenantId }
  });

  return {
    allowed: count < max,
    count,
    max
  };
}

/**
 * Verify if tenant can add more staff.
 */
export async function verifyStaffLimit(tenantId: string) {
  const sub = await getTenantSubscription(tenantId);
  const max = sub ? sub.maxStaff : DEFAULT_LIMITS.maxStaff;
  
  const count = await prisma.staff.count({
    where: { tenantId }
  });

  return {
    allowed: count < max,
    count,
    max
  };
}

/**
 * Verify if tenant can add more routers.
 */
export async function verifyRouterLimit(tenantId: string) {
  const sub = await getTenantSubscription(tenantId);
  const max = sub ? sub.maxRouters : DEFAULT_LIMITS.maxRouters;
  
  const count = await prisma.router.count({
    where: { tenantId }
  });

  return {
    allowed: count < max,
    count,
    max
  };
}

/**
 * General check to verify if the tenant subscription is active.
 * Used to block suspended tenants.
 */
export async function verifySubscriptionActive(tenantId: string) {
  const sub = await getTenantSubscription(tenantId);
  if (!sub) {
    return { active: true, status: 'none' }; // default active if no sub configuration exists
  }

  const active = sub.status === 'active' || sub.status === 'trial';
  
  return {
    active,
    status: sub.status,
    trialEndsAt: sub.trialEndsAt,
    currentPeriodEnd: sub.currentPeriodEnd
  };
}
