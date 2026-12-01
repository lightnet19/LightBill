'use client';

import { useState, useEffect, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { Activity, Search, Filter, ChevronLeft, ChevronRight, RefreshCw, TerminalSquare } from 'lucide-react';
import Link from 'next/link';
const ACTIVITY_ACTIONS = [
  'LOGIN', 'LOGOUT',
  'CREATE_CUSTOMER', 'UPDATE_CUSTOMER', 'DELETE_CUSTOMER',
  'CREATE_INVOICE', 'UPDATE_INVOICE', 'DELETE_INVOICE', 'PAYMENT_SUCCESS',
  'CREATE_ROUTER', 'UPDATE_ROUTER', 'DELETE_ROUTER',
  'CREATE_PACKAGE', 'UPDATE_PACKAGE', 'DELETE_PACKAGE', 'GENERATE_VOUCHER',
  'SYSTEM_BACKUP', 'SYSTEM_RESTORE', 'OTHER'
];

interface ActivityLog {
  id: string;
  action: string;
  detail: string | null;
  ip: string | null;
  createdAt: string;
  staff?: { name: string } | null;
}

export default function ActivityLogsPage() {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1, limit: 20 });

  const fetchLogs = useCallback(async (p = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: p.toString(),
        limit: '20',
        action: actionFilter,
      });
      if (search) params.set('search', search);

      const res = await fetch(`/api/logs?${params.toString()}`);
      if (!res.ok) throw new Error('Gagal mengambil data log');
      const data = await res.json();
      setLogs(data.logs);
      setPagination(data.pagination);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [search, actionFilter]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchLogs(1);
  };

  const getActionColor = (action: string) => {
    switch(action) {
      case 'LOGIN': return 'text-green-500 bg-green-500/10 border border-green-500/20';
      case 'LOGOUT': return 'text-red-500 bg-red-500/10 border border-red-500/20';
      case 'DELETE_CUSTOMER':
      case 'DELETE_ROUTER':
      case 'DELETE_PACKAGE': return 'text-orange-500 bg-orange-500/10 border border-orange-500/20';
      case 'CREATE_CUSTOMER':
      case 'CREATE_ROUTER':
      case 'CREATE_PACKAGE': return 'text-blue-500 bg-blue-500/10 border border-blue-500/20';
      case 'SYSTEM_BACKUP':
      case 'SYSTEM_RESTORE': return 'text-purple-500 bg-purple-500/10 border border-purple-500/20';
      default: return 'text-gray-400 bg-gray-500/10 border border-gray-500/20';
    }
  };

  const reloadOnFetchLogsPage = useEffectEvent(() => {
    fetchLogs(page);
  });
  useEffect(() => afterEffect(reloadOnFetchLogsPage), [fetchLogs, page]);

  return (
    <div className="space-y-24">
      {/* Header */}
      <div className="section-header">
        <div>
          <h2 className="flex items-center gap-12">
            <Activity className="text-[var(--primary)]" />
            Activity Logs
          </h2>
          <p>Catatan riwayat aktivitas pengguna, sistem, dan notifikasi.</p>
        </div>
        <div className="flex gap-12">
          <Link href="/dashboard/logs/router" className="btn btn-secondary">
            <TerminalSquare size={16} className="mr-8" />
            Syslog Router Live
          </Link>
          <button onClick={() => fetchLogs(page)} className="btn btn-secondary">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="card">
        {/* Filters */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-16 mb-20">
          <form onSubmit={handleSearch} className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-12 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Cari berdasarkan detail aktivitas..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input pl-36 w-full"
            />
          </form>
          <div className="flex items-center gap-12 w-full md:w-auto">
            <div className="relative flex-1 md:w-48">
              <Filter size={14} className="absolute left-12 top-1/2 -translate-y-1/2 text-gray-400" />
              <select
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value);
                  setPage(1);
                }}
                className="input pl-36 w-full text-sm"
              >
                <option value="ALL">Semua Aktivitas</option>
                {ACTIVITY_ACTIONS.map((action) => (
                  <option key={action} value={action}>{action.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-color)]">
                <th className="py-12 px-16 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">Waktu</th>
                <th className="py-12 px-16 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">Aktor</th>
                <th className="py-12 px-16 text-sm font-semibold text-[var(--text-secondary)]">Aktivitas</th>
                <th className="py-12 px-16 text-sm font-semibold text-[var(--text-secondary)]">Detail</th>
                <th className="py-12 px-16 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">IP Address</th>
              </tr>
            </thead>
            <tbody>
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-48 text-center text-[var(--text-secondary)]">
                    <RefreshCw size={24} className="animate-spin mx-auto mb-12 opacity-50" />
                    Memuat log aktivitas...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-48 text-center text-[var(--text-secondary)]">
                    Tidak ada aktivitas yang ditemukan
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="border-b border-[var(--border-color)] last:border-0 hover:bg-[var(--bg-secondary)] transition-colors">
                    <td className="py-12 px-16 text-sm text-[var(--text-secondary)] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('id-ID', {
                        day: '2-digit', month: 'short', year: 'numeric',
                        hour: '2-digit', minute: '2-digit', second: '2-digit'
                      })}
                    </td>
                    <td className="py-12 px-16 text-sm whitespace-nowrap font-medium">
                      {log.staff ? log.staff.name : 'Sistem'}
                    </td>
                    <td className="py-12 px-16 text-sm whitespace-nowrap">
                      <span className={`px-8 py-2 rounded-full text-xs font-medium ${getActionColor(log.action)}`}>
                        {log.action.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-12 px-16 text-sm">
                      {log.detail}
                    </td>
                    <td className="py-12 px-16 text-sm text-[var(--text-secondary)] whitespace-nowrap font-mono">
                      {log.ip || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && logs.length > 0 && (
          <div className="flex items-center justify-between mt-20 pt-16 border-t border-[var(--border-color)]">
            <span className="text-sm text-[var(--text-secondary)]">
              Menampilkan {((page - 1) * pagination.limit) + 1} - {Math.min(page * pagination.limit, pagination.total)} dari {pagination.total} entri
            </span>
            <div className="flex items-center gap-8">
              <button
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
                className="btn btn-secondary btn-sm px-8"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm px-8">Halaman {page} / {pagination.totalPages || 1}</span>
              <button
                disabled={page >= pagination.totalPages}
                onClick={() => setPage(page + 1)}
                className="btn btn-secondary btn-sm px-8"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
