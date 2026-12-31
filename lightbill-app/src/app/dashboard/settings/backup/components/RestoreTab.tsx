'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState, useRef } from 'react';
import { Upload, AlertTriangle, CheckCircle, RefreshCw } from 'lucide-react';
import { getUser } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface RestoreStats {
  processedFiles: string[];
  created: number;
  updated: number;
  skipped: number;
  deleted: number;
  errors: string[];
}

export default function RestoreTab() {
  const { t } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'add' | 'overwrite' | 'reset'>('add');
  const [autoInvoice, setAutoInvoice] = useState(false);
  const [restoreStaffPasswords, setRestoreStaffPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [stats, setStats] = useState<RestoreStats | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.name.endsWith('.zip') || droppedFile.name.endsWith('.csv')) {
        setFile(droppedFile);
        setError('');
      } else {
        setError(t('Hanya mendukung berkas cadangan berekstensi .zip atau .csv'));
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setError('');
    }
  };

  const triggerFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError(t('Silakan pilih berkas ZIP atau CSV cadangan terlebih dahulu.'));
      return;
    }

    let confirmSlug = '';
    if (mode === 'reset') {
      const tenantSlug: string = getUser()?.tenantSlug || '';
      confirmSlug = window.prompt(
        t('PERINGATAN KRITIS: Opsi "Reset" akan menghapus seluruh data yang ada pada modul yang sedang Anda impor sebelum memulihkan data baru. Tindakan ini tidak dapat dibatalkan.\n\nKetik slug ISP Anda ({tenantSlug}) untuk melanjutkan:', { tenantSlug })
      ) || '';
      if (!confirmSlug) return;
    }

    setLoading(true);
    setError('');
    setSuccess('');
    setStats(null);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('mode', mode);
    formData.append('autoInvoice', String(autoInvoice));
    formData.append('restoreStaffPasswords', String(restoreStaffPasswords));
    if (confirmSlug) formData.append('confirm', confirmSlug);

    try {
      // Form-data request doesn't need content-type header, fetch handles boundary automatically
      // We pass the raw fetch options to custom apiFetch by not stringifying
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        // FormData sets its own multipart Content-Type, so apiFetch (JSON) is not used here.
        credentials: 'same-origin',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Pemulihan data gagal.');
      }

      setSuccess(t('Restorasi data berhasil diselesaikan!'));
      setStats({
        processedFiles: data.processedFiles || [],
        created: data.created || 0,
        updated: data.updated || 0,
        skipped: data.skipped || 0,
        deleted: data.deleted || 0,
        errors: data.errors || [],
      });
      setFile(null); // Clear file selection
    } catch (err) {
      console.error(err);
      setError(errorMessage(err) || t('Terjadi kesalahan saat mengunggah atau memproses berkas restorasi.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <div className="card-header">
        <div>
          <div className="font-semibold" style={{ fontSize: 14 }}>{t('Konfigurasi Restorasi Data (Restore)')}</div>
          <div className="text-xs text-muted">{t('Unggah ZIP hasil ekspor Light.Bill untuk memulihkan modul database')}</div>
        </div>
      </div>

      <div className="card-body">
        {error && <div className="alert alert-error mb-4">⚠️ {t(error)}</div>}
        {success && <div className="alert alert-success mb-4">✅ {success}</div>}

        <form onSubmit={handleRestore} className="space-y-5">
          {/* Drag & Drop Zone */}
          <div
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onClick={triggerFileSelect}
            className="flex flex-col items-center justify-center p-8 rounded-lg cursor-pointer transition-all text-center"
            style={{
              border: file ? '2px dashed var(--success)' : '2px dashed var(--border-color)',
              background: 'var(--bg-input)',
              gap: 12,
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".zip,.csv"
              style={{ display: 'none' }}
            />
            <div className="icon-box icon-box-primary" style={{ padding: 12 }}>
              <Upload size={24} />
            </div>
            {file ? (
              <div>
                <span className="font-semibold text-sm" style={{ color: 'var(--success)' }}>{t('Berkas Siap: {name}', { name: file.name })}
                </span>
                <span className="text-xs text-muted block mt-1">
                  {t('{size} KB', { size: (file.size / 1024).toFixed(1) })}</span>
              </div>
            ) : (
              <div>
                <span className="font-semibold text-sm block">{t('Tarik & Lepaskan berkas di sini')}</span>
                <span className="text-xs text-muted mt-1 block">{t('Atau klik untuk memilih berkas (.zip atau .csv) dari penyimpanan Anda')}</span>
              </div>
            )}
          </div>

          {/* Mode Configuration */}
          <div className="space-y-3">
            <span className="font-semibold text-sm block">{t('Resolusi Konflik Data')}</span>
            <div className="space-y-2.5">
              {/* Mode Add */}
              <label
                className="flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-all border"
                style={{
                  background: mode === 'add' ? 'rgba(var(--primary-rgb), 0.02)' : 'transparent',
                  borderColor: mode === 'add' ? 'var(--primary)' : 'var(--border-color)',
                }}
              >
                <input
                  type="radio"
                  name="restore-mode"
                  checked={mode === 'add'}
                  onChange={() => setMode('add')}
                  style={{ marginTop: 3, accentColor: 'var(--primary)' }}
                />
                <div>
                  <span className="font-semibold text-xs block">{t('Tambahkan Data Baru (Add Only)')}</span>
                  <span className="text-xs text-muted mt-0.5 block">
                    {t('Hanya mengimpor rekaman data yang ID-nya belum ada di database. Rekaman data lama tidak disentuh.')}
                  </span>
                </div>
              </label>

              {/* Mode Overwrite */}
              <label
                className="flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-all border"
                style={{
                  background: mode === 'overwrite' ? 'rgba(var(--primary-rgb), 0.02)' : 'transparent',
                  borderColor: mode === 'overwrite' ? 'var(--primary)' : 'var(--border-color)',
                }}
              >
                <input
                  type="radio"
                  name="restore-mode"
                  checked={mode === 'overwrite'}
                  onChange={() => setMode('overwrite')}
                  style={{ marginTop: 3, accentColor: 'var(--primary)' }}
                />
                <div>
                  <span className="font-semibold text-xs block">{t('Timpa Data Lama (Overwrite/Upsert)')}</span>
                  <span className="text-xs text-muted mt-0.5 block">
                    {t('Memperbarui nilai rekaman lama jika ID cocok, dan menambahkan rekaman baru jika ID belum ada.')}
                  </span>
                </div>
              </label>

              {/* Mode Reset */}
              <label
                className="flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-all border"
                style={{
                  background: mode === 'reset' ? 'rgba(var(--danger-rgb), 0.02)' : 'transparent',
                  borderColor: mode === 'reset' ? 'var(--danger)' : 'var(--border-color)',
                }}
              >
                <input
                  type="radio"
                  name="restore-mode"
                  checked={mode === 'reset'}
                  onChange={() => setMode('reset')}
                  style={{ marginTop: 3, accentColor: 'var(--danger)' }}
                />
                <div>
                  <span className="font-semibold text-xs block text-danger flex items-center gap-1">
                    <AlertTriangle size={12} />{' '}{t('Hapus & Muat Ulang (Reset)')}
                  </span>
                  <span className="text-xs text-muted mt-0.5 block">
                    {t('Mengosongkan (purge) seluruh baris pada modul yang diunggah terlebih dahulu sebelum memulihkan data baru.')}
                  </span>
                </div>
              </label>
            </div>
          </div>

          <div className="divider" />

          {/* Auto-generate Invoices Option */}
          <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
            <input
              type="checkbox"
              id="auto-invoice"
              checked={autoInvoice}
              onChange={e => setAutoInvoice(e.target.checked)}
              style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
            />
            <div>
              <label htmlFor="auto-invoice" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                {t('Hasilkan Tagihan Bulanan Otomatis untuk Pelanggan Baru')}
              </label>
              <span className="text-xs text-muted leading-relaxed mt-1 block">
                {t('Jika diaktifkan, sistem akan otomatis membuat tagihan berstatus **DRAFT** bulan berjalan untuk setiap pelanggan baru yang berhasil diimpor.')}
              </span>
            </div>
          </div>

          {/* Staff password option */}
          <div className="flex items-start gap-3 p-4 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-color)' }}>
            <input
              type="checkbox"
              id="restore-staff-passwords"
              checked={restoreStaffPasswords}
              onChange={e => setRestoreStaffPasswords(e.target.checked)}
              style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
            />
            <div>
              <label htmlFor="restore-staff-passwords" className="font-semibold cursor-pointer text-sm" style={{ display: 'block' }}>
                {t('Pulihkan Password Karyawan dari Backup')}
              </label>
              <span className="text-xs text-muted leading-relaxed mt-1 block">
                {t('Hanya untuk file backup yang Anda buat sendiri. Jika tidak dicentang, akun karyawan dari staff.csv dibuat nonaktif dengan password acak dan harus diatur ulang. Akun owner tidak pernah diimpor.')}
              </span>
            </div>
          </div>

          {/* Submit Action */}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || !file}
              style={{ minWidth: 200, gap: 8 }}
            >
              {loading ? (
                <>
                  <div className="spinner spinner-sm" />
                  {t('Memulihkan Data...')}
                </>
              ) : (
                <>
                  <RefreshCw size={16} />
                  {t('Mulai Proses Restore')}
                </>
              )}
            </button>
          </div>
        </form>

        {/* Stats Panel */}
        {stats && (
          <div className="mt-6 p-4 rounded-lg border animate-fade-in" style={{ borderColor: 'var(--success)', background: 'rgba(var(--success-rgb), 0.02)' }}>
            <div className="flex items-center gap-2 mb-4 text-success">
              <CheckCircle size={18} />
              <span className="font-semibold text-sm">{t('Laporan Hasil Pemulihan')}</span>
            </div>

            <div className="grid grid-cols-4 gap-3 text-center mb-4">
              <div className="p-2 rounded" style={{ background: 'var(--bg-input)' }}>
                <span className="text-xs text-muted block">{t('Dibuat')}</span>
                <span className="font-bold text-lg text-primary">{stats.created}</span>
              </div>
              <div className="p-2 rounded" style={{ background: 'var(--bg-input)' }}>
                <span className="text-xs text-muted block">{t('Diperbarui')}</span>
                <span className="font-bold text-lg style-success" style={{ color: 'var(--success)' }}>{stats.updated}</span>
              </div>
              <div className="p-2 rounded" style={{ background: 'var(--bg-input)' }}>
                <span className="text-xs text-muted block">{t('Dilewati')}</span>
                <span className="font-bold text-lg text-muted">{stats.skipped}</span>
              </div>
              {mode === 'reset' && (
                <div className="p-2 rounded" style={{ background: 'var(--bg-input)' }}>
                  <span className="text-xs text-muted block">{t('Dihapus')}</span>
                  <span className="font-bold text-lg text-danger">{stats.deleted}</span>
                </div>
              )}
            </div>

            <div className="space-y-1.5 text-xs text-muted">
              <div>
                <strong>{t('Modul Terproses:')}</strong> {stats.processedFiles.join(', ') || '-'}
              </div>
              {stats.errors.length > 0 && (
                <div className="mt-2">
                  <strong className="text-danger block mb-1">{t('Catatan/Peringatan selama restore:')}</strong>
                  <ul className="list-disc pl-4 space-y-0.5 text-danger">
                    {stats.errors.map((err, idx) => (
                      <li key={idx}>{t(err)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
