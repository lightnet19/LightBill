'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState, useEffect, useCallback, useEffectEvent } from 'react';
import { apiFetch, formatDateTime } from '@/lib/api';
import { afterEffect } from '@/lib/after-effect';
import { Activity, Search, Filter, ChevronLeft, ChevronRight, RefreshCw, TerminalSquare } from 'lucide-react';
import Link from 'next/link';

interface ActivityLog {
  id: string;
  action: string;
  detail: string | null;
  ip: string | null;
  createdAt: string;
  staff?: { name: string } | null;
}

export default function ActivityLogsPage() {
  const { t, lang } = useLanguage();
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [actions, setActions] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState(''); // applied on submit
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

      const res = await apiFetch(`/api/logs?${params.toString()}`);
      if (!res.ok) throw new Error('Gagal mengambil data log');
      const data = await res.json();
      setLogs(data.logs);
      setActions(data.actions ?? []);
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
    if (searchInput === search && page === 1) fetchLogs(1);
    else setSearch(searchInput);
  };

  const getActionColor = (action: string) => {
    if (/fail|reject|down|duplicate/i.test(action)) return 'text-red-700 dark:text-red-400 bg-red-500/10 border border-red-500/20';
    if (/delete|isolir|suspend|kick/i.test(action)) return 'text-orange-700 dark:text-orange-400 bg-orange-500/10 border border-orange-500/20';
    if (/^security\.backup/i.test(action)) return 'text-purple-700 dark:text-purple-400 bg-purple-500/10 border border-purple-500/20';
    if (/login|settled|approve|recovery|reactivate/i.test(action)) return 'text-green-700 dark:text-green-400 bg-green-500/10 border border-green-500/20';
    if (/create|generate|register/i.test(action)) return 'text-blue-700 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20';
    return 'text-muted-foreground bg-gray-500/10 border border-gray-500/20';
  };

  const reloadOnFetchLogsPage = useEffectEvent(() => {
    fetchLogs(page);
  });
  useEffect(() => afterEffect(reloadOnFetchLogsPage), [fetchLogs, page]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="section-header flex-wrap gap-3">
        <div>
          <h2 className="flex items-center gap-3">
            <Activity className="text-[var(--primary)]" />
            {t('Activity Logs')}
          </h2>
          <p>{t('Catatan riwayat aktivitas pengguna, sistem, dan notifikasi.')}</p>
        </div>
        <div className="flex gap-3 shrink-0">
          <Link href="/dashboard/logs/router" className="btn btn-secondary">
            <TerminalSquare size={16} className="mr-2" />
            {t('Syslog Router Live')}
          </Link>
          <button onClick={() => fetchLogs(page)} className="btn btn-secondary">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="card">
        {/* Filters */}
        <div className="flex flex-col max-md:flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-5">
          <form onSubmit={handleSearch} className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={t('Cari berdasarkan detail aktivitas...')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="form-input pl-9 w-full"
            />
          </form>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="relative flex-1 md:w-48">
              <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <select
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value);
                  setPage(1);
                }}
                className="form-input pl-9 w-full text-sm"
              >
                <option value="ALL">{t('Semua Aktivitas')}</option>
                {actions.map((action) => (
                  <option key={action} value={action}>{action.replace(/[_.]/g, ' ')}</option>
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
                <th className="py-3 px-4 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">{t('Waktu')}</th>
                <th className="py-3 px-4 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">{t('Aktor')}</th>
                <th className="py-3 px-4 text-sm font-semibold text-[var(--text-secondary)]">{t('Aktivitas')}</th>
                <th className="py-3 px-4 text-sm font-semibold text-[var(--text-secondary)]">{t('Detail')}</th>
                <th className="py-3 px-4 text-sm font-semibold text-[var(--text-secondary)] whitespace-nowrap">{t('IP Address')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-secondary)]">
                    <RefreshCw size={24} className="animate-spin mx-auto mb-3 opacity-50" />
                    {t('Memuat log aktivitas...')}
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-secondary)]">
                    {t('Tidak ada aktivitas yang ditemukan')}
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="border-b border-[var(--border-color)] last:border-0 hover:bg-[var(--bg-secondary)] transition-colors">
                    <td className="py-3 px-4 text-sm text-[var(--text-secondary)] whitespace-nowrap">
                      {formatDateTime(log.createdAt, lang)}
                    </td>
                    <td className="py-3 px-4 text-sm whitespace-nowrap font-medium">
                      {log.staff ? log.staff.name : t('Sistem')}
                    </td>
                    <td className="py-3 px-4 text-sm whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getActionColor(log.action)}`}>
                        {log.action.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sm">
                      {log.detail}
                    </td>
                    <td className="py-3 px-4 text-sm text-[var(--text-secondary)] whitespace-nowrap font-mono">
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
          <div className="flex flex-wrap gap-3 items-center justify-between mt-5 pt-4 border-t border-[var(--border-color)]">
            <span className="text-sm text-[var(--text-secondary)]">{t('Menampilkan {limit} - {total} dari {total2} entri', { limit: ((page - 1) * pagination.limit) + 1, total: Math.min(page * pagination.limit, pagination.total), total2: pagination.total })}</span>
            <div className="flex items-center gap-2">
              <button
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
                className="btn btn-secondary btn-sm px-2"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm px-2">{t('Halaman {page} / {totalPages}', { page, totalPages: pagination.totalPages || 1 })}</span>
              <button
                disabled={page >= pagination.totalPages}
                onClick={() => setPage(page + 1)}
                className="btn btn-secondary btn-sm px-2"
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
