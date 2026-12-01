'use client';

import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, getUser } from '@/lib/api';
import { 
  FileText, 
  Plus, 
  Edit, 
  Trash2, 
  Info, 
  AlertTriangle,
  Sparkles,
  Search,
  Eye,
} from 'lucide-react';

interface Template {
  id: string;
  title: string;
  content: string;
  type: string;
  createdAt: string;
}

const DEMO_DATA: Record<string, string> = {
  nama: 'Ahmad Fauzi',
  tagihan: 'Rp 150.000',
  jatuh_tempo: '05 Juni 2026',
  periode: 'Juni 2026',
  paket: 'LightHome 20 Mbps',
  link_bayar: 'https://billing.light.bill.id/pay/inv-8820',
  admin_phone: '081234567890'
};

const TEMPLATE_TYPES = [
  { value: 'reminder', label: 'Reminder Tagihan', color: 'border-amber-500/30 text-amber-400 bg-amber-500/5' },
  { value: 'invoice', label: 'Invoice Baru', color: 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5' },
  { value: 'isolir', label: 'Notifikasi Isolir', color: 'border-rose-500/30 text-rose-400 bg-rose-500/5' },
  { value: 'aktivasi', label: 'Aktivasi Layanan', color: 'border-sky-500/30 text-sky-400 bg-sky-500/5' },
  { value: 'custom', label: 'Kustom / Broadcast', color: 'border-indigo-500/30 text-indigo-400 bg-indigo-500/5' },
];

export default function TemplatesPage() {
  const [user, setUser] = useState<Record<string, string> | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  
  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [form, setForm] = useState({
    id: '',
    title: '',
    content: '',
    type: 'reminder'
  });
  
  // Real-time Preview template
  const [hoveredOrSelectedTemplate, setHoveredOrSelectedTemplate] = useState<Template | null>(null);
  const [copyToast, setCopyToast] = useState('');

  // Role permissions
  const canEdit = user?.role === 'admin' || user?.role === 'kasir';

  async function fetchTemplates() {
    try {
      const res = await apiFetch('/api/templates');
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setTemplates(data);
        if (data.length > 0) {
          setHoveredOrSelectedTemplate(data[0]);
        }
      }
    } catch {
      setError('Gagal menghubungkan ke server.');
    } finally {
      setLoading(false);
    }
  }

  const triggerToast = (msg: string) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 4000);
  };

  const handleCopyTag = (tag: string) => {
    navigator.clipboard.writeText(tag);
    setCopyToast(`Tersalin: ${tag}`);
    setTimeout(() => setCopyToast(''), 2000);
  };

  const handleOpenCreate = () => {
    if (!canEdit) return;
    setModalMode('create');
    setForm({
      id: '',
      title: '',
      content: 'Halo {nama},\n\nTerima kasih telah menggunakan layanan Light.Bill. Kami informasikan tagihan periode {periode} untuk paket {paket} sebesar {tagihan} jatuh tempo pada tanggal {jatuh_tempo}.\n\nSilakan lakukan pembayaran melalui tautan berikut: {link_bayar}\n\nHormat kami,\nCustomer Service Light.Bill',
      type: 'reminder'
    });
    setShowModal(true);
  };

  const handleOpenEdit = (tmpl: Template) => {
    if (!canEdit) return;
    setModalMode('edit');
    setForm({
      id: tmpl.id,
      title: tmpl.title,
      content: tmpl.content,
      type: tmpl.type
    });
    setShowModal(true);
  };

  const handleDelete = async (id: string, title: string) => {
    if (!canEdit) return;
    if (!confirm(`Apakah Anda yakin ingin menghapus template "${title}"?`)) return;

    try {
      const res = await apiFetch('/api/templates', {
        method: 'DELETE',
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        triggerToast(`Template "${title}" berhasil dihapus.`);
        const updated = templates.filter(t => t.id !== id);
        setTemplates(updated);
        if (hoveredOrSelectedTemplate?.id === id) {
          setHoveredOrSelectedTemplate(updated.length > 0 ? updated[0] : null);
        }
      }
    } catch {
      setError('Gagal menghapus template.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.title || !form.content) {
      setError('Harap lengkapi semua kolom.');
      return;
    }

    try {
      const method = modalMode === 'create' ? 'POST' : 'PUT';
      const res = await apiFetch('/api/templates', {
        method,
        body: JSON.stringify(form)
      });
      const data = await res.json();

      if (data.error) {
        setError(data.error);
      } else {
        triggerToast(modalMode === 'create' ? 'Template berhasil dibuat!' : 'Template berhasil diperbarui!');
        setShowModal(false);
        fetchTemplates();
      }
    } catch {
      setError('Terjadi kesalahan sistem saat menyimpan.');
    }
  };

  // Replace tags in dynamic preview bubble
  const getRenderedContent = (content: string) => {
    let text = content;
    Object.keys(DEMO_DATA).forEach(key => {
      const regex = new RegExp(`{${key}}`, 'g');
      text = text.replace(regex, DEMO_DATA[key]);
    });
    return text;
  };

  const filteredTemplates = templates.filter(tmpl => {
    const matchesSearch = tmpl.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          tmpl.content.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = selectedFilter === 'all' || tmpl.type === selectedFilter;
    return matchesSearch && matchesFilter;
  });

  const loadOnMount = useEffectEvent(() => {
    const u = getUser();
    setUser(u);
    fetchTemplates();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="space-y-24" style={{ maxWidth: 1200, margin: '0 auto' }}>
      {/* Top Header */}
      <div className="flex flex-wrap justify-between items-start gap-16">
        <div>
          <h3 className="text-xl font-bold flex items-center gap-8 text-slate-100">
            <FileText className="text-primary" size={24} /> Template Notifikasi WhatsApp
          </h3>
          <p className="text-sm text-muted">
            Kelola template pesan otomatis untuk Invoice, Notifikasi Pengingat, Tagihan, Isolir, dan Aktivasi Baru.
          </p>
        </div>
        {canEdit ? (
          <button onClick={handleOpenCreate} className="btn btn-primary btn-md flex items-center gap-8 shadow-lg shadow-primary/10">
            <Plus size={16} /> Tambah Template Baru
          </button>
        ) : (
          <div className="badge badge-warning flex items-center gap-6 text-xs" style={{ padding: '6px 12px', borderRadius: 'var(--radius-lg)' }}>
            <AlertTriangle size={14} className="text-yellow-500" /> Read-Only (Teknisi)
          </div>
        )}
      </div>

      {/* Warning banner for non-admin */}
      {!canEdit && (
        <div className="note-panel flex items-start gap-12 text-sm" style={{ color: 'var(--warning)', borderRadius: 'var(--radius-lg)' }}>
          <Info size={18} className="text-yellow-500 mt-2 flex-shrink-0" />
          <div>
            <span className="font-bold">Akses Terbatas:</span> Anda login sebagai <strong>{user?.role === 'teknisi' ? 'Teknisi' : user?.role || 'Karyawan'}</strong>. Anda hanya diizinkan untuk melihat template yang telah dikonfigurasi oleh Administrator atau Kasir. Perubahan tidak dapat disimpan.
          </div>
        </div>
      )}

      {/* Notifications */}
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {/* Main Grid Interface */}
      <div className="grid gap-24" style={{ gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
        
        <div className="space-y-20">
          
          {/* Controls: Search and Filters */}
          <div className="card space-y-12" style={{ padding: 16 }}>
            <div className="flex flex-col md:flex-row gap-12">
              <div className="relative flex-1">
                <Search className="absolute left-12 top-10 text-muted" size={16} />
                <input
                  type="text"
                  placeholder="Cari template..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="form-control w-full text-sm" style={{ paddingLeft: 36 }}
                />
              </div>
              <div className="flex flex-wrap gap-8">
                <button
                  onClick={() => setSelectedFilter('all')}
                  className={`btn btn-xs py-8 px-12 rounded-lg text-xs font-semibold border ${
                    selectedFilter === 'all' 
                      ? 'bg-primary/20 text-primary border-primary/30 font-bold' 
                      : 'bg-dark/40 border-slate-800 text-muted hover:text-slate-300'
                  }`}
                >
                  Semua
                </button>
                {TEMPLATE_TYPES.map(type => (
                  <button
                    key={type.value}
                    onClick={() => setSelectedFilter(type.value)}
                    className={`btn btn-xs py-8 px-12 rounded-lg text-xs font-semibold border ${
                      selectedFilter === type.value 
                        ? 'bg-primary/20 text-primary border-primary/30 font-bold' 
                        : 'bg-dark/40 border-slate-800 text-muted hover:text-slate-300'
                    }`}
                  >
                    {type.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Loading and Empty State */}
          {loading ? (
            <div className="card flex flex-col items-center justify-center" style={{ padding: 40, minHeight: 300 }}>
              <div className="spinner spinner-lg mb-16" />
              <p className="text-sm text-muted">Memuat data template...</p>
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="card flex flex-col items-center justify-center text-center" style={{ padding: 40, minHeight: 300 }}>
              <div style={{ width:48, height:48, borderRadius:'50%', background:'var(--bg-input)', display:'flex', alignItems:'center', justifyContent:'center', marginBottom:16, fontSize:20 }}>📝</div>
              <div className="font-bold mb-4">Belum ada Template</div>
              <p className="text-xs text-muted" style={{ maxWidth: 280 }}>Tidak ada template yang cocok dengan filter Anda.</p>
              {canEdit && <button onClick={handleOpenCreate} className="btn btn-primary btn-sm mt-16 flex items-center gap-6"><Plus size={14}/> Buat Template</button>}
            </div>
          ) : (
            <div className="grid gap-16" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {filteredTemplates.map(tmpl => {
                const isSelected = hoveredOrSelectedTemplate?.id === tmpl.id;
                const typeBadge = tmpl.type === 'reminder' ? 'badge-warning' : tmpl.type === 'isolir' ? 'badge-danger' : tmpl.type === 'aktivasi' ? 'badge-success' : tmpl.type === 'invoice' ? 'badge-info' : 'badge-active';
                return (
                  <div
                    key={tmpl.id}
                    onClick={() => setHoveredOrSelectedTemplate(tmpl)}
                    className="card flex flex-col cursor-pointer"
                    style={{ padding: 16, border: isSelected ? '1px solid var(--primary)' : undefined, boxShadow: isSelected ? '0 0 0 2px var(--primary-glow)' : undefined }}
                  >
                    <div>
                      <div className="flex justify-between items-start gap-8 mb-12">
                        <div className="font-bold text-sm truncate flex-1" style={{ color: isSelected ? 'var(--primary)' : 'var(--text-primary)' }}>{tmpl.title}</div>
                        <span className={`badge ${typeBadge} text-xs flex-shrink-0`} style={{ textTransform:'uppercase', fontSize:10 }}>{tmpl.type}</span>
                      </div>
                      <div className="font-mono text-xs" style={{ background:'var(--bg-input)', padding:10, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)', minHeight:90, maxHeight:130, overflow:'hidden', whiteSpace:'pre-wrap', color:'var(--text-muted)' }}>
                        {tmpl.content}
                      </div>
                    </div>
                    <div className="flex justify-between items-center mt-12 pt-10 border-t">
                      <span className="text-xs text-muted flex items-center gap-4"><Eye size={11}/> Klik preview</span>
                      <div className="flex gap-4">
                        {canEdit ? (
                          <>
                            <button onClick={e => { e.stopPropagation(); handleOpenEdit(tmpl); }} className="btn btn-ghost btn-sm btn-icon" title="Edit"><Edit size={13}/></button>
                            <button onClick={e => { e.stopPropagation(); handleDelete(tmpl.id, tmpl.title); }} className="btn btn-ghost btn-sm btn-icon" title="Hapus" style={{ color:'var(--danger)' }}><Trash2 size={13}/></button>
                          </>
                        ) : <span className="text-xs text-muted italic">Read-Only</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-24">
          {/* Variables Card */}
          <div className="card" style={{ padding: 16 }}>
            <div className="font-bold text-sm mb-12 flex items-center gap-6 border-b pb-8">
              <Sparkles size={14} style={{ color:'var(--primary)' }}/> Variabel Template
            </div>
            <p className="text-xs text-muted mb-12 leading-relaxed">Klik variabel untuk menyalin ke clipboard.</p>
            <div className="space-y-6">
              {[
                { code: '{nama}', desc: 'Nama pelanggan' },
                { code: '{tagihan}', desc: 'Total tagihan' },
                { code: '{jatuh_tempo}', desc: 'Tanggal batas' },
                { code: '{periode}', desc: 'Bulan tagihan' },
                { code: '{paket}', desc: 'Paket internet' },
                { code: '{link_bayar}', desc: 'URL bayar online' },
                { code: '{admin_phone}', desc: 'No. WA admin' },
              ].map(item => (
                <div
                  key={item.code}
                  onClick={() => handleCopyTag(item.code)}
                  className="flex items-center justify-between cursor-pointer rounded"
                  style={{ padding: '8px 10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', transition: 'border-color 0.2s' }}
                >
                  <code className="text-xs font-mono font-bold" style={{ color: 'var(--primary)' }}>{item.code}</code>
                  <span className="text-xs text-muted">{item.desc}</span>
                </div>
              ))}
            </div>
            {copyToast && <div className="alert alert-success mt-8" style={{ padding: '6px 10px', fontSize: 11 }}>{copyToast}</div>}
          </div>

          {/* Premium WhatsApp Chat Simulator Live Preview */}
          <div className="card bg-[#0b141a] p-0 border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
            {/* Header Simulator */}
            <div className="bg-[#075e54] p-12 flex items-center gap-12 text-white border-b border-[#054c43]">
              <div className="w-32 h-32 rounded-full bg-emerald-600 flex items-center justify-center font-bold text-xs text-white shadow">
                LN
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-xs leading-none">{getUser()?.tenantName || 'ISP Anda'}</h4>
                <span className="text-[9px] text-emerald-200/80 mt-2 block">Online (Simulasi Penerima)</span>
              </div>
              <span className="text-[10px] bg-emerald-700/40 px-8 py-2 rounded-full border border-emerald-400/20 text-emerald-300 font-bold">
                PREVIEW
              </span>
            </div>

            {/* Chat Body */}
            <div className="p-16 space-y-16 min-h-[280px] max-h-[360px] overflow-y-auto bg-repeat bg-[url('https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png')] bg-opacity-5">
              
              {hoveredOrSelectedTemplate ? (
                <div className="flex flex-col gap-4 max-w-[85%] ml-auto animate-fade-in">
                  <div className="bg-[#d9fdd3] text-[#111b21] p-12 rounded-xl rounded-tr-none shadow-md text-xs relative border border-[#c1ebd0]/80">
                    <p className="whitespace-pre-wrap leading-relaxed font-sans">
                      {getRenderedContent(hoveredOrSelectedTemplate.content)}
                    </p>
                    <span className="text-[9px] text-[#667781] block text-right mt-6">
                      12:00 PM ✔✔
                    </span>
                  </div>
                  <span className="text-[10px] text-muted text-right pr-4 italic">
                    Mensimulasikan template: <strong>{hoveredOrSelectedTemplate.title}</strong>
                  </span>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center py-40 text-center">
                  <div className="w-40 h-40 rounded-full bg-slate-800 text-slate-500 flex items-center justify-center mb-12 text-sm">💬</div>
                  <p className="text-xs text-muted max-w-[200px]">
                    Silakan pilih template untuk melihat pratinjau pesan di WhatsApp
                  </p>
                </div>
              )}
            </div>

            {/* Footer Input simulation */}
            <div className="bg-[#f0f2f5] p-8 flex items-center gap-8 border-t border-[#e3e5e9]">
              <div className="flex-1 bg-white rounded-lg px-12 py-6 text-xs text-slate-400 border border-slate-200">
                Pesan WhatsApp otomatis terkirim
              </div>
              <div className="w-28 h-28 rounded-full bg-[#128c7e] text-white flex items-center justify-center text-xs">
                ➤
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* Animated CRUD Modal Dialog */}
      {showModal && (
        <div className="modal-overlay animate-fade-in" style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', zIndex:200, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="card animate-scale-up" style={{ width:'100%', maxWidth:520, overflow:'hidden' }}>
            
            <div className="flex justify-between items-center border-b" style={{ padding:'12px 16px', background:'var(--bg-input)' }}>
              <div className="font-bold text-sm flex items-center gap-6">
                <FileText size={15} style={{ color:'var(--primary)' }} />
                {modalMode === 'create' ? 'Tambah Template Baru' : 'Edit Template'}
              </div>
              <button onClick={() => setShowModal(false)} className="btn btn-ghost btn-sm btn-icon">✕</button>
            </div>

            <form onSubmit={handleSave}>
              <div className="p-16 space-y-16 max-h-[70vh] overflow-y-auto">
                
                <div className="form-group">
                  <label className="form-label block mb-6">Nama / Judul Template</label>
                  <input type="text" required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Contoh: Tagihan Reminder" className="form-control w-full" />
                </div>

                <div className="form-group">
                  <label className="form-label block mb-6">Tipe Notifikasi</label>
                  <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="form-control w-full">
                      <option value="reminder">Reminder Tagihan (Jatuh Tempo)</option>
                      <option value="invoice">Invoice Baru (Penerbitan Tagihan)</option>
                      <option value="isolir">Notifikasi Isolir (Pemberhentian Sementara)</option>
                      <option value="aktivasi">Aktivasi Layanan (Pelanggan Baru)</option>
                      <option value="custom">Kustom / Broadcast Bebas</option>
                  </select>
                </div>

                <div className="form-group">
                  <div className="flex justify-between items-center mb-6">
                    <label className="form-label block">Isi Pesan</label>
                    <span className="text-xs text-muted">Mendukung format WhatsApp</span>
                  </div>
                  <textarea required rows={8} value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} placeholder="Tulis pesan dengan {nama}, {tagihan}, dll..." className="form-control w-full" style={{ fontFamily:'monospace', whiteSpace:'pre-wrap' }} />
                </div>

                <div className="note-panel text-xs space-y-6">
                  <span className="font-bold" style={{ color:'var(--primary)' }}>💡 Petunjuk Variabel:</span>
                  <p className="text-muted leading-relaxed">Sisipkan variabel seperti <code style={{ color:'var(--primary)' }}>{'{nama}'}</code>, <code style={{ color:'var(--primary)' }}>{'{tagihan}'}</code> agar otomatis diganti saat pengiriman.</p>
                </div>
              </div>

              <div className="flex justify-end gap-12 border-t" style={{ padding:'12px 16px', background:'var(--bg-input)' }}>
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-ghost btn-sm">Batal</button>
                <button type="submit" className="btn btn-primary btn-sm">💾 Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
