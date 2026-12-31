'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { ispCountry } from '@/lib/isp-money';
import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatDateTime, timeAgo, getUser } from '@/lib/api';
import { invoiceCode } from '@/lib/codes';
import { formatPeriod } from '@/lib/i18n';
import { waNumber } from '@/lib/phone-format';
import AuthImage, { useAuthorizedImage } from '@/components/AuthImage';
import { errorMessage } from '@/lib/errors';
import { phoneIncludes } from '@/lib/phone-search';

interface Customer {
  id: string;
  name: string;
  phone: string;
  pppoeUser: string | null;
}

interface Invoice {
  id: string;
  amount: number;
  period: string;
  status: string;
}

interface Verification {
  id: string;
  imageUrl: string;
  senderPhone: string;
  extractedText: string | null;
  amount: number | null;
  status: string; // pending, approved, rejected
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  customer: Customer;
  invoice: Invoice | null;
  /** All bills this receipt pays, tax and fees included. */
  billTotal: number | null;
  verifiedBy: {
    name: string;
    role: string;
  } | null;
}

export default function VerificationPage() {
  const { lang, t, money } = useLanguage();
  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [notes, setNotes] = useState('');
  const [user, setUser] = useState<{ name: string; role: string; id: string } | null>(null);
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/finance/verifikasi');
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setVerifications(data.verifications || []);
        }
      }
    } catch (error) {
      console.error('Failed to load manual verifications:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (action: 'approve' | 'reject') => {
    if (!selectedId) return;
    
    if (action === 'reject' && !notes.trim()) {
      alert(t('⚠️ Mohon masukkan alasan penolakan pada kolom Catatan / Alasan Penolakan!'));
      return;
    }

    if (!confirm(t(action === 'approve' ? 'Apakah Anda yakin ingin menyetujui bukti pembayaran ini?' : 'Apakah Anda yakin ingin menolak bukti pembayaran ini?'))) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/finance/verifikasi', {
        method: 'POST',
        body: JSON.stringify({
          verificationId: selectedId,
          action,
          notes: notes.trim()
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert(t(data.message || ''));
        setNotes('');
        setSelectedId(null);
        await loadData();
      } else {
        alert(t('❌ Gagal: {sistem}', { sistem: t(data.error || 'Terjadi kesalahan sistem.') }));
      }
    } catch (err) {
      alert(t('❌ Error: {err}', { err: t(errorMessage(err)) || String(err) }));
    } finally {
      setSubmitting(false);
    }
  };

  const selectedItem = verifications.find(v => v.id === selectedId);
  const selectedImageUrl = useAuthorizedImage(selectedItem?.imageUrl);

  // Filters
  const filteredVerifications = verifications.filter(v => {
    // Tab filter
    if (activeTab !== 'all' && v.status !== activeTab) return false;

    // Search query filter
    if (searchTerm.trim() !== '') {
      const query = searchTerm.toLowerCase();
      const nameMatch = v.customer?.name?.toLowerCase().includes(query);
      const invoiceMatch = v.invoice && invoiceCode(v.invoice.id).toLowerCase().includes(query);
      const phoneMatch = phoneIncludes(v.senderPhone, query, ispCountry());
      const amountMatch = v.amount?.toString().includes(query) || v.billTotal?.toString().includes(query);
      return nameMatch || invoiceMatch || phoneMatch || amountMatch;
    }

    return true;
  });

  const countByStatus = (status: 'pending' | 'approved' | 'rejected') => {
    return verifications.filter(v => v.status === status).length;
  };

  const isReadOnly = user?.role === 'teknisi';

  const loadOnMount = useEffectEvent(() => {
    setUser(getUser());
    loadData();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Header Area */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--foreground)' }}>{t('📑 Verifikasi Bukti Bayar Manual')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            {t('Tinjau bukti transfer manual dari WhatsApp, lakukan verifikasi nominal secara real-time dengan OCR, dan aktifkan layanan internet pelanggan secara otomatis.')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-ghost" onClick={loadData} disabled={loading}>{t('🔄 Segarkan Data')}</button>
        </div>
      </div>

      {/* Access Role Notice Banner */}
      {isReadOnly && (
        <div className="card" style={{ 
          background: 'rgba(59, 130, 246, 0.1)', 
          borderLeft: '4px solid var(--info)', 
          padding: '12px 18px', 
          borderRadius: 'var(--radius-md)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px'
        }}>
          <span style={{ fontSize: '20px' }}>🛡️</span>
          <div>
            <div style={{ fontWeight: 'bold', fontSize: '13px', color: 'hsl(var(--clr-foreground))' }}>{t('Akses Terbatas: Mode Lihat-Saja (Read-Only)')}</div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('Akun Anda memiliki peran Teknisi. Anda hanya dapat melihat bukti transfer yang dikirim pelanggan, persetujuan dan penolakan hanya dapat dilakukan oleh Admin atau Kasir.')}</div>
          </div>
        </div>
      )}

      {/* Main Grid: Left List (40%) and Right Detail (60%) */}
      <div style={{ display: 'grid', gridTemplateColumns: '4.5fr 7.5fr', gap: '24px' }}>
        
        {/* LEFT COLUMN: Queue & Lists */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Tab Selector */}
          <div className="card" style={{ padding: '12px' }}>
            <div style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', marginBottom: '12px', gap: '4px' }}>
              <button 
                onClick={() => { setActiveTab('pending'); setSelectedId(null); }} 
                className={`tab-btn ${activeTab === 'pending' ? 'active' : ''}`}
                style={{ flex: 1, padding: '8px 4px', fontSize: '12px', position: 'relative' }}
              >
                {t('Tertunda ({n})', { n: countByStatus('pending') })}
                {countByStatus('pending') > 0 && (
                  <span style={{ 
                    position: 'absolute', top: '2px', right: '2px', 
                    background: 'var(--danger)', color: 'white', 
                    fontSize: '9px', fontWeight: 'bold', padding: '1px 5px', borderRadius: '10px' 
                  }}>
                    {countByStatus('pending')}
                  </span>
                )}
              </button>
              <button 
                onClick={() => { setActiveTab('approved'); setSelectedId(null); }} 
                className={`tab-btn ${activeTab === 'approved' ? 'active' : ''}`}
                style={{ flex: 1, padding: '8px 4px', fontSize: '12px' }}
              >{t('Disetujui ({approved})', { approved: countByStatus('approved') })}</button>
              <button 
                onClick={() => { setActiveTab('rejected'); setSelectedId(null); }} 
                className={`tab-btn ${activeTab === 'rejected' ? 'active' : ''}`}
                style={{ flex: 1, padding: '8px 4px', fontSize: '12px' }}
              >{t('Ditolak ({rejected})', { rejected: countByStatus('rejected') })}</button>
              <button 
                onClick={() => { setActiveTab('all'); setSelectedId(null); }} 
                className={`tab-btn ${activeTab === 'all' ? 'active' : ''}`}
                style={{ flex: 1, padding: '8px 4px', fontSize: '12px' }}
              >
                {t('Semua')}
              </button>
            </div>

            {/* Search Input */}
            <div className="toolbar-search" style={{ width: '100%' }}>
              <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
              <input 
                type="text" 
                className="form-input" 
                placeholder={t('Cari pelanggan / nomor invoice / telp...')} 
                value={searchTerm} 
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '34px', fontSize: '12px' }}
              />
            </div>
          </div>

          {/* Verification Cards List */}
          <div className="card" style={{ flex: 1, minHeight: '400px', display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', overflowY: 'auto', maxHeight: '600px' }}>
            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, gap: '12px', color: 'var(--text-muted)' }}>
                <div className="spinner" style={{ width: '32px', height: '32px', border: '3px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                <div style={{ fontSize: '12px' }}>{t('Memuat antrean bukti transfer...')}</div>
              </div>
            ) : filteredVerifications.length === 0 ? (
              <div className="empty-state" style={{ padding: '60px 20px' }}>
                <span style={{ fontSize: '40px', display: 'block', marginBottom: '12px', opacity: 0.3 }}>📂</span>
                <h4 style={{ margin: '0 0 4px 0', color: 'var(--text-secondary)' }}>{t('Antrean Kosong')}</h4>
                <p style={{ margin: 0, fontSize: '12px' }}>{t('Tidak ada antrean pembayaran yang sesuai.')}</p>
              </div>
            ) : (
              filteredVerifications.map((item) => {
                const isSelected = item.id === selectedId;
                const statusColor = item.status === 'approved' ? 'var(--success)' : item.status === 'rejected' ? 'var(--danger)' : 'var(--warning)';
                const displayAmount = item.amount || item.billTotal || 0;

                return (
                  <div 
                    key={item.id} 
                    onClick={() => { setSelectedId(item.id); setNotes(item.notes || ''); }}
                    style={{ 
                      padding: '14px', 
                      borderRadius: 'var(--radius-md)', 
                      background: isSelected ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-card-hover)', 
                      border: isSelected ? '1px solid var(--primary)' : '1px solid var(--glass-border)', 
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                    className="verification-list-item"
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px', color: 'hsl(var(--clr-foreground))' }}>
                        👤 {item.customer?.name || t('Pelanggan Lama')}
                      </span>
                      <span style={{ 
                        fontSize: '9px', 
                        fontWeight: 'bold', 
                        padding: '2px 8px', 
                        borderRadius: '10px', 
                        background: `${statusColor}22`, 
                        color: statusColor,
                        textTransform: 'uppercase'
                      }}>
                        {t(item.status)}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' }}>
                      <span>📱 {item.senderPhone}</span>
                      <span>💰 {money(displayAmount)}</span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: 'var(--text-muted)', paddingTop: '4px', borderTop: '1px dashed var(--border-color)' }}>
                      <span>📄 {item.invoice ? invoiceCode(item.invoice.id) : t('Tanpa Invoice')}</span>
                      <span>⏱️ {timeAgo(item.createdAt, lang)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Detail Peninjauan */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {!selectedItem ? (
            <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '500px', gap: '16px', textAlign: 'center', padding: '40px' }}>
              <div style={{ width: '80px', height: '80px', borderRadius: '50%', background: 'var(--primary-glow)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '40px', color: 'var(--primary)', lineHeight: '80px', paddingLeft: '20px' }}>🔔</div>
              <div>
                <h3 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 800 }}>{t('Pilih Bukti Transfer untuk Divalidasi')}</h3>
                <p className="text-sm text-muted" style={{ margin: 0, maxWidth: '320px' }}>
                  {t('Klik salah satu item di daftar sebelah kiri untuk memverifikasi resi pembayaran, melihat analisis teks OCR, dan melakukan eksekusi persetujuan.')}
                </p>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} className="animate-in">
              {/* Split Screen Workspace for selected Verification */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.1fr', gap: '20px' }}>
                
                {/* 1. Preview Resi / Gambar Bukti Bayar */}
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px', alignSelf: 'start' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800 }}>{t('🖼️ Berkas Bukti Transfer')}</h3>
                    <button 
                      className="btn btn-ghost btn-sm" 
                      onClick={() => setFullscreenImage(selectedItem.imageUrl)}
                      style={{ padding: '4px 8px', fontSize: '11px' }}
                    >
                      {t('🔍 Perbesar')}
                    </button>
                  </div>

                  <div style={{ 
                    position: 'relative', 
                    width: '100%', 
                    height: '320px', 
                    borderRadius: 'var(--radius-md)', 
                    background: '#090d16', 
                    border: '1px solid var(--border-color)',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <AuthImage 
                      src={selectedItem.imageUrl} 
                      alt={t('Resi Transfer Pelanggan')} 
                      style={{ 
                        maxWidth: '100%', 
                        maxHeight: '100%', 
                        objectFit: 'contain',
                        cursor: 'zoom-in',
                        transition: 'transform 0.3s ease'
                      }}
                      onClick={() => setFullscreenImage(selectedItem.imageUrl)}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <a 
                      href={selectedImageUrl ?? '#'} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="btn btn-ghost btn-sm" 
                      style={{ flex: 1, fontSize: '11px', textAlign: 'center' }}
                    >
                      {t('🔗 Buka di Tab Baru')}
                    </a>
                  </div>
                </div>

                {/* 2. Informasi Transaksi & Hasil OCR */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  
                  {/* Customer and Invoice Details */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', color: 'var(--primary)' }}>{t('👤 Rincian Akun & Layanan')}</h3>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Nama Pelanggan:')}</span>
                        <span style={{ fontWeight: 'bold' }}>{selectedItem.customer?.name}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Nomor WhatsApp:')}</span>
                        <a 
                          href={`https://wa.me/${waNumber(selectedItem.senderPhone, ispCountry())}`} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          style={{ fontWeight: 'bold', color: 'var(--success)', textDecoration: 'underline' }}
                        >
                          💬 {selectedItem.senderPhone}
                        </a>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('MikroTik PPPoE:')}</span>
                        <span style={{ fontFamily: 'monospace', background: 'rgba(255,255,255,0.05)', padding: '2px 6px', borderRadius: '4px', fontSize: '12px' }}>
                          {selectedItem.customer?.pppoeUser || t('Tidak Ditemukan / Hotspot')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '10px' }}>
                        <span className="text-muted">{t('Kode Invoice:')}</span>
                        <span style={{ fontWeight: 'bold', color: 'var(--foreground)' }}>
                          {selectedItem.invoice ? invoiceCode(selectedItem.invoice.id) : t('Tanpa Invoice')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Total Tagihan:')}</span>
                        <span style={{ fontWeight: 800, fontSize: '14px', color: 'var(--foreground)' }}>
                          {selectedItem.billTotal !== null ? money(selectedItem.billTotal) : '-'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Periode Tagihan:')}</span>
                        <span style={{ fontSize: '12px', fontWeight: '500' }}>
                          {selectedItem.invoice ? formatPeriod(selectedItem.invoice.period, lang) : '-'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* OCR AI Analysis Panel */}
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-card-hover)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '16px' }}>🤖</span>
                      <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 800 }}>{t('Analisis Pemindai Resi (OCR)')}</h3>
                    </div>

                    {selectedItem.amount ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(255, 255, 255, 0.04)', padding: '10px', borderRadius: '6px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('Nominal Diekstraksi:')}</span>
                          <span style={{ fontWeight: 900, color: 'var(--warning)', fontSize: '15px' }}>
                            {money(selectedItem.amount)}
                          </span>
                        </div>

                        {selectedItem.billTotal !== null && selectedItem.amount === selectedItem.billTotal ? (
                          <div style={{ background: 'var(--success-bg)', color: 'var(--success)', fontSize: '11px', padding: '8px 12px', borderRadius: '6px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {t('✅ Nominal sama dengan total tagihan. Cocokkan dengan foto resi.')}
                          </div>
                        ) : (
                          <div style={{ background: 'var(--warning-bg)', color: 'var(--warning)', fontSize: '11px', padding: '8px 12px', borderRadius: '6px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {t('⚠️ Nominal berbeda / tidak cocok dengan invoice! Harap periksa manual.')}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ background: 'rgba(239, 68, 68, 0.08)', color: 'var(--danger)', fontSize: '11px', padding: '10px 12px', borderRadius: '6px', lineHeight: '1.4' }}>
                        {t('❌ Nominal transfer tidak terdeteksi oleh OCR Engine. Kemungkinan gambar miring, buram, atau format bukti transfer tidak didukung. Harap lakukan validasi visual pada foto resi.')}
                      </div>
                    )}

                    {selectedItem.extractedText && (
                      <details style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}>
                        <summary style={{ padding: '2px 0', fontWeight: 'bold' }}>{t('Lihat Teks Mentah Hasil Pemindaian')}</summary>
                        <div style={{ 
                          maxHeight: '100px', 
                          overflowY: 'auto', 
                          fontFamily: 'monospace', 
                          background: 'rgba(0,0,0,0.3)', 
                          padding: '8px', 
                          borderRadius: '4px',
                          marginTop: '6px',
                          whiteSpace: 'pre-wrap'
                        }}>
                          {selectedItem.extractedText}
                        </div>
                      </details>
                    )}
                  </div>

                </div>

              </div>

              {/* 3. Action Panel: Catatan Operator & Tombol Eksekusi */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {selectedItem.status === 'pending' ? (
                  <>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800 }}>{t('⚡ Tindakan Peninjauan Operator')}</h3>
                    
                    {isReadOnly ? (
                      <div style={{ background: 'rgba(255,255,255,0.03)', padding: '14px', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-color)', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' }}>
                        {t('🔒 Anda masuk dengan hak akses Teknisi. Tombol persetujuan dinonaktifkan.')}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">{t('Catatan Verifikasi / Alasan Penolakan (Wajib diisi jika ditolak):')}</label>
                          <textarea 
                            className="form-input" 
                            rows={3} 
                            placeholder={t('Tulis catatan internal atau alasan penolakan di sini...')} 
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            style={{ resize: 'none' }}
                          />
                        </div>

                        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', paddingTop: '6px' }}>
                          <button 
                            className="btn btn-ghost" 
                            onClick={() => handleAction('reject')}
                            disabled={submitting}
                            style={{ 
                              borderColor: 'var(--danger)', 
                              color: 'var(--danger)',
                              padding: '10px 24px'
                            }}
                          >
                            {submitting ? t('Memproses...') : t('❌ Tolak Bukti Transfer')}
                          </button>
                          
                          <button 
                            className="btn btn-primary" 
                            onClick={() => handleAction('approve')}
                            disabled={submitting}
                            style={{ 
                              background: 'var(--success)', 
                              borderColor: 'var(--success)',
                              color: 'white',
                              padding: '10px 28px'
                            }}
                          >
                            {submitting ? t('Mengaktifkan...') : t('✓ Setujui & Aktifkan Internet')}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  // Audit Logs for Completed Verifications
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--text-secondary)' }}>{t('📊 Log Riwayat Audit Bukti Bayar')}</h3>
                    <div style={{ 
                      background: 'rgba(255,255,255,0.03)', 
                      padding: '16px', 
                      borderRadius: 'var(--radius-md)', 
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      fontSize: '13px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Status Keputusan:')}</span>
                        <span style={{ 
                          fontWeight: 'bold', 
                          color: selectedItem.status === 'approved' ? 'var(--success)' : 'var(--danger)'
                        }}>
                          {selectedItem.status === 'approved' ? t('✅ DISETUJUI') : t('❌ DITOLAK')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span className="text-muted">{t('Waktu Eksekusi:')}</span>
                        <span style={{ fontWeight: '500' }}>{formatDateTime(selectedItem.updatedAt)}</span>
                      </div>
                      {selectedItem.verifiedBy && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span className="text-muted">{t('Petugas Pemeriksa:')}</span>
                          <span style={{ fontWeight: 'bold' }}>{selectedItem.verifiedBy.name} ({selectedItem.verifiedBy.role})</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '8px', marginTop: '4px' }}>
                        <span className="text-muted" style={{ fontWeight: 'bold', fontSize: '12px' }}>{t('Catatan Peninjauan:')}</span>
                        <p style={{ margin: 0, fontStyle: 'italic', color: 'hsl(var(--clr-foreground))', fontSize: '12px', lineHeight: '1.4' }}>
                          &quot;{selectedItem.notes || t('Tidak ada catatan peninjauan.')}&quot;
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}
        </div>

      </div>

      {/* FULLSCREEN IMAGE MODAL PORTAL */}
      {fullscreenImage && (
        <div 
          onClick={() => setFullscreenImage(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 5, 15, 0.95)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            cursor: 'zoom-out',
            animation: 'fadeIn 0.25s ease'
          }}
        >
          <button 
            onClick={() => setFullscreenImage(null)}
            style={{
              position: 'absolute',
              top: '24px',
              right: '24px',
              background: '#1e293b',
              border: 'none',
              color: 'white',
              fontSize: '24px',
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 4px 10px rgba(0,0,0,0.5)'
            }}
          >
            ×
          </button>
          <AuthImage 
            src={fullscreenImage} 
            alt={t('Bukti Transfer Penuh')} 
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain',
              borderRadius: '8px',
              boxShadow: '0 10px 40px rgba(0,0,0,0.8)'
            }}
          />
        </div>
      )}

      {/* Custom Global Spinner Keyframes & Styles */}
      <style jsx global>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

    </div>
  );
}
