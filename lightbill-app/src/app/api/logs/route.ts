import { parseDay, parseDeadline, startOfZonedDay, zonedParts } from '@/lib/time';
import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { contains } from '@/lib/text-search';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

export async function GET(request: NextRequest) {
  try {
    const guard = await requireStaff(request, Action.VIEW_LOGS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));
    const skip = (page - 1) * limit;

    const actionFilter = searchParams.get('action');
    const searchParam = searchParams.get('search');
    const staffIdParam = searchParams.get('staffId');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const whereClause: Prisma.ActivityLogWhereInput = {
      tenantId: user.tenantId,
    };

    if (actionFilter && actionFilter !== 'ALL') {
      whereClause.action = actionFilter;
    }

    if (staffIdParam) {
      whereClause.staffId = staffIdParam;
    }

    if (searchParam) {
      whereClause.detail = contains(searchParam);
    }

    // Dates cover whole days where the ISP is.
    const until = endDate ? parseDeadline(endDate, user.timezone) : null;
    const first = startDate ? parseDay(startDate, user.timezone) : null;
    const from = first && /^\d{4}-\d{2}-\d{2}$/.test(startDate!) ? startOfZonedDay(zonedParts(first, user.timezone), user.timezone) : first;
    if ((startDate && !from) || (endDate && !until)) {
      return NextResponse.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
    }

    if (from || until) {
      whereClause.createdAt = {};
      if (from) whereClause.createdAt.gte = from;
      if (until) whereClause.createdAt.lte = until;
    }

    const [logs, total, actions] = await prisma.$transaction([
      prisma.activityLog.findMany({
        where: whereClause,
        include: {
          staff: {
            select: { name: true, role: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.activityLog.count({ where: whereClause }),
      // What this ISP's log really contains, for the filter list
      prisma.activityLog.findMany({ where: { tenantId: user.tenantId }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
    ]);

    return NextResponse.json({
      logs,
      actions: actions.map((a) => a.action),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Activity Logs API Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch activity logs' },
      { status: 500 }
    );
  }
}
