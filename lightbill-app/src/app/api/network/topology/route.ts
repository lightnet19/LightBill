import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    // Fetch ODCs, ODPs, and connected Customers
    const odcs = await prisma.odc.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { name: 'asc' },
    });

    const odps = await prisma.odp.findMany({
      where: { tenantId: user.tenantId },
      include: {
        customers: {
          select: {
            id: true,
            name: true,
            status: true,
            odpPort: true,
            attenuation: true,
            lat: true,
            lng: true,
            address: true,
            pppoeUser: true,
            package: {
              select: { name: true, price: true }
            }
          }
        }
      },
      orderBy: { name: 'asc' },
    });

    // We can also find customers that are NOT connected to any ODP
    const independentCustomers = await prisma.customer.findMany({
      where: {
        tenantId: user.tenantId,
        odpId: null
      },
      include: {
        package: {
          select: { name: true }
        }
      },
      orderBy: { name: 'asc' }
    });

    // Build hierarchical tree
    // Root = Server / NOC
    const topologyTree = {
      name: "Light.Bill NOC Central",
      type: "noc",
      id: "noc-root",
      children: odcs.map((odc: any) => {
        const odcOdps = odps.filter((o: any) => o.odcId === odc.id);
        return {
          id: odc.id,
          name: odc.name,
          type: "odc",
          location: odc.location,
          capacity: odc.capacity,
          children: odcOdps.map((odp: any) => {
            return {
              id: odp.id,
              name: odp.name,
              type: "odp",
              location: odp.location,
              capacity: odp.capacity,
              children: odp.customers.map((cust: any) => ({
                id: cust.id,
                name: cust.name,
                type: "customer",
                status: cust.status,
                port: cust.odpPort,
                attenuation: cust.attenuation,
                pppoeUser: cust.pppoeUser,
                packageName: cust.package?.name
              })).sort((a: any, b: any) => (a.port || 0) - (b.port || 0))
            };
          })
        };
      })
    };

    return NextResponse.json({
      success: true,
      odcs,
      odps,
      independentCustomers,
      topologyTree,
    });
  } catch (error: any) {
    console.error('Error generating topology:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat topologi jaringan.' },
      { status: 500 }
    );
  }
}
