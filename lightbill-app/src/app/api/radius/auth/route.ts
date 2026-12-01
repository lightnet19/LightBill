import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safeEqual } from "@/lib/payment/verify";
import { radiusAttr, verifyRadiusRequest } from "@/lib/radius-guard";

/** One response for unknown users and wrong passwords (no enumeration). */
const reject = () =>
  NextResponse.json({ "Reply-Message": "Authentication failed" }, { status: 401 });

// Handler for FreeRADIUS Access-Request (rlm_rest)
export async function POST(req: NextRequest) {
  const denied = verifyRadiusRequest(req);
  if (denied) return denied;

  try {
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

    const username = radiusAttr(body, "User-Name", "username");
    const password = radiusAttr(body, "User-Password", "password");
    const nasIpAddress = radiusAttr(body, "NAS-IP-Address", "nasIpAddress");
    const macAddress = radiusAttr(body, "Calling-Station-Id", "macAddress");

    if (!username || !password || username.length > 128) {
      return NextResponse.json({ "Reply-Message": "Missing username or password" }, { status: 400 });
    }

    // 1. Validate NAS-IP-Address (Router)
    if (!nasIpAddress) {
      return NextResponse.json({ "Reply-Message": "NAS-IP-Address is required for tenant mapping" }, { status: 400 });
    }
    const router = await prisma.router.findFirst({
      where: { nasIpAddress, authMode: "radius" },
    });
    if (!router) {
      return NextResponse.json({ "Reply-Message": "Unknown NAS-IP-Address or RADIUS disabled" }, { status: 403 });
    }

    // 2. Find Customer or Hotspot Voucher
    const customer = await prisma.customer.findFirst({
      where: { tenantId: router.tenantId, pppoeUser: username },
      include: { package: true },
    });

    if (!customer) {
      const voucher = await prisma.voucher.findFirst({
        where: { tenantId: router.tenantId, username },
        include: { batch: { include: { package: true } } },
      });

      // 3. Verify Voucher Password (same response as an unknown user)
      if (!voucher || !safeEqual(voucher.password, password)) return reject();

      if (voucher.status === "expired") {
        return NextResponse.json({ "Reply-Message": "Voucher has expired" }, { status: 403 });
      }

      const now = new Date();
      const pkg = voucher.batch.package;

      if (voucher.status === "used") {
        if (macAddress && voucher.usedBy && voucher.usedBy !== macAddress) {
          return NextResponse.json({ "Reply-Message": "Voucher is bound to another device" }, { status: 403 });
        }

        if (voucher.usedAt && pkg) {
          const validDays = pkg.validDays || 1;
          const expiryTime = new Date(voucher.usedAt.getTime() + validDays * 24 * 3600 * 1000);
          const remainingSeconds = Math.floor((expiryTime.getTime() - now.getTime()) / 1000);

          if (remainingSeconds <= 0) {
            await prisma.voucher.update({ where: { id: voucher.id }, data: { status: "expired" } });
            return NextResponse.json({ "Reply-Message": "Voucher has expired" }, { status: 403 });
          }

          const replyData: Record<string, string> = {
            "Reply-Message": "Access granted",
            "Session-Timeout": remainingSeconds.toString(),
          };
          if (pkg.speed) replyData["Mikrotik-Rate-Limit"] = pkg.speed;
          return NextResponse.json(replyData, { status: 200 });
        }
      }

      if (voucher.status === "active") {
        // Claim the voucher atomically so two devices logging in at the same
        // moment cannot both activate it.
        const claim = await prisma.voucher.updateMany({
          where: { id: voucher.id, status: "active" },
          data: { status: "used", usedAt: now, usedBy: macAddress || "unknown-mac" },
        });
        if (claim.count !== 1) {
          return NextResponse.json({ "Reply-Message": "Voucher is bound to another device" }, { status: 403 });
        }

        const validDays = pkg?.validDays || 1;
        const replyData: Record<string, string> = {
          "Reply-Message": "Access granted",
          "Session-Timeout": (validDays * 24 * 3600).toString(),
        };
        if (pkg?.speed) replyData["Mikrotik-Rate-Limit"] = pkg.speed;
        return NextResponse.json(replyData, { status: 200 });
      }

      return NextResponse.json({ "Reply-Message": "Voucher inactive" }, { status: 403 });
    }

    // 3. Verify Customer Password (same response as an unknown user)
    if (!customer.pppoePass || !safeEqual(customer.pppoePass, password)) return reject();

    // 4. Handle Status (Soft-Isolir)
    if (customer.status === "isolir") {
      return NextResponse.json(
        {
          "Reply-Message": "User is isolated. Redirecting to payment page.",
          "Mikrotik-Address-List": "ISOLIR_POOL",
          "Mikrotik-Rate-Limit": "1M/1M",
        },
        { status: 200 } // Access-Accept
      );
    } else if (customer.status !== "active") {
      return NextResponse.json({ "Reply-Message": "Account inactive" }, { status: 403 });
    }

    // 5. Active User - Return Speed Profile with FUP Check
    let speedLimit = customer.package?.speed;

    if (customer.package?.fupLimit && customer.package?.fupRateLimit) {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);

      const sessionsUsage = await prisma.radiusSession.aggregate({
        where: { customerId: customer.id, startTime: { gte: startOfMonth } },
        _sum: { bytesIn: true, bytesOut: true },
      });

      const totalIn = sessionsUsage._sum.bytesIn || BigInt(0);
      const totalOut = sessionsUsage._sum.bytesOut || BigInt(0);
      const fupLimitBytes = BigInt(customer.package.fupLimit) * BigInt(1024 * 1024 * 1024);

      if (totalIn + totalOut >= fupLimitBytes) {
        console.log(`[RADIUS Auth] Customer ${customer.id} is over FUP limit. Assigning fupRateLimit.`);
        speedLimit = customer.package.fupRateLimit;
      }
    }

    const replyData: Record<string, string> = { "Reply-Message": "Success" };
    if (speedLimit) replyData["Mikrotik-Rate-Limit"] = speedLimit;
    if (customer.ipAddress) replyData["Framed-IP-Address"] = customer.ipAddress;

    return NextResponse.json(replyData, { status: 200 }); // Access-Accept
  } catch (error) {
    console.error("RADIUS Auth Error:", error);
    return NextResponse.json({ "Reply-Message": "Internal Server Error" }, { status: 500 });
  }
}
