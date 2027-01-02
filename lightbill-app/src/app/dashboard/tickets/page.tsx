'use client';
import { PhotoButton, TicketPhoto } from '@/components/TicketPhoto';
import { useLanguage } from '@/components/LanguageProvider';
import type { StoredUser } from '@/lib/use-stored-user';
import { useEffect, useState, useCallback, useRef, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, clockTime, getUser } from '@/lib/api';
import { ticketCode } from '@/lib/codes';
import { Action, can } from '@/lib/permissions';
import { 
  Search, 
  Send, 
  User, 
  Clock, 
  AlertTriangle, 
  UserCheck, 
  Inbox, 
  MessageSquare, 
} from 'lucide-react';

interface TicketMessage {
  id: string;
  sender: string;
  message: string;
  photoKey?: string | null;
  createdAt: string;
}

interface Customer {
  id: string;
  name: string;
  pppoeUser: string | null;
  phone: string | null;
  status: string;
  address: string | null;
}

interface Staff {
  id: string;
  name: string;
  username: string;
  role: string;
  isActive: boolean;
}

interface Ticket {
  id: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  isSlaBreached: boolean;
  elapsedHours: number;
  customer: Customer;
  staff: Staff | null;
  messages: TicketMessage[];
}

export default function TicketsDashboardPage() {
  const { lang, t, date } = useLanguage();
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  
  // Filter States
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Dropdown Staff list for assignation
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');

  // Reply message text
  // One draft per ticket: text written for one customer must not go to the next.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const ticketId = selectedTicket?.id ?? '';
  const replyMessage = drafts[ticketId] ?? '';
  const setReply = (id: string, text: string) => setDrafts((d) => ({ ...d, [id]: text }));
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Pending reason modal state
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [pendingNote, setPendingNote] = useState('');

  // Chat scroll anchor
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll inside chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedTicket?.id, selectedTicket?.messages.length]); // not at every poll: staff may be reading older messages

  const latestLoad = useRef(0); // an answer for an earlier filter can arrive last
  const loadTickets = useCallback(async () => {
    const load = ++latestLoad.current;
    try {
      const query = new URLSearchParams();
      if (categoryFilter) query.append('category', categoryFilter);
      if (statusFilter) query.append('status', statusFilter);

      const res = await apiFetch(`/api/tickets?${query.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && load === latestLoad.current) {
          setTickets(data.tickets);
          // Refresh the ticket open now, which may not be the one open when this was asked.
          setSelectedTicket((open) => open && (data.tickets.find((t: Ticket) => t.id === open.id) ?? open));
        }
      }
    } catch (err) {
      console.error('Failed to load tickets:', err);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, statusFilter]);

  const loadStaff = useCallback(async () => {
    // The assignee list needs VIEW_STAFF; other roles simply get no picker options.
    if (!can(getUser(), Action.VIEW_STAFF)) return;
    try {
      const res = await apiFetch('/api/staff');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.staff) {
          // Filter technicians and admins
          const filterStaff = data.staff.filter((s: Staff) => s.isActive && s.role !== 'reseller' && can(s.role, Action.MANAGE_TICKETS));
          setStaffList(filterStaff);
        }
      }
    } catch (err) {
      console.error('Failed to load staff list:', err);
    }
  }, []);

  // Apply a changed filter at once instead of at the next poll.
  const reloadOnFilter = useEffectEvent(() => { loadTickets(); });
  useEffect(() => afterEffect(reloadOnFilter), [categoryFilter, statusFilter]);

  // Poll for tickets every 15 seconds to keep dashboard fresh
  useEffect(() => {
    const interval = setInterval(() => {
      loadTickets();
    }, 15000);
    return () => clearInterval(interval);
  }, [loadTickets]);

  const handleAction = async (action: string, extraParams: Record<string, unknown> = {}) => {
    if (!selectedTicket) return;

    try {
      const res = await apiFetch(`/api/tickets/${selectedTicket.id}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          ...extraParams
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        // The answer has no customer or messages; keep those already on screen.
        setSelectedTicket((open) => (open && open.id === data.ticket.id ? { ...open, ...data.ticket } : open));
        loadTickets();
        setShowPendingModal(false);
        setPendingNote('');
        setSelectedStaffId('');
      } else {
        alert(t(data.error || 'Gagal mengeksekusi tindakan.'));
      }
    } catch (err) {
      console.error('Action error:', err);
      alert(t('Terjadi kesalahan saat memproses permintaan.'));
    }
  };

  const sendPhoto = async (file: File) => {
    if (!selectedTicket) return;
    setIsSendingReply(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await apiFetch(`/api/tickets/${selectedTicket.id}/messages`, { method: 'POST', body: form });
      const data = await res.json();
      if (res.ok && data.success) loadTickets();
      else alert(t(data.error || 'Gagal mengirim pesan.'));
    } catch {
      alert(t('Gagal mengirim pesan.'));
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyMessage.trim()) return;
    const { id } = selectedTicket;

    setIsSendingReply(true);
    try {
      const res = await apiFetch(`/api/tickets/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: replyMessage.trim() })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setReply(id, '');
        loadTickets();
      } else {
        alert(t(data.error || 'Gagal mengirim pesan.'));
      }
    } catch (err) {
      console.error('Reply error:', err);
      alert(t('Gagal mengirim pesan.'));
    } finally {
      setIsSendingReply(false);
    }
  };

  // Filter tickets by search bar locally
  const filteredTickets = tickets.filter(t => {
    const term = search.toLowerCase();
    return (
      t.subject.toLowerCase().includes(term) ||
      t.customer.name.toLowerCase().includes(term) ||
      (t.customer.pppoeUser && t.customer.pppoeUser.toLowerCase().includes(term)) ||
      t.id.toLowerCase().includes(term.replace('#', '').trim())
    );
  });

  const loadOnMount = useEffectEvent(() => {
    const userObj = getUser();
    setCurrentUser(userObj);
    loadTickets();
    loadStaff();
  });
  useEffect(() => afterEffect(loadOnMount), []);

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px', height: 'calc(100vh - 120px)' }}>
      {/* Header and Toolbar */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t('Helpdesk & SLA Tickets')}</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>{t('Pantau aduan gangguan, tagihan, mutasi, dan tanggapi kendala pelanggan.')}</p>
        </div>
      </div>

      {/* Main Layout Area */}
      <div className="tickets-layout" style={{ display: 'grid', gridTemplateColumns: '380px 1fr', gap: '20px', flex: 1, minHeight: 0 }}>
        
        {/* Left Side: Ticket List & Search */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px', minHeight: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ position: 'relative' }}>
              <Search size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--text-muted)' }} />
              <input 
                className="form-input" 
                style={{ paddingLeft: '38px', width: '100%' }}
                placeholder={t('Cari ID, subjek, nama...')} 
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <select 
                className="form-select text-xs" 
                value={statusFilter}
                onChange={e => { setStatusFilter(e.target.value); setLoading(true); }}
              >
                <option value="">{t('Semua Status')}</option>
                <option value="OPEN">{t('OPEN')}</option>
                <option value="IN_PROGRESS">{t('IN PROGRESS')}</option>
                <option value="PENDING">{t('PENDING')}</option>
                <option value="RESOLVED">{t('RESOLVED')}</option>
                <option value="CLOSED">{t('CLOSED')}</option>
              </select>

              <select 
                className="form-select text-xs" 
                value={categoryFilter}
                onChange={e => { setCategoryFilter(e.target.value); setLoading(true); }}
              >
                <option value="">{t('Semua Kategori')}</option>
                <option value="GANGGUAN">{t('GANGGUAN')}</option>
                <option value="TAGIHAN">{t('TAGIHAN')}</option>
                <option value="MUTASI">{t('MUTASI')}</option>
                <option value="GANTI_PASSWORD">{t('GANTI PASSWORD')}</option>
                <option value="LAINNYA">{t('LAINNYA')}</option>
              </select>
            </div>
          </div>

          {/* Scrollable list */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {loading ? (
              <div className="text-center text-muted py-6 text-xs">{t('Memuat tiket...')}</div>
            ) : filteredTickets.length === 0 ? (
              <div className="text-center text-muted py-6 text-xs flex flex-col items-center gap-2">
                <Inbox size={24} style={{ opacity: 0.4 }} />
                {t('Tidak ada tiket ditemukan.')}
              </div>
            ) : (
              filteredTickets.map(ticket => {
                const isSelected = selectedTicket?.id === ticket.id;
                return (
                  <div 
                    key={ticket.id}
                    onClick={() => { setSelectedTicket(ticket); setSelectedStaffId(''); }}
                    style={{
                      padding: '12px',
                      borderRadius: 'var(--radius-md)',
                      background: isSelected ? 'rgba(59, 130, 246, 0.12)' : 'rgba(255, 255, 255, 0.02)',
                      border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      position: 'relative'
                    }}
                    className="hover-trigger"
                  >
                    {/* SLA Warning Indicator */}
                    {ticket.isSlaBreached && (
                      <span style={{
                        position: 'absolute',
                        top: '12px',
                        right: '12px',
                        background: 'var(--danger)',
                        color: '#fff',
                        fontSize: '9px',
                        fontWeight: 'bold',
                        padding: '1px 5px',
                        borderRadius: '3px',
                        animation: 'pulse 1.5s infinite'
                      }} title={t('SLA Terlampaui (>24 Jam)')}>
                        {t('⚠️ SLA')}
                      </span>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'between', alignItems: 'center', marginBottom: '6px' }}>
                      <span className="font-mono text-xs text-muted" style={{ fontSize: '10px' }}>{ticketCode(ticket.id)}</span>
                      <span className="text-xs text-muted">
                        {date(ticket.createdAt, { day: 'numeric', month: 'short' })}
                      </span>
                    </div>

                    <div className="font-semibold text-sm truncate" style={{ color: isSelected ? 'var(--foreground)' : 'var(--text-primary)', maxWidth: '280px' }}>
                      {ticket.subject}
                    </div>

                    <div className="text-xs text-muted mt-1 truncate" style={{ maxWidth: '280px' }}>
                      {t('Pelanggan:')}{' '}<strong>{ticket.customer.name}</strong>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' }}>
                      <span className="badge text-xs" style={{ background: 'rgba(255,255,255,0.06)', color: 'var(--text-secondary)' }}>
                        {t(ticket.category)}
                      </span>

                      <span className={`badge text-xs ${
                        ticket.status === 'OPEN' ? 'badge-isolir' : 
                        ticket.status === 'IN_PROGRESS' ? 'badge-active' :
                        ticket.status === 'PENDING' ? 'badge-draft' :
                        ticket.status === 'RESOLVED' ? 'badge-lunas' : 'badge-nonaktif'
                      }`}>
                        {t(ticket.status)}
                      </span>

                      {ticket.staff && (
                        <span className="badge text-xs badge-info" style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <User size={10} /> {ticket.staff.name.split(' ')[0]}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Ticket Conversation & Actions */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', padding: 0, minHeight: 0, overflow: 'hidden' }}>
          {selectedTicket ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              
              {/* Header Info Panel */}
              <div style={{ padding: '20px', borderBottom: '1px solid var(--border)', background: 'rgba(255, 255, 255, 0.01)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="font-mono text-xs text-muted">{t('TIKET {id}', { id: ticketCode(selectedTicket.id) })}</span>
                      <span className={`badge ${
                        selectedTicket.status === 'OPEN' ? 'badge-isolir' : 
                        selectedTicket.status === 'IN_PROGRESS' ? 'badge-active' :
                        selectedTicket.status === 'PENDING' ? 'badge-draft' :
                        selectedTicket.status === 'RESOLVED' ? 'badge-lunas' : 'badge-nonaktif'
                      }`}>
                        {t(selectedTicket.status)}
                      </span>
                      <span className="badge" style={{ background: 'rgba(99, 132, 255, 0.15)', color: 'var(--primary-clr)' }}>
                        {t(selectedTicket.category)}
                      </span>
                      {selectedTicket.isSlaBreached && (
                        <span className="badge badge-danger" style={{ animation: 'pulse 1.5s infinite', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <AlertTriangle size={12} />{' '}{t('SLA Terlampaui (')}{selectedTicket.elapsedHours}{' '}{t('jam)')}
                        </span>
                      )}
                    </div>
                    <h3 style={{ margin: '8px 0 0 0', fontSize: '18px', fontWeight: 800 }}>{selectedTicket.subject}</h3>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'end', gap: '4px', textAlign: 'right' }}>
                    <div className="text-sm font-semibold">{selectedTicket.customer.name}</div>
                    <div className="text-xs text-muted">{t('PPPoE: {pppoeUser} | Phone: {phone}', { pppoeUser: selectedTicket.customer.pppoeUser || '-', phone: selectedTicket.customer.phone || '-' })}</div>
                    {selectedTicket.staff ? (
                      <div className="text-xs text-muted" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                        <UserCheck size={12} className="text-success" />{' '}{t('Ditangani oleh:')}{' '}<strong>{selectedTicket.staff.name}</strong>
                      </div>
                    ) : (
                      <div className="text-xs text-danger" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                        <Clock size={12} />{' '}{t('Belum ada penanganan')}
                      </div>
                    )}
                  </div>
                </div>

                {/* Workflow Actions Row */}
                <div style={{ display: 'flex', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--border)', paddingTop: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                  
                  {/* self claim ticket */}
                  {selectedTicket.status === 'OPEN' && (
                    <button 
                      className="btn btn-primary btn-sm"
                      onClick={() => handleAction('CLAIM')}
                    >
                      {t('🛠️ Tangani Laporan (Claim)')}
                    </button>
                  )}

                  {/* Assign to technicians (Admins only) */}
                  {can(currentUser, Action.VIEW_STAFF) && ['OPEN', 'IN_PROGRESS', 'PENDING'].includes(selectedTicket.status) && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <select 
                        className="form-select text-xs"
                        style={{ height: '32px', minWidth: '160px' }}
                        value={selectedStaffId}
                        onChange={e => setSelectedStaffId(e.target.value)}
                      >
                        <option value="">{t('-- Pilih Staf Teknisi --')}</option>
                        {staffList.map(s => (
                          <option key={s.id} value={s.id}>{s.name} ({t(s.role)})</option>
                        ))}
                      </select>
                      <button 
                        className="btn btn-ghost btn-sm"
                        style={{ height: '32px' }}
                        onClick={() => handleAction('ASSIGN', { staffId: selectedStaffId })}
                        disabled={!selectedStaffId}
                      >
                        {t('Tugaskan')}
                      </button>
                    </div>
                  )}

                  {/* Move to pending or resolved status */}
                  {['OPEN', 'IN_PROGRESS', 'PENDING'].includes(selectedTicket.status) && (
                    <>
                      <button 
                        className="btn btn-success btn-sm ml-auto"
                        onClick={() => handleAction('RESOLVE')}
                      >
                        {t('✅ Selesaikan Tiket (RESOLVED)')}
                      </button>
                      <button 
                        className="btn btn-warning btn-sm"
                        onClick={() => { setPendingNote(''); setShowPendingModal(true); }}
                      >
                        {t('⏳ Pending Pekerjaan')}
                      </button>
                    </>
                  )}

                  {/* Close ticket */}
                  {selectedTicket.status === 'RESOLVED' && (
                    <button 
                      className="btn btn-ghost btn-sm ml-auto"
                      onClick={() => handleAction('CLOSE')}
                    >
                      {t('🔒 Tutup Tiket Permanen (CLOSE)')}
                    </button>
                  )}
                </div>
              </div>

              {/* Chat Thread Area */}
              <div style={{ flex: 1, padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', background: 'rgba(0, 0, 0, 0.15)' }}>
                {selectedTicket.messages.length === 0 ? (
                  <div className="text-center text-muted text-xs py-6">{t('Belum ada percakapan.')}</div>
                ) : (
                  selectedTicket.messages.map((m) => {
                    const isSystem = m.sender === 'Sistem';
                    const isCustomer = m.sender === 'customer';
                    
                    if (isSystem) {
                      return (
                        <div key={m.id} style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
                          <span style={{
                            background: 'rgba(255,255,255,0.04)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-muted)',
                            fontSize: '11px',
                            padding: '4px 12px',
                            borderRadius: '12px',
                            textAlign: 'center',
                            maxWidth: '80%'
                          }}>
                            ⚙️ {m.message} ({clockTime(m.createdAt, lang)})
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div 
                        key={m.id} 
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: isCustomer ? 'flex-start' : 'flex-end',
                          maxWidth: '70%',
                          alignSelf: isCustomer ? 'flex-start' : 'flex-end'
                        }}
                      >
                        <div className="text-xs text-muted mb-0.5" style={{ fontSize: '10px' }}>
                          {isCustomer ? t('👤 Pelanggan') : `👷 ${m.sender}`}
                        </div>
                        <div style={{
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-md)',
                          background: isCustomer ? 'rgba(255, 255, 255, 0.04)' : 'rgba(59, 130, 246, 0.2)',
                          border: isCustomer ? '1px solid var(--border)' : '1px solid rgba(59, 130, 246, 0.4)',
                          color: '#fff',
                          wordBreak: 'break-word',
                          lineHeight: '1.4',
                          fontSize: '13px'
                        }}>
                          {m.photoKey && <TicketPhoto src={`/api/tickets/${selectedTicket.id}/photos/${m.id}`} />}
                          {m.message}
                        </div>
                        <div className="text-xs text-muted mt-0.5" style={{ fontSize: '9px' }}>
                          {clockTime(m.createdAt, lang)}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Chat Input form */}
              {selectedTicket.status !== 'CLOSED' ? (
                <form className="p-4 flex gap-2.5 border-t" onSubmit={handleSendReply} style={{ borderColor: 'var(--border)', background: 'rgba(255, 255, 255, 0.01)' }}>
                  <PhotoButton disabled={isSendingReply} onPick={sendPhoto} />
                  <input 
                    className="form-input flex-1 animate-in"
                    placeholder={t('Balas pesan ke pelanggan...')}
                    value={replyMessage}
                    onChange={e => setReply(ticketId, e.target.value)}
                    disabled={isSendingReply}
                  />
                  <button className="btn btn-primary btn-icon" type="submit" disabled={isSendingReply || !replyMessage.trim()}>
                    <Send size={15} />
                  </button>
                </form>
              ) : (
                <div className="p-4 text-center text-xs text-muted" style={{ background: 'rgba(0, 0, 0, 0.2)' }}>
                  {t('🔒 Tiket ini telah ditutup secara permanen. Percakapan dinonaktifkan.')}
                </div>
              )}

            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
              <MessageSquare size={48} style={{ opacity: 0.2, marginBottom: '16px' }} />
              <h3>{t('Pilih Tiket Laporan')}</h3>
              <p className="text-xs">{t('Klik salah satu tiket di sebelah kiri untuk melihat detail penanganan dan riwayat aduan pelanggan.')}</p>
            </div>
          )}
        </div>

      </div>

      {/* Pending Note Modal */}
      {showPendingModal && (
        <div className="modal-overlay" onClick={() => setShowPendingModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '440px', width: '90%' }}>
            <div className="modal-header">
              <h3>{t('Pending Penanganan Tiket')}</h3>
              <button className="modal-close" onClick={() => setShowPendingModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p className="text-xs text-muted">{t('Berikan alasan pending (misal: menunggu material, cuaca buruk, atau pelanggan tidak ada di rumah).')}</p>
              <textarea 
                className="form-input" 
                style={{ minHeight: '80px' }}
                placeholder={t('Tulis alasan penundaan...')}
                value={pendingNote}
                onChange={e => setPendingNote(e.target.value)}
              />
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'end', gap: '8px' }}>
              <button className="btn btn-ghost" onClick={() => setShowPendingModal(false)}>{t('Batal')}</button>
              <button 
                className="btn btn-warning" 
                disabled={!pendingNote.trim()}
                onClick={() => handleAction('PENDING', { note: pendingNote.trim() })}
              >
                {t('Simpan & Pending')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
