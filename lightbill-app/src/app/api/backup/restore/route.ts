import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { forbidden, requireAnyStaff } from '@/lib/auth';
import { Action, can, ROLE_RANK, type Role } from '@/lib/permissions';
import { parse } from 'csv-parse/sync';
import AdmZip from 'adm-zip';

export async function POST(request: Request) {
  try {
    const guard = await requireAnyStaff(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    // Restore can overwrite or wipe business data: RESTORE_BACKUP (owner only).
    // Installations without an active owner account fall back to admin, since
    // the default seed data has no owner.
    if (!can(user, Action.RESTORE_BACKUP)) {
      const ownerExists = await prisma.staff.count({
        where: { tenantId: user.tenantId, role: 'owner', isActive: true },
      });
      const isAdminLevel = (ROLE_RANK[user.role as Role] ?? 0) >= ROLE_RANK.admin;
      if (!isAdminLevel || ownerExists > 0 || user.actorType === 'ai-agent') return forbidden();
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;
    const mode = formData.get('mode') as string; // 'add' | 'overwrite' | 'reset'
    const autoInvoice = formData.get('autoInvoice') === 'true';

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    if (!['add', 'overwrite', 'reset'].includes(mode)) {
      return NextResponse.json({ error: 'Invalid restore mode' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let filesToProcess: { name: string; content: string }[] = [];

    if (file.name.endsWith('.zip')) {
      try {
        const zip = new AdmZip(buffer);
        const zipEntries = zip.getEntries();
        for (const entry of zipEntries) {
          if (!entry.isDirectory && entry.entryName.endsWith('.csv')) {
            filesToProcess.push({
              name: entry.entryName,
              content: entry.getData().toString('utf8'),
            });
          }
        }
      } catch (err: any) {
        return NextResponse.json({ error: 'Failed to parse ZIP file: ' + err.message }, { status: 400 });
      }
    } else if (file.name.endsWith('.csv')) {
      filesToProcess.push({
        name: file.name,
        content: buffer.toString('utf8'),
      });
    } else {
      return NextResponse.json({ error: 'Unsupported file format. Please upload .zip or .csv file' }, { status: 400 });
    }

    // Staff import is disabled until it can validate roles and password hashes
    // (security remediation phase 1, item P1-8).
    if (filesToProcess.some(f => f.name.toLowerCase().split('/').pop() === 'staff.csv')) {
      return NextResponse.json(
        { error: 'Impor data staf (staff.csv) dinonaktifkan sementara. Hapus staff.csv dari file backup lalu ulangi.' },
        { status: 400 }
      );
    }

    if (filesToProcess.length === 0) {
      return NextResponse.json({ error: 'No valid CSV files found to restore' }, { status: 400 });
    }

    // Sort files in dependency order
    const orderOfExecution = ['routers.csv', 'packages.csv', 'staff.csv', 'customers.csv', 'invoices.csv', 'expenses.csv'];
    filesToProcess.sort((a, b) => {
      const idxA = orderOfExecution.indexOf(a.name.toLowerCase());
      const idxB = orderOfExecution.indexOf(b.name.toLowerCase());
      // Unknown files go to the end
      const valA = idxA === -1 ? 99 : idxA;
      const valB = idxB === -1 ? 99 : idxB;
      return valA - valB;
    });

    const results: any = {
      success: true,
      processedFiles: [] as string[],
      created: 0,
      updated: 0,
      skipped: 0,
      deleted: 0,
      errors: [] as string[],
    };

    // Run the entire import within a single transaction
    await prisma.$transaction(async (tx: any) => {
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
      const mapRouter = (row: any) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        name: row.name,
        host: row.host,
        port: parseInt(row.port) || 443,
        username: row.username,
        password: row.password,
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

      const mapPackage = (row: any) => ({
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

      const mapStaff = (row: any) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        name: row.name,
        username: row.username,
        passwordHash: row.passwordHash,
        role: row.role || 'admin',
        avatar: row.avatar || null,
        isActive: row.isActive !== 'false',
        createdAt: row.createdAt ? new Date(row.createdAt) : undefined,
        updatedAt: row.updatedAt ? new Date(row.updatedAt) : undefined,
      });

      const mapCustomer = (row: any) => ({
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

      const mapInvoice = (row: any) => ({
        id: row.id || undefined,
        tenantId: user.tenantId,
        customerId: row.customerId,
        period: row.period,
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

      const mapExpense = (row: any) => ({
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

        const nameLower = fileItem.name.toLowerCase();
        let modelName = '';
        let mapFn: (row: any) => any;

        if (nameLower.includes('router')) {
          modelName = 'router';
          mapFn = mapRouter;
        } else if (nameLower.includes('package')) {
          modelName = 'package';
          mapFn = mapPackage;
        } else if (nameLower.includes('staff')) {
          modelName = 'staff';
          mapFn = mapStaff;
        } else if (nameLower.includes('customer')) {
          modelName = 'customer';
          mapFn = mapCustomer;
        } else if (nameLower.includes('invoice')) {
          modelName = 'invoice';
          mapFn = mapInvoice;
        } else if (nameLower.includes('expense')) {
          modelName = 'expense';
          mapFn = mapExpense;
        } else {
          results.errors.push(`File diabaikan: ${fileItem.name} (tidak dikenal)`);
          continue;
        }

        results.processedFiles.push(fileItem.name);

        for (const record of records) {
          const mapped = mapFn(record);
          if (!mapped.id) {
            results.errors.push(`Baris tanpa ID dilewati di ${fileItem.name}`);
            continue;
          }

          // In Staff module, do not touch currently logged-in user
          if (modelName === 'staff' && mapped.id === user.id) {
            results.skipped++;
            continue;
          }

          try {
            if (mode === 'add') {
              const exists = await (tx as any)[modelName].findUnique({
                where: { id: mapped.id },
              });
              if (!exists) {
                await (tx as any)[modelName].create({ data: mapped });
                results.created++;
              } else {
                results.skipped++;
              }
            } else if (mode === 'overwrite') {
              const exists = await (tx as any)[modelName].findUnique({
                where: { id: mapped.id },
              });
              if (exists) {
                await (tx as any)[modelName].update({
                  where: { id: mapped.id },
                  data: mapped,
                });
                results.updated++;
              } else {
                await (tx as any)[modelName].create({ data: mapped });
                results.created++;
              }
            } else if (mode === 'reset') {
              await (tx as any)[modelName].create({ data: mapped });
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
          } catch (err: any) {
            throw new Error(`Gagal memproses baris ID ${mapped.id} di ${fileItem.name}: ${err.message}`);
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

    return NextResponse.json(results);
  } catch (error: any) {
    console.error('Restore error:', error);
    return NextResponse.json({ error: error.message || 'Restore process failed' }, { status: 500 });
  }
}
