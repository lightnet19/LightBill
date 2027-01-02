'use client';
import { useLanguage } from '@/components/LanguageProvider';
import Link from 'next/link';
import { ispCountry, phoneExample } from '@/lib/isp-money';
import { waNumber } from '@/lib/phone-format';
import { useEffect, useRef, useState, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, clockTime, dateInputValue, formatDate, formatDateTime, getUser } from '@/lib/api';
import { Action, can } from '@/lib/permissions';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import { errorMessage } from '@/lib/errors';
import type { Language } from '@/lib/i18n';

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  lat: number | null;
  /** Only for those who may see bills. */
  unpaid?: { count: number; total: number };
  lng: number | null;
  pppoeUser: string | null;
  pppoePass: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  status: string;
  paymentType: string;
  billingMode?: string;
  billingDayFixed?: number;
  idType?: string;
  idNumber?: string;
  activatedAt?: string | null;
  installDate: string;
  routerId: string;
  packageId: string;
  notes: string | null;
  router: { id: string; name: string };
  package: { id: string; name: string; speed: string; price: number; profileName: string };
  gracePeriodUntil?: string | null;
  gracePeriodReason?: string | null;
  gracePeriodCreatedAt?: string | null;
  suspendType?: string | null;
  ontDevice?: {
    id: string;
    sn: string;
    ponPort: string;
    onuId: number;
    onuType: string;
    rxPower: number | null;
    txPower: number | null;
    status: string;
    lastPolled: string | null;
    olt: { id: string; name: string };
  } | null;
  deviceAssets?: {
    id: string;
    category: string;
    brand: string;
    model: string;
    sn: string;
    macAddress: string | null;
    status: string;
    notes: string | null;
  }[];
}

interface Router { id: string; name: string; }
interface Package {
  type?: string;
  isActive?: boolean; id: string; name: string; speed: string; price: number; profileName: string; }

const formatBytes = (bytes: number) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatDuration = (startStr: string, endStr: string | null, lang: Language) => {
  // Days, hours, minutes, seconds: h/j/m/d in Indonesian, d/h/m/s in English.
  const [D, H, M, S] = lang === 'en' ? ['d', 'h', 'm', 's'] : ['h', 'j', 'm', 'd'];
  const start = new Date(startStr);
  const end = endStr ? new Date(endStr) : new Date();
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return `0${S}`;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) return `${diffDays}${D} ${diffHours % 24}${H}`;
  if (diffHours > 0) return `${diffHours}${H} ${diffMins % 60}${M}`;
  if (diffMins > 0) return `${diffMins}${M} ${diffSecs % 60}${S}`;
  return `${diffSecs}${S}`;
};

interface UsageMonth {
  year: number;
  month: number;
  downloadGiB: number;
  uploadGiB: number;
  totalGiB: number;
}

interface SessionRecord {
  id: string;
  connectedAt: string;
  disconnectedAt: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  bytesIn: number;
  bytesOut: number;
  terminateCause: string | null;
}

export default function PelangganPage() {
  const { lang, t, money, date, time } = useLanguage();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [routers, setRouters] = useState<Router[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [loading, setLoading] = useState(true);
  // Everyone the ISP has, whatever the table is filtered to.
  const [statusCounts, setStatusCounts] = useState({ all: 0, active: 0, isolir: 0, nonaktif: 0 });
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterRouter, setFilterRouter] = useState('');
  
  // Modals & details
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  
  // Selection & Bulk State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkActionLoading, setBulkActionLoading] = useState(false);

  // Form state
  const [form, setForm] = useState({
    name: '',
    phone: '',
    address: '',
    routerId: '',
    packageId: '',
    pppoeUser: '',
    pppoePass: '',
    ipAddress: '',
    macAddress: '',
    status: 'active',
    paymentType: 'pascabayar',
    billingMode: 'FIXED_DATE',
    idType: 'KTP',
    idNumber: '',
    billingDayFixed: '1',
    activatedAt: '',
    notes: '',
    lat: '',
    lng: ''
  });

  // Diagnostic states
  const [pingResult, setPingResult] = useState<{ active: boolean; output: string | null; loading: boolean }>({
    active: false,
    output: null,
    loading: false
  });

  const [sendingCredentialsId, setSendingCredentialsId] = useState<string | null>(null);

  // Authenticated user & grace period states
  const [user, setUser] = useState<{ name: string; role: string; id: string } | null>(null);
  const canManage = can(user, Action.MANAGE_CUSTOMERS);
  const canPay = can(user, Action.COLLECT_PAYMENTS);
  const [showGraceForm, setShowGraceForm] = useState(false);
  const [graceDate, setGraceDate] = useState('');
  const [graceReason, setGraceReason] = useState('');
  const [graceSaving, setGraceSaving] = useState(false);

  // Bandwidth history states
  const [usageHistory, setUsageHistory] = useState<UsageMonth[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);

  // Profile Tab state
  const [activeProfileTab, setActiveProfileTab] = useState<'profile' | 'usage' | 'sessions' | 'assets'>('profile');

  // Session history states
  const [sessionHistory, setSessionHistory] = useState<SessionRecord[]>([]);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionTotalPages, setSessionTotalPages] = useState(1);
  const [sessionTotal, setSessionTotal] = useState(0);

  /** Said after a change that the router has not taken yet. */
  const routerNote = (data: { routerError?: string }) =>
    data.routerError ? t('\nRouter belum berubah: {routerError}. Sistem akan mencoba lagi otomatis.', { routerError: t(data.routerError || '') }) : '';

  const month = (u: UsageMonth, style: 'short' | 'long') => date(new Date(Date.UTC(u.year, u.month - 1, 15)), { month: style, year: 'numeric', timeZone: 'UTC' });

  // Whose profile is open; answers for another customer are ignored.
  const openCustomer = useRef('');

  const loadSessions = async (customerId: string, page: number) => {
    setSessionLoading(true);
    try {
      const res = await apiFetch(`/api/customers/${customerId}/sessions?page=${page}&limit=10`);
      if (res.ok) {
        const data = await res.json();
        if (openCustomer.current !== customerId) return;
        setSessionHistory(data.sessions || []);
        setSessionTotalPages(data.pagination?.totalPages || 1);
        setSessionTotal(data.pagination?.total || 0);
      }
    } catch (err) {
      console.error('Gagal mengambil data riwayat sesi:', err);
    } finally {
      if (openCustomer.current === customerId) setSessionLoading(false);
    }
  };

  const openDetail = async (c: Customer) => {
    openCustomer.current = c.id;
    setSessionHistory([]);
    setSessionTotal(0);
    setSessionTotalPages(1);
    setDetailCustomer(c);
    setActiveProfileTab('profile');
    setPingResult({ active: false, output: null, loading: false });
    setShowGraceForm(false);
    setGraceDate(c.gracePeriodUntil ? dateInputValue(c.gracePeriodUntil) : '');
    setGraceReason(c.gracePeriodReason || '');

    // Fetch monthly bandwidth usage history
    setUsageLoading(true);
    setUsageHistory([]);
    try {
      const res = await apiFetch(`/api/customers/${c.id}/usage`);
      if (res.ok) {
        const data = await res.json();
        if (openCustomer.current !== c.id) return;
        if (data.success) {
          setUsageHistory(data.usage || []);
        }
      }
    } catch (err) {
      console.error('Gagal mengambil data penggunaan bulanan:', err);
    } finally {
      if (openCustomer.current === c.id) setUsageLoading(false);
    }
    if (openCustomer.current !== c.id) return;

    // Load first page of sessions
    setSessionPage(1);
    loadSessions(c.id, 1);
  };

  const handleSaveGracePeriod = async () => {
    if (!detailCustomer) return;
    setGraceSaving(true);
    try {
      const res = await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set_grace_period',
          customerId: detailCustomer.id,
          gracePeriodUntil: graceDate,
          gracePeriodReason: graceReason
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const updatedCust = {
          ...detailCustomer,
          status: data.customer.status,
          gracePeriodUntil: data.customer.gracePeriodUntil,
          gracePeriodReason: data.customer.gracePeriodReason,
          gracePeriodCreatedAt: data.customer.gracePeriodCreatedAt
        };
        setDetailCustomer(updatedCust);
        setShowGraceForm(false);
        setCustomers(prev => prev.map(c => c.id === updatedCust.id ? { ...c, ...updatedCust } : c));
        const back = detailCustomer.status === 'isolir' && data.customer.status === 'active';
        alert(t('Tangguhan pembayaran tersimpan.') + (back ? t(' Internet pelanggan dinyalakan kembali sampai tanggal itu, lalu diisolir otomatis bila belum membayar.') : '') + routerNote(data));
      } else {
        alert(t('Gagal: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    } finally {
      setGraceSaving(false);
    }
  };

  const handleDeleteGracePeriod = async () => {
    if (!detailCustomer) return;
    if (!confirm(t('Hapus kebijakan tangguhan pembayaran untuk pelanggan ini?'))) return;
    setGraceSaving(true);
    try {
      const res = await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set_grace_period',
          customerId: detailCustomer.id,
          gracePeriodUntil: null,
          gracePeriodReason: null
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const updatedCust = {
          ...detailCustomer,
          gracePeriodUntil: null,
          gracePeriodReason: null,
          gracePeriodCreatedAt: null
        };
        setDetailCustomer(updatedCust);
        setShowGraceForm(false);
        setGraceDate('');
        setGraceReason('');
        setCustomers(prev => prev.map(c => c.id === updatedCust.id ? { ...c, ...updatedCust } : c));
        alert(t('Berhasil menghapus tangguhan pembayaran!'));
      } else {
        alert(t('Gagal: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    } finally {
      setGraceSaving(false);
    }
  };
 
  const handleSuspendTemporary = async (customerId: string) => {
    const reason = prompt(t('Masukkan alasan berhenti sementara (opsional):'));
    if (reason === null) return; // User cancelled
    
    try {
      const res = await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          action: 'suspend_temporary',
          customerId,
          reason
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert(t('Layanan dihentikan sementara.') + routerNote(data));
        const updatedCust = {
          ...detailCustomer!,
          status: data.customer.status,
          suspendType: data.customer.suspendType
        };
        setDetailCustomer(updatedCust);
        setCustomers(prev => prev.map(c => c.id === updatedCust.id ? { ...c, ...updatedCust } : c));
      } else {
        alert(t('Gagal: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    }
  };

  const handleReactivateFromSuspend = async (customerId: string) => {
    if (!confirm(t('Apakah Anda yakin ingin mengaktifkan kembali layanan pelanggan ini?'))) return;
    
    try {
      const res = await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          action: 'reactivate_from_suspend',
          customerId
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert(t('Layanan diaktifkan kembali.') + routerNote(data));
        const updatedCust = {
          ...detailCustomer!,
          status: data.customer.status,
          suspendType: data.customer.suspendType
        };
        setDetailCustomer(updatedCust);
        setCustomers(prev => prev.map(c => c.id === updatedCust.id ? { ...c, ...updatedCust } : c));
      } else {
        alert(t('Gagal: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    }
  };

  const handleSendCredentials = async (customerId: string) => {
    setSendingCredentialsId(customerId);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send_credentials',
          customerId
        })
      });
      const data = await res.json();
      if (data.success) {
        alert(t('Berhasil! Kredensial akun PPPoE telah dikirim ke nomor WhatsApp pelanggan.'));
      } else {
        alert(t('Gagal mengirim: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    } finally {
      setSendingCredentialsId(null);
    }
  };

  // Each letter typed in the search loads the list again, and an earlier answer
  // can arrive last: only the newest request may fill the table.
  const latestLoad = useRef(0);
  const loadData = useCallback(async () => {
    const load = ++latestLoad.current;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (filterStatus) params.set('status', filterStatus);
    if (filterRouter) params.set('routerId', filterRouter);
    
    try {
      const [cRes, rRes, pRes, nRes] = await Promise.all([
        apiFetch(`/api/customers?${params}`),
        apiFetch('/api/routers'),
        apiFetch('/api/packages'),
        apiFetch('/api/customers?counts=1'),
      ]);
      
      if (nRes.ok) setStatusCounts(await nRes.json());

      // Each list is independent: a role without access to one of them must
      // still see the others.
      const found: Customer[] | null = cRes.ok ? await cRes.json() : null;
      if (load !== latestLoad.current) return;
      if (found) {
        setCustomers(found);
        // Bulk actions reach only rows on the screen: a ticked customer hidden
        // by a new filter must not be deleted along with them.
        const shown = new Set(found.map((c) => c.id));
        setSelectedIds((prev) => prev.filter((id) => shown.has(id)));
      }
      if (rRes.ok) setRouters(await rRes.json());
      if (pRes.ok) setPackages(await pRes.json());
    } catch (err) {
      console.error('Gagal mengambil data:', err);
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus, filterRouter]);

  // Handle select all
  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(customers.map(c => c.id));
    } else {
      setSelectedIds([]);
    }
  };

  // Handle single select
  const handleSelectOne = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedIds(prev => [...prev, id]);
    } else {
      setSelectedIds(prev => prev.filter(x => x !== id));
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      phone: '',
      address: '',
      routerId: routers[0]?.id || '',
      // Not a voucher: the list is sorted by price, so one would come first.
      packageId: (packages.find(p => p.type !== 'hotspot' && p.isActive !== false) ?? packages[0])?.id || '',
      pppoeUser: '',
      pppoePass: '',
      ipAddress: '',
      macAddress: '',
      status: 'active',
      paymentType: 'pascabayar',
      billingMode: 'FIXED_DATE',
      idType: 'KTP',
      idNumber: '',
      billingDayFixed: '1',
      activatedAt: '',
      notes: '',
      lat: '',
      lng: ''
    });
    setShowModal(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    const values = {
      name: c.name,
      phone: c.phone || '',
      address: c.address || '',
      routerId: c.routerId,
      packageId: c.packageId,
      pppoeUser: c.pppoeUser || '',
      pppoePass: c.pppoePass || '',
      ipAddress: c.ipAddress || '',
      macAddress: c.macAddress || '',
      status: c.status,
      paymentType: c.paymentType,
      billingMode: c.billingMode || 'FIXED_DATE',
      idType: c.idType || 'KTP',
      idNumber: c.idNumber || '',
      billingDayFixed: String(c.billingDayFixed || 1),
      activatedAt: c.activatedAt ? dateInputValue(c.activatedAt) : '',
      notes: c.notes || '',
      lat: c.lat ? String(c.lat) : '',
      lng: c.lng ? String(c.lng) : ''
    };
    setForm(values);
    setOpenedForm(values);
    setShowModal(true);
  };

  // The form as it was opened. Only what staff changed is sent: resending the
  // rest would undo a payment or an isolation that happened in the meantime.
  const [openedForm, setOpenedForm] = useState<Partial<typeof form>>({});

  // A second click would create the customer twice (the router call takes a while).
  const [savingCustomer, setSavingCustomer] = useState(false);
  const handleSave = async () => {
    if (savingCustomer) return;
    setSavingCustomer(true);
    const method = editing ? 'PUT' : 'POST';
    const all = {
      ...form,
      lat: form.lat ? parseFloat(form.lat) : null,
      lng: form.lng ? parseFloat(form.lng) : null,
    };
    const body = editing
      ? { id: editing.id, ...Object.fromEntries(Object.entries(all).filter(([k]) => form[k as keyof typeof form] !== openedForm[k as keyof typeof form])) }
      : all;
    
    try {
      const res = await apiFetch('/api/customers', {
        method,
        body: JSON.stringify(body)
      });
      if (res.ok) {
        const saved = await res.json();
        if (saved.routerError) alert(t("Data tersimpan, tetapi akun PPPoE di router belum berubah: {routerError}\nPeriksa di halaman Router > Sinkronisasi.", { routerError: t(saved.routerError || '') }));
        if (saved.finalBills) alert(t('Pelanggan dinonaktifkan. Hari yang sudah dipakai ditagih pada tagihan {finalBills}. Hapus di halaman Tagihan bila tidak perlu ditagih.', { finalBills: saved.finalBills.join(', ') }));
        if (saved.billedNow) alert(t('Jadwal tagih berubah. Tagihan {billedNow} dibuat sekarang supaya bulan itu tidak terlewat. Hapus di halaman Tagihan bila memang tidak perlu ditagih.', { billedNow: saved.billedNow.join(', ') }));
        setShowModal(false);
        loadData();
      } else {
        const err = await res.json();
        alert(t('Gagal menyimpan: {kesalahan}', { kesalahan: t(err.error || 'Terjadi kesalahan') }));
      }
    } catch (e) {
      alert(t('Error: {e}', { e: t(errorMessage(e)) }));
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(t('Hapus pelanggan "{name}"?', { name }))) return;
    try {
      const res = await apiFetch('/api/customers', {
        method: 'DELETE',
        body: JSON.stringify({ id })
      });
      if (res.ok) {
        loadData();
        setSelectedIds(prev => prev.filter(x => x !== id));
      }
      const data = await res.json();
      if (!res.ok) alert(t('Gagal menghapus: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      else if (data.routerError) alert(t('Pelanggan terhapus, tetapi akun PPPoE masih ada di router: {routerError}', { routerError: t(data.routerError || '') }));
    } catch (err) {
      alert(t('Gagal menghapus: {err}', { err: t(errorMessage(err)) }));
    }
  };

  /** One line describing what went wrong for a customer in a bulk action, if anything. */
  const bulkProblem = async (name: string, res: Response, onSaved?: (data: { finalBills?: string[] }) => void): Promise<string | null> => {
    const data = await res.json().catch(() => ({}));
    if (res.ok) onSaved?.(data);
    if (!res.ok) return `${name}: ${t(data.error || 'gagal')}`;
    return data.routerError ? t('{name}: tersimpan, tetapi router belum berubah ({routerError})', { name, routerError: t(data.routerError || '') }) : null;
  };
  const reportBulkProblems = (results: (string | null)[]) => {
    const problems = results.filter((r): r is string => !!r);
    if (problems.length > 0) alert(`${t('{n} pelanggan bermasalah:', { n: problems.length })}\n${problems.slice(0, 15).join('\n')}${problems.length > 15 ? '\n…' : ''}`);
  };

  // Bulk Actions
  const handleBulkStatusChange = async (newStatus: string) => {
    if (selectedIds.length === 0) return;
    if (!confirm(t('Ubah status {n} pelanggan terpilih menjadi "{newStatus}"?', { n: selectedIds.length, newStatus: t(newStatus).toUpperCase() }))) return;
    
    setBulkActionLoading(true);
    try {
      let finalBilled = 0;
      // Execute serial/parallel API updates to maintain transactional reliability on sqlite
      const results = await Promise.all(
        selectedIds.map(async id => {
          const current = customers.find(c => c.id === id);
          if (!current) return null;
          const res = await apiFetch('/api/customers', {
            method: 'PUT',
            body: JSON.stringify({ id, status: newStatus })
          });
          return bulkProblem(current.name, res, (data) => { if (data.finalBills) finalBilled++; });
        })
      );
      reportBulkProblems(results);
      if (finalBilled > 0) alert(t('{finalBilled} pelanggan ditagih untuk hari yang sudah dipakai. Hapus di halaman Tagihan bila tidak perlu ditagih.', { finalBilled }));
      setSelectedIds([]);
      loadData();
    } catch (e) {
      console.error('Bulk status update failed', e);
    } finally {
      setBulkActionLoading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!confirm(t('Hapus secara permanen {n} pelanggan terpilih? Tindakan ini tidak bisa dibatalkan!', { n: selectedIds.length }))) return;
    
    setBulkActionLoading(true);
    try {
      const results = await Promise.all(
        selectedIds.map(async id =>
          bulkProblem(customers.find(c => c.id === id)?.name ?? id, await apiFetch('/api/customers', {
            method: 'DELETE',
            body: JSON.stringify({ id })
          }))
        )
      );
      reportBulkProblems(results);
      setSelectedIds([]);
      loadData();
    } catch (e) {
      console.error('Bulk delete failed', e);
    } finally {
      setBulkActionLoading(false);
    }
  };

  // Ask the router whether the customer's PPPoE session is up.
  const checkConnection = async (id: string) => {
    setPingResult({ active: true, output: null, loading: true });
    let output: string;
    try {
      const res = await apiFetch(`/api/customers/${id}/connection`);
      const data = await res.json();
      if (!res.ok) output = t('Tidak bisa diperiksa: {error}', { error: t(data.error || 'terjadi kesalahan') });
      else if (data.connected) output = t('TERSAMBUNG\nIP       : {ip}\nMAC      : {mac}\nLama sesi: {uptime}', { ip: data.address || '-', mac: data.mac || '-', uptime: data.uptime || '-' });
      else output = t('TIDAK TERSAMBUNG\nTidak ada sesi PPPoE aktif untuk akun ini di router.');
    } catch (err) {
      output = t('Tidak bisa diperiksa: {error}', { error: t(errorMessage(err)) });
    }
    if (openCustomer.current === id) setPingResult({ active: true, output, loading: false });
  };


  const loadOnMount = useEffectEvent(() => {
    setUser(getUser());
  });
  useEffect(() => afterEffect(loadOnMount), []);
  const reloadOnLoadData = useEffectEvent(() => {
    loadData();
  });
  useEffect(() => afterEffect(reloadOnLoadData), [loadData]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Status Summary */}
      <div className="kpi-grid">
        {[
          { label: 'Total Pelanggan', value: statusCounts.all, color: 'var(--primary)', icon: '👥' },
          { label: 'Pelanggan Aktif', value: statusCounts.active, color: 'var(--success)', icon: '🟢' },
          { label: 'Layanan Terisolir', value: statusCounts.isolir, color: 'var(--warning)', icon: '🟡' },
          { label: 'Pelanggan Nonaktif', value: statusCounts.nonaktif, color: 'var(--danger)', icon: '🔴' },
        ].map(s => (
          <div className="kpi-card" key={s.label} style={{ '--kpi-color': s.color, padding: '14px 18px' } as React.CSSProperties}>
            <div className="kpi-info" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div>
                <div className="kpi-label">{t(s.label)}</div>
                <div className="kpi-value" style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px' }}>{s.value}</div>
              </div>
              <div style={{ fontSize: '28px', opacity: 0.8 }}>{s.icon}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="toolbar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="toolbar-search" style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
          <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
          <input
            className="form-input"
            placeholder={t('Cari nama, PPPoE username, nomor telepon...')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ paddingLeft: '36px', width: '100%' }}
          />
        </div>
        <select
          className="form-select"
          style={{ width: '160px' }}
          value={filterStatus}
          onChange={e => setFilterStatus(e.target.value)}
        >
          <option value="">{t('Semua Status')}</option>
          <option value="active">{t('Aktif')}</option>
          <option value="isolir">{t('Isolir')}</option>
          <option value="nonaktif">{t('Nonaktif')}</option>
        </select>
        <select
          className="form-select"
          style={{ width: '180px' }}
          value={filterRouter}
          onChange={e => setFilterRouter(e.target.value)}
        >
          <option value="">{t('Semua Router')}</option>
          {routers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {canManage && <button className="btn btn-primary" onClick={openAdd}>{t('+ Pelanggan')}</button>}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="card animate-in" style={{
          background: 'rgba(99, 102, 241, 0.08)',
          border: '1px solid rgba(99, 102, 241, 0.25)',
          padding: '12px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '18px' }}>⚙️</span>
            <span style={{ fontWeight: 600 }}>{t('{n} Pelanggan terpilih', { n: selectedIds.length })}</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span className="text-sm text-muted">{t('Aksi Massal:')}</span>
            <button
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--success)' }}
              onClick={() => handleBulkStatusChange('active')}
              disabled={bulkActionLoading}
            >
              {t('🟢 Aktifkan')}
            </button>
            <button
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--warning-text)' }}
              onClick={() => handleBulkStatusChange('isolir')}
              disabled={bulkActionLoading}
            >
              {t('🟡 Isolir')}
            </button>
            <button
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--danger)' }}
              onClick={() => handleBulkStatusChange('nonaktif')}
              disabled={bulkActionLoading}
            >
              {t('🔴 Nonaktifkan')}
            </button>
            <div style={{ width: '1px', height: '18px', background: 'var(--border)', margin: '0 4px' }} />
            <button
              className="btn btn-danger btn-sm"
              onClick={handleBulkDelete}
              disabled={bulkActionLoading}
            >
              {t('🗑️ Hapus Terpilih')}
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Memuat data pelanggan...')}</div>
      ) : (
        <div className="table-container">
          <table className="data-table stack-table stack-customers">
            <thead>
              <tr>
                <th className="cell-check" data-label={t('Pilih semua')} style={{ width: '40px', textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={selectedIds.length === customers.length && customers.length > 0}
                    onChange={handleSelectAll}
                    style={{ cursor: 'pointer' }}
                  />
                </th>
                <th>{t('Nama Pelanggan')}</th>
                <th>{t('PPPoE Secret')}</th>
                <th>{t('Paket Layanan')}</th>
                <th>{t('Router / Gateway')}</th>
                <th>{t('Alamat IP')}</th>
                <th>{t('Status')}</th>
                <th>{t('Pembayaran')}</th>
                <th>{t('Tgl Pasang')}</th>
                <th style={{ width: '100px' }}></th>
              </tr>
            </thead>
            <tbody>
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={10} data-cell="empty" className="text-center text-muted" style={{ padding: '40px' }}>
                    {t('Tidak ada data pelanggan yang cocok.')}
                  </td>
                </tr>
              ) : (
                customers.map(c => {
                  const isChecked = selectedIds.includes(c.id);
                  return (
                    <tr key={c.id} className={isChecked ? 'row-selected' : ''}>
                      <td className="cell-check" style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={isChecked}
                          onChange={e => handleSelectOne(c.id, e.target.checked)}
                          style={{ cursor: 'pointer' }}
                        />
                      </td>
                      <td className="cell-title" style={{ cursor: 'pointer' }} onClick={() => openDetail(c)}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, color: 'var(--foreground)' }}>{c.name}</span>
                          {c.gracePeriodUntil && new Date(c.gracePeriodUntil) >= new Date() && (
                            <span 
                              style={{ 
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                background: 'rgba(245, 158, 11, 0.15)', 
                                border: '1px solid rgba(245, 158, 11, 0.3)', 
                                color: '#f59e0b', 
                                fontSize: '10px', 
                                padding: '2px 6px', 
                                borderRadius: '4px',
                                fontWeight: 600
                              }}
                              title={t('Alasan: {gracePeriodReason}', { gracePeriodReason: c.gracePeriodReason || '-' })}
                            >{t('⏱️ Tangguhan s/d {date}', { date: date(c.gracePeriodUntil, {}) })}
                            </span>
                          )}
                        </div>
                        {c.phone && <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{c.phone}</div>}
                        {c.unpaid && c.unpaid.count > 0 && (
                          <div className="debt-line">
                            {canPay ? (
                              <Link href={`/dashboard/loket?q=${encodeURIComponent(c.name)}`} onClick={(e) => e.stopPropagation()}>
                                {t('{n} tagihan belum dibayar · {total}', { n: c.unpaid.count, total: money(c.unpaid.total) })}
                              </Link>
                            ) : t('{n} tagihan belum dibayar · {total}', { n: c.unpaid.count, total: money(c.unpaid.total) })}
                          </div>
                        )}
                      </td>
                      <td className="cell-line" data-label="PPPoE">
                        {c.pppoeUser ? (
                          <code style={{ background: 'rgba(255,255,255,0.06)', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', border: '1px solid var(--border)' }}>
                            {c.pppoeUser}
                          </code>
                        ) : (
                          <span className="text-xs text-muted">-</span>
                        )}
                      </td>
                      <td className="cell-main">
                        <div style={{ fontWeight: 600, color: 'var(--foreground)', fontSize: '12px' }}>{c.package?.name}</div>
                        <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{money(c.package?.price || 0)}</div>
                      </td>
                      <td className="text-sm cell-hide">{c.router?.name}</td>
                      <td className="cell-hide">
                        {c.ipAddress ? (
                          <code style={{ fontSize: '12px' }}>{c.ipAddress}</code>
                        ) : (
                          <span className="text-xs text-muted">-</span>
                        )}
                      </td>
                      <td className="cell-badge">
                        <span className={`badge badge-${c.status}`}>
                          <span className="badge-dot" />{t(c.status)}
                        </span>
                      </td>
                      <td className="cell-hide">
                        <span className="text-sm" style={{ textTransform: 'capitalize' }}>{c.paymentType}</span>
                      </td>
                      <td className="text-sm text-muted cell-hide">{formatDate(c.installDate, lang)}</td>
                      <td className="cell-actions">
                        {(c.phone || (c.lat != null && c.lng != null)) && (
                          <div className="contact-row">
                            {c.phone && <a className="btn btn-ghost btn-sm" href={`tel:+${waNumber(c.phone, ispCountry())}`}>📞 {t('Telepon')}</a>}
                            {c.phone && <a className="btn btn-ghost btn-sm" href={`https://wa.me/${waNumber(c.phone, ispCountry())}`} target="_blank" rel="noreferrer">{t('💬 WhatsApp')}</a>}
                            {c.lat != null && c.lng != null && <a className="btn btn-ghost btn-sm" href={`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`} target="_blank" rel="noreferrer">📍 {t('Peta')}</a>}
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                          <button
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => openDetail(c)}
                            title={t('Detail')}
                          >
                            👁️
                          </button>
                          {canManage && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => openEdit(c)} title={t('Edit')}>✏️</button>}
                          {canManage && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => handleDelete(c.id, c.name)} title={t('Hapus')}>🗑️</button>}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Form Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editing ? t('Edit Informasi Pelanggan') : t('Registrasi Pelanggan Baru')}</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Nama Lengkap Pelanggan *')}</label>
                  <input
                    className="form-input"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    placeholder={t('Contoh: Budi Santoso')}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Nomor Telepon / WhatsApp')}</label>
                  <input
                    className="form-input"
                    value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    placeholder={t('Contoh: {phoneExample}', { phoneExample: phoneExample() })}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{t('Alamat Pemasangan Lengkap')}</label>
                <input
                  className="form-input"
                  value={form.address}
                  onChange={e => setForm({ ...form, address: e.target.value })}
                  placeholder={t('Contoh: Jl. Merdeka No. 15, RT 02/05')}
                />
              </div>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Jenis ID (Opsional)')}</label>
                  <select
                    className="form-select"
                    value={form.idType}
                    onChange={e => setForm({ ...form, idType: e.target.value })}
                  >
                    <option value="KTP">{t('KTP')}</option>
                    <option value="SIM">{t('SIM')}</option>
                    <option value="PASSPORT">{t('Passport')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Nomor Identitas / NIK')}</label>
                  <input
                    className="form-input"
                    value={form.idNumber}
                    onChange={e => setForm({ ...form, idNumber: e.target.value })}
                    placeholder={t('Contoh: 3509xxxxxxxxxxxx')}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Koordinat Latitude')}</label>
                  <input
                    className="form-input"
                    value={form.lat}
                    onChange={e => setForm({ ...form, lat: e.target.value })}
                    placeholder={t('Contoh: -8.123456')}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Koordinat Longitude')}</label>
                  <input
                    className="form-input"
                    value={form.lng}
                    onChange={e => setForm({ ...form, lng: e.target.value })}
                    placeholder={t('Contoh: 113.123456')}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Router / MikroTik Gateway *')}</label>
                  <select
                    className="form-select"
                    value={form.routerId}
                    onChange={e => setForm({ ...form, routerId: e.target.value })}
                  >
                    {routers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Paket Layanan Internet *')}</label>
                  <select
                    className="form-select"
                    value={form.packageId}
                    onChange={e => setForm({ ...form, packageId: e.target.value })}
                  >
                    {packages.map(p => <option key={p.id} value={p.id}>{p.name} — {money(p.price)}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('PPPoE Username')}</label>
                  <input
                    className="form-input"
                    value={form.pppoeUser}
                    onChange={e => setForm({ ...form, pppoeUser: e.target.value })}
                    placeholder={t('Contoh: budi-premium')}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('PPPoE Password')}</label>
                  <input
                    className="form-input"
                    value={form.pppoePass}
                    onChange={e => setForm({ ...form, pppoePass: e.target.value })}
                    placeholder={t('Contoh: pass123')}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Static IP Address')}</label>
                  <input
                    className="form-input"
                    value={form.ipAddress}
                    onChange={e => setForm({ ...form, ipAddress: e.target.value })}
                    placeholder={t('Contoh: 10.10.10.25')}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('MAC Address ONT / Router')}</label>
                  <input
                    className="form-input"
                    value={form.macAddress}
                    onChange={e => setForm({ ...form, macAddress: e.target.value })}
                    placeholder={t('Contoh: F8:C0:01:23:45:67')}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Status Pelanggan')}</label>
                  <select
                    className="form-select"
                    value={form.status}
                    onChange={e => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="active">{t('🟢 Aktif')}</option>
                    <option value="isolir">{t('🟡 Isolir')}</option>
                    <option value="nonaktif">{t('🔴 Nonaktif')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Tipe Pembayaran')}</label>
                  <select
                    className="form-select"
                    value={form.paymentType}
                    onChange={e => setForm({ ...form, paymentType: e.target.value })}
                  >
                    <option value="pascabayar">{t('Pascabayar (Bulanan)')}</option>
                    <option value="prabayar">{t('Prabayar (Sistem Voucher)')}</option>
                  </select>
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '12px' }}>
                <div className="form-group">
                  <label className="form-label">{t('Siklus Penagihan')}</label>
                  <select
                    className="form-select"
                    value={form.billingMode}
                    onChange={e => setForm({ ...form, billingMode: e.target.value })}
                  >
                    <option value="FIXED_DATE">{t('Tanggal Tetap (Default 1)')}</option>
                    <option value="CYCLE">{t('Siklus Tanggal Aktivasi')}</option>
                  </select>
                </div>
                {form.billingMode === 'FIXED_DATE' ? (
                  <div className="form-group">
                    <label className="form-label">{t('Tanggal Penagihan Tetap (1-28)')}</label>
                    <input
                      type="number"
                      className="form-input"
                      min="1"
                      max="28"
                      value={form.billingDayFixed}
                      onChange={e => setForm({ ...form, billingDayFixed: e.target.value })}
                    />
                  </div>
                ) : (
                  <div className="form-group">
                    <label className="form-label">{t('Tanggal Aktivasi Layanan')}</label>
                    <input
                      type="date"
                      className="form-input"
                      value={form.activatedAt}
                      onChange={e => setForm({ ...form, activatedAt: e.target.value })}
                      placeholder={t('Auto tanggal hari ini jika aktif')}
                    />
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">{t('Catatan Admin')}</label>
                <input
                  className="form-input"
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  placeholder={t('Keterangan penempatan ODP, nomor port, atau instruksi instalasi...')}
                />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>{t('Batal')}</button>
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={savingCustomer || !form.name || !form.routerId || !form.packageId}
              >
                {editing ? t('Simpan Perubahan') : t('Registrasi Pelanggan')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Detailed Profile Modal */}
      {detailCustomer && (
        <div className="modal-overlay" onClick={() => setDetailCustomer(null)}>
          <div className="modal modal-lg" onClick={e => e.stopPropagation()} style={{ maxWidth: '720px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '24px' }}>👤</span>
                <div>
                  <h3 style={{ margin: 0 }}>{t('Profil Detail Pelanggan')}</h3>
                  <span className="text-xs text-muted" style={{ fontFamily: 'var(--font-mono)' }}>{t('ID: {id}', { id: detailCustomer.id })}</span>
                </div>
              </div>
              <button className="modal-close" onClick={() => setDetailCustomer(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Header Info */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px', borderBottom: '1px solid var(--border)', paddingBottom: '14px' }}>
                <div>
                  <h2 style={{ margin: 0, fontWeight: 800, fontSize: '20px', color: 'var(--foreground)' }}>{detailCustomer.name}</h2>
                  <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>📞 {detailCustomer.phone || t('Tidak ada nomor telepon')}</p>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                  <span className={`badge badge-${detailCustomer.status}`} style={{ fontSize: '12px', padding: '6px 12px' }}>
                    <span className="badge-dot" />{t(detailCustomer.status).toUpperCase()}
                  </span>
                  <span className="text-xs text-muted">{t('Terdaftar: {date}', { date: date(detailCustomer.installDate, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '8px', paddingBottom: '2px', overflowX: 'auto' }}>
                <button
                  className={`btn ${activeProfileTab === 'profile' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ borderRadius: '6px 6px 0 0', padding: '8px 16px', fontSize: '13px', height: 'auto', borderBottom: activeProfileTab === 'profile' ? 'none' : '' }}
                  onClick={() => setActiveProfileTab('profile')}
                >
                  {t('👤 Profil & Layanan')}
                </button>
                <button
                  className={`btn ${activeProfileTab === 'sessions' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ borderRadius: '6px 6px 0 0', padding: '8px 16px', fontSize: '13px', height: 'auto', borderBottom: activeProfileTab === 'sessions' ? 'none' : '' }}
                  onClick={() => setActiveProfileTab('sessions')}
                >
                  {t('⏱️ Riwayat Sesi')}
                </button>
                <button
                  className={`btn ${activeProfileTab === 'usage' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ borderRadius: '6px 6px 0 0', padding: '8px 16px', fontSize: '13px', height: 'auto', borderBottom: activeProfileTab === 'usage' ? 'none' : '' }}
                  onClick={() => setActiveProfileTab('usage')}
                >
                  {t('📊 Penggunaan Bandwidth')}
                </button>
                <button
                  className={`btn ${activeProfileTab === 'assets' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ borderRadius: '6px 6px 0 0', padding: '8px 16px', fontSize: '13px', height: 'auto', borderBottom: activeProfileTab === 'assets' ? 'none' : '' }}
                  onClick={() => setActiveProfileTab('assets')}
                >
                  {t('🔌 Aset & Perangkat')}
                </button>
              </div>

              {activeProfileTab === 'profile' && (
                <>
                  {/* Data Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                    {/* Connection Profile */}
                    <div className="card" style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)' }}>
                      <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t('Koneksi & Jaringan')}</h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('MikroTik Router:')}</span>
                          <strong style={{ color: 'var(--foreground)' }}>{detailCustomer.router?.name}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Paket Internet:')}</span>
                          <strong style={{ color: 'var(--foreground)' }}>{detailCustomer.package?.name} ({detailCustomer.package?.speed})</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('IP Address:')}</span>
                          <code style={{ color: 'var(--foreground)' }}>{detailCustomer.ipAddress || t('Dynamic IP')}</code>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('MAC Address:')}</span>
                          <code style={{ color: 'var(--foreground)' }}>{detailCustomer.macAddress || t('Dynamic MAC')}</code>
                        </div>
                      </div>
                    </div>

                    {/* PPPoE Credentials */}
                    <div className="card" style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)' }}>
                      <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t('Akun PPPoE Secret')}</h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Username:')}</span>
                          <code style={{ color: 'var(--foreground)' }}>{detailCustomer.pppoeUser || '-'}</code>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Password:')}</span>
                          <code style={{ color: 'var(--foreground)' }}>{detailCustomer.pppoePass || '-'}</code>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Tipe Tagihan:')}</span>
                          <strong style={{ color: 'var(--foreground)', textTransform: 'capitalize' }}>{detailCustomer.paymentType}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Siklus Tagih:')}</span>
                          <strong style={{ color: 'var(--foreground)' }}>
                            {detailCustomer.billingMode === 'CYCLE' ? t('Siklus Aktivasi') : t('Tanggal Tetap')}
                          </strong>
                        </div>
                        {detailCustomer.billingMode === 'CYCLE' ? (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span className="text-muted">{t('Tgl Aktivasi:')}</span>
                            <strong style={{ color: 'var(--foreground)' }}>
                              {detailCustomer.activatedAt ? date(detailCustomer.activatedAt, { day: 'numeric', month: 'long', year: 'numeric' }) : '-'}
                            </strong>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span className="text-muted">{t('Tgl Tagih Tetap:')}</span>
                            <strong style={{ color: 'var(--foreground)' }}>{t('Setiap tgl {billingDayFixed}', { billingDayFixed: detailCustomer.billingDayFixed || 1 })}</strong>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Harga Paket:')}</span>
                          <strong style={{ color: 'var(--success)' }}>{t('{price}/bulan', { price: money(detailCustomer.package?.price || 0) })}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Mapped ONT & Optical Status */}
                    {detailCustomer.ontDevice && (
                      <div className="card" style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)', gridColumn: 'span 2' }}>
                        <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>📡</span>{' '}{t('Status ONT GPON & Optical Power')}
                        </h4>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', fontSize: '13px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('OLT Terhubung:')}</span>
                              <strong>{detailCustomer.ontDevice.olt.name}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Serial Number (SN):')}</span>
                              <code style={{ fontWeight: 700 }}>{detailCustomer.ontDevice.sn}</code>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('PON Port / ONU ID:')}</span>
                              <strong>{t('Port {ponPort} / ID {onuId}', { ponPort: detailCustomer.ontDevice.ponPort, onuId: detailCustomer.ontDevice.onuId })}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Tipe Perangkat:')}</span>
                              <strong>{detailCustomer.ontDevice.onuType}</strong>
                            </div>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '1px solid var(--border)', paddingLeft: '16px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Status ONT:')}</span>
                              <span className={`badge badge-${detailCustomer.ontDevice.status.toLowerCase() === 'online' ? 'online' : 'offline'}`}>
                                <span className="badge-dot" style={{ backgroundColor: detailCustomer.ontDevice.status.toLowerCase() === 'los' ? '#ef4444' : undefined }} />
                                {detailCustomer.ontDevice.status.toUpperCase()}
                              </span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Optical Power RX:')}</span>
                              <strong style={{
                                color: detailCustomer.ontDevice.rxPower !== null
                                  ? (detailCustomer.ontDevice.rxPower >= -25 && detailCustomer.ontDevice.rxPower <= -15 ? 'var(--success)' : detailCustomer.ontDevice.rxPower > -28 ? 'var(--warning)' : 'var(--danger)')
                                  : 'var(--text-muted)'
                              }}>
                                {detailCustomer.ontDevice.rxPower !== null ? `${detailCustomer.ontDevice.rxPower} dBm` : '-'}
                              </strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Optical Power TX:')}</span>
                              <strong style={{ color: 'var(--text-muted)' }}>
                                {detailCustomer.ontDevice.txPower !== null ? `${detailCustomer.ontDevice.txPower} dBm` : '-'}
                              </strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span className="text-muted">{t('Terakhir Dipolling:')}</span>
                              <span className="text-xs text-muted">
                                {detailCustomer.ontDevice.lastPolled ? clockTime(detailCustomer.ontDevice.lastPolled, lang) : '-'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Promise to Pay (PTP) Grace Period Section */}
                  <div className="card" style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <h4 style={{ margin: 0, fontSize: '13px', color: '#f59e0b', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>⏱️</span>{' '}{t('Keringanan & Tangguhan Pembayaran (Promise to Pay)')}
                      </h4>
                      {canManage && (
                        <button
                          className="btn btn-ghost btn-sm"
                          style={{ fontSize: '12px', padding: '4px 10px', color: 'var(--primary)' }}
                          onClick={() => setShowGraceForm(!showGraceForm)}
                        >
                          {showGraceForm ? t('✕ Batal') : t('⚙️ Kelola Tangguhan')}
                        </button>
                      )}
                    </div>

                    {!showGraceForm && (
                      <div style={{ fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {detailCustomer.gracePeriodUntil && new Date(detailCustomer.gracePeriodUntil) >= new Date() ? (
                          <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: '6px', padding: '10px 12px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                              <span style={{ color: '#f59e0b', fontWeight: 600 }}>{t('Tangguhan Selesai')}</span>
                              <span className="text-muted">{t('Batas Akhir:')}{' '}<strong>{date(detailCustomer.gracePeriodUntil, { day: 'numeric', month: 'long', year: 'numeric' })}</strong></span>
                            </div>
                            <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                              <span className="text-muted" style={{ minWidth: '80px' }}>{t('Alasan:')}</span>
                              <span style={{ color: 'var(--foreground)' }}>{detailCustomer.gracePeriodReason || t('Tidak ada alasan tertulis.')}</span>
                            </div>
                            {detailCustomer.gracePeriodCreatedAt && (
                              <div style={{ display: 'flex', gap: '8px', fontSize: '11px' }} className="text-muted">
                                <span style={{ minWidth: '80px' }}>{t('Diberikan:')}</span>
                                <span>{formatDateTime(detailCustomer.gracePeriodCreatedAt, lang)}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', padding: '4px 0' }}>
                            {t('Layanan normal. Tidak ada penangguhan isolir aktif untuk pelanggan ini.')}
                          </div>
                        )}
                      </div>
                    )}

                    {showGraceForm && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'rgba(255,255,255,0.01)', border: '1px dashed var(--border)', borderRadius: '6px', padding: '12px' }} className="animate-in">
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                          <div className="form-group">
                            <label className="form-label" style={{ fontSize: '11px' }}>{t('Batas Akhir Tangguhan *')}</label>
                            <input
                              type="date"
                              className="form-input"
                              style={{ fontSize: '13px' }}
                              value={graceDate}
                              onChange={e => setGraceDate(e.target.value)}
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label" style={{ fontSize: '11px' }}>{t('Alasan / Catatan Janji Bayar *')}</label>
                            <input
                              type="text"
                              className="form-input"
                              style={{ fontSize: '13px' }}
                              placeholder={t('Misal: Janji bayar tgl 15')}
                              value={graceReason}
                              onChange={e => setGraceReason(e.target.value)}
                            />
                          </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                          {detailCustomer.gracePeriodUntil && (
                            <button
                              className="btn btn-danger btn-sm"
                              style={{ fontSize: '12px' }}
                              onClick={handleDeleteGracePeriod}
                              disabled={graceSaving}
                            >
                              {t('🗑️ Hapus Tangguhan')}
                            </button>
                          )}
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ fontSize: '12px' }}
                            onClick={handleSaveGracePeriod}
                            disabled={graceSaving || !graceDate || !graceReason.trim()}
                          >
                            {graceSaving ? t('Menyimpan...') : t('💾 Simpan Tangguhan')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Berhenti Sementara Section */}
                  {canManage && detailCustomer.status !== 'nonaktif' && (
                    <div className="card" style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)' }}>
                      <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--danger)', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>⏸️</span>{' '}{t('Status Administratif (Berhenti Sementara)')}
                      </h4>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ fontSize: '13px', flex: 1, minWidth: '200px' }}>
                          {detailCustomer.suspendType === 'sementara' ? (
                            <p style={{ margin: 0, color: 'var(--warning-text)' }}>
                              <strong>{t('Pelanggan Berhenti Sementara.')}</strong>{' '}{t('Internet dinonaktifkan dan pelanggan tidak ditagih selama berhenti. Bulan yang hanya sebagian aktif ditagih sesuai jumlah hari aktif.')}
                            </p>
                          ) : (
                            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                              {t('Pelanggan terdaftar aktif/normal. Gunakan tombol di samping jika pelanggan mengajukan penangguhan layanan sementara (misal sedang bepergian).')}
                            </p>
                          )}
                        </div>
                        <div>
                          {detailCustomer.suspendType === 'sementara' ? (
                            <button
                              className="btn btn-primary btn-sm"
                              style={{ fontSize: '12px', padding: '6px 12px', whiteSpace: 'nowrap', background: 'var(--success)', border: '1px solid var(--success)' }}
                              onClick={() => handleReactivateFromSuspend(detailCustomer.id)}
                            >
                              {t('🟢 Aktifkan Kembali Layanan')}
                            </button>
                          ) : (
                            <button
                              className="btn btn-warning btn-sm"
                              style={{ fontSize: '12px', padding: '6px 12px', whiteSpace: 'nowrap' }}
                              onClick={() => handleSuspendTemporary(detailCustomer.id)}
                            >
                              {t('⏸️ Berhentikan Sementara')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Physical Detail & Notes */}
                  <div className="card" style={{ padding: '14px 16px', background: 'rgba(255,255,255,0.02)' }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t('Informasi Fisik & Lokasi')}</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <span className="text-muted" style={{ minWidth: '80px' }}>{t('Alamat:')}</span>
                        <span style={{ color: 'var(--foreground)' }}>{detailCustomer.address || t('Tidak ada alamat tercatat.')}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <span className="text-muted" style={{ minWidth: '80px' }}>{t('Koordinat:')}</span>
                        <span style={{ color: 'var(--foreground)' }}>
                          {detailCustomer.lat && detailCustomer.lng ? (
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${detailCustomer.lat},${detailCustomer.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: 'var(--primary)', textDecoration: 'none' }}
                            >{t('📍 {lat}, {lng} (Buka Google Maps)', { lat: detailCustomer.lat, lng: detailCustomer.lng })}</a>
                          ) : (
                            t('Tidak ada koordinat GPS terpasang.')
                          )}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border)', paddingTop: '8px', marginTop: '4px' }}>
                        <span className="text-muted" style={{ minWidth: '80px' }}>{t('Identitas:')}</span>
                        <span style={{ color: 'var(--foreground)' }}>
                          {detailCustomer.idNumber ? `🛡️ ${detailCustomer.idType}: ${detailCustomer.idNumber}` : t('Tidak ada data identitas.')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid var(--border)', paddingTop: '8px', marginTop: '4px' }}>
                        <span className="text-muted" style={{ minWidth: '80px' }}>{t('Catatan:')}</span>
                        <span style={{ color: 'var(--foreground)', fontStyle: detailCustomer.notes ? 'normal' : 'italic' }}>
                          {detailCustomer.notes || t('Tidak ada catatan tambahan.')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Network Live Diagnostics */}
                  {detailCustomer.pppoeUser && (
                    <div className="card" style={{ padding: '14px 16px', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.05)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                        <h4 style={{ margin: 0, fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t('Diagnostik Jaringan')}</h4>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ fontSize: '11px', padding: '4px 10px' }}
                          onClick={() => checkConnection(detailCustomer.id)}
                          disabled={pingResult.loading}
                        >
                          {t('⚡ Cek Koneksi')}
                        </button>
                      </div>
                      {pingResult.active ? (
                        <pre style={{
                          margin: 0,
                          background: '#090d16',
                          padding: '12px',
                          borderRadius: 'var(--radius-sm)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '11px',
                          color: '#10b981',
                          overflowX: 'auto',
                          maxHeight: '160px',
                          whiteSpace: 'pre-wrap'
                        }}>
                          {pingResult.output || t('Memeriksa sesi di router...')}
                          {pingResult.loading && <span className="animate-pulse">_</span>}
                        </pre>
                      ) : (
                        <p className="text-xs text-muted" style={{ margin: 0 }}>
                          {t('Periksa langsung ke router apakah akun PPPoE pelanggan sedang tersambung.')}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {activeProfileTab === 'usage' && (
                /* Monthly Usage History Section */
                <div className="card" style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)' }}>
                  <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>📊</span>{' '}{t('Riwayat Penggunaan Bandwidth Bulanan')}
                  </h4>
                  {usageLoading ? (
                    <div className="text-center text-xs text-muted" style={{ padding: '20px' }}>{t('🔄 Memuat riwayat pemakaian...')}</div>
                  ) : usageHistory.length === 0 ? (
                    <div className="text-center text-xs text-muted" style={{ padding: '20px' }}>{t('📭 Tidak ada data penggunaan tercatat untuk periode ini.')}</div>
                  ) : (
                    <div>
                      <div style={{ width: '100%', height: '160px', marginBottom: '12px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={usageHistory.map((u) => ({ ...u, label: month(u, 'short') }))} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
                            <XAxis dataKey="label" tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: 'var(--text-muted)' }} />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: 'var(--text-muted)' }} tickFormatter={(val) => `${val} GiB`} />
                            <RechartsTooltip
                              contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '6px', fontSize: '11px', color: 'var(--foreground)' }}
                              formatter={(val, name) => [`${val} GiB`, t(String(name))] as [string, string]}
                            />
                            <Bar dataKey="downloadGiB" fill="#3b82f6" name="Download" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="uploadGiB" fill="#f97316" name="Upload" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      {/* Summary list */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                        {usageHistory.slice(-3).reverse().map((u, idx) => (
                          <div key={idx} style={{ background: 'rgba(255,255,255,0.02)', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                            <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--foreground)' }}>{month(u, 'long')}</div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', marginTop: '4px' }}>
                              <span className="text-muted">{t('DL:')}</span>
                              <span style={{ color: '#3b82f6', fontWeight: 600 }}>{`${u.downloadGiB} GiB`}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                              <span className="text-muted">{t('UL:')}</span>
                              <span style={{ color: '#f97316', fontWeight: 600 }}>{`${u.uploadGiB} GiB`}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', borderTop: '1px dashed var(--border)', paddingTop: '2px', marginTop: '2px', fontWeight: 700 }}>
                              <span className="text-muted">{t('Total:')}</span>
                              <span>{`${u.totalGiB} GiB`}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeProfileTab === 'sessions' && (
                /* PPPoE Session History Tab */
                <div className="card" style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <h4 style={{ margin: 0, fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      {t('⏱️ Log Riwayat Sesi PPPoE')}
                    </h4>
                    <span className="text-xs text-muted" style={{ fontWeight: 600 }}>{t('Total Sesi Tercatat: {sessionTotal}', { sessionTotal })}</span>
                  </div>

                  {sessionLoading ? (
                    <div className="text-center text-xs text-muted" style={{ padding: '40px' }}>{t('🔄 Memuat riwayat sesi...')}</div>
                  ) : sessionHistory.length === 0 ? (
                    <div className="text-center text-xs text-muted" style={{ padding: '40px' }}>{t('📭 Tidak ada riwayat sesi PPPoE yang tercatat.')}</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', opacity: 0.8 }}>
                              <th style={{ padding: '8px 4px' }}>{t('Status')}</th>
                              <th style={{ padding: '8px 4px' }}>{t('Waktu Mulai')}</th>
                              <th style={{ padding: '8px 4px' }}>{t('Durasi')}</th>
                              <th style={{ padding: '8px 4px' }}>{t('Alamat IP / MAC')}</th>
                              <th style={{ padding: '8px 4px', textAlign: 'right' }}>{t('Volume Data (TX / RX)')}</th>
                              <th style={{ padding: '8px 4px', textAlign: 'right' }}>{t('Sebab Berhenti')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sessionHistory.map((s) => {
                              const isOnline = !s.disconnectedAt;
                              return (
                                <tr key={s.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)', verticalAlign: 'middle' }}>
                                  <td style={{ padding: '8px 4px' }}>
                                    <span 
                                      className={`badge badge-${isOnline ? 'active' : 'nonaktif'}`} 
                                      style={{ padding: '2px 6px', fontSize: '10px' }}
                                    >
                                      <span className="badge-dot" />
                                      {isOnline ? t('Online') : t('Offline')}
                                    </span>
                                  </td>
                                  <td style={{ padding: '8px 4px', color: 'var(--foreground)' }}>
                                    <div>{date(s.connectedAt, {})}</div>
                                    <div className="text-xs text-muted">{time(s.connectedAt)}</div>
                                  </td>
                                  <td style={{ padding: '8px 4px', fontWeight: 600 }}>
                                    {formatDuration(s.connectedAt, s.disconnectedAt, lang)}
                                  </td>
                                  <td style={{ padding: '8px 4px' }}>
                                    <div><code>{s.ipAddress || '-'}</code></div>
                                    <div className="text-xs text-muted" style={{ fontSize: '10px' }}>{s.macAddress || '-'}</div>
                                  </td>
                                  <td style={{ padding: '8px 4px', textAlign: 'right', fontWeight: 600 }}>
                                    {/* The router script reports no volume; "0 B" would say that nothing was used. */}
                                    {s.bytesIn + s.bytesOut > 0 ? (
                                      <>
                                        <div style={{ color: '#f97316' }}>↑ {formatBytes(s.bytesIn)}</div>
                                        <div style={{ color: '#3b82f6' }}>↓ {formatBytes(s.bytesOut)}</div>
                                      </>
                                    ) : '-'}
                                  </td>
                                  <td style={{ padding: '8px 4px', textAlign: 'right', color: 'var(--text-muted)', fontSize: '11px', textTransform: 'capitalize' }}>
                                    {s.terminateCause || '-'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination inside Modal */}
                      {sessionTotalPages > 1 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '10px', marginTop: '4px' }}>
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={sessionPage === 1 || sessionLoading}
                            onClick={() => {
                              const newPage = sessionPage - 1;
                              setSessionPage(newPage);
                              loadSessions(detailCustomer.id, newPage);
                            }}
                          >
                            {t('◀️ Sebelumnya')}
                          </button>
                          <span className="text-xs text-muted">{t('Halaman {sessionPage} dari {sessionTotalPages}', { sessionPage, sessionTotalPages })}
                          </span>
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={sessionPage === sessionTotalPages || sessionLoading}
                            onClick={() => {
                              const newPage = sessionPage + 1;
                              setSessionPage(newPage);
                              loadSessions(detailCustomer.id, newPage);
                            }}
                          >
                            {t('Berikutnya ▶️')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeProfileTab === 'assets' && (
                <div className="card" style={{ padding: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)' }}>
                  <h4 style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--primary)', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>🔌</span>{' '}{t('Daftar Aset Perangkat yang Terpasang')}
                  </h4>
                  {!detailCustomer.deviceAssets || detailCustomer.deviceAssets.length === 0 ? (
                    <div className="text-center text-xs text-muted" style={{ padding: '40px' }}>
                      {t('📭 Tidak ada aset perangkat fisik yang tercatat terpasang pada pelanggan ini.')}
                    </div>
                  ) : (
                    <div className="table-container" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', opacity: 0.8 }}>
                            <th style={{ padding: '8px 4px' }}>{t('Kategori')}</th>
                            <th style={{ padding: '8px 4px' }}>{t('Perangkat')}</th>
                            <th style={{ padding: '8px 4px' }}>{t('Serial Number')}</th>
                            <th style={{ padding: '8px 4px' }}>{t('MAC Address')}</th>
                            <th style={{ padding: '8px 4px' }}>{t('Catatan')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailCustomer.deviceAssets.map((asset) => (
                            <tr key={asset.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                              <td style={{ padding: '8px 4px' }}>
                                <span className="badge badge-info" style={{ fontSize: '10px' }}>{asset.category}</span>
                              </td>
                              <td style={{ padding: '8px 4px', fontWeight: 600 }}>
                                {asset.brand} {asset.model}
                              </td>
                              <td style={{ padding: '8px 4px' }}>
                                <code>{asset.sn}</code>
                              </td>
                              <td style={{ padding: '8px 4px' }}>
                                {asset.macAddress ? <code>{asset.macAddress}</code> : '-'}
                              </td>
                              <td style={{ padding: '8px 4px', color: 'var(--text-muted)' }}>
                                {asset.notes || '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              {detailCustomer.phone && can(user, Action.SEND_MESSAGES) && can(user, Action.VIEW_CUSTOMER_SECRETS) && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleSendCredentials(detailCustomer.id)}
                  disabled={sendingCredentialsId !== null}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  {sendingCredentialsId === detailCustomer.id ? t('⌛ Mengirim...') : t('💬 Kirim Akun via WA')}
                </button>
              )}
              <button className="btn btn-ghost" onClick={() => setDetailCustomer(null)}>{t('Tutup')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
