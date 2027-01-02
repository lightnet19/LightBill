'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { translate } from '@/lib/i18n';
import { ispCountry } from '@/lib/isp-money';
import { useEffect, useState, useRef, useCallback, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { apiFetch, formatDateTime, timeAgo } from '@/lib/api';
import AuthImage from '@/components/AuthImage';
import { errorMessage } from '@/lib/errors';
import { phoneIncludes } from '@/lib/phone-search';

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  pppoeUser: string | null;
  pppoePass?: string | null;
}

interface Staff {
  id: string;
  name: string;
  role: string;
}

interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: 'customer' | 'staff' | 'bot' | 'system';
  senderId: string | null;
  senderName: string | null;
  content: string;
  contentType: string;
  metadata: string | null;
  isRead: boolean;
  createdAt: string;
}

interface Conversation {
  id: string;
  tenantId: string;
  customerId: string;
  assignedTo: string | null;
  channel: 'web' | 'whatsapp';
  status: 'open' | 'resolved' | 'closed';
  subject: string | null;
  lastMessageAt: string;
  unreadByStaff: number;
  unreadByCustomer: number;
  customer: Customer;
  staff: Staff | null;
  messages?: ChatMessage[];
}

export default function LiveChatPage() {
  const { lang, t, ispLanguage } = useLanguage();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedChat, setSelectedChat] = useState<Conversation | null>(null);
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [search, setSearch] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);

  // Fetch list of conversations
  const loadConversations = useCallback(async (showSilence = false) => {
    if (!showSilence) setLoadingList(true);
    try {
      const res = await apiFetch(`/api/chat?status=${statusFilter}`);
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
      }
    } catch (err) {
      console.error('Failed to load conversations:', err);
    } finally {
      if (!showSilence) setLoadingList(false);
    }
  }, [statusFilter]);

  // Load selected conversation detail
  const openChat = useRef<string | null>(null);
  const loadChatDetails = useCallback(async (id: string) => {
    try {
      const res = await apiFetch(`/api/chat/${id}`);
      if (res.ok) {
        const data = await res.json();
        if (openChat.current !== id) return; // another chat was opened meanwhile
        setSelectedChat(data);
        // If unread, reload conversation list to update badges
        if (data.unreadByStaff > 0) {
          loadConversations(true);
        }
      }
    } catch (err) {
      console.error('Failed to load chat details:', err);
    } finally {
    }
  }, [loadConversations]);

  // Poll active chat and conversation list
  useEffect(() => {
    // Poll every 3 seconds
    pollingRef.current = setInterval(() => {
      loadConversations(true);
      if (selectedId) {
        loadChatDetails(selectedId);
      }
    }, 3000);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
      }
    };
  }, [selectedId, loadConversations, loadChatDetails]);

  // Scroll down for a new message only: every poll brings a new array, and
  // following that would pull staff away from the older messages they read.
  const lastMessageId = selectedChat?.messages?.at(-1)?.id;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageId]);

  const handleSelectChat = (id: string) => {
    setSelectedId(id);
    if (openChat.current !== id) setReplyText(''); // never send a draft to the wrong customer
    openChat.current = id;
    loadChatDetails(id);
  };

  const closeChat = () => {
    openChat.current = null; // a load still under way must not reopen it
    setSelectedId(null);
    setSelectedChat(null);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!replyText.trim() || !selectedId || sending) return;

    setSending(true);
    try {
      const res = await apiFetch(`/api/chat/${selectedId}`, {
        method: 'POST',
        body: JSON.stringify({
          content: replyText,
          contentType: 'text',
        }),
      });

      if (res.ok) {
        setReplyText('');
        // Reload details immediately
        await loadChatDetails(selectedId);
        loadConversations(true);
      } else {
        const data = await res.json();
        alert(t('Gagal mengirim pesan: {kesalahan}', { kesalahan: t(data.error || 'Terjadi kesalahan') }));
      }
    } catch (err) {
      alert(t('Gagal mengirim: {err}', { err: t(errorMessage(err)) }));
    } finally {
      setSending(false);
    }
  };

  const handleResolveChat = async () => {
    if (!selectedId) return;
    if (!confirm(t('Tandai percakapan ini selesai? Bot otomatis akan mengambil alih kembali.'))) return;

    try {
      const res = await apiFetch(`/api/chat/${selectedId}`, {
        method: 'PUT',
        body: JSON.stringify({ action: 'resolve' }),
      });

      if (res.ok) {
        closeChat();
        loadConversations();
      } else {
        alert(t('Gagal menutup percakapan. Coba lagi.'));
      }
    } catch (err) {
      alert(t('Gagal meresolusi chat: {err}', { err: t(errorMessage(err)) }));
    }
  };

  const handleAssignChat = async () => {
    if (!selectedId) return;
    try {
      const res = await apiFetch(`/api/chat/${selectedId}`, {
        method: 'PUT',
        body: JSON.stringify({ action: 'assign' }),
      });

      if (res.ok) {
        loadChatDetails(selectedId);
        loadConversations(true);
      } else {
        alert(t('Gagal mengambil alih percakapan. Coba lagi.'));
      }
    } catch (err) {
      alert(t('Gagal mengambil alih chat: {err}', { err: t(errorMessage(err)) }));
    }
  };

  // Predefined quick replies
  const quickReplies = [
    { label: 'Sapaan Pelanggan', text: 'Halo, terima kasih telah menghubungi kami. Ada yang bisa kami bantu hari ini?' },
    { label: 'Panduan Pembayaran', text: 'Anda dapat melihat dan membayar tagihan di portal pelanggan: {link}' },
    { label: 'Instruksi Restart Modem', text: 'Mohon coba matikan modem/router Anda selama 1-2 menit, lalu nyalakan kembali. Informasikan kembali jika indikator lampu sudah menyala stabil.' },
    { label: 'Konfirmasi Lunas', text: 'Pembayaran Anda telah kami verifikasi dan layanan Anda sudah aktif kembali. Silakan coba koneksi Anda.' },
  ];

  // Sent to the customer, so in the ISP's language; the link is this server's customer portal.
  const quickText = (text: string) => translate(text, ispLanguage, { link: `${window.location.origin}/client/login` });

  const handleQuickReply = (text: string) => {
    setReplyText((prev) => prev + text);
  };

  // Filter local conversation list by search query
  const filteredConversations = conversations.filter((c) => {
    const term = search.toLowerCase();
    return (
      c.customer.name.toLowerCase().includes(term) ||
      phoneIncludes(c.customer.phone, term, ispCountry()) ||
      (c.customer.pppoeUser && c.customer.pppoeUser.toLowerCase().includes(term))
    );
  });

  const reloadOnLoadConversations = useEffectEvent(() => {
    loadConversations();
  });
  useEffect(() => afterEffect(reloadOnLoadConversations), [loadConversations]);

  return (
    <div className="animate-in grid grid-cols-1 md:grid-cols-[350px_1fr]" style={{
      height: 'calc(100vh - 120px)',
      background: 'rgba(20, 20, 25, 0.4)',
      backdropFilter: 'blur(20px)',
      border: '1px solid var(--border)',
      borderRadius: '16px',
      overflow: 'hidden',
    }}>
      
      {/* LEFT COLUMN: CONVERSATION LIST */}
      {/* On a phone one column shows at a time: the list, or the opened chat. */}
      <div className={`${selectedId ? 'hidden md:flex' : 'flex'} flex-col min-w-0 min-h-0`} style={{
        borderRight: '1px solid var(--border)',
        height: '100%',
        background: 'rgba(255, 255, 255, 0.02)',
      }}>
        
        {/* Header/Search bar */}
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border)' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: '18px', fontWeight: 800 }}>{t('Live Chat Portal')}</h3>
          
          {/* Status Tabs */}
          <div style={{
            display: 'flex',
            background: 'rgba(255,255,255,0.06)',
            padding: '4px',
            borderRadius: '8px',
            marginBottom: '12px',
          }}>
            {(['open', 'resolved', 'all'] as const).map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                style={{
                  flex: 1,
                  padding: '6px 8px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  background: statusFilter === status ? 'var(--primary)' : 'transparent',
                  color: statusFilter === status ? '#fff' : 'var(--muted)',
                  border: 'none',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                  transition: 'all 0.2s',
                }}
              >
                {status === 'open' ? t('Aktif') : status === 'resolved' ? t('Selesai') : t('Semua')}
              </button>
            ))}
          </div>

          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }}>🔍</span>
            <input
              type="text"
              placeholder={t('Cari pelanggan...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="form-input"
              style={{
                width: '100%',
                paddingLeft: '32px',
                background: 'rgba(0,0,0,0.2)',
                border: '1px solid var(--border)',
                height: '36px',
                fontSize: '13px',
              }}
            />
          </div>
        </div>

        {/* List items */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
          {loadingList && conversations.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '40px' }}>{t('Memuat percakapan...')}</div>
          ) : filteredConversations.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '40px' }}>
              {t('Tidak ada percakapan ditemukan')}
            </div>
          ) : (
            filteredConversations.map((c) => {
              const isSelected = c.id === selectedId;
              const hasUnread = c.unreadByStaff > 0;
              const isBot = c.messages?.[0]?.senderType === 'bot';
              
              return (
                <div
                  key={c.id}
                  onClick={() => handleSelectChat(c.id)}
                  style={{
                    padding: '12px 16px',
                    margin: '4px 8px',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    background: isSelected 
                      ? 'rgba(var(--primary-rgb), 0.15)' 
                      : hasUnread 
                        ? 'rgba(255, 255, 255, 0.05)' 
                        : 'transparent',
                    border: isSelected 
                      ? '1px solid var(--primary)' 
                      : '1px solid transparent',
                    transition: 'all 0.2s',
                    position: 'relative',
                  }}
                  className="chat-list-item"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                    <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--foreground)' }}>
                      {c.customer.name}
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                      {timeAgo(c.lastMessageAt, lang)}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                    <span style={{ fontSize: '12px' }} title={c.channel === 'whatsapp' ? t('WhatsApp') : t('Web')}>
                      {c.channel === 'whatsapp' ? t('🚀 WA') : t('🌐 Web')}
                    </span>
                    {c.subject === 'livechat' && (
                      <span className="badge badge-online" style={{ fontSize: '9px', padding: '1px 5px' }}>
                        {t('Live')}
                      </span>
                    )}
                    {c.status === 'resolved' && (
                      <span className="badge badge-nonaktif" style={{ fontSize: '9px', padding: '1px 5px' }}>
                        {t('Selesai')}
                      </span>
                    )}
                  </div>

                  {/* Last message preview */}
                  <div style={{
                    fontSize: '12px',
                    color: hasUnread ? 'var(--foreground)' : 'var(--muted)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    fontWeight: hasUnread ? 'bold' : 'normal',
                  }}>
                    {isBot ? '🤖 ' : ''}
                    {c.messages?.[0]?.content || t('Belum ada pesan')}
                  </div>

                  {/* Unread badge */}
                  {hasUnread && (
                    <span style={{
                      position: 'absolute',
                      right: '16px',
                      bottom: '12px',
                      background: 'var(--danger)',
                      color: 'white',
                      fontSize: '10px',
                      fontWeight: 'bold',
                      borderRadius: '10px',
                      padding: '2px 6px',
                      lineHeight: 1,
                    }}>
                      {c.unreadByStaff}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: ACTIVE CONVERSATION */}
      <div className={`${selectedId ? 'flex' : 'hidden md:flex'} flex-col min-w-0 min-h-0`} style={{
        height: '100%',
        background: 'rgba(0, 0, 0, 0.1)',
      }}>
        {selectedChat ? (
          <>
            {/* Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              background: 'rgba(255,255,255,0.01)',
            }}>
              <button type="button" className="btn btn-ghost btn-sm md:hidden" onClick={closeChat}>{t('← Daftar chat')}</button>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{selectedChat.customer.name}</h4>
                  <span className={`badge badge-${selectedChat.customer.status === 'active' ? 'online' : selectedChat.customer.status}`} style={{ fontSize: '10px' }}>
                    {t(selectedChat.customer.status)}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px', display: 'flex', gap: '12px' }}>
                  {selectedChat.customer.phone && <span>📞 {selectedChat.customer.phone}</span>}
                  {selectedChat.customer.pppoeUser && <span>{t('🌐 PPPoE:')}{' '}<strong>{selectedChat.customer.pppoeUser}</strong></span>}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                {selectedChat.status === 'open' && (
                  <button
                    onClick={handleResolveChat}
                    className="btn btn-sm btn-success"
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    {t('✓ Selesaikan Chat')}
                  </button>
                )}
                {selectedChat.status === 'open' && (!selectedChat.assignedTo || selectedChat.subject !== 'livechat') ? (
                  <button
                    onClick={handleAssignChat}
                    className="btn btn-sm btn-primary"
                  >
                    {t('Ambil Alih')}
                  </button>
                ) : selectedChat.assignedTo && (
                  <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'flex', alignItems: 'center' }}>{t('Dipegang: {Staf}', { Staf: selectedChat.staff?.name || t('Staf') })}
                  </span>
                )}
              </div>
            </div>

            {/* Messages body */}
            <div style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}>
              {selectedChat.messages?.map((msg) => {
                const isSelf = msg.senderType === 'staff';
                const isBot = msg.senderType === 'bot';
                const isSystem = msg.senderType === 'system';
                
                if (isSystem) {
                  return (
                    <div
                      key={msg.id}
                      style={{
                        alignSelf: 'center',
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid var(--border)',
                        padding: '6px 14px',
                        borderRadius: '20px',
                        fontSize: '11px',
                        color: 'var(--muted)',
                        maxWidth: '80%',
                        textAlign: 'center',
                        margin: '8px 0',
                      }}
                    >
                      📢 {msg.content}
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    style={{
                      alignSelf: isSelf ? 'flex-end' : 'flex-start',
                      maxWidth: '70%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isSelf ? 'flex-end' : 'flex-start',
                    }}
                  >
                    {/* Sender Label */}
                    {!isSelf && (
                      <span style={{ fontSize: '10px', color: 'var(--muted)', marginBottom: '2px', marginLeft: '4px' }}>
                        {isBot ? t('🤖 Bot Otomatis') : msg.senderName || t('Pelanggan')}
                      </span>
                    )}

                    {/* Bubble Content */}
                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: '12px',
                        borderTopLeftRadius: isSelf ? '12px' : '0px',
                        borderTopRightRadius: isSelf ? '0px' : '12px',
                        background: isSelf
                          ? 'var(--primary)'
                          : isBot
                            ? 'rgba(255, 255, 255, 0.08)'
                            : 'rgba(255, 255, 255, 0.05)',
                        color: isSelf ? '#fff' : 'var(--foreground)',
                        border: isSelf 
                          ? 'none' 
                          : isBot 
                            ? '1px dashed rgba(255,255,255,0.15)' 
                            : '1px solid var(--border)',
                        fontSize: '14px',
                        lineHeight: '1.4',
                        boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
                      }}
                    >
                      {msg.contentType === 'image' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <AuthImage
                            src={msg.content}
                            alt={t('Attachment')}
                            style={{
                              maxWidth: '100%',
                              maxHeight: '200px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              border: '1px solid rgba(255,255,255,0.1)',
                            }}
                            onClick={(e) => window.open(e.currentTarget.src, '_blank')}
                          />
                          {msg.metadata && (
                            <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.6)', fontStyle: 'italic' }}>{t('OCR Result: {attachment}', { attachment: msg.content.includes('receipt') ? t('Payment Receipt Image') : t('Image attachment') })}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</span>
                      )}
                    </div>

                    {/* Timestamp */}
                    <span style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '4px', padding: '0 4px' }}>
                      {formatDateTime(msg.createdAt, lang)}
                    </span>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick replies & Input bar */}
            <div style={{
              padding: '16px 20px',
              borderTop: '1px solid var(--border)',
              background: 'rgba(0,0,0,0.15)',
            }}>
              {/* Quick replies */}
              <div style={{
                display: 'flex',
                gap: '8px',
                overflowX: 'auto',
                paddingBottom: '12px',
                marginBottom: '12px',
                borderBottom: '1px solid rgba(255,255,255,0.05)',
              }}>
                <span style={{ fontSize: '11px', color: 'var(--muted)', alignSelf: 'center', whiteSpace: 'nowrap', marginRight: '4px' }}>
                  {t('Balasan Cepat:')}
                </span>
                {quickReplies.map((reply, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleQuickReply(quickText(reply.text))}
                    className="btn btn-ghost btn-xs"
                    style={{
                      // The row scrolls; without this the phone rule (44px minimum) squeezes each button under its text.
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                      padding: '4px 10px',
                      fontSize: '11px',
                      borderRadius: '20px',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border)',
                    }}
                    title={translate(reply.text, ispLanguage)}
                  >
                    {t(reply.label)}
                  </button>
                ))}
              </div>

              {/* Form Input */}
              <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="text"
                  placeholder={t('Ketik pesan balasan...')}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  className="form-input"
                  style={{
                    flex: 1,
                    background: 'rgba(0,0,0,0.3)',
                    border: '1px solid var(--border)',
                    height: '42px',
                  }}
                  disabled={sending}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ minWidth: '80px', height: '42px' }}
                  disabled={sending || !replyText.trim()}
                >
                  {sending ? '...' : t('Kirim')}
                </button>
              </form>
            </div>
          </>
        ) : (
          <div style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            opacity: 0.6,
          }}>
            <div style={{ fontSize: '64px', marginBottom: '16px' }}>💬</div>
            <h4 style={{ margin: '0 0 8px 0', fontWeight: 800 }}>{t('Pilih Percakapan')}</h4>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--muted)' }}>
              {t('Silakan pilih percakapan di kolom kiri untuk mulai membalas pesan.')}
            </p>
          </div>
        )}
      </div>

    </div>
  );
}
