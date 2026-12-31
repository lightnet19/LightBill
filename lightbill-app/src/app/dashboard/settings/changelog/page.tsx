'use client';

import { useLanguage } from '@/components/LanguageProvider';
import { useState, useEffect } from 'react';
import { apiFetch } from '@/lib/api';
import { 
  GitBranch, 
  PlusCircle, 
  Edit3, 
  CheckCircle2, 
  AlertTriangle, 
  Trash2, 
  ShieldAlert, 
  Info,
  Calendar,
  Sparkles
} from 'lucide-react';

interface ChangelogVersion {
  version: string;
  date: string;
  added: string[];
  changed: string[];
  fixed: string[];
  deprecated: string[];
  removed: string[];
  security: string[];
  breaking?: string[];
}

export default function ChangelogPage() {
  const { t } = useLanguage();
  const [versions, setVersions] = useState<ChangelogVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function fetchChangelog() {
      try {
        const res = await apiFetch('/api/changelog');
        if (res.ok) {
          const data = await res.json();
          setVersions(data.versions || []);
        } else {
          setError('Gagal memuat data changelog.');
        }
      } catch (err) {
        console.error('Error fetching changelog:', err);
        setError('Koneksi ke server terputus.');
      } finally {
        setLoading(false);
      }
    }
    fetchChangelog();
  }, []);

  const getSectionIcon = (section: string) => {
    switch (section) {
      case 'added':
        return <PlusCircle size={16} style={{ color: 'var(--success)' }} />;
      case 'changed':
        return <Edit3 size={16} style={{ color: '#3b82f6' }} />;
      case 'fixed':
        return <CheckCircle2 size={16} style={{ color: '#10b981' }} />;
      case 'deprecated':
        return <AlertTriangle size={16} style={{ color: '#f59e0b' }} />;
      case 'removed':
        return <Trash2 size={16} style={{ color: '#ef4444' }} />;
      case 'security':
        return <ShieldAlert size={16} style={{ color: '#ec4899' }} />;
      case 'breaking':
        return <AlertTriangle size={16} style={{ color: '#f97316' }} />;
      default:
        return <Info size={16} style={{ color: 'var(--text-muted)' }} />;
    }
  };

  const getSectionBadgeStyle = (section: string) => {
    switch (section) {
      case 'added':
        return { background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.2)' };
      case 'changed':
        return { background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6', border: '1px solid rgba(59, 130, 246, 0.2)' };
      case 'fixed':
        return { background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.2)' };
      case 'deprecated':
        return { background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.2)' };
      case 'removed':
        return { background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.2)' };
      case 'security':
        return { background: 'rgba(236, 72, 153, 0.1)', color: '#ec4899', border: '1px solid rgba(236, 72, 153, 0.2)' };
      case 'breaking':
        return { background: 'rgba(249, 115, 22, 0.12)', color: '#f97316', border: '1px solid rgba(249, 115, 22, 0.3)' };
      default:
        return { background: 'rgba(255, 255, 255, 0.05)', color: 'var(--text-muted)', border: '1px solid rgba(255, 255, 255, 0.1)' };
    }
  };

  return (
    <div className="space-y-6" style={{ maxWidth: 800, margin: '0 auto' }}>
      
      {/* Page Header */}
      <div className="section-header">
        <div>
          <h3 className="flex items-center gap-2">
            <GitBranch size={20} style={{ color: 'var(--primary)' }} /> 
            {t('Version History & Changelog')}
          </h3>
          <p>
            {t('Pantau riwayat pembaruan fitur, perbaikan sistem, dan evolusi platform Light.Bill.')}
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error animate-fade-in">⚠️ {t(error)}</div>}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="card animate-pulse space-y-4" style={{ padding: '24px' }}>
              <div style={{ height: '24px', width: '200px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px' }} />
              <div style={{ height: '16px', width: '120px', background: 'rgba(255,255,255,0.03)', borderRadius: '4px' }} />
              <div className="space-y-2">
                <div style={{ height: '14px', width: '100%', background: 'rgba(255,255,255,0.02)', borderRadius: '4px' }} />
                <div style={{ height: '14px', width: '90%', background: 'rgba(255,255,255,0.02)', borderRadius: '4px' }} />
              </div>
            </div>
          ))}
        </div>
      ) : versions.length === 0 ? (
        <div className="card text-center text-muted" style={{ padding: '40px' }}>
          {t('Belum ada catatan versi terdaftar.')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {versions.map((ver, idx) => {
            const hasChanges = 
              ver.added.length > 0 || 
              ver.changed.length > 0 || 
              ver.fixed.length > 0 || 
              ver.deprecated.length > 0 || 
              ver.removed.length > 0 || 
              ver.security.length > 0 ||
              (ver.breaking?.length ?? 0) > 0;

            return (
              <div 
                key={ver.version} 
                className="card" 
                style={{ 
                  padding: '24px', 
                  position: 'relative',
                  borderLeft: idx === 0 ? '4px solid var(--primary)' : '1px solid var(--border-color)',
                  background: idx === 0 ? 'rgba(255, 255, 255, 0.01)' : 'var(--card-bg)'
                }}
              >
                {/* Newer release badge */}
                {idx === 0 && (
                  <div style={{
                    position: 'absolute',
                    top: '24px',
                    right: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    borderRadius: '12px',
                    background: 'rgba(59, 130, 246, 0.1)',
                    border: '1px solid rgba(59, 130, 246, 0.2)',
                    color: '#3b82f6',
                    fontSize: '10px',
                    fontWeight: 700
                  }}>
                    <Sparkles size={10} />
                    {t('Versi Terbaru')}
                  </div>
                )}

                {/* Title info */}
                <div className="space-y-2">
                  <h4 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--foreground)' }}>
                    v{ver.version}
                  </h4>
                  <div style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '6px', 
                    fontSize: '12px', 
                    color: 'var(--text-muted)' 
                  }}>
                    <Calendar size={12} />
                    <span>{t('Dirilis pada {date}', { date: ver.date })}</span>
                  </div>
                </div>

                {/* Version Content */}
                {hasChanges ? (
                  <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {(['breaking', 'security', 'added', 'changed', 'fixed', 'deprecated', 'removed'] as const).map((section) => {
                      const items = ver[section];
                      if (!items || items.length === 0) return null;

                      return (
                        <div key={section} className="space-y-2">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span 
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 8px',
                                borderRadius: '4px',
                                fontSize: '10px',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                ...getSectionBadgeStyle(section)
                              }}
                            >
                              {getSectionIcon(section)}
                              {section === 'breaking' ? 'perlu tindakan saat upgrade' : section}
                            </span>
                          </div>
                          
                          <ul style={{ 
                            margin: 0, 
                            paddingLeft: '20px', 
                            listStyleType: 'disc', 
                            fontSize: '13px', 
                            lineHeight: '1.6',
                            color: 'var(--text-secondary)'
                          }}>
                            {items.map((item, i) => (
                              <li key={i} style={{ marginBottom: '4px' }}>
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ margin: '16px 0 0 0', fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    {t('Tidak ada log detail untuk versi ini.')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
