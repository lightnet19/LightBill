'use client';

import '../utilities.css';
import { useEffect, useState, useCallback, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface RadiusSession {
  id: string;
  sessionId: string;
  framedIp: string | null;
  macAddress: string | null;
  startTime: string;
  bytesIn: string;
  bytesOut: string;
  status: string;
  isFupEnforced: boolean;
  customer: {
    id: string;
    name: string;
    pppoeUser: string;
    package: {
      id: string;
      name: string;
      speed: string;
      fupLimit: number | null;
      fupRateLimit: string | null;
    } | null;
  };
  router: {
    id: string;
    name: string;
  };
}

function formatBytes(bytes: number | string | bigint): string {
  const b = typeof bytes === 'string' ? parseFloat(bytes) : Number(bytes);
  if (isNaN(b) || b <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(b) / Math.log(k));
  return parseFloat((b / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function calculateUptime(startTimeStr: string): string {
  const start = new Date(startTimeStr);
  const now = new Date();
  const diffMs = now.getTime() - start.getTime();
  if (diffMs <= 0) return '0s';

  const diffSecs = Math.floor(diffMs / 1000);
  const hours = Math.floor(diffSecs / 3600);
  const mins = Math.floor((diffSecs % 3600) / 60);
  const secs = diffSecs % 60;

  if (hours > 0) {
    return `${hours}j ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

export default function RadiusSessionsMonitorPage() {
  const [sessions, setSessions] = useState<RadiusSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [, setUptimeTicks] = useState(0); // to force uptime recalculations every second

  const autoRefreshRef = useRef(autoRefresh);

  useEffect(() => {
    autoRefreshRef.current = autoRefresh;
  }, [autoRefresh]);

  const loadSessions = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      const res = await apiFetch('/api/radius/sessions');
      const data = await res.json();
      if (data.success) {
        setSessions(data.sessions || []);
        setErrorMsg(null);
      } else {
        setErrorMsg(data.error || 'Gagal memuat sesi RADIUS.');
      }
    } catch (err) {
      setErrorMsg(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Uptime tick interval
  useEffect(() => {
    const timer = setInterval(() => {
      setUptimeTicks(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-refresh interval
  useEffect(() => {
    const timer = setInterval(() => {
      if (autoRefreshRef.current) {
        loadSessions(true);
      }
    }, 10_000);
    return () => clearInterval(timer);
  }, [loadSessions]);

  const handleAction = async (sessionId: string, action: 'kick' | 'enforce-fup' | 'reset-fup', username: string) => {
    let confirmMsg = '';
    if (action === 'kick') {
      confirmMsg = `Putuskan paksa koneksi RADIUS pelanggan "${username}"?`;
    } else if (action === 'enforce-fup') {
      confirmMsg = `Paksa limitasi FUP kecepatan lambat untuk "${username}" sekarang?`;
    } else {
      confirmMsg = `Kembalikan kecepatan "${username}" ke profil normal?`;
    }

    if (!confirm(confirmMsg)) return;

    setActioningId(`${sessionId}-${action}`);
    try {
      const res = await apiFetch('/api/radius/sessions', {
        method: 'POST',
        body: JSON.stringify({ sessionId, action }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Aksi berhasil dieksekusi.');
        loadSessions(true);
      } else {
        alert(data.error || 'Gagal mengeksekusi aksi.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setActioningId(null);
    }
  };

  const filtered = sessions.filter(s => {
    const term = search.toLowerCase();
    const customerName = s.customer?.name || '';
    const username = s.customer?.pppoeUser || '';
    const ip = s.framedIp || '';
    const mac = s.macAddress || '';
    const nasName = s.router?.name || '';

    return (
      customerName.toLowerCase().includes(term) ||
      username.toLowerCase().includes(term) ||
      ip.toLowerCase().includes(term) ||
      mac.toLowerCase().includes(term) ||
      nasName.toLowerCase().includes(term)
    );
  });

  // Summary Metrics
  const totalSessions = sessions.length;
  const fupEnforcedCount = sessions.filter(s => s.isFupEnforced).length;
  const totalBytes = sessions.reduce((acc, s) => acc + BigInt(s.bytesIn) + BigInt(s.bytesOut), BigInt(0));
  const uniqueRouters = Array.from(new Set(sessions.map(s => s.router?.id))).length;

  const reloadOnLoadSessions = useEffectEvent(() => {
    loadSessions();
  });
  useEffect(() => afterEffect(reloadOnLoadSessions), [loadSessions]);

  return (
    <div className="tw">
      <div className="animate-in flex flex-col gap-6 w-full p-1">
        {/* Header and Controls */}
        <div className="flex justify-between items-center flex-wrap gap-4 bg-card border border-border p-5 rounded-xl shadow-sm">
          <div>
            <h2 className="text-xl font-extrabold text-foreground tracking-tight m-0">RADIUS Live Session Monitor</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Pantau sesi RADIUS aktif, penggunaan kuota real-time, dan kelola limitasi FUP (Fair Usage Policy) secara terpusat.
            </p>
          </div>

          <div className="flex gap-3 items-center flex-wrap">
            <div className="flex gap-2 items-center">
              <span className="text-xs font-semibold text-muted-foreground">Auto Refresh (10s):</span>
              <input
                type="checkbox"
                id="autoRefresh"
                className="rounded border-border text-primary focus:ring-primary w-4 h-4 cursor-pointer"
                checked={autoRefresh}
                onChange={e => setAutoRefresh(e.target.checked)}
              />
            </div>

            <button
              className="btn btn-secondary btn-sm"
              onClick={() => loadSessions()}
              disabled={loading}
            >
              {loading ? '🔄 Menyegarkan...' : '🔄 Segarkan'}
            </button>
          </div>
        </div>

        {/* Metrics Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Metric 1 */}
          <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
            <div className="w-12 h-12 rounded-lg bg-indigo-500/10 text-indigo-500 flex items-center justify-center text-xl font-bold">
              📡
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-semibold">Sesi Aktif Terhubung</div>
              <div className="text-2xl font-extrabold text-foreground mt-0.5">
                {loading && sessions.length === 0 ? '...' : totalSessions}
              </div>
            </div>
          </div>

          {/* Metric 2 */}
          <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
            <div className="w-12 h-12 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-xl font-bold">
              📊
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-semibold">Total Trafik Sesi Aktif</div>
              <div className="text-xl font-extrabold text-foreground mt-0.5">
                {formatBytes(totalBytes)}
              </div>
            </div>
          </div>

          {/* Metric 3 */}
          <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
            <div className="w-12 h-12 rounded-lg bg-rose-500/10 text-rose-500 flex items-center justify-center text-xl font-bold">
              🚨
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-semibold">Sesi Terkena FUP</div>
              <div className="text-2xl font-extrabold text-foreground mt-0.5">
                {loading && sessions.length === 0 ? '...' : fupEnforcedCount}
              </div>
            </div>
          </div>

          {/* Metric 4 */}
          <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
            <div className="w-12 h-12 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center text-xl font-bold">
              🛡️
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-semibold">NAS Terhubung</div>
              <div className="text-2xl font-extrabold text-foreground mt-0.5">
                {loading && sessions.length === 0 ? '...' : uniqueRouters}
              </div>
            </div>
          </div>
        </div>

        {/* Main Table Section */}
        <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-border flex justify-between items-center flex-wrap gap-4 bg-muted/20">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm text-foreground">Daftar Sesi RADIUS Aktif</span>
              <span className="bg-primary/10 text-primary text-[10px] font-bold px-2 py-0.5 rounded-full">
                {filtered.length} Sesi Terfilter
              </span>
            </div>

            <div>
              <input
                className="bg-background text-foreground border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-primary focus:outline-none w-64 transition"
                placeholder="Cari User, NAS, IP, atau MAC..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
          </div>

          {errorMsg && (
            <div className="m-4 p-3 bg-destructive/10 text-destructive border border-destructive/20 rounded-lg text-xs font-semibold flex items-center gap-2">
              ⚠️ {errorMsg}
            </div>
          )}

          {loading && sessions.length === 0 ? (
            <div className="text-center text-muted-foreground text-xs py-16">
              🔄 Memuat data sesi RADIUS dari server database...
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center text-muted-foreground text-xs py-16">
              {sessions.length === 0
                ? '🔌 Belum ada sesi RADIUS aktif yang terdaftar saat ini.'
                : '🔍 Tidak ada sesi aktif yang cocok dengan pencarian Anda.'}
            </div>
          ) : (
            <div className="overflow-x-auto w-full">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                    <th className="px-5 py-3.5">Pelanggan / NAS</th>
                    <th className="px-5 py-3.5">IP & MAC Address</th>
                    <th className="px-5 py-3.5">Total Penggunaan</th>
                    <th className="px-5 py-3.5">Uptime Sesi</th>
                    <th className="px-5 py-3.5">Limitasi Paket</th>
                    <th className="px-5 py-3.5">Status FUP</th>
                    <th className="px-5 py-3.5 text-right">Aksi Kontrol</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filtered.map(s => {
                    const bytesInVal = BigInt(s.bytesIn);
                    const bytesOutVal = BigInt(s.bytesOut);

                    const customerName = s.customer?.name || 'Voucher / Unknown';
                    const username = s.customer?.pppoeUser || 'Hotspot';
                    const nasName = s.router?.name || 'Unknown NAS';
                    const ip = s.framedIp || '-';
                    const mac = s.macAddress || '-';
                    
                    const speedLimit = s.customer?.package?.speed || '-';
                    const fupLimit = s.customer?.package?.fupLimit;
                    const fupRateLimit = s.customer?.package?.fupRateLimit;

                    return (
                      <tr key={s.id} className="hover:bg-muted/10 transition-colors">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2">
                            <span className="text-base">👤</span>
                            <div>
                              <strong className="text-foreground text-sm font-bold">{customerName}</strong>
                              <div className="text-[10px] text-muted-foreground font-medium flex items-center gap-1">
                                <span>User: {username}</span>
                                <span className="text-border">|</span>
                                <span>NAS: {nasName}</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 px-1.5 py-0.5 rounded text-[10px] font-semibold w-max">
                              💻 {ip}
                            </span>
                            <span className="font-mono text-[10px] text-muted-foreground mt-0.5">
                              ⚙️ {mac}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4 font-semibold text-foreground">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-xs">⬇️ {formatBytes(bytesInVal)}</span>
                            <span className="text-[10px] text-muted-foreground">⬆️ {formatBytes(bytesOutVal)}</span>
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <span className="font-medium text-foreground text-xs bg-muted px-2 py-0.5 rounded-full border border-border">
                            {calculateUptime(s.startTime)}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-bold text-foreground">{speedLimit}</span>
                            {fupLimit && (
                              <span className="text-[10px] text-muted-foreground">
                                Limit: {fupLimit} GB (FUP: {fupRateLimit || 'Off'})
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          {s.isFupEnforced ? (
                            <span className="bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/20 text-[10px] font-extrabold px-2 py-0.5 rounded-full animate-pulse">
                              🚨 FUP Enforced
                            </span>
                          ) : (
                            <span className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/20 text-[10px] font-bold px-2 py-0.5 rounded-full">
                              🟢 Normal
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex gap-2 justify-end">
                            {s.isFupEnforced ? (
                              <button
                                className="bg-transparent text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded text-[10px] font-bold transition disabled:opacity-50"
                                onClick={() => handleAction(s.sessionId, 'reset-fup', username)}
                                disabled={actioningId !== null}
                              >
                                {actioningId === `${s.sessionId}-reset-fup` ? 'Resetting...' : '🔓 Reset FUP'}
                              </button>
                            ) : (
                              fupRateLimit && (
                                <button
                                  className="bg-transparent text-amber-600 dark:text-amber-300 hover:bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded text-[10px] font-bold transition disabled:opacity-50"
                                  onClick={() => handleAction(s.sessionId, 'enforce-fup', username)}
                                  disabled={actioningId !== null}
                                >
                                  {actioningId === `${s.sessionId}-enforce-fup` ? 'Enforcing...' : '🚨 Force FUP'}
                                </button>
                              )
                            )}

                            <button
                              className="bg-transparent text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 rounded text-[10px] font-bold transition disabled:opacity-50"
                              onClick={() => handleAction(s.sessionId, 'kick', username)}
                              disabled={actioningId !== null}
                            >
                              {actioningId === `${s.sessionId}-kick` ? 'Kicking...' : '🚪 Kick Session'}
                            </button>
                          </div>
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
    </div>
  );
}
