'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { useState, useEffect } from 'react';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface RegisterModalProps {
  oltId: string;
  prefillSn: string;
  prefillPon: string;
  onClose: () => void;
  onSuccess: () => void;
}

interface Customer {
  id: string;
  name: string;
  pppoeUser: string;
  phone: string;
}

export default function RegisterModal({ oltId, prefillSn, prefillPon, onClose, onSuccess }: RegisterModalProps) {
  const { t } = useLanguage();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    sn: prefillSn,
    ponPort: prefillPon,
    onuId: '',
    onuType: 'F609',
    vlan: '100',
    lineProfile: 'default',
    srvProfile: 'default',
    customerId: '',
  });

  useEffect(() => {
    async function loadCustomers() {
      try {
        const res = await apiFetch('/api/customers');
        if (res.ok) {
          const data = await res.json();
          setCustomers(data);
        }
      } catch (err) {
        console.error('Failed to load customers:', err);
      } finally {
        setLoadingCustomers(false);
      }
    }
    loadCustomers();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/olt/${oltId}/ont`, {
        method: 'POST',
        body: JSON.stringify({
          sn: form.sn,
          ponPort: form.ponPort,
          onuId: parseInt(form.onuId),
          onuType: form.onuType,
          vlan: parseInt(form.vlan),
          lineProfile: form.lineProfile || undefined,
          srvProfile: form.srvProfile || undefined,
          customerId: form.customerId || undefined,
        }),
      });

      if (res.ok) {
        onSuccess();
      } else {
        const data = await res.json();
        setError(t(data.error || 'Gagal meregistrasikan ONT pada OLT perangkat fisik'));
      }
    } catch (err) {
      setError(errorMessage(err) || t('Terjadi kesalahan sistem.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px', width: '90%' }}>
        <div className="modal-header">
          <h3>{t('Provisioning & Registrasi ONT Baru')}</h3>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {error && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(239, 68, 68, 0.1)',
                color: 'var(--danger)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                fontSize: '13px'
              }}>
                ⚠️ {t(error)}
              </div>
            )}

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">{t('Serial Number (SN) *')}</label>
                <input className="form-input" value={form.sn} disabled style={{ background: 'rgba(255,255,255,0.05)' }} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('PON Port *')}</label>
                <input className="form-input" value={form.ponPort} disabled style={{ background: 'rgba(255,255,255,0.05)' }} />
              </div>
            </div>

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">{t('ONU ID *')}</label>
                <input className="form-input" type="number" required value={form.onuId} onChange={e => setForm({ ...form, onuId: e.target.value })} placeholder={t('Contoh: 1, 2, 3...')} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('ONU Type *')}</label>
                <select className="form-select" value={form.onuType} onChange={e => setForm({ ...form, onuType: e.target.value })}>
                  <option value="F609">{t('ZTE F609')}</option>
                  <option value="F660">{t('ZTE F660')}</option>
                  <option value="F641">{t('ZTE F641 (Bridge Only)')}</option>
                  <option value="HG8245H">{t('Huawei HG8245H')}</option>
                  <option value="Generic">{t('Generic GPON ONU')}</option>
                </select>
              </div>
            </div>

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">{t('VLAN Tag *')}</label>
                <input className="form-input" type="number" required value={form.vlan} onChange={e => setForm({ ...form, vlan: e.target.value })} placeholder={'100'} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('Line Profile')}</label>
                <input className="form-input" value={form.lineProfile} onChange={e => setForm({ ...form, lineProfile: e.target.value })} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">{t('Service Profile')}</label>
              <input className="form-input" value={form.srvProfile} onChange={e => setForm({ ...form, srvProfile: e.target.value })} />
            </div>

            <div className="form-group">
              <label className="form-label">{t('Petakan ke Pelanggan (PPPoE)')}</label>
              {loadingCustomers ? (
                <div className="text-sm text-muted">{t('Memuat daftar pelanggan...')}</div>
              ) : (
                <select className="form-select" value={form.customerId} onChange={e => setForm({ ...form, customerId: e.target.value })}>
                  <option value="">{t('-- Tanpa Pelanggan (Hanya Registrasi Fisik) --')}</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pppoeUser || t('Hotspot/No PPPoE User')})
                    </option>
                  ))}
                </select>
              )}
              <p className="text-sm text-muted" style={{ marginTop: '4px', fontSize: '11px' }}>
                {t('Menghubungkan ONT dengan profil pelanggan mempermudah pemantauan redaman/optical power langsung dari data pelanggan.')}
              </p>
            </div>
          </div>
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>{t('Batal')}</button>
            <button type="submit" className="btn btn-primary" disabled={submitting || !form.onuId}>
              {submitting ? t('Meregistrasi...') : t('⚡ Registrasi & Provisioning')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
