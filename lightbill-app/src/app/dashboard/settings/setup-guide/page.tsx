'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState, useEffect } from 'react';
import { apiFetch } from '@/lib/api';
import { 
  Terminal, 
  Copy, 
  Check, 
  HelpCircle, 
  Sliders, 
  RefreshCw, 
  Info 
} from 'lucide-react';
import { copyText } from '@/lib/clipboard';

interface RouterOption {
  id: string;
  name: string;
  version: string;
  isOnline: boolean;
}

interface ScriptBlock {
  id: string;
  title: string;
  description: string;
  code: string;
}

export default function SetupGuidePage() {
  const { t } = useLanguage();
  const [routers, setRouters] = useState<RouterOption[]>([]);
  const [selectedRouterId, setSelectedRouterId] = useState('');
  const [loadingRouters, setLoadingRouters] = useState(true);
  
  // Customization parameters
  const [lnbHost, setLnbHost] = useState('');
  const [isolirList, setIsolirList] = useState('LNB-ISOLIR');
  const [proxyPort, setProxyPort] = useState('8080');

  // Script fetching states
  const [fetchingScripts, setFetchingScripts] = useState(false);
  const [scripts, setScripts] = useState<ScriptBlock[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Initial load
  useEffect(() => {
    async function loadRouters() {
      try {
        const res = await apiFetch('/api/routers');
        if (res.ok) {
          const data = await res.json();
          setRouters(data);
          if (data.length > 0) {
            setSelectedRouterId(data[0].id);
          }
        }
      } catch (err) {
        console.error('Gagal mengambil daftar router:', err);
        setError('Gagal memuat daftar router MikroTik.');
      } finally {
        setLoadingRouters(false);
      }
    }
    loadRouters();
  }, []);

  // Fetch scripts when router or parameters change
  useEffect(() => {
    if (!selectedRouterId) return;

    async function fetchScripts() {
      setFetchingScripts(true);
      setError('');
      try {
        let url = `/api/settings/setup-guide/${selectedRouterId}?isolirList=${encodeURIComponent(isolirList)}&proxyPort=${encodeURIComponent(proxyPort)}`;
        if (lnbHost.trim()) {
          url += `&lnbHost=${encodeURIComponent(lnbHost.trim())}`;
        }
        
        const res = await apiFetch(url);
        const data = await res.json();
        
        if (res.ok) {
          setScripts(data.scripts || []);
          if (!lnbHost && data.lnbHost) {
            setLnbHost(data.lnbHost);
          }
        } else {
          setError(data.error || 'Gagal mengambil konfigurasi skrip.');
        }
      } catch (err) {
        console.error('Error fetching scripts:', err);
        setError('Koneksi ke server terputus.');
      } finally {
        setFetchingScripts(false);
      }
    }

    const timer = setTimeout(() => {
      fetchScripts();
    }, 300); // Debounce typing

    return () => clearTimeout(timer);
  }, [selectedRouterId, lnbHost, isolirList, proxyPort]);

  const handleCopy = async (id: string, code: string) => {
    if (!(await copyText(code))) return;
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyAll = async () => {
    const allCode = scripts.map(s => `# --- ${s.title} ---\n${s.code}`).join('\n\n');
    if (!(await copyText(allCode))) return;
    setCopiedId('all');
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6" style={{ maxWidth: 1000, margin: '0 auto' }}>
      
      {/* Page Header */}
      <div className="section-header">
        <div>
          <h3 className="flex items-center gap-2">
            <Terminal size={20} style={{ color: 'var(--primary)' }} /> 
            {t('MikroTik Setup Guide & Isolir System')}
          </h3>
          <p>
            {t('Panduan konfigurasi langkah demi langkah untuk mengintegrasikan router MikroTik Anda dengan sistem isolir otomatis Light.Bill.')}
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error animate-fade-in">⚠️ {t(error)}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '24px', alignItems: 'start' }}>
        
        {/* === KARTU PARAMETER & KUSTOMISASI === */}
        <div className="card space-y-4" style={{ padding: '20px' }}>
          <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sliders size={16} style={{ color: 'var(--primary)' }} />
            {t('Parameter Skrip')}
          </h4>
          <p className="text-xs text-muted" style={{ margin: 0 }}>
            {t('Sesuaikan parameter di bawah agar RouterOS script digenerate dengan nilai yang tepat.')}
          </p>

          <div className="form-group">
            <label className="form-label">{t('1. Pilih Router MikroTik')}</label>
            {loadingRouters ? (
              <div className="animate-pulse" style={{ height: '38px', background: 'rgba(255,255,255,0.05)', borderRadius: '6px' }} />
            ) : (
              <select 
                className="form-select" 
                value={selectedRouterId} 
                onChange={e => setSelectedRouterId(e.target.value)}
              >
                {routers.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.version.toUpperCase()}) {r.isOnline ? '🟢' : '🔴'}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="form-group">
            <label className="form-label flex items-center gap-1">
              {t('2. URL Server LNB')}
              <span title={t('Deteksi otomatis server base URL')} style={{ display: 'inline-flex', cursor: 'pointer' }}>
                <HelpCircle size={12} style={{ color: 'var(--text-muted)' }} />
              </span>
            </label>
            <input 
              type="text" 
              className="form-control" 
              placeholder={t('e.g. http://192.168.1.10:3000')}
              value={lnbHost}
              onChange={e => setLnbHost(e.target.value)}
            />
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {t('Deteksi otomatis URL server Anda saat ini. Pastikan IP/Domain ini dapat diakses oleh MikroTik.')}
            </span>
          </div>

          <div className="form-group">
            <label className="form-label">{t('3. MikroTik Address List')}</label>
            <input 
              type="text" 
              className="form-control" 
              value={isolirList}
              onChange={e => setIsolirList(e.target.value)}
            />
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {t('Nama Address List di firewall filter & NAT redirect.')}
            </span>
          </div>

          <div className="form-group">
            <label className="form-label">{t('4. Web Proxy Port')}</label>
            <input 
              type="number" 
              className="form-control" 
              value={proxyPort}
              onChange={e => setProxyPort(e.target.value)}
            />
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {t('Port internal untuk pengalihan Web Proxy MikroTik.')}
            </span>
          </div>

          <div style={{
            padding: '12px',
            borderRadius: '8px',
            background: 'rgba(59, 130, 246, 0.08)',
            border: '1px solid rgba(59, 130, 246, 0.15)',
            fontSize: '11px',
            lineHeight: '1.4',
            display: 'flex',
            gap: '8px'
          }}>
            <Info size={16} style={{ color: '#3b82f6', flexShrink: 0 }} />
            <div>
              <strong>{t('Mode Sinkronisasi DHCP:')}</strong>
              <p style={{ margin: '4px 0 0 0', color: 'var(--text-secondary)' }}>
                {t('MikroTik akan memanggil URL sync LNB setiap 5 menit secara otomatis untuk mengunduh daftar IP DHCP yang terisolir ke Address List')}{' '}<code>{isolirList}</code>.
              </p>
            </div>
          </div>
        </div>

        {/* === SKRIP & OPERASI SATU-KLIK === */}
        <div className="space-y-4">
          <div className="card-header" style={{ padding: '0 0 8px 0', borderBottom: 'none', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
              {t('Skrip Konfigurasi RouterOS')}
            </h4>
            {scripts.length > 0 && (
              <button 
                onClick={handleCopyAll}
                className="btn btn-secondary btn-sm flex items-center gap-1.5"
              >
                {copiedId === 'all' ? <Check size={14} style={{ color: 'var(--success)' }} /> : <Copy size={14} />}
                {copiedId === 'all' ? t('Tersalin!') : t('Salin Semua Skrip')}
              </button>
            )}
          </div>

          {fetchingScripts ? (
            <div className="card text-center" style={{ padding: '60px 0' }}>
              <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 12px auto', color: 'var(--primary)' }} />
              <p style={{ color: 'var(--text-muted)', fontSize: '14px' }}>{t('Menghasilkan skrip RouterOS...')}</p>
            </div>
          ) : scripts.length === 0 ? (
            <div className="card text-center text-muted" style={{ padding: '40px' }}>
              {t('Pilih router terlebih dahulu untuk melihat skrip konfigurasi.')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {scripts.map((script) => (
                <div key={script.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  {/* Card Title & Desc */}
                  <div style={{
                    padding: '16px 20px',
                    borderBottom: '1px solid var(--border-color)',
                    background: 'var(--card-hover-bg, rgba(255, 255, 255, 0.01))'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                      <div>
                        <h5 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--foreground)' }}>
                          {script.title}
                        </h5>
                        <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                          {script.description}
                        </p>
                      </div>
                      <button 
                        onClick={() => handleCopy(script.id, script.code)}
                        className="btn btn-ghost btn-sm btn-icon"
                        title={t('Salin Skrip')}
                      >
                        {copiedId === script.id ? <Check size={16} style={{ color: 'var(--success)' }} /> : <Copy size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Code Editor Body */}
                  <div style={{
                    position: 'relative',
                    background: '#0d0e12',
                    fontFamily: 'monospace',
                    fontSize: '12px',
                    color: '#e2e8f0',
                    padding: '16px 20px',
                    overflowX: 'auto',
                    whiteSpace: 'pre',
                    borderBottomLeftRadius: 'var(--radius-lg)',
                    borderBottomRightRadius: 'var(--radius-lg)',
                    lineHeight: '1.5'
                  }}>
                    {script.code}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
