'use client';
import '../../tw.css';
import { useState, useEffect, useRef } from 'react';
import { apiFetch, getUser } from '@/lib/api';
import { Bot,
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
  const [activeTab, setActiveTab] = useState<'blast' | 'templates' | 'bot' | 'simulator' | 'ai'>('blast');
  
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
    <div className="tw">
      <div style={{ maxWidth: '100%' }}>
        {error && (
          <div className="alert alert-error mb-5 animate-fade-in">
            <AlertTriangle size={16} />
            <span className="flex-1">{error}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setError(null)}><X size={14} /></button>
          </div>
        )}
        {success && (
          <div className="alert alert-success mb-5 animate-fade-in">
            <CheckCircle size={16} />
            <span className="flex-1">{success}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setSuccess(null)}><X size={14} /></button>
          </div>
        )}

        {/* Top Banner */}
        <div className="card mb-6">
          <div className="flex flex-wrap items-center gap-4" style={{ padding: '16px 20px' }}>
            <div className="icon-box icon-box-lg" style={{ background: 'hsla(142,70%,45%,0.12)', color: '#22c55e' }}>
              <MessageSquare size={22} />
            </div>
            <div className="flex-1">
              <div className="font-bold" style={{ fontSize: 15 }}>WhatsApp Gateway Manager</div>
              <div className="text-[11px] text-subtle mt-1">Dual-engine: Cloud (Fonnte) &amp; Self-Hosted WAHA — tanpa batas kuota.</div>
            </div>
            <div className="flex items-center gap-5">
              <div>
                <div className="text-[11px] text-subtle mb-1">Mode</div>
                <div className="flex items-center gap-1.5 font-bold text-[11px]" style={{ color: 'var(--primary)' }}>
                  {settings.gatewayMode === 'local' ? <><Database size={13}/> SELF-HOSTED</> : <><Layers size={13}/> CLOUD API</>}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-subtle mb-1">Status</div>
                <div className="flex items-center gap-1.5">
                  <span style={{ width:8, height:8, borderRadius:'50%', display:'inline-block', background: settings.gatewayMode === 'local' ? (settings.localStatus === 'connected' ? 'var(--success)' : settings.localStatus === 'pairing' ? 'var(--warning)' : 'var(--danger)') : 'var(--success)', animation:'pulse 2s infinite' }} />
                  <span className="font-bold text-[11px]">{settings.gatewayMode === 'local' ? settings.localStatus.toUpperCase() : 'CONNECTED'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="page-grid-main-aside">
          
          {/* Main Content */}
          <div className="space-y-6">
            
            <div className="card p-5">
              <div>
                <div className="tabs">
                  <button
                    className={`tab-btn flex items-center gap-1.5 ${activeTab === 'blast' ? 'active' : ''}`}
                    onClick={() => setActiveTab('blast')}
                  >
                    <Send size={16} /> WhatsApp Blast
                  </button>
                  <button
                    className={`tab-btn flex items-center gap-1.5 ${activeTab === 'templates' ? 'active' : ''}`}
                    onClick={() => setActiveTab('templates')}
                  >
                    <FileText size={16} /> Template Notifikasi
                  </button>
                  <button
                    className={`tab-btn flex items-center gap-1.5 ${activeTab === 'simulator' ? 'active' : ''}`}
                    onClick={() => setActiveTab('simulator')}
                  >
                    <Smartphone size={16} /> Bot Chat Simulator
                  </button>
                  <button
                    className={`tab-btn flex items-center gap-1.5 ${activeTab === 'bot' ? 'active' : ''}`}
                    onClick={() => setActiveTab('bot')}
                  >
                    <Terminal size={16} /> Bot Console Log
                  </button>
                  <button
                    className={`tab-btn flex items-center gap-1.5 ${activeTab === 'ai' ? 'active' : ''}`}
                    onClick={() => setActiveTab('ai')}
                  >
                    <Bot size={16} /> Agen AI
                  </button>
                </div>
              </div>

              {/* Stays mounted so unsaved input survives a tab switch. */}
              <div className={activeTab === 'ai' ? 'animate-fade-in' : 'hidden'}>
                <AiAgentCard ai={ai} onSaved={fetchData} />
              </div>

              {/* TAB 1: WhatsApp Blast */}
              {activeTab === 'blast' && (
                <div className="tab-content blast-tab grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
                  
                  {/* Blast Form */}
                  <form onSubmit={handleSendBlast} className="space-y-4">
                    <div className="form-group">
                      <label className="form-label block mb-1.5 font-semibold text-[11px] text-subtle uppercase">1. Pilih Target Kontak (Cohort)</label>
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
                      <div className="note-panel space-y-2.5 animate-fade-in">
                        <div className="flex justify-between items-center">
                          <label className="form-label block font-semibold text-[10px] text-subtle uppercase">Pilih Pelanggan ({customCustomerIds.length} Terpilih)</label>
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
                          className="form-control w-full text-[11px]"
                          placeholder="Cari nama atau username..."
                          value={searchCustomerQuery}
                          onChange={e => setSearchCustomerQuery(e.target.value)}
                        />
                        
                        <div className="space-y-1.5 max-h-45 overflow-y-auto pr-1">
                          {customers.filter(c => c.phone && (c.name?.toLowerCase().includes(searchCustomerQuery.toLowerCase()) || c.pppoeUser?.toLowerCase().includes(searchCustomerQuery.toLowerCase()))).length === 0 ? (
                            <p className="text-[10px] text-subtle italic text-center py-2.5">Tidak ada pelanggan dengan WhatsApp yang cocok.</p>
                          ) : (
                            customers
                              .filter(c => c.phone && (c.name?.toLowerCase().includes(searchCustomerQuery.toLowerCase()) || c.pppoeUser?.toLowerCase().includes(searchCustomerQuery.toLowerCase())))
                              .map(c => {
                                const isChecked = customCustomerIds.includes(c.id);
                                return (
                                  <label key={c.id} className="flex items-center gap-2 text-[11px] p-1.5 hover:bg-muted rounded-[var(--radius-sm)] cursor-pointer transition">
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
                                        <span className="font-bold text-foreground">{c.name}</span>
                                        <span className="text-subtle text-[10px] ml-1.5 font-mono">{c.phone}</span>
                                      </div>
                                      {c.pppoeUser && <span className="text-[9px] bg-muted px-1 py-0.5 rounded-[var(--radius-sm)] text-muted-foreground font-mono">{c.pppoeUser}</span>}
                                    </div>
                                  </label>
                                );
                              })
                          )}
                        </div>
                      </div>
                    )}

                    {cohort === 'unpaid' && (
                      <div className="grid gap-2.5 animate-fade-in" style={{ gridTemplateColumns:'1fr 1fr', background:'var(--bg-input)', border:'1px solid var(--border-color)', padding:12, borderRadius:'var(--radius-md)' }}>
                        <div className="form-group col-span-2">
                          <label className="form-label block text-[10px] font-semibold text-amber-500 uppercase flex items-center gap-1">
                            ⚠️ Filter Jatuh Tempo (Opsional)
                          </label>
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Dari Tanggal</label>
                          <input
                            type="date"
                            className="form-control w-full text-[11px]"
                            value={dueDateStart}
                            onChange={e => setDueDateStart(e.target.value)}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Sampai Tanggal</label>
                          <input
                            type="date"
                            className="form-control w-full text-[11px]"
                            value={dueDateEnd}
                            onChange={e => setDueDateEnd(e.target.value)}
                          />
                        </div>
                      </div>
                    )}

                    <div className="form-group">
                      <label className="form-label block mb-1.5 font-semibold text-[11px] text-subtle uppercase">2. Pilih Template Acuan (Optional)</label>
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
                      <label className="form-label block mb-1.5 font-semibold text-[11px] text-subtle uppercase">3. Teks Pesan Notifikasi Blast</label>
                      <textarea
                        required
                        rows={6}
                        placeholder="Tulis pesan blast WhatsApp di sini... Gunakan variabel seperti {nama}, {tagihan}, {jatuh_tempo} untuk personalisasi otomatis."
                        value={customText}
                        onChange={(e) => setCustomText(e.target.value)}
                        className="form-control w-full text-[12px] font-mono"
                      />

                      <div className="flex flex-wrap gap-1 mt-1.5 text-[10px] font-mono text-subtle">
                        <span>Variabel: </span>
                        {TEMPLATE_VARIABLES.map((v) => (
                          <span key={v.code} title={v.desc} className="bg-dark px-1 py-0.5 rounded-[var(--radius-sm)] text-foreground font-bold">{v.code}</span>
                        ))}
                      </div>
                    </div>

                    <div className="info-panel text-[11px] space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="text-subtle font-semibold flex items-center gap-1"><Info size={12} /> Kuota Harian</span>
                        <span className="font-bold text-foreground">{settings.dailySentCount} / {settings.dailyLimit} pesan</span>
                      </div>
                      <div style={{ width:'100%', background:'var(--bg-input)', borderRadius:9999, height:6, overflow:'hidden' }}>
                        <div style={{ height:'100%', borderRadius:9999, transition:'all 0.3s', background: settings.dailySentCount / settings.dailyLimit > 0.8 ? 'var(--danger)' : settings.dailySentCount / settings.dailyLimit > 0.5 ? 'var(--warning)' : 'var(--success)', width:`${Math.min(100,(settings.dailySentCount/settings.dailyLimit)*100)}%` }} />
                      </div>
                    </div>

                    <div className="pt-1 space-y-2">
                      <button type="submit" className="btn btn-primary w-full flex items-center justify-center gap-2" disabled={sendingBlast || !customText || (blastJob?.status === 'running')}>
                        <Send size={16} /> {sendingBlast ? 'Menjadwalkan...' : blastJob?.status === 'running' ? 'Blast Sedang Berjalan...' : 'Kirim Blast (Anti-Ban Aktif)'}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm w-full flex items-center justify-center gap-1.5 text-subtle border" onClick={() => setShowAntiBanPanel(p => !p)}>
                        <Sliders size={14} /> {showAntiBanPanel ? 'Tutup' : 'Konfigurasi Anti-Ban'}
                      </button>
                    </div>

                    {/* Anti-Ban Config Panel */}
                    {showAntiBanPanel && (
                      <div className="bg-dark border border-amber-500/30 rounded-[var(--radius-md)] p-4 space-y-3 animate-fade-in">
                        <h5 className="font-bold text-[11px] text-amber-400 flex items-center gap-1.5"><AlertTriangle size={14} /> Konfigurasi Anti-Ban</h5>
                        <p className="text-[10px] text-subtle leading-[1.6]">Jeda acak mencegah deteksi pola spam. Batch cooldown memberi jeda panjang antar kelompok pengiriman. Simulation pengetikan meniru perilaku manusia.</p>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="form-group">
                            <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Delay Min (detik)</label>
                            <input type="number" min={3} max={60} value={antiBanConfig.minDelayMs / 1000}
                              onChange={e => setAntiBanConfig(p => ({ ...p, minDelayMs: Number(e.target.value) * 1000 }))}
                              className="form-control w-full text-[11px]" />
                          </div>
                          <div className="form-group">
                            <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Delay Maks (detik)</label>
                            <input type="number" min={5} max={120} value={antiBanConfig.maxDelayMs / 1000}
                              onChange={e => setAntiBanConfig(p => ({ ...p, maxDelayMs: Number(e.target.value) * 1000 }))}
                              className="form-control w-full text-[11px]" />
                          </div>
                          <div className="form-group">
                            <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Ukuran Batch</label>
                            <input type="number" min={1} max={20} value={antiBanConfig.batchSize}
                              onChange={e => setAntiBanConfig(p => ({ ...p, batchSize: Number(e.target.value) }))}
                              className="form-control w-full text-[11px]" />
                          </div>
                          <div className="form-group">
                            <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Cooldown Batch (menit)</label>
                            <input type="number" min={1} max={60} value={antiBanConfig.batchCooldownMs / 60000}
                              onChange={e => setAntiBanConfig(p => ({ ...p, batchCooldownMs: Number(e.target.value) * 60000 }))}
                              className="form-control w-full text-[11px]" />
                          </div>
                          <div className="form-group">
                            <label className="form-label block mb-1 text-[10px] font-bold text-muted-foreground">Limit Harian</label>
                            <input type="number" min={10} max={500} value={antiBanConfig.dailyLimit}
                              onChange={e => setAntiBanConfig(p => ({ ...p, dailyLimit: Number(e.target.value) }))}
                              className="form-control w-full text-[11px]" />
                          </div>
                          <div className="form-group flex items-center justify-between col-span-2 bg-muted p-2 rounded-[var(--radius-sm)] border">
                            <span className="text-[10px] text-foreground font-bold">Simulasi Mengetik (Typing...)</span>
                            <label className="toggle-switch relative inline-flex items-center cursor-pointer">
                              <input type="checkbox" checked={antiBanConfig.typingSimulation}
                                onChange={e => setAntiBanConfig(p => ({ ...p, typingSimulation: e.target.checked }))}
                                className="sr-only peer" />
                              <div className="w-9 h-5 bg-slate-400 dark:bg-slate-700 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-success"></div>
                            </label>
                          </div>
                        </div>
                        <button type="button" onClick={handleSaveAntiBanConfig} className="btn btn-primary btn-sm w-full">Simpan Konfigurasi</button>
                      </div>
                    )}
                  </form>

                  {/* Right: Preview + Blast Job Progress */}
                  <div className="space-y-4">
                    <div className="flex flex-col items-center" style={{ background:'var(--bg-input)', padding:16, borderRadius:'var(--radius-md)', border:'1px solid var(--border-color)' }}>
                      <span className="text-[11px] text-subtle uppercase font-bold tracking-wider mb-3 flex items-center gap-1.5"><Smartphone size={14} /> WhatsApp Live Preview</span>
                      <div className="iphone-frame bg-slate-950 p-4 rounded-[40px] border-4 border-border shadow-2xl relative w-67.5 max-w-full">
                        <div className="iphone-screen bg-[#0b141a] rounded-[28px] overflow-hidden min-h-87.5 flex flex-col justify-between">
                          <div className="wa-header bg-[#075e54] p-2 flex items-center gap-2 text-white">
                            <div className="wa-avatar w-6 h-6 rounded-full bg-slate-600 flex items-center justify-center font-bold text-[10px]">L</div>
                            <div className="wa-header-text">
                              <p className="font-bold text-[10px] leading-none">{getUser()?.tenantName || 'ISP Anda'}</p>
                              <p className="text-[8px] text-slate-300 leading-none">Online</p>
                            </div>
                          </div>
                          
                          <div className="wa-body flex-1 p-3 flex flex-col justify-end">
                            <div className="wa-msg-balloon bg-[#dcf8c6] text-[#303030] p-2.5 rounded-[var(--radius-md)] text-[9px] max-w-50 self-start shadow-sm border border-[#e6e6e6]/30 font-mono whitespace-pre-wrap">
                              {customText ? (
                                renderTemplate(customText, { ...SAMPLE_VALUES, isp_name: getUser()?.tenantName || SAMPLE_VALUES.isp_name })
                              ) : (
                                <span className="text-slate-500 italic">Isi teks pada formulir blast untuk melihat pratinjau live di layar ponsel.</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Blast Job Live Progress Card */}
                    {blastJob && (
                      <div className="card space-y-3 animate-fade-in" style={{ padding:16 }}>
                        <div className="flex justify-between items-center">
                          <h5 className="font-bold text-[12px] flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${blastJob.status === 'running' ? 'bg-success animate-pulse' : blastJob.status === 'paused' ? 'bg-warning' : blastJob.status === 'done' ? 'bg-info' : 'bg-danger'}`}></span>
                            Blast Job — {blastJob.status.toUpperCase()}
                          </h5>
                          <button onClick={handleBlastClear} className="btn btn-ghost btn-xs text-danger"><Trash2 size={12} /></button>
                        </div>

                        {/* Progress bar */}
                        <div>
                          <div className="flex justify-between text-[11px] text-subtle mb-1">
                            <span>{blastJob.processedIndex} / {blastJob.totalTargets}</span>
                            <span>{blastJob.progressPct}%</span>
                          </div>
                          <div style={{ width:'100%', background:'var(--bg-input)', borderRadius:9999, height:8, overflow:'hidden' }}>
                            <div style={{ height:'100%', borderRadius:9999, transition:'all 0.4s', background: blastJob.status==='done'?'var(--success)':blastJob.status==='paused'?'var(--warning)':'var(--primary)', width:`${blastJob.progressPct}%` }} />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="bg-dark p-2 rounded-[var(--radius-sm)] border">
                            <span className="text-[9px] text-subtle block">Terkirim</span>
                            <span className="font-bold text-success text-[11px]">{blastJob.sentCount}</span>
                          </div>
                          <div className="bg-dark p-2 rounded-[var(--radius-sm)] border">
                            <span className="text-[9px] text-subtle block">Gagal</span>
                            <span className="font-bold text-danger text-[11px]">{blastJob.failedCount}</span>
                          </div>
                          <div className="bg-dark p-2 rounded-[var(--radius-sm)] border">
                            <span className="text-[9px] text-subtle block">Total</span>
                            <span className="font-bold text-foreground text-[11px]">{blastJob.totalTargets}</span>
                          </div>
                        </div>

                        {/* Blast log stream */}
                        <div className="bg-black p-2 rounded-[var(--radius-sm)] border font-mono text-[8px] text-[#4af626] h-25 overflow-y-auto space-y-0.5">
                          {(blastJob.logs || []).map((log: string, i: number) => (
                            <div key={i}>{log}</div>
                          ))}
                        </div>

                        {/* Controls */}
                        <div className="flex gap-2">
                          {blastJob.status === 'running' && (
                            <button onClick={handleBlastPause} className="btn btn-warning btn-sm flex-1 flex items-center justify-center gap-1.5" disabled={blastAction !== 'idle'}>
                              ⏸ Jeda Blast
                            </button>
                          )}
                          {blastJob.status === 'paused' && (
                            <button onClick={handleBlastResume} className="btn btn-success btn-sm flex-1 flex items-center justify-center gap-1.5" disabled={blastAction !== 'idle'}>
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
                <div className="tab-content templates-tab space-y-4 animate-fade-in">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="font-bold text-[13px] flex items-center gap-2"><FileText size={18} className="text-primary" /> Template Notifikasi WhatsApp</h4>
                    <button className="btn btn-primary btn-sm flex items-center gap-1.5" onClick={() => { setTemplateForm({ id: '', title: '', content: '', type: 'reminder' }); setEditingTemplate(null); setShowTemplateModal(true); }}>
                      <Plus size={14} /> Tambah Template
                    </button>
                  </div>

                  <div className="grid-cols-2 grid gap-4" style={{ gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))' }}>
                    {templates.map(tmpl => (
                      <div key={tmpl.id} className="card flex flex-col" style={{ padding:16 }}>
                        <div>
                          <div className="flex justify-between items-center mb-2.5">
                            <h5 className="font-bold text-[12px] text-foreground">{tmpl.title}</h5>
                            <span className={`badge text-[10px] ${
                              tmpl.type === 'reminder' ? 'badge-info' : tmpl.type === 'isolir' ? 'badge-danger' : 'badge-success'
                            }`}>{tmpl.type.toUpperCase()}</span>
                          </div>
                          <div className="font-mono text-[11px]" style={{ background:'var(--bg-input)', padding:12, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)', minHeight:100, maxHeight:150, overflowY:'auto', whiteSpace:'pre-wrap', color:'var(--text-muted)', marginBottom:12 }}>
                            {tmpl.content}
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2.5 border-t">
                          <button className="btn btn-ghost btn-xs text-subtle flex items-center gap-1" onClick={() => handleEditTemplate(tmpl)}>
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
                <div className="tab-content simulator-tab grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-in">
                  
                  {/* Left simulator controller */}
                  <div className="lg:col-span-1 space-y-4">
                    <div className="card bg-darker p-4 rounded-[var(--radius-md)] border">
                      <h5 className="font-bold text-[12px] mb-3 flex items-center gap-1.5 text-primary"><Zap size={14} /> Simulator Controller</h5>
                      <p className="text-[11px] text-subtle mb-4">Pilih salah satu nomor pelanggan di bawah ini untuk mensimulasikan pesan masuk ke WhatsApp Bot ISP.</p>
                      
                      <div className="form-group space-y-3">
                        <label className="form-label block font-semibold text-[11px]">Kirim Sebagai Pelanggan:</label>
                        
                        <div className="space-y-2 max-h-62.5 overflow-y-auto pr-1">
                          <div
                            className={`flex items-center gap-2 p-2 rounded-[var(--radius-md)] border cursor-pointer transition ${
                              simulatorSender === '081234567001' ? 'border-primary bg-primary-glow/10' : 'border-border hover:bg-dark'
                            }`}
                            onClick={() => setSimulatorSender('081234567001')}
                          >
                            <div className="avatar w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-bold text-[10px]">AF</div>
                            <div className="min-w-0">
                              <span className="font-bold text-[11px] text-foreground block truncate">Ahmad Fauzi</span>
                              <span className="text-[10px] text-subtle block">081234567001 (Aktif - Patrang)</span>
                            </div>
                          </div>

                          <div
                            className={`flex items-center gap-2 p-2 rounded-[var(--radius-md)] border cursor-pointer transition ${
                              simulatorSender === '081234567008' ? 'border-primary bg-primary-glow/10' : 'border-border hover:bg-dark'
                            }`}
                            onClick={() => setSimulatorSender('081234567008')}
                          >
                            <div className="avatar w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold text-[10px]">JW</div>
                            <div className="min-w-0">
                              <span className="font-bold text-[11px] text-foreground block truncate">Joko Widodo</span>
                              <span className="text-[10px] text-subtle block">081234567008 (Isolir - Sumbersari)</span>
                            </div>
                          </div>

                          <div
                            className={`flex items-center gap-2 p-2 rounded-[var(--radius-md)] border cursor-pointer transition ${
                              simulatorSender === '081234567015' ? 'border-primary bg-primary-glow/10' : 'border-border hover:bg-dark'
                            }`}
                            onClick={() => setSimulatorSender('081234567015')}
                          >
                            <div className="avatar w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-[10px]">RD</div>
                            <div className="min-w-0">
                              <span className="font-bold text-[11px] text-foreground block truncate">Ratna Dewi</span>
                              <span className="text-[10px] text-subtle block">081234567015 (Isolir - Kaliwates)</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t text-[11px] text-subtle space-y-1.5">
                        <p className="font-bold text-foreground">💡 Contoh Triger Perintah:</p>
                        <ul className="list-disc pl-4 space-y-1">
                          <li>Ketik <strong className="text-primary font-mono">!tagihan</strong> untuk cek info tagihan dari DB.</li>
                          <li>Ketik <strong className="text-primary font-mono">!status</strong> untuk cek IP, paket & koneksi.</li>
                          <li>Ketik <strong className="text-primary font-mono">!gangguan</strong> + detail gangguan untuk lapor tiket otomatis.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Right Chat Screen Frame */}
                  <div className="lg:col-span-2">
                    <div className="iphone-wa-chat-window card bg-[#0b141a] p-0 rounded-[var(--radius-md)] overflow-hidden border border-slate-700 h-112.5 flex flex-col">
                      
                      <div className="bg-[#075e54] p-3 flex items-center gap-3 text-white border-b border-slate-800">
                        <div className="wa-avatar w-8 h-8 rounded-full bg-slate-600 flex items-center justify-center font-bold text-[12px]">L</div>
                        <div>
                          <h4 className="font-bold text-[12px]">Light.Bill Auto-Reply Bot</h4>
                          <span className="text-[10px] text-slate-300 flex items-center gap-1"><Zap size={8} className="fill-current animate-pulse text-success" /> Bot Asisten Aktif</span>
                        </div>
                      </div>

                      <div className="flex-1 p-4 overflow-y-auto space-y-3 flex flex-col bg-[#0b141a]/95">
                        {chatMessages.map((msg, idx) => (
                          <div
                            key={idx}
                            className={`wa-bubble p-2.5 rounded-[var(--radius-md)] text-[11px] max-w-[70%] shadow-md border ${
                              msg.sender === 'client'
                                ? 'bg-[#056162] text-white border-[#056162]/20 self-end rounded-tr-none'
                                : 'bg-[#262d31] text-slate-200 border-[#262d31]/20 self-start rounded-tl-none'
                            }`}
                          >
                            <p className="whitespace-pre-wrap leading-[1.6] font-mono">{msg.text}</p>
                            <span className="text-[8px] text-slate-400 block text-right mt-1">{msg.time}</span>
                          </div>
                        ))}
                        <div ref={chatEndRef} />
                      </div>

                      <form onSubmit={handleSendChat} className="bg-[#1e2428] p-3 border-t border-slate-800 flex gap-2">
                        <input
                          type="text"
                          placeholder="Simulasikan ketik pesan ke bot (e.g. !tagihan, !status)..."
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          className="form-control flex-1 text-[11px] bg-[#2a2f32] border-[#2a2f32] text-white placeholder-slate-500 rounded-full px-4 h-9"
                          disabled={sendingChat}
                        />
                        <button type="submit" className="btn btn-primary btn-sm btn-icon w-9 h-9 rounded-full flex items-center justify-center" disabled={sendingChat || !chatInput.trim()}>
                          <Send size={14} />
                        </button>
                      </form>

                    </div>
                  </div>

                </div>
              )}

              {/* TAB 4: Bot Console logs */}
              {activeTab === 'bot' && (
                <div className="tab-content bot-tab space-y-3 animate-fade-in">
                  <div className="flex justify-between items-center mb-2">
                    <h4 className="font-bold text-[13px] flex items-center gap-2"><Terminal size={18} className="text-info" /> Console Log Aktivitas WhatsApp Bot</h4>
                    <span className="text-[11px] text-subtle">Aktivitas penanganan pesan pelanggan real-time</span>
                  </div>

                  <div className="console-panel rounded-[var(--radius-md)] p-4 font-mono text-[11px] border bg-black text-slate-300 max-h-100 overflow-y-auto space-y-1.5">
                    {botLogs.length > 0 ? (
                      botLogs.map((log, index) => {
                        let colorClass = 'text-slate-400';
                        if (log.action === 'whatsapp_bot_received') colorClass = 'text-success';
                        if (log.action === 'whatsapp_bot_replied') colorClass = 'text-info';
                        if (log.action === 'whatsapp_send') colorClass = 'text-primary';

                        return (
                          <div key={index} className="console-line border-b border-slate-900 pb-1">
                            <span className="text-slate-600">[{new Date(log.createdAt).toLocaleTimeString('id-ID')}]</span>{' '}
                            <span className={`${colorClass} font-bold`}>{log.action.toUpperCase()}</span>:{' '}
                            <span className="text-slate-300">{log.detail}</span>
                          </div>
                        );
                      })
                    ) : (
                      <div className="text-slate-600 text-center py-5">Konsol log kosong. Gunakan simulator untuk men-trigger aktivitas bot!</div>
                    )}
                  </div>
                </div>
              )}

            </div>

          </div>

          {/* Sidebar */}
          <div>
            <div className="card space-y-4" style={{ padding: 16 }}>
              
              <div className="border-b pb-3">
                <div className="text-[11px] text-subtle font-bold mb-2" style={{ textTransform:'uppercase', letterSpacing:'0.05em' }}>Mode Gateway</div>
                <div className="flex gap-1 p-1 rounded-[var(--radius-md)]" style={{ background:'var(--bg-input)', border:'1px solid var(--border-color)' }}>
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
                <form onSubmit={handleSaveSettings} className="space-y-3">
                  <div className="border-b pb-3 flex items-center gap-2">
                    <Settings size={16} className="text-subtle" />
                    <span className="font-bold text-[11px] text-foreground">Pengaturan Cloud</span>
                  </div>

                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px] text-foreground">Base API URL</label>
                    <input
                      type="url"
                      required
                      value={apiUrlInput}
                      onChange={(e) => setApiUrlInput(e.target.value)}
                      className="form-control w-full text-[11px]"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px] text-foreground">API Key / Token</label>
                    <input
                      type="password"
                      required
                      placeholder="Fonnte API Token..."
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      className="form-control w-full text-[11px] font-mono"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label block mb-1 font-semibold text-[11px] text-foreground">Nomor WhatsApp ISP</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 081234567890"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      className="form-control w-full text-[11px]"
                    />
                  </div>

                  <div className="form-group flex items-center justify-between bg-dark p-2 rounded-[var(--radius-md)] border">
                    <div className="min-w-0">
                      <span className="font-bold text-[11px] text-foreground block">Auto-Reply Bot</span>
                    </div>
                    <label className="toggle-switch relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={botEnabledInput}
                        onChange={(e) => setBotEnabledInput(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-slate-400 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-success"></div>
                    </label>
                  </div>

                  <button type="submit" className="btn btn-primary btn-sm w-full" disabled={savingSettings}>
                    {savingSettings ? 'Menyimpan...' : 'Simpan Kredensial'}
                  </button>
                </form>
              )}

              {/* IF MODE: Self-Hosted Local (WAHA Node Puppeteer Engine) */}
              {settings.gatewayMode === 'local' && (
                <div className="space-y-4 animate-fade-in">
                  <div className="border-b pb-3 flex items-center gap-2">
                    <Cpu size={16} className="text-primary animate-pulse" />
                    <span className="font-bold text-[11px] text-foreground">WAHA Engine (Local)</span>
                  </div>

                  <div className="grid gap-2 text-center" style={{ gridTemplateColumns:'1fr 1fr', background:'var(--bg-input)', padding:8, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)' }}>
                    <div>
                      <span className="text-[9px] text-subtle uppercase block">Uptime Session</span>
                      <span className="font-bold text-[11px] text-foreground">{settings.localStatus === 'connected' ? 'Connected' : '0m'}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-subtle uppercase block">Memory Limit</span>
                      <span className="font-bold text-[11px] text-foreground">{settings.localMemoryUsage}</span>
                    </div>
                  </div>

                  {/* Control Actions */}
                  <div className="space-y-2">
                    {settings.localStatus === 'disconnected' && (
                      <button onClick={handleStartLocalServer} className="btn btn-primary btn-sm w-full flex items-center justify-center gap-1.5" disabled={startingLocal}>
                        <Power size={14} /> {settings.localHasSavedSession ? 'Sambungkan (tanpa scan ulang)' : 'Inisialisasi Server Lokal'}
                      </button>
                    )}
                    {settings.localStatus === 'disconnected' && settings.localHasSavedSession && (
                      <p className="text-[9px] text-muted-foreground leading-tight">Login WhatsApp tersimpan di server. Scan QR hanya diperlukan bila ponsel mengeluarkan perangkat ini.</p>
                    )}

                    {settings.localStatus === 'initializing' && (
                      <button className="btn btn-primary btn-sm w-full flex items-center justify-center gap-1.5" disabled>
                        <RefreshCw className="animate-spin" size={14} /> Booting Container...
                      </button>
                    )}

                    {settings.localStatus === 'pairing' && (
                      <div className="space-y-3 text-center bg-white p-2 rounded-[var(--radius-sm)] border flex flex-col items-center">
                        {settings.localQrCode ? (
                          <div className="w-32.5 h-32.5 bg-white p-1.5 rounded-[var(--radius-sm)] flex items-center justify-center border border-primary">
                            {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated by the server */}
                            <img src={settings.localQrCode} alt="Scan QR Code" className="w-full h-full object-contain" />
                          </div>
                        ) : (
                          <div className="w-32.5 h-32.5 bg-slate-100 p-1.5 rounded-[var(--radius-sm)] flex items-center justify-center border border-dashed border-primary">
                            <div className="w-full h-full flex flex-wrap justify-between opacity-80">
                              {Array.from({ length: 4 }).map((_, i) => (
                                <div key={i} className="w-6 h-6 bg-slate-900 rounded-[var(--radius-sm)] border-2 border-white m-0.5"></div>
                              ))}
                              <span className="text-[8px] font-mono text-foreground font-bold block text-center w-full">GENERATING QR...</span>
                            </div>
                          </div>
                        )}
                        <p className="text-[9px] text-muted-foreground leading-tight">Buka WhatsApp ponsel Anda -&gt; Tautkan Perangkat -&gt; Arahkan kamera ke QR Code di atas.</p>
                        <button onClick={handleSimulateScan} className="btn btn-primary btn-xs w-full">
                          Hubungkan Ponsel (Simulasi Scan)
                        </button>
                      </div>
                    )}

                    {settings.localStatus === 'connected' && (
                      <>
                        <button onClick={handleDisconnectLocalServer} className="btn btn-ghost btn-sm w-full flex items-center justify-center gap-1.5" disabled={stoppingLocal}>
                          <Power size={14} /> Putuskan Sementara (login tetap tersimpan)
                        </button>
                        <button onClick={handleStopLocalServer} className="btn btn-danger btn-sm w-full flex items-center justify-center gap-1.5" disabled={stoppingLocal}>
                          <Power size={14} /> Keluar &amp; Hapus Login
                        </button>
                      </>
                    )}
                  </div>

                  {/* Real-time self-hosted logs stream terminal */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-bold text-muted-foreground flex items-center gap-1"><Terminal size={10} /> Container logs stream</span>
                      <button onClick={handleClearServerLogs} className="btn btn-ghost btn-xs text-danger btn-icon" disabled={clearingLogs}><Trash2 size={10} /></button>
                    </div>
                    <div className="bg-black p-2 rounded-[var(--radius-sm)] border font-mono text-[9px] text-[#4af626] h-30 overflow-y-auto space-y-1">
                      {localLogs.map((log, index) => (
                        <div key={index} className="leading-normal">{log}</div>
                      ))}
                      <div ref={localLogsEndRef} />
                    </div>
                  </div>

                  <div className="bg-dark p-3 rounded-[var(--radius-sm)] border text-[10px] text-subtle space-y-1">
                    <span className="font-bold text-slate-300 flex items-center gap-1"><Info size={12} /> Kelebihan Self-Hosted</span>
                    <p>Server lokal menggunakan Baileys/whatsapp-web.js untuk bertindak sebagai gateway langsung dari hardware local server Anda. Tanpa batasan limit kuota pengiriman pesan & gratis selamanya.</p>
                  </div>

                </div>
              )}

            </div>

          </div>

        </div>

        {/* MODALS */}

        {/* Template Create/Edit Modal */}
        {showTemplateModal && (
          <div className="modal-overlay flex items-center justify-center">
            <div className="modal-content card max-w-md w-full animate-scale-up">
              <div className="flex justify-between items-center border-b pb-3 mb-4">
                <h3 className="font-bold text-[13px]">{editingTemplate ? '✏️ Edit Template WhatsApp' : '💬 Tambah Template WhatsApp'}</h3>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setShowTemplateModal(false)}><X size={18} /></button>
              </div>
              <form onSubmit={handleSaveTemplate} className="space-y-3">
                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Judul Template <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Broadcast Tagihan Bulanan"
                    value={templateForm.title}
                    onChange={(e) => setTemplateForm({ ...templateForm, title: e.target.value })}
                    className="form-control w-full text-[12px]"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Tipe Notifikasi</label>
                  <select
                    value={templateForm.type}
                    onChange={(e) => setTemplateForm({ ...templateForm, type: e.target.value })}
                    className="form-control w-full text-[12px]"
                  >
                    <option value="reminder">Reminder Tagihan (Reminder)</option>
                    <option value="isolir">Pemberitahuan Isolir (Isolir)</option>
                    <option value="aktivasi">Kwitansi Pembayaran (Aktivasi)</option>
                    <option value="custom">Broadcast Umum (Custom)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label block mb-1 font-semibold text-[11px]">Isi Pesan WhatsApp <span className="text-danger">*</span></label>
                  <textarea
                    required
                    placeholder="Tulis format isi pesan..."
                    value={templateForm.content}
                    onChange={(e) => setTemplateForm({ ...templateForm, content: e.target.value })}
                    className="form-control w-full text-[12px] font-mono"
                    rows={5}
                  />
                  
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {TEMPLATE_VARIABLES.map((v) => (
                      <button key={v.code} type="button" title={v.desc} className="btn btn-ghost btn-xs bg-muted font-mono text-[9px] px-1.5 py-0.5 rounded-[var(--radius-sm)] text-foreground hover:bg-muted" onClick={() => injectVariable(v.code)}>+ {v.code}</button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t mt-4">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowTemplateModal(false)}>Batal</button>
                  <button type="submit" className="btn btn-primary btn-sm">Simpan</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
