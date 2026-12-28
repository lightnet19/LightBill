'use client';

import './utilities.css';
import { useEffect, useState, useCallback, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';
import { BandwidthChart, BandwidthDataPoint, formatBps } from '@/components/BandwidthChart';
import { errorMessage } from '@/lib/errors';

interface RouterNode {
  id: string;
  name: string;
  isOnline: boolean;
  version: string;
}

interface ActiveConnection {
  id: string;
  name: string;
  service: string;
  'caller-id'?: string;
  address: string;
  uptime: string;
  rxBps?: number; // live download speed
  txBps?: number; // live upload speed
}

export default function ConnectionMonitorPage() {
  const [routers, setRouters] = useState<RouterNode[]>([]);
  const [selectedRouterId, setSelectedRouterId] = useState<string>('');
  const [activeConnections, setActiveConnections] = useState<ActiveConnection[]>([]);
  const [loading, setLoading] = useState(false);
  const [routersLoading, setRoutersLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [actioningUser, setActioningUser] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New monitoring state
  const [trafficData, setTrafficData] = useState<BandwidthDataPoint[]>([]);
  const [selectedInterface, setSelectedInterface] = useState<string>('ether1');
  const [wanRx, setWanRx] = useState<number>(0);
  const [wanTx, setWanTx] = useState<number>(0);

  // Refs for polling to prevent race conditions or duplicate intervals
  const autoRefreshRef = useRef(autoRefresh);
  const selectedRouterIdRef = useRef(selectedRouterId);
  const selectedInterfaceRef = useRef(selectedInterface);

  useEffect(() => {
    autoRefreshRef.current = autoRefresh;
  }, [autoRefresh]);

  useEffect(() => {
    selectedInterfaceRef.current = selectedInterface;
  }, [selectedInterface]);

  // Load available routers
  const loadRouters = useCallback(async () => {
    try {
      const res = await apiFetch('/api/routers');
      if (res.ok) {
        const data = await res.json();
        setRouters(data);
        const onlineRouter = data.find((r: RouterNode) => r.isOnline);
        if (onlineRouter) {
          setSelectedRouterId(onlineRouter.id);
        } else if (data.length > 0) {
          setSelectedRouterId(data[0].id);
        }
      }
    } catch (err) {
      console.error('Gagal mengambil data router:', err);
    } finally {
      setRoutersLoading(false);
    }
  }, []);

  // Fetch interface WAN speed
  const fetchInterfaceTraffic = useCallback(async (routerId: string, iface: string) => {
    try {
      const res = await apiFetch(`/api/routers/${routerId}/traffic?interface=${encodeURIComponent(iface)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && routerId === selectedRouterIdRef.current && iface === selectedInterfaceRef.current) {
          const rx = data.rx || 0;
          const tx = data.tx || 0;
          setWanRx(rx);
          setWanTx(tx);

          setTrafficData(prev => {
            const next = [...prev];
            const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            next.push({ time: timeStr, rx, tx });
            if (next.length > 60) next.shift(); // Keep last 10 minutes (60 points * 10s)
            return next;
          });
        }
      }
    } catch (err) {
      console.error('Gagal mengambil trafik WAN:', err);
    }
  }, []);

  // Load active connections with live bandwidth
  const loadActiveConnections = useCallback(async (routerId: string) => {
    if (!routerId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      // Use the new pppoe-traffic endpoint which returns connections with rxBps/txBps
      const res = await apiFetch(`/api/routers/${routerId}/pppoe-traffic`);
      const data = await res.json();
      if (routerId !== selectedRouterIdRef.current) return; // router changed meanwhile
      if (data.success) {
        setActiveConnections(data.activeConnections || []);
      } else {
        setErrorMsg(data.error || 'Gagal memuat koneksi aktif dari router.');
        setActiveConnections([]);
      }
    } catch (err) {
      if (routerId !== selectedRouterIdRef.current) return;
      setErrorMsg(errorMessage(err) || 'Terjadi kesalahan koneksi jaringan.');
      setActiveConnections([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Unified poll function
  const pollData = useCallback(async () => {
    const rId = selectedRouterIdRef.current;
    if (!rId) return;

    // Run in parallel to avoid blocking
    await Promise.allSettled([
      loadActiveConnections(rId),
      fetchInterfaceTraffic(rId, selectedInterfaceRef.current)
    ]);
  }, [loadActiveConnections, fetchInterfaceTraffic]);

  // Handle router change
  useEffect(() => {
    // Set before polling: pollData reads the router from this ref.
    selectedRouterIdRef.current = selectedRouterId;
    if (selectedRouterId) {
      pollData();
    }
  }, [selectedRouterId, pollData]);

  // Set up 10-second polling interval
  useEffect(() => {
    const timer = setInterval(() => {
      if (autoRefreshRef.current && selectedRouterIdRef.current) {
        pollData();
      }
    }, 10_000);

    return () => clearInterval(timer);
  }, [pollData]);

  // Disconnect/Kick a user
  const handleKick = async (username: string) => {
    if (!selectedRouterId) return;
    if (!confirm(`Putuskan koneksi PPPoE aktif untuk "${username}"?\nPelanggan akan mengalami disconnect sesaat lalu modem/router mereka akan terhubung kembali secara otomatis.`)) return;

    setActioningUser(username);
    try {
      const res = await apiFetch(`/api/routers/${selectedRouterId}/active`, {
        method: 'DELETE',
        body: JSON.stringify({ name: username }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Koneksi berhasil diputus.');
        pollData();
      } else {
        alert(data.error || 'Gagal memutus koneksi aktif.');
      }
    } catch (err) {
      alert(errorMessage(err) || 'Terjadi kesalahan jaringan.');
    } finally {
      setActioningUser(null);
    }
  };

  // Filter connections
  const filtered = activeConnections.filter(c => {
    const term = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(term) ||
      c.address.toLowerCase().includes(term) ||
      (c['caller-id'] && c['caller-id'].toLowerCase().includes(term))
    );
  });

  const selectedRouter = routers.find(r => r.id === selectedRouterId);

  // Compute stats
  const totalClientsActive = filtered.length;
  
  // Summing up PPPoE clients usage
  const totalDownloadActive = activeConnections.reduce((sum, c) => sum + (c.rxBps || 0), 0);
  const totalUploadActive = activeConnections.reduce((sum, c) => sum + (c.txBps || 0), 0);

  // Finding the top bandwidth consumer among active clients
  const topUser = [...activeConnections]
    .sort((a, b) => ((b.rxBps || 0) + (b.txBps || 0)) - ((a.rxBps || 0) + (a.txBps || 0)))[0];

  const reloadOnSelectedRouterId = useEffectEvent(() => {
    // Nothing of the previous router may stay on screen (or be disconnected)
    setActiveConnections([]);
    setTrafficData([]);
    setWanRx(0);
    setWanTx(0);
  });
  useEffect(() => afterEffect(reloadOnSelectedRouterId), [selectedRouterId]);
  const reloadOnLoadRouters = useEffectEvent(() => {
    loadRouters();
  });
  useEffect(() => afterEffect(reloadOnLoadRouters), [loadRouters]);

  return (
    <div className="tw">
      <div className="animate-in flex flex-col gap-6 w-full p-1">
        
        {/* Header and Router Selection toolbar */}
        <div className="flex justify-between items-center flex-wrap gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
          <div>
            <h2 className="text-xl font-extrabold text-foreground tracking-tight m-0">PPPoE Active Connection Monitor</h2>
            <p className="text-xs text-muted-foreground mt-1">Pantau sesi pelanggan PPPoE yang sedang aktif dan grafik bandwidth secara real-time pada router MikroTik.</p>
          </div>
          
          <div className="flex gap-3 items-center flex-wrap">
            {routersLoading ? (
              <span className="text-xs text-muted-foreground">Memuat daftar router...</span>
            ) : routers.length === 0 ? (
              <span className="text-xs text-destructive font-medium">Belum ada router terdaftar</span>
            ) : (
              <div className="flex gap-2 items-center">
                <span className="text-xs font-medium text-muted-foreground">Pilih Router:</span>
                <select
                  className="bg-background text-foreground border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-primary focus:outline-none font-semibold transition"
                  value={selectedRouterId}
                  onChange={e => setSelectedRouterId(e.target.value)}
                >
                  {routers.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.isOnline ? '🟢 Online' : '🔴 Offline'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex gap-2 items-center">
              <span className="text-xs font-medium text-muted-foreground">Interface WAN:</span>
              <select
                className="bg-background text-foreground border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-primary focus:outline-none font-semibold transition"
                value={selectedInterface}
                onChange={e => setSelectedInterface(e.target.value)}
              >
                <option value="ether1">ether1</option>
                <option value="ether2">ether2</option>
                <option value="ether3">ether3</option>
                <option value="wlan1">wlan1</option>
                <option value="bridge">bridge</option>
              </select>
            </div>

            <button
              className="btn btn-secondary btn-sm"
              onClick={pollData}
              disabled={loading || !selectedRouterId}
              title="Muat Ulang Data Sekarang"
            >
              {loading ? '🔄 memproses...' : '🔄 Segarkan'}
            </button>
          </div>
        </div>

        {routers.length > 0 && selectedRouter && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            
            <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
              <div className="w-12 h-12 rounded-lg bg-indigo-500/10 text-indigo-500 flex items-center justify-center text-xl font-bold">
                📡
              </div>
              <div>
                <div className="text-xs text-muted-foreground font-medium">Sesi PPPoE Aktif</div>
                <div className="text-2xl font-extrabold text-foreground mt-0.5">
                  {loading && activeConnections.length === 0 ? '...' : totalClientsActive}
                </div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
              <div className="w-12 h-12 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-xl font-bold">
                ⬇️
              </div>
              <div>
                <div className="text-xs text-muted-foreground font-medium">Live Download WAN</div>
                <div className="text-xl font-extrabold text-foreground mt-0.5">
                  {formatBps(wanRx)}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">Total Klien: {formatBps(totalDownloadActive)}</div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
              <div className="w-12 h-12 rounded-lg bg-orange-500/10 text-orange-500 flex items-center justify-center text-xl font-bold">
                ⬆️
              </div>
              <div>
                <div className="text-xs text-muted-foreground font-medium">Live Upload WAN</div>
                <div className="text-xl font-extrabold text-foreground mt-0.5">
                  {formatBps(wanTx)}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">Total Klien: {formatBps(totalUploadActive)}</div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-5 flex items-center gap-4 shadow-sm hover:shadow-md transition">
              <div className="w-12 h-12 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center text-xl font-bold">
                ⏱️
              </div>
              <div>
                <div className="text-xs text-muted-foreground font-medium">Auto Refresh (10s)</div>
                <div className="flex items-center gap-2 mt-1.5">
                  <input
                    type="checkbox"
                    id="autoRefresh"
                    className="rounded border-border text-primary focus:ring-primary w-4 h-4 cursor-pointer"
                    checked={autoRefresh}
                    onChange={e => setAutoRefresh(e.target.checked)}
                  />
                  <label htmlFor="autoRefresh" className="text-xs font-semibold text-muted-foreground cursor-pointer">
                    {autoRefresh ? 'Aktif' : 'Nonaktif'}
                  </label>
                </div>
              </div>
            </div>

          </div>
        )}

        {/* Real-time Bandwidth Graph */}
        {selectedRouterId && (
          <div className="w-full">
            <BandwidthChart data={trafficData} />
          </div>
        )}

        {/* Main Table and Filter */}
        <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-border flex justify-between items-center flex-wrap gap-4 bg-muted/20">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-foreground">Daftar Sesi Aktif</span>
              <span className="bg-primary/10 text-primary text-[10px] font-semibold px-2 py-0.5 rounded-full">
                {filtered.length} Sesi Terfilter
              </span>
              {topUser && ((topUser.rxBps || 0) > 1000000) && (
                <span className="bg-amber-500/10 text-amber-600 dark:text-amber-300 text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-0.5">
                  🔥 Top User: <strong className="font-extrabold">{topUser.name}</strong> ({formatBps((topUser.rxBps || 0) + (topUser.txBps || 0))})
                </span>
              )}
            </div>

            <div>
              <input
                className="bg-background text-foreground border border-border rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-primary focus:outline-none w-64 transition"
                placeholder="Cari User, IP, atau Caller ID..."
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

          {loading && activeConnections.length === 0 ? (
            <div className="text-center text-muted-foreground text-xs py-16">
              🔄 Menghubungi router dan mengambil data koneksi aktif...
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center text-muted-foreground text-xs py-16">
              {activeConnections.length === 0 ? '🔌 Tidak ada koneksi PPPoE aktif pada router saat ini.' : '🔍 Tidak ada sesi aktif yang cocok dengan kriteria pencarian.'}
            </div>
          ) : (
            <div className="overflow-x-auto w-full">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                    <th className="px-5 py-3">Username PPPoE</th>
                    <th className="px-5 py-3">Alamat IP</th>
                    <th className="px-5 py-3">Caller ID / MAC</th>
                    <th className="px-5 py-3">Live Download (Rx)</th>
                    <th className="px-5 py-3">Live Upload (Tx)</th>
                    <th className="px-5 py-3">Uptime</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filtered.map(c => {
                    const rx = c.rxBps || 0;
                    const tx = c.txBps || 0;
                    const total = rx + tx;
                    
                    // Color highlights based on client bandwidth usage
                    let speedBadgeColor = "text-muted-foreground bg-muted/40";
                    if (total > 5_000_000) { // > 5 Mbps (High usage)
                      speedBadgeColor = "text-rose-600 dark:text-rose-300 bg-rose-500/10 font-bold border border-rose-500/20 animate-pulse";
                    } else if (total > 2_000_000) { // > 2 Mbps (Medium usage)
                      speedBadgeColor = "text-amber-600 dark:text-amber-300 bg-amber-500/10 font-bold border border-amber-500/20";
                    } else if (total > 100_000) {
                      speedBadgeColor = "text-blue-600 dark:text-blue-300 bg-blue-500/10 font-semibold";
                    }

                    return (
                      <tr key={c.id} className="hover:bg-muted/10 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm">👤</span>
                            <div>
                              <strong className="text-foreground text-sm font-bold">{c.name}</strong>
                              <div className="text-[10px] text-muted-foreground uppercase">{c.service}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="whitespace-nowrap font-mono bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 px-2 py-0.5 rounded text-[11px] font-semibold">
                            💻 {c.address}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-muted-foreground">
                          {c['caller-id'] || '-'}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2 py-0.5 rounded text-[11px] ${speedBadgeColor}`}>
                            ⬇️ {formatBps(rx)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="font-medium text-muted-foreground text-[11px]">
                            ⬆️ {formatBps(tx)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span className="font-medium text-foreground">{c.uptime}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleKick(c.name)}
                            disabled={actioningUser === c.name}
                          >
                            {actioningUser === c.name ? 'Memutus...' : '🚪 Kick User'}
                          </button>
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
