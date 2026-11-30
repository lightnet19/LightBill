import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthUser, unauthorized, forbidden } from '@/lib/auth';
import { stringify } from 'csv-stringify/sync';
import * as archiverModule from 'archiver';
const archiver = (archiverModule.default || archiverModule) as any;

export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user) return unauthorized();
    if (!['owner', 'admin'].includes((user.role || '').toLowerCase())) return forbidden();

    const body = await request.json();
    const { modules, startDate, endDate } = body;

    if (!modules || !Array.isArray(modules) || modules.length === 0) {
      return NextResponse.json({ error: 'At least one module must be selected' }, { status: 400 });
    }

    const archive = archiver('zip', { zlib: { level: 9 } });
    const chunks: any[] = [];
    archive.on('data', (chunk: any) => chunks.push(chunk));
    
    const bufferPromise = new Promise<Buffer>((resolve, reject) => {
      archive.on('end', () => resolve(Buffer.concat(chunks)));
      archive.on('error', (err: any) => reject(err));
    });

    const serializeRow = (row: any) => {
      const result: any = {};
      for (const [key, value] of Object.entries(row)) {
        if (value instanceof Date) {
          result[key] = value.toISOString();
        } else if (value === null) {
          result[key] = '';
        } else if (typeof value === 'boolean') {
          result[key] = value ? 'true' : 'false';
        } else {
          result[key] = value;
        }
      }
      return result;
    };

    // Filter range for date-specific tables
    const dateRangeQuery: any = {};
    if (startDate) {
      dateRangeQuery.gte = new Date(startDate);
    }
    if (endDate) {
      dateRangeQuery.lte = new Date(endDate);
    }

    const hasDateFilter = Object.keys(dateRangeQuery).length > 0;

    // Process each module
    for (const mod of modules) {
      let data: any[] = [];
      let csvName = '';

      switch (mod) {
        case 'routers':
          data = await prisma.router.findMany({
            where: { tenantId: user.tenantId },
          });
          csvName = 'routers.csv';
          break;
        case 'packages':
          data = await prisma.package.findMany({
            where: { tenantId: user.tenantId },
          });
          csvName = 'packages.csv';
          break;
        case 'staff':
          data = await prisma.staff.findMany({
            where: { tenantId: user.tenantId },
          });
          csvName = 'staff.csv';
          break;
        case 'customers':
          data = await prisma.customer.findMany({
            where: { tenantId: user.tenantId },
          });
          csvName = 'customers.csv';
          break;
        case 'invoices':
          data = await prisma.invoice.findMany({
            where: {
              tenantId: user.tenantId,
              ...(hasDateFilter ? { createdAt: dateRangeQuery } : {}),
            },
          });
          csvName = 'invoices.csv';
          break;
        case 'expenses':
          data = await prisma.expense.findMany({
            where: {
              tenantId: user.tenantId,
              ...(hasDateFilter ? { date: dateRangeQuery } : {}),
            },
          });
          csvName = 'expenses.csv';
          break;
        default:
          continue;
      }

      if (data.length > 0) {
        const serialized = data.map(serializeRow);
        const csvContent = stringify(serialized, { header: true });
        archive.append(csvContent, { name: csvName });
      } else {
        // Append empty CSV with headers if possible or just skip
        const csvContent = stringify([], { header: true });
        archive.append(csvContent, { name: csvName });
      }
    }

    await archive.finalize();
    const zipBuffer = await bufferPromise;

    // Create BackupLog
    await prisma.backupLog.create({
      data: {
        tenantId: user.tenantId,
        modules: JSON.stringify(modules),
        fileSize: zipBuffer.length,
        status: 'success',
      },
    });

    const filename = `lnb-backup-${new Date().toISOString().slice(0, 10)}.zip`;

    return new NextResponse(zipBuffer as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': zipBuffer.length.toString(),
      },
    });

  } catch (error: any) {
    console.error('Backup export error:', error);
    return NextResponse.json({ error: error.message || 'Backup failed' }, { status: 500 });
  }
}
