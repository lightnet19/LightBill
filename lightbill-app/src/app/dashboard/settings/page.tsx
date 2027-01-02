'use client';

import { useStoredUser } from '@/lib/use-stored-user';
import { useLanguage } from '@/components/LanguageProvider';
import MoneyInput from '@/components/MoneyInput';
import type { Language } from '@/lib/i18n';
import { ispCurrency, moneySymbol, phoneExample, setIspLocale } from '@/lib/isp-money';
import LocaleFields from './LocaleFields';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { 
  Building, 
  CreditCard, 
  Settings, 
  Link as LinkIcon, 
  Check, 
  Sparkles, 
  Cpu, 
  Phone,
  MapPin,
  Lock,
  Globe,
  Database,
  Send,
  Mail,
  Gift
} from 'lucide-react';
import Link from 'next/link';
import { copyText } from '@/lib/clipboard';

interface TenantSettings {
  name: string;
  phone: string;
  address: string;
  paymentGateway: 'none' | 'midtrans' | 'xendit' | 'tripay' | 'duitku' | 'sumopod' | 'simulator';
  midtransClientKey: string;
  midtransServerKey: string;
  midtransIsProduction: boolean;
  xenditApiKey: string;
  xenditCallbackToken: string;
  sumopodApiKey: string;
  sumopodWebhookSecret: string;
  sumopodIsProduction: boolean;
  slug: string;
  tripayApiKey: string;
  tripayPrivateKey: string;
  tripayMerchantCode: string;
  tripayIsProduction: boolean;
  duitkuMerchantCode: string;
  duitkuIsProduction: boolean;
  duitkuApiKey: string;
  chargeFeeToCustomer: boolean;
  ocrSpaceApiKey: string;
  enablePPN: boolean;
  ppnRate: number;
  ppnType: 'inclusive' | 'exclusive';
  manualTransferInfo: string;
  timezone: string;
  country: string;
  currency: string;
  language: Language;
  /** Read only: amounts exist in the current currency. */
  currencyLocked: boolean;
  billUsageOnStop: boolean;
  graceReconnects: boolean;
  adminCancelPayment: boolean;
  commissionBasis: string;
  enableAdminFee: boolean;
  adminFeeType: 'flat' | 'percent';
  adminFeeValue: number;
  oltAlertEnabled: boolean;
  oltAlertThresholdWarn: number;
  oltAlertThresholdCrit: number;
  oltAlertAdminPhones: string;
  oltAlertTechPhones: string;
  oltHistoryRetentionDays: number;
  requireAdminApproval: boolean;
  clientLoginOtp: boolean;
  requireAdminTotp: boolean;
  notificationRouting: 'wa_primary_telegram_fallback' | 'send_all';
  telegramBotToken: string;
  telegramBotName: string;
  emailProvider: 'none' | 'smtp' | 'resend';
  emailFromAddress: string;
  emailSmtpHost: string;
  emailSmtpPort: number | string;
  emailSmtpUser: string;
  emailSmtpPass: string;
  resendApiKey: string;
  referralEnabled: boolean;
  referralRewardType: 'flat' | 'percentage';
  referralRewardValue: number;
  referralRefereeRewardEnabled: boolean;
  referralRefereeRewardType: 'flat' | 'percentage';
  referralRefereeRewardValue: number;
}

export default function SettingsPage() {
  const { t } = useLanguage();
  const user = useStoredUser();
  const [settings, setSettings] = useState<TenantSettings>({
    name: '',
    phone: '',
    address: '',
    paymentGateway: 'none',
    midtransClientKey: '',
    midtransServerKey: '',
    midtransIsProduction: false,
    xenditApiKey: '',
    xenditCallbackToken: '',
    sumopodApiKey: '',
    sumopodWebhookSecret: '',
    sumopodIsProduction: false,
    slug: '',
    tripayApiKey: '',
    tripayPrivateKey: '',
    tripayMerchantCode: '',
    tripayIsProduction: false,
    duitkuMerchantCode: '',
    duitkuIsProduction: false,
    duitkuApiKey: '',
    chargeFeeToCustomer: false,
    ocrSpaceApiKey: '',
    enablePPN: false,
    ppnRate: 11,
    ppnType: 'exclusive',
    manualTransferInfo: '',
    timezone: '',
    country: 'ID',
    currency: 'IDR',
    language: 'id',
    currencyLocked: true,
    billUsageOnStop: true,
    graceReconnects: true,
    adminCancelPayment: false,
    commissionBasis: 'bill',
    enableAdminFee: false,
    adminFeeType: 'flat',
    adminFeeValue: 0,
    oltAlertEnabled: false,
    oltAlertThresholdWarn: -26.0,
    oltAlertThresholdCrit: -28.0,
    oltAlertAdminPhones: '',
    oltAlertTechPhones: '',
    oltHistoryRetentionDays: 30,
    requireAdminApproval: true,
    clientLoginOtp: false,
    requireAdminTotp: false,
    notificationRouting: 'wa_primary_telegram_fallback',
    telegramBotToken: '',
    telegramBotName: '',
    emailProvider: 'none',
    emailFromAddress: '',
    emailSmtpHost: '',
    emailSmtpPort: 587,
    emailSmtpUser: '',
    emailSmtpPass: '',
    resendApiKey: '',
    referralEnabled: false,
    referralRewardType: 'flat',
    referralRewardValue: 0,
    referralRefereeRewardEnabled: false,
    referralRefereeRewardType: 'flat',
    referralRefereeRewardValue: 0
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function fetchSettings() {
      try {
        const res = await apiFetch('/api/tenant');
        const data = await res.json();
        if (data.error) {
          setError(data.error);
        } else {
          setSettings({
            name: data.name || '',
            phone: data.phone || '',
            address: data.address || '',
            paymentGateway: data.paymentGateway || 'none',
            midtransClientKey: data.midtransClientKey || '',
            midtransServerKey: data.midtransServerKey || '',
            midtransIsProduction: !!data.midtransIsProduction,
            xenditApiKey: data.xenditApiKey || '',
            xenditCallbackToken: data.xenditCallbackToken || '',
            sumopodApiKey: data.sumopodApiKey || '',
            sumopodWebhookSecret: data.sumopodWebhookSecret || '',
            sumopodIsProduction: !!data.sumopodIsProduction,
            slug: data.slug || '',
            tripayApiKey: data.tripayApiKey || '',
            tripayPrivateKey: data.tripayPrivateKey || '',
            tripayMerchantCode: data.tripayMerchantCode || '',
            tripayIsProduction: !!data.tripayIsProduction,
            duitkuMerchantCode: data.duitkuMerchantCode || '',
            duitkuIsProduction: !!data.duitkuIsProduction,
            duitkuApiKey: data.duitkuApiKey || '',
            chargeFeeToCustomer: !!data.chargeFeeToCustomer,
            ocrSpaceApiKey: data.ocrSpaceApiKey || '',
            enablePPN: !!data.enablePPN,
            ppnRate: data.ppnRate !== undefined ? Number(data.ppnRate) : 11,
            ppnType: data.ppnType || 'exclusive',
            manualTransferInfo: data.manualTransferInfo || '',
            timezone: data.timezone,
            country: data.country,
            currency: data.currency,
            language: data.language,
            currencyLocked: data.currencyLocked,
            billUsageOnStop: data.billUsageOnStop !== false,
            graceReconnects: data.graceReconnects !== false,
            adminCancelPayment: data.adminCancelPayment === true,
            commissionBasis: data.commissionBasis || 'bill',
            enableAdminFee: !!data.enableAdminFee,
            adminFeeType: data.adminFeeType || 'flat',
            adminFeeValue: data.adminFeeValue !== undefined ? Number(data.adminFeeValue) : 0,
            oltAlertEnabled: !!data.oltAlertEnabled,
            oltAlertThresholdWarn: data.oltAlertThresholdWarn !== undefined ? Number(data.oltAlertThresholdWarn) : -26.0,
            oltAlertThresholdCrit: data.oltAlertThresholdCrit !== undefined ? Number(data.oltAlertThresholdCrit) : -28.0,
            oltAlertAdminPhones: data.oltAlertAdminPhones || '',
            oltAlertTechPhones: data.oltAlertTechPhones || '',
            oltHistoryRetentionDays: data.oltHistoryRetentionDays !== undefined ? Number(data.oltHistoryRetentionDays) : 30,
            requireAdminApproval: data.requireAdminApproval !== undefined ? !!data.requireAdminApproval : true,
            clientLoginOtp: !!data.clientLoginOtp,
            requireAdminTotp: !!data.requireAdminTotp,
            notificationRouting: data.notificationRouting || 'wa_primary_telegram_fallback',
            telegramBotToken: data.telegramBotToken || '',
            telegramBotName: data.telegramBotName || '',
            emailProvider: data.emailProvider || 'none',
            emailFromAddress: data.emailFromAddress || '',
            emailSmtpHost: data.emailSmtpHost || '',
            emailSmtpPort: data.emailSmtpPort || 587,
            emailSmtpUser: data.emailSmtpUser || '',
            emailSmtpPass: data.emailSmtpPass || '',
            resendApiKey: data.resendApiKey || '',
            referralEnabled: !!data.referralEnabled,
            referralRewardType: data.referralRewardType || 'flat',
            referralRewardValue: data.referralRewardValue !== undefined ? Number(data.referralRewardValue) : 0,
            referralRefereeRewardEnabled: !!data.referralRefereeRewardEnabled,
            referralRefereeRewardType: data.referralRefereeRewardType || 'flat',
            referralRefereeRewardValue: data.referralRefereeRewardValue !== undefined ? Number(data.referralRefereeRewardValue) : 0
          });
        }
      } catch {
        setError('Gagal memuat pengaturan.');
      } finally {
        setLoading(false);
      }
    }
    fetchSettings();
  }, []);

  const getGatewayWebhookUrl = () => {
    if (typeof window === 'undefined') return '';
    const origin = window.location.origin;
    if (settings.paymentGateway === 'sumopod') return `${origin}/api/payment/sumopod/webhook?tenant=${encodeURIComponent(settings.slug)}`;
    if (settings.paymentGateway === 'tripay') return `${origin}/api/payment/tripay/webhook`;
    if (settings.paymentGateway === 'duitku') return `${origin}/api/payment/duitku/webhook`;
    if (settings.paymentGateway === 'simulator') return `${origin}/api/payment/simulator/webhook`;
    return `${origin}/api/payment/webhook`;
  };

  const getWebhookInstruction = () => {
    if (settings.paymentGateway === 'midtrans') {
      return <span>{t('Salin tautan di bawah ke dashboard')}{' '}<strong>{t('Midtrans &rarr; Settings &rarr; Payment &rarr; Notification URL')}</strong>{' '}{t('agar status invoice otomatis berubah menjadi')}{' '}<strong>{t('LUNAS')}</strong>.</span>;
    }
    if (settings.paymentGateway === 'xendit') {
      return <span>{t('Salin tautan di bawah ke dashboard')}{' '}<strong>{t('Xendit &rarr; Settings &rarr; Developers &rarr; Webhooks')}</strong>{' '}{t('agar status invoice otomatis berubah menjadi')}{' '}<strong>{t('LUNAS')}</strong>.</span>;
    }
    if (settings.paymentGateway === 'sumopod') {
      return <span>{t('Salin tautan di bawah ke dashboard')}{' '}<strong>{t('SumoPod &rarr; Managed Payment &rarr; Settings &rarr; Webhook')}</strong>{t(', klik')}{' '}<strong>{t('Save & Test')}</strong>{t(', lalu salin Signing Secret yang muncul ke kolom di atas.')}</span>;
    }
    if (settings.paymentGateway === 'tripay') {
      return <span>{t('Salin tautan di bawah ke dashboard')}{' '}<strong>{t('Tripay &rarr; Merchant &rarr; Webhook')}</strong>{' '}{t('agar status invoice otomatis berubah menjadi')}{' '}<strong>{t('LUNAS')}</strong>.</span>;
    }
    if (settings.paymentGateway === 'duitku') {
      return <span>{t('Salin tautan di bawah ke dashboard')}{' '}<strong>{t('Duitku &rarr; Merchant Solution &rarr; URL Callback')}</strong>{' '}{t('agar status invoice otomatis berubah menjadi')}{' '}<strong>{t('LUNAS')}</strong>.</span>;
    }
    if (settings.paymentGateway === 'simulator') {
      return <span>{t('Simulator pembayaran lokal tidak memerlukan webhook online. Gunakan tautan ini untuk simulasi callback/testing lokal.')}</span>;
    }
    return null;
  };

  const handleCopyWebhook = async () => {
    if (!(await copyText(getGatewayWebhookUrl()))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    // Validasi nilai persentase reward referral
    if (settings.referralEnabled) {
      if (settings.referralRewardType === 'percentage' && (settings.referralRewardValue < 0 || settings.referralRewardValue > 100)) {
        setError(t('Nilai reward persentase pengajak harus di antara 0% dan 100%.'));
        setSaving(false);
        return;
      }
      if (settings.referralRefereeRewardEnabled && settings.referralRefereeRewardType === 'percentage' && (settings.referralRefereeRewardValue < 0 || settings.referralRefereeRewardValue > 100)) {
        setError(t('Nilai reward persentase pelanggan baru harus di antara 0% dan 100%.'));
        setSaving(false);
        return;
      }
    }

    try {
      const res = await apiFetch('/api/tenant', {
        method: 'PUT',
        body: JSON.stringify(settings)
      });
      const data = await res.json();

      if (data.error) {
        setError(data.error);
      } else {
        if (settings.currency !== ispCurrency()) {
          // The server cleared fixed amounts in the old currency.
          setSettings(prev => ({
            ...prev,
            ...(prev.adminFeeType === 'percent' ? {} : { adminFeeValue: 0 }),
            ...(prev.referralRewardType === 'percentage' ? {} : { referralRewardValue: 0 }),
            ...(prev.referralRefereeRewardType === 'percentage' ? {} : { referralRefereeRewardValue: 0 }),
          }));
        }
        setIspLocale(settings);
        if (data.warning) setError(data.warning);
        else setSuccess(t('Pengaturan ISP & Payment Gateway berhasil diperbarui!'));
        if (settings.midtransServerKey && !settings.midtransServerKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, midtransServerKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.sumopodApiKey && !settings.sumopodApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, sumopodApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.sumopodWebhookSecret && !settings.sumopodWebhookSecret.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, sumopodWebhookSecret: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.xenditApiKey && !settings.xenditApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, xenditApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.xenditCallbackToken && !settings.xenditCallbackToken.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, xenditCallbackToken: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.tripayApiKey && !settings.tripayApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, tripayApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.tripayPrivateKey && !settings.tripayPrivateKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, tripayPrivateKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.duitkuApiKey && !settings.duitkuApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, duitkuApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.ocrSpaceApiKey && !settings.ocrSpaceApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, ocrSpaceApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.telegramBotToken && !settings.telegramBotToken.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, telegramBotToken: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.emailSmtpPass && !settings.emailSmtpPass.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, emailSmtpPass: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
        if (settings.resendApiKey && !settings.resendApiKey.includes('DIKUNCI')) {
          setSettings(prev => ({ ...prev, resendApiKey: '✏️ Tersimpan (KUNCI DIKUNCI)' }));
        }
      }
    } catch {
      setError(t('Terjadi kesalahan sistem saat menyimpan.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-100" style={{ gap: 16 }}>
        <div className="spinner spinner-lg" />
        <p className="text-sm text-muted">{t('Memuat konfigurasi ISP...')}</p>
      </div>
    );
  }

  const isMidtransSandbox = settings.midtransClientKey && settings.midtransClientKey.toLowerCase().startsWith('sb-');

  return (
    <div className="space-y-6" style={{ maxWidth: 880, margin: '0 auto' }}>

      {/* Page Header */}
      <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3><Settings size={20} style={{ color: 'var(--primary)' }} />{' '}{t('Konfigurasi ISP & Payment Gateway')}</h3>
          <p>{t('Kelola identitas profil usaha ISP Anda, sambungkan payment gateway otomatis, dan atur kunci API untuk OCR kuitansi.')}</p>
        </div>
        <Link href="/dashboard/settings/backup" className="btn btn-secondary flex items-center gap-2">
          <Database size={16} />
          {t('Backup & Restore')}
        </Link>
      </div>

      {/* Alerts */}
      {error && <div className="alert alert-error animate-fade-in">⚠️ {t(error)}</div>}
      {success && <div className="alert alert-success animate-fade-in">✅ {success}</div>}

      <form onSubmit={handleSave} className="space-y-5">

        {/* === ISP Identity Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Building size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('Profil Identitas ISP')}</div>
                <div className="text-xs text-muted">{t('Informasi dasar yang dicetak pada kuitansi & tagihan pelanggan')}</div>
              </div>
            </div>
          </div>

          <div className="card-body">
            <div className="grid grid-cols-1 gap-4">
              {/* ISP Name - full width */}
              <div className="form-group mb-0">
                <label className="form-label flex items-center gap-1">
                  {t('Nama Penyedia Layanan ISP / Usaha')}{' '}<span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={settings.name}
                  onChange={e => setSettings({ ...settings, name: e.target.value })}
                  placeholder={t('Contoh: Light.Bill Wireless')}
                  required
                />
              </div>
              {/* Phone + Address in two cols */}
              <div className="grid-cols-2 grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <div className="form-group mb-0">
                  <label className="form-label flex items-center gap-1">
                    <Phone size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Nomor Telepon / CS')}
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={settings.phone}
                    onChange={e => setSettings({ ...settings, phone: e.target.value })}
                    placeholder={phoneExample()}
                  />
                </div>
                <div className="form-group mb-0">
                  <label className="form-label flex items-center gap-1">
                    <MapPin size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Alamat Operasional Utama')}
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={settings.address}
                    onChange={e => setSettings({ ...settings, address: e.target.value })}
                    placeholder={t('Jl. Fiber Optik No. 1, Jember')}
                  />
                </div>
              </div>
              <LocaleFields
                value={settings}
                currencyLocked={settings.currencyLocked}
                onChange={(change) => setSettings({
                  ...settings,
                  ...change,
                  // Online gateways only take Rupiah.
                  ...(change.currency && change.currency !== 'IDR' && settings.paymentGateway !== 'simulator' ? { paymentGateway: 'none' } : {}),
                })}
              />
            </div>
          </div>
        </div>

        {/* === Field Technician Registration Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Sparkles size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('Registrasi & Aktivasi Lapangan')}</div>
                <div className="text-xs text-muted">{t('Kelola alur persetujuan untuk pendaftaran pelanggan oleh teknisi lapangan')}</div>
              </div>
            </div>
          </div>

          <div className="card-body">
            <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
              <input
                type="checkbox"
                id="requireAdminApproval"
                checked={settings.requireAdminApproval}
                onChange={e => setSettings({ ...settings, requireAdminApproval: e.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
              />
              <div>
                <label htmlFor="requireAdminApproval" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                  {t('Wajib Persetujuan Admin (Review Manual)')}
                </label>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                  {t('Jika dicentang, pendaftaran pelanggan oleh teknisi lapangan akan masuk ke antrean ”Menunggu Persetujuan”. Jika dikosongkan (Auto-Approve), pelanggan akan langsung aktif di router MikroTik dan menerima notifikasi tagihan/WhatsApp saat teknisi mengirimkan form.')}
                </span>
              </div>
            </div>
            <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)', marginTop: 12 }}>
              <input
                type="checkbox"
                id="clientLoginOtp"
                checked={settings.clientLoginOtp}
                onChange={e => setSettings({ ...settings, clientLoginOtp: e.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
              />
              <div>
                <label htmlFor="clientLoginOtp" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                  {t('Login Portal Pelanggan dengan Kode OTP')}
                </label>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                  {t('Setelah ID dan nomor HP cocok, pelanggan harus memasukkan kode 6 digit yang dikirim lewat WhatsApp (cadangan: Telegram/email sesuai urutan notifikasi). Aktifkan hanya bila WhatsApp gateway tersambung; tanpa kanal pengiriman, pelanggan tidak dapat masuk.')}
                </span>
              </div>
            </div>
            <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)', marginTop: 12 }}>
              <input
                type="checkbox"
                id="requireAdminTotp"
                checked={settings.requireAdminTotp}
                onChange={e => setSettings({ ...settings, requireAdminTotp: e.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
              />
              <div>
                <label htmlFor="requireAdminTotp" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                  {t('Wajibkan Verifikasi Dua Langkah (2FA) untuk Owner & Admin')}
                </label>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                  {t('Owner dan admin harus memakai aplikasi authenticator saat login. Akun yang belum mengaktifkan 2FA hanya dapat membuka halaman Keamanan Akun sampai 2FA aktif. Hanya owner yang dapat mengubah pengaturan ini.')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* === Payment Gateway Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-success">
                <CreditCard size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('Integrasi Gerbang Pembayaran')}</div>
                <div className="text-xs text-muted">{t('Proses otomatisasi pembayaran iuran internet bulanan')}</div>
              </div>
            </div>
            {settings.paymentGateway !== 'none' && (
              <span className="badge badge-active">
                <Globe size={10} /> {settings.paymentGateway}{' '}{t('Aktif')}
              </span>
            )}
          </div>

          <div className="card-body space-y-4">
            <div className="form-group mb-0">
              <label className="form-label">{t('Pilih Penyedia Gerbang Pembayaran')}</label>
              <select
                className="form-control"
                value={settings.paymentGateway}
                onChange={e => setSettings({ ...settings, paymentGateway: e.target.value as TenantSettings['paymentGateway'] })}
              >
                <option value="none">{t('Tidak Menggunakan (Hanya Pembayaran Manual/Kasir)')}</option>
                <option value="midtrans" disabled={settings.currency !== 'IDR'}>{t('Midtrans (Virtual Account, QRIS, ShopeePay, Alfamart)')}</option>
                <option value="xendit" disabled={settings.currency !== 'IDR'}>{t('Xendit (Virtual Account, QRIS, e-Wallet, Retail Outlets)')}</option>
                <option value="sumopod" disabled={settings.currency !== 'IDR'}>{t('SumoPod Managed Payment (QRIS saja)')}</option>
                <option value="tripay" disabled={settings.currency !== 'IDR'}>{t('Tripay (Virtual Account, QRIS - Gateway Lokal)')}</option>
                <option value="duitku" disabled={settings.currency !== 'IDR'}>{t('Duitku (Virtual Account, QRIS - Gateway Lokal)')}</option>
                <option value="simulator">{t('Simulator (Mode Uji Coba Pembayaran Lokal)')}</option>
              </select>
            </div>

            <div className="form-group mb-0">
              <label className="form-label" htmlFor="manualTransferInfo">{t('Rekening Transfer Manual')}</label>
              <textarea
                id="manualTransferInfo"
                className="form-control text-sm"
                rows={3}
                maxLength={500}
                value={settings.manualTransferInfo}
                onChange={e => setSettings({ ...settings, manualTransferInfo: e.target.value })}
                placeholder={t("Nama bank dan nomor rekening\nAtas nama ...")}
              />
              <p className="text-xs text-muted mt-1.5 leading-relaxed">
                {t('Ditampilkan ke pelanggan di portal dan di bot tagihan. Bila kosong, portal meminta pelanggan menanyakan nomor rekening ke Anda.')}
              </p>
            </div>

            {settings.paymentGateway !== 'none' && (
              <div className="info-panel animate-fade-in">
                <div className="flex items-center gap-1.5 mb-2">
                  <LinkIcon size={13} style={{ color: 'var(--info)' }} />
                  <span className="font-semibold text-xs" style={{ color: 'var(--info)' }}>{t('Webhook Notification URL')}</span>
                </div>
                <p className="text-xs text-muted leading-relaxed mb-3">
                  {getWebhookInstruction()}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    className="form-control font-mono text-xs flex-1"
                    value={getGatewayWebhookUrl()}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleCopyWebhook} style={{ whiteSpace: 'nowrap' }}>
                    {copied ? <><Check size={12} />{' '}{t('Tersalin')}</> : t('📋 Salin')}
                  </button>
                </div>
              </div>
            )}

            {/* Midtrans Config */}
            {settings.paymentGateway === 'midtrans' && (
              <div className="animate-fade-in space-y-4">
                <div className="divider" />
                <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="form-label mb-0">{t('Midtrans Client Key')}</label>
                      {settings.midtransClientKey && (
                        <span className={`tag ${isMidtransSandbox ? 'tag-warning' : 'tag-success'}`}>
                          {isMidtransSandbox ? 'SANDBOX' : 'PRODUCTION'}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      className="form-control font-mono text-xs"
                      value={settings.midtransClientKey}
                      onChange={e => setSettings({ ...settings, midtransClientKey: e.target.value })}
                      placeholder={t('SB-Mid-client-...')}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Midtrans Server Key')}
                    </label>
                    <input
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.midtransServerKey}
                      onChange={e => setSettings({ ...settings, midtransServerKey: e.target.value })}
                      placeholder={t('SB-Mid-server-...')}
                    />
                  </div>
                </div>

                <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                  <input
                    type="checkbox"
                    id="midtransProduction"
                    checked={settings.midtransIsProduction}
                    onChange={e => setSettings({ ...settings, midtransIsProduction: e.target.checked })}
                    style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <div>
                    <label htmlFor="midtransProduction" className="font-semibold cursor-pointer" style={{ fontSize: 13, display: 'block' }}>
                      {t('Aktifkan Mode Produksi (Live)')}
                    </label>
                    <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                      {t('Centang jika sudah siap memproses transaksi uang asli. Kosongkan untuk mode sandbox/testing.')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Xendit Config */}
            {settings.paymentGateway === 'xendit' && (
              <div className="animate-fade-in">
                <div className="divider" />
                <div className="form-group mb-0">
                  <label className="form-label flex items-center gap-1">
                    <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Xendit Secret API Key')}
                  </label>
                  <input
                    type="password"
                    className="form-control font-mono text-xs"
                    value={settings.xenditApiKey}
                    onChange={e => setSettings({ ...settings, xenditApiKey: e.target.value })}
                    placeholder={t('xnd_development_...')}
                  />
                  <p className="text-xs text-muted mt-1.5 leading-relaxed">
                    {t('Pastikan API Key dibuat di dashboard Xendit dengan izin baca-tulis pada menu')}{' '}<strong>{t('Invoices')}</strong>.
                  </p>
                </div>
                <div className="form-group mb-0 mt-3">
                  <label className="form-label flex items-center gap-1">
                    <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Xendit Callback Verification Token')}
                  </label>
                  <input
                    type="password"
                    className="form-control font-mono text-xs"
                    value={settings.xenditCallbackToken}
                    onChange={e => setSettings({ ...settings, xenditCallbackToken: e.target.value })}
                    placeholder={t('Token dari Xendit Dashboard → Settings → Webhooks')}
                  />
                  <p className="text-xs text-muted mt-1.5 leading-relaxed">
                    {t('Wajib diisi. Webhook Xendit tanpa token yang cocok akan ditolak.')}
                  </p>
                </div>
              </div>
            )}

            {/* SumoPod Config */}
            {settings.paymentGateway === 'sumopod' && (
              <div className="animate-fade-in space-y-4">
                <div className="divider" />
                <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1" htmlFor="sumopodApiKey">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('SumoPod API Key')}
                    </label>
                    <input
                      id="sumopodApiKey"
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.sumopodApiKey}
                      onChange={e => setSettings({ ...settings, sumopodApiKey: e.target.value })}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1" htmlFor="sumopodSecret">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Webhook Signing Secret')}
                    </label>
                    <input
                      id="sumopodSecret"
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.sumopodWebhookSecret}
                      onChange={e => setSettings({ ...settings, sumopodWebhookSecret: e.target.value })}
                      placeholder={t('whsec_...')}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  {t('Hanya QRIS. Tanpa Signing Secret, pembayaran tidak akan pernah tercatat lunas. Bila webhook gagal sampai, kirim ulang dari dashboard SumoPod.')}{' '}
                      {t('Siapa yang menanggung biaya QRIS (0,7% + Rp300) diatur di dashboard SumoPod, bukan di Light.Bill.')}
                </p>
                <label className="flex items-center gap-3 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={settings.sumopodIsProduction}
                    onChange={e => setSettings({ ...settings, sumopodIsProduction: e.target.checked })}
                  />
                  <span><strong>{t('Aktifkan Mode Produksi (Live)')}</strong>{' '}{t('— memakai API Key dan Signing Secret mode live.')}</span>
                </label>
              </div>
            )}

            {/* Tripay Config */}
            {settings.paymentGateway === 'tripay' && (
              <div className="animate-fade-in space-y-4">
                <div className="divider" />
                <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Tripay Merchant Code')}</label>
                    <input
                      type="text"
                      className="form-control font-mono text-xs"
                      value={settings.tripayMerchantCode}
                      onChange={e => setSettings({ ...settings, tripayMerchantCode: e.target.value })}
                      placeholder={'T12345'}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Tripay API Key')}
                    </label>
                    <input
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.tripayApiKey}
                      onChange={e => setSettings({ ...settings, tripayApiKey: e.target.value })}
                      placeholder={t('DEV-...')}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Tripay Private Key')}
                    </label>
                    <input
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.tripayPrivateKey}
                      onChange={e => setSettings({ ...settings, tripayPrivateKey: e.target.value })}
                      placeholder={t('private-key...')}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  {t('Masukkan Merchant Code, API Key, dan Private Key Anda dari tab Merchant Settings di dashboard Tripay.')}
                </p>
                <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                  <input
                    type="checkbox"
                    id="tripayProduction"
                    checked={settings.tripayIsProduction}
                    onChange={e => setSettings({ ...settings, tripayIsProduction: e.target.checked })}
                    style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <div>
                    <label htmlFor="tripayProduction" className="font-semibold cursor-pointer" style={{ fontSize: 13, display: 'block' }}>
                      {t('Aktifkan Mode Produksi (Live)')}
                    </label>
                    <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                      {t('Centang jika sudah siap memproses transaksi uang asli dengan kunci produksi Tripay. Kosongkan untuk mode sandbox/testing.')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Duitku Config */}
            {settings.paymentGateway === 'duitku' && (
              <div className="animate-fade-in space-y-4">
                <div className="divider" />
                <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Duitku Merchant Code')}</label>
                    <input
                      type="text"
                      className="form-control font-mono text-xs"
                      value={settings.duitkuMerchantCode}
                      onChange={e => setSettings({ ...settings, duitkuMerchantCode: e.target.value })}
                      placeholder={'D12345'}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label flex items-center gap-1">
                      <Lock size={12} style={{ color: 'var(--primary)' }} />{' '}{t('Duitku API Key')}
                    </label>
                    <input
                      type="password"
                      className="form-control font-mono text-xs"
                      value={settings.duitkuApiKey}
                      onChange={e => setSettings({ ...settings, duitkuApiKey: e.target.value })}
                      placeholder={t('api-key...')}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  {t('Masukkan Merchant Code dan API Key dari tab Integrasi / API di dashboard Duitku.')}
                </p>
                <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                  <input
                    type="checkbox"
                    id="duitkuProduction"
                    checked={settings.duitkuIsProduction}
                    onChange={e => setSettings({ ...settings, duitkuIsProduction: e.target.checked })}
                    style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                  />
                  <div>
                    <label htmlFor="duitkuProduction" className="font-semibold cursor-pointer" style={{ fontSize: 13, display: 'block' }}>
                      {t('Aktifkan Mode Produksi (Live)')}
                    </label>
                    <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                      {t('Centang jika sudah siap memproses transaksi uang asli dengan kunci produksi Duitku. Kosongkan untuk mode sandbox/testing.')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Simulator Config */}
            {settings.paymentGateway === 'simulator' && (
              <div className="animate-fade-in space-y-2">
                <div className="divider" />
                <div className="info-panel info-panel-success">
                  <div className="text-xs font-semibold mb-1 text-emerald-500">{t('Mode Simulator Aktif')}</div>
                  <p className="text-xs text-muted leading-relaxed">
                    {t('Mode uji coba internal tidak memerlukan API Key atau konfigurasi pihak ketiga. Transaksi akan menghasilkan Virtual Account lokal (prefix 88888) yang bisa dibayar langsung melalui portal tagihan pelanggan dengan mengklik tombol simulasi.')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* === Multi-Channel Notification Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Send size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('Notifikasi Multi-Channel & Fallback')}</div>
                <div className="text-xs text-muted">{t('Atur jalur pengiriman tagihan/alert via Telegram Bot dan Email jika WhatsApp Gateway offline')}</div>
              </div>
            </div>
          </div>

          <div className="card-body space-y-5">
            {/* Routing Strategy */}
            <div className="form-group">
              <label className="form-label">{t('Strategi Routing Notifikasi')}</label>
              <select
                className="form-control"
                value={settings.notificationRouting}
                onChange={e => setSettings({ ...settings, notificationRouting: e.target.value as TenantSettings['notificationRouting'] })}
              >
                <option value="wa_primary_telegram_fallback">{t('WhatsApp Utama (Fallback ke Telegram, lalu Email jika WA offline)')}</option>
                <option value="send_all">{t('Kirim ke Semua (Kirim ke WhatsApp, Telegram, & Email sekaligus)')}</option>
              </select>
              <span className="text-xs text-muted mt-1 block">
                {t('Sistem akan mendeteksi status WhatsApp Gateway secara real-time untuk melakukan failover otomatis ke channel alternatif.')}
              </span>
            </div>

            <div className="divider" />

            {/* Telegram Bot Config */}
            <div className="space-y-3">
              <h4 className="font-semibold flex items-center gap-2 text-sm" style={{ margin: 0 }}>
                <Send size={14} style={{ color: 'var(--primary)' }} />{' '}{t('Integrasi Telegram Bot (Gratis & Instan)')}
              </h4>
              <div className="grid grid-cols-2 gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <div className="form-group mb-0">
                  <label className="form-label">{t('Token API Bot Telegram')}</label>
                  <input
                    type="password"
                    className="form-control font-mono text-xs"
                    value={settings.telegramBotToken}
                    onChange={e => setSettings({ ...settings, telegramBotToken: e.target.value })}
                    placeholder={t('Contoh: 123456789:ABCdefGhIJKlmNoPQRsT...')}
                  />
                  <span className="text-xs text-muted mt-1 block">
                    {t('Dapatkan token dari')}{' '}<a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', fontWeight: 600 }}>{t('@BotFather')}</a>{' '}{t('di Telegram.')}
                  </span>
                </div>
                <div className="form-group mb-0">
                  <label className="form-label">{t('Username Bot Telegram')}</label>
                  <input
                    type="text"
                    className="form-control font-mono text-xs"
                    value={settings.telegramBotName}
                    onChange={e => setSettings({ ...settings, telegramBotName: e.target.value })}
                    placeholder={t('Contoh: LightNetBillBot')}
                  />
                  <span className="text-xs text-muted mt-1 block">
                    {t('Nama pengguna bot tanpa awalan @. Digunakan untuk membuat link penautan pelanggan.')}
                  </span>
                </div>
              </div>
            </div>

            <div className="divider" />

            {/* Email Config */}
            <div className="space-y-3">
              <h4 className="font-semibold flex items-center gap-2 text-sm" style={{ margin: 0 }}>
                <Mail size={14} style={{ color: 'var(--primary)' }} />{' '}{t('Konfigurasi Pengiriman Email')}
              </h4>
              <div className="form-group">
                <label className="form-label">{t('Penyedia Layanan Email')}</label>
                <select
                  className="form-control"
                  value={settings.emailProvider}
                  onChange={e => setSettings({ ...settings, emailProvider: e.target.value as TenantSettings['emailProvider'] })}
                >
                  <option value="none">{t('Tidak Menggunakan Email')}</option>
                  <option value="smtp">{t('Protokol SMTP Standar (Host, Port, User, Pass)')}</option>
                  <option value="resend">{t('Resend API (Cepat & Modern)')}</option>
                </select>
              </div>

              {settings.emailProvider !== 'none' && (
                <div className="form-group">
                  <label className="form-label">{t('Alamat Email Pengirim (From Address)')}</label>
                  <input
                    type="email"
                    className="form-control text-xs"
                    value={settings.emailFromAddress}
                    onChange={e => setSettings({ ...settings, emailFromAddress: e.target.value })}
                    placeholder={t('Contoh: info@lightnetbill.my.id atau tagihan@isp.com')}
                  />
                  <span className="text-xs text-muted mt-1 block">
                    {t('Alamat email yang muncul sebagai pengirim bagi pelanggan.')}
                  </span>
                </div>
              )}

              {/* SMTP Settings */}
              {settings.emailProvider === 'smtp' && (
                <div className="grid grid-cols-2 gap-4 animate-fade-in" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group">
                    <label className="form-label">{t('SMTP Host')}</label>
                    <input
                      type="text"
                      className="form-control text-xs"
                      value={settings.emailSmtpHost}
                      onChange={e => setSettings({ ...settings, emailSmtpHost: e.target.value })}
                      placeholder={t('Contoh: smtp.gmail.com atau mail.domain.com')}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t('SMTP Port')}</label>
                    <input
                      type="number"
                      className="form-control text-xs"
                      value={settings.emailSmtpPort}
                      onChange={e => setSettings({ ...settings, emailSmtpPort: e.target.value })}
                      placeholder={t('Contoh: 587 atau 465')}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('SMTP Username')}</label>
                    <input
                      type="text"
                      className="form-control text-xs"
                      value={settings.emailSmtpUser}
                      onChange={e => setSettings({ ...settings, emailSmtpUser: e.target.value })}
                      placeholder={t('user@domain.com')}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('SMTP Password')}</label>
                    <input
                      type="password"
                      className="form-control text-xs"
                      value={settings.emailSmtpPass}
                      onChange={e => setSettings({ ...settings, emailSmtpPass: e.target.value })}
                      placeholder={t('Kata sandi akun SMTP Anda...')}
                    />
                  </div>
                </div>
              )}

              {/* Resend API Settings */}
              {settings.emailProvider === 'resend' && (
                <div className="form-group animate-fade-in mb-0">
                  <label className="form-label">{t('Resend API Key')}</label>
                  <input
                    type="password"
                    className="form-control font-mono text-xs"
                    value={settings.resendApiKey}
                    onChange={e => setSettings({ ...settings, resendApiKey: e.target.value })}
                    placeholder={t('Contoh: re_123456789...')}
                  />
                  <span className="text-xs text-muted mt-1 block">
                    {t('Dapatkan kunci API dari dashboard')}{' '}<a href="https://resend.com" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', fontWeight: 600 }}>{t('resend.com')}</a>.
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* === Billing & Tax Configuration Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Sparkles size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('Konfigurasi Billing & Pajak PPN')}</div>
                <div className="text-xs text-muted">{t('Atur kebijakan pajak PPN (11%) dan biaya administrasi payment gateway')}</div>
              </div>
            </div>
          </div>

          <div className="card-body space-y-5">
            {/* PPN Section */}
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  id="enablePPN"
                  checked={settings.enablePPN}
                  onChange={e => setSettings({ ...settings, enablePPN: e.target.checked })}
                  style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                />
                <div className="flex-1">
                  <label htmlFor="enablePPN" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                    {t('Aktifkan Pajak PPN (Pajak Pertambahan Nilai)')}
                  </label>
                  <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                    {t('Jika diaktifkan, setiap tagihan baru akan secara otomatis dikenakan PPN sebesar persentase yang ditentukan.')}
                  </span>
                </div>
              </div>

              {settings.enablePPN && (
                <div className="grid grid-cols-2 gap-4 animate-fade-in" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Persentase PPN (%)')}</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      className="form-control"
                      value={settings.ppnRate}
                      onChange={e => setSettings({ ...settings, ppnRate: parseFloat(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Tipe PPN')}</label>
                    <select
                      className="form-control"
                      value={settings.ppnType}
                      onChange={e => setSettings({ ...settings, ppnType: e.target.value as TenantSettings['ppnType'] })}
                    >
                      <option value="exclusive">{t('Eksklusif (Ditambahkan di luar harga paket)')}</option>
                      <option value="inclusive">{t('Inklusif (Sudah termasuk di dalam harga paket)')}</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="divider" />

            {/* Admin Fee Section */}
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  id="enableAdminFee"
                  checked={settings.enableAdminFee}
                  onChange={e => setSettings({ ...settings, enableAdminFee: e.target.checked })}
                  style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                />
                <div className="flex-1">
                  <label htmlFor="enableAdminFee" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                    {t('Aktifkan Biaya Administrasi Gerbang Pembayaran')}
                  </label>
                  <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                    {t('Tambahkan biaya layanan tambahan ke tagihan untuk menutupi biaya transaksi/administrasi payment gateway.')}
                  </span>
                </div>
              </div>

              {settings.enableAdminFee && (
                <div className="grid grid-cols-2 gap-4 animate-fade-in" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Tipe Biaya Admin')}</label>
                    <select
                      className="form-control"
                      value={settings.adminFeeType}
                      onChange={e => setSettings({ ...settings, adminFeeType: e.target.value as TenantSettings['adminFeeType'] })}
                    >
                      <option value="flat">{t('Nominal Tetap ({moneySymbol})', { moneySymbol: moneySymbol() })}</option>
                      <option value="percent">{t('Persentase (%)')}</option>
                    </select>
                  </div>
                  <div className="form-group mb-0">
                    <label className="form-label">{t('Nilai Biaya Admin')}</label>
                    {settings.adminFeeType === 'flat' ? (
                      <MoneyInput
                        className="form-control"
                        value={settings.adminFeeValue}
                        onChange={(amount) => setSettings({ ...settings, adminFeeValue: Number(amount) })}
                      />
                    ) : (
                      <input
                        type="number"
                        min="0"
                        className="form-control"
                        value={settings.adminFeeValue}
                        onChange={e => setSettings({ ...settings, adminFeeValue: parseFloat(e.target.value) || 0 })}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="divider" />

            {/* Billing automation */}
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  id="billUsageOnStop"
                  checked={settings.billUsageOnStop}
                  onChange={e => setSettings({ ...settings, billUsageOnStop: e.target.checked })}
                  style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                />
                <div className="flex-1">
                  <label htmlFor="billUsageOnStop" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                    {t('Tagih Hari Terpakai Saat Pelanggan Berhenti')}
                  </label>
                  <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                    {t('Pelanggan yang dinonaktifkan langsung ditagih untuk hari yang sudah dipakai. Pelanggan prabayar yang berhenti sementara sebelum tanggal tagihnya ditagih saat kembali. Tagihannya tetap bisa dihapus staf.')}
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  id="graceReconnects"
                  checked={settings.graceReconnects}
                  onChange={e => setSettings({ ...settings, graceReconnects: e.target.checked })}
                  style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                />
                <div className="flex-1">
                  <label htmlFor="graceReconnects" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                    {t('Nyalakan Internet Saat Penangguhan Diberikan')}
                  </label>
                  <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                    {t('Pelanggan yang terisolir langsung aktif kembali sampai tanggal janji bayar, lalu diisolir otomatis bila belum membayar.')}
                  </span>
                </div>
              </div>
              <label className="flex items-center gap-3 p-4 rounded-lg text-sm cursor-pointer" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input type="checkbox" className="w-5 h-5" disabled={user?.role !== 'owner'} checked={settings.adminCancelPayment} onChange={e => setSettings({ ...settings, adminCancelPayment: e.target.checked })} />
                <span>{t('Admin boleh membatalkan pembayaran yang salah catat (owner selalu boleh; hanya owner yang bisa mengubah ini).')}</span>
              </label>

              <div className="p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <label htmlFor="commissionBasis" className="font-semibold text-sm" style={{ display: 'block' }}>
                  {t('Dasar Komisi Mitra untuk Pelanggan Baru')}
                </label>
                <select
                  id="commissionBasis"
                  className="form-input"
                  style={{ marginTop: 8 }}
                  value={settings.commissionBasis}
                  onChange={e => setSettings({ ...settings, commissionBasis: e.target.value })}
                >
                  <option value="bill">{t('Tagihan pertama yang dibayar')}</option>
                  <option value="full_month">{t('Tagihan bulan penuh pertama')}</option>
                  <option value="package">{t('Harga paket penuh')}</option>
                </select>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 8 }}>
                  {settings.commissionBasis === 'full_month'
                    ? t('Komisi menunggu sampai pelanggan melunasi tagihan untuk satu bulan penuh. Tagihan yang hanya beberapa hari dilewati.')
                    : settings.commissionBasis === 'package'
                      ? t('Komisi penuh langsung masuk pada pelunasan pertama. Untuk pelanggan yang aktif di akhir bulan, komisinya bisa lebih besar daripada yang dibayar.')
                      : t('Komisi langsung masuk, sebanding dengan hari yang ditagih. Pelanggan yang aktif di akhir bulan menghasilkan komisi kecil.')}
                  {' '}{settings.commissionBasis !== 'package' && t('Pajak dan biaya admin tidak dihitung.')}
                  {' '}{t('Komisi yang sudah masuk tidak berubah.')}
                </span>
              </div>
            </div>

            <div className="divider" />

            {/* Gateway Fee Assignment */}
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  id="chargeFeeToCustomer"
                  checked={settings.chargeFeeToCustomer}
                  onChange={e => setSettings({ ...settings, chargeFeeToCustomer: e.target.checked })}
                  style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                />
                <div className="flex-1">
                  <label htmlFor="chargeFeeToCustomer" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                    {t('Bebankan Biaya Transaksi Gateway ke Pelanggan')}
                  </label>
                  <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                    {t('Jika diaktifkan, biaya transaksi (fee) yang dipotong oleh Tripay / Duitku akan otomatis dibebankan/ditambahkan ke jumlah tagihan yang harus dibayar oleh pelanggan. Jika dinonaktifkan, biaya tersebut akan dipotong dari pendapatan bersih Anda.')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* === OCR Engine Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-info">
                <Cpu size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('🤖 OCR Cloud Engine (Verifikasi Kuitansi Otomatis)')}</div>
                <div className="text-xs text-muted">{t('Verifikasi bukti transfer WhatsApp menggunakan AI Vision OCR')}</div>
              </div>
            </div>
            {settings.ocrSpaceApiKey ? (
              <span className="badge badge-info"><span className="badge-dot" style={{ background: 'var(--info)' }} />{' '}{t('Cloud Aktif')}</span>
            ) : (
              <span className="badge badge-isolir">{t('Fallback Tesseract')}</span>
            )}
          </div>

          <div className="card-body space-y-4">
            <div className="form-group mb-0">
              <label className="form-label">{t('OCR.space Cloud API Key')}</label>
              <input
                type="password"
                className="form-control font-mono text-xs"
                value={settings.ocrSpaceApiKey}
                onChange={e => setSettings({ ...settings, ocrSpaceApiKey: e.target.value })}
                placeholder={t('Kunci API OCR.space gratis Anda...')}
              />
            </div>

            <div className="info-panel">
              <div className="flex items-center gap-1.5 mb-2.5 font-semibold" style={{ fontSize: 13 }}>
                <Sparkles size={14} style={{ color: 'var(--info)' }} />
                <span>{t('Teknologi Pemrosesan Hibrida Light.Bill:')}</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-start gap-2.5 text-xs text-muted leading-relaxed">
                  <span style={{ color: 'var(--success)', fontSize: 16, flexShrink: 0 }}>①</span>
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>{t('OCR.space API Cloud (Utama):')}</strong>{' '}
                    {t('Mesin pendeteksi utama berperforma tinggi. Daftarkan kunci gratis di')}{' '}
                    <a href="https://ocr.space/ocrapi" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', fontWeight: 600 }}>{t('ocr.space')}</a>{' '}
                    {t('agar setiap ISP memiliki jatah limit kuota eksklusif.')}
                  </div>
                </div>
                <div className="flex items-start gap-2.5 text-xs text-muted leading-relaxed">
                  <span style={{ color: 'var(--warning)', fontSize: 16, flexShrink: 0 }}>②</span>
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>{t('Tesseract.js (Fallback Otomatis):')}</strong>{' '}
                    {t('Jika kunci API kosong atau server cloud OCR.space offline, sistem backend secara cerdas beralih ke mesin lokal berbasis CPU. Bot WhatsApp tetap responsif 100%!')}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* === OLT Health Monitoring Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Globe size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('📡 OLT Health Monitoring & Alerts')}</div>
                <div className="text-xs text-muted">{t('Atur batasan redaman sinyal ONT (dBm), retensi data histori, dan notifikasi WhatsApp')}</div>
              </div>
            </div>
          </div>

          <div className="card-body space-y-4">
            {/* Enable Alert Checkbox */}
            <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
              <input
                type="checkbox"
                id="oltAlertEnabled"
                checked={settings.oltAlertEnabled}
                onChange={e => setSettings({ ...settings, oltAlertEnabled: e.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
              />
              <div className="flex-1">
                <label htmlFor="oltAlertEnabled" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                  {t('Aktifkan Notifikasi Alert via WhatsApp')}
                </label>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                  {t('Kirimkan notifikasi perubahan status/level sinyal ONT langsung ke nomor Admin dan Teknisi via WhatsApp Gateway.')}
                </span>
              </div>
            </div>

            {/* Threshold & Retention */}
            <div className="grid grid-cols-3 gap-4" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <div className="form-group mb-0">
                <label className="form-label">{t('Warning Threshold (dBm)')}</label>
                <input
                  type="number"
                  step="0.1"
                  max="0"
                  className="form-control"
                  value={settings.oltAlertThresholdWarn}
                  onChange={e => setSettings({ ...settings, oltAlertThresholdWarn: parseFloat(e.target.value) || -26.0 })}
                  placeholder={'-26.0'}
                />
              </div>
              <div className="form-group mb-0">
                <label className="form-label">{t('Critical Threshold (dBm)')}</label>
                <input
                  type="number"
                  step="0.1"
                  max="0"
                  className="form-control"
                  value={settings.oltAlertThresholdCrit}
                  onChange={e => setSettings({ ...settings, oltAlertThresholdCrit: parseFloat(e.target.value) || -28.0 })}
                  placeholder={'-28.0'}
                />
              </div>
              <div className="form-group mb-0">
                <label className="form-label">{t('Retensi Histori Sinyal (Hari)')}</label>
                <input
                  type="number"
                  min="1"
                  className="form-control"
                  value={settings.oltHistoryRetentionDays}
                  onChange={e => setSettings({ ...settings, oltHistoryRetentionDays: parseInt(e.target.value) || 30 })}
                  placeholder={'30'}
                />
              </div>
            </div>

            {/* Recipient Phones */}
            {settings.oltAlertEnabled && (
              <div className="grid grid-cols-2 gap-4 animate-fade-in" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <div className="form-group mb-0">
                  <label className="form-label flex items-center gap-1">
                    {t('Nomor WhatsApp Penerima Alert (Admin)')}
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={settings.oltAlertAdminPhones}
                    onChange={e => setSettings({ ...settings, oltAlertAdminPhones: e.target.value })}
                    placeholder={t('Contoh: 08123456789, 08987654321')}
                  />
                  <p className="text-xs text-muted mt-1.5 leading-relaxed">
                    {t('Menerima semua status alert (Warning, Critical, Normal, dan Offline/LOS). Pisahkan dengan koma jika lebih dari satu.')}
                  </p>
                </div>
                <div className="form-group mb-0">
                  <label className="form-label flex items-center gap-1">
                    {t('Nomor WhatsApp Penerima Alert (Teknisi)')}
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={settings.oltAlertTechPhones}
                    onChange={e => setSettings({ ...settings, oltAlertTechPhones: e.target.value })}
                    placeholder={t('Contoh: 08123456789, 08987654321')}
                  />
                  <p className="text-xs text-muted mt-1.5 leading-relaxed">
                    {t('Hanya menerima alert penting (Critical dan Offline/LOS). Pisahkan dengan koma jika lebih dari satu.')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* === Referral / Affiliation System Card === */}
        <div className="card overflow-hidden" style={{ padding: 0 }}>
          <div className="card-header" style={{ justifyContent: 'space-between' }}>
            <div className="flex items-center gap-2.5">
              <div className="icon-box icon-box-primary">
                <Gift size={16} />
              </div>
              <div>
                <div className="font-semibold" style={{ fontSize: 14 }}>{t('🎁 Sistem Afiliasi & Referral Otomatis')}</div>
                <div className="text-xs text-muted">{t('Berikan diskon otomatis bagi pelanggan yang berhasil mengajak orang lain berlangganan')}</div>
              </div>
            </div>
          </div>

          <div className="card-body space-y-4">
            {/* Enable Referral System */}
            <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
              <input
                type="checkbox"
                id="referralEnabled"
                checked={settings.referralEnabled}
                onChange={e => setSettings({ ...settings, referralEnabled: e.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
              />
              <div className="flex-1">
                <label htmlFor="referralEnabled" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                  {t('Aktifkan Sistem Afiliasi / Referral')}
                </label>
                <span className="text-xs text-muted leading-relaxed" style={{ display: 'block', marginTop: 4 }}>
                  {t('Jika aktif, setiap pelanggan akan mendapatkan kode/link referral unik untuk dibagikan. Diskon diberikan setelah pelanggan baru membayar tagihan pertamanya.')}
                </span>
              </div>
            </div>

            {settings.referralEnabled && (
              <div className="space-y-4 p-4 rounded-lg border border-dashed animate-fade-in" style={{ borderColor: 'var(--border-color)' }}>
                {/* 1. Referrer Reward Config */}
                <div>
                  <h4 className="text-sm font-semibold mb-2 text-primary flex items-center gap-1.5">
                    <span>①</span>{' '}{t('Reward untuk Pengajak (Referrer)')}
                  </h4>
                  <div className="grid grid-cols-2 gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <div className="form-group mb-0">
                      <label className="form-label">{t('Tipe Potongan')}</label>
                      <select
                        className="form-control"
                        value={settings.referralRewardType}
                        onChange={e => setSettings({ ...settings, referralRewardType: e.target.value as 'flat' | 'percentage' })}
                      >
                        <option value="flat">{t('Nominal Tetap ({moneySymbol})', { moneySymbol: moneySymbol() })}</option>
                        <option value="percentage">{t('Persentase (%)')}</option>
                      </select>
                    </div>
                    <div className="form-group mb-0">
                      <label className="form-label">
                        {settings.referralRewardType === 'flat' ? t('Nominal Reward ({moneySymbol})', { moneySymbol: moneySymbol() }) : t('Persentase Reward (%)')}
                      </label>
                      {settings.referralRewardType === 'flat' ? (
                        <MoneyInput
                          className="form-control"
                          value={settings.referralRewardValue}
                          onChange={(amount) => setSettings({ ...settings, referralRewardValue: Number(amount) })}
                        />
                      ) : (
                        <input
                          type="number"
                          min="0"
                          className="form-control"
                          value={settings.referralRewardValue}
                          onChange={e => setSettings({ ...settings, referralRewardValue: parseFloat(e.target.value) || 0 })}
                        />
                      )}
                    </div>
                  </div>
                </div>

                <hr style={{ borderColor: 'var(--border-color)', margin: '16px 0' }} />

                {/* 2. Referee Reward Config */}
                <div className="space-y-3">
                  <div className="flex items-start gap-3 p-3 rounded bg-opacity-10 bg-primary" style={{ background: 'rgba(var(--primary-rgb), 0.05)' }}>
                    <input
                      type="checkbox"
                      id="referralRefereeRewardEnabled"
                      checked={settings.referralRefereeRewardEnabled}
                      onChange={e => setSettings({ ...settings, referralRefereeRewardEnabled: e.target.checked })}
                      style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                    />
                    <div className="flex-1">
                      <label htmlFor="referralRefereeRewardEnabled" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                        {t('Berikan Diskon Tagihan Pertama untuk Pelanggan Baru (Referee)')}
                      </label>
                      <span className="text-xs text-muted" style={{ display: 'block', marginTop: 2 }}>
                        {t('Jika dicentang, pelanggan baru yang mendaftar menggunakan kode referral juga akan mendapatkan potongan harga pada tagihan pertamanya.')}
                      </span>
                    </div>
                  </div>

                  {settings.referralRefereeRewardEnabled && (
                    <div className="grid grid-cols-2 gap-4 pl-7 animate-fade-in" style={{ gridTemplateColumns: '1fr 1fr' }}>
                      <div className="form-group mb-0">
                        <label className="form-label">{t('Tipe Potongan Pelanggan Baru')}</label>
                        <select
                          className="form-control"
                          value={settings.referralRefereeRewardType}
                          onChange={e => setSettings({ ...settings, referralRefereeRewardType: e.target.value as 'flat' | 'percentage' })}
                        >
                          <option value="flat">{t('Nominal Tetap ({moneySymbol})', { moneySymbol: moneySymbol() })}</option>
                          <option value="percentage">{t('Persentase (%)')}</option>
                        </select>
                      </div>
                      <div className="form-group mb-0">
                        <label className="form-label">
                          {settings.referralRefereeRewardType === 'flat' ? t('Nominal Reward ({moneySymbol})', { moneySymbol: moneySymbol() }) : t('Persentase Reward (%)')}
                        </label>
                        {settings.referralRefereeRewardType === 'flat' ? (
                          <MoneyInput
                            className="form-control"
                            value={settings.referralRefereeRewardValue}
                            onChange={(amount) => setSettings({ ...settings, referralRefereeRewardValue: Number(amount) })}
                          />
                        ) : (
                          <input
                            type="number"
                            min="0"
                            className="form-control"
                            value={settings.referralRefereeRewardValue}
                            onChange={e => setSettings({ ...settings, referralRefereeRewardValue: parseFloat(e.target.value) || 0 })}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Save Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={saving}
            style={{ minWidth: 180, gap: 8 }}
          >
            {saving ? <><div className="spinner spinner-sm" />{' '}{t('Menyimpan...')}</> : t('💾 Simpan Perubahan')}
          </button>
        </div>

      </form>
    </div>
  );
}
