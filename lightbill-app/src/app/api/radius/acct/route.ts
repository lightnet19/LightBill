import { tenantZone } from '@/lib/tenant-zone';
import type { Prisma, Router } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRouterClient } from "@/lib/mikrotik";
import { toMikrotikRate } from "@/lib/rate-limit-format";
import { bookRadiusUsage, monthlyUsage } from "@/lib/radius-usage";
import { periodOf, zonedParts } from "@/lib/time";
import { radiusAttr, verifyRadiusRequest } from "@/lib/radius-guard";
import { errorMessage } from '@/lib/errors';

/** Accounting octet counters must be non-negative integers. */
function counter(value: string | undefined): bigint | null {
  if (value === undefined || value === "") return BigInt(0);
  return /^\d{1,20}$/.test(value) ? BigInt(value) : null;
}

/** Bytes since the last report; a lower count means that the counter restarted. */
const since = (now: bigint, before: bigint) => (now >= before ? now - before : now);

/**
 * Give the running session another speed. RouterOS does not let the dynamic
 * queue of a PPPoE session be changed; then the session is dropped, and the
 * next login gets the speed that applies. False when the router did neither.
 */
async function applySpeed(router: Router, username: string, speed: string): Promise<boolean> {
  try {
    const client = getRouterClient(router);
    if (await client.changeSimpleQueueSpeed(username, toMikrotikRate(speed) ?? speed)) return true;
    const pppoe = await client.removePPPoEActiveConnection(username);
    const hotspot = await client.removeHotspotActiveConnection(username);
    return pppoe || hotspot;
  } catch (err) {
    console.error(`[RADIUS FUP] Router did not change the speed of ${username}:`, errorMessage(err) || err);
    return false;
  }
}

/** Close sessions whose Stop never came; they ended at their last report. */
async function closeStale(where: Prisma.RadiusSessionWhereInput) {
  for (const s of await prisma.radiusSession.findMany({ where: { ...where, status: "active" }, select: { id: true, updatedAt: true } })) {
    await prisma.radiusSession.updateMany({ where: { id: s.id, status: "active" }, data: { status: "closed", stopTime: s.updatedAt } });
  }
}

// Handler for FreeRADIUS Accounting-Request
export async function POST(req: NextRequest) {
  const denied = verifyRadiusRequest(req);
  if (denied) return denied;

  try {
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

    const username = radiusAttr(body, "User-Name", "username");
    const sessionId = radiusAttr(body, "Acct-Session-Id", "sessionId");
    const acctStatusType = radiusAttr(body, "Acct-Status-Type", "statusType"); // "Start", "Interim-Update", "Stop"
    const framedIp = radiusAttr(body, "Framed-IP-Address", "framedIp");
    const macAddress = radiusAttr(body, "Calling-Station-Id", "macAddress");
    const nasIpAddress = radiusAttr(body, "NAS-IP-Address", "nasIpAddress");
    // Octet counters are 32 bits: every 4 GB they restart and the matching
    // Gigawords attribute counts the restarts.
    const total = (octets: bigint | null, gigawords: bigint | null) =>
      octets === null || gigawords === null ? null : octets + (gigawords << BigInt(32));
    const bIn = total(counter(radiusAttr(body, "Acct-Input-Octets", "bytesIn")), counter(radiusAttr(body, "Acct-Input-Gigawords", "gigawordsIn")));
    const bOut = total(counter(radiusAttr(body, "Acct-Output-Octets", "bytesOut")), counter(radiusAttr(body, "Acct-Output-Gigawords", "gigawordsOut")));
    if (bIn === null || bOut === null) {
      return NextResponse.json({ message: "Invalid octet counters" }, { status: 400 });
    }

    // The router restarted: every session on it is over, and no Stop will come.
    if (acctStatusType === "Accounting-On" || acctStatusType === "Accounting-Off") {
      const restarted = nasIpAddress ? await prisma.router.findFirst({ where: { nasIpAddress, authMode: "radius" } }) : null;
      if (!restarted) return NextResponse.json({ message: "Unknown NAS-IP-Address" }, { status: 403 });
      await closeStale({ routerId: restarted.id });
      return NextResponse.json({ message: "Accounting recorded" }, { status: 200 });
    }

    if (!sessionId || !username) {
      return NextResponse.json(
        { message: "Missing sessionId or username" },
        { status: 400 }
      );
    }

    // 1. Validate NAS-IP-Address (Router) & Find Customer
    let router = null;
    if (nasIpAddress) {
      router = await prisma.router.findFirst({
        where: { nasIpAddress: nasIpAddress, authMode: "radius" },
      });
    }

    if (!router) {
      return NextResponse.json({ message: "Unknown NAS-IP-Address" }, { status: 403 });
    }

    // 2. Find Customer (Scoped by tenantId)
    const customer = await prisma.customer.findFirst({
      where: {
        tenantId: router.tenantId, // DYNAMIC MULTI-TENANT SCOPING
        OR: [{ pppoeUser: username }],
      },
      include: {
        package: true,
      },
    });

    if (!customer) {
      return NextResponse.json(
        { message: "Customer not found in tenant" },
        { status: 404 } 
      );
    }

    let existing = await prisma.radiusSession.findUnique({ where: { sessionId } });
    // A Start that the router sends again (Acct-Delay-Time says how late) can
    // arrive after the first reports, or after the Stop. It is not a new session.
    const delay = Number(radiusAttr(body, "Acct-Delay-Time", "delayTime")) || 0;
    if (existing && acctStatusType === "Start" && delay > 0 && existing.routerId === router.id && existing.customerId === customer.id
      && Date.now() - delay * 1000 <= existing.startTime.getTime() + 5000) {
      return NextResponse.json({ message: "Accounting recorded" }, { status: 200 });
    }
    // RouterOS numbers sessions per router and starts over after a reboot, so
    // a new session can carry the id of one that ended, or of one on another
    // router. The old record keeps its usage under an archived id. One that
    // is still open but has traffic ended without a Stop (a repeated Start has none).
    if (existing && acctStatusType === "Start"
      && (existing.status === "closed" || existing.routerId !== router.id || existing.bytesIn + existing.bytesOut > BigInt(0))) {
      await prisma.radiusSession.update({
        where: { id: existing.id },
        data: {
          sessionId: `${existing.sessionId}#${existing.id}`,
          status: "closed",
          stopTime: existing.stopTime ?? existing.updatedAt,
        },
      });
      existing = null;
    }
    // An existing session may only be updated for the customer it belongs to.
    if (existing && existing.customerId !== customer.id) {
      return NextResponse.json({ message: "Session belongs to another customer" }, { status: 409 });
    }

    const pkg = customer.package;
    const fup = pkg?.fupLimit && pkg.fupRateLimit
      ? { limit: BigInt(pkg.fupLimit) * BigInt(1024 * 1024 * 1024), rate: pkg.fupRateLimit }
      : null;

    // 3. Handle Accounting Status Types
    if (acctStatusType === "Start" || acctStatusType === "Interim-Update") {
      if (acctStatusType === "Start" && macAddress) {
        await closeStale({ customerId: customer.id, macAddress, sessionId: { not: sessionId } });
      }

      if (!existing) {
        // Also for an Interim-Update whose Start was lost. Already over the
        // limit: the login gave this session the reduced speed.
        const throttled = fup !== null && (await monthlyUsage(customer.id)).total >= fup.limit;
        existing = await prisma.radiusSession.upsert({
          where: { sessionId },
          update: {},
          create: {
            sessionId,
            tenantId: customer.tenantId,
            customerId: customer.id,
            routerId: router.id,
            framedIp: framedIp || null,
            macAddress: macAddress || null,
            status: "active",
            startTime: new Date(),
            isFupEnforced: throttled,
          },
        });
      }
      const tz = await tenantZone(customer.tenantId);
      const newMonth = periodOf(zonedParts(existing.updatedAt, tz)) !== periodOf(zonedParts(new Date(), tz));
      await prisma.radiusSession.update({
        where: { id: existing.id },
        data: { bytesIn: bIn, bytesOut: bOut, ...(framedIp ? { framedIp } : {}), updatedAt: new Date() },
      });
      await bookRadiusUsage(customer, since(bIn, existing.bytesIn), since(bOut, existing.bytesOut));

      // The limit is per month, over all sessions, like the check at login.
      const over = fup !== null && (await monthlyUsage(customer.id)).total >= fup.limit;
      if (existing.isFupEnforced && newMonth && !over) {
        // A new month: back to the normal speed. Someone isolated keeps the
        // isolation speed; their next login decides.
        const restored = customer.status !== "active" || !pkg?.speed || (await applySpeed(router, username, pkg.speed));
        await prisma.radiusSession.update({
          where: { id: existing.id },
          // Not restored: still last month's, so that the next report tries again.
          data: restored ? { isFupEnforced: false } : { updatedAt: existing.updatedAt },
        });
      } else if (fup && over && !existing.isFupEnforced && customer.status === "active") {
        console.log(`[RADIUS FUP] Customer ${customer.id} exceeded ${pkg.fupLimit} GB. Applying ${fup.rate}.`);
        if (await applySpeed(router, username, fup.rate)) {
          await prisma.radiusSession.update({ where: { id: existing.id }, data: { isFupEnforced: true } });
        }
      }
    } else if (acctStatusType === "Stop" && existing) {
      await prisma.radiusSession.update({
        where: { id: existing.id },
        data: { bytesIn: bIn, bytesOut: bOut, status: "closed", stopTime: new Date(), updatedAt: new Date() },
      });
      await bookRadiusUsage(customer, since(bIn, existing.bytesIn), since(bOut, existing.bytesOut));
    }

    // Always respond 200 OK for accounting
    return NextResponse.json({ message: "Accounting recorded" }, { status: 200 });
  } catch (error) {
    console.error("RADIUS Acct Error:", error);
    return NextResponse.json(
      { message: "Internal Server Error" },
      { status: 500 }
    );
  }
}
