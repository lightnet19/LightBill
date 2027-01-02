'use client';
import { useStoredUser } from '@/lib/use-stored-user';
import Image from 'next/image';
import { useEffect, useState, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { logout } from '@/lib/api';
import BottomBar from '@/components/BottomBar';
import PhoneTables from '@/components/PhoneTables';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';

const RESELLER_NAV_ITEMS = [
  { href: '', label: 'Dashboard', icon: '📊' },
  { href: '/vouchers', label: 'Beli & Kelola Voucher', icon: '📶' },
  { href: '/deposit', label: 'Top-Up Saldo', icon: '💵' },
  { href: '/referral', label: 'Referral Link', icon: '🔗' },
];

export default function ResellerLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const { t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const storedUser = useStoredUser();
  const user = storedUser?.role === 'reseller' ? storedUser : null;

  useEffect(() => {
    if (storedUser === undefined) return; // not read yet
    if (!storedUser) router.push('/login');
    else if (storedUser.role !== 'reseller') router.push('/dashboard');
  }, [storedUser, router]);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  if (!user) return null;

  const getPageTitle = () => {
    const normalizedPath = pathname.replace('/reseller', '') || '';
    const item = RESELLER_NAV_ITEMS.find(i => i.href === normalizedPath);
    return t(item ? item.label : 'Portal Reseller');
  };

  return (
    <div className="app-layout">
      <PhoneTables />
      <div className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />
      
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Image src="/Logo Light.Net.png" alt="Light.Bill Logo" width={32} height={32} style={{ objectFit: 'contain' }} />
          <div className="sidebar-brand-text">
            <h1 style={{ fontSize: '15px', fontWeight: 800, margin: 0 }}>Light.Bill</h1>
            <span style={{ fontSize: '11px' }}>{t('Portal Reseller')}</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section">
            <div className="sidebar-section-title">{t('Menu Reseller')}</div>
            {RESELLER_NAV_ITEMS.map(item => {
              const targetHref = `/reseller${item.href}`;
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
                  <span style={{ flex: 1, textAlign: 'left', marginLeft: '8px' }}>{t(item.label)}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-avatar">{user.name?.charAt(0)?.toUpperCase()}</div>
          <div className="sidebar-user-info">
            <div className="name" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100px' }}>{user.name}</div>
            <div className="role" style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100px' }}>{t('Mitra (Reseller)')}</div>
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={handleLogout} title={t('Keluar')}>🚪</button>
        </div>
      </aside>

      <div className="main-content">
        <header className="main-header">
          <div className="flex items-center gap-2">
            <button className="mobile-menu-btn" onClick={() => setSidebarOpen(true)}>☰</button>
            <h2>{getPageTitle()}</h2>
          </div>
          <div className="main-header-actions" style={{ gap: '16px' }}>
            <LanguageSwitcher />
            <ThemeSwitcher />
            <span className="text-sm text-muted">🟢 Reseller</span>
          </div>
        </header>
        <main className="page-content">
          {children}
        </main>
      </div>
      <BottomBar items={[
        { label: 'Beranda', icon: '🏠', active: pathname === '/reseller', onClick: () => router.push('/reseller') },
        { label: 'Top-Up', icon: '💵', active: pathname === '/reseller/deposit', onClick: () => router.push('/reseller/deposit') },
        { label: 'Voucher', icon: '📶', main: true, active: pathname === '/reseller/vouchers', onClick: () => router.push('/reseller/vouchers') },
        { label: 'Referral', icon: '🔗', active: pathname === '/reseller/referral', onClick: () => router.push('/reseller/referral') },
        { label: 'Menu', icon: '☰', onClick: () => setSidebarOpen(true) },
      ]} />
    </div>
  );
}
