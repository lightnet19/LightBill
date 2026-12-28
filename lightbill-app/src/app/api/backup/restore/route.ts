import { NextResponse } from 'next/server';
import { prisma, type PrismaTx } from '@/lib/prisma';
import { canOwnerAction, forbidden, requireAnyStaff } from '@/lib/auth';
import { Action, ROLE_RANK, type Role } from '@/lib/permissions';
import { parse } from 'csv-parse/sync';
import AdmZip from 'adm-zip';
import { createHash, randomBytes } from 'crypto';
import { hashSync } from 'bcryptjs';
import { encrypt } from '@/lib/crypto';
import { isRole } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { auditSecurity } from '@/lib/audit';
import { errorMessage } from '@/lib/errors';

// Files a backup may contain, in dependency (restore) order.
const KNOWN_FILES = ['routers.csv', 'packages.csv', 'staff.csv', 'customers.csv', 'invoices.csv', 'expenses.csv'];
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 20;
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const ENCRYPTED_SECRET = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;

const baseName = (name: string) => name.split(/[\\/]/).pop()!.toLowerCase();

/** A CSV row as parsed by csv-parse with columns: true. */
type CsvRow = Record<string, string>;
/** A row mapped to model fields; every mapper returns the CSV id as a string. */
type MappedRow = Record<string, unknown> & { id?: string; packageId?: string };

/** The few model methods the generic import loop needs. */
interface ImportDelegate {
  findUnique(args: { where: { id: string } }): Promise<unknown>;
  create(args: { data: MappedRow }): Promise<unknown>;
  update(args: { where: { id: string }; data: MappedRow }): Promise<unknown>;
}

function delegate(tx: PrismaTx, modelName: string): ImportDelegate {
  return (tx as unknown as Record<string, ImportDelegate>)[modelName];
}

export async function POST(request: Request) {
  try {
    const guard = await requireAnyStaff(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    // Restore can overwrite or wipe business data: RESTORE_BACKUP (owner only,
    // or admin while no owner account exists).
    if (!(await canOwnerAction(user, Action.RESTORE_BACKUP))) return forbidden();

    const formData = await request.formData();
    const file = formData.get('file');
    const mode = formData.get('mode') as string; // 'add' | 'overwrite' | 'reset'
    const autoInvoice = formData.get('autoInvoice') === 'true';
    // Imported password hashes are only kept when explicitly requested;
    // otherwise imported accounts are created inactive with a random password.
    const keepStaffPasswords = formData.get('restoreStaffPasswords') === 'true';

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'File backup terlalu besar (maks. 20 MB).' }, { status: 413 });
    }

    if (!['add', 'overwrite', 'reset'].includes(mode)) {
      return NextResponse.json({ error: 'Invalid restore mode' }, { status: 400 });
    }

    // Reset deletes existing data: require typing the ISP slug to confirm.
    if (mode === 'reset' && formData.get('confirm') !== user.tenantSlug) {
      return NextResponse.json(
        { error: 'Mode reset menghapus data. Konfirmasi dengan mengisi slug ISP Anda pada field "confirm".' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    const filesToProcess: { name: string; content: string }[] = [];

    if (file.name.toLowerCase().endsWith('.zip')) {
      try {
        const zip = new AdmZip(buffer);
        const zipEntries = zip.getEntries().filter(e => !e.isDirectory);
        if (zipEntries.length > MAX_ZIP_ENTRIES) {
          return NextResponse.json({ error: 'Arsip berisi terlalu banyak file.' }, { status: 400 });
        }
        let total = 0;
        let manifestFiles: { file: string; sha256: string }[] | null = null;
        const manifestEntry = zipEntries.find(e => baseName(e.entryName) === 'manifest.json');
        if (manifestEntry && manifestEntry.header.size < 100_000) {
          try {
            const parsed = JSON.parse(manifestEntry.getData().toString('utf8'));
            if (Array.isArray(parsed?.files)) manifestFiles = parsed.files;
          } catch {
            return NextResponse.json({ error: 'manifest.json pada backup rusak.' }, { status: 400 });
          }
        }
        for (const entry of zipEntries) {
          const name = baseName(entry.entryName);
          if (!KNOWN_FILES.includes(name)) continue; // ignore unknown files
          if (filesToProcess.some(f => f.name === name)) {
            return NextResponse.json({ error: `File ${name} muncul lebih dari sekali di arsip.` }, { status: 400 });
          }
          // Declared size is checked before inflating (adm-zip caps output at
          // the declared size) and the real size after.
          if (entry.header.size > MAX_ENTRY_BYTES) {
            return NextResponse.json({ error: `File ${name} terlalu besar.` }, { status: 400 });
          }
          const data = entry.getData();
          total += data.length;
          if (data.length > MAX_ENTRY_BYTES || total > MAX_TOTAL_BYTES) {
            return NextResponse.json({ error: 'Isi arsip terlalu besar.' }, { status: 400 });
          }
          const expected = manifestFiles?.find(f => f.file === name)?.sha256;
          if (expected && createHash('sha256').update(data).digest('hex') !== expected) {
            return NextResponse.json({ error: `File ${name} tidak cocok dengan manifest (backup rusak atau diubah).` }, { status: 400 });
          }
          filesToProcess.push({ name, content: data.toString('utf8') });
        }
      } catch {
        return NextResponse.json({ error: 'File ZIP tidak valid atau rusak.' }, { status: 400 });
      }
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      const name = baseName(file.name);
      if (!KNOWN_FILES.includes(name)) {
        return NextResponse.json({ error: `Nama file harus salah satu dari: ${KNOWN_FILES.join(', ')}` }, { status: 400 });
      }
      filesToProcess.push({ name, content: buffer.toString('utf8') });
    } else {
      return NextResponse.json({ error: 'Unsupported file format. Please upload .zip or .csv file' }, { status: 400 });
    }

    if (filesToProcess.length === 0) {
      return NextResponse.json({ error: 'No valid CSV files found to restore' }, { status: 400 });
    }

    // Sort files in dependency order
    const orderOfExecution = KNOWN_FILES;
    filesToProcess.sort((a, b) => orderOfExecution.indexOf(a.name) - orderOfExecution.indexOf(b.name));

    // Staff rows: validate roles before touching the database. Nobody can
    // import an owner account, and non-owners cannot import roles at or
    // above their own rank.
    const importerRank = ROLE_RANK[user.role as Role] ?? 0;
    const staffFile = filesToProcess.find(f => f.name === 'staff.csv');
    if (staffFile) {
      const rows = parse(staffFile.content, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
      for (const row of rows) {
        const role = (row.role || '').toLowerCase();
        const allowed = isRole(role) && role !== 'owner' &&
          (user.role === 'owner' ? true : ROLE_RANK[role] < importerRank);
        if (!allowed) {
          return NextResponse.json(
            { error: `staff.csv: role "${row.role}" untuk "${row.username}" tidak diizinkan untuk diimpor.` },
            { status: 400 }
          );
        }
        if (keepStaffPasswords && !BCRYPT_HASH.test(row.passwordHash || '')) {
          return NextResponse.json(
            { error: `staff.csv: passwordHash untuk "${row.username}" tidak valid.` },
            { status: 400 }
          );
        }
      }
    }

    const results = {
      success: true,
      processedFiles: [] as string[],
      created: 0,
      updated: 0,
      skipped: 0,
      deleted: 0,
      errors: [] as string[],
    };

    // Run the entire import within a single transaction
    await prisma.$transaction(async (tx) => {
      // 1. If mode is RESET, delete old records in reverse order
      if (mode === 'reset') {
        const reverseOrder = [...orderOfExecution].reverse();
        for (const fileName of reverseOrder) {
          const matchingFile = filesToProcess.find(f => f.name.toLowerCase() === fileName);
          if (!matchingFile) continue;

          switch (fileName) {
            case 'expenses.csv':
              const deletedExpenses = await tx.expense.deleteMany({ where: { tenantId: user.tenantId } });
              results.deleted += deletedExpenses.count;
              break;
            case 'invoices.csv':
              const deletedInvoices = await tx.invoice.deleteMany({ where: { tenantId: user.tenantId } });
              results.deleted += deletedInvoices.count;
              break;
            case 'customers.csv':
              // Delete snapshots, usages, and tickets first due to CASCADE / SET NULL or relations
              await tx.customerSessionSnapshot.deleteMany({ where: { tenantId: user.tenantId } });
              await tx.monthlyUsage.deleteMany({ where: { tenantId: user.tenantId } });
              const deletedCustomers = await tx.customer.deleteMany({ where: { tenantId: user.tenantId } });
              results.deleted += deletedCustomers.count;
              break;
            case 'staff.csv':
              // Do not delete currently logged-in user
              const deletedStaff = await tx.staff.deleteMany({
                where: {
                  tenantId: user.tenantId,
                  id: { not: user.id },
                  role: { not: 'owner' },
                },
              });
              results.deleted += deletedStaff.count;
              break;
            case 'packages.csv':
              const deletedPackages = await tx.package.deleteMany({ where: { tenantId: user.tenantId } });
              results.deleted += deletedPackages.count;
              break;
            case 'routers.csv':
              const deletedRouters = await tx.router.deleteMany({ where: { tenantId: user.tenantId } });
              results.deleted += deletedRouters.count;
              break;
          }
        }
      }

      // Helper mappings
      const mapRouter = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        name: row.name,
        host: row.host,
        port: parseInt(row.port) || 443,
        username: row.username,
        // Exports contain encrypted passwords; encrypt anything that is not.
        password: ENCRYPTED_SECRET.test(row.password || '') ? row.password : encrypt(row.password || ''),
        version: row.version || 'v7',
        bridgeUrl: row.bridgeUrl || null,
        publicHost: row.publicHost || null,
        publicPort: row.publicPort ? parseInt(row.publicPort) : null,
        vpnHost: row.vpnHost || null,
        vpnPort: row.vpnPort ? parseInt(row.vpnPort) : null,
        tunnelUrl: row.tunnelUrl || null,
        connectionMode: row.connectionMode || 'auto',
        location: row.location || null,
        notes: row.notes || null,
        isOnline: row.isOnline === 'true',
        lastCheck: row.lastCheck ? new Date(row.lastCheck) : null,
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapPackage = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        name: row.name,
        speed: row.speed,
        price: parseInt(row.price) || 0,
        profileName: row.profileName,
        type: row.type || 'pppoe',
        validDays: parseInt(row.validDays) || 30,
        sharedUsers: parseInt(row.sharedUsers) || 1,
        fupLimit: row.fupLimit ? parseInt(row.fupLimit) : null,
        description: row.description || null,
        isActive: row.isActive !== 'false',
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapStaff = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        name: row.name,
        username: row.username,
        // Without restoreStaffPasswords the account gets an unknown random
        // password and starts inactive; an administrator sets a new password.
        passwordHash: keepStaffPasswords ? row.passwordHash : hashSync(randomBytes(24).toString('hex'), 10),
        role: (row.role || '').toLowerCase(),
        avatar: row.avatar || null,
        isActive: keepStaffPasswords ? row.isActive !== 'false' : false,
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapCustomer = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        routerId: row.routerId,
        packageId: row.packageId,
        name: row.name,
        phone: row.phone || null,
        address: row.address || null,
        lat: row.lat ? parseFloat(row.lat) : null,
        lng: row.lng ? parseFloat(row.lng) : null,
        pppoeUser: row.pppoeUser || null,
        pppoePass: row.pppoePass || null,
        ipAddress: row.ipAddress || null,
        macAddress: row.macAddress || null,
        status: row.status || 'active',
        suspendType: row.suspendType || null,
        suspensions: row.suspensions || null,
        paymentType: row.paymentType || 'pascabayar',
        installDate: row.installDate ? new Date(row.installDate) : undefined,
        notes: row.notes || null,
        odpId: row.odpId || null,
        odpPort: row.odpPort ? parseInt(row.odpPort) : null,
        attenuation: row.attenuation ? parseFloat(row.attenuation) : null,
        portalPassword: row.portalPassword || null,
        gracePeriodUntil: row.gracePeriodUntil ? new Date(row.gracePeriodUntil) : null,
        gracePeriodReason: row.gracePeriodReason || null,
        gracePeriodCreatedAt: row.gracePeriodCreatedAt ? new Date(row.gracePeriodCreatedAt) : null,
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapInvoice = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        customerId: row.customerId,
        period: row.period,
        // Only carried over when present in the backup (NULL = no uniqueness).
        periodKey: row.periodKey || null,
        amount: parseInt(row.amount) || 0,
        baseAmount: row.baseAmount ? parseInt(row.baseAmount) : null,
        taxRate: row.taxRate ? parseFloat(row.taxRate) : null,
        taxAmount: row.taxAmount ? parseInt(row.taxAmount) : null,
        taxType: row.taxType || null,
        adminFee: row.adminFee ? parseInt(row.adminFee) : null,
        totalAmount: row.totalAmount ? parseInt(row.totalAmount) : null,
        prorataFactor: row.prorataFactor ? parseFloat(row.prorataFactor) : null,
        prorataNote: row.prorataNote || null,
        status: row.status || 'draft',
        dueDate: new Date(row.dueDate),
        paidDate: row.paidDate ? new Date(row.paidDate) : null,
        paidAmount: row.paidAmount ? parseInt(row.paidAmount) : null,
        method: row.method || null,
        notes: row.notes || null,
        paymentUrl: row.paymentUrl || null,
        paymentToken: row.paymentToken || null,
        externalId: row.externalId || null,
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapExpense = (row: CsvRow) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        category: row.category,
        amount: parseInt(row.amount) || 0,
        description: row.description || null,
        date: row.date ? new Date(row.date) : undefined,
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      // 2. Process records file by file
      for (const fileItem of filesToProcess) {
        const records = parse(fileItem.content, {
          columns: true,
          skip_empty_lines: true,
        });

        const handlers: Record<string, [string, (row: CsvRow) => MappedRow]> = {
          'routers.csv': ['router', mapRouter],
          'packages.csv': ['package', mapPackage],
          'staff.csv': ['staff', mapStaff],
          'customers.csv': ['customer', mapCustomer],
          'invoices.csv': ['invoice', mapInvoice],
          'expenses.csv': ['expense', mapExpense],
        };
        const [modelName, mapFn] = handlers[fileItem.name];

        results.processedFiles.push(fileItem.name);

        for (const record of records as CsvRow[]) {
          const mapped = mapFn(record);
          if (!mapped.id) {
            results.errors.push(`Baris tanpa ID dilewati di ${fileItem.name}`);
            continue;
          }

          // In Staff module, never touch the importer or any owner account.
          if (modelName === 'staff') {
            const existingStaff = await tx.staff.findUnique({ where: { id: mapped.id } });
            if (mapped.id === user.id || existingStaff?.role === 'owner') {
              results.skipped++;
              continue;
            }
            // Overwriting an account revokes its sessions.
            if (existingStaff) mapped.tokenVersion = existingStaff.tokenVersion + 1;
          }

          try {
            if (mode === 'add') {
              const exists = await delegate(tx, modelName).findUnique({
                where: { id: mapped.id },
              });
              if (!exists) {
                await delegate(tx, modelName).create({ data: mapped });
                results.created++;
              } else {
                results.skipped++;
              }
            } else if (mode === 'overwrite') {
              const exists = await delegate(tx, modelName).findUnique({
                where: { id: mapped.id },
              });
              if (exists) {
                await delegate(tx, modelName).update({
                  where: { id: mapped.id },
                  data: mapped,
                });
                results.updated++;
              } else {
                await delegate(tx, modelName).create({ data: mapped });
                results.created++;
              }
            } else if (mode === 'reset') {
              await delegate(tx, modelName).create({ data: mapped });
              results.created++;
            }

            // Customer specific post-processing
            if (modelName === 'customer' && autoInvoice) {
              const currentPeriod = new Date().toISOString().slice(0, 7); // e.g. "2026-06"
              const invoiceExist = await tx.invoice.findFirst({
                where: {
                  tenantId: user.tenantId,
                  customerId: mapped.id,
                  period: currentPeriod,
                },
              });

              if (!invoiceExist) {
                const pkg = await tx.package.findUnique({
                  where: { id: mapped.packageId },
                });
                if (pkg) {
                  const dueDate = new Date();
                  dueDate.setDate(dueDate.getDate() + 7);
                  await tx.invoice.create({
                    data: {
                      tenantId: user.tenantId,
                      customerId: mapped.id,
                      period: currentPeriod,
                      amount: pkg.price,
                      totalAmount: pkg.price,
                      status: 'draft',
                      dueDate,
                    },
                  });
                  results.created++; // count as created record
                }
              }
            }
          } catch (err) {
            throw new Error(`Gagal memproses baris ID ${mapped.id} di ${fileItem.name}: ${errorMessage(err)}`);
          }
        }
      }
    });

    // Create BackupLog for restore activity
    await prisma.backupLog.create({
      data: {
        tenantId: user.tenantId,
        modules: JSON.stringify(results.processedFiles),
        fileSize: buffer.length,
        status: 'success',
      },
    });

    await auditSecurity(request, 'backup.restore', { tenantId: user.tenantId, staffId: user.id },
      `berkas: ${results.processedFiles.join(', ')}`);
    return NextResponse.json(results);
  } catch (error) {
    console.error('Restore error:', error);
    return serverError(error, 'api/backup/restore', 'Restore process failed');
  }
}
