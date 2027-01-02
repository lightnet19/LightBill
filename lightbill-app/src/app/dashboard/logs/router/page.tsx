'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { TerminalSquare, RefreshCw, Server, AlertCircle, Play, Pause, Download } from 'lucide-react';
import Link from 'next/link';
import { errorMessage } from '@/lib/errors';

interface RouterInfo {
  id: string;
  name: string;
  host: string;
}

interface SyslogEntry {
  id: string;
  time: string;
  topics: string;
  message: string;
}

export default function RouterSyslogPage() {
  const { t } = useLanguage();
  const [routers, setRouters] = useState<RouterInfo[]>([]);
  const [selectedRouter, setSelectedRouter] = useState<string>('');
  const [logs, setLogs] = useState<SyslogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  
  const logsBoxRef = useRef<HTMLDivElement>(null);

  // Fetch routers on mount
  useEffect(() => {
    const fetchRouters = async () => {
      try {
        const res = await fetch('/api/routers');
        if (!res.ok) throw new Error('Gagal mengambil data router');
        const data = await res.json();
        // GET /api/routers returns an array.
        const list = Array.isArray(data) ? data : (data.routers ?? []);
        setRouters(list);
        if (list.length > 0) {
          setSelectedRouter(list[0].id);
        }
      } catch (err) {
        setError(errorMessage(err));
      }
    };
    fetchRouters();
  }, []);

  const logsOf = useRef(''); // the router whose log is on screen
  const fetchSyslog = async (routerId: string) => {
    if (isPaused) return;
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/routers/${routerId}/syslog?limit=200`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal mengambil syslog dari router');
      }
      const data = await res.json();
      if (logsOf.current !== routerId) return; // another router was selected meanwhile
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      
      // Auto scroll to bottom
      // Scroll the log box only: scrollIntoView would also move the page.
      const box = logsBoxRef.current;
      if (box) requestAnimationFrame(() => box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }));
    } catch (err) {
      console.error(err);
      if (logsOf.current === routerId) setError(errorMessage(err));
    } finally {
      if (logsOf.current === routerId) setLoading(false);
    }
  };

  const getTopicColor = (topic: string) => {
    if (topic.includes('error') || topic.includes('critical')) return 'text-red-400';
    if (topic.includes('warning')) return 'text-yellow-400';
    if (topic.includes('account') || topic.includes('pppoe') || topic.includes('hotspot')) return 'text-blue-400';
    return 'text-green-400';
  };

  const handleExport = () => {
    const content = logs.map(l => `[${l.time}] ${l.topics}: ${l.message}`).join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `syslog-${selectedRouter}-${new Date().toISOString().slice(0,10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reloadOnSelectedRouterIsPaused = useEffectEvent(() => {
    if (!selectedRouter) return;
    if (logsOf.current !== selectedRouter) {
      logsOf.current = selectedRouter;
      setLogs([]);
      setError(null);
      setLoading(false);
    }

    // Initial fetch
    fetchSyslog(selectedRouter);

    // Polling interval
    const intervalId = setInterval(() => {
      fetchSyslog(selectedRouter);
    }, 10000); // 10 seconds

    return () => clearInterval(intervalId);
  });
  useEffect(() => {
    let cleanup: void | (() => void);
    const cancel = afterEffect(() => { cleanup = reloadOnSelectedRouterIsPaused(); });
    return () => { cancel(); cleanup?.(); };
  }, [selectedRouter, isPaused]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col max-md:flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="section-header mb-0">
          <div>
            <h2 className="flex items-center gap-3">
              <TerminalSquare className="text-[var(--primary)]" />
              {t('Live Syslog Router')}
            </h2>
            <p>{t('Pantau log MikroTik secara real-time (Polling 10 detik)')}</p>
          </div>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-auto">
            <Server size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <select
              value={selectedRouter}
              onChange={(e) => setSelectedRouter(e.target.value)}
              className="input w-full pl-9 bg-[var(--bg-card)] border border-[var(--border-color)]"
            >
              {routers.map(r => (
                <option key={r.id} value={r.id}>{r.name} ({r.host})</option>
              ))}
              {routers.length === 0 && <option value="">{t('Tidak ada router')}</option>}
            </select>
          </div>
          
          <button 
            onClick={() => setIsPaused(!isPaused)} 
            className={`btn btn-sm px-3 ${isPaused ? 'btn-primary' : 'btn-secondary'}`}
            title={isPaused ? t('Resume Live Stream') : t('Pause Stream')}
          >
            {isPaused ? <Play size={16} /> : <Pause size={16} />}
            <span className="hidden sm:inline ml-2">{isPaused ? t('Resume') : t('Pause')}</span>
          </button>
          
          <button 
            onClick={() => fetchSyslog(selectedRouter)} 
            className="btn btn-secondary btn-sm px-3"
            disabled={!selectedRouter || loading}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline ml-2">{t('Refresh')}</span>
          </button>
          
          <button 
            onClick={handleExport} 
            className="btn btn-secondary btn-sm px-3"
            disabled={logs.length === 0}
          >
            <Download size={16} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center gap-3 text-red-500 mb-4">
          <AlertCircle size={20} className="shrink-0" />
          <p className="text-sm">{t(error)}</p>
        </div>
      )}

      {/* Terminal UI */}
      <div className="rounded-xl overflow-hidden shadow-2xl border border-[var(--border-color)] bg-[#0f172a]">
        <div className="bg-[#1e293b] px-4 py-3 flex items-center justify-between border-b border-white/10">
          <div className="flex gap-1.5">
            <div className="w-3 h-3 rounded-full bg-red-500/80"></div>
            <div className="w-3 h-3 rounded-full bg-yellow-500/80"></div>
            <div className="w-3 h-3 rounded-full bg-green-500/80"></div>
          </div>
          <div className="text-xs text-gray-400 font-mono flex items-center gap-2">
            {t('bash ~ MikroTik RouterOS')}
            {loading && !isPaused && <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse ml-1"></span>}
            {isPaused && <span className="text-yellow-500 ml-1">{t('(PAUSED)')}</span>}
          </div>
        </div>
        
        <div ref={logsBoxRef} className="p-4 h-[600px] overflow-y-auto font-mono text-sm leading-relaxed" style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 #0f172a' }}>
          {logs.length === 0 && !loading && !error && (
            <div className="text-gray-500 text-center py-12">{t('Tidak ada log untuk ditampilkan.')}</div>
          )}
          
          {logs.map((log) => (
            <div key={log.id} className="flex flex-wrap sm:flex-nowrap gap-x-3 mb-2 sm:mb-1 hover:bg-white/5 px-2 rounded transition-colors group">
              <span className="text-gray-500 shrink-0 sm:w-[140px]">[{log.time}]</span>
              <span className={`shrink-0 ${getTopicColor(log.topics)} font-semibold sm:w-[160px] truncate`} title={log.topics}>
                {log.topics}
              </span>
              <span className="text-gray-300 w-full sm:w-auto break-words">{log.message}</span>
            </div>
          ))}
        </div>
      </div>
      
      <div className="flex justify-between items-center text-sm text-[var(--text-secondary)]">
        <p>{t('Live polling: {Detik}', { Detik: isPaused ? t('Mati') : '10 Detik' })}</p>
        <Link href="/dashboard/logs" className="hover:text-[var(--primary)] underline underline-offset-2">
          {t('Kembali ke Activity Logs')}
        </Link>
      </div>
    </div>
  );
}
