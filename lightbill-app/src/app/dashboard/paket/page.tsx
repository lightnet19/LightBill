'use client';
import MoneyInput from '@/components/MoneyInput';
import { money, moneySymbol, rupiahDefault } from '@/lib/isp-money';
import { useEffect, useState, useCallback, useEffectEvent, useRef } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

interface Package {
  id: string;
  name: string;
  speed: string;
  price: number;
  profileName: string;
  type: string;
  validDays: number;
  sharedUsers: number;
  fupLimit: number | null;
  fupRateLimit: string | null;
  description: string | null;
  isActive: boolean;
  macLock: boolean;
  _count?: {
    customers: number;
  };
}

export default function PaketPage() {
  const [packages, setPackages] = useState<Package[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Package | null>(null);
  const [form, setForm] = useState({
    name: '',
    speed: '',
    price: rupiahDefault(100000),
    profileName: '',
    type: 'pppoe',
    validDays: 30,
    sharedUsers: 1,
    fupLimit: '' as string | number,
    fupRateLimit: '',
    description: '',
    isActive: true,
    macLock: false,
  });

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/packages');
      if (res.ok) {
        setPackages(await res.json());
      }
    } catch (err) {
      console.error('Gagal memuat paket:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      speed: '10 Mbps',
      price: rupiahDefault(100000),
      profileName: 'profile-10m',
      type: 'pppoe',
      validDays: 30,
      sharedUsers: 1,
      fupLimit: '',
      fupRateLimit: '',
      description: '',
      isActive: true,
      macLock: false,
    });
    setShowModal(true);
  };

  const openEdit = (p: Package) => {
    setEditing(p);
    setForm({
      name: p.name,
      speed: p.speed,
      price: p.price,
      profileName: p.profileName,
      type: p.type,
      validDays: p.validDays,
      sharedUsers: p.sharedUsers,
      fupLimit: p.fupLimit !== null ? p.fupLimit : '',
      fupRateLimit: p.fupRateLimit ?? '',
      description: p.description || '',
      isActive: p.isActive,
      macLock: p.macLock ?? false,
    });
    setShowModal(true);
  };

  // A second click would save twice.
  const busy = useRef(false);
  const handleSave = async () => {
    if (busy.current) return;
    const users = editing?._count?.customers ?? 0;
    if (editing && users > 0 && (form.profileName !== editing.profileName || form.speed !== editing.speed)
      && !confirm(`${users} pelanggan memakai paket ini. Perubahan profil (atau kecepatan, di router RADIUS) diterapkan otomatis dan bertahap; koneksi pelanggan aktif tersambung ulang sebentar. Lanjutkan?`)) return;
    busy.current = true;
    try {
      const method = editing ? 'PUT' : 'POST';
      const body = editing ? { ...form, id: editing.id } : form;
      const res = await apiFetch('/api/packages', {
        method,
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const { customersToSync } = await res.json();
        setShowModal(false);
        loadPackages();
        if (customersToSync > 0) alert(`Paket tersimpan. ${customersToSync} pelanggan aktif akan disesuaikan otomatis di router secara bertahap.`);
      } else {
        const data = await res.json();
        alert(`Gagal menyimpan paket: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch (err) {
      alert(`Gagal menyimpan: ${errorMessage(err)}`);
    } finally {
      busy.current = false;
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Hapus paket "${name}"? Pelanggan yang saat ini menggunakan paket ini mungkin perlu disesuaikan kembali.`)) return;
    try {
      const res = await apiFetch('/api/packages', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        loadPackages();
      } else {
        const data = await res.json();
        alert(`Gagal menghapus: ${data.error || 'Terjadi kesalahan'}`);
      }
    } catch (err) {
      alert(`Gagal menghapus: ${errorMessage(err)}`);
    }
  };

  // Filter packages based on search query and type filter
  const filteredPackages = packages.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) || 
                          p.profileName.toLowerCase().includes(search.toLowerCase()) ||
                          p.speed.toLowerCase().includes(search.toLowerCase());
    const matchesType = filterType === '' || p.type === filterType;
    return matchesSearch && matchesType;
  });

  const stats = {
    total: packages.length,
    pppoe: packages.filter(p => p.type === 'pppoe').length,
    hotspot: packages.filter(p => p.type === 'hotspot').length,
    inactive: packages.filter(p => !p.isActive).length,
  };

  const reloadOnLoadPackages = useEffectEvent(() => {
    loadPackages();
  });
  useEffect(() => afterEffect(reloadOnLoadPackages), [loadPackages]);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* KPI Cards */}
      <div className="kpi-grid">
        {[
          { label: 'Total Paket', value: stats.total, color: 'var(--primary)', icon: '📦' },
          { label: 'PPPoE Profile', value: stats.pppoe, color: 'var(--success)', icon: '🌐' },
          { label: 'Hotspot / Voucher', value: stats.hotspot, color: 'var(--info)', icon: '📶' },
          { label: 'Paket Nonaktif', value: stats.inactive, color: 'var(--danger)', icon: '🚫' },
        ].map(s => (
          <div className="kpi-card" key={s.label} style={{ '--kpi-color': s.color, padding: '16px 20px' } as React.CSSProperties}>
            <div className="kpi-info" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div>
                <div className="kpi-label">{s.label}</div>
                <div className="kpi-value" style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px' }}>{s.value}</div>
              </div>
              <div style={{ fontSize: '28px', opacity: 0.8 }}>{s.icon}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="toolbar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
        <div className="toolbar-search" style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
          <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
          <input
            className="form-input"
            placeholder="Cari nama paket, speed, profile..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ paddingLeft: '36px', width: '100%' }}
          />
        </div>
        <select
          className="form-select"
          style={{ width: '180px' }}
          value={filterType}
          onChange={e => setFilterType(e.target.value)}
        >
          <option value="">Semua Tipe</option>
          <option value="pppoe">PPPoE (Rumahan)</option>
          <option value="hotspot">Hotspot (Voucher)</option>
          <option value="dhcp">DHCP / Static</option>
        </select>
        <button className="btn btn-primary" onClick={openAdd}>+ Tambah Paket</button>
      </div>

      {/* Package List Table */}
      {loading ? (
        <div className="text-center text-muted" style={{ padding: '80px' }}>Memuat data paket...</div>
      ) : filteredPackages.length === 0 ? (
        <div className="card text-center text-muted" style={{ padding: '60px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>📦</div>
          <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>Belum Ada Paket Layanan</div>
          <p className="text-sm" style={{ margin: '8px 0 16px 0' }}>Buat konfigurasi paket internet untuk dihubungkan ke profile MikroTik Anda.</p>
          <button className="btn btn-primary btn-sm" onClick={openAdd} style={{ margin: '0 auto' }}>+ Buat Paket Sekarang</button>
        </div>
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nama Paket</th>
                <th>Tipe</th>
                <th>Kecepatan</th>
                <th>Tarif / Harga</th>
                <th>MikroTik Profile</th>
                <th>Masa Aktif</th>
                <th>Batas User</th>
                <th>FUP Limit</th>
                <th>Status</th>
                <th>Pelanggan</th>
                <th style={{ width: '80px' }}></th>
              </tr>
            </thead>
            <tbody>
              {filteredPackages.map(p => (
                <tr key={p.id} className={!p.isActive ? 'opacity-60' : ''}>
                  <td>
                    <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{p.name}</div>
                    {p.description && <div className="text-xs text-muted" style={{ marginTop: '2px' }}>{p.description}</div>}
                  </td>
                  <td>
                    <span className={`badge badge-${p.type === 'pppoe' ? 'online' : p.type === 'hotspot' ? 'warning' : 'info'}`} style={{ textTransform: 'uppercase', fontSize: '10px', fontWeight: 'bold' }}>
                      {p.type}
                    </span>
                    {p.type === 'hotspot' && p.macLock && (
                      <span className="badge badge-nonaktif" style={{ marginLeft: '4px', fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase' }} title="MAC Lock Aktif">
                        🔒 Lock
                      </span>
                    )}
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600 }}>{p.speed}</td>
                  <td style={{ fontWeight: 700, color: 'var(--success)' }}>{money(p.price)}</td>
                  <td>
                    <code style={{ background: 'rgba(255,255,255,0.06)', padding: '3px 8px', borderRadius: '4px', fontSize: '12px', border: '1px solid var(--border)' }}>
                      {p.profileName}
                    </code>
                  </td>
                  <td className="text-sm">{p.validDays} Hari</td>
                  <td className="text-sm">{p.sharedUsers} User</td>
                  <td className="text-sm">
                    {p.fupLimit ? (
                      <span style={{ fontWeight: 600, color: 'var(--warning-text)' }}>{p.fupLimit} GB</span>
                    ) : (
                      <span className="text-muted">Unlimited</span>
                    )}
                  </td>
                  <td>
                    <span className={`badge badge-${p.isActive ? 'active' : 'nonaktif'}`}>
                      <span className="badge-dot" />{p.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-warning" style={{ fontSize: '11px', color: 'var(--warning-text)' }}>
                      👥 {p._count?.customers || 0} Pelanggan
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => openEdit(p)} title="Edit Paket">✏️</button>
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => handleDelete(p.id, p.name)} title="Hapus Paket" disabled={p._count?.customers ? p._count.customers > 0 : false}>🗑️</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px', width: '90%' }}>
            <div className="modal-header">
              <h3>{editing ? 'Edit Paket Layanan' : 'Tambah Paket Layanan'}</h3>
              <button className="modal-close" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Nama Paket *</label>
                  <input
                    className="form-input"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    placeholder="Contoh: Paket Family 20M"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Tipe Layanan *</label>
                  <select
                    className="form-select"
                    value={form.type}
                    onChange={e => setForm({ ...form, type: e.target.value })}
                  >
                    <option value="pppoe">PPPoE (Rumahan)</option>
                    <option value="hotspot">Hotspot (Voucher)</option>
                    <option value="dhcp">DHCP / Static</option>
                  </select>
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Kecepatan (Bandwidth) *</label>
                  <input
                    className="form-input"
                    value={form.speed}
                    onChange={e => setForm({ ...form, speed: e.target.value })}
                    placeholder="Contoh: 20 Mbps atau 10M/10M"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Harga Bulanan / Tarif ({moneySymbol()}) *</label>
                  <MoneyInput
                    className="form-input"
                    value={form.price}
                    onChange={amount => setForm({ ...form, price: Number(amount) })}
                    placeholder="Contoh: 150000"
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Nama Profile MikroTik *</label>
                  <input
                    className="form-input"
                    value={form.profileName}
                    onChange={e => setForm({ ...form, profileName: e.target.value })}
                    placeholder="Sesuaikan dengan profile di Winbox"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Masa Aktif (Hari) *</label>
                  <input
                    className="form-input"
                    type="number"
                    value={form.validDays}
                    onChange={e => setForm({ ...form, validDays: parseInt(e.target.value) || 30 })}
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Shared Users (Batas User)</label>
                  <input
                    className="form-input"
                    type="number"
                    value={form.sharedUsers}
                    onChange={e => setForm({ ...form, sharedUsers: parseInt(e.target.value) || 1 })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">FUP Limit (GB)</label>
                  <input
                    className="form-input"
                    type="number"
                    value={form.fupLimit}
                    onChange={e => setForm({ ...form, fupLimit: e.target.value === '' ? '' : parseInt(e.target.value) || 0 })}
                    placeholder="Kosongkan jika Unlimited"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Kecepatan Setelah FUP (router RADIUS)</label>
                  <input
                    className="form-input"
                    value={form.fupRateLimit}
                    onChange={e => setForm({ ...form, fupRateLimit: e.target.value })}
                    placeholder="Contoh: 2M/2M"
                  />
                </div>
              </div>

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">Status Paket</label>
                  <select
                    className="form-select"
                    value={form.isActive ? 'aktif' : 'nonaktif'}
                    onChange={e => setForm({ ...form, isActive: e.target.value === 'aktif' })}
                  >
                    <option value="aktif">Aktif</option>
                    <option value="nonaktif">Nonaktif</option>
                  </select>
                </div>
                {form.type === 'hotspot' ? (
                  <div className="form-group" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '100%', paddingTop: '16px' }}>
                    <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={form.macLock}
                        onChange={e => setForm({ ...form, macLock: e.target.checked })}
                        style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
                      />
                      <span>🔒 Wajibkan MAC Lock</span>
                    </label>
                    <span className="text-xs text-muted" style={{ marginTop: '4px' }}>Mengunci voucher ke perangkat pertama yang login.</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', fontSize: '11px', color: 'var(--muted)', marginTop: '20px' }}>
                    <span>* Kosongkan FUP Limit jika paket tidak membatasi kuota bulanan.</span>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Deskripsi Paket</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '60px', resize: 'vertical' }}
                  value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  placeholder="Keterangan tambahan atau rincian layanan..."
                />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>Batal</button>
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!form.name || !form.speed || !form.profileName || form.price <= 0}
              >
                {editing ? 'Simpan Perubahan' : 'Buat Paket'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
