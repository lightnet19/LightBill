'use client';
import { useEffect, useState, useRef, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { getUser } from '@/lib/api';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { Action, can } from '@/lib/permissions';

const NAV_ITEMS = [
  { section: 'Menu Utama', items: [
    { href: '/dashboard', label: 'Dashboard', icon: '📊', allowedRoles: ['owner', 'admin', 'noc', 'kasir', 'teknisi'] },
    { href: '/dashboard/pelanggan', label: 'Pelanggan', icon: '👥', action: Action.VIEW_CUSTOMERS, allowedRoles: ['owner', 'admin', 'kasir', 'teknisi'] },
    { href: '/dashboard/billing', label: 'Billing & Tagihan', icon: '💳', action: Action.VIEW_BILLING, allowedRoles: ['owner', 'admin', 'kasir'] },
    { href: '/dashboard/registrasi', label: 'Registrasi Lapangan', icon: '📝', allowedRoles: ['owner', 'admin', 'kasir', 'teknisi'] },
    { href: '/dashboard/monitor', label: 'Monitor Koneksi', icon: '📡', action: Action.MONITOR_NETWORK, allowedRoles: ['owner', 'admin', 'noc'] },
  ]},
  { section: 'Jaringan', items: [
    { href: '/dashboard/routers', label: 'Router Manager', icon: '🔧', action: Action.VIEW_NETWORK, allowedRoles: ['owner', 'admin', 'noc'] },
    { href: '/dashboard/olt', label: 'OLT Manager', icon: '⚡', action: Action.MANAGE_NETWORK, allowedRoles: ['owner', 'admin', 'noc'] },
    { href: '/dashboard/paket', label: 'Paket Layanan', icon: '📦', action: Action.VIEW_NETWORK, allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/hotspot', label: 'Hotspot & Voucher', icon: '📶', allowedRoles: ['owner', 'admin', 'kasir'] },
    { href: '/dashboard/network', label: 'Network & ODP', icon: '🕸️', action: Action.VIEW_NETWORK, allowedRoles: ['owner', 'admin', 'noc'] },
  ]},
  { section: 'Komunikasi', items: [
    { href: '/dashboard/livechat', label: 'Live Chat', icon: '💬', allowedRoles: ['owner', 'admin', 'kasir'] },
    { href: '/dashboard/tickets', label: 'Helpdesk Tickets', icon: '🎫', action: Action.VIEW_TICKETS, allowedRoles: ['owner', 'admin', 'noc', 'kasir', 'teknisi'] },
    { href: '/dashboard/whatsapp', label: 'WhatsApp Blast', icon: '🚀', allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/templates', label: 'Template Pesan', icon: '📝', allowedRoles: ['owner', 'admin'] },
  ]},
  { section: 'Laporan & Staf', items: [
    { href: '/dashboard/finance', label: 'Pembukuan Kas', icon: '💵', action: Action.VIEW_FINANCIALS, allowedRoles: ['owner', 'admin', 'kasir'] },
    { href: '/dashboard/finance/verifikasi', label: 'Verifikasi Bukti Bayar', icon: '📑', action: Action.VERIFY_PAYMENTS, allowedRoles: ['owner', 'admin', 'kasir'] },
    { href: '/dashboard/analytics', label: 'Analitik & Prediksi Churn', icon: '📈', allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/inventory', label: 'Stok & Inventaris', icon: '🗃️', action: Action.VIEW_INVENTORY, allowedRoles: ['owner', 'admin', 'noc'] },
    { href: '/dashboard/staff', label: 'Karyawan & Absensi', icon: '👷', action: Action.VIEW_STAFF, allowedRoles: ['owner', 'admin', 'teknisi'] },
    { href: '/dashboard/payroll', label: 'Penggajian & Insentif', icon: '💸', action: Action.MANAGE_PAYROLL, allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/logs', label: 'Log Aktivitas', icon: '📜', allowedRoles: ['owner', 'admin', 'noc'] },
    { href: '/dashboard/settings/setup-guide', label: 'Setup Guide & Isolir', icon: '🛠️', action: Action.MANAGE_SETTINGS, allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/settings/changelog', label: 'Changelog Sistem', icon: '📜', action: Action.MANAGE_SETTINGS, allowedRoles: ['owner', 'admin'] },
    { href: '/dashboard/settings', label: 'Pengaturan ISP', icon: '⚙️', action: Action.MANAGE_SETTINGS, allowedRoles: ['owner', 'admin'] },
  ]},
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<Record<string, string> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [seenPendingIds, setSeenPendingIds] = useState<string[]>([]);
  const [pendingRegCount, setPendingRegCount] = useState(0);
  const [seenPendingRegIds, setSeenPendingRegIds] = useState<string[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const unreadChatCountRef = useRef(0);
  const [announcements, setAnnouncements] = useState<any[]>([]);

  useEffect(() => {
    const u = getUser();
    if (!u) { router.push('/'); return; }
    if (u.role === 'reseller') {
      router.push(`/t/${u.tenantSlug || 'demo'}/reseller`);
      return;
    }
    setUser(u);
  }, [router]);

  useEffect(() => {
    if (!user) return;
    
    let isMounted = true;
    const checkSubscription = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;
        
        const res = await fetch('/api/tenant/subscription', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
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

  useEffect(() => {
    let isMounted = true;
    const fetchAnnouncements = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;
        
        const res = await fetch('/api/platform/announcements', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && Array.isArray(data.announcements)) {
            setAnnouncements(data.announcements);
          }
        }
      } catch (err) {
        console.error('Failed to load announcements:', err);
      }
    };
    fetchAnnouncements();
    return () => { isMounted = false; };
  }, []);

  // Polling to get manual payment verification and trigger toasts
  useEffect(() => {
    if (!user) return;
    
    let isMounted = true;
    const fetchPendingCount = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;
        
        const res = await fetch('/api/finance/verifikasi', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (data.success && data.verifications) {
            const pendingList = data.verifications.filter((v: any) => v.status === 'pending');
            const pendingIds = pendingList.map((v: any) => v.id);
            setPendingCount(pendingList.length);

            // Compare to see if there are new pending verifications
            if (seenPendingIds.length > 0) {
              const newItems = pendingList.filter((v: any) => !seenPendingIds.includes(v.id));
              if (newItems.length > 0) {
                const latest = newItems[0];
                const custName = latest.customer?.name || 'Pelanggan';
                const estAmount = latest.amount ? `Rp ${latest.amount.toLocaleString('id-ID')}` : 'Nominal belum teridentifikasi';
                
                // Show custom toast alert
                setToastMessage(`📑 Bukti bayar baru dari ${custName} (${estAmount}) membutuhkan verifikasi!`);
              }
            }
            
            setSeenPendingIds(pendingIds);
          }
        }
      } catch (err) {
        console.error('Failed to poll pending manual verifications:', err);
      }
    };

    const fetchPendingRegCount = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;
        
        const res = await fetch('/api/field-registration?status=pending', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        
        if (res.ok && isMounted) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setPendingRegCount(data.length);
            const pendingIds = data.map((r: any) => r.id);
            
            if (seenPendingRegIds.length > 0 && (user.role === 'admin' || user.role === 'kasir')) {
              const newItems = data.filter((r: any) => !seenPendingRegIds.includes(r.id));
              if (newItems.length > 0) {
                const latest = newItems[0];
                setToastMessage(`📝 Registrasi lapangan baru dari ${latest.nickname} membutuhkan persetujuan!`);
              }
            }
            setSeenPendingRegIds(pendingIds);
          }
        }
      } catch (err) {
        console.error('Failed to poll pending field registrations:', err);
      }
    };

    const fetchUnreadChatCount = async () => {
      try {
        const token = localStorage.getItem('lnb_token');
        if (!token) return;
        
        const res = await fetch('/api/chat/unread', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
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
  }, [user, seenPendingIds, seenPendingRegIds]);

  const handleLogout = () => {
    localStorage.removeItem('lnb_token');
    localStorage.removeItem('lnb_user');
    router.push('/');
  };

  if (!user) return null;

  const isItemVisible = (item: any) => {
    if (item.allowedRoles && !item.allowedRoles.includes(user.role?.toLowerCase())) {
      return false;
    }
    if (item.action && !can(user.role, item.action)) {
      return false;
    }
    return true;
  };

  const visibleSections = NAV_ITEMS.map(section => ({
    ...section,
    items: section.items.filter(isItemVisible)
  })).filter(section => section.items.length > 0);

  const normalizedPathname = pathname.replace(/^\/t\/[^\/]+/, '') || '/';

  const pageTitle = (() => {
    for (const section of visibleSections) {
      for (const item of section.items) {
        if (normalizedPathname === item.href) return item.label;
      }
    }
    return 'Dashboard';
  })();

  return (
    <div className="app-layout">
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
            <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '2px', color: '#f59e0b' }}>Notifikasi Peninjauan</div>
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
          <img src="/Logo Light.Bill.png" alt="Light.Bill Logo" style={{ width: '32px', height: '32px', objectFit: 'contain' }} />
          <div className="sidebar-brand-text">
            <h1 style={{ fontSize: '15px', fontWeight: 800, margin: 0 }}>Light.Bill</h1>
            <span style={{ fontSize: '11px' }}>{user.tenantName}</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          {visibleSections.map(section => (
            <div className="sidebar-section" key={section.section}>
              <div className="sidebar-section-title">{section.section}</div>
              {section.items.map(item => {
                const isActive = normalizedPathname === item.href || (item.href !== '/dashboard' && normalizedPathname.startsWith(item.href));
                const targetHref = user.tenantSlug ? `/t/${user.tenantSlug}${item.href}` : item.href;
                return (
                  <button key={item.href}
                    className={`sidebar-link ${isActive ? 'active' : ''}`}
                    onClick={() => { router.push(targetHref); setSidebarOpen(false); }}
                    style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                    <span>{item.icon}</span>
                    <span style={{ flex: 1, textAlign: 'left', marginLeft: '8px' }}>{item.label}</span>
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
                    {item.href === '/dashboard/registrasi' && (user.role === 'admin' || user.role === 'kasir') && pendingRegCount > 0 && (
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
            <div className="role">{user.role}</div>
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={handleLogout} title="Logout">🚪</button>
        </div>
      </aside>

      <div className="main-content">
        <header className="main-header">
          <div className="flex items-center gap-8">
            <button className="mobile-menu-btn" onClick={() => setSidebarOpen(true)}>☰</button>
            <h2>{pageTitle}</h2>
          </div>
          <div className="main-header-actions" style={{ gap: '16px' }}>
            <ThemeSwitcher />
            <span className="text-sm text-muted">{user.role === 'admin' ? '🔴' : user.role === 'kasir' ? '🔵' : '🟢'} {user.role}</span>
          </div>
        </header>
        <main className="page-content">
          {announcements.map(a => (
            <div key={a.id} className={`alert alert-${a.type === 'maintenance' ? 'error' : a.type === 'warning' ? 'warning' : 'info'} mb-16`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>{a.type === 'maintenance' ? '🔧' : a.type === 'warning' ? '⚠️' : '💡'}</span>
                <div>
                  <strong>{a.title}</strong>: {a.content}
                </div>
              </div>
              <button 
                onClick={() => setAnnouncements(announcements.filter(item => item.id !== a.id))}
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold', lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          ))}
          {children}
        </main>
      </div>
    </div>
  );
}
