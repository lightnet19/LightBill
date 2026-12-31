import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canOwnerAction, requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { createHash } from 'crypto';
import { stringify } from 'csv-stringify/sync';
import { ZipArchive } from 'archiver';
import { serverError } from '@/lib/http';
import { auditSecurity } from '@/lib/audit';
import { parseDeadline, startOfZonedDay, zonedParts } from '@/lib/time';

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.EXPORT_BACKUP);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { modules, startDate, endDate } = body;
    // Staff password hashes are exported only on explicit request by the owner
    // (an admin must not be able to take the owner's hash offline).
    const includeStaffPasswords = body.includeStaffPasswords === true;
    if (includeStaffPasswords && !(await canOwnerAction(user, Action.RESTORE_BACKUP))) {
      return NextResponse.json({ error: 'Hanya owner yang dapat mengekspor password karyawan.' }, { status: 403 });
    }
    const manifest: { file: string; rows: number; sha256: string }[] = [];

    if (!modules || !Array.isArray(modules) || modules.length === 0) {
      return NextResponse.json({ error: 'At least one module must be selected' }, { status: 400 });
    }

    // archiver v8 has no default export or factory function; use the class.
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const chunks: Buffer[] = [];
    archive.on('data', (chunk: Buffer) => chunks.push(chunk));
    
    const bufferPromise = new Promise<Buffer>((resolve, reject) => {
      archive.on('end', () => resolve(Buffer.concat(chunks)));
      archive.on('error', (err: Error) => reject(err));
    });

    const serializeRow = (row: Record<string, unknown>) => {
      const result: Record<string, unknown> = {};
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
    const dateRangeQuery: { gte?: Date; lte?: Date } = {};
    // Dates cover whole days in the ISP's time zone, the last one included.
    const from = startDate ? parseDeadline(startDate, user.timezone) : null;
    const until = endDate ? parseDeadline(endDate, user.timezone) : null;
    if ((startDate && !from) || (endDate && !until)) {
      return NextResponse.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
    }
    if (from) dateRangeQuery.gte = startOfZonedDay(zonedParts(from, user.timezone), user.timezone);
    if (until) dateRangeQuery.lte = until;

    const hasDateFilter = Object.keys(dateRangeQuery).length > 0;

    // Process each module
    for (const mod of modules) {
      let data: Record<string, unknown>[] = [];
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
          data = (await prisma.staff.findMany({
            where: { tenantId: user.tenantId },
          // 2FA secrets and recovery codes never leave the server; restored
          // accounts set up 2FA again.
          })).map(({ passwordHash, tokenVersion: _tokenVersion, totpSecret: _s, totpPendingSecret: _p, totpRecoveryCodes: _r, totpLastStep: _l, totpEnabledAt: _e, ...rest }: { passwordHash: string; tokenVersion: number } & Record<string, unknown>) =>
            includeStaffPasswords ? { ...rest, passwordHash } : rest);
          csvName = 'staff.csv';
          break;
        case 'customers':
          data = (await prisma.customer.findMany({
            where: { tenantId: user.tenantId },
          })).map(({ portalPassword: _portalPassword, ...rest }: { portalPassword: string | null } & Record<string, unknown>) => rest);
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

      const csvContent = stringify(data.map(serializeRow), { header: true, escape_formulas: true });
      archive.append(csvContent, { name: csvName });
      manifest.push({ file: csvName, rows: data.length, sha256: createHash('sha256').update(csvContent).digest('hex') });
    }

    // Integrity manifest checked by the restore endpoint.
    archive.append(JSON.stringify({
      format: 'lightbill-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      includesStaffPasswords: includeStaffPasswords,
      // Amounts are in this currency's smallest unit.
      currency: user.currency,
      files: manifest,
    }, null, 2), { name: 'manifest.json' });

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

    await auditSecurity(request, 'backup.export', { tenantId: user.tenantId, staffId: user.id },
      `modul: ${modules.join(', ')}${includeStaffPasswords ? ' (termasuk hash password staf)' : ''}`);
    const filename = `lnb-backup-${new Date().toISOString().slice(0, 10)}.zip`;

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': zipBuffer.length.toString(),
      },
    });

  } catch (error) {
    console.error('Backup export error:', error);
    return serverError(error, 'api/backup/export', 'Backup failed');
  }
}
