'use client';

import { useState } from 'react';
import { Download, Calendar, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const AVAILABLE_MODULES = [
  { id: 'routers', label: 'Data Router MikroTik', desc: 'Informasi konfigurasi router & VPN' },
  { id: 'packages', label: 'Master Paket Layanan', desc: 'Daftar paket internet PPPoE/Hotspot & harga' },
  { id: 'staff', label: 'Akun Staf / Karyawan', desc: 'Daftar staf, peran, & kredensial login' },
  { id: 'customers', label: 'Data Pelanggan', desc: 'Detail profil pelanggan, status isolir, IP, MAC' },
  { id: 'invoices', label: 'Tagihan & Invoice', desc: 'Riwayat tagihan bulanan dan status pembayaran' },
  { id: 'expenses', label: 'Log Pengeluaran (Expense)', desc: 'Pencatatan kas keluar operasional ISP' },
];

export default function ExportTab() {
  const [selectedModules, setSelectedModules] = useState<string[]>(
    AVAILABLE_MODULES.map(m => m.id)
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [includeStaffPasswords, setIncludeStaffPasswords] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleToggleModule = (id: string) => {
    if (selectedModules.includes(id)) {
      setSelectedModules(selectedModules.filter(m => m !== id));
    } else {
      setSelectedModules([...selectedModules, id]);
    }
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedModules(AVAILABLE_MODULES.map(m => m.id));
    } else {
      setSelectedModules([]);
    }
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModules.length === 0) {
      setError('Pilih minimal satu modul untuk diekspor.');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await apiFetch('/api/backup/export', {
        method: 'POST',
        body: JSON.stringify({
          modules: selectedModules,
          includeStaffPasswords,
          startDate: startDate ? new Date(startDate).toISOString() : undefined,
          endDate: endDate ? new Date(endDate).toISOString() : undefined,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Ekspor gagal dilakukan');
      }

      // Read ZIP content as blob and download it
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `lnb-backup-${dateStr}.zip`;
      document.body.appendChild(a);
      a.click();
      
      window.URL.revokeObjectURL(url);
      a.remove();

      setSuccess('Backup berhasil diekspor dan diunduh!');
    } catch (err) {
      console.error(err);
      setError(errorMessage(err) || 'Terjadi kesalahan sistem saat melakukan ekspor.');
    } finally {
      setLoading(false);
    }
  };

  const allSelected = selectedModules.length === AVAILABLE_MODULES.length;

  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <div className="card-header">
        <div>
          <div className="font-semibold" style={{ fontSize: 14 }}>Konfigurasi Ekspor Backup</div>
          <div className="text-xs text-muted">Pilih modul data yang ingin dicadangkan menjadi format CSV di dalam ZIP</div>
        </div>
      </div>

      <div className="card-body">
        {error && <div className="alert alert-error mb-16">⚠️ {error}</div>}
        {success && <div className="alert alert-success mb-16">✅ {success}</div>}

        <form onSubmit={handleExport} className="space-y-20">
          {/* Master Select All Toggle */}
          <div className="flex items-center justify-between p-12 rounded-lg" style={{ background: 'var(--bg-input)' }}>
            <div className="flex items-center gap-10">
              <input
                type="checkbox"
                id="select-all-modules"
                checked={allSelected}
                onChange={e => handleSelectAll(e.target.checked)}
                style={{ width: 16, height: 16, cursor: 'pointer', accentColor: 'var(--primary)' }}
              />
              <label htmlFor="select-all-modules" className="font-semibold cursor-pointer" style={{ fontSize: 13 }}>
                Pilih Semua Modul Data
              </label>
            </div>
            <span className="text-xs text-muted">{selectedModules.length} dari {AVAILABLE_MODULES.length} modul terpilih</span>
          </div>

          {/* Module List Grid */}
          <div className="grid grid-cols-2 gap-12" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {AVAILABLE_MODULES.map(mod => {
              const isChecked = selectedModules.includes(mod.id);
              return (
                <div
                  key={mod.id}
                  onClick={() => handleToggleModule(mod.id)}
                  className="flex items-start gap-12 p-16 rounded-lg cursor-pointer transition-all"
                  style={{
                    border: isChecked ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                    background: isChecked ? 'rgba(var(--primary-rgb), 0.03)' : 'transparent',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}} // Handled by div click
                    style={{ width: 16, height: 16, marginTop: 2, cursor: 'pointer', accentColor: 'var(--primary)' }}
                  />
                  <div>
                    <div className="font-semibold text-sm">{mod.label}</div>
                    <div className="text-xs text-muted mt-2">{mod.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="divider" />

          {/* Date Filter Range */}
          <div className="space-y-12">
            <div className="flex items-center gap-6">
              <Calendar size={14} style={{ color: 'var(--primary)' }} />
              <span className="font-semibold text-sm">Filter Rentang Waktu (Opsional)</span>
            </div>
            <p className="text-xs text-muted">
              Penyaringan tanggal hanya diterapkan pada modul <strong>Tagihan &amp; Invoice</strong> serta <strong>Log Pengeluaran (Expense)</strong>. Modul lain akan tetap diekspor secara utuh.
            </p>
            <div className="grid grid-cols-2 gap-16" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="form-group mb-0">
                <label className="form-label">Tanggal Mulai</label>
                <input
                  type="date"
                  className="form-control"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                />
              </div>
              <div className="form-group mb-0">
                <label className="form-label">Tanggal Akhir</label>
                <input
                  type="date"
                  className="form-control"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="info-panel flex items-start gap-8" style={{ borderLeft: '3px solid var(--warning)' }}>
            <ShieldAlert size={16} className="text-warning" style={{ flexShrink: 0, marginTop: 1 }} />
            <p className="text-xs text-muted leading-relaxed">
              Arsip cadangan (backup) ini berisi data sensitif seperti detail tagihan, nama pelanggan, hingga kata sandi PPPoE. Mohon simpan berkas ZIP di tempat yang aman dan jangan disebarluaskan.
            </p>
          </div>

          {selectedModules.includes('staff') && (
            <label className="flex items-start gap-8 text-xs" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeStaffPasswords}
                onChange={e => setIncludeStaffPasswords(e.target.checked)}
                style={{ marginTop: 2, accentColor: 'var(--primary)' }}
              />
              <span className="text-muted leading-relaxed">
                Sertakan password karyawan (hash) agar akun bisa dipulihkan apa adanya. Hanya owner yang dapat memakai opsi ini; tanpa opsi ini akun hasil restore harus diberi password baru.
              </span>
            </label>
          )}

          {/* Export Action */}
          <div className="flex justify-end pt-12">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || selectedModules.length === 0}
              style={{ minWidth: 200, gap: 8 }}
            >
              {loading ? (
                <>
                  <div className="spinner spinner-sm" />
                  Mengunduh Backup...
                </>
              ) : (
                <>
                  <Download size={16} />
                  Ekspor &amp; Unduh ZIP
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
