'use client';

import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { History, ShieldCheck, FileSpreadsheet } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface BackupLog {
  id: string;
  createdAt: string;
  modules: string; // JSON array of filenames
  fileSize: number;
  status: string;
}

export default function BackupHistory() {
  const [logs, setLogs] = useState<BackupLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLogs = async () => {
    try {
      const res = await apiFetch('/api/backup/logs');
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setLogs(data);
      }
    } catch {
      setError('Gagal memuat riwayat aktivitas backup.');
    } finally {
      setLoading(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const parseModules = (modulesStr: string): string[] => {
    try {
      return JSON.parse(modulesStr);
    } catch {
      return [modulesStr];
    }
  };

  const loadOnMount = useEffectEvent(() => {
    fetchLogs();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  if (loading) {
    return (
      <div className="card flex flex-col items-center justify-center min-h-200" style={{ gap: 16 }}>
        <div className="spinner spinner-md" />
        <p className="text-xs text-muted">Memuat riwayat backup...</p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <div className="card-header">
        <div className="flex items-center gap-10">
          <div className="icon-box icon-box-primary">
            <History size={16} />
          </div>
          <div>
            <div className="font-semibold" style={{ fontSize: 14 }}>Riwayat Aktivitas Backup &amp; Restore</div>
            <div className="text-xs text-muted">Catatan 50 log ekspor dan impor terakhir pada tenant Anda</div>
          </div>
        </div>
      </div>

      <div className="card-body" style={{ padding: 0 }}>
        {error && <div className="alert alert-error m-16">⚠️ {error}</div>}

        {logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-40 text-center" style={{ gap: 12 }}>
            <div className="icon-box" style={{ background: 'var(--bg-input)', padding: 12 }}>
              <ShieldCheck size={24} className="text-muted" />
            </div>
            <div>
              <span className="font-semibold text-sm block text-muted">Belum ada riwayat aktivitas</span>
              <span className="text-xs text-muted block mt-4">Seluruh ekspor dan restorasi berkas cadangan akan tercatat di sini.</span>
            </div>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-hover">
              <thead>
                <tr>
                  <th style={{ paddingLeft: 20 }}>Waktu Pelaksanaan</th>
                  <th>Daftar Modul Terproses</th>
                  <th>Ukuran File</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const modulesList = parseModules(log.modules);
                  return (
                    <tr key={log.id}>
                      <td style={{ paddingLeft: 20 }}>
                        <span className="font-semibold text-xs block text-primary">{formatDate(log.createdAt)}</span>
                        <span className="text-muted" style={{ fontSize: 10 }}>ID: {log.id.slice(0, 8)}...</span>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-4">
                          {modulesList.map((m, idx) => (
                            <span
                              key={idx}
                              className="badge badge-active flex items-center gap-4 text-xs font-mono"
                              style={{ padding: '2px 6px', borderRadius: 4, background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-primary)' }}
                            >
                              <FileSpreadsheet size={10} className="text-muted" />
                              {m.replace('.csv', '')}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className="font-semibold text-xs font-mono">{formatSize(log.fileSize)}</span>
                      </td>
                      <td>
                        <span className={`badge ${log.status === 'success' ? 'badge-active' : 'badge-isolir'}`}>
                          {log.status === 'success' ? 'SUKSES' : 'GAGAL'}
                        </span>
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
  );
}
