import { DEFAULT_CURRENCY } from '@/lib/countries';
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
import { isStillReferenced, isUniqueViolation } from '@/lib/prisma-errors';
import { buildInvoiceBreakdown, notExtraBill } from '@/lib/billing';
import { billingOptions } from '@/lib/monthly-invoice';
import { HOTSPOT_USER_PREFIX } from '@/lib/hotspot-customer';
import { addDays, endOfZonedDay, periodOf, zonedParts } from '@/lib/time';

// Files a backup may contain, in dependency (restore) order.
const KNOWN_FILES = ['routers.csv', 'packages.csv', 'staff.csv', 'customers.csv', 'invoices.csv', 'expenses.csv'];
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 20;
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const ENCRYPTED_SECRET = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;

const baseName = (name: string) => name.split(/[\\/]/).pop()!.toLowerCase();

/** Undoes the apostrophe the export puts before text a spreadsheet would run. */
const unescapeFormula = (value: string) => value.replace(/^'(?=[=+\-@\t\r])/, '');
const CSV_OPTIONS = { columns: true, skip_empty_lines: true, cast: unescapeFormula } as const;

/** A CSV row as parsed by csv-parse with columns: true. */
type CsvRow = Record<string, string>;
/** A row mapped to model fields; every mapper returns the CSV id as a string. */
type MappedRow = Record<string, unknown> & { id?: string; packageId?: string };

/** A reason to stop the restore, safe to show to the owner. Nothing is saved. */
class RestoreError extends Error {}

/** `fields` when the backup has that column. Older backups lack some: their rows keep the current (or default) value. */
const when = <T extends object>(row: CsvRow, column: string, fields: () => T): Partial<T> => (row[column] === undefined ? {} : fields());

/** The few model methods the generic import loop needs. */
interface ImportDelegate {
  findUnique(args: { where: { id: string }; select: { tenantId: true } }): Promise<{ tenantId: string } | null>;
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
      return NextResponse.json({ error: 'Belum ada file yang diunggah.' }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'File backup terlalu besar (maks. 20 MB).' }, { status: 413 });
    }

    if (!['add', 'overwrite', 'reset'].includes(mode)) {
      return NextResponse.json({ error: 'Mode restorasi tidak dikenal.' }, { status: 400 });
    }

    // Reset deletes existing data: require typing the ISP slug to confirm.
    if (mode === 'reset' && formData.get('confirm') !== user.tenantSlug) {
      return NextResponse.json(
        { error: 'Mode reset menghapus data. Konfirmasi dengan mengisi slug ISP Anda pada field "confirm".' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    /** A manifest means the archive came out of "Export", not from hand. */
    let fromExport = false;
    /** Currency of the amounts; unknown for a single CSV. */
    let backupCurrency = user.currency;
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
            if (Array.isArray(parsed?.files)) { manifestFiles = parsed.files; fromExport = true; }
            backupCurrency = parsed?.currency ?? DEFAULT_CURRENCY;
          } catch {
            return NextResponse.json({ error: 'manifest.json pada backup rusak.' }, { status: 400 });
          }
        }
        if (backupCurrency !== user.currency) {
          return NextResponse.json({ error: `Backup ini berisi nominal dalam ${backupCurrency}, sedangkan ISP ini memakai ${user.currency}.` }, { status: 400 });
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
      return NextResponse.json({ error: 'Format file tidak didukung. Unggah file .zip atau .csv.' }, { status: 400 });
    }

    if (filesToProcess.length === 0) {
      return NextResponse.json({ error: 'Tidak ada file CSV yang dapat direstorasi.' }, { status: 400 });
    }

    // Sort files in dependency order
    const orderOfExecution = KNOWN_FILES;
    filesToProcess.sort((a, b) => orderOfExecution.indexOf(a.name) - orderOfExecution.indexOf(b.name));

    // Staff rows: validate roles before touching the database. Nobody can
    // import an owner account, and non-owners cannot import roles at or
    // above their own rank. Rows that are never written are let through:
    // every export holds the owner and the person who made it.
    const importerRank = ROLE_RANK[user.role as Role] ?? 0;
    const staffFile = filesToProcess.find(f => f.name === 'staff.csv');
    if (staffFile) {
      const rows = parse(staffFile.content, CSV_OPTIONS) as Record<string, string>[];
      const mine = await prisma.staff.findMany({ where: { tenantId: user.tenantId }, select: { id: true, role: true } });
      const current = new Map(mine.map((s) => [s.id, s.role]));
      for (const row of rows) {
        const role = (row.role || '').toLowerCase();
        const untouched = row.id === user.id || current.get(row.id) === 'owner'
          || (mode === 'add' && current.has(row.id))
          // The owner of the installation the backup came from.
          || (fromExport && role === 'owner');
        if (untouched) continue;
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

    const newSubscribers: { id: string; packageId: string }[] = [];

    // Run the entire import within a single transaction
    await prisma.$transaction(async (tx) => {
      // Records a backup does not hold go with what a reset deletes, without
      // the database objecting: refuse instead of losing them.
      if (mode === 'reset') {
        const resets = (file: string) => filesToProcess.some(f => f.name === file);
        const mine = { tenantId: user.tenantId };
        if (resets('invoices.csv') || resets('customers.csv')) {
          const [payments, proofs] = await Promise.all([
            tx.paymentTransaction.count({ where: { ...mine, status: 'paid' } }),
            tx.manualPaymentVerification.count({ where: mine }),
          ]);
          if (payments + proofs > 0) {
            throw new RestoreError('Mode reset tidak dapat dipakai: riwayat pembayaran gateway atau bukti transfer akan ikut terhapus dan tidak ada di backup. Gunakan mode Timpa. Tidak ada data yang diubah.');
          }
        }
        if (resets('staff.csv')) {
          const theirs = { ...mine, staff: { id: { not: user.id }, role: { not: 'owner' } } };
          const [payrolls, attendance, incentives, cash, inventory] = await Promise.all([
            tx.payroll.count({ where: theirs }),
            tx.attendance.count({ where: theirs }),
            tx.incentiveLog.count({ where: theirs }),
            tx.cashEntry.count({ where: theirs }),
            tx.inventoryLog.count({ where: { ...mine, actor: { id: { not: user.id }, role: { not: 'owner' } } } }),
          ]);
          if (payrolls + attendance + incentives + cash + inventory > 0) {
            throw new RestoreError('Mode reset tidak dapat dipakai: riwayat gaji, absensi, insentif, atau inventaris karyawan akan ikut terhapus dan tidak ada di backup. Gunakan mode Timpa. Tidak ada data yang diubah.');
          }
        }
      }

      // 1. If mode is RESET, delete old records in reverse order
      if (mode === 'reset') try {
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
      } catch (err) {
        // Tickets, vouchers and the like are not in a backup: deleting them to
        // make room would lose them for good.
        if (!isStillReferenced(err)) throw err;
        throw new RestoreError('Mode reset tidak dapat dipakai: data lama masih dirujuk catatan yang tidak ada di backup (misalnya tiket, tagihan, atau voucher). Gunakan mode Timpa. Tidak ada data yang diubah.');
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
        ...when(row, 'syncToken', () => ({ syncToken: row.syncToken || null })),
        ...when(row, 'authMode', () => ({ authMode: row.authMode || 'local' })),
        ...when(row, 'radiusSecret', () => ({ radiusSecret: row.radiusSecret || null })),
        ...when(row, 'nasIpAddress', () => ({ nasIpAddress: row.nasIpAddress || null })),
        ...when(row, 'coaPort', () => ({ coaPort: parseInt(row.coaPort) || 3799 })),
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
        ...when(row, 'fupRateLimit', () => ({ fupRateLimit: row.fupRateLimit || null })),
        ...when(row, 'macLock', () => ({ macLock: row.macLock === 'true' })),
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
        ...when(row, 'phone', () => ({ phone: row.phone || null })),
        ...when(row, 'telegramChatId', () => ({ telegramChatId: row.telegramChatId || null })),
        ...when(row, 'commissionType', () => ({ commissionType: row.commissionType || null, commissionValue: parseFloat(row.commissionValue) || 0, commissionPayout: row.commissionPayout === 'potong' ? 'potong' : 'payroll' })),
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
        // Never exported, so an overwrite must not erase it.
        ...(row.portalPassword ? { portalPassword: row.portalPassword } : {}),
        // Only for customers created anew, see below.
        ...when(row, 'routerSyncPending', () => ({ routerSyncPending: row.routerSyncPending || null })),
        ...when(row, 'clientTokenVersion', () => ({ clientTokenVersion: parseInt(row.clientTokenVersion) || 0 })),
        ...when(row, 'email', () => ({ email: row.email || null })),
        ...when(row, 'telegramChatId', () => ({ telegramChatId: row.telegramChatId || null })),
        ...when(row, 'idType', () => ({ idType: row.idType || null })),
        ...when(row, 'idNumber', () => ({ idNumber: row.idNumber || null })),
        ...when(row, 'billingMode', () => ({ billingMode: row.billingMode || 'FIXED_DATE' })),
        ...when(row, 'billingDayFixed', () => ({ billingDayFixed: parseInt(row.billingDayFixed) || 1 })),
        ...when(row, 'activatedAt', () => ({ activatedAt: row.activatedAt ? new Date(row.activatedAt) : null })),
        ...when(row, 'referralCode', () => ({ referralCode: row.referralCode || null })),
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
        paidById: row.paidById || null,
        paidAmount: row.paidAmount ? parseInt(row.paidAmount) : null,
        method: row.method || null,
        notes: row.notes || null,
        paymentUrl: row.paymentUrl || null,
        paymentToken: row.paymentToken || null,
        externalId: row.externalId || null,
        ...when(row, 'bulkTransactionId', () => ({ bulkTransactionId: row.bulkTransactionId || null })),
        ...when(row, 'discountAmount', () => ({ discountAmount: parseInt(row.discountAmount) || 0 })),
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

      // Links must stay inside this ISP: ids in a file prove nothing.
      const owned = {
        router: new Set<string>(), package: new Set<string>(), customer: new Set<string>(), odp: new Set<string>(),
      };
      const isOwn = async (model: keyof typeof owned, id: unknown): Promise<boolean> => {
        if (typeof id !== 'string' || !id) return false;
        if (owned[model].has(id)) return true;
        const found = (await delegate(tx, model).findUnique({ where: { id }, select: { tenantId: true } }))?.tenantId === user.tenantId;
        if (found) owned[model].add(id);
        return found;
      };

      // ODC/ODP are not part of a backup, so a new server has none of them.
      let unmappedOdp = 0;

      // 2. Process records file by file
      for (const fileItem of filesToProcess) {
        const records = parse(fileItem.content, CSV_OPTIONS);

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
            if (mapped.id === user.id || mapped.role === 'owner' || existingStaff?.role === 'owner') {
              results.skipped++;
              continue;
            }
            // Overwriting an account revokes its sessions.
            if (existingStaff) mapped.tokenVersion = existingStaff.tokenVersion + 1;
          }

          let odpLost = false;
          try {
            const existing = await delegate(tx, modelName).findUnique({ where: { id: mapped.id }, select: { tenantId: true } });
            if (existing && existing.tenantId !== user.tenantId) {
              throw new RestoreError('ID ini milik ISP lain di server yang sama.');
            }
            const skip = !!existing && mode === 'add';
            if (modelName === 'customer' && !skip) {
              if (!(await isOwn('router', mapped.routerId))) throw new RestoreError('router pelanggan ini tidak ada. Sertakan routers.csv.');
              if (!(await isOwn('package', mapped.packageId))) throw new RestoreError('paket pelanggan ini tidak ada. Sertakan packages.csv.');
              if (mapped.odpId && !(await isOwn('odp', mapped.odpId))) {
                odpLost = true;
                // A customer already here keeps the port used today.
                if (existing) {
                  delete mapped.odpId;
                  delete mapped.odpPort;
                } else {
                  mapped.odpId = null;
                  mapped.odpPort = null;
                }
              }
              if (mapped.referralCode) {
                const holder = await tx.customer.findUnique({ where: { referralCode: String(mapped.referralCode) }, select: { id: true } });
                if (holder && holder.id !== mapped.id) delete mapped.referralCode;
              }
            }
            if (modelName === 'invoice' && !skip && !(await isOwn('customer', mapped.customerId))) {
              throw new RestoreError('pelanggan tagihan ini tidak ada. Sertakan customers.csv.');
            }

            let created = false;
            if (!existing) {
              await delegate(tx, modelName).create({ data: mapped });
              results.created++;
              created = true;
            } else if (skip) {
              results.skipped++;
            } else {
              // An existing customer keeps what is true now: an old file must
              // not revive a revoked portal session or forget a router change.
              if (modelName === 'customer') {
                delete mapped.routerSyncPending;
                delete mapped.clientTokenVersion;
              }
              // Without the passwords of the file, an account that is here
              // keeps its own password and stays as active as it is.
              if (modelName === 'staff' && !keepStaffPasswords) {
                delete mapped.passwordHash;
                delete mapped.isActive;
              }
              await delegate(tx, modelName).update({ where: { id: mapped.id }, data: mapped });
              results.updated++;
            }
            if (odpLost) unmappedOdp++;

            // Customer specific post-processing
            // New active subscribers only; suspended and voucher customers owe nothing.
            if (created && autoInvoice && modelName === 'customer' && mapped.status === 'active' && !String(mapped.pppoeUser ?? '').startsWith(HOTSPOT_USER_PREFIX)) {
              newSubscribers.push({ id: mapped.id, packageId: String(mapped.packageId) });
            }
          } catch (err) {
            const where = `Baris ${mapped.id} di ${fileItem.name}`;
            if (isUniqueViolation(err)) throw new RestoreError(`${where} bentrok dengan data yang sudah ada (username, kode referral, atau periode tagihan yang sama). Tidak ada data yang diubah.`);
            if (err instanceof RestoreError) throw new RestoreError(`${where}: ${err.message} Tidak ada data yang diubah.`);
            throw new Error(`${where}: ${errorMessage(err)}`);
          }
        }

        // After all customers: a referrer may come later in the file.
        if (modelName === 'customer') {
          for (const row of records as CsvRow[]) {
            if (!row.id || !row.referredById || !(await isOwn('customer', row.id)) || !(await isOwn('customer', row.referredById))) continue;
            await tx.customer.updateMany({ where: { id: row.id, ...(mode === 'add' ? { referredById: null } : {}) }, data: { referredById: row.referredById } });
          }
        }
      }

      if (unmappedOdp > 0) {
        results.errors.push(`Pemetaan ODP ${unmappedOdp} pelanggan tidak dipulihkan karena ODP-nya tidak ada di sini (ODC/ODP tidak termasuk backup).`);
      }

      // Drafts for the running month. Last, so that a bill in the backup wins.
      if (newSubscribers.length > 0) {
        const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
        const today = zonedParts(new Date(), user.timezone);
        const period = periodOf(today);
        const dueDate = endOfZonedDay(addDays(today, 7), user.timezone);
        for (const c of newSubscribers) {
          if (await tx.invoice.findFirst({ where: { customerId: c.id, period, ...notExtraBill }, select: { id: true } })) continue;
          const pkg = await tx.package.findUniqueOrThrow({ where: { id: c.packageId } });
          const bill = buildInvoiceBreakdown(pkg.price, new Date(), period, billingOptions(tenant));
          await tx.invoice.create({
            data: { tenantId: user.tenantId, customerId: c.id, period, periodKey: period, ...bill, status: 'draft', dueDate },
          });
          results.created++;
        }
      }
    }, { timeout: 10 * 60_000, maxWait: 10_000 }); // thousands of rows take longer than the default 5 s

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
    if (error instanceof RestoreError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error('Restore error:', error);
    return serverError(error, 'api/backup/restore', 'Proses restorasi gagal.');
  }
}
