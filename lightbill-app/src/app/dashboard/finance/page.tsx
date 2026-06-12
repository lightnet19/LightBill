'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import Link from 'next/link';

interface FinancialSummary {
  invoiceIncome: number;
  hotspotIncome: number;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
}

interface MonthlyChartItem {
  name: string;
  income: number;
  expense: number;
  profit: number;
}

interface CategoryBreakdownItem {
  name: string;
  value: number;
}

interface RawIncome {
  source: string;
  name: string;
  amount: number;
  date: string;
}

interface RawExpense {
  category: string;
  description: string | null;
  amount: number;
  date: string;
}

export default function FinancePage() {
  const [loading, setLoading] = useState(true);

  // Financial metrics
  const [summary, setSummary] = useState<FinancialSummary>({
    invoiceIncome: 0,
    hotspotIncome: 0,
    totalIncome: 0,
    totalExpense: 0,
    netProfit: 0,
  });

  const [chartData, setChartData] = useState<MonthlyChartItem[]>([]);
  const [categoryBreakdown, setCategoryBreakdown] = useState<CategoryBreakdownItem[]>([]);
  const [incomesList, setIncomesList] = useState<RawIncome[]>([]);
  const [expensesList, setExpensesList] = useState<RawExpense[]>([]);

  // Expense creation form state
  const [expenseForm, setExpenseForm] = useState({
    action: 'create',
    id: '',
    category: 'Belanja Alat / Kabel',
    amount: '',
    description: '',
    date: new Date().toISOString().split('T')[0],
  });
  const [expenseActionLoading, setExpenseActionLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/finance');
      if (res.ok) {
        const data = await res.json();
        setSummary(data.summary);
        setChartData(data.chartData || []);
        setCategoryBreakdown(data.categoryBreakdown || []);
        setIncomesList(data.rawIncomes || []);
        setExpensesList(data.rawExpenses || []);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpenseActionLoading(true);
    try {
      const res = await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify(expenseForm),
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message);
        setExpenseForm({
          action: 'create',
          id: '',
          category: 'Belanja Alat / Kabel',
          amount: '',
          description: '',
          date: new Date().toISOString().split('T')[0],
        });
        await loadData();
      } else {
        alert(`Gagal: ${data.error}`);
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setExpenseActionLoading(false);
    }
  };

  const handleExpenseDelete = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus catatan pengeluaran ini?')) return;
    try {
      const res = await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', id }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message);
        await loadData();
      } else {
        alert(`Gagal: ${data.error}`);
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    }
  };

  // Export functions
  const exportToCSV = (type: 'incomes' | 'expenses') => {
    let csvContent = "data:text/csv;charset=utf-8,";
    
    if (type === 'incomes') {
      csvContent += "Sumber,Nama Pembayar,Jumlah (IDR),Tanggal\n";
      incomesList.forEach(item => {
        csvContent += `"${item.source}","${item.name}",${item.amount},"${new Date(item.date).toLocaleDateString('id-ID')}"\n`;
      });
    } else {
      csvContent += "Kategori,Keterangan,Jumlah (IDR),Tanggal\n";
      expensesList.forEach(item => {
        csvContent += `"${item.category}","${item.description || ''}",${item.amount},"${new Date(item.date).toLocaleDateString('id-ID')}"\n`;
      });
    }

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `laporan_${type}_light.bill_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(val);
  };

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Header & Page Title */}
      <div className="toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--foreground)' }}>💵 Pembukuan Kas & Laba Rugi</h2>
          <p className="text-sm text-muted" style={{ margin: '4px 0 0 0' }}>
            Pantau pertumbuhan pendapatan ISP, catat pengeluaran operasional, absorsi komisi mitra, dan ekspor laporan neraca laba-rugi secara dinamis.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <Link href="/dashboard/finance/laporan" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}>
            📊 Laporan Matrix & Analisis
          </Link>
          <button className="btn btn-ghost" onClick={loadData} disabled={loading}>🔄 Segarkan</button>
        </div>
      </div>

      {/* Financial Performance KPI Cards (Google Stitch Premium Style) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '20px' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--success)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📈</div>
          <div>
            <div className="text-xs text-muted">Total Pendapatan (Gross)</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--success)', marginTop: '2px' }}>{formatRupiah(summary.totalIncome)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--error)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(239, 68, 68, 0.15)', color: 'var(--error)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📉</div>
          <div>
            <div className="text-xs text-muted">Total Pengeluaran Operasional</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--error)', marginTop: '2px' }}>{formatRupiah(summary.totalExpense)}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px', borderLeft: '4px solid var(--primary)' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.15)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>⚖️</div>
          <div>
            <div className="text-xs text-muted">Laba Bersih (Net Profit)</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--foreground)', marginTop: '2px' }}>
              <span style={{ color: summary.netProfit >= 0 ? 'var(--success)' : 'var(--error)' }}>
                {formatRupiah(summary.netProfit)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Two Column Layout: Charts & Expenses CRUD */}
      <div style={{ display: 'grid', gridTemplateColumns: '7fr 5fr', gap: '24px' }}>
        
        {/* Monthly Profit/Loss Chart (Beautiful CSS Bar Chart Visualization) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800 }}>📊 Visualisasi Neraca Laba Rugi</h3>
          
          {chartData.length === 0 ? (
            <div className="text-center text-muted" style={{ padding: '60px 0' }}>Belum ada data transaksi yang tercatat untuk visualisasi grafik.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--glass-bg)', padding: '10px 16px', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ display: 'flex', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
                    <span style={{ display: 'inline-block', width: '10px', height: '10px', background: 'var(--success)', borderRadius: '2px' }}></span> Pendapatan
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
                    <span style={{ display: 'inline-block', width: '10px', height: '10px', background: 'var(--error)', borderRadius: '2px' }}></span> Pengeluaran
                  </div>
                </div>
              </div>

              {/* Bar visualization */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {chartData.map(item => {
                  const maxVal = Math.max(...chartData.map(d => Math.max(d.income, d.expense)));
                  const incomePct = maxVal > 0 ? (item.income / maxVal) * 100 : 0;
                  const expensePct = maxVal > 0 ? (item.expense / maxVal) * 100 : 0;

                  return (
                    <div key={item.name} style={{ display: 'grid', gridTemplateColumns: '80px 1fr', alignItems: 'center', gap: '12px' }}>
                      <div className="text-xs font-bold">{item.name}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ flex: 1, background: 'rgba(255,255,255,0.05)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ background: 'var(--success)', width: `${incomePct}%`, height: '100%', borderRadius: '4px' }}></div>
                          </div>
                          <span className="text-xs text-muted" style={{ minWidth: '70px', textAlign: 'right' }}>{formatRupiah(item.income)}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ flex: 1, background: 'rgba(255,255,255,0.05)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ background: 'var(--error)', width: `${expensePct}%`, height: '100%', borderRadius: '4px' }}></div>
                          </div>
                          <span className="text-xs text-muted" style={{ minWidth: '70px', textAlign: 'right' }}>{formatRupiah(item.expense)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Expenses CRUD Form */}
        <div className="card">
          <h3 style={{ margin: '0 0 16px 0', fontSize: '15px', fontWeight: 800 }}>➕ Catat Pengeluaran Operasional</h3>
          <form onSubmit={handleExpenseSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div className="form-group">
              <label className="form-label">Kategori Pengeluaran *</label>
              <select className="form-select" value={expenseForm.category} onChange={e => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                <option value="Belanja Alat / Kabel">🔌 Belanja Alat / Kabel Jaringan</option>
                <option value="Gaji Karyawan">👷 Gaji / Upah Karyawan</option>
                <option value="Sewa Tiang">🗼 Sewa Tiang Jaringan</option>
                <option value="Listrik / Internet">⚡ Listrik & Bandwidth ISP</option>
                <option value="Biaya Kantor">🏢 Biaya Operasional Kantor</option>
                <option value="Lainnya">📦 Lainnya / Lain-Lain</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Nominal Pengeluaran (IDR) *</label>
              <input className="form-input" type="number" placeholder="misal: 250000" value={expenseForm.amount} onChange={e => setExpenseForm({ ...expenseForm, amount: e.target.value })} required />
            </div>
            <div className="form-group">
              <label className="form-label">Tanggal Transaksi *</label>
              <input className="form-input" type="date" value={expenseForm.date} onChange={e => setExpenseForm({ ...expenseForm, date: e.target.value })} required />
            </div>
            <div className="form-group">
              <label className="form-label">Keterangan / Keterangan Tambahan</label>
              <textarea className="form-input" rows={3} placeholder="misal: Pembelian Patchcord FO 100 pcs untuk ODP Krajan" value={expenseForm.description} onChange={e => setExpenseForm({ ...expenseForm, description: e.target.value })} />
            </div>
            <button className="btn btn-primary" type="submit" disabled={expenseActionLoading} style={{ marginTop: '4px' }}>
              {expenseActionLoading ? 'Menyimpan...' : '✓ Simpan Transaksi'}
            </button>
          </form>
        </div>

      </div>

      {/* Two Column Layout: Inflow vs Outflow Tables */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
        
        {/* Inflow Ledger (Pemasukkan Buku Kas) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800 }}>📈 Buku Kas Masuk (Pemasukkan)</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => exportToCSV('incomes')}>📥 Ekspor CSV</button>
          </div>

          <div className="table-container" style={{ maxHeight: '350px', overflowY: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Sumber / Keterangan</th>
                  <th style={{ textAlign: 'right' }}>Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {incomesList.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="text-center text-muted" style={{ padding: '40px 0' }}>Belum ada pemasukkan terdaftar.</td>
                  </tr>
                ) : (
                  incomesList.map((inc, index) => (
                    <tr key={index}>
                      <td><code style={{ fontSize: '11px' }}>{new Date(inc.date).toLocaleDateString('id-ID')}</code></td>
                      <td>
                        <div style={{ fontWeight: 'bold' }}>👤 {inc.name}</div>
                        <span className="text-xs text-muted">🏷️ {inc.source}</span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--success)' }}>+{formatRupiah(inc.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Outflow Ledger (Pengeluaran Buku Kas) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800 }}>📉 Buku Kas Keluar (Pengeluaran)</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => exportToCSV('expenses')}>📥 Ekspor CSV</button>
          </div>

          <div className="table-container" style={{ maxHeight: '350px', overflowY: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Kategori / Deskripsi</th>
                  <th style={{ textAlign: 'right' }}>Jumlah</th>
                  <th style={{ textAlign: 'right' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {expensesList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center text-muted" style={{ padding: '40px 0' }}>Belum ada pengeluaran terdaftar.</td>
                  </tr>
                ) : (
                  expensesList.map((exp: any, index) => (
                    <tr key={exp.id || index}>
                      <td><code style={{ fontSize: '11px' }}>{new Date(exp.date).toLocaleDateString('id-ID')}</code></td>
                      <td>
                        <div style={{ fontWeight: 'bold' }}>📂 {exp.category}</div>
                        {exp.description && <span className="text-xs text-muted">📝 {exp.description}</span>}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold', color: 'var(--error)' }}>-{formatRupiah(exp.amount)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--error)' }} onClick={() => handleExpenseDelete(exp.id)}>✕</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>

    </div>
  );
}
