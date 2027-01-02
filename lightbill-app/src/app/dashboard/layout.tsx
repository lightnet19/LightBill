'use client';
import { useStoredUser } from '@/lib/use-stored-user';
import Image from 'next/image';
import { useEffect, useState, useRef, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { logout, hasSession } from '@/lib/api';
import PhoneTables from '@/components/PhoneTables';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import MobileNav from '@/components/MobileNav';
import { disablePush } from '@/lib/push-client';
import { useLanguage } from '@/components/LanguageProvider';
import { visibleNav } from '@/lib/nav-items';
import { Action, can } from '@/lib/permissions';
import { clearLoadFailures, useLoadFailed } from '@/lib/load-failures';

// Menu visibility mirrors API permissions (src/lib/permissions.ts). Items
// with `actions` are shown when the user holds any of them; items without
// `actions` are visible to every staff member.

interface PendingVerification {
  id: string;
  status: string;
  amount?: number | null;
  customer?: { name: string } | null;
}

interface PendingRegistration { id: string; nickname: string }

/** A list that failed to load would otherwise read as an empty one. */
function LoadFailureNotice() {
  const pathname = usePathname();
  const failed = useLoadFailed();
  const { t } = useLanguage();
  useEffect(() => clearLoadFailures, [pathname]);
  if (!failed) return null;
  return (
    <div className="alert alert-error mb-3" role="alert">
      <span>⚠️ {t('Sebagian data gagal dimuat, jadi daftar atau angka di halaman ini bisa tampak kosong.')}</span>
      <button className="btn btn-ghost btn-sm" onClick={() => window.location.reload()}>{t('Muat ulang')}</button>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { t, money } = useLanguage();
  // The poll below runs for as long as the user stays; it reads the language anew each time.
  const wording = useRef({ t, money });
  useEffect(() => { wording.current = { t, money }; }, [t, money]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  // Refs, not state: a new list on every poll must not restart the poll itself.
  const seenPendingIds = useRef<string[] | null>(null); // null until the first poll
  const [pendingRegCount, setPendingRegCount] = useState(0);
  const seenPendingRegIds = useRef<string[] | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const unreadChatCountRef = useRef(0);
  const storedUser = useStoredUser();
  const user = storedUser && storedUser.role !== 'reseller' ? storedUser : null;

  useEffect(() => {
    if (storedUser === undefined) return; // not read yet
    if (!storedUser) router.push('/');
    else if (storedUser.role === 'reseller') router.push('/reseller');
  }, [storedUser, router]);

  useEffect(() => {
    if (!user) return;
    
    let isMounted = true;
    const checkSubscription = async () => {
      try {
        if (!hasSession()) return;
        
        const res = await fetch('/api/tenant/subscription', {
          credentials: 'same-origin'
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.subscription?.status === 'suspended') {
            router.push('/suspended');
          }
        }
      } catch (err) {
        console.error('Failed to check subscription status in layout:', err);
      }
    };
    checkSubscription();
    return () => { isMounted = false; };
  }, [user, router]);

  // Polling to get manual payment verification and trigger toasts
  useEffect(() => {
    if (!user) return;
    
    let isMounted = true;
    const fetchPendingCount = async () => {
      if (!can(user, Action.VERIFY_PAYMENTS)) return;
      try {
        if (!hasSession()) return;
        
        const res = await fetch('/api/finance/verifikasi', {
          credentials: 'same-origin'
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.verifications) {
            const pendingList = (data.verifications as PendingVerification[]).filter((v) => v.status === 'pending');
            const pendingIds = pendingList.map((v) => v.id);
            setPendingCount(pendingList.length);

            // Compare to see if there are new pending verifications
            const seen = seenPendingIds.current;
            if (seen) {
              const newItems = pendingList.filter((v) => !seen.includes(v.id));
              if (newItems.length > 0) {
                const latest = newItems[0];
                const { t, money } = wording.current;
                const custName = latest.customer?.name || t('Pelanggan');
                const estAmount = latest.amount ? money(latest.amount) : t('Nominal belum teridentifikasi');
                
                // Show custom toast alert
                setToastMessage(t('📑 Bukti bayar baru dari {name} ({amount}) membutuhkan verifikasi!', { name: custName, amount: estAmount }));
              }
            }
            
            seenPendingIds.current = pendingIds;
          }
        }
      } catch (err) {
        console.error('Failed to poll pending manual verifications:', err);
      }
    };

    const fetchPendingRegCount = async () => {
      if (!can(user, Action.APPROVE_REGISTRATION)) return;
      try {
        if (!hasSession()) return;
        
        const res = await fetch('/api/field-registration?status=pending', {
          credentials: 'same-origin'
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setPendingRegCount(data.length);
            const regs = data as PendingRegistration[];
            const pendingIds = regs.map((r) => r.id);
            
            const seen = seenPendingRegIds.current;
            if (seen && can(user, Action.APPROVE_REGISTRATION)) {
              const newItems = regs.filter((r) => !seen.includes(r.id));
              if (newItems.length > 0) {
                const latest = newItems[0];
                setToastMessage(wording.current.t('📝 Registrasi lapangan baru dari {name} membutuhkan persetujuan!', { name: latest.nickname }));
              }
            }
            seenPendingRegIds.current = pendingIds;
          }
        }
      } catch (err) {
        console.error('Failed to poll pending field registrations:', err);
      }
    };

    const fetchUnreadChatCount = async () => {
      if (!can(user, Action.USE_LIVECHAT)) return;
      try {
        if (!hasSession()) return;
        
        const res = await fetch('/api/chat/unread', {
          credentials: 'same-origin'
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          const count = data.unreadCount || 0;
          if (count > unreadChatCountRef.current) {
            const audio = new Audio('/audio/ding.mp3');
            audio.play().catch(() => {});
          }
          unreadChatCountRef.current = count;
          setUnreadChatCount(count);
        }
      } catch (err) {
        console.error('Failed to poll unread chat count:', err);
      }
    };

    fetchPendingCount();
    fetchPendingRegCount();
    fetchUnreadChatCount();
    // Poll every 5 seconds for faster real-time live chat response
    const interval = setInterval(() => {
      fetchPendingCount();
      fetchPendingRegCount();
      fetchUnreadChatCount();
    }, 5000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [user]);

  const handleLogout = async () => {
    await disablePush().catch(() => {}); // a shared phone must stop receiving this person's notices
    await logout();
    router.push('/');
  };

  if (!user) return null;

  const visibleSections = visibleNav(user.role);

  const normalizedPathname = pathname;

  // The longest menu entry containing this path: the one to highlight, and whose
  // name a sub-page keeps.
  const current = visibleSections
    .flatMap((section) => section.items)
    .filter((item) => normalizedPathname === item.href || normalizedPathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const pageTitle = t(current?.label ?? 'Dashboard');

  return (
    <div className="app-layout">
      <PhoneTables />
      {/* Toast Alert */}
      {toastMessage && (
        <div className="custom-toast" style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          backgroundColor: '#1e293b',
          color: '#f8fafc',
          borderLeft: '4px solid #f59e0b',
          padding: '16px 20px',
          borderRadius: '8px',
          boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3), 0 4px 6px -4px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          zIndex: 9999,
          maxWidth: '380px',
          animation: 'slideIn 0.3s ease-out'
        }}>
          <div style={{ fontSize: '20px' }}>🔔</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '2px', color: '#f59e0b' }}>{t('Notifikasi Peninjauan')}</div>
            <div style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: '1.4' }}>{toastMessage}</div>
          </div>
          <button 
            onClick={() => setToastMessage(null)}
            style={{ 
              background: 'none', 
              border: 'none', 
              color: '#94a3b8', 
              cursor: 'pointer', 
              fontSize: '18px',
              fontWeight: 'bold',
              padding: '0 4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            ×
          </button>
        </div>
      )}

      <div className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Image src="/Logo Light.Net.png" alt="Light.Bill Logo" width={32} height={32} style={{ objectFit: 'contain' }} />
          <div className="sidebar-brand-text">
            <h1 style={{ fontSize: '15px', fontWeight: 800, margin: 0 }}>Light.Bill</h1>
            <span style={{ fontSize: '11px' }}>{user.tenantName}</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          {visibleSections.map(section => (
            <div className="sidebar-section" key={section.section}>
              <div className="sidebar-section-title">{t(section.section)}</div>
              {section.items.map(item => {
                const isActive = item.href === current?.href;
                const targetHref = item.href;
                return (
                  <button key={item.href}
                    className={`sidebar-link ${isActive ? 'active' : ''}`}
                    onClick={() => { router.push(targetHref); setSidebarOpen(false); }}
                    style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                    <span>{item.icon}</span>
                    <span style={{ flex: 1, textAlign: 'left', marginLeft: '8px' }}>{t(item.label)}</span>
                    {item.href === '/dashboard/livechat' && unreadChatCount > 0 && (
                      <span className="nav-badge" style={{
                        background: '#ef4444',
                        color: 'white',
                        fontSize: '10px',
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        lineHeight: '1',
                        marginRight: '8px'
                      }}>
                        {unreadChatCount}
                      </span>
                    )}
                    {item.href === '/dashboard/finance/verifikasi' && pendingCount > 0 && (
                      <span className="nav-badge" style={{
                        background: '#ef4444',
                        color: 'white',
                        fontSize: '10px',
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        lineHeight: '1',
                        marginLeft: 'auto'
                      }}>
                        {pendingCount}
                      </span>
                    )}
                    {item.href === '/dashboard/registrasi' && can(user, Action.APPROVE_REGISTRATION) && pendingRegCount > 0 && (
                      <span className="nav-badge" style={{
                        background: '#3b82f6',
                        color: 'white',
                        fontSize: '10px',
                        fontWeight: 'bold',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        lineHeight: '1',
                        marginLeft: 'auto'
                      }}>
                        {pendingRegCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-avatar">{user.name?.charAt(0)?.toUpperCase()}</div>
          <div className="sidebar-user-info">
            <div className="name">{user.name}</div>
            <div className="role">{t(user.role)}</div>
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={handleLogout} title={t('Keluar')}>🚪</button>
        </div>
      </aside>

      <div className="main-content">
        <header className="main-header">
          <div className="flex items-center gap-2">
            <button className="mobile-menu-btn" onClick={() => setSidebarOpen(true)}>☰</button>
            <h2>{pageTitle}</h2>
          </div>
          <div className="main-header-actions" style={{ gap: '16px' }}>
            <LanguageSwitcher />
            <ThemeSwitcher />
            <span className="text-sm text-muted header-role">{user.role === 'admin' ? '🔴' : user.role === 'kasir' ? '🔵' : '🟢'} {t(user.role)}</span>
          </div>
        </header>
        <main className="page-content">
          <LoadFailureNotice />
          {children}
        </main>
      </div>
      <MobileNav role={user.role} onMenu={() => setSidebarOpen(true)} />
    </div>
  );
}
