'use client';

import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { Play, Pause, RefreshCw, Activity, ArrowDownCircle, ArrowUpCircle } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { errorMessage } from '@/lib/errors';

interface BandwidthVisualizerProps {
  token?: string;
  apiUrl?: string;
}

interface DataPoint {
  rx: number; // bits per second
  tx: number; // bits per second
  time: number;
}

const MAX_POINTS = 30;

export default function BandwidthVisualizer({ token, apiUrl = '/api/client/traffic' }: BandwidthVisualizerProps) {
  const { t } = useLanguage();
  const [history, setHistory] = useState<DataPoint[]>([]);
  const [isLive, setIsLive] = useState(true);
  const [intervalMs, setIntervalMs] = useState(3000);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [currentRx, setCurrentRx] = useState(0);
  const [currentTx, setCurrentTx] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Fetch bandwidth data from the API
  const fetchTrafficData = async () => {
    try {
      // Customer portal passes its client token; the staff dashboard relies on
      // the HttpOnly session cookie and passes no token.
      const headers: Record<string, string> = {};
      if (token && token !== 'session') headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(apiUrl, { headers, credentials: 'same-origin' });
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengambil data monitoring bandwidth.');
      }

      if (data.error) {
        setError(data.error);
        setLoading(false);
        return;
      }

      const rxVal = data.rx || 0;
      const txVal = data.tx || 0;

      setCurrentRx(rxVal);
      setCurrentTx(txVal);
      setError(null);
      setLoading(false);

      setHistory(prev => {
        const next = [...prev, { rx: rxVal, tx: txVal, time: Date.now() }];
        if (next.length > MAX_POINTS) {
          next.shift();
        }
        return next;
      });
    } catch (err) {
      console.error('[Traffic fetch error]', err);
      setError(errorMessage(err) || 'Gagal menghubungkan ke router.');
      setLoading(false);
    }
  };

  // Handle drawing the canvas graph
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.parentElement?.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = rect?.width || 500;
    const height = 180;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    if (loading && history.length === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = '12px var(--font-main)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('Menghubungkan ke layanan router...'), width / 2, height / 2);
      return;
    }

    if (error && history.length === 0) {
      ctx.fillStyle = '#ef4444';
      ctx.font = '12px var(--font-main)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t(error), width / 2, height / 2);
      return;
    }

    if (history.length === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.font = '12px var(--font-main)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('Menunggu data masuk...'), width / 2, height / 2);
      return;
    }

    const padding = { top: 15, right: 15, bottom: 20, left: 55 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    // Determine max speed value (at least 1 Mbps)
    let maxSpeed = 1000000;
    history.forEach(pt => {
      if (pt.rx > maxSpeed) maxSpeed = pt.rx;
      if (pt.tx > maxSpeed) maxSpeed = pt.tx;
    });
    // Add 25% padding to the top of the chart
    maxSpeed = maxSpeed * 1.25;

    // Draw horizontal grid lines
    const gridRows = 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    ctx.font = '10px monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= gridRows; i++) {
      const y = padding.top + chartHeight - (i / gridRows) * chartHeight;
      const speedVal = (i / gridRows) * maxSpeed;

      // Line
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();

      // Label
      let speedText = '';
      if (speedVal >= 1000000) {
        speedText = `${(speedVal / 1000000).toFixed(1)} Mbps`;
      } else if (speedVal >= 1000) {
        speedText = `${(speedVal / 1000).toFixed(0)} Kbps`;
      } else {
        speedText = `${speedVal.toFixed(0)} bps`;
      }
      ctx.fillText(speedText, padding.left - 8, y);
    }

    // Function to draw series line and gradient area
    const drawSeries = (
      key: 'rx' | 'tx',
      strokeColor: string,
      fillColorStart: string,
      fillColorEnd: string
    ) => {
      ctx.save();
      
      const getX = (index: number) => {
        const offset = MAX_POINTS - history.length;
        return padding.left + ((index + offset) / (MAX_POINTS - 1)) * chartWidth;
      };

      const getY = (index: number) => {
        const val = history[index][key] || 0;
        return padding.top + chartHeight - (val / maxSpeed) * chartHeight;
      };

      // 1. Draw gradient fill
      ctx.beginPath();
      ctx.moveTo(getX(0), padding.top + chartHeight);
      for (let i = 0; i < history.length; i++) {
        ctx.lineTo(getX(i), getY(i));
      }
      ctx.lineTo(getX(history.length - 1), padding.top + chartHeight);
      ctx.closePath();

      const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + chartHeight);
      gradient.addColorStop(0, fillColorStart);
      gradient.addColorStop(1, fillColorEnd);
      ctx.fillStyle = gradient;
      ctx.fill();

      // 2. Draw line
      ctx.beginPath();
      ctx.moveTo(getX(0), getY(0));
      for (let i = 1; i < history.length; i++) {
        ctx.lineTo(getX(i), getY(i));
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.restore();
    };

    // Draw RX (Download: Cyan)
    drawSeries('rx', '#06b6d4', 'rgba(6, 182, 212, 0.18)', 'rgba(6, 182, 212, 0.00)');

    // Draw TX (Upload: Purple)
    drawSeries('tx', '#a855f7', 'rgba(168, 85, 247, 0.12)', 'rgba(168, 85, 247, 0.00)');

  }, [history, loading, error, t]);

  // Format speed helper
  const formatSpeed = (bps: number) => {
    if (bps >= 1000000) {
      return `${(bps / 1000000).toFixed(2)} Mbps`;
    } else if (bps >= 1000) {
      return `${(bps / 1000).toFixed(1)} Kbps`;
    } else {
      return `${bps} bps`;
    }
  };

  const reloadOnIsLiveIntervalMsToken = useEffectEvent(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);

    if (isLive) {
      // Fetch once immediately
      fetchTrafficData();
      
      intervalRef.current = setInterval(() => {
        fetchTrafficData();
      }, intervalMs);
    }

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  });
  useEffect(() => {
    let cleanup: void | (() => void);
    const cancel = afterEffect(() => { cleanup = reloadOnIsLiveIntervalMsToken(); });
    return () => { cancel(); cleanup?.(); };
  }, [isLive, intervalMs, token]);

  return (
    <div className="card space-y-4" style={{ background: 'linear-gradient(135deg, var(--bg-card), rgba(99, 102, 241, 0.02))' }}>
      
      {/* Visualizer Header */}
      <div className="flex justify-between items-center flex-wrap gap-3 pb-3 border-b" style={{ borderColor: 'var(--glass-border)' }}>
        <div className="flex items-center gap-2">
          <div className="icon-box-primary" style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Activity size={18} className={isLive ? 'animate-pulse' : ''} />
          </div>
          <div>
            <h4 className="font-semibold" style={{ fontSize: '15px', letterSpacing: '-0.2px' }}>{t('Pemantauan Bandwidth Real-Time')}</h4>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`badge-dot ${isLive ? 'bg-success' : 'bg-muted'}`} style={{ width: '6px', height: '6px', backgroundColor: isLive ? 'var(--success)' : 'var(--text-muted)' }} />
              <span className="text-xs text-muted">
                {isLive ? t('Koneksi Live Monitor Aktif') : t('Monitoring Ditangguhkan')}
              </span>
            </div>
          </div>
        </div>

        {/* Controls toolbar */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-input rounded-md p-0.5" style={{ border: '1px solid var(--glass-border)' }}>
            <button 
              className={`btn btn-sm btn-icon ${isLive ? 'btn-ghost text-primary' : 'btn-primary'}`} 
              onClick={() => setIsLive(!isLive)}
              title={isLive ? t('Pause Live Feed') : t('Start Live Feed')}
              style={{ padding: '4px 8px', borderRadius: '4px' }}
            >
              {isLive ? <Pause size={14} /> : <Play size={14} />}
            </button>
          </div>

          <select
            className="form-select text-xs"
            value={intervalMs}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            style={{ padding: '6px 10px', height: 'auto', minWidth: '110px' }}
          >
            <option value={2000}>{t('Cepat (2s)')}</option>
            <option value={3000}>{t('Normal (3s)')}</option>
            <option value={5000}>{t('Santai (5s)')}</option>
            <option value={10000}>{t('Lambat (10s)')}</option>
          </select>

          <button 
            className="btn btn-ghost btn-sm" 
            onClick={fetchTrafficData}
            style={{ padding: '6px 10px' }}
            title={t('Refresh Manual')}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* Main Stats Display */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        
        {/* Download Info Box */}
        <div className="flex items-center gap-3 p-3 rounded-lg" style={{ background: 'rgba(6, 182, 212, 0.04)', border: '1px solid rgba(6, 182, 212, 0.1)' }}>
          <div className="text-cyan" style={{ color: '#06b6d4' }}>
            <ArrowDownCircle size={32} />
          </div>
          <div>
            <p className="text-xs text-muted" style={{ fontWeight: 600 }}>{t('DOWNLOAD (RX)')}</p>
            <h3 className="text-xl font-bold" style={{ color: '#06b6d4', letterSpacing: '-0.5px', marginTop: '2px' }}>
              {formatSpeed(currentRx)}
            </h3>
          </div>
        </div>

        {/* Upload Info Box */}
        <div className="flex items-center gap-3 p-3 rounded-lg" style={{ background: 'rgba(168, 85, 247, 0.04)', border: '1px solid rgba(168, 85, 247, 0.1)' }}>
          <div className="text-purple" style={{ color: '#a855f7' }}>
            <ArrowUpCircle size={32} />
          </div>
          <div>
            <p className="text-xs text-muted" style={{ fontWeight: 600 }}>{t('UPLOAD (TX)')}</p>
            <h3 className="text-xl font-bold" style={{ color: '#a855f7', letterSpacing: '-0.5px', marginTop: '2px' }}>
              {formatSpeed(currentTx)}
            </h3>
          </div>
        </div>

      </div>

      {/* Canvas Chart Area */}
      <div 
        className="relative rounded-lg overflow-hidden border p-3 flex items-center justify-center" 
        style={{ 
          background: 'rgba(0, 0, 0, 0.2)', 
          borderColor: 'var(--glass-border)',
          minHeight: '180px' 
        }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '180px' }} />
        
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 bg-black/85">
            <span className="text-danger font-bold text-xs" style={{ color: 'var(--danger)' }}>{t('KONEKSI ROUTER TERGANGGU')}</span>
            <p className="text-xs text-muted mt-1 max-w-sm">{t(error)}</p>
          </div>
        )}
      </div>

      {/* Legend Info */}
      <div className="flex justify-between items-center text-xs text-muted pt-1">
        <div className="flex gap-4">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: '#06b6d4' }} />
            {t('Download')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: '#a855f7' }} />
            {t('Upload')}
          </span>
        </div>
        <span>{t('Data diupdate setiap')} {intervalMs / 1000} {t('detik')}</span>
      </div>

    </div>
  );
}
