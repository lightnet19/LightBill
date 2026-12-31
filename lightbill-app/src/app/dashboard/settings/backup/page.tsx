'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState } from 'react';
import { Database, Download, Upload, History, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import ExportTab from './components/ExportTab';
import RestoreTab from './components/RestoreTab';
import BackupHistory from './components/BackupHistory';

export default function BackupRestorePage() {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'export' | 'restore' | 'history'>('export');

  return (
    <div className="space-y-6" style={{ maxWidth: 880, margin: '0 auto' }}>
      {/* Back button and Page Header */}
      <div className="flex items-center gap-3">
        <Link href="/dashboard/settings" className="btn btn-secondary btn-sm p-2" style={{ borderRadius: '50%' }}>
          <ArrowLeft size={16} />
        </Link>
        <div className="section-header mb-0">
          <div>
            <h3 className="flex items-center gap-2">
              <Database size={20} style={{ color: 'var(--primary)' }} />
              {t('Backup & Restore Data')}
            </h3>
            <p>{t('Amankan data ISP Anda dengan mengekspornya ke format ZIP/CSV atau pulihkan data dari salinan cadangan.')}</p>
          </div>
        </div>
      </div>

      <div className="alert alert-warning" role="note" style={{ marginBottom: 16 }}>
        <div>
          <strong>{t('Ini bukan backup penuh.')}</strong>{' '}{t('Berkas ZIP hanya berisi router, paket, staf, pelanggan, tagihan, dan pengeluaran. Yang tidak ikut antara lain voucher hotspot, mitra, payroll, inventaris, tiket, riwayat pembayaran, data OLT/ODP, dan pengaturan ISP. Untuk pindah server atau pemulihan bencana, cadangkan database, folder bukti transfer, sesi WhatsApp, dan berkas')}
          <code>{' '}{t('.env')}{' '}</code>{' '}{t('di server (panduan deployment, bagian 8.1).')}
        </div>
      </div>

      {/* Premium Tabs */}
      <div className="card" style={{ padding: 6, display: 'inline-flex', flexDirection: 'row', gap: 4, background: 'var(--bg-card)' }}>
        <button
          onClick={() => setActiveTab('export')}
          className={`btn btn-sm ${activeTab === 'export' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ gap: 6 }}
        >
          <Download size={14} />
          {t('Ekspor Data (Backup)')}
        </button>
        <button
          onClick={() => setActiveTab('restore')}
          className={`btn btn-sm ${activeTab === 'restore' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ gap: 6 }}
        >
          <Upload size={14} />
          {t('Impor Data (Restore)')}
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`btn btn-sm ${activeTab === 'history' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ gap: 6 }}
        >
          <History size={14} />
          {t('Riwayat Backup & Log')}
        </button>
      </div>

      {/* Tab Contents */}
      <div className="space-y-5">
        {activeTab === 'export' && <ExportTab />}
        {activeTab === 'restore' && <RestoreTab />}
        {activeTab === 'history' && <BackupHistory />}
      </div>
    </div>
  );
}
