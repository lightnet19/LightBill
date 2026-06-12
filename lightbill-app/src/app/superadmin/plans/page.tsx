'use client';
import { PLANS, getPlanById } from '@/lib/plans';
import { formatRupiah } from '@/lib/api';

export default function PlatformPlansPage() {
  return (
    <div className="space-y-24 animate-in">
      <div className="info-panel">
        <h4 style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--primary)' }}>
          ℹ️ Arsitektur Paket Langganan SaaS
        </h4>
        <p style={{ fontSize: '13px', marginTop: '6px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
          Paket di bawah ini dikonfigurasi secara statis di dalam sistem demi menjamin integritas runtime dan isolasi tier yang aman. 
          Sebagai Super Admin, Anda dapat memberikan <strong>Custom Limits / Kuota Khusus</strong> kepada masing-masing tenant secara individu 
          (misal: menaikkan kuota pelanggan untuk ISP tertentu) melalui halaman Kelola Tenant tanpa mengganggu presets global ini.
        </p>
      </div>

      <div className="grid grid-cols-4 gap-20 md:grid-cols-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '20px' }}>
        {PLANS.map(p => {
          const isTrial = p.id === 'trial';
          const isStarter = p.id === 'starter';
          const isPro = p.id === 'pro';
          const isEnterprise = p.id === 'enterprise';

          const cardTheme = isTrial 
            ? 'var(--clr-border)' 
            : isStarter 
            ? 'var(--clr-success)' 
            : isPro 
            ? 'var(--clr-primary)' 
            : 'var(--clr-warning)';

          return (
            <div key={p.id} className="card relative overflow-hidden" style={{ borderTop: `4px solid hsl(${cardTheme})`, padding: '24px' }}>
              <div className="space-y-12">
                <span className={`badge ${isTrial ? 'badge-draft' : isStarter ? 'badge-active' : isPro ? 'badge-terbit' : 'badge-isolir'}`}>
                  {p.id.toUpperCase()}
                </span>
                <h3 style={{ fontSize: '20px', fontWeight: 800, marginTop: '8px' }}>{p.name}</h3>
                
                <div style={{ margin: '16px 0' }}>
                  <span style={{ fontSize: '28px', fontWeight: 900 }}>
                    {p.price === 0 ? 'Gratis' : formatRupiah(p.price)}
                  </span>
                  {p.price > 0 && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}> / bulan</span>}
                </div>

                <div className="divider" style={{ margin: '12px 0' }} />

                <div className="space-y-8" style={{ fontSize: '13px' }}>
                  <div className="flex justify-between">
                    <span className="text-muted">Maks. Pelanggan:</span>
                    <strong className="font-semibold">{p.maxCustomers.toLocaleString('id-ID')}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Maks. Router:</span>
                    <strong className="font-semibold">{p.maxRouters}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Maks. Staf:</span>
                    <strong className="font-semibold">{p.maxStaff}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Trial Uji Coba:</span>
                    <strong className="font-semibold">{p.trialDays > 0 ? `${p.trialDays} Hari` : 'Tidak Ada'}</strong>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="card-header" style={{ background: 'transparent', padding: '0 0 16px 0' }}>
          <h3>📋 Ringkasan Aturan Fitur Tier</h3>
        </div>
        <div className="card-body" style={{ padding: '16px 0 0 0' }}>
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nama Tier</th>
                  <th>Limit Pelanggan</th>
                  <th>Limit Router</th>
                  <th>Limit Staf</th>
                  <th>Harga Tagihan</th>
                  <th>Akses Fitur Utama</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-bold">Trial (14 Hari)</td>
                  <td>15</td>
                  <td>1</td>
                  <td>2</td>
                  <td>Rp 0</td>
                  <td>Basic dashboard, PPPoE Management, isolir manual, 1 router MikroTik</td>
                </tr>
                <tr>
                  <td className="font-bold text-success">Starter Plan</td>
                  <td>150</td>
                  <td>3</td>
                  <td>5</td>
                  <td>Rp 150.000 / bln</td>
                  <td>Multi-channel notification (WA/Telegram), auto isolir, invoicing, finance, helpdesk tickets</td>
                </tr>
                <tr>
                  <td className="font-bold text-primary-clr">Pro Plan</td>
                  <td>500</td>
                  <td>10</td>
                  <td>15</td>
                  <td>Rp 300.000 / bln</td>
                  <td>ZTP OLT Auto Configuration, real-time bandwidth graphs, full reseller portal & API</td>
                </tr>
                <tr>
                  <td className="font-bold text-warning">Enterprise Plan</td>
                  <td>5.000</td>
                  <td>50</td>
                  <td>100</td>
                  <td>Rp 750.000 / bln</td>
                  <td>Multi-OLT controller, automated DB backup, WhatsApp Blast engine, Dedicated custom bridge</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
