'use client';
import { ispCurrency } from '@/lib/isp-money';
import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useRouter } from 'next/navigation';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import BottomBar from '@/components/BottomBar';
import LineStatus from '@/components/LineStatus';
import { PhotoButton, TicketPhoto } from '@/components/TicketPhoto';
import { useLanguage } from '@/components/LanguageProvider';
import BandwidthVisualizer from '@/components/BandwidthVisualizer';
import { 
  Wifi, 
  CreditCard, 
  Ticket, 
  LogOut, 
  CheckCircle, 
  AlertTriangle, 
  MessageSquare, 
  Send, 
  Upload, 
  RefreshCw, 
  User, 
  ShieldAlert, 
  FileText, 
  MapPin, 
  Phone,
  Signal,
  Activity,
  Gift,
  Copy
} from 'lucide-react';
import { billLines } from '@/lib/bill-lines';
import { invoiceCode, ticketCode } from '@/lib/codes';
import { copyText } from '@/lib/clipboard';
import { addMonths, periodOf } from '@/lib/time';
import { ispDate } from '@/lib/isp-zone';

interface CustomerPackage {
  id: string;
  name: string;
  speed: string;
  price: number;
  fupLimit?: number | null;
}

interface CustomerSession {
  id: string;
  sessionId: string | null;
  ipAddress: string | null;
  macAddress: string | null;
  bytesIn: number;
  bytesOut: number;
  connectedAt: string;
  disconnectedAt: string | null;
  terminateCause: string | null;
}

interface Odp {
  id: string;
  name: string;
  location: string;
}

interface Tenant {
  manualTransferInfo: string | null;
  name: string;
  phone: string;
  address: string;
  paymentGateway: string;
  referralEnabled?: boolean;
  slug?: string;
}

interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  pppoeUser: string;
  pppoePass: string;
  ipAddress: string | null;
  macAddress: string | null;
  status: string;
  suspendType: string | null;
  attenuation: number | null;
  odpPort: number | null;
  odp: Odp | null;
  package: CustomerPackage | null;
  tenant: Tenant | null;
  gracePeriodUntil: string | null;
  email?: string | null;
  telegramChatId?: string | null;
}

interface Invoice {
  id: string;
  period: string;
  amount: number;
  status: string;
  dueDate: string;
  paidDate: string | null;
  paidAmount: number | null;
  method: string | null;
  paymentUrl: string | null;
  baseAmount?: number | null;
  taxRate?: number | null;
  taxAmount?: number | null;
  taxType?: string | null;
  adminFee?: number | null;
  totalAmount?: number | null;
  prorataFactor?: number | null;
  prorataNote?: string | null;
  discountAmount?: number | null;
  isPayable?: boolean;
  isSkipped?: boolean;
  lockedReason?: string | null;
}

interface TicketMessage {
  id: string;
  sender: 'customer' | 'staff';
  message: string;
  photoKey?: string | null;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessage[];
}

interface ReferralReward {
  id: string;
  referrerId: string;
  beneficiaryId: string;
  status: 'PENDING' | 'REWARDED' | 'REDEEMED' | string;
  amount: number;
  createdAt: string;
  referee?: { name: string } | null;
}

interface ChatMessage {
  id: string;
  senderType: 'customer' | 'staff' | 'bot' | 'system' | string;
  senderName?: string | null;
  content: string;
  createdAt: string;
}

export default function ClientDashboardPage() {
  const { t, lang, money, number, period, date, time, setIsp } = useLanguage();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Authentication
  const [token, setToken] = useState<string | null>(null);
  
  // Data
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [sessions, setSessions] = useState<CustomerSession[]>([]);
  const [usage, setUsage] = useState<{
    totalGiB: number;
    downloadGiB: number;
    uploadGiB: number;
    month: number;
    year: number;
  } | null>(null);

  // UI States
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'billing' | 'tickets' | 'profile' | 'sessions' | 'referral'>('billing');
  const [refreshing, setRefreshing] = useState(false);

  // Referral states
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [tenantSlug, setTenantSlug] = useState<string | null>(null);
  const [referralStats, setReferralStats] = useState<{
    pendingAmount: number;
    activeAmount: number;
    redeemedAmount: number;
    totalReferralsCount: number;
  } | null>(null);
  const [referralRewards, setReferralRewards] = useState<ReferralReward[]>([]);
  const [referralSettings, setReferralSettings] = useState<{
    referralEnabled: boolean;
    referralRewardType: string;
    referralRewardValue: number;
    referralRefereeRewardEnabled: boolean;
    referralRefereeRewardType: string;
    referralRefereeRewardValue: number;
  } | null>(null);
  const [copiedReferralCode, setCopiedReferralCode] = useState(false);
  const [copiedReferralLink, setCopiedReferralLink] = useState(false);

  // Payment states
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'online' | 'manual' | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [advanceMonths, setAdvanceMonths] = useState<number>(0);
  // Price of one month paid in advance, tax and fee included
  // What the server will charge for the chosen months: some may be paid already
  // or fall in a temporary stop.
  const [advanceQuote, setAdvanceQuote] = useState<{ invoiceId: string; months: number; total: number | null } | null>(null);
  const chooseAdvance = async (invoiceId: string, months: number) => {
    setAdvanceMonths(months);
    if (months === 0) return;
    const res = await fetch(`/api/public/invoice/${invoiceId}?advance=${months}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setAdvanceQuote({ invoiceId, months, total: data?.combined?.total ?? null });
  };

  // E-Receipt states
  const [viewingReceipt, setViewingReceipt] = useState<Invoice | null>(null);

  // Ticket states
  const [showNewTicketModal, setShowNewTicketModal] = useState(false);
  const [newTicketSubject, setNewTicketSubject] = useState('');
  const [newTicketCategory, setNewTicketCategory] = useState('GANGGUAN');
  const [newTicketMessage, setNewTicketMessage] = useState('');
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  // One draft per ticket, so that it is never sent to another one.
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const replyMessage = selectedTicket ? replyDrafts[selectedTicket.id] ?? '' : '';
  const setReplyMessage = (ticketId: string, text: string) => setReplyDrafts((all) => ({ ...all, [ticketId]: text }));
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Global notice
  const [errorMsg, setErrorMsg] = useState('');

  // Profile management states
  const [emailInput, setEmailInput] = useState('');
  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  const [telegramPairing, setTelegramPairing] = useState<{
    linked: boolean;
    token?: string;
    botName?: string;
    expiresAt?: string;
    chatId?: string;
  } | null>(null);
  const [loadingTelegramPairing, setLoadingTelegramPairing] = useState(false);

  // Chat Widget States
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [chatUnread, setChatUnread] = useState(0);
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatPollRef = useRef<NodeJS.Timeout | null>(null);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);

  // Poll client conversation info
  useEffect(() => {
    if (!token) return;

    const fetchChat = async () => {
      try {
        const res = await fetch(isChatOpen ? '/api/client/chat?read=1' : '/api/client/chat', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.conversation) {
            setChatMessages(data.conversation.messages || []);
            setChatUnread(isChatOpen ? 0 : data.conversation.unreadByCustomer || 0);
          }
        }
      } catch (err) {
        console.error('Error fetching client chat:', err);
      }
    };

    fetchChat();

    if (isChatOpen) {
      chatPollRef.current = setInterval(() => {
        fetchChat();
      }, 3000);
    } else {
      chatPollRef.current = setInterval(() => {
        fetchChat();
      }, 15000); // Check every 15s for new messages when closed
    }

    return () => {
      if (chatPollRef.current) clearInterval(chatPollRef.current);
    };
  }, [token, isChatOpen]);

  // Scroll to bottom of chat when open
  useEffect(() => {
    if (isChatOpen) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, isChatOpen]);

  const handleSendChatMessage = async (e?: React.FormEvent, customText?: string) => {
    if (e) e.preventDefault();
    const textToSend = customText || chatText;
    if (!textToSend.trim() || chatSending || !token) return;

    setChatSending(true);
    setChatError('');
    if (!customText) setChatText('');
    // Give the text back, so that the customer does not have to type it again.
    const failed = (reason: string) => {
      setChatError(reason);
      if (!customText) setChatText(textToSend);
    };

    try {
      const res = await fetch('/api/client/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ content: textToSend })
      });
      if (res.ok) {
        const resDetail = await fetch('/api/client/chat?read=1', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        if (resDetail.ok) {
          const data = await resDetail.json();
          if (data.success && data.conversation) {
            setChatMessages(data.conversation.messages || []);
          }
        }
      } else {
        const data = await res.json().catch(() => null);
        failed(data?.error || 'Pesan gagal dikirim. Coba lagi.');
      }
    } catch (err) {
      console.error('Error sending chat message:', err);
      failed('Pesan gagal dikirim. Periksa koneksi Anda.');
    } finally {
      setChatSending(false);
    }
  };

  // Initial Load

  const fetchDashboardData = async (authToken: string) => {
    try {
      setRefreshing(true);
      const res = await fetch('/api/client/dashboard', {
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          handleLogout();
          return;
        }
        setErrorMsg(data.error || 'Gagal memuat data portal pelanggan.');
        setLoading(false);
        setRefreshing(false);
        return;
      }
      setErrorMsg('');
      setIsp(data.customer?.tenant);
      setCustomer(data.customer);
      setEmailInput(data.customer?.email || '');
      setInvoices(data.invoices);
      setTickets(data.tickets);
      setSessions(data.sessions || []);
      
      // Update selected ticket in place if open
      if (selectedTicket) {
        const updated = data.tickets.find((t: SupportTicket) => t.id === selectedTicket.id);
        if (updated) setSelectedTicket(updated);
      }

      // Fetch monthly usage
      try {
        const usageRes = await fetch('/api/client/usage', {
          headers: {
            'Authorization': `Bearer ${authToken}`
          }
        });
        if (usageRes.ok) {
          const usageData = await usageRes.json();
          if (usageData.success) {
            setUsage(usageData);
          }
        }
      } catch (usageErr) {
        console.error('Failed to fetch monthly usage:', usageErr);
      }

      // Fetch referral data
      try {
        await fetchReferralData(authToken);
      } catch (refErr) {
        console.error('Failed to fetch referral data:', refErr);
      }

      setLoading(false);
      setRefreshing(false);
    } catch (err) {
      console.error(err);
      setErrorMsg('Kesalahan koneksi ke server.');
      setLoading(false);
      setRefreshing(false);
    }
  };


  const fetchReferralData = async (authToken: string) => {
    try {
      const res = await fetch('/api/client/referral', {
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setReferralCode(data.referralCode);
          setTenantSlug(data.tenantSlug);
          setReferralSettings(data.tenantSettings);
          setReferralStats(data.stats);
          setReferralRewards(data.rewards || []);
        }
      }
    } catch (err) {
      console.error('Error fetching referral data:', err);
    }
  };

  const handleCopyReferralCode = async () => {
    if (!referralCode) return;
    if (!(await copyText(referralCode))) return;
    setCopiedReferralCode(true);
    setTimeout(() => setCopiedReferralCode(false), 2000);
  };

  const handleCopyReferralLink = async () => {
    if (!referralCode || !tenantSlug) return;
    const refLink = `${window.location.origin}/daftar/${tenantSlug}?ref=${referralCode}`;
    if (!(await copyText(refLink))) return;
    setCopiedReferralLink(true);
    setTimeout(() => setCopiedReferralLink(false), 2000);
  };

  const fetchTelegramPairing = async () => {
    if (!token) return;
    setLoadingTelegramPairing(true);
    try {
      const res = await fetch('/api/client/telegram-pairing', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setTelegramPairing(data);
      }
    } catch (err) {
      console.error('Error fetching telegram pairing status:', err);
    } finally {
      setLoadingTelegramPairing(false);
    }
  };


  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setIsSavingEmail(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/client/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ email: emailInput })
      });
      const data = await res.json();
      if (res.ok) {
        setCustomer(prev => prev ? { ...prev, email: data.email } : null);
        setIsEditingEmail(false);
      } else {
        setErrorMsg(data.error || 'Gagal memperbarui alamat email.');
      }
    } catch {
      setErrorMsg('Terjadi kesalahan koneksi saat memperbarui email.');
    } finally {
      setIsSavingEmail(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!token || !confirm(t('Apakah Anda yakin ingin mematikan notifikasi Telegram?'))) return;
    setLoadingTelegramPairing(true);
    try {
      const res = await fetch('/api/client/telegram-pairing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'unlink' })
      });
      if (res.ok) {
        setTelegramPairing(prev => prev ? { ...prev, linked: false, token: undefined, botName: undefined } : null);
        await fetchTelegramPairing();
      }
    } catch (err) {
      console.error('Error unlinking telegram:', err);
    } finally {
      setLoadingTelegramPairing(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('lnb_client_token');
    localStorage.removeItem('lnb_client_customer');
    router.push('/client/login');
  };

  // Online Payment Checkout Gateway Handler
  const handleOnlineCheckout = async (invoice: Invoice) => {
    const gateway = customer?.tenant?.paymentGateway;
    if (gateway === 'simulator' || gateway === 'tripay' || gateway === 'duitku' || gateway === 'sumopod') {
      // Not opened after a request, so the browser does not block it.
      window.open(`/invoice/${invoice.id}${advanceMonths > 0 ? `?advance=${advanceMonths}` : ''}`, '_blank');
      setSelectedInvoice(null);
      setPaymentMethod(null);
      return;
    }

    setCheckoutLoading(true);
    try {
      const res = await fetch('/api/client/payment/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ invoiceId: invoice.id, advanceMonths })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(t(data.error || 'Gagal membuat invoice checkout.'));
        setCheckoutLoading(false);
        return;
      }

      if (data.paymentUrl) {
        // Open payment gate redirect
        // (phones block a new tab opened after a request; use this one then)
        if (!window.open(data.paymentUrl, '_blank')) {
          window.location.href = data.paymentUrl;
          return;
        }
        // Refresh to check if pending details updated
        fetchDashboardData(token!);
        setSelectedInvoice(null);
        setPaymentMethod(null);
      } else {
        alert(t('Gagal mendapatkan url pembayaran online.'));
      }
    } catch (err) {
      console.error(err);
      alert(t('Gagal menghubungkan sistem pembayaran online.'));
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Manual Receipt Upload Handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setReceiptFile(file);
      setReceiptPreview(URL.createObjectURL(file));
      setUploadError('');
      setUploadSuccess('');
    }
  };

  const handleManualPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptFile || !selectedInvoice) return;

    setUploading(true);
    setUploadError('');
    setUploadSuccess('');

    const formData = new FormData();
    formData.append('invoiceId', selectedInvoice.id);
    formData.append('file', receiptFile);
    formData.append('advanceMonths', advanceMonths.toString());

    try {
      const res = await fetch('/api/client/payment/verify', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadError(data.error || 'Gagal mengirim bukti transfer.');
        setUploading(false);
        return;
      }
      setUploadSuccess('Sukses! Bukti transfer telah masuk antrean verifikasi.');
      setReceiptFile(null);
      setReceiptPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      
      // Auto refresh data
      setTimeout(() => {
        fetchDashboardData(token!);
        setSelectedInvoice(null);
        setPaymentMethod(null);
        setUploadSuccess('');
      }, 2000);

    } catch (err) {
      console.error(err);
      setUploadError('Kesalahan jaringan saat mengirim file.');
    } finally {
      setUploading(false);
    }
  };

  // Support Tickets Handlers
  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTicketSubject.trim() || !newTicketMessage.trim()) return;

    setIsSubmittingTicket(true);
    try {
      const res = await fetch('/api/client/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          subject: newTicketSubject,
          message: newTicketMessage,
          category: newTicketCategory
        })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(t(data.error || 'Gagal membuat tiket lapor.'));
        setIsSubmittingTicket(false);
        return;
      }
      setNewTicketSubject('');
      setNewTicketCategory('GANGGUAN');
      setNewTicketMessage('');
      setShowNewTicketModal(false);
      fetchDashboardData(token!);
    } catch (err) {
      console.error(err);
      alert(t('Terjadi kesalahan koneksi.'));
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  // Bills a customer still owes, and the one that has to be paid first.
  const owed = invoices.filter((inv) => ['terbit', 'jatuh_tempo'].includes(inv.status) && !inv.isSkipped);
  const owedTotal = owed.reduce((sum, inv) => sum + (inv.totalAmount ?? inv.amount), 0);
  const startPayment = (inv: Invoice) => {
    setSelectedInvoice(inv);
    setAdvanceMonths(0);
    setPaymentMethod(null);
  };
  const payNow = () => {
    setActiveTab('billing');
    const next = owed.find((inv) => inv.isPayable);
    if (next) startPayment(next);
  };

  const sendPhoto = async (file: File) => {
    if (!selectedTicket) return;
    setIsSendingReply(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await fetch(`/api/client/tickets/${selectedTicket.id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      if (res.ok) fetchDashboardData(token!);
      else alert(t((await res.json()).error || 'Gagal mengirim balasan.'));
    } catch {
      alert(t('Gagal mengirim balasan tiket.'));
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyMessage.trim() || !selectedTicket) return;

    setIsSendingReply(true);
    try {
      const res = await fetch(`/api/client/tickets/${selectedTicket.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ message: replyMessage })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(t(data.error || 'Gagal mengirim balasan.'));
        setIsSendingReply(false);
        return;
      }
      setReplyMessage(selectedTicket.id, '');
      fetchDashboardData(token!);
    } catch (err) {
      console.error(err);
      alert(t('Gagal mengirim balasan tiket.'));
    } finally {
      setIsSendingReply(false);
    }
  };

  const initialLoad = useEffectEvent(() => {
    const storedToken = localStorage.getItem('lnb_client_token');
    if (!storedToken) {
      router.push('/client/login');
      return;
    }
    setToken(storedToken);
    fetchDashboardData(storedToken);
  });
  useEffect(() => afterEffect(initialLoad), []);

  const loadTelegramPairing = useEffectEvent(() => fetchTelegramPairing());
  useEffect(() => {
    if (activeTab === 'profile' && token) return afterEffect(loadTelegramPairing);
  }, [activeTab, token]);

  // The month that has to be paid before the ones the server marks as locked.
  const oldestUnpaid = invoices.filter((inv) => inv.status === 'terbit' || inv.status === 'jatuh_tempo').map((inv) => inv.period).sort()[0] ?? '';
  // Stopped at the customer's request: nothing to pay to come back.
  const paused = customer?.status === 'isolir' && customer.suspendType === 'sementara';

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-full" style={{ height: '100vh', gap: '16px' }}>
        <div className="spinner spinner-lg" />
        <p className="text-muted" style={{ fontWeight: 600 }}>{t('Memuat halaman portal...')}</p>
      </div>
    );
  }

  if (errorMsg && !customer) {
    return (
      <div className="flex flex-col items-center justify-center min-h-full" style={{ height: '100vh', padding: '24px' }}>
        <div className="alert alert-error" style={{ maxWidth: '400px', width: '100%' }}>
          <ShieldAlert />
          <div>{t(errorMsg)}</div>
        </div>
        <div className="flex gap-2 mt-4">
          <button className="btn btn-primary" onClick={() => { setErrorMsg(''); setLoading(true); if (token) fetchDashboardData(token); }}>{t('Coba Lagi')}</button>
          <button className="btn btn-ghost" onClick={handleLogout}>{t('Kembali Login')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full" style={{ background: 'var(--bg-body)', color: 'var(--text-primary)' }}>
      {/* HEADER SECTION */}
      <header className="main-header portal-header" style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--glass-border)', background: 'var(--glass-bg)', backdropFilter: 'blur(16px)' }}>
        <div className="flex items-center gap-3">
          <div className="sidebar-brand-icon" style={{ width: '36px', height: '36px', flexShrink: 0, fontSize: '14px', background: 'linear-gradient(135deg, var(--primary), var(--secondary))' }}>
            {t('LN')}
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: '15px', fontWeight: 900, lineHeight: 1.25, whiteSpace: 'normal' }}>{customer?.tenant?.name || t('ISP Client Portal')}</h2>
            {/* On a phone the ISP's name needs both lines of the header. */}
            <p className="text-xs text-muted max-sm:hidden">{t('Dashboard Pelanggan Mandiri')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeSwitcher />
          <button className="btn btn-ghost btn-sm" onClick={() => fetchDashboardData(token!)} disabled={refreshing}>
            <RefreshCw className={refreshing ? 'spinner spinner-sm' : ''} />
            <span className="hidden md:inline">{t('Refresh')}</span>
          </button>
          <button className="btn btn-danger btn-sm" onClick={handleLogout}>
            <LogOut size={14} />
            <span className="hidden md:inline">{t('Keluar')}</span>
          </button>
        </div>
      </header>

      {/* DASHBOARD HERO / STATUS PANEL */}
      <section className="p-5 md:p-6" style={{ paddingBottom: '0' }}>
        <div className="card" style={{ background: 'linear-gradient(135deg, var(--bg-card), rgba(99, 132, 255, 0.04))', borderLeft: '4px solid var(--primary)' }}>
          <div className="flex flex-col max-md:flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <span className="text-xs text-muted" style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '1px' }}>{t('Selamat Datang')}</span>
              <h2 className="text-2xl font-semibold mb-1" style={{ letterSpacing: '-0.5px' }}>{customer?.name}</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-secondary mt-1.5">
                <span className="flex items-center gap-1"><User size={13} /> {t('ID:')} <strong>{customer?.id}</strong></span>
                <span className="text-muted">•</span>
                <span className="flex items-center gap-1"><Wifi size={13} /> {t('PPPoE:')} <strong>{customer?.pppoeUser}</strong></span>
                <span className="text-muted">•</span>
                <span className="flex items-center gap-1"><Phone size={13} /> {t('WA:')} <strong>{customer?.phone}</strong></span>
              </div>
            </div>

            {/* Connection Status Badge */}
            <div className="flex flex-col items-start md:items-end gap-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted font-bold">{t('STATUS LAYANAN:')}</span>
                <span className={`badge ${customer?.status === 'active' ? 'badge-active' : customer?.status === 'isolir' && !paused ? 'badge-isolir' : 'badge-nonaktif'}`}>
                  <span className="badge-dot" />
                  {customer?.status === 'active' ? t('AKTIF / NORMAL') : paused ? t('BERHENTI SEMENTARA') : customer?.status === 'isolir' ? t('TERISOLIR') : t('NONAKTIF')}
                </span>
              </div>
              
              {customer?.status === 'isolir' && !paused && (
                <div className="alert alert-warning py-1 px-2 text-xs" style={{ border: 'none', borderRadius: '4px' }}>
                  <AlertTriangle size={13} />
                  <span>{t('Internet diisolir. Selesaikan tagihan untuk aktif otomatis.')}</span>
                </div>
              )}
            </div>
          </div>
          {token && <LineStatus token={token} />}
        </div>
      </section>

      {/* METRIC GRID */}
      <section className={`p-5 md:p-6 ${activeTab === 'sessions' ? '' : 'phone-hide'}`} style={{ paddingTop: '16px', paddingBottom: '0' }}>
        <div className="kpi-grid" style={{ marginBottom: 0 }}>
          {/* Active Package Card */}
          <div className="kpi-card" style={{ '--kpi-color': 'var(--primary)' } as React.CSSProperties}>
            <div className="kpi-icon icon-box-primary">
              <Wifi />
            </div>
            <div className="kpi-info">
              <p className="kpi-label">{t('Paket Layanan Aktif')}</p>
              <h3 className="kpi-value" style={{ fontSize: '20px' }}>{customer?.package?.name || t('Belum Langganan')}</h3>
              <p className="text-xs text-muted mt-1">
                {t('Kecepatan:')} <strong>{customer?.package?.speed || '-'}</strong> | {money(customer?.package?.price ?? 0)}{t('/bln')}
              </p>
            </div>
          </div>

          {/* Usage Overview Card */}
          <div className="kpi-card" style={{ '--kpi-color': 'var(--purple)' } as React.CSSProperties}>
            <div className="kpi-icon icon-box-purple">
              <Activity size={22} />
            </div>
            <div className="kpi-info" style={{ width: '100%' }}>
              <p className="kpi-label">{t('Penggunaan Bandwidth Bulan Ini')}</p>
              <h3 className="kpi-value" style={{ fontSize: '20px' }}>
                {number(usage?.totalGiB ?? 0)} GiB
              </h3>
              
              <div className="flex justify-between text-xs text-secondary mt-2" style={{ gap: '12px' }}>
                <span className="flex items-center gap-1">
                  <span className="badge-dot" style={{ backgroundColor: 'var(--info)' }} />
                  Dl: <strong>{number(usage?.downloadGiB ?? 0)} GiB</strong>
                </span>
                <span className="flex items-center gap-1">
                  <span className="badge-dot" style={{ backgroundColor: 'var(--purple)' }} />
                  Ul: <strong>{number(usage?.uploadGiB ?? 0)} GiB</strong>
                </span>
              </div>
              
              {customer?.package?.fupLimit && customer.package.fupLimit > 0 ? (
                <>
                  <div style={{
                    height: '6px',
                    backgroundColor: 'var(--bg-input)',
                    borderRadius: '3px',
                    marginTop: '10px',
                    display: 'flex',
                    overflow: 'hidden'
                  }}>
                    <div style={{
                      width: `${Math.min(100, Math.round(((usage?.totalGiB || 0) / customer.package.fupLimit) * 100))}%`,
                      backgroundColor: (usage?.totalGiB || 0) >= customer.package.fupLimit ? 'var(--danger)' : 'var(--purple)',
                      height: '100%'
                    }} title={`${t('FUP Terpakai')}: ${Math.round(((usage?.totalGiB || 0) / customer.package.fupLimit) * 100)}%`} />
                  </div>
                  <div className="flex justify-between text-xs mt-2" style={{ fontSize: '10px', opacity: 0.8, gap: '4px', flexWrap: 'wrap' }}>
                    <span>{t('FUP Limit:')} <strong>{customer.package.fupLimit} GiB</strong></span>
                    <span>{t('Sisa:')} <strong>{Math.max(0, customer.package.fupLimit - (usage?.totalGiB || 0)).toFixed(2)} GiB</strong></span>
                  </div>
                  <div className="text-xs mt-1" style={{ fontSize: '9px', opacity: 0.6 }}>
                    {t('Reset Kuota:')} <strong>1 {period(periodOf(addMonths(ispDate(), 1)))}</strong>
                  </div>
                </>
              ) : (
                <>
                  {usage && usage.totalGiB > 0 ? (
                    <div style={{
                      height: '6px',
                      backgroundColor: 'var(--bg-input)',
                      borderRadius: '3px',
                      marginTop: '10px',
                      display: 'flex',
                      overflow: 'hidden'
                    }}>
                      <div style={{
                        width: `${Math.round((usage.downloadGiB / usage.totalGiB) * 100)}%`,
                        backgroundColor: 'var(--info)',
                        height: '100%'
                      }} title={`Download: ${Math.round((usage.downloadGiB / usage.totalGiB) * 100)}%`} />
                      <div style={{
                        width: `${Math.round((usage.uploadGiB / usage.totalGiB) * 100)}%`,
                        backgroundColor: 'var(--purple)',
                        height: '100%'
                      }} title={`Upload: ${Math.round((usage.uploadGiB / usage.totalGiB) * 100)}%`} />
                    </div>
                  ) : (
                    <div style={{
                      height: '6px',
                      backgroundColor: 'var(--bg-input)',
                      borderRadius: '3px',
                      marginTop: '10px'
                    }} />
                  )}
                  <div className="flex justify-between text-xs mt-2" style={{ fontSize: '10px', opacity: 0.8 }}>
                    <span>{t('FUP:')} <strong>{t('Unlimited / Tanpa Batas')}</strong></span>
                  </div>
                </>
              )}
              
              <p className="text-xs text-muted mt-2" style={{ fontSize: '10px' }}>
                {t('Periode:')} <strong>
                  {period(periodOf(usage ?? ispDate()))}
                </strong>
              </p>
            </div>
          </div>

          {/* Attenuation Signal Card */}
          <div className="kpi-card" style={{ '--kpi-color': 'var(--success)' } as React.CSSProperties}>
            <div className="kpi-icon icon-box-success">
              <Signal />
            </div>
            <div className="kpi-info">
              <p className="kpi-label">{t('Redaman & Sinyal FO')}</p>
              <h3 className="kpi-value" style={{ fontSize: '20px' }}>
                {customer?.attenuation !== null ? `${customer?.attenuation} dBm` : '-'}
              </h3>
              <p className="text-xs text-muted mt-1">
                {t('Kondisi:')} <strong>
                  {customer?.attenuation === null || customer?.attenuation === undefined ? t('Offline/Tidak Terdeteksi') :
                   (customer.attenuation ?? -99) >= -23 ? t('Sangat Baik (Lancar)') :
                   (customer.attenuation ?? -99) >= -27 ? t('Normal (Cukup)') : t('Buruk (Rentan Los)')}
                </strong>
              </p>
            </div>
          </div>

          {/* Network Connection Info Card */}
          <div className="kpi-card" style={{ '--kpi-color': 'var(--info)' } as React.CSSProperties}>
            <div className="kpi-icon icon-box-info">
              <MapPin />
            </div>
            <div className="kpi-info">
              <p className="kpi-label">{t('Jalur Koneksi Terminal')}</p>
              <h3 className="kpi-value" style={{ fontSize: '20px' }}>{customer?.odp?.name || t('Direct / LAN')}</h3>
              <p className="text-xs text-muted mt-1">
                {t('Port ODP:')} <strong>{customer?.odpPort || '-'}</strong> | {customer?.odp?.location || 'N/A'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* REAL-TIME BANDWIDTH VISUALIZER */}
      <section className={`p-5 md:p-6 ${activeTab === 'sessions' ? '' : 'phone-hide'}`} style={{ paddingTop: '16px', paddingBottom: '0' }}>
        {token && <BandwidthVisualizer token={token} />}
      </section>

      {/* CORE NAVIGATION TABS */}
      <section className="p-5 md:p-6 phone-hide" style={{ paddingTop: '16px', paddingBottom: '0' }}>
        <div className="tabs">
          <button 
            className={`tab-btn ${activeTab === 'billing' ? 'active' : ''}`}
            onClick={() => setActiveTab('billing')}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <CreditCard size={15} /> {t('Riwayat Tagihan & Pembayaran')}
          </button>
          <button 
            className={`tab-btn ${activeTab === 'tickets' ? 'active' : ''}`}
            onClick={() => setActiveTab('tickets')}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <Ticket size={15} /> {t('Tiket Support & Gangguan')}
            {tickets.filter(ticket => ['OPEN', 'IN_PROGRESS', 'PENDING'].includes(ticket.status?.toUpperCase())).length > 0 && (
              <span className="badge-count" style={{ background: 'var(--danger)', color: '#fff', fontSize: '9px', padding: '1px 6px', borderRadius: '10px', marginLeft: '4px' }}>
                {tickets.filter(ticket => ['OPEN', 'IN_PROGRESS', 'PENDING'].includes(ticket.status?.toUpperCase())).length}
              </span>
            )}
          </button>
          <button 
            className={`tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <User size={15} /> {t('Profil Pelanggan & Detail')}
          </button>
          <button 
            className={`tab-btn ${activeTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setActiveTab('sessions')}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <Activity size={15} /> {t('Riwayat Koneksi')}
          </button>
          {customer?.tenant?.referralEnabled && (
            <button 
              className={`tab-btn ${activeTab === 'referral' ? 'active' : ''}`}
              onClick={() => setActiveTab('referral')}
              style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
            >
              <Gift size={15} /> {t('Program Referral')}
            </button>
          )}
        </div>
      </section>

      {/* MAIN VIEW CONTENT AREA */}
      <main className="portal-main p-5 md:p-6" style={{ paddingTop: '12px', flex: 1 }}>
        {errorMsg && (
          <div className="alert alert-error mb-4" role="alert">
            <ShieldAlert size={16} />
            <span className="flex-1">{t(errorMsg)}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setErrorMsg('')} aria-label={t('Tutup pesan')}>✕</button>
          </div>
        )}

        {/* 1. BILLING TAB */}
        {activeTab === 'billing' && (
          <div className="space-y-4">
            <div className="card phone-only portal-due">
              {owed.length === 0 ? (
                <div className="font-bold">{t('✅ Tidak ada tagihan yang harus dibayar')}</div>
              ) : (
                <>
                  <div className="text-xs text-muted">{t('Belum dibayar ({n} tagihan)', { n: owed.length })}</div>
                  <div className="portal-due-total">{money(owedTotal)}</div>
                  <button className="btn btn-primary w-full" onClick={payNow}>{t('Bayar Sekarang')}</button>
                </>
              )}
            </div>
            <div className="card">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-semibold text-lg" style={{ letterSpacing: '-0.3px' }}>{t('Semua Tagihan Bulanan')}</h3>
                <p className="text-xs text-muted">{t('Klik Bayar pada tagihan belum lunas')}</p>
              </div>

              {invoices.length === 0 ? (
                <div className="empty-state">
                  <FileText />
                  <h3>{t('Belum Ada Riwayat Tagihan')}</h3>
                  <p>{t('Sistem belum menerbitkan tagihan untuk akun internet Anda.')}</p>
                </div>
              ) : (
                <div className="table-container">
                  <table className="data-table stack-table">
                    <thead>
                      <tr>
                        <th>{t('Periode')}</th>
                        <th>{t('Batas Tempo')}</th>
                        <th>{t('Jumlah Tagihan')}</th>
                        <th>{t('Status')}</th>
                        <th>{t('Metode / Tgl Bayar')}</th>
                        <th className="text-right">{t('Aksi')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="font-bold cell-title">{period(inv.period)}</td>
                          <td className="cell-due" data-label={t('Batas Tempo')}>{date(inv.dueDate)}</td>
                          <td className="cell-main">
                            <div className="font-bold text-primary">{money(inv.totalAmount ?? inv.amount)}</div>
                            {((inv.totalAmount && inv.totalAmount !== inv.amount) || (inv.prorataFactor && inv.prorataFactor < 1)) && (
                              <div className="text-muted" style={{ fontSize: '10px', marginTop: '2px' }}>
                                {t('(Dasar:')} {money(inv.amount)}
                                {inv.prorataFactor && inv.prorataFactor < 1 ? ` • ${t('Prorata')} ${Math.round(inv.prorataFactor * 100)}%` : ''}
                                {inv.taxAmount ? ` • ${t('PPN')} ${inv.taxRate}%` : ''}
                                {inv.adminFee ? t(' • Admin') : ''}
                                {inv.discountAmount ? ` • ${t('Diskon')} ${money(inv.discountAmount)}` : ''})
                              </div>
                            )}
                          </td>
                          <td className="cell-badge">
                            {inv.status === 'lunas' ? (
                              <span className="badge badge-lunas">{t('LUNAS')}</span>
                            ) : inv.isSkipped ? (
                              <span className="badge badge-nonaktif" style={{ background: '#4b5563', color: '#f3f4f6' }}>{t('DIBEBASKAN')}</span>
                            ) : inv.status === 'batal' ? (
                              <span className="badge badge-nonaktif">{t('DIBATALKAN')}</span>
                            ) : !inv.isPayable ? (
                              <span className="badge badge-isolir" style={{ background: 'var(--danger)', color: '#fff' }}>{t('DIKUNCI')}</span>
                            ) : inv.status === 'jatuh_tempo' ? (
                              <span className="badge badge-isolir">{t('TERTUNGGAK')}</span>
                            ) : (
                              <span className="badge badge-draft">{t('BELUM BAYAR')}</span>
                            )}
                          </td>
                          <td className={inv.status === 'lunas' ? 'cell-code' : 'cell-hide'}>
                            {inv.status === 'lunas' ? (
                              <div className="text-xs">
                                <span className="font-semibold" style={{ textTransform: 'uppercase' }}>{t(inv.method || 'Transfer')}</span>
                                <div className="text-muted" style={{ fontSize: '10px' }}>
                                  {inv.paidDate ? date(inv.paidDate) : ''}
                                </div>
                              </div>
                            ) : '-'}
                          </td>
                          <td className="text-right cell-actions">
                            {inv.status !== 'lunas' ? (
                              inv.status === 'batal' ? null : inv.isSkipped ? (
                                <span className="text-xs text-muted">{t('Bebas Tagihan')}</span>
                              ) : (
                                <div className="flex flex-col items-end gap-1">
                                  <button 
                                    className="btn btn-primary btn-sm"
                                    disabled={!inv.isPayable}
                                    onClick={() => { if (inv.isPayable) startPayment(inv); }}
                                  >
                                    {t('Bayar Sekarang')}
                                  </button>
                                  {inv.lockedReason && (
                                    <span className="text-xs text-muted" style={{ fontSize: '10px' }}>
                                      🔒 {t('Selesaikan tagihan periode {period} terlebih dahulu', { period: period(oldestUnpaid) })}
                                    </span>
                                  )}
                                </div>
                              )
                            ) : (
                              <button 
                                className="btn btn-ghost btn-sm"
                                style={{ gap: '4px' }}
                                onClick={() => setViewingReceipt(inv)}
                              >
                                <FileText size={13} />
                                {t('Receipt')}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. TICKETS TAB */}
        {activeTab === 'tickets' && (
          <div className="grid grid-7-3 pb-24 md:pb-0" style={{ gap: '20px' }}>
            {/* List Tickets (bottom space: the reply box scrolls clear of the chat button) */}
            <div className="card">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-semibold text-lg" style={{ letterSpacing: '-0.3px' }}>{t('Tiket Laporan Gangguan')}</h3>
                <button className="btn btn-primary btn-sm" onClick={() => setShowNewTicketModal(true)}>
                  {t('Buat Laporan Baru')}
                </button>
              </div>

              {tickets.length === 0 ? (
                <div className="empty-state">
                  <MessageSquare />
                  <h3>{t('Koneksi Anda Aman & Bersih')}</h3>
                  <p>{t('Belum ada tiket laporan kendala yang dibuat.')}</p>
                </div>
              ) : (
                <div className="table-container">
                  <table className="data-table stack-table">
                    <thead>
                      <tr>
                        <th>{t('Tiket ID')}</th>
                        <th>{t('Subjek Gangguan')}</th>
                        <th>{t('Prioritas')}</th>
                        <th>{t('Tgl Lapor')}</th>
                        <th>{t('Status')}</th>
                        <th className="text-right">{t('Aksi')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tickets.map((ticket) => (
                        <tr key={ticket.id} className={selectedTicket?.id === ticket.id ? 'active' : ''} style={selectedTicket?.id === ticket.id ? { background: 'rgba(59, 130, 246, 0.06)' } : {}}>
                          <td className="font-bold text-xs cell-code">{ticketCode(ticket.id)}</td>
                          <td className="cell-main">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold truncate" style={{ maxWidth: '180px' }}>{ticket.subject}</span>
                              <span className="badge text-xs" style={{ background: 'rgba(99, 132, 255, 0.1)', color: 'var(--primary-clr)', fontSize: '10px', padding: '1px 6px' }}>
                                {t(ticket.category || 'LAINNYA')}
                              </span>
                            </div>
                            <span className="text-xs text-muted block mt-1">
                              {t('Pesan terakhir:')} {ticket.messages?.[ticket.messages.length - 1]?.message.slice(0, 30) || ''}...
                            </span>
                          </td>
                          <td className={['HIGH', 'URGENT'].includes(ticket.priority?.toUpperCase()) ? 'cell-line' : 'cell-hide'}>
                            <span className={`badge text-xs ${['HIGH', 'URGENT'].includes(ticket.priority?.toUpperCase()) ? 'badge-danger' : 'badge-info'}`}>
                              {['HIGH', 'URGENT'].includes(ticket.priority?.toUpperCase()) ? t('TINGGI') : t('NORMAL')}
                            </span>
                          </td>
                          <td className="text-xs cell-title">{date(ticket.createdAt, { day: 'numeric', month: 'short' })}</td>
                          <td className="cell-badge">
                            <span className={`badge ${
                              ticket.status?.toUpperCase() === 'OPEN' ? 'badge-isolir' : 
                              ticket.status?.toUpperCase() === 'IN_PROGRESS' ? 'badge-active' :
                              ticket.status?.toUpperCase() === 'PENDING' ? 'badge-draft' :
                              ticket.status?.toUpperCase() === 'RESOLVED' ? 'badge-lunas' : 'badge-nonaktif'
                            }`}>
                              {ticket.status?.toUpperCase()}
                            </span>
                          </td>
                          <td className="text-right cell-actions">
                            <button 
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                setSelectedTicket(ticket);
                                // On a phone the conversation is below the list.
                                requestAnimationFrame(() => document.getElementById('ticket-thread')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
                              }}
                            >
                              {t('Buka Chat')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Chat Thread Panel */}
            <div id="ticket-thread" className={`card flex flex-col ${selectedTicket ? '' : 'phone-hide'}`} style={{ minHeight: '450px', padding: '0', overflow: 'hidden' }}>
              {selectedTicket ? (
                <div className="flex flex-col h-full" style={{ height: '450px' }}>
                  {/* Chat Header */}
                  <div className="card-header" style={{ padding: '12px 16px', background: 'var(--bg-card-hover)' }}>
                    <div>
                      <span className="text-xs text-muted">{t('TIKET')} {ticketCode(selectedTicket.id)}</span>
                      <h4 className="font-bold truncate" style={{ maxWidth: '220px', fontSize: '13px' }}>{selectedTicket.subject}</h4>
                    </div>
                    <span className={`badge btn-sm ml-auto ${
                      selectedTicket.status?.toUpperCase() === 'OPEN' ? 'badge-isolir' :
                      selectedTicket.status?.toUpperCase() === 'IN_PROGRESS' ? 'badge-active' :
                      selectedTicket.status?.toUpperCase() === 'PENDING' ? 'badge-draft' :
                      selectedTicket.status?.toUpperCase() === 'RESOLVED' ? 'badge-lunas' : 'badge-nonaktif'
                    }`}>
                      {selectedTicket.status?.toUpperCase()}
                    </span>
                  </div>

                  {/* Message History */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ background: 'var(--bg-input)' }}>
                    {selectedTicket.messages.map((m) => {
                      const isCustomer = m.sender === 'customer';
                      return (
                        <div key={m.id} className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}>
                          <div 
                            style={{ 
                              maxWidth: '80%', 
                              padding: '10px 14px', 
                              borderRadius: '12px',
                              borderBottomRightRadius: isCustomer ? '2px' : '12px',
                              borderBottomLeftRadius: isCustomer ? '12px' : '2px',
                              background: isCustomer ? 'var(--primary)' : 'var(--bg-card)',
                              color: isCustomer ? '#fff' : 'var(--text-primary)',
                              fontSize: '13px',
                              border: isCustomer ? 'none' : '1px solid var(--glass-border)'
                            }}
                          >
                            {m.photoKey && <TicketPhoto src={`/api/client/tickets/${selectedTicket.id}/photos/${m.id}`} token={token ?? undefined} />}
                            <p>{m.message}</p>
                          </div>
                          <span className="text-xs text-muted mt-1" style={{ fontSize: '10px' }}>
                            {isCustomer ? t('Anda') : (customer?.tenant?.name || t('Admin'))} • {date(m.createdAt) === date(new Date()) ? '' : `${date(m.createdAt)} `}{time(m.createdAt)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Chat Input */}
                  {selectedTicket.status?.toUpperCase() !== 'RESOLVED' && selectedTicket.status?.toUpperCase() !== 'CLOSED' ? (
                    <form className="p-3 flex gap-2 border-t" onSubmit={handleSendReply} style={{ borderColor: 'var(--glass-border)' }}>
                      <PhotoButton disabled={isSendingReply} onPick={sendPhoto} />
                      <input 
                        type="text" 
                        className="form-input flex-1" 
                        placeholder={t('Ketik balasan Anda...')}
                        value={replyMessage}
                        onChange={e => setReplyMessage(selectedTicket.id, e.target.value)}
                        required
                        disabled={isSendingReply}
                      />
                      <button className="btn btn-primary btn-icon" type="submit" disabled={isSendingReply || !replyMessage.trim()}>
                        <Send size={15} />
                      </button>
                    </form>
                  ) : (
                    <div className="p-4 text-center text-xs text-muted" style={{ background: 'var(--bg-card-hover)' }}>
                      {t('🔒 Tiket ini telah ditutup/diselesaikan. Buat tiket baru jika masalah masih berlanjut.')}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 text-center p-6 text-muted">
                  <MessageSquare size={48} className="mb-3" style={{ opacity: 0.3 }} />
                  <h4 className="font-semibold text-secondary">{t('Pilih Tiket')}</h4>
                  <p className="text-xs max-w-xl mx-auto">{t('Klik "Buka Chat" pada daftar tiket untuk melihat percakapan live dengan tim Customer Service kami.')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. PROFILE TAB */}
        {activeTab === 'profile' && customer?.tenant?.referralEnabled && (
          <button className="btn btn-secondary w-full mb-4 phone-only" onClick={() => setActiveTab('referral')}>
            <Gift size={15} /> {t('Program Referral')}
          </button>
        )}
        {activeTab === 'profile' && (
          <div className="card max-w-3xl mx-auto">
            <h3 className="font-semibold text-lg mb-4" style={{ letterSpacing: '-0.3px' }}>{t('Informasi Lengkap Akun')}</h3>
            <div className="grid grid-cols-1 max-md:grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="data-row">
                  <span className="data-row-label">{t('Nama Pelanggan')}</span>
                  <span className="data-row-value">{customer?.name}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('ID Pelanggan')}</span>
                  <span className="data-row-value font-mono">{customer?.id}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('Nomor WhatsApp')}</span>
                  <span className="data-row-value">{customer?.phone}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('Alamat Pemasangan')}</span>
                  <span className="data-row-value text-right" style={{ maxWidth: '180px' }}>{customer?.address}</span>
                </div>
                <div className="data-row flex flex-col items-start gap-1">
                  <span className="data-row-label">{t('Alamat Email')}</span>
                  {isEditingEmail ? (
                    <form onSubmit={handleSaveEmail} className="flex gap-2 items-center w-full mt-1">
                      <input
                        type="email"
                        className="form-input text-xs flex-1"
                        style={{ height: '32px', padding: '4px 8px' }}
                        value={emailInput}
                        onChange={e => setEmailInput(e.target.value)}
                        placeholder={t('Contoh: nama@domain.com')}
                        required
                        disabled={isSavingEmail}
                      />
                      <button
                        type="submit"
                        className="btn btn-primary text-xs"
                        style={{ padding: '4px 12px', height: '32px' }}
                        disabled={isSavingEmail}
                      >
                        {isSavingEmail ? t('Menyimpan...') : t('Simpan')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary text-xs"
                        style={{ padding: '4px 12px', height: '32px' }}
                        onClick={() => {
                          setIsEditingEmail(false);
                          setEmailInput(customer?.email || '');
                        }}
                        disabled={isSavingEmail}
                      >
                        {t('Batal')}
                      </button>
                    </form>
                  ) : (
                    <div className="flex justify-between items-center w-full">
                      <span className="data-row-value">{customer?.email || t('Belum Terdaftar')}</span>
                      <button
                        onClick={() => setIsEditingEmail(true)}
                        className="btn btn-secondary text-xs"
                        style={{ padding: '2px 8px' }}
                      >
                        {customer?.email ? t('Ubah') : t('Tambah')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div className="data-row">
                  <span className="data-row-label">{t('PPPoE Username')}</span>
                  <span className="data-row-value font-mono">{customer?.pppoeUser}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('PPPoE Password')}</span>
                  <span className="data-row-value font-mono">{customer?.pppoePass}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('IP Address')}</span>
                  <span className="data-row-value font-mono">{customer?.ipAddress || t('Dynamic IP')}</span>
                </div>
                <div className="data-row">
                  <span className="data-row-label">{t('MAC Address')}</span>
                  <span className="data-row-value font-mono">{customer?.macAddress || '-'}</span>
                </div>
              </div>
            </div>

            <div className="divider-lg" />
            
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2" style={{ letterSpacing: '-0.3px', margin: 0 }}>
              <Send size={14} className="text-primary" /> {t('Integrasi Telegram Bot (Fallback Alert)')}
            </h3>
            <p className="text-xs text-muted mb-4 leading-relaxed">
              {t('Tautkan akun Telegram Anda untuk menerima tagihan bulanan dan pemberitahuan sistem instan secara gratis saat WhatsApp Gateway offline.')}
            </p>

            {loadingTelegramPairing ? (
              <div className="flex items-center gap-2 text-xs text-muted">
                <RefreshCw size={14} className="animate-spin" /> {t('Memuat status integrasi...')}
              </div>
            ) : telegramPairing?.linked ? (
              <div className="p-4 rounded-lg flex items-center justify-between" style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.15)' }}>
                <div className="flex items-center gap-3">
                  <span style={{ fontSize: 24 }}>✅</span>
                  <div>
                    <div className="font-semibold text-sm" style={{ color: '#10b981' }}>{t('Terhubung dengan Telegram')}</div>
                    <div className="text-xs text-muted mt-0.5">{t('Chat ID Anda:')} <code className="font-mono">{telegramPairing.chatId}</code></div>
                  </div>
                </div>
                <button
                  onClick={handleUnlinkTelegram}
                  className="btn btn-danger text-xs"
                  style={{ padding: '6px 12px' }}
                >
                  {t('Putuskan Tautan')}
                </button>
              </div>
            ) : telegramPairing?.token ? (
              <div className="p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">{t('Langkah Penautan:')}</div>
                  <ol className="list-decimal list-inside text-xs space-y-1.5 text-muted" style={{ paddingLeft: 4 }}>
                    <li>{t('Buka bot Telegram kami:')} <a href={`https://t.me/${telegramPairing.botName}?start=${telegramPairing.token}`} target="_blank" rel="noopener noreferrer" className="font-bold text-primary">@{telegramPairing.botName}</a>.</li>
                    <li>{t('Kirim perintah start yang terisi otomatis atau ketik')} <code className="font-mono bg-dark p-0.5 rounded">{t('/start')} {telegramPairing.token}</code> {t('di chat.')}</li>
                    <li>{t('Akun Anda akan otomatis terhubung seketika!')}</li>
                  </ol>
                  <div className="flex flex-wrap items-center gap-3 mt-2">
                    <a
                      href={`https://t.me/${telegramPairing.botName}?start=${telegramPairing.token}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary text-xs flex items-center gap-1.5"
                      style={{ padding: '8px 16px', textDecoration: 'none' }}
                    >
                      <Send size={14} /> {t('Hubungkan ke @')}{telegramPairing.botName}
                    </a>
                    <span className="text-xs text-muted">
                      {t('Kode kedaluwarsa dalam 15 menit.')}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-muted">{t('Gagal mendapatkan informasi bot Telegram. Pastikan admin telah mengonfigurasi Telegram Bot di pengaturan.')}</div>
            )}

            <div className="divider-lg" />
            <div className="info-panel flex gap-3 items-start" style={{ background: 'rgba(99, 132, 255, 0.03)' }}>
              <Signal size={20} className="text-primary" style={{ marginTop: '2px' }} />
              <div>
                <h5 className="font-semibold text-secondary" style={{ fontSize: '13px' }}>{t('Butuh Bantuan Administrasi / Perubahan Layanan?')}</h5>
                <p className="text-xs text-muted mt-1">{t('Apabila Anda ingin mengganti paket bandwidth internet, memindahkan posisi terminal ODP fiber, atau melakukan perbaikan biodata terdaftar, silakan ajukan melalui tab')} <strong>{t('Tiket Support')}</strong> {t('atau hubungi WhatsApp Admin di')} <strong>{customer?.tenant?.phone || t('ISP Anda')}</strong>.</p>
              </div>
            </div>
          </div>
        )}

        {/* 4. SESSIONS TAB */}
        {activeTab === 'sessions' && (
          <div className="card max-w-4xl mx-auto">
            <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
              <h3 className="font-semibold text-lg" style={{ letterSpacing: '-0.3px' }}>{t('Riwayat Koneksi Sesi PPPoE (10 Terakhir)')}</h3>
              <span className="text-xs text-muted font-semibold">{t('Total Sesi:')} {sessions.length}</span>
            </div>

            {sessions.length === 0 ? (
              <div className="empty-state">
                <Activity size={48} className="mb-3 text-muted" style={{ opacity: 0.3 }} />
                <h3>{t('Belum Ada Riwayat Koneksi')}</h3>
                <p>{t('Belum ada data sesi PPPoE yang tercatat untuk akun Anda.')}</p>
              </div>
            ) : (
              <div className="table-container">
                <table className="data-table stack-table" style={{ fontSize: '13px' }}>
                  <thead>
                    <tr>
                      <th>{t('Status')}</th>
                      <th>{t('Waktu Mulai')}</th>
                      <th>{t('Durasi')}</th>
                      <th>{t('IP & MAC Address')}</th>
                      <th className="text-right">{t('Volume Data (Upload / Download)')}</th>
                      <th className="text-right">{t('Sebab Berhenti')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => {
                      const isOnline = !s.disconnectedAt;
                      
                      // format bytes helper internally
                      const getFormattedBytes = (bytes: number) => {
                        if (!bytes || bytes === 0) return '0 B';
                        const k = 1024;
                        const sizes = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
                        const i = Math.floor(Math.log(bytes) / Math.log(k));
                        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
                      };

                      // format duration helper internally
                      const getFormattedDuration = (startStr: string, endStr: string | null) => {
                        const start = new Date(startStr);
                        const end = endStr ? new Date(endStr) : new Date();
                        const diffMs = end.getTime() - start.getTime();
                        if (diffMs < 0) return t('{s}d', { s: 0 });
                        const diffSecs = Math.floor(diffMs / 1000);
                        const diffMins = Math.floor(diffSecs / 60);
                        const diffHours = Math.floor(diffMins / 60);
                        const diffDays = Math.floor(diffHours / 24);

                        if (diffDays > 0) return t('{d}h {h}j', { d: diffDays, h: diffHours % 24 });
                        if (diffHours > 0) return t('{h}j {m}m', { h: diffHours, m: diffMins % 60 });
                        if (diffMins > 0) return t('{m}m {s}d', { m: diffMins, s: diffSecs % 60 });
                        return t('{s}d', { s: diffSecs });
                      };

                      return (
                        <tr key={s.id} style={{ opacity: isOnline ? 1 : 0.85 }}>
                          <td className="cell-badge">
                            <span 
                              className={`badge ${isOnline ? 'badge-lunas' : 'badge-draft'}`} 
                              style={{ 
                                display: 'inline-flex', 
                                alignItems: 'center', 
                                gap: '4px', 
                                padding: '2px 8px', 
                                fontSize: '10px',
                                background: isOnline ? 'rgba(16, 185, 129, 0.1)' : 'rgba(255,255,255,0.05)',
                                color: isOnline ? '#10b981' : 'var(--text-secondary)'
                              }}
                            >
                              <span className="badge-dot" style={{ backgroundColor: isOnline ? '#10b981' : 'var(--text-muted)' }} />
                              {isOnline ? t('ONLINE') : t('OFFLINE')}
                            </span>
                          </td>
                          <td className="cell-title">
                            <div className="font-bold">{date(s.connectedAt)}</div>
                            <div className="text-xs text-muted">{time(s.connectedAt)}</div>
                          </td>
                          <td className="font-bold cell-line" data-label={t('Durasi')}>
                            {getFormattedDuration(s.connectedAt, s.disconnectedAt)}
                          </td>
                          <td className="cell-code">
                            <code style={{ color: 'var(--primary-clr)' }}>{s.ipAddress || '-'}</code>
                            <div className="text-xs text-muted" style={{ fontSize: '10px' }}>{s.macAddress || '-'}</div>
                          </td>
                          <td className={s.bytesIn + s.bytesOut > 0 ? 'text-right font-bold cell-main' : 'cell-hide'}>
                            {/* The router script reports no volume; "0 B" would say that nothing was used. */}
                            {s.bytesIn + s.bytesOut > 0 ? (
                              <>
                                <div style={{ color: '#f97316' }}>↑ {getFormattedBytes(s.bytesIn)}</div>
                                <div style={{ color: '#3b82f6' }}>↓ {getFormattedBytes(s.bytesOut)}</div>
                              </>
                            ) : '-'}
                          </td>
                          <td className={s.terminateCause ? 'text-right text-muted text-xs cell-line' : 'cell-hide'} style={{ textTransform: 'capitalize' }}>
                            {s.terminateCause || '-'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 5. REFERRAL TAB */}
        {activeTab === 'referral' && (
          <div className="space-y-6 max-w-4xl mx-auto">
            {/* Banner Promo */}
            <div className="card" style={{
              background: 'linear-gradient(135deg, rgba(168, 85, 247, 0.08), rgba(99, 132, 255, 0.08))',
              border: '1px solid rgba(168, 85, 247, 0.2)',
              borderRadius: '12px',
              padding: '24px',
              position: 'relative',
              overflow: 'hidden'
            }}>
              <div style={{ position: 'relative', zIndex: 1 }}>
                <h3 className="text-xl font-bold flex items-center gap-2 mb-2" style={{ color: 'var(--primary-clr)', margin: 0 }}>
                  <Gift style={{ color: '#f59e0b' }} /> {t('Bagikan Internet, Dapatkan Diskon Tagihan!')}
                </h3>
                <p className="text-sm text-muted leading-relaxed" style={{ maxWidth: '600px', margin: '8px 0 0 0' }}>
                  {t('Undang teman, keluarga, atau tetangga Anda untuk berlangganan internet.')}
                  {referralSettings?.referralEnabled && (
                    <>
                      {' '}{t('Anda akan mendapatkan potongan tagihan sebesar')}{' '}
                      <strong>
                        {referralSettings.referralRewardType === 'flat'
                          ? `${money(referralSettings.referralRewardValue)}`
                          : `${referralSettings.referralRewardValue}%`
                        }
                      </strong>
                      {' '}{t('untuk setiap teman yang mendaftar dan melunasi tagihan pertama mereka.')}
                      {referralSettings.referralRefereeRewardEnabled && (
                        <>
                          {' '}{t('Selain itu, teman yang Anda undang juga akan mendapatkan diskon langsung sebesar')}{' '}
                          <strong>
                            {referralSettings.referralRefereeRewardType === 'flat'
                              ? `${money(referralSettings.referralRefereeRewardValue)}`
                              : `${referralSettings.referralRefereeRewardValue}%`
                            }
                          </strong>
                          {' '}{t('pada tagihan pertama mereka!')}
                        </>
                      )}
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Sharing Tools */}
            <div className="grid max-md:grid-cols-1 md:grid-cols-2 gap-4">
              {/* Code Card */}
              <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
                <h4 className="text-sm font-semibold text-secondary mb-3 flex items-center gap-1.5" style={{ margin: '0 0 12px 0' }}>
                  <span>{t('Kode Referral Anda')}</span>
                </h4>
                <p className="text-xs text-muted mb-4" style={{ margin: '0 0 16px 0' }}>{t('Teman Anda dapat memasukkan kode ini secara manual saat mendaftar di form pendaftaran.')}</p>
                <div className="flex items-center gap-2">
                  <div className="font-mono text-lg font-bold px-4 py-2 rounded bg-input border flex-1 text-center" style={{ letterSpacing: '2px', background: 'var(--bg-input)', borderColor: 'var(--border-color)', padding: '8px 16px' }}>
                    {referralCode || t('Membuat kode...')}
                  </div>
                  <button 
                    className="btn btn-secondary flex items-center gap-1.5"
                    onClick={handleCopyReferralCode}
                    disabled={!referralCode}
                    style={{ height: '42px', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    {copiedReferralCode ? (
                      <>
                        <CheckCircle size={14} style={{ color: '#10b981' }} />
                        <span>{t('Disalin')}</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        <span>{t('Salin')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Link Card */}
              <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
                <h4 className="text-sm font-semibold text-secondary mb-3 flex items-center gap-1.5" style={{ margin: '0 0 12px 0' }}>
                  <span>{t('Link Pendaftaran Langsung')}</span>
                </h4>
                <p className="text-xs text-muted mb-4" style={{ margin: '0 0 16px 0' }}>{t('Bagikan link ini. Kode referral akan terisi secara otomatis saat mereka membuka halaman pendaftaran.')}</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={referralCode && tenantSlug ? `${window.location.origin}/daftar/${tenantSlug}?ref=${referralCode}` : t('Memuat link...')}
                    className="form-input font-mono text-xs flex-1"
                    style={{ height: '42px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', borderRadius: '4px', padding: '0 12px' }}
                  />
                  <button 
                    className="btn btn-primary flex items-center gap-1.5"
                    onClick={handleCopyReferralLink}
                    disabled={!referralCode || !tenantSlug}
                    style={{ height: '42px', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    {copiedReferralLink ? (
                      <>
                        <CheckCircle size={14} />
                        <span>{t('Disalin')}</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        <span>{t('Salin Link')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* KPI Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
              <div className="card text-center p-4" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: '16px', textAlign: 'center' }}>
                <span className="text-xxs uppercase tracking-wider text-muted block mb-1" style={{ fontSize: '10px', display: 'block', marginBottom: '4px' }}>{t('Total Teman Diundang')}</span>
                <h3 className="text-xl font-bold" style={{ margin: 0, fontSize: '20px' }}>{referralStats?.totalReferralsCount || 0} {t('orang')}</h3>
              </div>
              <div className="card text-center p-4" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: '16px', textAlign: 'center' }}>
                <span className="text-xxs uppercase tracking-wider text-muted block mb-1" style={{ fontSize: '10px', display: 'block', marginBottom: '4px' }}>{t('Menunggu (Pending)')}</span>
                <h3 className="text-xl font-bold text-warning" style={{ margin: 0, fontSize: '20px', color: '#f59e0b' }}>{money(referralStats?.pendingAmount || 0)}</h3>
              </div>
              <div className="card text-center p-4" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: '16px', textAlign: 'center' }}>
                <span className="text-xxs uppercase tracking-wider text-muted block mb-1" style={{ fontSize: '10px', display: 'block', marginBottom: '4px' }}>{t('Siap Digunakan (Rewarded)')}</span>
                <h3 className="text-xl font-bold text-success" style={{ margin: 0, fontSize: '20px', color: '#10b981' }}>{money(referralStats?.activeAmount || 0)}</h3>
              </div>
              <div className="card text-center p-4" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)', padding: '16px', textAlign: 'center' }}>
                <span className="text-xxs uppercase tracking-wider text-muted block mb-1" style={{ fontSize: '10px', display: 'block', marginBottom: '4px' }}>{t('Sudah Diklaim (Redeemed)')}</span>
                <h3 className="text-xl font-bold text-info" style={{ margin: 0, fontSize: '20px', color: '#3b82f6' }}>{money(referralStats?.redeemedAmount || 0)}</h3>
              </div>
            </div>

            {/* Referral History */}
            <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
              <div className="flex justify-between items-center mb-4 pb-3" style={{ borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', paddingBottom: '12px' }}>
                <h3 className="font-semibold text-base" style={{ margin: 0 }}>{t('Riwayat Referral & Reward Anda')}</h3>
                <span className="text-xs text-muted">{t('Diskon otomatis terpotong saat tagihan baru terbit')}</span>
              </div>

              {referralRewards.length === 0 ? (
                <div className="text-center py-8 text-muted" style={{ textAlign: 'center', padding: '32px 0' }}>
                  <p className="mb-0 text-sm" style={{ margin: 0 }}>{t('Belum ada riwayat referral.')}</p>
                </div>
              ) : (
                <div className="table-container">
                  <table className="data-table stack-table" style={{ fontSize: '13px', width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left', padding: '8px 12px' }}>{t('Tanggal')}</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px' }}>{t('Tipe / Deskripsi')}</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px' }}>{t('Hubungan')}</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px' }}>{t('Nilai Diskon')}</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px' }}>{t('Status Reward')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {referralRewards.map((reward) => {
                        const isUserBeneficiary = reward.beneficiaryId === customer?.id;
                        let desc = '';
                        let relationText = '';

                        if (isUserBeneficiary) {
                          if (reward.referrerId === customer?.id) {
                            desc = t('Bonus mengajak: {name}', { name: reward.referee?.name || t('Pelanggan Baru') });
                            relationText = t('Pengundang (Anda)');
                          } else {
                            desc = t('Bonus pendaftaran baru');
                            relationText = t('Diundang (Teman)');
                          }
                        } else {
                          desc = t('Bonus untuk teman: {name}', { name: reward.referee?.name || t('Pelanggan Baru') });
                          relationText = t('Pengundang (Anda)');
                        }

                        return (
                          <tr key={reward.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                            <td className="cell-code" style={{ padding: '8px 12px' }}>
                              <div className="font-semibold">{date(reward.createdAt)}</div>
                            </td>
                            <td className="cell-main" style={{ padding: '8px 12px' }}>
                              <div className="font-semibold">{desc}</div>
                            </td>
                            <td className="cell-line" style={{ padding: '8px 12px' }}>
                              <span className="text-xs text-muted">{relationText}</span>
                            </td>
                            <td className="cell-title" style={{ padding: '8px 12px' }}>
                              <span className="font-mono font-bold text-primary" style={{ color: 'var(--primary-clr)' }}>{money(reward.amount)}</span>
                            </td>
                            <td className="cell-badge" style={{ padding: '8px 12px' }}>
                              {reward.status === 'PENDING' && (
                                <span className="badge badge-isolir" style={{ background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold' }}>
                                  {t('⌛ MENUNGGU BAYAR')}
                                </span>
                              )}
                              {reward.status === 'REWARDED' && (
                                <span className="badge badge-lunas" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold' }}>
                                  {t('✨ SIAP DIGUNAKAN')}
                                </span>
                              )}
                              {reward.status === 'REDEEMED' && (
                                <span className="badge badge-draft" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold' }}>
                                  {t('✅ SUDAH TERPOTONG')}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

      </main>

      {/* POPUP PAYMENT CHOICE MODAL */}
      {selectedInvoice && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3>{t('Metode Pembayaran Tagihan')}</h3>
              <button className="modal-close" onClick={() => {
                setSelectedInvoice(null);
                setPaymentMethod(null);
                setReceiptFile(null);
                setReceiptPreview(null);
              }}>✕</button>
            </div>
            <div className="modal-body space-y-4">
               <div className="bg-input p-3 rounded space-y-1.5" style={{ background: 'var(--bg-input)' }}>
                 <div className="flex justify-between items-center">
                   <div>
                     <span className="text-xs text-muted">{t('Tagihan Periode')} {period(selectedInvoice.period)}</span>
                     <div className="font-bold text-primary text-lg">{money(selectedInvoice.totalAmount ?? selectedInvoice.amount)}</div>
                   </div>
                   <span className="badge badge-isolir">{t('Belum Bayar')}</span>
                 </div>
                 
                 {((selectedInvoice.totalAmount && selectedInvoice.totalAmount !== selectedInvoice.amount) || (selectedInvoice.prorataFactor && selectedInvoice.prorataFactor < 1)) && (
                   <div className="border-t border-dashed border-gray-700 pt-1.5 mt-1.5 space-y-1 text-xs text-muted" style={{ borderColor: 'var(--glass-border)' }}>
                     {billLines(selectedInvoice, ispCurrency(), lang).map((line) => (
                       <div key={line.label} className="flex justify-between">
                         <span>{line.label}:</span>
                         <span>{line.text}</span>
                       </div>
                     ))}
                   </div>
                 )}
               </div>

              {paymentMethod === null ? (
                <div className="space-y-3">
                  <p className="text-xs text-muted">{t('Silakan pilih metode penyelesaian tagihan internet Anda:')}</p>
                  
                  <div className="bg-dark p-3 rounded" style={{ marginBottom: '16px', background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
                    <label className="text-xs text-muted mb-1 block" style={{ fontWeight: 600 }}>{t('Pembayaran Di Muka (Advance Payment)')}</label>
                    <div className="flex gap-2">
                      <select 
                        className="form-input flex-1" 
                        value={advanceMonths} 
                        aria-label={t('Pembayaran di muka')}
                        onChange={(e) => chooseAdvance(selectedInvoice.id, Number(e.target.value))}
                        disabled={checkoutLoading}
                      >
                        <option value={0}>{t('Hanya Tagihan Ini (Normal)')}</option>
                        <option value={1}>{t('Bayar 1 Bulan Tambahan')}</option>
                        <option value={2}>{t('Bayar 2 Bulan Tambahan')}</option>
                        <option value={3}>{t('Bayar 3 Bulan Tambahan')}</option>
                        <option value={6}>{t('Bayar 6 Bulan Tambahan')}</option>
                        <option value={12}>{t('Bayar 12 Bulan Tambahan')}</option>
                      </select>
                    </div>
                    {advanceMonths > 0 && (
                      <div className="mt-2 text-xs font-bold flex justify-between items-center p-2 rounded" style={{ background: 'rgba(59, 130, 246, 0.1)', color: 'var(--info)' }}>
                        <span>{t('Total Tagihan Baru:')}</span>
                        <span className="text-sm">
                          {advanceQuote?.invoiceId === selectedInvoice.id && advanceQuote.months === advanceMonths
                            ? advanceQuote.total !== null ? `${money(advanceQuote.total)}` : t('Gagal menghitung, coba pilih lagi')
                            : t('Menghitung…')}
                        </span>
                      </div>
                    )}
                  </div>
                  
                  {/* Online payment Gateway Option */}
                  {customer?.tenant?.paymentGateway !== 'none' && (
                    <button 
                      className="btn btn-primary w-full py-4 flex flex-wrap justify-between items-center gap-2 px-5"
                      onClick={() => handleOnlineCheckout(selectedInvoice)}
                      disabled={checkoutLoading}
                    >
                      <span className="flex items-center gap-2"><CreditCard size={18} /> <strong>{t('Bayar Instan QRIS / VA')}</strong></span>
                      <span className="text-xs bg-white text-black px-2 py-0.5 rounded-full font-bold">{t('OTOMATIS')}</span>
                    </button>
                  )}

                  {/* Manual Transfer Option */}
                  <button 
                    className="btn btn-ghost w-full py-4 flex flex-wrap justify-between items-center gap-2 px-5"
                    style={{ whiteSpace: 'normal' }}
                    onClick={() => setPaymentMethod('manual')}
                  >
                    <span className="flex items-center gap-2"><Upload size={18} /> <strong>{t('Konfirmasi Transfer Manual')}</strong></span>
                    <span className="text-xs bg-purple-bg text-purple px-2 py-0.5 rounded-full font-bold">{t('UPLOAD BUKTI')}</span>
                  </button>
                </div>
              ) : (
                // Manual Upload View
                <form onSubmit={handleManualPaymentSubmit} className="space-y-4">
                  {uploadError && <div className="login-error">{t(uploadError)}</div>}
                  {uploadSuccess && <div className="alert alert-success">{t(uploadSuccess)}</div>}

                  <div className="note-panel text-xs text-muted space-y-1">
                    {customer?.tenant?.manualTransferInfo ? (
                      <>
                        <p className="font-bold text-secondary">{t('🏠 Transfer ke rekening:')}</p>
                        <p style={{ whiteSpace: 'pre-line' }}><strong>{customer.tenant.manualTransferInfo}</strong></p>
                      </>
                    ) : (
                      <p>
                        {t('Tanyakan nomor rekening tujuan ke')} <strong>{customer?.tenant?.name || t('admin ISP Anda')}</strong>
                        {customer?.tenant?.phone ? <> {t('(WhatsApp')} {customer.tenant.phone})</> : null}{t('. Jangan transfer ke rekening yang tidak dikonfirmasi admin.')}
                      </p>
                    )}
                    <p className="mt-2 text-primary">{t('Setelah transfer, unggah foto/screenshot bukti transaksi di bawah ini. Sistem OCR kami akan membaca nominal transfer Anda untuk mempercepat peninjauan manual.')}</p>
                  </div>

                  <div className="form-group">
                    <label className="form-label">{t('Upload Gambar Bukti (JPEG / PNG / WebP)')}</label>
                    <input 
                      type="file" 
                      accept="image/*"
                      onChange={handleFileChange}
                      required
                      ref={fileInputRef}
                      disabled={uploading}
                      className="form-control"
                      style={{ padding: '8px 12px' }}
                    />
                  </div>

                  {receiptPreview && (
                    <div className="relative rounded-lg overflow-hidden border" style={{ maxHeight: '200px', background: '#000' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- blob: preview of a local file */}
                      <img 
                        src={receiptPreview} 
                        alt={t('Receipt Preview')} 
                        style={{ width: '100%', height: '200px', objectFit: 'contain' }}
                      />
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button 
                      className="btn btn-ghost flex-1" 
                      type="button" 
                      onClick={() => {
                        setPaymentMethod(null);
                        setReceiptFile(null);
                        setReceiptPreview(null);
                      }}
                      disabled={uploading}
                    >
                      {t('Batal')}
                    </button>
                    <button 
                      className="btn btn-primary flex-1" 
                      type="submit"
                      disabled={uploading || !receiptFile}
                    >
                      {uploading ? t('Mengunggah & OCR...') : t('Kirim Konfirmasi')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* POPUP NEW TICKET MODAL */}
      {showNewTicketModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3>{t('Buat Tiket Laporan Gangguan')}</h3>
              <button className="modal-close" onClick={() => setShowNewTicketModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateTicket}>
              <div className="modal-body space-y-4">
                <div className="form-group">
                  <label className="form-label">{t('Subjek Masalah')}</label>
                  <input 
                    type="text" 
                    className="form-input" 
                    placeholder={t('Contoh: Lampu Router Merah LOS / Internet Lambat')} 
                    value={newTicketSubject}
                    onChange={e => setNewTicketSubject(e.target.value)}
                    required
                    disabled={isSubmittingTicket}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Kategori Laporan')}</label>
                  <select
                    className="form-input"
                    value={newTicketCategory}
                    onChange={e => setNewTicketCategory(e.target.value)}
                    required
                    disabled={isSubmittingTicket}
                  >
                    <option value="GANGGUAN">{t('🛠️ GANGGUAN (Internet Mati / Lambat / Redaman Tinggi)')}</option>
                    <option value="TAGIHAN">{t('💳 TAGIHAN (Konfirmasi Bayar / Koreksi Tagihan)')}</option>
                    <option value="MUTASI">{t('🔄 MUTASI (Pindah Alamat / Upgrade / Ganti Paket)')}</option>
                    <option value="GANTI_PASSWORD">{t('🔑 GANTI PASSWORD (Ubah Nama Wifi / Sandi Router)')}</option>
                    <option value="LAINNYA">{t('📝 LAINNYA (Pertanyaan Umum / Info Promo)')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('Deskripsi Kendala Secara Detail')}</label>
                  <textarea 
                    className="form-input" 
                    rows={4} 
                    placeholder={t('Tuliskan kronologi gangguan, kondisi lampu indikator modem, dan kapan gangguan mulai terjadi...')} 
                    value={newTicketMessage}
                    onChange={e => setNewTicketMessage(e.target.value)}
                    required
                    disabled={isSubmittingTicket}
                    style={{ resize: 'vertical' }}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setShowNewTicketModal(false)} disabled={isSubmittingTicket}>
                  {t('Batal')}
                </button>
                <button className="btn btn-primary" type="submit" disabled={isSubmittingTicket || !newTicketSubject.trim() || !newTicketMessage.trim()}>
                  {isSubmittingTicket ? t('Mengirim...') : t('Kirim Laporan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POPUP VIEW E-RECEIPT MODAL */}
      {viewingReceipt && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h3>{t('E-Receipt Pembayaran')}</h3>
              <button className="modal-close" onClick={() => setViewingReceipt(null)}>✕</button>
            </div>
            <div className="modal-body print-area p-6 space-y-4" style={{ fontFamily: 'monospace', fontSize: '12px' }}>
              <div className="text-center space-y-1">
                <h4 className="font-bold text-lg" style={{ fontFamily: 'inherit' }}>{customer?.tenant?.name || t('LIGHT.BILL ISP')}</h4>
                <p className="text-muted">{customer?.tenant?.address || t('Koneksi Internet Fiber')}</p>
                {customer?.tenant?.phone && <p>{t('Telp:')} {customer.tenant.phone}</p>}
              </div>
              
              <div className="divider" style={{ borderStyle: 'dashed' }} />
              
              <div className="space-y-1">
                <div className="flex justify-between"><span>{t('No. Invoice:')}</span><span>{invoiceCode(viewingReceipt.id)}</span></div>
                <div className="flex justify-between"><span>{t('Tanggal Bayar:')}</span><span>{viewingReceipt.paidDate ? `${date(viewingReceipt.paidDate)} ${time(viewingReceipt.paidDate)}` : '-'}</span></div>
                <div className="flex justify-between"><span>{t('Metode Bayar:')}</span><span style={{ textTransform: 'uppercase' }}>{t(viewingReceipt.method || 'Transfer')}</span></div>
              </div>
              
              <div className="divider" style={{ borderStyle: 'dashed' }} />

              <div className="space-y-1">
                <div className="flex justify-between"><span>{t('Pelanggan:')}</span><span>{customer?.name}</span></div>
                <div className="flex justify-between"><span>{t('ID Pelanggan:')}</span><span>{customer?.id}</span></div>
                <div className="flex justify-between"><span>{t('PPPoE User:')}</span><span>{customer?.pppoeUser}</span></div>
                <div className="flex justify-between"><span>{t('Paket Layanan:')}</span><span>{customer?.package?.name}</span></div>
                <div className="flex justify-between"><span>{t('Tagihan Periode:')}</span><span>{period(viewingReceipt.period)}</span></div>
              </div>

              <div className="divider" style={{ borderStyle: 'dashed' }} />
              
              <div className="space-y-1">
                {billLines(viewingReceipt, ispCurrency(), lang).map((line) => (
                  <div key={line.label} className="flex justify-between"><span>{line.label}:</span><span>{line.text}</span></div>
                ))}
              </div>

              <div className="divider" style={{ borderStyle: 'dashed' }} />

              <div className="flex justify-between font-bold text-lg" style={{ fontFamily: 'inherit' }}>
                <span>{t('TOTAL LUNAS:')}</span>
                <span className="text-primary">{money(viewingReceipt.totalAmount ?? viewingReceipt.paidAmount ?? viewingReceipt.amount)}</span>
              </div>

              <div className="divider" style={{ borderStyle: 'dashed' }} />

              <div className="text-center space-y-1 text-muted" style={{ fontSize: '10px' }}>
                <p>{t('✅ TRANSAKSI SAH & BERHASIL DIVERIFIKASI')}</p>
                <p>{t('Terima kasih telah berlangganan')}{customer?.tenant?.name ? ` ${customer.tenant.name}` : ''}!</p>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary w-full" onClick={() => window.print()}>{t('Cetak E-Receipt')}</button>
            </div>
          </div>
        </div>
      )}

      <BottomBar items={[
        { label: 'Tagihan', icon: '🧾', active: activeTab === 'billing', onClick: () => setActiveTab('billing') },
        { label: 'Tiket', icon: '🎫', active: activeTab === 'tickets', onClick: () => setActiveTab('tickets') },
        { label: 'Bayar', icon: '💰', main: true, onClick: payNow },
        { label: 'Koneksi', icon: '📶', active: activeTab === 'sessions', onClick: () => { setActiveTab('sessions'); window.scrollTo({ top: 0 }); } },
        { label: 'Akun', icon: '👤', active: activeTab === 'profile' || activeTab === 'referral', onClick: () => setActiveTab('profile') },
      ]} />

      {/* FLOATING CHAT PORTAL WIDGET (FAB) */}
      <div className="portal-chat" style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999 }}>
        {/* Toggle Button */}
        <button
          onClick={() => setIsChatOpen(!isChatOpen)}
          style={{
            width: '60px',
            height: '60px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, var(--primary), #a855f7)',
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
            transition: 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
            transform: isChatOpen ? 'rotate(180deg)' : 'none',
            position: 'relative',
          }}
          title={t('Bantuan Live Chat & Bot')}
          className="chat-fab"
        >
          {isChatOpen ? (
            <span style={{ fontSize: '24px', color: 'white' }}>✕</span>
          ) : (
            <span style={{ fontSize: '28px', color: 'white' }}>💬</span>
          )}

          {/* Unread Badge */}
          {!isChatOpen && chatUnread > 0 && (
            <span style={{
              position: 'absolute',
              top: '-2px',
              right: '-2px',
              background: '#ef4444',
              color: 'white',
              fontSize: '11px',
              fontWeight: 'bold',
              borderRadius: '50%',
              width: '20px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 5px rgba(0,0,0,0.2)'
            }}>
              {chatUnread}
            </span>
          )}
        </button>

        {/* Chat Window */}
        {isChatOpen && (
          <div className="portal-chat-window" style={{
            position: 'absolute',
            bottom: '76px',
            right: '0',
            width: '360px',
            height: '500px',
            background: 'rgba(25, 25, 30, 0.96)',
            backdropFilter: 'blur(20px)',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            animation: 'fadeInUp 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}>
            {/* Header */}
            <div style={{
              padding: '14px 16px',
              background: 'linear-gradient(135deg, rgba(var(--primary-rgb), 0.1), rgba(0,0,0,0.2))',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: '#22c55e',
                  boxShadow: '0 0 10px #22c55e',
                }} />
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: '14px', color: 'var(--foreground)' }}>
                    {customer?.tenant?.name || t('Customer Service')}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                    {t('WhatsApp Bot & Live Chat')}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setIsChatOpen(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                  fontSize: '16px',
                }}
              >
                ✕
              </button>
            </div>

            {/* Messages Area */}
            <div style={{
              flex: 1,
              overflowY: 'auto',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}>
              {chatMessages.length === 0 ? (
                <div style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  alignItems: 'center',
                  textAlign: 'center',
                  padding: '24px',
                  opacity: 0.7,
                }}>
                  <span style={{ fontSize: '40px', marginBottom: '8px' }}>🤖</span>
                  <div style={{ fontWeight: 'bold', fontSize: '14px', color: 'var(--foreground)' }}>
                    {t('Halo')} {customer?.name}!
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--muted)', margin: '4px 0 0 0', lineHeight: '1.4' }}>
                    {t('Ketik apa saja atau gunakan tombol menu cepat di bawah untuk berinteraksi dengan WhatsApp Bot atau CS kami.')}
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isSelf = msg.senderType === 'customer';
                  const isBot = msg.senderType === 'bot';
                  const isSystem = msg.senderType === 'system';

                  if (isSystem) {
                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: 'center',
                          background: 'rgba(255,255,255,0.05)',
                          padding: '4px 12px',
                          borderRadius: '12px',
                          fontSize: '10px',
                          color: 'var(--muted)',
                          textAlign: 'center',
                          maxWidth: '90%',
                        }}
                      >
                        {msg.content}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      style={{
                        alignSelf: isSelf ? 'flex-end' : 'flex-start',
                        maxWidth: '80%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: isSelf ? 'flex-end' : 'flex-start',
                      }}
                    >
                      {/* Name Label for Staff/Bot */}
                      {!isSelf && (
                        <span style={{ fontSize: '9px', color: 'var(--muted)', marginBottom: '2px', marginLeft: '4px' }}>
                          {isBot ? t('🤖 Bot') : t('📞 Customer Service')}
                        </span>
                      )}

                      <div style={{
                        padding: '8px 12px',
                        borderRadius: '12px',
                        borderTopLeftRadius: isSelf ? '12px' : '0',
                        borderTopRightRadius: isSelf ? '0' : '12px',
                        background: isSelf ? 'var(--primary)' : 'rgba(255,255,255,0.06)',
                        color: isSelf ? 'white' : 'var(--foreground)',
                        border: isSelf ? 'none' : '1px solid var(--border)',
                        fontSize: '13px',
                        lineHeight: '1.4',
                        whiteSpace: 'pre-wrap',
                      }}>
                        {msg.content}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            {/* Quick Actions Scroll area */}
            <div style={{
              padding: '8px 12px',
              borderTop: '1px solid var(--border)',
              background: 'rgba(0,0,0,0.1)',
              display: 'flex',
              gap: '6px',
              overflowX: 'auto',
              whiteSpace: 'nowrap',
            }}>
              {[
                { label: '🤖 Menu Bot', text: 'menu' },
                { label: '📶 Cek Status', text: '1' },
                { label: '💰 Tagihan', text: '2' },
                { label: '💳 Bayar', text: '3' },
                { label: '🔧 Gangguan', text: '4' },
                { label: '📞 Live CS', text: '5' },
                { label: '🔄 Restart PPPoE', text: '6' },
                { label: '🎟️ Voucher', text: '7' },
              ].map((act, index) => (
                <button
                  key={index}
                  onClick={() => handleSendChatMessage(undefined, act.text)}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    borderRadius: '20px',
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    cursor: 'pointer',
                    display: 'inline-block',
                    transition: 'all 0.2s',
                  }}
                  className="quick-action-pill"
                >
                  {t(act.label)}
                </button>
              ))}
            </div>

            {/* Input Bar */}
            {chatError && <div className="text-xs text-danger px-3 py-1" role="alert">{t(chatError)}</div>}
            <form
              onSubmit={handleSendChatMessage}
              style={{
                padding: '12px',
                borderTop: '1px solid var(--border)',
                background: 'rgba(0,0,0,0.2)',
                display: 'flex',
                gap: '8px',
              }}
            >
              <input
                type="text"
                placeholder={t('Ketik pesan...')}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                style={{
                  flex: 1,
                  background: 'rgba(0,0,0,0.3)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  color: 'var(--foreground)',
                  fontSize: '13px',
                }}
                disabled={chatSending}
              />
              <button
                type="submit"
                style={{
                  padding: '8px 16px',
                  background: 'var(--primary)',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 'bold',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
                disabled={chatSending || !chatText.trim()}
              >
                {t('Kirim')}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
