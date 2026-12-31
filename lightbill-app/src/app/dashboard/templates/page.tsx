'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { translate } from '@/lib/i18n';
import { sampleBill } from '@/lib/isp-money';
import { useEffect, useState, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, getUser } from '@/lib/api';
import { Action, can } from '@/lib/permissions';
import { renderTemplate, SAMPLE_VALUES, TEMPLATE_VARIABLES } from '@/lib/template-variables';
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
import FormError from '@/components/FormError';
import { copyText } from '@/lib/clipboard';

interface Template {
  id: string;
  title: string;
  content: string;
  type: string;
  createdAt: string;
}

const TEMPLATE_TYPES = [
  { value: 'reminder', label: 'Reminder Tagihan', color: 'border-amber-500/30 text-amber-700 dark:text-amber-400 bg-amber-500/5' },
  { value: 'invoice', label: 'Invoice Baru', color: 'border-emerald-500/30 text-emerald-700 dark:text-emerald-400 bg-emerald-500/5' },
  { value: 'isolir', label: 'Notifikasi Isolir', color: 'border-rose-500/30 text-rose-700 dark:text-rose-400 bg-rose-500/5' },
  { value: 'aktivasi', label: 'Aktivasi Layanan', color: 'border-sky-500/30 text-sky-700 dark:text-sky-400 bg-sky-500/5' },
  { value: 'custom', label: 'Kustom / Broadcast', color: 'border-indigo-500/30 text-indigo-700 dark:text-indigo-400 bg-indigo-500/5' },
];

export default function TemplatesPage() {
  const { t, ispLanguage } = useLanguage();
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
  const canEdit = can(user, Action.MANAGE_MESSAGING);

  async function fetchTemplates() {
    try {
      const res = await apiFetch('/api/templates');
      const data = await res.json();
      if (data.error) {
        setError(t(data.error));
      } else {
        setTemplates(data);
        if (data.length > 0) {
          setHoveredOrSelectedTemplate(data[0]);
        }
      }
    } catch {
      setError(t('Gagal menghubungkan ke server.'));
    } finally {
      setLoading(false);
    }
  }

  const triggerToast = (msg: string) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 4000);
  };

  const handleCopyTag = async (tag: string) => {
    if (!(await copyText(tag))) return;
    setCopyToast(t('Tersalin: {tag}', { tag }));
    setTimeout(() => setCopyToast(''), 2000);
  };

  const handleOpenCreate = () => {
    if (!canEdit) return;
    setModalMode('create');
    setForm({
      id: '',
      title: '',
      // It goes to customers, so it starts in the ISP's language.
      content: translate('Halo {nama},\n\nTerima kasih telah menggunakan layanan {isp_name}. Kami informasikan tagihan periode {periode} untuk paket {paket} sebesar {tagihan} jatuh tempo pada tanggal {jatuh_tempo}.\n\nSilakan lakukan pembayaran melalui tautan berikut: {link_bayar}\n\nHormat kami,\n{isp_name}', ispLanguage),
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
    if (!confirm(t('Apakah Anda yakin ingin menghapus template "{title}"?', { title }))) return;

    try {
      const res = await apiFetch('/api/templates', {
        method: 'DELETE',
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.error) {
        setError(t(data.error));
      } else {
        triggerToast(`Template "${title}" berhasil dihapus.`);
        const updated = templates.filter(t => t.id !== id);
        setTemplates(updated);
        if (hoveredOrSelectedTemplate?.id === id) {
          setHoveredOrSelectedTemplate(updated.length > 0 ? updated[0] : null);
        }
      }
    } catch {
      setError(t('Gagal menghapus template.'));
    }
  };

  const saving = useRef(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.title || !form.content) {
      setError(t('Harap lengkapi semua kolom.'));
      return;
    }

    // A second click before the answer would create the record twice.
    if (saving.current) return;
    saving.current = true;
    try {
      const method = modalMode === 'create' ? 'POST' : 'PUT';
      const res = await apiFetch('/api/templates', {
        method,
        body: JSON.stringify(form)
      });
      const data = await res.json();

      if (data.error) {
        setError(t(data.error));
      } else {
        triggerToast(modalMode === 'create' ? 'Template berhasil dibuat!' : 'Template berhasil diperbarui!');
        setShowModal(false);
        fetchTemplates();
      }
    } catch {
      setError(t('Terjadi kesalahan sistem saat menyimpan.'));
    } finally {
      saving.current = false;
    }
  };

  // Replace tags in dynamic preview bubble
  const getRenderedContent = (content: string) => renderTemplate(content, { ...SAMPLE_VALUES, tagihan: sampleBill() });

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
    <div className="space-y-6" style={{ maxWidth: 1200, margin: '0 auto' }}>
      {/* Top Header */}
      <div className="flex flex-wrap justify-between items-start gap-4">
        <div>
          <h3 className="text-xl font-bold flex items-center gap-2 text-foreground">
            <FileText className="text-primary" size={24} />{' '}{t('Template Notifikasi WhatsApp')}
          </h3>
          <p className="text-sm text-muted">
            {t('Kelola template pesan otomatis untuk Invoice, Notifikasi Pengingat, Tagihan, Isolir, dan Aktivasi Baru.')}
          </p>
        </div>
        {canEdit ? (
          <button onClick={handleOpenCreate} className="btn btn-primary flex items-center gap-2 shadow-lg shadow-primary/10">
            <Plus size={16} />{' '}{t('Tambah Template Baru')}
          </button>
        ) : (
          <div className="badge badge-warning flex items-center gap-1.5 text-xs" style={{ padding: '6px 12px', borderRadius: 'var(--radius-lg)' }}>
            <AlertTriangle size={14} className="text-yellow-500" />{' '}{t('Read-Only (Teknisi)')}
          </div>
        )}
      </div>

      {/* Warning banner for non-admin */}
      {!canEdit && (
        <div className="note-panel flex items-start gap-3 text-sm" style={{ color: 'var(--warning)', borderRadius: 'var(--radius-lg)' }}>
          <Info size={18} className="text-yellow-500 mt-0.5 shrink-0" />
          <div>
            <span className="font-bold">{t('Akses Terbatas:')}</span>{' '}{t('Anda login sebagai')}{' '}<strong>{user?.role === 'teknisi' ? t('Teknisi') : user?.role || t('Karyawan')}</strong>{t('. Anda hanya diizinkan untuk melihat template yang telah dikonfigurasi oleh Administrator. Perubahan tidak dapat disimpan.')}
          </div>
        </div>
      )}

      {/* Notifications */}
      {error && <div className="alert alert-error">{t(error)}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {/* Main Grid Interface */}
      <div className="grid gap-6" style={{ gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
        
        <div className="space-y-5">
          
          {/* Controls: Search and Filters */}
          <div className="card space-y-3" style={{ padding: 16 }}>
            <div className="flex flex-col gap-3">
              <div style={{ position: 'relative' }}>
                <Search className="text-muted" size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  placeholder={t('Cari template...')}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="form-control w-full text-sm" style={{ paddingLeft: 36 }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setSelectedFilter('all')}
                  className={`btn btn-sm ${selectedFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {t('Semua')}
                </button>
                {TEMPLATE_TYPES.map(type => (
                  <button
                    key={type.value}
                    onClick={() => setSelectedFilter(type.value)}
                    className={`btn btn-sm ${selectedFilter === type.value ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {t(type.label).split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Loading and Empty State */}
          {loading ? (
            <div className="card flex flex-col items-center justify-center" style={{ padding: 40, minHeight: 300 }}>
              <div className="spinner spinner-lg mb-4" />
              <p className="text-sm text-muted">{t('Memuat data template...')}</p>
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="card flex flex-col items-center justify-center text-center" style={{ padding: 40, minHeight: 300 }}>
              <div style={{ width:48, height:48, borderRadius:'50%', background:'var(--bg-input)', display:'flex', alignItems:'center', justifyContent:'center', marginBottom:16, fontSize:20 }}>📝</div>
              <div className="font-bold mb-1">{t('Belum ada Template')}</div>
              <p className="text-xs text-muted" style={{ maxWidth: 280 }}>{t('Tidak ada template yang cocok dengan filter Anda.')}</p>
              {canEdit && <button onClick={handleOpenCreate} className="btn btn-primary btn-sm mt-4 flex items-center gap-1.5"><Plus size={14}/>{' '}{t('Buat Template')}</button>}
            </div>
          ) : (
            <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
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
                      <div className="flex justify-between items-start gap-2 mb-3">
                        <div className="font-bold text-sm truncate flex-1" style={{ color: isSelected ? 'var(--primary)' : 'var(--text-primary)' }}>{tmpl.title}</div>
                        <span className={`badge ${typeBadge} text-xs shrink-0`} style={{ textTransform:'uppercase', fontSize:10 }}>{tmpl.type}</span>
                      </div>
                      <div className="font-mono text-xs" style={{ background:'var(--bg-input)', padding:10, borderRadius:'var(--radius-sm)', border:'1px solid var(--border-color)', minHeight:90, maxHeight:130, overflow:'hidden', whiteSpace:'pre-wrap', color:'var(--text-muted)' }}>
                        {tmpl.content}
                      </div>
                    </div>
                    <div className="flex justify-between items-center mt-3 pt-2.5 border-t">
                      <span className="text-xs text-muted flex items-center gap-1"><Eye size={11}/>{' '}{t('Klik preview')}</span>
                      <div className="flex gap-1">
                        {canEdit ? (
                          <>
                            <button onClick={e => { e.stopPropagation(); handleOpenEdit(tmpl); }} className="btn btn-ghost btn-sm btn-icon" title={t('Edit')}><Edit size={13}/></button>
                            <button onClick={e => { e.stopPropagation(); handleDelete(tmpl.id, tmpl.title); }} className="btn btn-ghost btn-sm btn-icon" title={t('Hapus')} style={{ color:'var(--danger)' }}><Trash2 size={13}/></button>
                          </>
                        ) : <span className="text-xs text-muted italic">{t('Read-Only')}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-6">
          {/* Variables Card */}
          <div className="card" style={{ padding: 16 }}>
            <div className="font-bold text-sm mb-3 flex items-center gap-1.5 border-b pb-2">
              <Sparkles size={14} style={{ color:'var(--primary)' }}/>{' '}{t('Variabel Template')}
            </div>
            <p className="text-xs text-muted mb-3 leading-relaxed">{t('Klik variabel untuk menyalin ke clipboard.')}</p>
            <div className="space-y-1.5">
              {TEMPLATE_VARIABLES.map(item => (
                <div
                  key={item.code}
                  onClick={() => handleCopyTag(item.code)}
                  className="flex items-center justify-between cursor-pointer rounded"
                  style={{ padding: '8px 10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', transition: 'border-color 0.2s' }}
                >
                  <code className="text-xs font-mono font-bold" style={{ color: 'var(--primary)' }}>{item.code}</code>
                  <span className="text-xs text-muted">{t(item.desc)}</span>
                </div>
              ))}
            </div>
            {copyToast && <div className="alert alert-success mt-2" style={{ padding: '6px 10px', fontSize: 11 }}>{copyToast}</div>}
          </div>

          {/* Premium WhatsApp Chat Simulator Live Preview */}
          <div className="card bg-[#0b141a] p-0 border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
            {/* Header Simulator */}
            <div className="bg-[#075e54] p-3 flex items-center gap-3 text-white border-b border-[#054c43]">
              <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center font-bold text-xs text-white shadow">
                {t('LN')}
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-xs leading-none">{getUser()?.tenantName || t('ISP Anda')}</h4>
                <span className="text-[9px] text-emerald-200/80 mt-0.5 block">{t('Online (Simulasi Penerima)')}</span>
              </div>
              <span className="text-[10px] bg-emerald-700/40 px-2 py-0.5 rounded-full border border-emerald-400/20 text-emerald-300 font-bold">
                {t('PREVIEW')}
              </span>
            </div>

            {/* Chat Body */}
            <div className="p-4 space-y-4 min-h-[280px] max-h-[360px] overflow-y-auto bg-repeat bg-[url('https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png')] bg-opacity-5">
              
              {hoveredOrSelectedTemplate ? (
                <div className="flex flex-col gap-1 max-w-[85%] ml-auto animate-fade-in">
                  <div className="bg-[#d9fdd3] text-[#111b21] p-3 rounded-xl rounded-tr-none shadow-md text-xs relative border border-[#c1ebd0]/80">
                    <p className="whitespace-pre-wrap leading-relaxed font-sans">
                      {getRenderedContent(hoveredOrSelectedTemplate.content)}
                    </p>
                    <span className="text-[9px] text-[#667781] block text-right mt-1.5">
                      {t('12:00 PM ✔✔')}
                    </span>
                  </div>
                  <span className="text-[10px] text-muted text-right pr-1 italic">
                    {t('Mensimulasikan template:')}{' '}<strong>{hoveredOrSelectedTemplate.title}</strong>
                  </span>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center py-10 text-center">
                  <div className="w-10 h-10 rounded-full bg-slate-800 text-slate-500 flex items-center justify-center mb-3 text-sm">💬</div>
                  <p className="text-xs text-muted max-w-[200px]">
                    {t('Silakan pilih template untuk melihat pratinjau pesan di WhatsApp')}
                  </p>
                </div>
              )}
            </div>

            {/* Footer Input simulation */}
            <div className="bg-[#f0f2f5] p-2 flex items-center gap-2 border-t border-[#e3e5e9]">
              <div className="flex-1 bg-white rounded-lg px-3 py-1.5 text-xs text-slate-400 border border-slate-200">
                {t('Pesan WhatsApp otomatis terkirim')}
              </div>
              <div className="w-7 h-7 rounded-full bg-[#128c7e] text-white flex items-center justify-center text-xs">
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
              <div className="font-bold text-sm flex items-center gap-1.5">
                <FileText size={15} style={{ color:'var(--primary)' }} />
                {modalMode === 'create' ? t('Tambah Template Baru') : t('Edit Template')}
              </div>
              <button onClick={() => setShowModal(false)} className="btn btn-ghost btn-sm btn-icon">✕</button>
            </div>

            <form onSubmit={handleSave}>
              <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
                <FormError message={error} />
                
                <div className="form-group">
                  <label className="form-label block mb-1.5">{t('Nama / Judul Template')}</label>
                  <input type="text" required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder={t('Contoh: Tagihan Reminder')} className="form-control w-full" />
                </div>

                <div className="form-group">
                  <label className="form-label block mb-1.5">{t('Tipe Notifikasi')}</label>
                  <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="form-control w-full">
                      <option value="reminder">{t('Reminder Tagihan (Jatuh Tempo)')}</option>
                      <option value="invoice">{t('Invoice Baru (Penerbitan Tagihan)')}</option>
                      <option value="isolir">{t('Notifikasi Isolir (Pemberhentian Sementara)')}</option>
                      <option value="aktivasi">{t('Aktivasi Layanan (Pelanggan Baru)')}</option>
                      <option value="custom">{t('Kustom / Broadcast Bebas')}</option>
                  </select>
                </div>

                <div className="form-group">
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="form-label block">{t('Isi Pesan')}</label>
                    <span className="text-xs text-muted">{t('Mendukung format WhatsApp')}</span>
                  </div>
                  <textarea required rows={8} value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} placeholder={t('Tulis pesan dengan {nama}, {tagihan}, dll...')} className="form-control w-full" style={{ fontFamily:'monospace', whiteSpace:'pre-wrap' }} />
                </div>

                <div className="note-panel text-xs space-y-1.5">
                  <span className="font-bold" style={{ color:'var(--primary)' }}>{t('💡 Petunjuk Variabel:')}</span>
                  <p className="text-muted leading-relaxed">{t('Sisipkan variabel seperti')}{' '}<code style={{ color:'var(--primary)' }}>{t('{nama}')}</code>, <code style={{ color:'var(--primary)' }}>{t('{tagihan}')}</code>{' '}{t('agar otomatis diganti saat pengiriman.')}</p>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t" style={{ padding:'12px 16px', background:'var(--bg-input)' }}>
                <button type="button" onClick={() => setShowModal(false)} className="btn btn-ghost btn-sm">{t('Batal')}</button>
                <button type="submit" className="btn btn-primary btn-sm">{t('💾 Simpan')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
