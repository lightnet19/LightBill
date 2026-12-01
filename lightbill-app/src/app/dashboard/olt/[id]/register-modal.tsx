'use client';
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
        setError(data.error || 'Gagal meregistrasikan ONT pada OLT perangkat fisik');
      }
    } catch (err) {
      setError(errorMessage(err) || 'Terjadi kesalahan sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px', width: '90%' }}>
        <div className="modal-header">
          <h3>Provisioning & Registrasi ONT Baru</h3>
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
                ⚠️ {error}
              </div>
            )}

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">Serial Number (SN) *</label>
                <input className="form-input" value={form.sn} disabled style={{ background: 'rgba(255,255,255,0.05)' }} />
              </div>
              <div className="form-group">
                <label className="form-label">PON Port *</label>
                <input className="form-input" value={form.ponPort} disabled style={{ background: 'rgba(255,255,255,0.05)' }} />
              </div>
            </div>

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">ONU ID *</label>
                <input className="form-input" type="number" required value={form.onuId} onChange={e => setForm({ ...form, onuId: e.target.value })} placeholder="Contoh: 1, 2, 3..." />
              </div>
              <div className="form-group">
                <label className="form-label">ONU Type *</label>
                <select className="form-select" value={form.onuType} onChange={e => setForm({ ...form, onuType: e.target.value })}>
                  <option value="F609">ZTE F609</option>
                  <option value="F660">ZTE F660</option>
                  <option value="F641">ZTE F641 (Bridge Only)</option>
                  <option value="HG8245H">Huawei HG8245H</option>
                  <option value="Generic">Generic GPON ONU</option>
                </select>
              </div>
            </div>

            <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="form-group">
                <label className="form-label">VLAN Tag *</label>
                <input className="form-input" type="number" required value={form.vlan} onChange={e => setForm({ ...form, vlan: e.target.value })} placeholder="100" />
              </div>
              <div className="form-group">
                <label className="form-label">Line Profile</label>
                <input className="form-input" value={form.lineProfile} onChange={e => setForm({ ...form, lineProfile: e.target.value })} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Service Profile</label>
              <input className="form-input" value={form.srvProfile} onChange={e => setForm({ ...form, srvProfile: e.target.value })} />
            </div>

            <div className="form-group">
              <label className="form-label">Petakan ke Pelanggan (PPPoE)</label>
              {loadingCustomers ? (
                <div className="text-sm text-muted">Memuat daftar pelanggan...</div>
              ) : (
                <select className="form-select" value={form.customerId} onChange={e => setForm({ ...form, customerId: e.target.value })}>
                  <option value="">-- Tanpa Pelanggan (Hanya Registrasi Fisik) --</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pppoeUser || 'Hotspot/No PPPoE User'})
                    </option>
                  ))}
                </select>
              )}
              <p className="text-sm text-muted" style={{ marginTop: '4px', fontSize: '11px' }}>
                Menghubungkan ONT dengan profil pelanggan mempermudah pemantauan redaman/optical power langsung dari data pelanggan.
              </p>
            </div>
          </div>
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={submitting || !form.onuId}>
              {submitting ? 'Meregistrasi...' : '⚡ Registrasi & Provisioning'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
