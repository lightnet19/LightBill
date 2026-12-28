'use client';
import { useState, useEffect, useRef } from 'react';
import { apiFetch, getUser } from '@/lib/api';
import {
  MessageSquare,
  Send,
  Sliders,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  X,
  FileText,
  Settings,
  Terminal,
  Smartphone,
  Zap,
  Info,
  Layers,
  Plus,
  Edit,
  Cpu,
  Trash2,
  Power,
  Database
} from 'lucide-react';
import { errorMessage } from '@/lib/errors';
import { renderTemplate, SAMPLE_VALUES, TEMPLATE_VARIABLES } from '@/lib/template-variables';
import AiAgentCard, { type AiSettings } from './AiAgentCard';

interface WaTemplate { id: string; title: string; content: string; type: string }
interface BotLog { id?: string; action: string; detail: string | null; createdAt: string }
interface BlastJobView {
  id: string;
  cohort: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  status: 'running' | 'paused' | 'done' | 'cancelled' | string;
  processedIndex: number;
  progressPct: number;
  logs: string[];
}
interface BlastCustomer { id: string; name: string; phone: string | null; pppoeUser: string | null }

export default function WhatsAppDashboard() {
  const [activeTab, setActiveTab] = useState<'blast' | 'templates' | 'bot' | 'simulator'>('blast');
  
  // Data state
  const [templates, setTemplates] = useState<WaTemplate[]>([]);
  const [botLogs, setBotLogs] = useState<BotLog[]>([]);
  const [localLogs, setLocalLogs] = useState<string[]>([]);
  
  const [settings, setSettings] = useState({
    gatewayMode: 'cloud' as 'cloud' | 'local',
    apiUrl: 'https://api.fonnte.com',
    apiKey: '',
    phoneNumber: '',
    botEnabled: true,
    localStatus: 'disconnected' as 'disconnected' | 'initializing' | 'pairing' | 'connected',
    localUptime: '0s',
    localMemoryUsage: '0 MB',
    localQrCode: null as string | null,
    localHasSavedSession: false,
    gatewayShared: false,
    dailySentCount: 0,
    dailyLimit: 200,
    blastConfig: {
      minDelayMs: 8000,
      maxDelayMs: 22000,
      batchSize: 5,
      batchCooldownMs: 120000,
      dailyLimit: 200,
      typingSimulation: true,
    },
  });

  // Blast job live state
  const [blastJob, setBlastJob] = useState<BlastJobView | null>(null);
  const [antiBanConfig, setAntiBanConfig] = useState({
    minDelayMs: 8000,
    maxDelayMs: 22000,
    batchSize: 5,
    batchCooldownMs: 120000,
    dailyLimit: 200,
    typingSimulation: true,
  });
  const [showAntiBanPanel, setShowAntiBanPanel] = useState(false);
  
  // UI Loading State
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Blast Form State
  const [cohort, setCohort] = useState('all');
  const [customCustomerIds, setCustomCustomerIds] = useState<string[]>([]);
  const [customers, setCustomers] = useState<BlastCustomer[]>([]);
  const [searchCustomerQuery, setSearchCustomerQuery] = useState('');
  const [dueDateStart, setDueDateStart] = useState('');
  const [dueDateEnd, setDueDateEnd] = useState('');
  const [customText, setCustomText] = useState('');
  const [selectedTemplateForBlast, setSelectedTemplateForBlast] = useState('');
  const [sendingBlast, setSendingBlast] = useState(false);
  const [blastAction, setBlastAction] = useState<'idle' | 'pausing' | 'resuming'>('idle');

  useEffect(() => {
    if (cohort === 'custom' && customers.length === 0) {
      apiFetch('/api/customers')
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) {
            setCustomers(data);
          }
        })
        .catch(err => console.error('Gagal mengambil data pelanggan:', err));
    }
  }, [cohort, customers.length]);

  // Template Form State
  const [editingTemplate, setEditingTemplate] = useState<WaTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState({ id: '', title: '', content: '', type: 'reminder' });
  const [showTemplateModal, setShowTemplateModal] = useState(false);

  // Settings Form State
  const [gatewayModeInput, setGatewayModeInput] = useState<'cloud' | 'local'>('cloud');
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [botEnabledInput, setBotEnabledInput] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [ai, setAi] = useState<AiSettings | null>(null);

  // Local Engine Actions State
  const [startingLocal, setStartingLocal] = useState(false);
  const [stoppingLocal, setStoppingLocal] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  // Bot Chat Simulator State
  const [simulatorSender, setSimulatorSender] = useState('081234567001'); // Ahmad Fauzi's phone
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<Array<{ sender: 'client' | 'bot'; text: string; time: string }>>([
    { sender: 'bot', text: '🤖 *ASISTEN OTOMATIS LIGHT.BILL* 🤖\n\nHalo Kak, Selamat datang di Bot WhatsApp Gateway kami. Ketik perintah berikut untuk mengakses layanan:\n\n• *!tagihan* : Cek info tagihan bulanan terbaru Anda.\n• *!status* : Cek profil paket & status koneksi internet Anda.\n• *!gangguan* : Laporkan kendala koneksi & buat tiket perbaikan otomatis.', time: '14:00' }
  ]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const localLogsEndRef = useRef<HTMLDivElement>(null);
  const [sendingChat, setSendingChat] = useState(false);

  // Trigger scroll to bottom on new messages
  useEffect(() => {
    if (chatEndRef.current?.parentElement) {
      chatEndRef.current.parentElement.scrollTop = chatEndRef.current.parentElement.scrollHeight;
    }
  }, [chatMessages]);

  // Scroll local server terminal to bottom
  useEffect(() => {
    if (localLogsEndRef.current?.parentElement) {
      localLogsEndRef.current.parentElement.scrollTop = localLogsEndRef.current.parentElement.scrollHeight;
    }
  }, [localLogs]);

  const formSeededRef = useRef(false);

  const fetchData = async () => {
    try {
      const res = await apiFetch('/api/whatsapp');
      const data = await res.json();
      if (data.success) {
        setTemplates(data.templates);
        setBotLogs(data.botLogs);
        setLocalLogs(data.localLogs || []);
        setBlastJob(data.blastJob || null);
        if (data.settings) {
          setSettings(data.settings);
        }
        setAi(data.ai || null);
        // Seed the settings form once; the 2.5 s poll must not overwrite
        // what the user is typing.
        if (data.settings && !formSeededRef.current) {
          formSeededRef.current = true;
          setGatewayModeInput(data.settings.gatewayMode || 'cloud');
          setApiUrlInput(data.settings.apiUrl || 'https://api.fonnte.com');
          setApiKeyInput(data.settings.apiKey || '');
          setPhoneInput(data.settings.phoneNumber || '');
          setBotEnabledInput(data.settings.botEnabled);
          if (data.settings.blastConfig) {
            setAntiBanConfig(data.settings.blastConfig);
          }
        }
      } else {
        setError(data.error || 'Gagal memuat data WhatsApp.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {

    }
  };

  useEffect(() => {
    // Poll console logs and settings every 2.5 seconds to track local status transitions
    const first = setTimeout(fetchData, 0);
    const interval = setInterval(fetchData, 2500);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, []);

  // Choosing a template fills the blast text; later edits are kept.
  const selectTemplateForBlast = (id: string) => {
    setSelectedTemplateForBlast(id);
    setCustomText(id ? templates.find((t) => t.id === id)?.content ?? '' : '');
  };

  // Save Gateway Mode and credentials
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_settings',
          settings: {
            gatewayMode: gatewayModeInput,
            apiUrl: apiUrlInput,
            apiKey: apiKeyInput,
            phoneNumber: phoneInput,
            botEnabled: botEnabledInput,
          }
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`Gateway dialihkan ke mode ${gatewayModeInput === 'local' ? 'Self-Hosted WAHA' : 'Cloud Fonnte'}.`);
        fetchData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Gagal memperbarui pengaturan.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Kesalahan sistem.');
    } finally {
      setSavingSettings(false);
    }
  };

  // Start local server (WAHA) container
  const handleStartLocalServer = async () => {
    setStartingLocal(true);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'start_local' })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Menginisialisasi container docker lokal WAHA...');
        fetchData();
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch {
      setError('Gagal menyalakan local server.');
    } finally {
      setStartingLocal(false);
    }
  };

  // Disconnect for now: the saved login stays, so reconnecting needs no QR scan
  const handleDisconnectLocalServer = async () => {
    setStoppingLocal(true);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'disconnect_local' })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Koneksi diputus. Login tersimpan; tekan Sambungkan untuk memakainya lagi tanpa scan.');
        fetchData();
        setTimeout(() => setSuccess(null), 5000);
      }
    } catch {
      setError('Gagal memutus koneksi.');
    } finally {
      setStoppingLocal(false);
    }
  };

  // Log out and delete the saved login: the next connection needs a new QR scan
  const handleStopLocalServer = async () => {
    if (!window.confirm('Keluar dan hapus login WhatsApp? Nomor ini harus di-scan ulang dari ponsel untuk tersambung lagi.')) return;
    setStoppingLocal(true);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'stop_local' })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Server lokal WAHA berhasil dihentikan.');
        fetchData();
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch {
      setError('Gagal mematikan server.');
    } finally {
      setStoppingLocal(false);
    }
  };

  // Simulate scanning QR Code
  const handleSimulateScan = async () => {
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'local_scan_success' })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Ponsel berhasil dihubungkan ke Server Lokal!');
        fetchData();
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch {
      setError('Gagal pairing.');
    }
  };

  // Clear server logs
  const handleClearServerLogs = async () => {
    setClearingLogs(true);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'local_clear_logs' })
      });
      const data = await res.json();
      if (data.success) {
        setLocalLogs(data.localLogs);
      }
    } catch {
      // ignore
    } finally {
      setClearingLogs(false);
    }
  };

  // Template Save
  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_template',
          templateId: templateForm.id || undefined,
          title: templateForm.title,
          content: templateForm.content,
          type: templateForm.type,
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess('Template pesan berhasil disimpan.');
        setShowTemplateModal(false);
        setTemplateForm({ id: '', title: '', content: '', type: 'reminder' });
        fetchData();
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(data.error || 'Gagal menyimpan template.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    }
  };

  const handleEditTemplate = (tmpl: WaTemplate) => {
    setTemplateForm({
      id: tmpl.id,
      title: tmpl.title,
      content: tmpl.content,
      type: tmpl.type
    });
    setEditingTemplate(tmpl);
    setShowTemplateModal(true);
  };

  const injectVariable = (variable: string) => {
    setTemplateForm(prev => ({ ...prev, content: prev.content + variable }));
  };

  // Save Anti-Ban configuration
  const handleSaveAntiBanConfig = async () => {
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ action: 'save_settings', settings: {}, blastConfig: antiBanConfig })
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error || 'Gagal menyimpan konfigurasi Anti-Ban.');
        return;
      }
      setSuccess('Konfigurasi Anti-Ban disimpan.');
      setShowAntiBanPanel(false);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  // Pause blast
  const handleBlastPause = async () => {
    setBlastAction('pausing');
    await apiFetch('/api/whatsapp', { method: 'POST', body: JSON.stringify({ action: 'blast_pause' }) });
    fetchData();
    setBlastAction('idle');
  };

  // Resume blast
  const handleBlastResume = async () => {
    setBlastAction('resuming');
    await apiFetch('/api/whatsapp', { method: 'POST', body: JSON.stringify({ action: 'blast_resume' }) });
    fetchData();
    setBlastAction('idle');
  };

  // Clear blast history
  const handleBlastClear = async () => {
    await apiFetch('/api/whatsapp', { method: 'POST', body: JSON.stringify({ action: 'blast_clear' }) });
    setBlastJob(null);
  };

  // Send Blast WhatsApp
  const handleSendBlast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customText) return;

    if (cohort === 'custom' && customCustomerIds.length === 0) {
      setError('Pilih minimal satu target kontak untuk pengiriman kustom.');
      return;
    }

    if (!confirm('Apakah Anda yakin ingin mengirim pesan Blast WhatsApp?\n\nSistem Anti-Ban akan mengatur kecepatan pengiriman secara otomatis untuk melindungi nomor Anda.')) return;

    setSendingBlast(true);
    setError(null);
    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send_blast',
          cohort,
          customText,
          blastConfig: antiBanConfig,
          customCustomerIds: cohort === 'custom' ? customCustomerIds : undefined,
          dueDateStart: cohort === 'unpaid' && dueDateStart ? dueDateStart : undefined,
          dueDateEnd: cohort === 'unpaid' && dueDateEnd ? dueDateEnd : undefined,
        })
      });
      const data = await res.json();
      if (data.success) {
        setSuccess(`Blast dimulai untuk ${data.totalTargets} kontak. Anti-ban aktif — pengiriman berjalan bertahap di latar belakang.`);
        fetchData();
        setTimeout(() => setSuccess(null), 5000);
      } else {
        setError(data.error || 'Gagal mengirim blast.');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    } finally {
      setSendingBlast(false);
    }
  };



  // Send Chat message in Simulator
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const userText = chatInput.trim();
    setChatInput('');
    setSendingChat(true);

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    setChatMessages(prev => [...prev, { sender: 'client', text: userText, time: timeStr }]);

    try {
      const res = await apiFetch('/api/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'simulate_message',
          incomingMessage: userText,
          incomingSender: simulatorSender
        })
      });
      const data = await res.json();
      
      if (data.success && data.reply) {
        setChatMessages(prev => [...prev, { sender: 'bot', text: data.reply, time: timeStr }]);
      } else {
        setChatMessages(prev => [...prev, { sender: 'bot', text: '⚠️ Gagal terhubung ke modul Auto-Reply Bot.', time: timeStr }]);
      }
    } catch {
      setChatMessages(prev => [...prev, { sender: 'bot', text: '⚠️ Kesalahan jaringan dalam simulator.', time: timeStr }]);
    } finally {
      setSendingChat(false);
      fetchData();
    }
  };

  return (
    <div style={{ maxWidth: '100%' }}>
      {settings.gatewayShared && (
        <div className="alert alert-warning mb-20">
          <AlertTriangle size={16} />
          <span className="flex-1">Gateway WhatsApp di server ini dikelola ISP lain. Pengaturan, koneksi, dan log hanya bisa diakses oleh ISP tersebut.</span>
        </div>
      )}
      {error && (
        <div className="alert alert-error mb-20 animate-fade-in">
          <AlertTriangle size={16} />
          <span className="flex-1">{error}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setError(null)}><X size={14} /></button>
        </div>
      )}
      {success && (
        <div className="alert alert-success mb-20 animate-fade-in">
          <CheckCircle size={16} />
          <span className="flex-1">{success}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setSuccess(null)}><X size={14} /></button>
        </div>
      )}

      {/* Top Banner */}
      <div className="card mb-24">
        <div className="flex flex-wrap items-center gap-16" style={{ padding: '16px 20px' }}>
          <div className="icon-box icon-box-lg" style={{ background: 'hsla(142,70%,45%,0.12)', color: '#22c55e' }}>
            <MessageSquare size={22} />
          </div>
          <div className="flex-1">
            <div className="font-bold" style={{ fontSize: 15 }}>WhatsApp Gateway Manager</div>
            <div className="text-xs text-muted mt-4">Dual-engine: Cloud (Fonnte) &amp; Self-Hosted WAHA — tanpa batas kuota.</div>
          </div>
          <div className="flex items-center gap-20">
            <div>
              <div className="text-xs text-muted mb-4">Mode</div>
              <div className="flex items-center gap-6 font-bold text-xs" style={{ color: 'var(--primary)' }}>
                {settings.gatewayMode === 'local' ? <><Database size={13}/> SELF-HOSTED</> : <><Layers size={13}/> CLOUD API</>}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted mb-4">Status</div>
              <div className="flex items-center gap-6">
                <span style={{ width:8, height:8, borderRadius:'50%', display:'inline-block', background: settings.gatewayMode === 'local' ? (settings.localStatus === 'connected' ? 'var(--success)' : settings.localStatus === 'pairing' ? 'var(--warning)' : 'var(--danger)') : 'var(--success)', animation:'pulse 2s infinite' }} />
                <span className="font-bold text-xs">{settings.gatewayMode === 'local' ? settings.localStatus.toUpperCase() : 'CONNECTED'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="page-grid-main-aside">
        
        {/* Main Content */}
        <div className="space-y-24">
          
          <div className="card p-20">
            <div className="flex justify-between items-center border-b pb-12 mb-20">
              <div className="tab-buttons flex gap-8">
                <button
                  className={`btn tab-btn flex items-center gap-6 ${activeTab === 'blast' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setActiveTab('blast')}
                >
                  <Send size={16} /> WhatsApp Blast
                </button>
                <button
                  className={`btn tab-btn flex items-center gap-6 ${activeTab === 'templates' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setActiveTab('templates')}
                >
                  <FileText size={16} /> Template Notifikasi
                </button>
                <button
                  className={`btn tab-btn flex items-center gap-6 ${activeTab === 'simulator' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setActiveTab('simulator')}
                >
                  <Smartphone size={16} /> Bot Chat Simulator
                </button>
                <button
                  className={`btn tab-btn flex items-center gap-6 ${activeTab === 'bot' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setActiveTab('bot')}
                >
                  <Terminal size={16} /> Bot Console Log
                </button>
              </div>
            </div>

            {/* TAB 1: WhatsApp Blast */}
            {activeTab === 'blast' && (
              <div className="tab-content blast-tab grid grid-cols-1 lg:grid-cols-2 gap-24 animate-fade-in">
                
                {/* Blast Form */}
                <form onSubmit={handleSendBlast} className="space-y-16">
                  <div className="form-group">
                    <label className="form-label block mb-6 font-semibold text-xs text-muted uppercase">1. Pilih Target Kontak (Cohort)</label>
                    <select
                      value={cohort}
                      onChange={(e) => setCohort(e.target.value)}
                      className="form-control w-full"
                    >
                      <option value="all">Seluruh Pelanggan Aktif/Suspended (20 Kontak)</option>
                      <option value="isolir">Hanya Pelanggan Terisolir (4 Kontak)</option>
                      <option value="unpaid">Pelanggan Tunggakan Belum Bayar (8 Kontak)</option>
                      <option value="custom">Pilih Target Manual (Checkbox Kontak)</option>
                      <option value="mitra">Mitra Reseller/Voucher (3 Kontak)</option>
                    </select>
                  </div>

                  {cohort === 'custom' && (
                    <div className="note-panel space-y-10 animate-fade-in">
                      <div className="flex justify-between items-center">
                        <label className="form-label block font-semibold text-[10px] text-muted uppercase">Pilih Pelanggan ({customCustomerIds.length} Terpilih)</label>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs text-[10px] text-primary"
                          onClick={() => {
                            if (customCustomerIds.length === customers.filter(c => c.phone).length) {
                              setCustomCustomerIds([]);
                            } else {
                              setCustomCustomerIds(customers.filter(c => c.phone).map(c => c.id));
                            }
                          }}
                        >
                          {customCustomerIds.length === customers.filter(c => c.phone).length ? '✕ Kosongkan' : '✓ Pilih Semua'}
                        </button>
                      </div>
                      
                      <input
                        type="text"
                        className="form-control w-full text-xs"
                        placeholder="Cari nama atau username..."
                        value={searchCustomerQuery}
                        onChange={e => setSearchCustomerQuery(e.target.value)}
                      />
                      
                      <div className="space-y-6 max-h-180 overflow-y-auto pr-4">
                        {customers.filter(c => c.phone && (c.name?.toLowerCase().includes(searchCustomerQuery.toLowerCase()) || c.pppoeUser?.toLowerCase().includes(searchCustomerQuery.toLowerCase()))).length === 0 ? (
                          <p className="text-[10px] text-muted italic text-center py-10">Tidak ada pelanggan dengan WhatsApp yang cocok.</p>
                        ) : (
                          customers
                            .filter(c => c.phone && (c.name?.toLowerCase().includes(searchCustomerQuery.toLowerCase()) || c.pppoeUser?.toLowerCase().includes(searchCustomerQuery.toLowerCase())))
                            .map(c => {
                              const isChecked = customCustomerIds.includes(c.id);
                              return (
                                <label key={c.id} className="flex items-center gap-8 text-xs p-6 hover:bg-slate-800/50 rounded cursor-pointer transition">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={e => {
                                      if (e.target.checked) {
                                        setCustomCustomerIds(prev => [...prev, c.id]);
                                      } else {
                                        setCustomCustomerIds(prev => prev.filter(id => id !== c.id));
                                      }
                                    }}
                                  />
                                  <div className="flex-1 flex justify-between items-center">
                                    <div>
                                      <span className="font-bold text-slate-200">{c.name}</span>
                                      <span className="text-muted text-[10px] ml-6 font-mono">{c.phone}</span>
                                    </div>
                                    {c.pppoeUser && <span className="text-[9px] bg-slate-800 px-4 py-2 rounded text-slate-400 font-mono">{c.pppoeUser}</span>}
                                  </div>
                                </label>
                              );
                            })
                        )}
                      </div>
                    </div>
                  )}

                  {cohort === 'unpaid' && (
                    <div className="grid gap-10 animate-fade-in" style={{ gridTemplateColumns:'1fr 1fr', background:'var(--bg-input)', border:'1px solid var(--border-color)', padding:12, borderRadius:'var(--radius-md)' }}>
                      <div className="form-group col-span-2">
                        <label className="form-label block text-[10px] font-semibold text-amber-500 uppercase flex items-center gap-4">
                          ⚠️ Filter Jatuh Tempo (Opsional)
                        </label>
                      </div>
                      <div className="form-group">
                        <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Dari Tanggal</label>
                        <input
                          type="date"
                          className="form-control w-full text-xs"
                          value={dueDateStart}
                          onChange={e => setDueDateStart(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Sampai Tanggal</label>
                        <input
                          type="date"
                          className="form-control w-full text-xs"
                          value={dueDateEnd}
                          onChange={e => setDueDateEnd(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label block mb-6 font-semibold text-xs text-muted uppercase">2. Pilih Template Acuan (Optional)</label>
                    <select
                      value={selectedTemplateForBlast}
                      onChange={(e) => selectTemplateForBlast(e.target.value)}
                      className="form-control w-full"
                    >
                      <option value="">-- Tulis Kustom Manual / Pilih Template --</option>
                      {templates.map(t => (
                        <option key={t.id} value={t.id}>{t.title} ({t.type})</option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label block mb-6 font-semibold text-xs text-muted uppercase">3. Teks Pesan Notifikasi Blast</label>
                    <textarea
                      required
                      rows={6}
                      placeholder="Tulis pesan blast WhatsApp di sini... Gunakan variabel seperti {nama}, {tagihan}, {jatuh_tempo} untuk personalisasi otomatis."
                      value={customText}
                      onChange={(e) => setCustomText(e.target.value)}
                      className="form-control w-full text-sm font-mono"
                    />

                    <div className="flex flex-wrap gap-4 mt-6 text-10 font-mono text-muted">
                      <span>Variabel: </span>
                      {TEMPLATE_VARIABLES.map((v) => (
                        <span key={v.code} title={v.desc} className="bg-dark px-4 py-2 rounded text-slate-300 font-bold">{v.code}</span>
                      ))}
                    </div>
                  </div>

                  <div className="info-panel text-xs space-y-6">
                    <div className="flex justify-between items-center">
                      <span className="text-muted font-semibold flex items-center gap-4"><Info size={12} /> Kuota Harian</span>
                      <span className="font-bold text-slate-200">{settings.dailySentCount} / {settings.dailyLimit} pesan</span>
                    </div>
                    <div style={{ width:'100%', background:'var(--bg-input)', borderRadius:9999, height:6, overflow:'hidden' }}>
                      <div style={{ height:'100%', borderRadius:9999, transition:'all 0.3s', background: settings.dailySentCount / settings.dailyLimit > 0.8 ? 'var(--danger)' : settings.dailySentCount / settings.dailyLimit > 0.5 ? 'var(--warning)' : 'var(--success)', width:`${Math.min(100,(settings.dailySentCount/settings.dailyLimit)*100)}%` }} />
                    </div>
                  </div>

                  <div className="pt-4 space-y-8">
                    <button type="submit" className="btn btn-primary w-full flex items-center justify-center gap-8" disabled={sendingBlast || !customText || (blastJob?.status === 'running')}>
                      <Send size={16} /> {sendingBlast ? 'Menjadwalkan...' : blastJob?.status === 'running' ? 'Blast Sedang Berjalan...' : 'Kirim Blast (Anti-Ban Aktif)'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm w-full flex items-center justify-center gap-6 text-muted border" onClick={() => setShowAntiBanPanel(p => !p)}>
                      <Sliders size={14} /> {showAntiBanPanel ? 'Tutup' : 'Konfigurasi Anti-Ban'}
                    </button>
                  </div>

                  {/* Anti-Ban Config Panel */}
                  {showAntiBanPanel && (
                    <div className="bg-dark border border-amber-500/30 rounded-lg p-16 space-y-12 animate-fade-in">
                      <h5 className="font-bold text-xs text-amber-400 flex items-center gap-6"><AlertTriangle size={14} /> Konfigurasi Anti-Ban</h5>
                      <p className="text-[10px] text-muted leading-relaxed">Jeda acak mencegah deteksi pola spam. Batch cooldown memberi jeda panjang antar kelompok pengiriman. Simulation pengetikan meniru perilaku manusia.</p>
                      <div className="grid grid-cols-2 gap-10">
                        <div className="form-group">
                          <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Delay Min (detik)</label>
                          <input type="number" min={3} max={60} value={antiBanConfig.minDelayMs / 1000}
                            onChange={e => setAntiBanConfig(p => ({ ...p, minDelayMs: Number(e.target.value) * 1000 }))}
                            className="form-control w-full text-xs" />
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Delay Maks (detik)</label>
                          <input type="number" min={5} max={120} value={antiBanConfig.maxDelayMs / 1000}
                            onChange={e => setAntiBanConfig(p => ({ ...p, maxDelayMs: Number(e.target.value) * 1000 }))}
                            className="form-control w-full text-xs" />
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Ukuran Batch</label>
                          <input type="number" min={1} max={20} value={antiBanConfig.batchSize}
                            onChange={e => setAntiBanConfig(p => ({ ...p, batchSize: Number(e.target.value) }))}
                            className="form-control w-full text-xs" />
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Cooldown Batch (menit)</label>
                          <input type="number" min={1} max={60} value={antiBanConfig.batchCooldownMs / 60000}
                            onChange={e => setAntiBanConfig(p => ({ ...p, batchCooldownMs: Number(e.target.value) * 60000 }))}
                            className="form-control w-full text-xs" />
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-4 text-[10px] font-bold text-slate-400">Limit Harian</label>
                          <input type="number" min={10} max={500} value={antiBanConfig.dailyLimit}
                            onChange={e => setAntiBanConfig(p => ({ ...p, dailyLimit: Number(e.target.value) }))}
                            className="form-control w-full text-xs" />
                        </div>
                        <div className="form-group flex items-center justify-between col-span-2 bg-slate-900 p-8 rounded border">
                          <span className="text-[10px] text-slate-300 font-bold">Simulasi Mengetik (Typing...)</span>
                          <label className="toggle-switch relative inline-flex items-center cursor-pointer">
                            <input type="checkbox" checked={antiBanConfig.typingSimulation}
                              onChange={e => setAntiBanConfig(p => ({ ...p, typingSimulation: e.target.checked }))}
                              className="sr-only peer" />
                            <div className="w-36 h-20 bg-slate-700 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-16 after:w-16 after:transition-all peer-checked:bg-success"></div>
                          </label>
                        </div>
                      </div>
                      <button type="button" onClick={handleSaveAntiBanConfig} className="btn btn-primary btn-sm w-full">Simpan Konfigurasi</button>
                    </div>
                  )}
                </form>

                {/* Right: Preview + Blast Job Progress */}
                <div className="space-y-16">
                  <div className="flex flex-col items-center" style={{ background:'var(--bg-input)', padding:16, borderRadius:'var(--radius-md)', border:'1px solid var(--border-color)' }}>
                    <span className="text-xs text-muted uppercase font-bold tracking-wider mb-12 flex items-center gap-6"><Smartphone size={14} /> WhatsApp Live Preview</span>
                    <div className="iphone-frame bg-slate-950 p-16 rounded-[40px] border-4 border-slate-700 shadow-2xl relative w-270 max-w-full">
                      <div className="iphone-screen bg-[#0b141a] rounded-[28px] overflow-hidden min-h-350 flex flex-col justify-between">
                        <div className="wa-header bg-[#075e54] p-8 flex items-center gap-8 text-white">
                          <div className="wa-avatar w-24 h-24 rounded-full bg-slate-600 flex items-center justify-center font-bold text-10">L</div>
                          <div className="wa-header-text">
                            <p className="font-bold text-10 leading-1">{getUser()?.tenantName || 'ISP Anda'}</p>
                            <p className="text-8 text-slate-300 leading-1">Online</p>
                          </div>
                        </div>
                        
                        <div className="wa-body flex-1 p-12 flex flex-col justify-end">
                          <div className="wa-msg-balloon bg-[#dcf8c6] text-[#303030] p-10 rounded-lg text-9 max-w-200 self-start shadow-sm border border-[#e6e6e6]/30 font-mono whitespace-pre-wrap">
                            {customText ? (
                              renderTemplate(customText, { ...SAMPLE_VALUES, isp_name: getUser()?.tenantName || SAMPLE_VALUES.isp_name })
                            ) : (
                              <span className="text-slate-500 italic">Isi teks pada formulir di sebelah kiri untuk melihat pratinjau live di layar ponsel.</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Blast Job Live Progress Card */}
                  {blastJob && (
                    <div className="card space-y-12 animate-fade-in" style={{ padding:16 }}>
                      <div className="flex justify-between items-center">
                        <h5 className="font-bold text-sm flex items-center gap-6">
                          <span className={`w-8 h-8 rounded-full ${blastJob.status === 'running' ? 'bg-success animate-pulse' : blastJob.status === 'paused' ? 'bg-warning' : blastJob.status === 'done' ? 'bg-info' : 'bg-danger'}`}></span>
                          Blast Job — {blastJob.status.toUpperCase()}
                        </h5>
                        <button onClick={handleBlastClear} className="btn btn-ghost btn-xs text-danger"><Trash2 size={12} /></button>
                      </div>

                      {/* Progress bar */}
                      <div>
                        <div className="flex justify-between text-xs text-muted mb-4">
                          <span>{blastJob.processedIndex} / {blastJob.totalTargets}</span>
                          <span>{blastJob.progressPct}%</span>
                        </div>
                        <div style={{ width:'100%', background:'var(--bg-input)', borderRadius:9999, height:8, overflow:'hidden' }}>
                          <div style={{ height:'100%', borderRadius:9999, transition:'all 0.4s', background: blastJob.status==='done'?'var(--success)':blastJob.status==='paused'?'var(--warning)':'var(--primary)', width:`${blastJob.progressPct}%` }} />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-8 text-center">
                        <div className="bg-dark p-8 rounded border">
                          <span className="text-[9px] text-muted block">Terkirim</span>
                          <span className="font-bold text-success text-xs">{blastJob.sentCount}</span>
                        </div>
                        <div className="bg-dark p-8 rounded border">
                          <span className="text-[9px] text-muted block">Gagal</span>
                          <span className="font-bold text-danger text-xs">{blastJob.failedCount}</span>
                        </div>
                        <div className="bg-dark p-8 rounded border">
                          <span className="text-[9px] text-muted block">Total</span>
                          <span className="font-bold text-slate-300 text-xs">{blastJob.totalTargets}</span>
                        </div>
                      </div>

                      {/* Blast log stream */}
                      <div className="bg-black p-8 rounded border font-mono text-[8px] text-[#4af626] h-100 overflow-y-auto space-y-2">
                        {(blastJob.logs || []).map((log: string, i: number) => (
                          <div key={i}>{log}</div>
                        ))}
                      </div>

                      {/* Controls */}
                      <div className="flex gap-8">
                        {blastJob.status === 'running' && (
                          <button onClick={handleBlastPause} className="btn btn-warning btn-sm flex-1 flex items-center justify-center gap-6" disabled={blastAction !== 'idle'}>
                            ⏸ Jeda Blast
                          </button>
                        )}
                        {blastJob.status === 'paused' && (
                          <button onClick={handleBlastResume} className="btn btn-success btn-sm flex-1 flex items-center justify-center gap-6" disabled={blastAction !== 'idle'}>
                            ▶ Lanjutkan Blast
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}


            {/* TAB 2: Notification Templates */}
            {activeTab === 'templates' && (
              <div className="tab-content templates-tab space-y-16 animate-fade-in">
                <div className="flex justify-between items-center mb-12">
                  <h4 className="font-bold text-md flex items-center gap-8"><FileText size={18} className="text-primary" /> Template Notifikasi WhatsApp</h4>
                  <button className="btn btn-primary btn-sm flex items-center gap-6" onClick={() => { setTemplateForm({ id: '', title: '', content: '', type: 'reminder' }); setEditingTemplate(null); setShowTemplateModal(true); }}>
                    <Plus size={14} /> Tambah Template
                  </button>
                </div>

                <div className="grid-cols-2 grid gap-16" style={{ gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))' }}>
                  {templates.map(tmpl => (
                    <div key={tmpl.id} className="card flex flex-col" style={{ padding:16 }}>
                      <div>
                        <div className="flex justify-between items-center mb-10">
                          <h5 className="font-bold text-sm text-slate-200">{tmpl.title}</h5>
                          <span className={`badge text-10 ${
                            tmpl.type === 'reminder' ? 'badge-info' : tmpl.type === 'isolir' ? 'badge-danger' : 'badge-success'
                          }`}>{tmpl.type.toUpperCase()}</span>
                        </div>
                        <div className="font-mono text-xs" style={{ background:'var(--bg-input)', padding:12, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)', minHeight:100, maxHeight:150, overflowY:'auto', whiteSpace:'pre-wrap', color:'var(--text-muted)', marginBottom:12 }}>
                          {tmpl.content}
                        </div>
                      </div>
                      <div className="flex justify-end gap-8 pt-10 border-t">
                        <button className="btn btn-ghost btn-xs text-muted flex items-center gap-4" onClick={() => handleEditTemplate(tmpl)}>
                          <Edit size={12} /> Edit
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: Chat Simulator */}
            {activeTab === 'simulator' && (
              <div className="tab-content simulator-tab grid grid-cols-1 lg:grid-cols-3 gap-24 animate-fade-in">
                
                {/* Left simulator controller */}
                <div className="lg:col-span-1 space-y-16">
                  <div className="card bg-darker p-16 rounded-lg border">
                    <h5 className="font-bold text-sm mb-12 flex items-center gap-6 text-primary"><Zap size={14} /> Simulator Controller</h5>
                    <p className="text-xs text-muted mb-16">Pilih salah satu nomor pelanggan di bawah ini untuk mensimulasikan pesan masuk ke WhatsApp Bot ISP.</p>
                    
                    <div className="form-group space-y-12">
                      <label className="form-label block font-semibold text-xs">Kirim Sebagai Pelanggan:</label>
                      
                      <div className="space-y-8 max-h-250 overflow-y-auto pr-4">
                        <div
                          className={`flex items-center gap-8 p-8 rounded-lg border cursor-pointer transition ${
                            simulatorSender === '081234567001' ? 'border-primary bg-primary-glow/10' : 'border-slate-800 hover:bg-dark'
                          }`}
                          onClick={() => setSimulatorSender('081234567001')}
                        >
                          <div className="avatar w-24 h-24 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold text-10">AF</div>
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-slate-200 block truncate">Ahmad Fauzi</span>
                            <span className="text-10 text-muted block">081234567001 (Aktif - Patrang)</span>
                          </div>
                        </div>

                        <div
                          className={`flex items-center gap-8 p-8 rounded-lg border cursor-pointer transition ${
                            simulatorSender === '081234567008' ? 'border-primary bg-primary-glow/10' : 'border-slate-800 hover:bg-dark'
                          }`}
                          onClick={() => setSimulatorSender('081234567008')}
                        >
                          <div className="avatar w-24 h-24 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold text-10">JW</div>
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-slate-200 block truncate">Joko Widodo</span>
                            <span className="text-10 text-muted block">081234567008 (Isolir - Sumbersari)</span>
                          </div>
                        </div>

                        <div
                          className={`flex items-center gap-8 p-8 rounded-lg border cursor-pointer transition ${
                            simulatorSender === '081234567015' ? 'border-primary bg-primary-glow/10' : 'border-slate-800 hover:bg-dark'
                          }`}
                          onClick={() => setSimulatorSender('081234567015')}
                        >
                          <div className="avatar w-24 h-24 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-10">RD</div>
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-slate-200 block truncate">Ratna Dewi</span>
                            <span className="text-10 text-muted block">081234567015 (Isolir - Kaliwates)</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-16 pt-12 border-t text-xs text-muted space-y-6">
                      <p className="font-bold text-slate-300">💡 Contoh Triger Perintah:</p>
                      <ul className="list-disc pl-16 space-y-4">
                        <li>Ketik <strong className="text-primary font-mono">!tagihan</strong> untuk cek info tagihan dari DB.</li>
                        <li>Ketik <strong className="text-primary font-mono">!status</strong> untuk cek IP, paket & koneksi.</li>
                        <li>Ketik <strong className="text-primary font-mono">!gangguan</strong> + detail gangguan untuk lapor tiket otomatis.</li>
                      </ul>
                    </div>
                  </div>
                </div>

                {/* Right Chat Screen Frame */}
                <div className="lg:col-span-2">
                  <div className="iphone-wa-chat-window card bg-[#0b141a] p-0 rounded-lg overflow-hidden border border-slate-700 h-450 flex flex-col">
                    
                    <div className="bg-[#075e54] p-12 flex items-center gap-12 text-white border-b border-slate-800">
                      <div className="wa-avatar w-32 h-32 rounded-full bg-slate-600 flex items-center justify-center font-bold text-sm">L</div>
                      <div>
                        <h4 className="font-bold text-sm">Light.Bill Auto-Reply Bot</h4>
                        <span className="text-10 text-slate-300 flex items-center gap-4"><Zap size={8} className="fill-current animate-pulse text-success" /> Bot Asisten Aktif</span>
                      </div>
                    </div>

                    <div className="flex-1 p-16 overflow-y-auto space-y-12 flex flex-col bg-[#0b141a]/95">
                      {chatMessages.map((msg, idx) => (
                        <div
                          key={idx}
                          className={`wa-bubble p-10 rounded-lg text-xs max-w-[70%] shadow-md border ${
                            msg.sender === 'client'
                              ? 'bg-[#056162] text-white border-[#056162]/20 self-end rounded-tr-none'
                              : 'bg-[#262d31] text-slate-200 border-[#262d31]/20 self-start rounded-tl-none'
                          }`}
                        >
                          <p className="whitespace-pre-wrap leading-relaxed font-mono">{msg.text}</p>
                          <span className="text-[8px] text-slate-400 block text-right mt-4">{msg.time}</span>
                        </div>
                      ))}
                      <div ref={chatEndRef} />
                    </div>

                    <form onSubmit={handleSendChat} className="bg-[#1e2428] p-12 border-t border-slate-800 flex gap-8">
                      <input
                        type="text"
                        placeholder="Simulasikan ketik pesan ke bot (e.g. !tagihan, !status)..."
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        className="form-control flex-1 text-xs bg-[#2a2f32] border-[#2a2f32] text-white placeholder-slate-500 rounded-full px-16 h-36"
                        disabled={sendingChat}
                      />
                      <button type="submit" className="btn btn-primary btn-sm btn-icon w-36 h-36 rounded-full flex items-center justify-center" disabled={sendingChat || !chatInput.trim()}>
                        <Send size={14} />
                      </button>
                    </form>

                  </div>
                </div>

              </div>
            )}

            {/* TAB 4: Bot Console logs */}
            {activeTab === 'bot' && (
              <div className="tab-content bot-tab space-y-12 animate-fade-in">
                <div className="flex justify-between items-center mb-8">
                  <h4 className="font-bold text-md flex items-center gap-8"><Terminal size={18} className="text-info" /> Console Log Aktivitas WhatsApp Bot</h4>
                  <span className="text-xs text-muted">Aktivitas penanganan pesan pelanggan real-time</span>
                </div>

                <div className="console-panel rounded-lg p-16 font-mono text-xs border bg-black text-slate-300 max-h-400 overflow-y-auto space-y-6">
                  {botLogs.length > 0 ? (
                    botLogs.map((log, index) => {
                      let colorClass = 'text-slate-400';
                      if (log.action === 'whatsapp_bot_received') colorClass = 'text-success';
                      if (log.action === 'whatsapp_bot_replied') colorClass = 'text-info';
                      if (log.action === 'whatsapp_send') colorClass = 'text-primary';

                      return (
                        <div key={index} className="console-line border-b border-slate-900 pb-4">
                          <span className="text-slate-600">[{new Date(log.createdAt).toLocaleTimeString('id-ID')}]</span>{' '}
                          <span className={`${colorClass} font-bold`}>{log.action.toUpperCase()}</span>:{' '}
                          <span className="text-slate-300">{log.detail}</span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-slate-600 text-center py-20">Konsol log kosong. Gunakan simulator untuk men-trigger aktivitas bot!</div>
                  )}
                </div>
              </div>
            )}

          </div>

        </div>

        {/* Sidebar */}
        <div>
          <div className="card space-y-16" style={{ padding: 16 }}>
            
            <div className="border-b pb-12">
              <div className="text-xs text-muted font-bold mb-8" style={{ textTransform:'uppercase', letterSpacing:'0.05em' }}>Mode Gateway</div>
              <div className="flex gap-4 p-4 rounded-lg" style={{ background:'var(--bg-input)', border:'1px solid var(--border-color)' }}>
                <button className={`flex-1 btn btn-sm ${settings.gatewayMode === 'cloud' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setGatewayModeInput('cloud'); setSettings(prev => ({ ...prev, gatewayMode: 'cloud' })); }}>
                  Cloud
                </button>
                <button className={`flex-1 btn btn-sm ${settings.gatewayMode === 'local' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setGatewayModeInput('local'); setSettings(prev => ({ ...prev, gatewayMode: 'local' })); }}>
                  Self-Hosted
                </button>
              </div>
            </div>

            {/* IF MODE: Cloud (Fonnte/Wablas) */}
            {settings.gatewayMode === 'cloud' && (
              <form onSubmit={handleSaveSettings} className="space-y-12">
                <div className="border-b pb-12 flex items-center gap-8">
                  <Settings size={16} className="text-muted" />
                  <span className="font-bold text-xs text-slate-300">Pengaturan Cloud</span>
                </div>

                <div className="form-group">
                  <label className="form-label block mb-4 font-semibold text-xs text-slate-300">Base API URL</label>
                  <input
                    type="url"
                    required
                    value={apiUrlInput}
                    onChange={(e) => setApiUrlInput(e.target.value)}
                    className="form-control w-full text-xs"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label block mb-4 font-semibold text-xs text-slate-300">API Key / Token</label>
                  <input
                    type="password"
                    required
                    placeholder="Fonnte API Token..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="form-control w-full text-xs font-mono"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label block mb-4 font-semibold text-xs text-slate-300">Nomor WhatsApp ISP</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 081234567890"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="form-control w-full text-xs"
                  />
                </div>

                <div className="form-group flex items-center justify-between bg-dark p-8 rounded-lg border">
                  <div className="min-w-0">
                    <span className="font-bold text-xs text-slate-200 block">Auto-Reply Bot</span>
                  </div>
                  <label className="toggle-switch relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={botEnabledInput}
                      onChange={(e) => setBotEnabledInput(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-36 h-20 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-16 after:w-16 after:transition-all peer-checked:bg-success"></div>
                  </label>
                </div>

                <button type="submit" className="btn btn-primary btn-sm w-full" disabled={savingSettings}>
                  {savingSettings ? 'Menyimpan...' : 'Simpan Kredensial'}
                </button>
              </form>
            )}

            {/* IF MODE: Self-Hosted Local (WAHA Node Puppeteer Engine) */}
            {settings.gatewayMode === 'local' && (
              <div className="space-y-16 animate-fade-in">
                <div className="border-b pb-12 flex items-center gap-8">
                  <Cpu size={16} className="text-primary animate-pulse" />
                  <span className="font-bold text-xs text-slate-200">WAHA Engine (Local)</span>
                </div>

                <div className="grid gap-8 text-center" style={{ gridTemplateColumns:'1fr 1fr', background:'var(--bg-input)', padding:8, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)' }}>
                  <div>
                    <span className="text-[9px] text-muted uppercase block">Uptime Session</span>
                    <span className="font-bold text-xs text-slate-300">{settings.localStatus === 'connected' ? 'Connected' : '0m'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-muted uppercase block">Memory Limit</span>
                    <span className="font-bold text-xs text-slate-300">{settings.localMemoryUsage}</span>
                  </div>
                </div>

                {/* Control Actions */}
                <div className="space-y-8">
                  {settings.localStatus === 'disconnected' && (
                    <button onClick={handleStartLocalServer} className="btn btn-primary btn-sm w-full flex items-center justify-center gap-6" disabled={startingLocal}>
                      <Power size={14} /> {settings.localHasSavedSession ? 'Sambungkan (tanpa scan ulang)' : 'Inisialisasi Server Lokal'}
                    </button>
                  )}
                  {settings.localStatus === 'disconnected' && settings.localHasSavedSession && (
                    <p className="text-[9px] text-slate-500 leading-tight">Login WhatsApp tersimpan di server. Scan QR hanya diperlukan bila ponsel mengeluarkan perangkat ini.</p>
                  )}

                  {settings.localStatus === 'initializing' && (
                    <button className="btn btn-primary btn-sm w-full flex items-center justify-center gap-6" disabled>
                      <RefreshCw className="animate-spin" size={14} /> Booting Container...
                    </button>
                  )}

                  {settings.localStatus === 'pairing' && (
                    <div className="space-y-12 text-center bg-white p-8 rounded border flex flex-col items-center">
                      {settings.localQrCode ? (
                        <div className="w-130 h-130 bg-white p-6 rounded flex items-center justify-center border border-primary">
                          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated by the server */}
                          <img src={settings.localQrCode} alt="Scan QR Code" className="w-full h-full object-contain" />
                        </div>
                      ) : (
                        <div className="w-130 h-130 bg-slate-100 p-6 rounded flex items-center justify-center border border-dashed border-primary">
                          <div className="w-full h-full flex flex-wrap justify-between opacity-80">
                            {Array.from({ length: 4 }).map((_, i) => (
                              <div key={i} className="w-24 h-24 bg-slate-900 rounded border-2 border-white m-2"></div>
                            ))}
                            <span className="text-[8px] font-mono text-slate-900 font-bold block text-center w-full">GENERATING QR...</span>
                          </div>
                        </div>
                      )}
                      <p className="text-[9px] text-slate-500 leading-tight">Buka WhatsApp ponsel Anda -&gt; Tautkan Perangkat -&gt; Arahkan kamera ke QR Code di atas.</p>
                      <button onClick={handleSimulateScan} className="btn btn-primary btn-xs w-full">
                        Hubungkan Ponsel (Simulasi Scan)
                      </button>
                    </div>
                  )}

                  {settings.localStatus === 'connected' && (
                    <>
                      <button onClick={handleDisconnectLocalServer} className="btn btn-ghost btn-sm w-full flex items-center justify-center gap-6" disabled={stoppingLocal}>
                        <Power size={14} /> Putuskan Sementara (login tetap tersimpan)
                      </button>
                      <button onClick={handleStopLocalServer} className="btn btn-danger btn-sm w-full flex items-center justify-center gap-6" disabled={stoppingLocal}>
                        <Power size={14} /> Keluar &amp; Hapus Login
                      </button>
                    </>
                  )}
                </div>

                {/* Real-time self-hosted logs stream terminal */}
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-bold text-slate-400 flex items-center gap-4"><Terminal size={10} /> Container logs stream</span>
                    <button onClick={handleClearServerLogs} className="btn btn-ghost btn-xs text-danger btn-icon" disabled={clearingLogs}><Trash2 size={10} /></button>
                  </div>
                  <div className="bg-black p-8 rounded border font-mono text-[9px] text-[#4af626] h-120 overflow-y-auto space-y-4">
                    {localLogs.map((log, index) => (
                      <div key={index} className="leading-normal">{log}</div>
                    ))}
                    <div ref={localLogsEndRef} />
                  </div>
                </div>

                <div className="bg-dark p-12 rounded border text-[10px] text-muted space-y-4">
                  <span className="font-bold text-slate-300 flex items-center gap-4"><Info size={12} /> Kelebihan Self-Hosted</span>
                  <p>Server lokal menggunakan Baileys/whatsapp-web.js untuk bertindak sebagai gateway langsung dari hardware local server Anda. Tanpa batasan limit kuota pengiriman pesan & gratis selamanya.</p>
                </div>

              </div>
            )}

          </div>

          <AiAgentCard ai={ai} onSaved={fetchData} />
        </div>

      </div>

      {/* MODALS */}

      {/* Template Create/Edit Modal */}
      {showTemplateModal && (
        <div className="modal-overlay flex items-center justify-center">
          <div className="modal-content card max-w-md w-full animate-scale-up">
            <div className="flex justify-between items-center border-b pb-12 mb-16">
              <h3 className="font-bold text-md">{editingTemplate ? '✏️ Edit Template WhatsApp' : '💬 Tambah Template WhatsApp'}</h3>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setShowTemplateModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveTemplate} className="space-y-12">
              <div className="form-group">
                <label className="form-label block mb-4 font-semibold text-xs">Judul Template <span className="text-danger">*</span></label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Broadcast Tagihan Bulanan"
                  value={templateForm.title}
                  onChange={(e) => setTemplateForm({ ...templateForm, title: e.target.value })}
                  className="form-control w-full text-sm"
                />
              </div>

              <div className="form-group">
                <label className="form-label block mb-4 font-semibold text-xs">Tipe Notifikasi</label>
                <select
                  value={templateForm.type}
                  onChange={(e) => setTemplateForm({ ...templateForm, type: e.target.value })}
                  className="form-control w-full text-sm"
                >
                  <option value="reminder">Reminder Tagihan (Reminder)</option>
                  <option value="isolir">Pemberitahuan Isolir (Isolir)</option>
                  <option value="aktivasi">Kwitansi Pembayaran (Aktivasi)</option>
                  <option value="custom">Broadcast Umum (Custom)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label block mb-4 font-semibold text-xs">Isi Pesan WhatsApp <span className="text-danger">*</span></label>
                <textarea
                  required
                  placeholder="Tulis format isi pesan..."
                  value={templateForm.content}
                  onChange={(e) => setTemplateForm({ ...templateForm, content: e.target.value })}
                  className="form-control w-full text-sm font-mono"
                  rows={5}
                />
                
                <div className="flex flex-wrap gap-4 mt-6">
                  {TEMPLATE_VARIABLES.map((v) => (
                    <button key={v.code} type="button" title={v.desc} className="btn btn-ghost btn-xs bg-slate-800 font-mono text-[9px] px-6 py-2 rounded text-slate-300 hover:bg-slate-700" onClick={() => injectVariable(v.code)}>+ {v.code}</button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-8 pt-12 border-t mt-16">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowTemplateModal(false)}>Batal</button>
                <button type="submit" className="btn btn-primary btn-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
