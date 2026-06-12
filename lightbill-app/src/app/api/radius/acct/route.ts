import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRouterClient } from "@/lib/mikrotik";

// Handler for FreeRADIUS Accounting-Request
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const username = body["User-Name"] || body.username;
    const sessionId = body["Acct-Session-Id"] || body.sessionId;
    const acctStatusType = body["Acct-Status-Type"] || body.statusType; // "Start", "Interim-Update", "Stop"
    const bytesIn = body["Acct-Input-Octets"] || body.bytesIn || 0;
    const bytesOut = body["Acct-Output-Octets"] || body.bytesOut || 0;
    const framedIp = body["Framed-IP-Address"] || body.framedIp;
    const macAddress = body["Calling-Station-Id"] || body.macAddress;
    const nasIpAddress = body["NAS-IP-Address"] || body.nasIpAddress;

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

    // Convert strings to BigInt if necessary
    const bIn = BigInt(bytesIn);
    const bOut = BigInt(bytesOut);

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
          routerId: customer.routerId,
          framedIp: framedIp || null,
          macAddress: macAddress || null,
          bytesIn: bIn,
          bytesOut: bOut,
          status: "active",
          startTime: new Date(),
        },
      });
    } else if (acctStatusType === "Interim-Update") {
      // Update session
      const session = await prisma.radiusSession.update({
        where: { sessionId: sessionId },
        data: {
          bytesIn: bIn,
          bytesOut: bOut,
          updatedAt: new Date(),
        },
      });

      // --- FUP Logic Integration ---
      if (customer.package?.fupLimit && customer.package?.fupRateLimit && !session.isFupEnforced) {
        const totalBytes = bIn + bOut;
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
            const changed = await routerClient.changeSimpleQueueSpeed(username, customer.package.fupRateLimit);
            if (!changed) {
              console.log(`📡 [RADIUS FUP] Direct queue change failed for ${username}. Disconnecting session to force FUP re-auth.`);
              await routerClient.removePPPoEActiveConnection(username);
              await routerClient.removeHotspotActiveConnection(username);
            }
          } catch (err: any) {
            console.error(`⚠️ [RADIUS FUP] Failed to enforce FUP on MikroTik:`, err.message || err);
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
  } catch (error: any) {
    console.error("RADIUS Acct Error:", error);
    // Ignore P2025 (Record to update not found) on Interim-Update or Stop if Start was missed
    if (error.code === 'P2025') {
       return NextResponse.json({ message: "Session not found, ignored" }, { status: 200 });
    }
    return NextResponse.json(
      { message: "Internal Server Error" },
      { status: 500 }
    );
  }
}
