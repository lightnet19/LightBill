'use client';
import { useEffect, useState } from 'react';
import { apiFetch, formatRupiah } from '@/lib/api';
import { PLANS, getPlanById } from '@/lib/plans';

export default function PlatformTenantsPage() {
  const [tenants, setTenants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedTenant, setSelectedTenant] = useState<any>(null);

  // Form states for manual registration
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    address: '',
    phone: '',
    adminName: '',
    adminEmail: '',
    adminUsername: '',
    adminPassword: '',
    plan: 'trial'
  });

  // Form states for edit limits / details
  const [editData, setEditData] = useState({
    name: '',
    address: '',
    phone: '',
    isActive: true,
    plan: 'trial',
    maxCustomers: 50,
    maxStaff: 3,
    maxRouters: 2,
    monthlyPrice: 0,
    status: 'active',
    trialEndsAt: '',
    currentPeriodEnd: '',
    resetOwnerPassword: ''
  });

  async function loadTenants() {
    setLoading(true);
    try {
      const res = await apiFetch('/api/platform/tenants');
      if (!res.ok) throw new Error('Gagal mengambil daftar tenant.');
      const data = await res.json();
      if (data.success) {
        setTenants(data.tenants || []);
      }
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTenants();
  }, []);

  const handleNameChange = (val: string) => {
    const suggestedSlug = val
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    setFormData({
      ...formData,
      name: val,
      slug: suggestedSlug
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/api/platform/tenants', {
        method: 'POST',
        body: JSON.stringify(formData)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mendaftarkan tenant.');
      }
      setSuccess('Tenant baru beserta akun Owner telah sukses dibuat.');
      setCreateModalOpen(false);
      // Reset form
      setFormData({
        name: '',
        slug: '',
        address: '',
        phone: '',
        adminName: '',
        adminEmail: '',
        adminUsername: '',
        adminPassword: '',
        plan: 'trial'
      });
      loadTenants();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const openEditModal = async (tenant: any) => {
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/api/platform/tenants/${tenant.id}`);
      if (!res.ok) throw new Error('Gagal mengambil data detail tenant.');
      const data = await res.json();
      if (data.success) {
        const t = data.tenant;
        setSelectedTenant(t);
        setEditData({
          name: t.name || '',
          address: t.address || '',
          phone: t.phone || '',
          isActive: t.isActive,
          plan: t.subscription?.plan || 'trial',
          maxCustomers: t.subscription?.maxCustomers || 15,
          maxStaff: t.subscription?.maxStaff || 2,
          maxRouters: t.subscription?.maxRouters || 1,
          monthlyPrice: t.subscription?.monthlyPrice || 0,
          status: t.subscription?.status || 'active',
          trialEndsAt: t.subscription?.trialEndsAt ? new Date(t.subscription.trialEndsAt).toISOString().split('T')[0] : '',
          currentPeriodEnd: t.subscription?.currentPeriodEnd ? new Date(t.subscription.currentPeriodEnd).toISOString().split('T')[0] : '',
          resetOwnerPassword: ''
        });
        setEditModalOpen(true);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/api/platform/tenants/${selectedTenant.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editData.name,
          address: editData.address,
          phone: editData.phone,
          isActive: editData.isActive,
          resetOwnerPassword: editData.resetOwnerPassword || undefined,
          subscription: {
            plan: editData.plan,
            maxCustomers: editData.maxCustomers,
            maxStaff: editData.maxStaff,
            maxRouters: editData.maxRouters,
            monthlyPrice: editData.monthlyPrice,
            status: editData.status,
            trialEndsAt: editData.trialEndsAt ? new Date(editData.trialEndsAt).toISOString() : null,
            currentPeriodEnd: editData.currentPeriodEnd ? new Date(editData.currentPeriodEnd).toISOString() : null
          }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui data tenant.');
      setSuccess('Data tenant dan batas limit berhasil diperbarui.');
      setEditModalOpen(false);
      loadTenants();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleImpersonate = async (tenantId: string) => {
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/api/platform/tenants/${tenantId}/impersonate`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal melakukan impersonasi.');
      
      // Save impersonated token to local storage and redirect to dashboard
      localStorage.setItem('lnb_token', data.token);
      localStorage.setItem('lnb_user', JSON.stringify(data.user));
      window.location.href = '/dashboard';
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteTenant = async (tenantId: string, name: string) => {
    if (!confirm(`APAKAH ANDA YAKIN ingin menghapus tenant "${name}" secara PERMANEN?\nSeluruh data staff, pelanggan, router, dan invoice akan ikut terhapus.`)) {
      return;
    }
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/api/platform/tenants/${tenantId}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus tenant.');
      setSuccess(data.message || 'Tenant berhasil dihapus.');
      loadTenants();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const selectPlanPreset = (planId: string) => {
    const preset = getPlanById(planId);
    setEditData({
      ...editData,
      plan: preset.id,
      maxCustomers: preset.maxCustomers,
      maxStaff: preset.maxStaff,
      maxRouters: preset.maxRouters,
      monthlyPrice: preset.price,
      status: preset.id === 'trial' ? 'trial' : 'active'
    });
  };

  const filteredTenants = tenants.filter(t => 
    t.name.toLowerCase().includes(search.toLowerCase()) ||
    t.slug.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-20 animate-in">
      {error && <div className="alert alert-error">⚠️ {error}</div>}
      {success && <div className="alert alert-success">✅ {success}</div>}

      <div className="toolbar">
        <div className="toolbar-search">
          <input
            className="form-input"
            type="text"
            placeholder="Cari nama ISP / slug..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="toolbar-right">
          <button className="btn btn-primary" onClick={() => setCreateModalOpen(true)}>
            ➕ Tambah ISP Baru
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ display: 'flex', minHeight: '200px', alignItems: 'center', justifyItems: 'center', width: '100%', justifyContent: 'center' }}>
            <div className="spinner spinner-md" />
          </div>
        ) : filteredTenants.length === 0 ? (
          <div className="empty-state">
            <h3>Belum ada ISP Terdaftar</h3>
            <p>Silakan buat tenant baru menggunakan tombol tambah di atas.</p>
          </div>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nama ISP</th>
                  <th>Path/Slug</th>
                  <th>Limit Pelanggan</th>
                  <th>Limit Router</th>
                  <th>Limit Staf</th>
                  <th>Paket SaaS</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenants.map(t => (
                  <tr key={t.id}>
                    <td>
                      <div className="font-semibold">{t.name}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t.phone || '-'}</div>
                    </td>
                    <td>
                      <code className="font-mono text-sm">/t/{t.slug}</code>
                    </td>
                    <td>
                      <div className="font-semibold">{t.customerCount} / {t.subscription?.maxCustomers || 0}</div>
                      <div className="progress-bar-bg" style={{ width: '100px', height: '4px', background: 'rgba(255,255,255,0.05)', borderRadius: '2px', overflow: 'hidden', marginTop: '4px' }}>
                        <div style={{
                          width: `${Math.min(100, ((t.customerCount / (t.subscription?.maxCustomers || 1)) * 100))}%`,
                          height: '100%',
                          background: t.customerCount >= (t.subscription?.maxCustomers || 0) ? 'var(--clr-danger)' : 'var(--primary)'
                        }} />
                      </div>
                    </td>
                    <td>{t.routerCount} / {t.subscription?.maxRouters || 0}</td>
                    <td>{t.staffCount} / {t.subscription?.maxStaff || 0}</td>
                    <td>
                      <span className={`badge ${t.subscription?.plan === 'trial' ? 'badge-draft' : 'badge-terbit'}`}>
                        {t.subscription?.plan?.toUpperCase() || 'TRIAL'}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${t.isActive && t.subscription?.status !== 'suspended' ? 'badge-active' : 'badge-nonaktif'}`}>
                        {!t.isActive ? 'SUSPEND' : t.subscription?.status === 'suspended' ? 'EXPIRED' : 'AKTIF'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="flex gap-6 justify-end">
                        <button className="btn btn-ghost btn-sm" onClick={() => openEditModal(t)} title="Edit limit / data">
                          ✏️ Edit
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => handleImpersonate(t.id)} title="Login sebagai ISP ini" style={{ borderColor: 'var(--clr-purple)', color: 'var(--purple)' }}>
                          🚀 Login As
                        </button>
                        <button className="btn btn-ghost btn-sm text-danger" onClick={() => handleDeleteTenant(t.id, t.name)} title="Hapus permanen">
                          ❌ Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CREATE MODAL */}
      {createModalOpen && (
        <div className="modal-overlay">
          <div className="modal modal-lg">
            <div className="modal-header">
              <h3>🏢 Daftarkan Tenant ISP Baru</h3>
              <button className="modal-close" onClick={() => setCreateModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleCreateSubmit}>
              <div className="modal-body space-y-16">
                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Nama ISP / Perusahaan *</label>
                    <input className="form-input" type="text" placeholder="e.g. Megah Net" required
                      value={formData.name} onChange={e => handleNameChange(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Referral Slug / Path *</label>
                    <input className="form-input" type="text" placeholder="e.g. megah-net" required
                      value={formData.slug} onChange={e => setFormData({ ...formData, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>URL: lightbill.my.id/t/{formData.slug || 'slug'}</span>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">No. Telepon / WA ISP</label>
                    <input className="form-input" type="text" placeholder="e.g. 0812..."
                      value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Paket Awal SaaS *</label>
                    <select className="form-select" value={formData.plan} onChange={e => setFormData({ ...formData, plan: e.target.value })}>
                      {PLANS.map(p => (
                        <option key={p.id} value={p.id}>{p.name} - ({p.price === 0 ? 'Trial' : formatRupiah(p.price) + '/bln'})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Alamat Kantor ISP</label>
                  <textarea className="form-input" placeholder="Alamat lengkap..." style={{ height: '60px' }}
                    value={formData.address} onChange={e => setFormData({ ...formData, address: e.target.value })} />
                </div>

                <div className="divider" style={{ margin: '8px 0' }} />
                <h4 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--primary)' }}>👤 Informasi Akun Administrator (Owner)</h4>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Nama Lengkap Owner *</label>
                    <input className="form-input" type="text" placeholder="e.g. Ahmad Fauzi" required
                      value={formData.adminName} onChange={e => setFormData({ ...formData, adminName: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Email Owner</label>
                    <input className="form-input" type="email" placeholder="e.g. fuzi@gmail.com"
                      value={formData.adminEmail} onChange={e => setFormData({ ...formData, adminEmail: e.target.value })} />
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Username Admin *</label>
                    <input className="form-input" type="text" placeholder="e.g. owner_megah" required
                      value={formData.adminUsername} onChange={e => setFormData({ ...formData, adminUsername: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Password Admin *</label>
                    <input className="form-input" type="password" placeholder="Minimal 6 karakter" required
                      value={formData.adminPassword} onChange={e => setFormData({ ...formData, adminPassword: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setCreateModalOpen(false)}>Batal</button>
                <button className="btn btn-primary" type="submit">Daftarkan ISP</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editModalOpen && selectedTenant && (
        <div className="modal-overlay">
          <div className="modal modal-lg">
            <div className="modal-header">
              <h3>⚙️ Konfigurasi Tenant & Limit: {selectedTenant.name}</h3>
              <button className="modal-close" onClick={() => setEditModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleEditSubmit}>
              <div className="modal-body space-y-16">
                {/* Basic Details */}
                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Nama ISP</label>
                    <input className="form-input" type="text" value={editData.name} onChange={e => setEditData({ ...editData, name: e.target.value })} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label">No. Telepon</label>
                    <input className="form-input" type="text" value={editData.phone} onChange={e => setEditData({ ...editData, phone: e.target.value })} />
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Alamat Kantor</label>
                    <input className="form-input" type="text" value={editData.address} onChange={e => setEditData({ ...editData, address: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Status Akses Platform</label>
                    <select className="form-select" value={editData.isActive ? 'true' : 'false'} onChange={e => setEditData({ ...editData, isActive: e.target.value === 'true' })}>
                      <option value="true">Aktif (Dapat Login)</option>
                      <option value="false">Ditangguhkan / Suspend (Blokir)</option>
                    </select>
                  </div>
                </div>

                <div className="divider" style={{ margin: '8px 0' }} />
                
                {/* Subscription Presets */}
                <div className="flex justify-between items-center">
                  <h4 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--primary)' }}>💎 Kuota & Paket Subskripsi</h4>
                  <div className="flex gap-6">
                    {PLANS.map(p => (
                      <button key={p.id} type="button" className="btn btn-ghost btn-sm" onClick={() => selectPlanPreset(p.id)} style={{ fontSize: '10px', padding: '4px 8px' }}>
                        Preset {p.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Label Paket Layanan</label>
                    <select className="form-select" value={editData.plan} onChange={e => setEditData({ ...editData, plan: e.target.value })}>
                      <option value="trial">Trial (Uji Coba)</option>
                      <option value="starter">Starter Plan</option>
                      <option value="pro">Pro Plan</option>
                      <option value="enterprise">Enterprise Plan</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Harga Bulanan (IDR)</label>
                    <input className="form-input" type="number" value={editData.monthlyPrice} onChange={e => setEditData({ ...editData, monthlyPrice: parseInt(e.target.value) || 0 })} />
                  </div>
                </div>

                {/* Resource Limits */}
                <div className="grid grid-cols-3 gap-12">
                  <div className="form-group">
                    <label className="form-label">Maks. Pelanggan</label>
                    <input className="form-input" type="number" value={editData.maxCustomers} onChange={e => setEditData({ ...editData, maxCustomers: parseInt(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Maks. Router</label>
                    <input className="form-input" type="number" value={editData.maxRouters} onChange={e => setEditData({ ...editData, maxRouters: parseInt(e.target.value) || 0 })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Maks. Karyawan</label>
                    <input className="form-input" type="number" value={editData.maxStaff} onChange={e => setEditData({ ...editData, maxStaff: parseInt(e.target.value) || 0 })} />
                  </div>
                </div>

                {/* Subscription Expiry Dates */}
                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Masa Trial Berakhir</label>
                    <input className="form-input" type="date" value={editData.trialEndsAt} onChange={e => setEditData({ ...editData, trialEndsAt: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Siklus Tagihan Berakhir</label>
                    <input className="form-input" type="date" value={editData.currentPeriodEnd} onChange={e => setEditData({ ...editData, currentPeriodEnd: e.target.value })} />
                  </div>
                </div>

                <div className="divider" style={{ margin: '8px 0' }} />
                
                {/* Reset Password */}
                <div className="form-group">
                  <label className="form-label" style={{ color: 'var(--clr-danger)' }}>🔑 Reset Password Akun Owner (Opsional)</label>
                  <input className="form-input" type="text" placeholder="Masukkan password baru jika ingin mereset"
                    value={editData.resetOwnerPassword} onChange={e => setEditData({ ...editData, resetOwnerPassword: e.target.value })} />
                  {selectedTenant.owner && (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Nama Owner: {selectedTenant.owner.name} ({selectedTenant.owner.username})</span>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setEditModalOpen(false)}>Batal</button>
                <button className="btn btn-primary" type="submit">Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
