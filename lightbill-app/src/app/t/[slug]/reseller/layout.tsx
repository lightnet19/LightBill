'use client';
import { useEffect, useState, ReactNode } from 'react';
import { useRouter, usePathname, useParams } from 'next/navigation';
import { getUser } from '@/lib/api';
import ThemeSwitcher from '@/components/ThemeSwitcher';

const RESELLER_NAV_ITEMS = [
  { href: '', label: 'Dashboard', icon: '📊' },
  { href: '/vouchers', label: 'Beli & Kelola Voucher', icon: '📶' },
  { href: '/deposit', label: 'Top-Up Saldo', icon: '💵' },
  { href: '/referral', label: 'Referral Link', icon: '🔗' },
];

export default function ResellerLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const tenantSlug = params.slug as string;

  const [user, setUser] = useState<Record<string, string> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const u = getUser();
    if (!u) {
      router.push(`/t/${tenantSlug}/login`);
      return;
    }
    if (u.role !== 'reseller') {
      router.push('/dashboard');
      return;
    }
    setUser(u);
  }, [router, tenantSlug]);

  const handleLogout = () => {
    localStorage.removeItem('lnb_token');
    localStorage.removeItem('lnb_user');
    router.push(`/t/${tenantSlug}/login`);
  };

  if (!user) return null;

  const getPageTitle = () => {
    const normalizedPath = pathname.replace(`/t/${tenantSlug}/reseller`, '') || '';
    const item = RESELLER_NAV_ITEMS.find(i => i.href === normalizedPath);
    return item ? item.label : 'Reseller Portal';
  };

  return (
    <div className="app-layout">
      <div className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />
      
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <img src="/Logo Light.Bill.png" alt="Light.Bill Logo" style={{ width: '32px', height: '32px', objectFit: 'contain' }} />
          <div className="sidebar-brand-text">
            <h1 style={{ fontSize: '15px', fontWeight: 800, margin: 0 }}>Light.Bill</h1>
            <span style={{ fontSize: '11px' }}>Portal Reseller</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section">
            <div className="sidebar-section-title">Menu Reseller</div>
            {RESELLER_NAV_ITEMS.map(item => {
              const targetHref = `/t/${tenantSlug}/reseller${item.href}`;
              const isActive = pathname === targetHref;
              return (
                <button
                  key={item.href}
                  className={`sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    router.push(targetHref);
                    setSidebarOpen(false);
                  }}
                  style={{ display: 'flex', alignItems: 'center', width: '100%' }}
                >
                  <span>{item.icon}</span>
                  <span style={{ flex: 1, textAlign: 'left', marginLeft: '8px' }}>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-avatar">{user.name?.charAt(0)?.toUpperCase()}</div>
          <div className="sidebar-user-info">
            <div className="name" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100px' }}>{user.name}</div>
            <div className="role" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100px' }}>Mitra (Reseller)</div>
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={handleLogout} title="Logout">🚪</button>
        </div>
      </aside>

      <div className="main-content">
        <header className="main-header">
          <div className="flex items-center gap-8">
            <button className="mobile-menu-btn" onClick={() => setSidebarOpen(true)}>☰</button>
            <h2>{getPageTitle()}</h2>
          </div>
          <div className="main-header-actions" style={{ gap: '16px' }}>
            <ThemeSwitcher />
            <span className="text-sm text-muted">🟢 Reseller</span>
          </div>
        </header>
        <main className="page-content">
          {children}
        </main>
      </div>
    </div>
  );
}
