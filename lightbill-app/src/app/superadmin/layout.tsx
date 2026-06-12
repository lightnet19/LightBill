'use client';
import { useEffect, useState, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { getUser } from '@/lib/api';
import ThemeSwitcher from '@/components/ThemeSwitcher';

const NAV_ITEMS = [
  { href: '/superadmin', label: 'Dashboard Overview', icon: '📊' },
  { href: '/superadmin/tenants', label: 'Kelola Tenant / ISP', icon: '🏢' },
  { href: '/superadmin/plans', label: 'Paket Layanan SaaS', icon: '💎' },
  { href: '/superadmin/announcements', label: 'Pengumuman Platform', icon: '📢' },
  { href: '/superadmin/logs', label: 'Audit Log Platform', icon: '📜' },
];

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<Record<string, any> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const u = getUser();
    if (!u || !u.isPlatformAdmin) {
      router.push('/');
      return;
    }
    setUser(u);
  }, [router]);

  const handleLogout = () => {
    localStorage.removeItem('lnb_token');
    localStorage.removeItem('lnb_user');
    router.push('/');
  };

  if (!user) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  const pageTitle = NAV_ITEMS.find(item => pathname === item.href)?.label || 'Super Admin Platform';

  return (
    <div className="app-layout">
      <div className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="sidebar-brand-icon">👑</div>
          <div className="sidebar-brand-text">
            <h1 style={{ fontSize: '15px', fontWeight: 800, margin: 0 }}>Light.Bill SaaS</h1>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Super Admin Console</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          <div className="sidebar-section">
            <div className="sidebar-section-title">Platform Management</div>
            {NAV_ITEMS.map(item => {
              const isActive = pathname === item.href || (item.href !== '/superadmin' && pathname.startsWith(item.href));
              return (
                <button
                  key={item.href}
                  className={`sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={() => { router.push(item.href); setSidebarOpen(false); }}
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
          <div className="sidebar-avatar" style={{ background: 'linear-gradient(135deg, #f59e0b, #ef4444)' }}>
            SA
          </div>
          <div className="sidebar-user-info">
            <div className="name">{user.name}</div>
            <div className="role">Platform Admin</div>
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
            <span className="badge badge-danger">👑 Super Admin</span>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
