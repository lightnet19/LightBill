import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { getServerBaseUrl } from '@/lib/server-url';
import crypto from 'crypto';
import { RSC_IDENTIFIER } from '@/lib/routeros-script';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ routerId: string }> }
) {
  try {
    const { routerId } = await params;
    const guard = await requireStaff(req, Action.MANAGE_NETWORK);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const router = await prisma.router.findFirst({
      where: { id: routerId, tenantId: user.tenantId },
    });

    if (!router) {
      return Response.json({ error: 'Router tidak ditemukan.' }, { status: 404 });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId },
    });

    // Ambil query parameters
    const searchParams = req.nextUrl.searchParams;
    const lnbHostOverride = searchParams.get('lnbHost')?.trim();
    const isolirList = searchParams.get('isolirList')?.trim() || 'LNB-ISOLIR';
    const proxyPort = searchParams.get('proxyPort')?.trim() || '8080';

    // These values are pasted into RouterOS scripts: accept only safe forms.
    if (!RSC_IDENTIFIER.test(isolirList)) {
      return Response.json({ error: 'Nama address list hanya boleh huruf, angka, "-" atau "_".' }, { status: 400 });
    }
    const port = Number(proxyPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return Response.json({ error: 'Port proxy tidak valid.' }, { status: 400 });
    }

    // Tentukan URL LNB server
    const lnbHost = (lnbHostOverride || getServerBaseUrl(req, tenant)).replace(/\/+$/, '');
    if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~\/-]*)?$/.test(lnbHost)) {
      return Response.json({ error: 'URL server LNB tidak valid.' }, { status: 400 });
    }

    // Jika router belum punya syncToken, buat secara otomatis
    let syncToken = router.syncToken;
    if (!syncToken) {
      syncToken = crypto.randomBytes(16).toString('hex');
      await prisma.router.update({
        where: { id: routerId },
        data: { syncToken },
      });
    }


    const scripts = [
      {
        id: 'pppoe_profile',
        title: '1. PPPoE Profile Setup',
        description: 'Membuat Profile PPPoE khusus "isolir" dengan limitasi bandwidth rendah (64k/64k) dan ditandai dengan Address List agar masuk ke sistem filter.',
        code: `/ppp profile add name="isolir" rate-limit="64k/64k" address-list="${isolirList}" comment="LNB-Isolir"`,
      },
      {
        id: 'web_proxy',
        title: '2. Web Proxy Redirect',
        description: 'Mengaktifkan Web Proxy internal MikroTik dan menambahkan rule akses agar semua domain di-redirect ke halaman tagihan LNB (kecuali IP/Domain server LNB itu sendiri agar halaman login/pembayaran bisa diakses).',
        code: `/ip proxy set enabled=yes port=${proxyPort}
/ip proxy access add action=allow dst-host="${new URL(lnbHost).hostname}" comment="Allow LNB domain"
/ip proxy access add action=allow dst-host="*xendit*" comment="Allow payment gateway"
/ip proxy access add action=allow dst-host="*midtrans*" comment="Allow payment gateway"
/ip proxy access add action=allow dst-host="*sumopod*" comment="Allow payment gateway"
/ip proxy access add action=deny redirect-to="${lnbHost}/isolir" dst-port=80 comment="Redirect to LNB Isolir Page"`,
      },
      {
        id: 'web_proxy_nat',
        title: '3. Web Proxy DST-NAT Redirect',
        description: 'Membuat rule DST-NAT untuk menangkap trafik HTTP (port 80) dari pelanggan yang masuk ke dalam Address List isolir dan membelokkannya ke Web Proxy lokal.',
        code: `/ip firewall nat add chain=dstnat action=redirect to-ports=${proxyPort} protocol=tcp dst-port=80 src-address-list="${isolirList}" comment="LNB Redirect Isolir to Web Proxy"`,
      },
      {
        id: 'dhcp_sched',
        title: '4. DHCP / Static IP Sync Scheduler',
        description: 'Membuat Scheduler otomatis yang berjalan setiap 5 menit untuk mengambil daftar IP DHCP/Static yang terisolir dari server LNB dan menyinkronkannya ke Address List MikroTik.',
        code: `/system scheduler add name="lnb-isolir-sync" interval=5m start-time=startup on-event={
  /tool fetch url="${lnbHost}/api/routers/${routerId}/sync-isolir?token=${syncToken}" dst-path="lnb-sync.rsc" keep-result=yes;
  :delay 2s;
  :if ([/file find name="lnb-sync.rsc"] != "") do={
    /import file-name="lnb-sync.rsc";
    /file remove "lnb-sync.rsc";
    /log info "LNB Isolir List successfully synchronized";
  } else={
    /log warning "LNB Sync file not found or failed to fetch";
  }
}`,
      },
      {
        id: 'hotspot_mac_lock',
        title: '5. Hotspot MAC Lock Script (User Profile)',
        description: 'Tempelkan skrip ini ke dalam event "On Login" di User Profile Hotspot Anda (IP > Hotspot > User Profiles > Profil Anda > Script > On Login). Skrip ini akan mendeteksi metadata "macLock: true" pada komentar voucher dan mengunci voucher tersebut ke MAC address perangkat pertama yang login.',
        code: `:local uComment [/ip hotspot user get [find name=$user] comment];
:if ($uComment ~ "macLock: true") do={
  :local activeSession [/ip hotspot active find where user=$user];
  :if ([:len $activeSession] > 0) do={
    :local macAddress [/ip hotspot active get $activeSession mac-address];
    :local uMac [/ip hotspot user get [find name=$user] mac-address];
    :if ($uMac = "00:00:00:00:00:00" || $uMac = "" || [:len $uMac] = 0) do={
      /ip hotspot user set [find name=$user] mac-address=$macAddress;
      /log info "LNB MAC Lock: User '$user' successfully locked to MAC '$macAddress'";
    }
  }
}`,
      },
      {
        id: 'pppoe_session_webhook',
        title: '6. PPPoE Session History (On-Up / On-Down)',
        description: 'Mengirim event login/logout PPPoE ke LNB untuk riwayat sesi pelanggan. Ganti "default" dengan nama PPP profile pelanggan Anda. Token pada URL wajib; tanpa token yang cocok, LNB menolak event.',
        code: `/ppp profile set [find name="default"] on-up={
  /tool fetch url="${lnbHost}/api/routers/${routerId}/webhook/session?token=${syncToken}" http-method=post http-data=("action=up&username=" . $user . "&ip=" . $"remote-address" . "&mac=" . $"caller-id") keep-result=no;
} on-down={
  /tool fetch url="${lnbHost}/api/routers/${routerId}/webhook/session?token=${syncToken}" http-method=post http-data=("action=down&username=" . $user) keep-result=no;
}`,
      },
    ];

    return Response.json({
      routerName: router.name,
      version: router.version,
      lnbHost,
      scripts,
    });
  } catch (error) {
    console.error('[Setup Guide API Error]:', error);
    return Response.json({ error: 'Terjadi kesalahan pada server.' }, { status: 500 });
  }
}
