import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Handler for FreeRADIUS Access-Request
export async function POST(req: NextRequest) {
  try {
    // Expected JSON payload from rlm_rest
    const body = await req.json();

    const username = body["User-Name"] || body.username;
    const password = body["User-Password"] || body.password;
    const nasIpAddress = body["NAS-IP-Address"] || body.nasIpAddress;
    const macAddress = body["Calling-Station-Id"] || body.macAddress;

    if (!username || !password) {
      return NextResponse.json(
        { "Reply-Message": "Missing username or password" },
        { status: 400 }
      );
    }

    // 1. Validate NAS-IP-Address (Router)
    let router = null;
    if (nasIpAddress) {
      router = await prisma.router.findFirst({
        where: {
          nasIpAddress: nasIpAddress,
          authMode: "radius",
        },
      });

      if (!router) {
        return NextResponse.json(
          { "Reply-Message": "Unknown NAS-IP-Address or RADIUS disabled" },
          { status: 403 }
        );
      }
    } else {
       return NextResponse.json(
          { "Reply-Message": "NAS-IP-Address is required for tenant mapping" },
          { status: 400 }
       );
    }

    // 2. Find Customer or Hotspot Voucher
    const customer = await prisma.customer.findFirst({
      where: {
        tenantId: router.tenantId,
        pppoeUser: username,
      },
      include: {
        package: true,
      },
    });

    if (!customer) {
      // Check if it's a hotspot voucher
      const voucher = await prisma.voucher.findFirst({
        where: {
          tenantId: router.tenantId,
          username: username,
        },
        include: {
          batch: {
            include: {
              package: true,
            },
          },
        },
      });

      if (!voucher) {
        return NextResponse.json(
          { "Reply-Message": "User or Voucher not found" },
          { status: 404 }
        );
      }

      // 3. Verify Voucher Password
      if (voucher.password !== password) {
        return NextResponse.json(
          { "Reply-Message": "Invalid voucher password" },
          { status: 401 }
        );
      }

      if (voucher.status === "expired") {
        return NextResponse.json(
          { "Reply-Message": "Voucher has expired" },
          { status: 403 }
        );
      }

      const now = new Date();

      if (voucher.status === "used") {
        if (macAddress && voucher.usedBy && voucher.usedBy !== macAddress) {
          return NextResponse.json(
            { "Reply-Message": "Voucher is bound to another device" },
            { status: 403 }
          );
        }

        if (voucher.usedAt && voucher.batch.package) {
          const validDays = voucher.batch.package.validDays || 1;
          const expiryTime = new Date(voucher.usedAt.getTime() + validDays * 24 * 3600 * 1000);
          const remainingSeconds = Math.floor((expiryTime.getTime() - now.getTime()) / 1000);

          if (remainingSeconds <= 0) {
            await prisma.voucher.update({
              where: { id: voucher.id },
              data: { status: "expired" },
            });
            return NextResponse.json(
              { "Reply-Message": "Voucher has expired" },
              { status: 403 }
            );
          }

          const replyData: any = {
            "Reply-Message": "Access granted",
            "Session-Timeout": remainingSeconds.toString(),
          };

          if (voucher.batch.package.speed) {
            replyData["Mikrotik-Rate-Limit"] = voucher.batch.package.speed;
          }

          return NextResponse.json(replyData, { status: 200 });
        }
      }

      if (voucher.status === "active") {
        await prisma.voucher.update({
          where: { id: voucher.id },
          data: {
            status: "used",
            usedAt: now,
            usedBy: macAddress || "unknown-mac",
          },
        });

        const validDays = voucher.batch.package?.validDays || 1;
        const totalSeconds = validDays * 24 * 3600;

        const replyData: any = {
          "Reply-Message": "Access granted",
          "Session-Timeout": totalSeconds.toString(),
        };

        if (voucher.batch.package?.speed) {
          replyData["Mikrotik-Rate-Limit"] = voucher.batch.package.speed;
        }

        return NextResponse.json(replyData, { status: 200 });
      }

      return NextResponse.json(
        { "Reply-Message": "Voucher inactive" },
        { status: 403 }
      );
    }

    // 3. Verify Customer Password
    if (customer.pppoePass !== password) {
      return NextResponse.json(
        { "Reply-Message": "Invalid password" },
        { status: 401 }
      );
    }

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
      return NextResponse.json(
        { "Reply-Message": "Account inactive" },
        { status: 403 } // Access-Reject
      );
    }

    // 5. Active User - Return Speed Profile with FUP Check
    let speedLimit = customer.package?.speed;

    if (customer.package?.fupLimit && customer.package?.fupRateLimit) {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);

      const sessionsUsage = await prisma.radiusSession.aggregate({
        where: {
          customerId: customer.id,
          startTime: { gte: startOfMonth },
        },
        _sum: {
          bytesIn: true,
          bytesOut: true,
        },
      });

      const totalIn = sessionsUsage._sum.bytesIn || BigInt(0);
      const totalOut = sessionsUsage._sum.bytesOut || BigInt(0);
      const totalBytes = totalIn + totalOut;
      const fupLimitBytes = BigInt(customer.package.fupLimit) * BigInt(1024 * 1024 * 1024);

      if (totalBytes >= fupLimitBytes) {
        console.log(`🚨 [RADIUS Auth] Customer ${customer.name} is over FUP limit. Assigning fupRateLimit: ${customer.package.fupRateLimit}`);
        speedLimit = customer.package.fupRateLimit;
      }
    }

    const replyData: any = {
      "Reply-Message": "Success",
    };

    if (speedLimit) {
      replyData["Mikrotik-Rate-Limit"] = speedLimit;
    }

    if (customer.ipAddress) {
      replyData["Framed-IP-Address"] = customer.ipAddress;
    }

    return NextResponse.json(replyData, { status: 200 }); // Access-Accept
  } catch (error: any) {
    console.error("RADIUS Auth Error:", error);
    return NextResponse.json(
      { "Reply-Message": "Internal Server Error" },
      { status: 500 }
    );
  }
}
