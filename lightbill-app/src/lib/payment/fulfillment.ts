import prisma from '../prisma';
import { getRouterClient } from '../mikrotik';
import { sendNotification, sendDirectNotification } from '../notification-service';
import { unlockReferralRewards } from '../referral-service';

function generateRandomString(length: number): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export interface FulfillPaymentParams {
  externalId: string;
  gateway: string;
  paymentType: string;
  paymentToken: string;
}

export async function fulfillPayment(params: FulfillPaymentParams) {
  const { externalId, gateway, paymentType, paymentToken } = params;

  // Find all invoices in our database by externalId
  const invoices = await prisma.invoice.findMany({
    where: { externalId },
    include: {
      customer: {
        include: {
          router: true,
          package: true
        }
      },
      tenant: true
    }
  });

  if (invoices.length === 0) {
    console.warn(`[Payment Fulfillment Warn] Tagihan dengan external ID "${externalId}" tidak ditemukan.`);
    return { success: false, error: 'Tagihan tidak ditemukan.' };
  }

  const invoice = invoices[0];
  const tenant = invoice.tenant;

  // Update transaction status if it exists in PaymentTransaction
  const matchingTx = await prisma.paymentTransaction.findFirst({
    where: { externalRef: externalId }
  });
  if (matchingTx && matchingTx.status !== 'paid') {
    await prisma.paymentTransaction.update({
      where: { id: matchingTx.id },
      data: {
        status: 'paid',
        paidAt: new Date()
      }
    });
  }

  // If already marked as paid, return early to avoid double execution
  if (invoice.status === 'lunas') {
    return { success: true, message: 'Tagihan sudah berstatus lunas sebelumnya.' };
  }

  // Intercept Hotspot Voucher Purchases
  if (invoice.notes && invoice.notes.startsWith('HOTSPOT_VOUCHER:')) {
    const [_, packageId, phone, routerId] = invoice.notes.split(':');
    
    const pkg = await prisma.package.findUnique({
      where: { id: packageId }
    });
    
    if (!pkg) {
      console.error('[Fulfillment Hotspot Error] Paket hotspot tidak ditemukan.');
      return { success: false, error: 'Paket hotspot tidak ditemukan.' };
    }

    // Generate VoucherBatch
    const batch = await prisma.voucherBatch.create({
      data: {
        tenantId: tenant.id,
        routerId: routerId,
        packageId: packageId,
        name: `WA-HOT-${phone}`,
        profileName: pkg.profileName,
        price: pkg.price,
        qty: 1,
        comment: invoice.id
      }
    });

    // Generate random voucher username/password
    const randPart = generateRandomString(6);
    const username = `LN-${randPart}`;
    const password = username; // VC mode (user = pass)

    // Create Voucher
    await prisma.voucher.create({
      data: {
        tenantId: tenant.id,
        batchId: batch.id,
        username,
        password,
        status: 'active'
      }
    });

    // Provision voucher to MikroTik Hotspot
    const router = await prisma.router.findUnique({
      where: { id: routerId }
    });
    if (router) {
      try {
        const client = getRouterClient(router);
        const isMacLocked = pkg.macLock ?? false;
        const userComment = isMacLocked
          ? (invoice.id ? `macLock: true, ${invoice.id}` : 'macLock: true')
          : (invoice.id || undefined);

        let limitUptime: string | undefined = undefined;
        if (pkg.validDays) {
          limitUptime = `${pkg.validDays}d`;
        }

        await client.createHotspotUser({
          name: username,
          password: password,
          profile: pkg.profileName,
          comment: userComment,
          limitUptime: limitUptime,
        });
      } catch (err: any) {
        console.error('[Fulfillment Hotspot MikroTik Error]', err);
      }
    }

    // Update Invoice status to Lunas
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        status: 'lunas',
        paidDate: new Date(),
        paidAmount: invoice.amount,
        method: paymentType,
        notes: `Bayar hotspot otomatis via ${gateway.toUpperCase()} (${paymentType})`
      }
    });

    await unlockReferralRewards(invoice.id);

    // Send WhatsApp receipt and voucher code
    if (phone) {
      const waMessage = `🎟️ *KODE VOUCHER HOTSPOT LIGHT.BILL*\n\nHalo Kak,\n\nTerima kasih! Pembayaran online Anda sebesar *Rp ${pkg.price.toLocaleString('id-ID')}* telah berhasil kami terima.\n\nBerikut rincian voucher internet Anda:\n\n• *KODE VOUCHER:* *${username}*\n• *Masa Aktif:* ${pkg.validDays || 1} Hari\n• *Kecepatan:* ${pkg.speed || 'Up to 10 Mbps'}\n• *Paket:* ${pkg.name}\n\n_Masukkan kode voucher di atas ke dalam halaman portal masuk hotspot Anda._\n\nSelamat menikmati koneksi internet super cepat!\n*Light.Bill*`;
      
      sendDirectNotification(tenant.id, { phone }, {
        subject: 'KODE VOUCHER HOTSPOT LIGHT.BILL',
        text: waMessage
      }).catch(err => {
        console.error('[Fulfillment Hotspot Notification Receipt Error]', err);
      });
    }

    // Log Activity
    await prisma.activityLog.create({
      data: {
        tenantId: tenant.id,
        action: 'hotspot_voucher_webhook',
        detail: `Voucher ${username} berhasil diterbitkan via pembayaran ${gateway.toUpperCase()} untuk +${phone}`
      }
    });

    return {
      success: true,
      message: 'Status tagihan diperbarui, voucher hotspot berhasil diterbitkan, dan dikirim via WhatsApp!',
      voucher: username
    };
  }

  // 1. Update all unpaid invoices in Database
  const unpaidInvoices = invoices.filter((inv: any) => inv.status !== 'lunas');
  for (const inv of unpaidInvoices) {
    await prisma.invoice.update({
      where: { id: inv.id },
      data: {
        status: 'lunas',
        paidDate: new Date(),
        paidAmount: inv.totalAmount ?? inv.amount,
        method: paymentType,
        notes: `Bayar otomatis via ${gateway.toUpperCase()} (${paymentType})`
      }
    });
    await unlockReferralRewards(inv.id);
  }

  const customer = invoice.customer;

  // 2. Automate PPPoE Profile Reactivation on MikroTik if Customer has no remaining unpaid invoices and is not temporarily suspended
  let mikrotikReactivationStatus = 'skipped_not_isolir';
  
  if (customer.status === 'isolir') {
    const remainingUnpaid = await prisma.invoice.count({
      where: {
        customerId: customer.id,
        status: { in: ['terbit', 'jatuh_tempo'] }
      }
    });

    if (remainingUnpaid === 0 && customer.suspendType !== 'sementara') {
      // Re-enable/re-activate customer in SQLite DB
      await prisma.customer.update({
        where: { id: customer.id },
        data: { status: 'active' }
      });

      if (customer.pppoeUser && customer.router && customer.package) {
        try {
          const client = getRouterClient(customer.router);
          
          // Reactivate profile back to high-speed package profile name
          const success = await client.updatePPPoESecret(customer.pppoeUser, {
            profile: customer.package.profileName || 'default',
            disabled: false
          });

          if (success) {
            // Disconnect current active connection to force immediate dial-in with the active speed profile
            await client.removePPPoEActiveConnection(customer.pppoeUser);
            mikrotikReactivationStatus = 'success';
            console.log(`[MikroTik Provisioning] PPPoE User "${customer.pppoeUser}" berhasil direaktivasi secara otomatis.`);
          } else {
            mikrotikReactivationStatus = 'failed_router_rejection';
            console.error(`[MikroTik Provisioning] Router menolak reaktivasi untuk user "${customer.pppoeUser}".`);
          }
        } catch (routerErr: any) {
          mikrotikReactivationStatus = `failed_error: ${routerErr.message || routerErr}`;
          console.error(`[MikroTik Provisioning Exception] Gagal reaktivasi PPPoE di MikroTik:`, routerErr);
        }
      }
    } else {
      if (remainingUnpaid > 0) {
        mikrotikReactivationStatus = 'skipped_has_remaining_tunggakan';
      } else if (customer.suspendType === 'sementara') {
        mikrotikReactivationStatus = 'skipped_suspended_temporarily';
      }
    }
  }

  // 3. Dispatch Automated WhatsApp Invoice Receipt (Proof of Payment)
  if (customer.phone) {
    const periodNames = invoices.map((inv: any) => inv.period).join(', ');
    const totalAmountPaid = invoices.reduce((sum: number, inv: any) => sum + (inv.totalAmount ?? inv.amount), 0);
    
    let statusNotes = '';
    if (mikrotikReactivationStatus === 'success') {
      statusNotes = '🚀 _Layanan internet Anda telah diaktifkan kembali secara otomatis dalam real-time! Silakan cek koneksi Anda._';
    } else if (mikrotikReactivationStatus === 'skipped_has_remaining_tunggakan') {
      statusNotes = '⚠️ _Pembayaran berhasil diverifikasi, namun Anda masih memiliki tunggakan lain yang belum lunas. Layanan internet Anda akan tetap terisolir sampai seluruh tunggakan dilunasi._';
    } else if (mikrotikReactivationStatus === 'skipped_suspended_temporarily') {
      statusNotes = '⏸️ _Status Anda saat ini sedang Ditangguhkan (Berhenti Sementara). Hubungi admin jika ingin mengaktifkan kembali layanan._';
    } else {
      statusNotes = '📡 _Status internet Anda telah diperbarui._';
    }

    const waMessage = `📢 *TANDA TERIMA PEMBAYARAN LIGHT.BILL*\n\nHalo Kak *${customer.name}*,\n\nTerima kasih! Pembayaran online Anda telah terverifikasi sukses secara otomatis.\n\nBerikut adalah rincian kwitansi pembayaran Anda:\n\n• *Periode:* ${periodNames}\n• *Jumlah Bayar:* Rp ${totalAmountPaid.toLocaleString('id-ID')}\n• *Metode:* ${gateway.toUpperCase()} (${paymentType})\n• *Status:* *LUNAS*\n\n${statusNotes}\n\nTerima kasih telah menjadi pelanggan setia kami!\n*Light.Bill*`;

    sendNotification(customer.id, {
      subject: 'TANDA TERIMA PEMBAYARAN LIGHT.BILL',
      text: waMessage
    }).catch((err: any) => {
      console.error('[Fulfillment Auto-Notification Receipt Error]', err);
    });
  }

  // 4. Log Activity
  const unpaidIds = unpaidInvoices.map((inv: any) => inv.id).join(', ');
  await prisma.activityLog.create({
    data: {
      tenantId: tenant.id,
      action: 'payment_webhook_settled',
      detail: `Tagihan [${unpaidIds}] LUNAS via Webhook ${gateway.toUpperCase()}. Reaktivasi MikroTik: ${mikrotikReactivationStatus}.`
    }
  });

  return {
    success: true,
    message: 'Status tagihan diperbarui, MikroTik sinkron, & bukti pembayaran WhatsApp terkirim!',
    mikrotik: mikrotikReactivationStatus
  };
}
