import { COMMISSION_BASES, commissionBasisOf } from '@/lib/commission';
import { isCountry } from '@/lib/countries';
import { isCurrency } from '@/lib/money';
import { isLanguage } from '@/lib/i18n';
import { gatewayAccepts, hasAmounts } from '@/lib/tenant-currency';
import { moveTimezone } from '@/lib/move-timezone';
import { loadWhatsAppSettings } from '@/lib/whatsapp-engine';
import { isTimezone } from '@/lib/time';
import { localeOf } from '@/lib/tenant-zone';
import type { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { canOwnerAction, requireStaff } from '@/lib/auth';

/** Values the settings UI shows instead of stored secrets ("✏️ DIISI/Tersimpan (KUNCI DIKUNCI)"). */
const isMaskedSecret = (v: unknown) => typeof v === 'string' && v.includes('(KUNCI DIKUNCI)');
import { Action } from '@/lib/permissions';
import { auditSecurity } from '@/lib/audit';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_SETTINGS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId }
    });

    if (!tenant) {
      return Response.json({ error: 'Tenant tidak ditemukan.' }, { status: 404 });
    }

    // Mask the sensitive keys before returning them to client
    let oltAlertAdminPhonesStr = '';
    let oltAlertTechPhonesStr = '';
    try {
      if (tenant.oltAlertAdminPhones) {
        const arr = JSON.parse(tenant.oltAlertAdminPhones);
        if (Array.isArray(arr)) oltAlertAdminPhonesStr = arr.join(', ');
      }
      if (tenant.oltAlertTechPhones) {
        const arr = JSON.parse(tenant.oltAlertTechPhones);
        if (Array.isArray(arr)) oltAlertTechPhonesStr = arr.join(', ');
      }
    } catch {}

    return Response.json({
      id: tenant.id,
      name: tenant.name,
      address: tenant.address,
      phone: tenant.phone,
      ...localeOf(tenant),
      currencyLocked: await hasAmounts(tenant.id),
      paymentGateway: tenant.paymentGateway,
      midtransClientKey: tenant.midtransClientKey,
      midtransServerKey: tenant.midtransServerKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      midtransIsProduction: tenant.midtransIsProduction,
      xenditApiKey: tenant.xenditApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      xenditCallbackToken: tenant.xenditCallbackToken ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      tripayApiKey: tenant.tripayApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      tripayPrivateKey: tenant.tripayPrivateKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      tripayMerchantCode: tenant.tripayMerchantCode || '',
      tripayIsProduction: tenant.tripayIsProduction,
      duitkuMerchantCode: tenant.duitkuMerchantCode || '',
      duitkuApiKey: tenant.duitkuApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      duitkuIsProduction: tenant.duitkuIsProduction,
      sumopodApiKey: tenant.sumopodApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      sumopodWebhookSecret: tenant.sumopodWebhookSecret ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      sumopodIsProduction: tenant.sumopodIsProduction,
      slug: tenant.slug,
      chargeFeeToCustomer: tenant.chargeFeeToCustomer,
      manualTransferInfo: tenant.manualTransferInfo || '',
      ocrSpaceApiKey: tenant.ocrSpaceApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      enablePPN: tenant.enablePPN,
      ppnRate: tenant.ppnRate,
      ppnType: tenant.ppnType,
      billUsageOnStop: tenant.billUsageOnStop,
      graceReconnects: tenant.graceReconnects,
      adminCancelPayment: tenant.adminCancelPayment,
      commissionBasis: commissionBasisOf(tenant.commissionBasis),
      enableAdminFee: tenant.enableAdminFee,
      adminFeeType: tenant.adminFeeType,
      adminFeeValue: tenant.adminFeeValue,
      oltAlertEnabled: tenant.oltAlertEnabled,
      oltAlertThresholdWarn: tenant.oltAlertThresholdWarn,
      oltAlertThresholdCrit: tenant.oltAlertThresholdCrit,
      oltAlertAdminPhones: oltAlertAdminPhonesStr,
      oltAlertTechPhones: oltAlertTechPhonesStr,
      oltHistoryRetentionDays: tenant.oltHistoryRetentionDays,
      requireAdminApproval: tenant.requireAdminApproval,
      clientLoginOtp: tenant.clientLoginOtp,
      requireAdminTotp: tenant.requireAdminTotp,
      requireAssetHandover: tenant.requireAssetHandover,
      notificationRouting: tenant.notificationRouting,
      telegramBotToken: tenant.telegramBotToken ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      telegramBotName: tenant.telegramBotName,
      emailProvider: tenant.emailProvider,
      emailFromAddress: tenant.emailFromAddress,
      emailSmtpHost: tenant.emailSmtpHost,
      emailSmtpPort: tenant.emailSmtpPort,
      emailSmtpUser: tenant.emailSmtpUser,
      emailSmtpPass: tenant.emailSmtpPass ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      resendApiKey: tenant.resendApiKey ? '✏️ DIISI (KUNCI DIKUNCI)' : '',
      referralEnabled: tenant.referralEnabled,
      referralRewardType: tenant.referralRewardType,
      referralRewardValue: tenant.referralRewardValue,
      referralRefereeRewardEnabled: tenant.referralRefereeRewardEnabled,
      referralRefereeRewardType: tenant.referralRefereeRewardType,
      referralRefereeRewardValue: tenant.referralRefereeRewardValue
    });

  } catch {
    return Response.json({ error: 'Gagal mengambil data pengaturan.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_SETTINGS);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const body = await req.json();
    const {
      name,
      address,
      phone,
      timezone,
      country,
      currency,
      language,
      paymentGateway,
      midtransClientKey,
      midtransServerKey,
      midtransIsProduction,
      xenditApiKey,
      xenditCallbackToken,
      tripayApiKey,
      tripayPrivateKey,
      tripayMerchantCode,
      tripayIsProduction,
      duitkuMerchantCode,
      duitkuApiKey,
      duitkuIsProduction,
      sumopodApiKey,
      sumopodWebhookSecret,
      sumopodIsProduction,
      chargeFeeToCustomer,
      manualTransferInfo,
      ocrSpaceApiKey,
      enablePPN,
      ppnRate,
      ppnType,
      billUsageOnStop,
      graceReconnects,
      adminCancelPayment,
      commissionBasis,
      enableAdminFee,
      adminFeeType,
      adminFeeValue,
      oltAlertEnabled,
      oltAlertThresholdWarn,
      oltAlertThresholdCrit,
      oltAlertAdminPhones,
      oltAlertTechPhones,
      oltHistoryRetentionDays,
      requireAdminApproval,
      clientLoginOtp,
      requireAdminTotp,
      requireAssetHandover,
      notificationRouting,
      telegramBotToken,
      telegramBotName,
      emailProvider,
      emailFromAddress,
      emailSmtpHost,
      emailSmtpPort,
      emailSmtpUser,
      emailSmtpPass,
      resendApiKey,
      referralEnabled,
      referralRewardType,
      referralRewardValue,
      referralRefereeRewardEnabled,
      referralRefereeRewardType,
      referralRefereeRewardValue
    } = body;

    // Refuse amounts that would produce negative or absurd bills.
    const limits: [unknown, string, number][] = [
      [ppnRate, 'Tarif PPN', 100],
      [adminFeeValue, 'Biaya admin', adminFeeType === 'percent' ? 100 : 100_000_000],
      [referralRewardValue, 'Bonus referral', 100_000_000],
      [referralRefereeRewardValue, 'Bonus pelanggan baru', 100_000_000],
    ];
    for (const [value, label, max] of limits) {
      if (value === undefined || value === null || value === '') continue;
      if (!(Number(value) >= 0 && Number(value) <= max)) {
        return Response.json({ error: `${label} harus berupa angka antara 0 dan ${max.toLocaleString('id-ID')}.` }, { status: 400 });
      }
    }
    if (oltHistoryRetentionDays !== undefined && !(parseInt(oltHistoryRetentionDays) >= 1)) {
      return Response.json({ error: 'Lama penyimpanan riwayat ONT minimal 1 hari.' }, { status: 400 });
    }
    if (typeof manualTransferInfo === 'string' && manualTransferInfo.length > 500) {
      return Response.json({ error: 'Rekening transfer manual maksimal 500 karakter.' }, { status: 400 });
    }
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return Response.json({ error: 'Nama ISP wajib diisi.' }, { status: 400 });
    }

    if (timezone !== undefined && !isTimezone(timezone)) {
      return Response.json({ error: 'Zona waktu tidak dikenal.' }, { status: 400 });
    }

    if (language !== undefined && !isLanguage(language)) {
      return Response.json({ error: 'Bahasa tidak dikenal.' }, { status: 400 });
    }
    if (country !== undefined && !isCountry(country)) {
      return Response.json({ error: 'Negara tidak dikenal.' }, { status: 400 });
    }
    if (currency !== undefined && !isCurrency(currency)) {
      return Response.json({ error: 'Mata uang tidak dikenal.' }, { status: 400 });
    }
    const newCurrency = currency !== undefined && currency !== user.currency;
    if (newCurrency && await hasAmounts(user.tenantId)) {
      return Response.json({ error: 'Mata uang tidak bisa diganti karena sudah ada paket atau transaksi dalam mata uang yang lama.' }, { status: 409 });
    }
    const gateway = paymentGateway ?? (await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { paymentGateway: true } })).paymentGateway;
    if (!gatewayAccepts(gateway, currency ?? user.currency)) {
      return Response.json({ error: `Payment gateway online hanya menerima Rupiah. Untuk ${currency ?? user.currency}, pilih "Tidak Menggunakan".` }, { status: 400 });
    }

    // Build update object dynamically to avoid wiping keys if not provided / unchanged
    const updateData: Prisma.TenantUpdateInput & Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (address !== undefined) updateData.address = address;
    if (phone !== undefined) updateData.phone = phone;
    if (country !== undefined) updateData.country = country;
    if (language !== undefined) updateData.language = language;
    if (newCurrency) updateData.currency = currency;
    // Saving the form as it is leaves an ISP on the server's default.
    const newZone = timezone !== undefined && timezone !== user.timezone;
    if (paymentGateway !== undefined) updateData.paymentGateway = paymentGateway;
    if (midtransClientKey !== undefined) updateData.midtransClientKey = midtransClientKey;
    if (midtransIsProduction !== undefined) updateData.midtransIsProduction = midtransIsProduction;
    if (tripayIsProduction !== undefined) updateData.tripayIsProduction = tripayIsProduction === true;
    if (duitkuIsProduction !== undefined) updateData.duitkuIsProduction = duitkuIsProduction === true;
    if (sumopodIsProduction !== undefined) updateData.sumopodIsProduction = sumopodIsProduction === true;
    if (tripayMerchantCode !== undefined) updateData.tripayMerchantCode = tripayMerchantCode;
    if (duitkuMerchantCode !== undefined) updateData.duitkuMerchantCode = duitkuMerchantCode;
    if (chargeFeeToCustomer !== undefined) updateData.chargeFeeToCustomer = chargeFeeToCustomer;
    if (typeof manualTransferInfo === 'string') updateData.manualTransferInfo = manualTransferInfo.trim() || null;
    if (enablePPN !== undefined) updateData.enablePPN = enablePPN;
    if (ppnRate !== undefined) updateData.ppnRate = parseFloat(ppnRate) || 0;
    if (ppnType !== undefined) updateData.ppnType = ppnType;
    if (typeof billUsageOnStop === 'boolean') updateData.billUsageOnStop = billUsageOnStop;
    if (typeof graceReconnects === 'boolean') updateData.graceReconnects = graceReconnects;
    // Who may undo money is the owner's decision; others save the form without changing it.
    if (typeof adminCancelPayment === 'boolean' && user.role === 'owner') updateData.adminCancelPayment = adminCancelPayment;
    if (COMMISSION_BASES.includes(commissionBasis)) updateData.commissionBasis = commissionBasis;
    if (enableAdminFee !== undefined) updateData.enableAdminFee = enableAdminFee;
    if (adminFeeType !== undefined) updateData.adminFeeType = adminFeeType;
    if (adminFeeValue !== undefined) updateData.adminFeeValue = parseFloat(adminFeeValue) || 0;

    if (oltAlertEnabled !== undefined) updateData.oltAlertEnabled = oltAlertEnabled;
    if (oltAlertThresholdWarn !== undefined) updateData.oltAlertThresholdWarn = parseFloat(oltAlertThresholdWarn) || -26.0;
    if (oltAlertThresholdCrit !== undefined) updateData.oltAlertThresholdCrit = parseFloat(oltAlertThresholdCrit) || -28.0;
    if (oltHistoryRetentionDays !== undefined) updateData.oltHistoryRetentionDays = parseInt(oltHistoryRetentionDays) || 30;
    if (requireAdminApproval !== undefined) updateData.requireAdminApproval = requireAdminApproval;
    if (clientLoginOtp !== undefined) updateData.clientLoginOtp = clientLoginOtp === true;
    // Making 2FA mandatory for owners/admins is an owner decision.
    let totpRequirementChanged = false;
    if (requireAdminTotp !== undefined) {
      const current = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { requireAdminTotp: true } });
      if (current && current.requireAdminTotp !== (requireAdminTotp === true)) {
        if (!(await canOwnerAction(user, Action.MANAGE_PAYMENT_SETTINGS))) {
          return Response.json({ error: 'Hanya owner yang dapat mengubah kewajiban 2FA.' }, { status: 403 });
        }
        updateData.requireAdminTotp = requireAdminTotp === true;
        totpRequirementChanged = true;
      }
    }
    if (requireAssetHandover !== undefined) updateData.requireAssetHandover = requireAssetHandover;

    if (notificationRouting !== undefined) updateData.notificationRouting = notificationRouting;
    if (telegramBotName !== undefined) updateData.telegramBotName = telegramBotName;
    if (emailProvider !== undefined) updateData.emailProvider = emailProvider;
    if (emailFromAddress !== undefined) updateData.emailFromAddress = emailFromAddress;
    if (emailSmtpHost !== undefined) updateData.emailSmtpHost = emailSmtpHost;
    if (emailSmtpPort !== undefined) updateData.emailSmtpPort = emailSmtpPort ? parseInt(emailSmtpPort) : null;
    if (emailSmtpUser !== undefined) updateData.emailSmtpUser = emailSmtpUser;

    if (referralEnabled !== undefined) updateData.referralEnabled = referralEnabled;
    if (referralRewardType !== undefined) updateData.referralRewardType = referralRewardType;
    if (referralRewardValue !== undefined) updateData.referralRewardValue = parseFloat(referralRewardValue) || 0;
    if (referralRefereeRewardEnabled !== undefined) updateData.referralRefereeRewardEnabled = referralRefereeRewardEnabled;
    if (referralRefereeRewardType !== undefined) updateData.referralRefereeRewardType = referralRefereeRewardType;
    if (referralRefereeRewardValue !== undefined) updateData.referralRefereeRewardValue = parseFloat(referralRefereeRewardValue) || 0;

    // Validate referral percentage settings
    if (
      updateData.referralEnabled !== undefined ||
      updateData.referralRewardType !== undefined ||
      updateData.referralRewardValue !== undefined ||
      updateData.referralRefereeRewardEnabled !== undefined ||
      updateData.referralRefereeRewardType !== undefined ||
      updateData.referralRefereeRewardValue !== undefined
    ) {
      const currentTenant = await prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          referralEnabled: true,
          referralRewardType: true,
          referralRewardValue: true,
          referralRefereeRewardEnabled: true,
          referralRefereeRewardType: true,
          referralRefereeRewardValue: true
        }
      });
      if (currentTenant) {
        const finalEnabled = updateData.referralEnabled !== undefined ? updateData.referralEnabled : currentTenant.referralEnabled;
        const finalRewardType = updateData.referralRewardType !== undefined ? updateData.referralRewardType : currentTenant.referralRewardType;
        const finalRewardVal = updateData.referralRewardValue !== undefined ? updateData.referralRewardValue : currentTenant.referralRewardValue;
        const finalRefereeEnabled = updateData.referralRefereeRewardEnabled !== undefined ? updateData.referralRefereeRewardEnabled : currentTenant.referralRefereeRewardEnabled;
        const finalRefereeType = updateData.referralRefereeRewardType !== undefined ? updateData.referralRefereeRewardType : currentTenant.referralRefereeRewardType;
        const finalRefereeVal = updateData.referralRefereeRewardValue !== undefined ? updateData.referralRefereeRewardValue : currentTenant.referralRefereeRewardValue;

        if (finalEnabled) {
          if (finalRewardType === 'percentage' && (Number(finalRewardVal) < 0 || Number(finalRewardVal) > 100)) {
            return Response.json({ error: 'Nilai reward persentase pengajak harus di antara 0% dan 100%.' }, { status: 400 });
          }
          if (finalRefereeEnabled && finalRefereeType === 'percentage' && (Number(finalRefereeVal) < 0 || Number(finalRefereeVal) > 100)) {
            return Response.json({ error: 'Nilai reward persentase pelanggan baru harus di antara 0% dan 100%.' }, { status: 400 });
          }
        }
      }
    }

    if (oltAlertAdminPhones !== undefined) {
      const arr = String(oltAlertAdminPhones ?? '').split(',').map((p: string) => p.trim()).filter(Boolean);
      updateData.oltAlertAdminPhones = JSON.stringify(arr);
    }
    if (oltAlertTechPhones !== undefined) {
      const arr = String(oltAlertTechPhones ?? '').split(',').map((p: string) => p.trim()).filter(Boolean);
      updateData.oltAlertTechPhones = JSON.stringify(arr);
    }

    // Only update keys if they are not the masked placeholder text
    if (midtransServerKey && !isMaskedSecret(midtransServerKey)) {
      updateData.midtransServerKey = midtransServerKey;
    }
    if (xenditApiKey && !isMaskedSecret(xenditApiKey)) {
      updateData.xenditApiKey = xenditApiKey;
    }
    if (xenditCallbackToken && !isMaskedSecret(xenditCallbackToken)) {
      updateData.xenditCallbackToken = xenditCallbackToken;
    }
    if (tripayApiKey !== undefined && !isMaskedSecret(tripayApiKey)) {
      updateData.tripayApiKey = tripayApiKey || null;
    }
    if (tripayPrivateKey !== undefined && !isMaskedSecret(tripayPrivateKey)) {
      updateData.tripayPrivateKey = tripayPrivateKey || null;
    }
    if (duitkuApiKey !== undefined && !isMaskedSecret(duitkuApiKey)) {
      updateData.duitkuApiKey = duitkuApiKey || null;
    }
    if (sumopodApiKey !== undefined && !isMaskedSecret(sumopodApiKey)) {
      updateData.sumopodApiKey = String(sumopodApiKey ?? '').trim() || null;
    }
    if (sumopodWebhookSecret !== undefined && !isMaskedSecret(sumopodWebhookSecret)) {
      updateData.sumopodWebhookSecret = String(sumopodWebhookSecret ?? '').trim() || null;
    }
    if (ocrSpaceApiKey !== undefined && !isMaskedSecret(ocrSpaceApiKey)) {
      updateData.ocrSpaceApiKey = ocrSpaceApiKey || null;
    }

    if (telegramBotToken !== undefined && !isMaskedSecret(telegramBotToken)) {
      updateData.telegramBotToken = telegramBotToken || null;
      // Belongs to the previous bot; cleared so that a failed registration is tried again.
      updateData.telegramWebhookSecret = null;
    }
    if (emailSmtpPass !== undefined && !isMaskedSecret(emailSmtpPass)) {
      updateData.emailSmtpPass = emailSmtpPass || null;
    }
    if (resendApiKey !== undefined && !isMaskedSecret(resendApiKey)) {
      updateData.resendApiKey = resendApiKey || null;
    }

    // Payment-gateway settings decide where customer money goes: owner only
    // (or admin while no owner account exists).
    const PAYMENT_FIELDS = ['paymentGateway', 'midtransClientKey', 'midtransServerKey', 'midtransIsProduction',
      'xenditApiKey', 'xenditCallbackToken', 'tripayApiKey', 'tripayPrivateKey', 'tripayMerchantCode', 'tripayIsProduction',
      'duitkuMerchantCode', 'duitkuApiKey', 'duitkuIsProduction', 'chargeFeeToCustomer', 'manualTransferInfo',
      'sumopodApiKey', 'sumopodWebhookSecret', 'sumopodIsProduction'];
    const before = await prisma.tenant.findUnique({ where: { id: user.tenantId } });
    // The form sends an empty string for a field that was never filled in.
    const paymentChanged = PAYMENT_FIELDS.some((f) => updateData[f] !== undefined && ((before as Record<string, unknown> | null)?.[f] ?? '') !== (updateData[f] ?? '')
    );
    if (paymentChanged && !(await canOwnerAction(user, Action.MANAGE_PAYMENT_SETTINGS))) {
      return Response.json(
        { error: 'Hanya owner yang dapat mengubah pengaturan payment gateway dan rekening transfer.' },
        { status: 403 }
      );
    }

    if (newCurrency) {
      // Fixed amounts in the old currency mean something else in the new one.
      if ((updateData.adminFeeType ?? before?.adminFeeType) !== 'percent') updateData.adminFeeValue = 0;
      if ((updateData.referralRewardType ?? before?.referralRewardType) !== 'percentage') updateData.referralRewardValue = 0;
      if ((updateData.referralRefereeRewardType ?? before?.referralRefereeRewardType) !== 'percentage') updateData.referralRefereeRewardValue = 0;
    }
    if (newZone) await moveTimezone(user.tenantId, user.timezone, timezone);
    const updatedTenant = await prisma.tenant.update({
      where: { id: user.tenantId },
      data: updateData
    });
    if (newZone || newCurrency || updateData.country !== undefined) await loadWhatsAppSettings(user.tenantId); // its daily limit, numbers and prices follow
    if (totpRequirementChanged) {
      await auditSecurity(req, 'settings.require_totp', { tenantId: user.tenantId, staffId: user.id }, updateData.requireAdminTotp ? 'diwajibkan' : 'tidak diwajibkan');
    }
    await auditSecurity(req, paymentChanged ? 'settings.payment' : 'settings.tenant', { tenantId: user.tenantId, staffId: user.id },
      `${newZone ? `zona waktu: ${user.timezone} -> ${timezone}; ` : ''}${newCurrency ? `mata uang: ${user.currency} -> ${currency}; ` : ''}${country !== undefined && country !== user.country ? `negara: ${user.country} -> ${country}; ` : ''}kolom: ${Object.keys(updateData).join(', ').slice(0, 400)}`);

    // A bot without a webhook secret is not registered yet: its token is new, an
    // earlier attempt failed, or it dates from before webhook verification.
    let warning: string | undefined;
    if (updatedTenant.telegramBotToken && !updatedTenant.telegramWebhookSecret) {
      const { setupTelegramWebhook } = await import('@/lib/telegram-engine');
      const { getServerBaseUrl } = await import('@/lib/server-url');
      const registered = await setupTelegramWebhook(user.tenantId, updatedTenant.telegramBotToken, getServerBaseUrl(req, updatedTenant));
      if (!registered) {
        warning = 'Pengaturan tersimpan, tetapi bot Telegram belum terdaftar sehingga pelanggan belum bisa menautkan akun. Periksa token bot dan pastikan alamat server memakai https, lalu simpan lagi.';
      }
    }

    await prisma.activityLog.create({
      data: {
        tenantId: user.tenantId,
        staffId: user.id,
        action: 'tenant_settings_update',
        detail: `Memperbarui profil ISP & konfigurasi OLT / Payment Gateway / Multi-Channel Notifications`
      }
    });

    return Response.json({
      success: true,
      message: 'Pengaturan ISP berhasil diperbarui!',
      warning,
      tenant: {
        id: updatedTenant.id,
        name: updatedTenant.name,
        paymentGateway: updatedTenant.paymentGateway
      }
    });

  } catch (err) {
    console.error('[Tenant Update Error]', err);
    return Response.json({ error: 'Gagal memperbarui data pengaturan.' }, { status: 500 });
  }
}
