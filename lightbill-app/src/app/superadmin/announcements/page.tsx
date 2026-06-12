'use client';
import { useEffect, useState } from 'react';
import { apiFetch, formatDateTime } from '@/lib/api';

export default function PlatformAnnouncementsPage() {
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Modals state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<any>(null);

  // Form states
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    type: 'info',
    isActive: true
  });

  async function loadAnnouncements() {
    setLoading(true);
    try {
      const res = await apiFetch('/api/platform/announcements');
      if (!res.ok) throw new Error('Gagal mengambil pengumuman.');
      const data = await res.json();
      if (data.success) {
        setAnnouncements(data.announcements || []);
      }
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnnouncements();
  }, []);

  const openCreateModal = () => {
    setSelectedAnnouncement(null);
    setFormData({
      title: '',
      content: '',
      type: 'info',
      isActive: true
    });
    setError('');
    setSuccess('');
    setModalOpen(true);
  };

  const openEditModal = (a: any) => {
    setSelectedAnnouncement(a);
    setFormData({
      title: a.title,
      content: a.content,
      type: a.type,
      isActive: a.isActive
    });
    setError('');
    setSuccess('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const url = selectedAnnouncement 
        ? `/api/platform/announcements/${selectedAnnouncement.id}`
        : '/api/platform/announcements';
      const method = selectedAnnouncement ? 'PUT' : 'POST';

      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(formData)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan pengumuman.');

      setSuccess(selectedAnnouncement ? 'Pengumuman diperbarui.' : 'Pengumuman baru dipublikasikan.');
      setModalOpen(false);
      loadAnnouncements();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus pengumuman ini?')) return;
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/api/platform/announcements/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus pengumuman.');

      setSuccess('Pengumuman berhasil dihapus.');
      loadAnnouncements();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-20 animate-in">
      {error && <div className="alert alert-error">⚠️ {error}</div>}
      {success && <div className="alert alert-success">✅ {success}</div>}

      <div className="toolbar">
        <div className="toolbar-search">
          <p className="text-muted text-sm">Kelola pengumuman/broadcast global yang akan tampil sebagai banner di semua dashboard ISP Mitra.</p>
        </div>
        <div className="toolbar-right">
          <button className="btn btn-primary" onClick={openCreateModal}>
            📢 Tambah Pengumuman
          </button>
        </div>
      </div>

      <div className="space-y-16">
        {loading ? (
          <div style={{ display: 'flex', minHeight: '200px', alignItems: 'center', justifyContent: 'center' }}>
            <div className="spinner spinner-md" />
          </div>
        ) : announcements.length === 0 ? (
          <div className="empty-state card">
            <h3>Belum Ada Pengumuman</h3>
            <p>Klik tombol tambah di atas untuk membuat pemberitahuan pertama Anda.</p>
          </div>
        ) : (
          announcements.map(a => {
            const badgeType = a.type === 'maintenance' 
              ? 'badge-danger' 
              : a.type === 'warning' 
              ? 'badge-isolir' 
              : 'badge-info';

            return (
              <div key={a.id} className="card relative" style={{ opacity: a.isActive ? 1 : 0.6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div className="space-y-6">
                    <div className="flex gap-8 items-center flex-wrap">
                      <span className={`badge ${badgeType}`}>
                        {a.type.toUpperCase()}
                      </span>
                      {!a.isActive && <span className="badge badge-draft">DRAFT</span>}
                      <span className="text-xs text-muted">{formatDateTime(a.createdAt)}</span>
                    </div>
                    <h3 style={{ fontSize: '16px', fontWeight: 700, marginTop: '8px' }}>{a.title}</h3>
                    <p style={{ fontSize: '13px', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', marginTop: '6px', lineHeight: '1.5' }}>{a.content}</p>
                  </div>
                  <div className="flex gap-6">
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => openEditModal(a)} title="Edit">
                      ✏️
                    </button>
                    <button className="btn btn-ghost btn-sm btn-icon text-danger" onClick={() => handleDelete(a.id)} title="Hapus">
                      ❌
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3>{selectedAnnouncement ? '✏️ Edit Pengumuman Platform' : '📢 Publikasikan Pengumuman'}</h3>
              <button className="modal-close" onClick={() => setModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body space-y-16">
                <div className="form-group">
                  <label className="form-label">Judul Pengumuman *</label>
                  <input className="form-input" type="text" placeholder="e.g. Pemeliharaan Sistem / Update V2.1" required
                    value={formData.title} onChange={e => setFormData({ ...formData, title: e.target.value })} />
                </div>

                <div className="form-grid">
                  <div className="form-group">
                    <label className="form-label">Kategori / Tipe *</label>
                    <select className="form-select" value={formData.type} onChange={e => setFormData({ ...formData, type: e.target.value })}>
                      <option value="info">💡 Informasi (Info)</option>
                      <option value="warning">⚠️ Peringatan (Warning)</option>
                      <option value="maintenance">🔧 Pemeliharaan (Maintenance)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Status Tayang *</label>
                    <select className="form-select" value={formData.isActive ? 'true' : 'false'} onChange={e => setFormData({ ...formData, isActive: e.target.value === 'true' })}>
                      <option value="true">Aktif (Tampilkan Banner)</option>
                      <option value="false">Draft (Sembunyikan)</option>
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Konten Pesan Pengumuman *</label>
                  <textarea className="form-input" placeholder="Tulis isi pengumuman secara detail..." required style={{ height: '120px' }}
                    value={formData.content} onChange={e => setFormData({ ...formData, content: e.target.value })} />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-ghost" type="button" onClick={() => setModalOpen(false)}>Batal</button>
                <button className="btn btn-primary" type="submit">{selectedAnnouncement ? 'Simpan' : 'Publikasikan'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
