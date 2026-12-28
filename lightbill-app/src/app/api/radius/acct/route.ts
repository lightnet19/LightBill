import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRouterClient } from "@/lib/mikrotik";
import { toMikrotikRate } from "@/lib/rate-limit-format";
import { monthlyRadiusUsage } from "@/lib/radius-usage";
import { radiusAttr, verifyRadiusRequest } from "@/lib/radius-guard";
import { errorMessage, errorProp } from '@/lib/errors';

/** Accounting octet counters must be non-negative integers. */
function counter(value: string | undefined): bigint | null {
  if (value === undefined || value === "") return BigInt(0);
  return /^\d{1,20}$/.test(value) ? BigInt(value) : null;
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

    // An existing session may only be updated for the customer it belongs to.
    let existing = await prisma.radiusSession.findUnique({ where: { sessionId } });
    // RouterOS numbers sessions per router and starts over after a reboot, so
    // a new session can carry the id of one that ended, or of one on another
    // router. The old record keeps its usage under an archived id.
    if (existing && acctStatusType === "Start" && (existing.status === "closed" || existing.routerId !== router.id)) {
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
    if (existing && existing.customerId !== customer.id) {
      return NextResponse.json({ message: "Session belongs to another customer" }, { status: 409 });
    }

    // 2. Handle Accounting Status Types
    if (acctStatusType === "Start") {
      // Create new session
      await prisma.radiusSession.upsert({
        where: { sessionId: sessionId },
        update: {
          status: "active",
          framedIp: framedIp || null,
          macAddress: macAddress || null,
          bytesIn: bIn,
          bytesOut: bOut,
          updatedAt: new Date(),
        },
        create: {
          sessionId: sessionId,
          tenantId: customer.tenantId,
          customerId: customer.id,
          routerId: router.id,
          framedIp: framedIp || null,
          macAddress: macAddress || null,
          bytesIn: bIn,
          bytesOut: bOut,
          status: "active",
          startTime: new Date(),
        },
      });
    } else if (acctStatusType === "Interim-Update") {
      // Update the session; if its Start was lost, begin recording it now.
      const session = await prisma.radiusSession.upsert({
        where: { sessionId: sessionId },
        create: {
          sessionId,
          tenantId: customer.tenantId,
          customerId: customer.id,
          routerId: router.id,
          framedIp: framedIp || null,
          macAddress: macAddress || null,
          bytesIn: bIn,
          bytesOut: bOut,
          status: "active",
          startTime: new Date(),
        },
        update: {
          bytesIn: bIn,
          bytesOut: bOut,
          updatedAt: new Date(),
        },
      });

      // --- FUP Logic Integration ---
      if (customer.package?.fupLimit && customer.package?.fupRateLimit && !session.isFupEnforced) {
        // The limit is per month, over all sessions, like the check at login.
        const totalBytes = await monthlyRadiusUsage(customer.id);
        const fupLimitBytes = BigInt(customer.package.fupLimit) * BigInt(1024 * 1024 * 1024);

        if (totalBytes >= fupLimitBytes) {
          console.log(`🚨 [RADIUS FUP] Customer ${customer.name} exceeded FUP limit (${customer.package.fupLimit} GB). Enforcing fupRateLimit (${customer.package.fupRateLimit})`);

          // Update session to marked enforced
          await prisma.radiusSession.update({
            where: { sessionId: sessionId },
            data: { isFupEnforced: true },
          });

          // Call MikroTik to change queue speed or disconnect/re-auth
          try {
            const routerClient = getRouterClient(router);
            const changed = await routerClient.changeSimpleQueueSpeed(username, toMikrotikRate(customer.package.fupRateLimit) ?? customer.package.fupRateLimit);
            if (!changed) {
              console.log(`📡 [RADIUS FUP] Direct queue change failed for ${username}. Disconnecting session to force FUP re-auth.`);
              await routerClient.removePPPoEActiveConnection(username);
              await routerClient.removeHotspotActiveConnection(username);
            }
          } catch (err) {
            console.error(`⚠️ [RADIUS FUP] Failed to enforce FUP on MikroTik:`, errorMessage(err) || err);
          }
        }
      }
    } else if (acctStatusType === "Stop") {
      // Close session
      await prisma.radiusSession.update({
        where: { sessionId: sessionId },
        data: {
          bytesIn: bIn,
          bytesOut: bOut,
          status: "closed",
          stopTime: new Date(),
          updatedAt: new Date(),
        },
      });
    }

    // Always respond 200 OK for accounting
    return NextResponse.json({ message: "Accounting recorded" }, { status: 200 });
  } catch (error) {
    console.error("RADIUS Acct Error:", error);
    // Ignore P2025 (Record to update not found) on Interim-Update or Stop if Start was missed
    if (errorProp(error, 'code') === 'P2025') {
       return NextResponse.json({ message: "Session not found, ignored" }, { status: 200 });
    }
    return NextResponse.json(
      { message: "Internal Server Error" },
      { status: 500 }
    );
  }
}
