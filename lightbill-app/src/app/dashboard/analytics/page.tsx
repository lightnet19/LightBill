'use client';

import type { StoredUser } from '@/lib/use-stored-user';
import { useState, useEffect, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, getUser, hasSession } from '@/lib/api';
import { Action, can } from '@/lib/permissions';
import { waNumber } from '@/lib/phone';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { errorMessage } from '@/lib/errors';

interface CustomerAnalytics {
  id: string;
  customerId: string;
  churnRiskScore: number;
  riskFactors: string; // JSON string array
  lastCalculatedAt: string;
  customer: {
    name: string;
    phone: string | null;
    pppoeUser: string | null;
    status: string;
  };
}

interface ForecastPoint {
  monthStr: string;
  revenue: number;
  customers: number;
}

export default function AnalyticsPage() {
  const [user, setUser] = useState<StoredUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'churn' | 'forecast' | 'settings'>('churn');

  // Churn Tab states
  const [churnData, setChurnData] = useState<CustomerAnalytics[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [recalculating, setRecalculating] = useState(false);

  // Forecast Tab states
  const [historyData, setHistoryData] = useState<ForecastPoint[]>([]);
  const [forecastData, setForecastData] = useState<ForecastPoint[]>([]);
  const [narrativeReport, setNarrativeReport] = useState('');
  const [forecastLoading, setForecastLoading] = useState(false);

  // Settings Tab states
  const [settings, setSettings] = useState({
    churnAlgorithmMode: 'HEURISTIC',
    churnAiApiKey: '',
    hasApiKey: false,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAllData = async () => {
    setLoading(true);
    if (!hasSession()) return;

    try {
      // 1. Churn Analytics Data
      const churnRes = await apiFetch('/api/analytics/churn', {
        credentials: 'same-origin',
      });
      if (churnRes.ok) {
        const data = await churnRes.json();
        setChurnData(data);
      }

      // 2. Settings
      const settingsRes = await apiFetch('/api/analytics/settings', {
        credentials: 'same-origin',
      });
      if (settingsRes.ok) {
        const data = await settingsRes.json();
        setSettings({
          churnAlgorithmMode: data.churnAlgorithmMode,
          churnAiApiKey: data.churnAiApiKey || '',
          hasApiKey: data.hasApiKey,
        });
      }

      // 3. Forecasting
      await loadForecastData();
    } catch (err) {
      console.error('Error loading analytics data:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadForecastData = async () => {
    setForecastLoading(true);
    if (!hasSession()) return;

    try {
      const forecastRes = await apiFetch('/api/analytics/forecasting', {
        credentials: 'same-origin',
      });
      if (forecastRes.ok) {
        const data = await forecastRes.json();
        setHistoryData(data.history || []);
        setForecastData(data.forecast || []);
        setNarrativeReport(data.narrativeReport || '');
      }
    } catch (err) {
      console.error('Error loading forecast:', err);
    } finally {
      setForecastLoading(false);
    }
  };

  const handleRecalculateChurn = async () => {
    setRecalculating(true);
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/analytics/churn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (res.ok) {
        const result = await res.json();
        alert(`Recalculation complete! Analyzed ${result.count} active customers.`);
        // Reload churn list
        const reloadRes = await apiFetch('/api/analytics/churn', {
          credentials: 'same-origin',
        });
        if (reloadRes.ok) {
          const data = await reloadRes.json();
          setChurnData(data);
        }
        // Also reload forecast in case numbers changed
        loadForecastData();
      } else {
        const error = await res.json();
        alert(`Recalculation failed: ${error.error}`);
      }
    } catch (err) {
      alert(errorMessage(err) || 'System error during recalculation');
    } finally {
      setRecalculating(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    if (!hasSession()) return;

    try {
      const res = await apiFetch('/api/analytics/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          churnAlgorithmMode: settings.churnAlgorithmMode,
          churnAiApiKey: settings.churnAiApiKey,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setSettings({
          churnAlgorithmMode: data.churnAlgorithmMode,
          churnAiApiKey: data.churnAiApiKey || '',
          hasApiKey: data.hasApiKey,
        });
        alert('Analytics settings updated successfully!');
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to update settings');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Error saving settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const getRiskLabel = (score: number) => {
    if (score >= 70) return { label: 'Kritis', class: 'bg-danger', color: '#ef4444' };
    if (score >= 40) return { label: 'Tinggi', class: 'bg-warning', color: '#f59e0b' };
    return { label: 'Rendah', class: 'bg-success', color: '#10b981' };
  };

  const filteredChurn = churnData.filter((item) => {
    // 1. Search Query
    const matchSearch =
      item.customer.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.customer.pppoeUser ?? '').toLowerCase().includes(searchQuery.toLowerCase());

    // 2. Risk filter
    let matchRisk = true;
    if (riskFilter === 'high') matchRisk = item.churnRiskScore >= 70;
    else if (riskFilter === 'medium') matchRisk = item.churnRiskScore >= 40 && item.churnRiskScore < 70;
    else if (riskFilter === 'low') matchRisk = item.churnRiskScore < 40;

    return matchSearch && matchRisk;
  });

  // Prepare data for the charting (combining history and forecast)
  const combinedChartData = [
    ...historyData.map((d) => ({
      name: d.monthStr,
      'Pendapatan Riil (Rp)': d.revenue,
      'Proyeksi Pendapatan (Rp)': null,
      'Pelanggan Riil': d.customers,
      'Proyeksi Pelanggan': null,
    })),
    // Link the last historical item to the forecast for smooth lines
    ...(historyData.length > 0
      ? [
          {
            name: historyData[historyData.length - 1].monthStr,
            'Pendapatan Riil (Rp)': null,
            'Proyeksi Pendapatan (Rp)': historyData[historyData.length - 1].revenue,
            'Pelanggan Riil': null,
            'Proyeksi Pelanggan': historyData[historyData.length - 1].customers,
          },
        ]
      : []),
    ...forecastData.map((d) => ({
      name: d.monthStr,
      'Pendapatan Riil (Rp)': null,
      'Proyeksi Pendapatan (Rp)': d.revenue,
      'Pelanggan Riil': null,
      'Proyeksi Pelanggan': d.customers,
    })),
  ];

  const loadOnMount = useEffectEvent(() => {
    const u = getUser();
    setUser(u);
  });
  useEffect(() => afterEffect(loadOnMount), []);
  const reloadOnUser = useEffectEvent(() => {
    if (!user) return;
    loadAllData();
  });
  useEffect(() => afterEffect(reloadOnUser), [user]);

  if (loading && !user) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="text-xl font-semibold mb-0.5">Memuat modul analitik...</div>
          <div className="text-sm text-muted">Menganalisis data churn & finansial ISP</div>
        </div>
      </div>
    );
  }

  const isAdmin = can(user, Action.MANAGE_SETTINGS);

  return (
    <div className="analytics-page container-fluid" style={{ padding: '24px 0', animation: 'fadeIn 0.3s ease' }}>
      
      {/* Top Title Card */}
      <div className="card mb-6" style={{
        background: 'var(--glass-bg)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(255, 255, 255, 0.05)',
        borderRadius: '12px',
        padding: '16px 20px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '16px'
      }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>🔮 AI-Driven Analytics & Churn Forecast</h3>
          <p className="text-muted text-xs" style={{ margin: '4px 0 0 0' }}>Prediksi pelanggan yang berpotensi berhenti berlangganan & proyeksi pertumbuhan finansial ISP.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button 
            className={`btn ${activeTab === 'churn' ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => setActiveTab('churn')}
          >
            👥 Prediksi Churn Risk
          </button>
          <button 
            className={`btn ${activeTab === 'forecast' ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => { setActiveTab('forecast'); loadForecastData(); }}
          >
            📈 Proyeksi Keuangan & Pelanggan
          </button>
          {isAdmin && (
            <button 
              className={`btn ${activeTab === 'settings' ? 'btn-primary' : 'btn-ghost'}`} 
              onClick={() => setActiveTab('settings')}
            >
              ⚙️ Pengaturan AI
            </button>
          )}
        </div>
      </div>

      {/* CHURN PREDICTION TAB */}
      {activeTab === 'churn' && (
        <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
          
          {/* Controls row */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px',
            marginBottom: '20px'
          }}>
            <div style={{ display: 'flex', gap: '12px', flex: '1 1 320px', maxWidth: '500px' }}>
              <input 
                type="text" 
                placeholder="Cari pelanggan berdasarkan Nama / Username PPPoE..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="form-control"
                style={{ flex: 1 }}
              />
              <select 
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value as typeof riskFilter)}
                className="form-control"
                style={{ width: '150px' }}
              >
                <option value="all">Semua Risiko</option>
                <option value="high">Kritis (&gt;= 70%)</option>
                <option value="medium">Tinggi (40-69%)</option>
                <option value="low">Rendah (&lt; 40%)</option>
              </select>
            </div>
            
            <button 
              className="btn btn-primary"
              onClick={handleRecalculateChurn}
              disabled={recalculating}
            >
              {recalculating ? 'Sedang Menganalisis...' : '🔄 Analisis & Perbarui Data Churn'}
            </button>
          </div>

          {/* Customer Risks Table */}
          {filteredChurn.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px', color: 'var(--text-secondary)' }}>
              <div style={{ fontSize: '48px', marginBottom: '12px' }}>🛡️</div>
              <h4>Tidak ada data pelanggan yang cocok</h4>
              <p className="text-xs">Cobalah memfilter dengan kriteria lain atau jalankan recalculation di atas.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '12px 8px' }}>Pelanggan</th>
                    <th style={{ padding: '12px 8px' }}>User PPPoE / Detail</th>
                    <th style={{ padding: '12px 8px' }}>Tingkat Risiko Churn</th>
                    <th style={{ padding: '12px 8px' }}>Faktor Risiko Utama</th>
                    <th style={{ padding: '12px 8px', textAlign: 'center' }}>Aksi Proaktif</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredChurn.map(item => {
                    const risk = getRiskLabel(item.churnRiskScore);
                    const factors: string[] = JSON.parse(item.riskFactors || '[]');

                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                        <td style={{ padding: '12px 8px' }}>
                          <div style={{ fontWeight: '600' }}>{item.customer.name}</div>
                          <div className="text-muted text-xs">{item.customer.phone || 'No phone'}</div>
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <code className="text-xs" style={{ color: '#38bdf8' }}>{item.customer.pppoeUser ?? '-'}</code>
                          <div className="text-muted text-xs" style={{ textTransform: 'capitalize' }}>Status: {item.customer.status}</div>
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{
                              width: '40px',
                              height: '40px',
                              borderRadius: '50%',
                              backgroundColor: `${risk.color}15`,
                              border: `1px solid ${risk.color}`,
                              color: risk.color,
                              fontWeight: 'bold',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '13px'
                            }}>
                              {item.churnRiskScore}%
                            </div>
                            <span className={`badge ${risk.class}`} style={{ fontSize: '11px' }}>
                              {risk.label}
                            </span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 8px', maxWidth: '300px' }}>
                          {factors.length === 0 ? (
                            <span className="text-success text-xs">✅ Koneksi & Pembayaran Stabil</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              {factors.map((f, idx) => (
                                <span key={idx} className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                  ⚠️ {f}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                          {item.customer.phone ? (
                            <a 
                              href={`https://wa.me/${waNumber(item.customer.phone)}?text=Halo%20kak%20${encodeURIComponent(item.customer.name)},%20kami%20dari%20tim%20ISP%20ingin%20menanyakan%20apakah%20layanan%20internet%20kakak%20berjalan%20lancar?`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-outline btn-xs"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                              💬 Hubungi WhatsApp
                            </a>
                          ) : (
                            <span className="text-muted text-xs">No WhatsApp contact</span>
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
      )}

      {/* FINANCIAL FORECASTING TAB */}
      {activeTab === 'forecast' && (
        <div style={{ animation: 'fadeIn 0.3s ease' }}>
          {forecastLoading ? (
            <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
              <div className="text-lg font-semibold mb-0.5">Menghitung Proyeksi Keuangan...</div>
              <p className="text-muted text-xs">Mengevaluasi tren pertumbuhan dan memproses model regresi matematika.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              
              {/* Graphic Charts Grid */}
              <div className="grid grid-cols-1 max-md:grid-cols-1 md:grid-cols-2 gap-6" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px' }}>
                
                {/* Revenue forecast chart */}
                <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
                  <h4 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 'bold' }}>💸 Proyeksi Pendapatan Bulanan (12 Bulan ke Depan)</h4>
                  <div style={{ width: '100%', height: '300px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={combinedChartData} margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                        <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => `Rp ${v.toLocaleString('id-ID')}`} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)' }}
                          formatter={(value) => value != null ? `Rp ${Number(value).toLocaleString('id-ID')}` : 'N/A'}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line type="monotone" dataKey="Pendapatan Riil (Rp)" stroke="#3b82f6" strokeWidth={3} activeDot={{ r: 8 }} connectNulls />
                        <Line type="monotone" dataKey="Proyeksi Pendapatan (Rp)" stroke="#10b981" strokeWidth={2} strokeDasharray="5 5" connectNulls />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Subscriber growth forecast chart */}
                <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
                  <h4 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 'bold' }}>👥 Proyeksi Basis Pelanggan Aktif</h4>
                  <div style={{ width: '100%', height: '300px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={combinedChartData} margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                        <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                        <YAxis stroke="#64748b" fontSize={11} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line type="monotone" dataKey="Pelanggan Riil" stroke="#f59e0b" strokeWidth={3} activeDot={{ r: 8 }} connectNulls />
                        <Line type="monotone" dataKey="Proyeksi Pelanggan" stroke="#8b5cf6" strokeWidth={2} strokeDasharray="5 5" connectNulls />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

              </div>

              {/* AI Narrative Commentary Card */}
              <div className="card" style={{
                background: 'var(--bg-card)',
                borderRadius: '12px',
                padding: '24px',
                border: '1px solid rgba(255, 255, 255, 0.05)',
                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                  <div style={{ fontSize: '24px' }}>✨</div>
                  <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', color: '#38bdf8' }}>
                    {settings.churnAlgorithmMode === 'AI' ? 'AI Executive Growth Report (Gemini/GPT Powered)' : 'Mathematical Trend Analysis Report'}
                  </h4>
                </div>
                <div className="text-sm" style={{ color: 'var(--text-secondary)', lineHeight: '1.7', whiteSpace: 'pre-line' }}>
                  {narrativeReport || 'Belum ada data laporan yang diproses. Silakan jalankan re-analisis data churn terlebih dahulu.'}
                </div>
              </div>

              {/* Numerical projections list table */}
              <div className="card" style={{ background: 'var(--bg-card)', borderRadius: '12px', padding: '20px' }}>
                <h4 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 'bold' }}>📋 Tabel Rincian Angka Proyeksi Bulanan</h4>
                <div className="table-responsive">
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '8px' }}>Bulan Proyeksi</th>
                        <th style={{ padding: '8px', textAlign: 'right' }}>Perkiraan Pendapatan</th>
                        <th style={{ padding: '8px', textAlign: 'right' }}>Perkiraan Jumlah Pelanggan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecastData.map((d, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid var(--border-color)' }}>
                          <td style={{ padding: '8px' }}>
                            <strong>{d.monthStr}</strong> <span className="text-muted text-xs">(Bulan ke-{idx + 1})</span>
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#10b981', fontWeight: '500' }}>
                            Rp {d.revenue.toLocaleString('id-ID')}
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#a78bfa', fontWeight: '500' }}>
                            {d.customers} Pelanggan
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          )}
        </div>
      )}

      {/* SETTINGS CONFIGURATION TAB */}
      {activeTab === 'settings' && (
        <div className="card" style={{ maxWidth: '600px', margin: '0 auto', background: 'var(--bg-card)', padding: '24px', borderRadius: '12px' }}>
          <h4 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 'bold' }}>⚙️ Pengaturan Mesin Prediksi Churn & Forecasting</h4>
          <form onSubmit={handleSaveSettings}>
            
            <div className="form-group mb-5">
              <label className="label text-sm mb-1 block" style={{ fontWeight: '500' }}>Metode/Algoritma Analitik</label>
              <select 
                value={settings.churnAlgorithmMode}
                onChange={(e) => setSettings({ ...settings, churnAlgorithmMode: e.target.value })}
                className="form-control"
                style={{ width: '100%' }}
              >
                <option value="HEURISTIC">Heuristik Otomatis (Gratis & Cepat menggunakan kalkulator internal)</option>
                <option value="AI">AI Pihak Ketiga (Premium dengan Gemini / OpenAI GPT API)</option>
              </select>
              <small className="text-muted text-xs block mt-1">
                Pilihan Heuristik menggunakan aturan tertulis berbasis sinyal OLT, durasi disconnect HTB, riwayat komplain gangguan, dan telat bayar. Opsi AI mengirimkan parameter tersebut ke LLM untuk evaluasi yang lebih dinamis.
              </small>
            </div>

            {settings.churnAlgorithmMode === 'AI' && (
              <div className="form-group mb-6" style={{ animation: 'slideDown 0.2s ease-out' }}>
                <label className="label text-sm mb-1 block" style={{ fontWeight: '500' }}>API Key (Gemini API Key atau OpenAI API Key)</label>
                <input 
                  type="password"
                  placeholder={settings.hasApiKey ? '••••••••••••••••••••••••' : 'Masukkan API Key OpenAI (dimulai dengan sk-) atau Gemini API Key'}
                  value={settings.churnAiApiKey}
                  onChange={(e) => setSettings({ ...settings, churnAiApiKey: e.target.value })}
                  className="form-control"
                  style={{ width: '100%' }}
                />
                <small className="text-muted text-xs block mt-1">
                  API Key disimpan secara aman per-Tenant. API Key OpenAI dimulai dengan <code>sk-</code>. Kunci lain akan otomatis diidentifikasi sebagai Gemini API Key.
                </small>
              </div>
            )}

            <button 
              type="submit" 
              className="btn btn-primary" 
              style={{ width: '100%' }}
              disabled={savingSettings}
            >
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan Analitik'}
            </button>
          </form>
        </div>
      )}

    </div>
  );
}
