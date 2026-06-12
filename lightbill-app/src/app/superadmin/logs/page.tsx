'use client';
import { useEffect, useState } from 'react';
import { apiFetch, formatDateTime } from '@/lib/api';

interface LogEntry {
  id: string;
  adminId: string;
  action: string;
  targetId: string | null;
  targetType: string | null;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
  admin: {
    name: string;
    email: string;
    role: string;
  } | null;
}

export default function CentralizedAuditLogs() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [selectedLogDetails, setSelectedLogDetails] = useState<LogEntry | null>(null);

  async function loadLogs() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (actionFilter) params.append('action', actionFilter);

      const res = await apiFetch(`/api/platform/logs?${params.toString()}`);
      if (!res.ok) {
        throw new Error('Gagal memuat log audit platform.');
      }
      const data = await res.json();
      if (data.success) {
        setLogs(data.logs || []);
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Terjadi kesalahan saat memuat log.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs();
  }, [actionFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadLogs();
  };

  const getActionBadgeClass = (action: string) => {
    switch (action) {
      case 'suspend':
        return 'badge-nonaktif';
      case 'activate':
        return 'badge-active';
      case 'delete_tenant':
        return 'badge-danger';
      case 'impersonate':
        return 'badge-draft'; // Or some other distinct look
      default:
        return 'badge-terbit';
    }
  };

  const formatDetails = (detailsStr: string | null) => {
    if (!detailsStr) return '-';
    try {
      const parsed = JSON.parse(detailsStr);
      return (
        <pre className="text-xs p-8" style={{ background: 'rgba(0,0,0,0.2)', borderRadius: '4px', overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'monospace' }}>
          {JSON.stringify(parsed, null, 2)}
        </pre>
      );
    } catch {
      return detailsStr;
    }
  };

  return (
    <div className="space-y-24 animate-in">
      {error && (
        <div className="alert alert-error mb-20">
          <span>⚠️</span>
          <div>{error}</div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="card">
        <div className="card-body">
          <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-12 items-center">
            <div style={{ flex: 1, minWidth: '200px' }}>
              <input
                type="text"
                className="form-control"
                placeholder="Cari berdasarkan aksi, IP, detail, nama admin..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div>
              <select
                className="form-control"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                style={{ minWidth: '150px' }}
              >
                <option value="">Semua Aksi</option>
                <option value="impersonate">Impersonate (Login Sebagai)</option>
                <option value="suspend">Suspend Tenant</option>
                <option value="activate">Aktivasi Tenant</option>
                <option value="delete_tenant">Hapus Tenant</option>
                <option value="update_tenant">Update Tenant</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary">
              Cari 🔍
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setSearch('');
                setActionFilter('');
                // Note that setActionFilter will trigger the useEffect, but if it's already empty we should manual reload
                if (actionFilter === '') {
                  loadLogs();
                }
              }}
            >
              Reset
            </button>
          </form>
        </div>
      </div>

      {/* Logs Table */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', padding: '0 0 16px 0', borderBottom: '1px solid var(--border-color)' }}>
          <h3>📜 Log Aktivitas Super Admin</h3>
          <button className="btn btn-sm btn-ghost" onClick={loadLogs} disabled={loading}>
            🔄 Refresh
          </button>
        </div>
        <div className="card-body" style={{ padding: '16px 0 0 0' }}>
          {loading ? (
            <div className="text-center py-24">
              <div className="spinner spinner-md mx-auto mb-8" />
              <p className="text-muted">Memuat log...</p>
            </div>
          ) : logs.length === 0 ? (
            <p className="text-center text-muted py-24">Tidak ada log aktivitas yang ditemukan.</p>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Super Admin</th>
                    <th>Aksi</th>
                    <th>Target</th>
                    <th>IP Address</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{log.admin?.name || 'Sistem'}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{log.admin?.email}</div>
                      </td>
                      <td>
                        <span className={`badge ${getActionBadgeClass(log.action)}`}>
                          {log.action}
                        </span>
                      </td>
                      <td>
                        {log.targetType ? (
                          <div>
                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>[{log.targetType.toUpperCase()}]</span>{' '}
                            <span style={{ fontFamily: 'monospace', fontSize: '11px' }}>{log.targetId}</span>
                          </div>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td style={{ fontFamily: 'monospace', fontSize: '11px' }}>{log.ipAddress || '-'}</td>
                      <td>
                        {log.details ? (
                          <button
                            className="btn btn-xs btn-ghost"
                            onClick={() => setSelectedLogDetails(selectedLogDetails?.id === log.id ? null : log)}
                          >
                            {selectedLogDetails?.id === log.id ? 'Sembunyikan 🔼' : 'Lihat Detail 🔽'}
                          </button>
                        ) : (
                          '-'
                        )}
                        {selectedLogDetails?.id === log.id && (
                          <div style={{ marginTop: '8px', maxWidth: '300px' }}>
                            {formatDetails(log.details)}
                          </div>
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
    </div>
  );
}
