'use client';
import { useLanguage } from '@/components/LanguageProvider';
import { useEffect, useState, useEffectEvent } from 'react';
import { afterEffect } from '@/lib/after-effect';
import { useRouter } from 'next/navigation';
import { 
  Ticket, 
  Plus, 
  Download, 
  Eye, 
  ArrowLeft, 
  Search,
  CheckCircle,
  AlertCircle
} from 'lucide-react';
import { apiFetch, hasSession } from '@/lib/api';
import FormError from '@/components/FormError';
import { ratePercent } from '@/lib/rate-percent';

interface Voucher {
  id: string;
  username: string;
  password: string;
  status: string;
  /** Set while the router has not received the voucher. */
  routerPending?: string | null;
}

interface VoucherBatch {
  id: string;
  name: string;
  profileName: string;
  price: number;
  qty: number;
  createdAt: string;
  package?: {
    name: string;
    speed: string;
  };
  router: {
    name: string;
  };
  _count: {
    vouchers: number;
  };
  /** Vouchers the router has not received yet. */
  routerPending?: number;
}

interface HotspotPackage {
  id: string;
  name: string;
  price: number;
  speed: string;
  profileName: string;
}

interface Router {
  id: string;
  name: string;
}
export default function ResellerVouchersPage() {
  const router = useRouter();
  const { t, money, date } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [batches, setBatches] = useState<VoucherBatch[]>([]);
  const [packages, setPackages] = useState<HotspotPackage[]>([]);
  const [routers, setRouters] = useState<Router[]>([]);
  const [balance, setBalance] = useState<number>(0);
  const [commissionRate, setCommissionRate] = useState<number>(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Search filter
  const [searchTerm, setSearchTerm] = useState('');

  // Purchase Modal State
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState({
    routerId: '',
    packageId: '',
    name: '',
    qty: 10,
    userMode: 'vc', // 'vc' (voucher) or 'up' (user/pass)
    userLength: 6,
    prefix: '',
    charType: 'mix',
    comment: ''
  });

  // Details Modal State
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<(VoucherBatch & { vouchers?: Voucher[] }) | null>(null);
  const [selectedBatchVouchers, setSelectedBatchVouchers] = useState<Voucher[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const fetchVouchersData = async () => {
    try {
      if (!hasSession()) {
        router.push('/login');
        return;
      }

      // Fetch dashboard to get balance & commission
      const dashRes = await apiFetch(`/api/reseller/dashboard`, {
        credentials: 'same-origin'
      });
      const dashData = await dashRes.json();
      if (dashRes.ok) {
        setBalance(dashData.mitra.balance);
        setCommissionRate(dashData.mitra.commissionRate);
      }

      const res = await apiFetch(`/api/reseller/purchase-voucher`, {
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat data voucher.');
        setLoading(false);
        return;
      }

      setBatches(data.batches);
      setPackages(data.hotspotPackages);
      setRouters(data.routers);

      // Defaults for the form. A reload after a purchase keeps what was chosen.
      const keep = (chosen: string, list: { id: string }[]) => (list.some((item) => item.id === chosen) ? chosen : list[0]?.id ?? '');
      setPurchaseForm(prev => ({ ...prev, routerId: keep(prev.routerId, data.routers), packageId: keep(prev.packageId, data.hotspotPackages) }));
    } catch {
      setError('Kesalahan koneksi internet.');
    } finally {
      setLoading(false);
    }
  };

  const openPurchase = () => {
    setError('');
    setSuccess('');
    setShowPurchaseModal(true);
  };

  const handlePurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setPurchaseLoading(true);

    try {
      const res = await apiFetch(`/api/reseller/purchase-voucher`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(purchaseForm)
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal melakukan pembelian.');
        setPurchaseLoading(false);
        return;
      }

      setSuccess(data.message || 'Pembelian voucher batch berhasil!');
      setShowPurchaseModal(false);
      
      // Reset form title and qty
      setPurchaseForm(prev => ({
        ...prev,
        name: '',
        qty: 10
      }));

      // Refresh data
      await fetchVouchersData();
    } catch {
      setError('Terjadi kesalahan jaringan.');
    } finally {
      setPurchaseLoading(false);
    }
  };

  const viewBatchDetails = async (batchId: string) => {
    setDetailsLoading(true);
    setShowDetailsModal(true);
    setError('');

    try {
      const res = await apiFetch(`/api/reseller/vouchers/${batchId}`, {
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memuat detail batch.');
        setShowDetailsModal(false);
        return;
      }

      setSelectedBatch(data.batch);
      setSelectedBatchVouchers(data.batch.vouchers || []);
    } catch {
      setError('Gagal memuat data detail.');
      setShowDetailsModal(false);
    } finally {
      setDetailsLoading(false);
    }
  };

  const downloadBatchTxt = (batch: VoucherBatch, vouchersList: Voucher[]) => {
    if (vouchersList.length === 0) return;
    
    // Create text file contents
    const textLines = vouchersList.map(v => 
      v.username === v.password ? v.username : `${v.username},${v.password}`
    );
    const text = textLines.join('\r\n');
    
    const element = document.createElement("a");
    const file = new Blob([text], {type: 'text/plain'});
    element.href = URL.createObjectURL(file);
    element.download = `Vouchers-${batch.name}-${batch.profileName}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const handleDownloadDirect = async (batch: VoucherBatch) => {
    try {
      const res = await apiFetch(`/api/reseller/vouchers/${batch.id}`, {
        credentials: 'same-origin'
      });
      const data = await res.json();
      if (res.ok && data.batch && data.batch.vouchers) {
        downloadBatchTxt(batch, data.batch.vouchers);
      } else {
        alert(t('Gagal mendownload data voucher.'));
      }
    } catch {
      alert(t('Kesalahan koneksi saat mendownload.'));
    }
  };

  // Find price details for selected package in form
  const selectedPkg = packages.find(p => p.id === purchaseForm.packageId);
  const retailPrice = selectedPkg ? selectedPkg.price * purchaseForm.qty : 0;
  const netDiscount = retailPrice * commissionRate;
  const resellerPrice = Math.round(retailPrice - netDiscount);

  // Filter batches
  const filteredBatches = batches.filter(b => 
    b.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    b.profileName.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const reloadOnRouter = useEffectEvent(() => {
    fetchVouchersData();
  });
  useEffect(() => afterEffect(reloadOnRouter), [router]);

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header Actions */}
      <div className="flex justify-between items-center flex-wrap gap-3">
        <button className="btn btn-secondary flex items-center gap-2" onClick={() => router.push('/reseller')}>
          <ArrowLeft style={{ width: '16px', height: '16px' }} />
          <span>{t('Kembali ke Dashboard')}</span>
        </button>
        <button className="btn btn-primary flex items-center gap-2" onClick={openPurchase}>
          <Plus style={{ width: '18px', height: '18px' }} />
          <span>{t('Beli Batch Voucher Baru')}</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-start gap-2">
          <AlertCircle className="shrink-0" style={{ width: '18px', height: '18px' }} />
          <span>{t(error)}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success flex items-start gap-2">
          <CheckCircle className="shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{t(success)}</span>
        </div>
      )}

      {/* Main List */}
      <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
        <div className="flex justify-between items-center flex-wrap gap-3 mb-4 pb-3" style={{ borderBottom: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold flex items-center gap-2 mb-0">
            <Ticket style={{ width: '18px', height: '18px', color: 'var(--primary-clr)' }} />
            <span>{t('Koleksi Voucher Batch Anda')}</span>
          </h3>
          <div className="relative" style={{ width: '250px' }}>
            <span className="absolute" style={{ left: '12px', top: '10px', color: 'var(--text-muted)' }}><Search style={{ width: '14px', height: '14px' }} /></span>
            <input
              type="text"
              className="form-input py-1.5 pl-8 text-xs"
              placeholder={t('Cari nama batch / profile...')}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="text-center py-10">
            <div className="spinner mb-3" style={{ margin: '0 auto' }}></div>
            <p className="text-muted text-sm">{t('Memuat data batch...')}</p>
          </div>
        ) : filteredBatches.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-muted mb-4">{t('Tidak ada voucher batch yang ditemukan.')}</p>
            <button className="btn btn-secondary btn-sm" onClick={openPurchase}>{t('Mulai Beli Voucher')}</button>
          </div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>{t('Nama Batch')}</th>
                  <th>{t('Paket Hotspot')}</th>
                  <th>{t('Jumlah (Qty)')}</th>
                  <th>{t('Harga Satuan')}</th>
                  <th>{t('Tanggal Pembelian')}</th>
                  <th className="text-right">{t('Aksi')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredBatches.map(batch => (
                  <tr key={batch.id}>
                    <td>
                      <div className="font-semibold text-sm">{batch.name}</div>
                      <div className="text-xxs text-muted font-mono">{batch.router.name} • {batch.profileName}</div>
                    </td>
                    <td>
                      <span className="badge badge-info text-xs">
                        {batch.package?.name || batch.profileName}
                      </span>
                    </td>
                    <td>
                      <strong className="text-sm">{batch.qty} {t('pcs')}</strong>
                      {!!batch.routerPending && <div className="text-xs text-warning">{t('{n} belum masuk router', { n: batch.routerPending })}</div>}
                    </td>
                    <td>{money(batch.price)}</td>
                    <td className="text-xs text-muted">
                      {date(batch.createdAt, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-2">
                        <button 
                          className="btn btn-secondary btn-sm flex items-center gap-1.5"
                          onClick={() => viewBatchDetails(batch.id)}
                          title={t('Lihat Detail Voucher')}
                        >
                          <Eye style={{ width: '14px', height: '14px' }} />
                          <span>{t('Lihat')}</span>
                        </button>
                        <button 
                          className="btn btn-secondary btn-sm flex items-center gap-1.5"
                          onClick={() => handleDownloadDirect(batch)}
                          title={t('Download Berkas TXT')}
                        >
                          <Download style={{ width: '14px', height: '14px' }} />
                          <span>{t('TXT')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: PURCHASE VOUCHER BATCH */}
      {showPurchaseModal && (
        <div className="modal-overlay" style={{ zIndex: 1000 }}>
          <div className="modal" style={{ maxWidth: '550px' }}>
            <div className="modal-header">
              <h3 className="text-lg font-bold mb-0">{t('Beli Batch Voucher')}</h3>
              <button className="modal-close" onClick={() => setShowPurchaseModal(false)}>×</button>
            </div>
            
            <form onSubmit={handlePurchaseSubmit} className="modal-body flex flex-col gap-4">
              <FormError message={t(error)} />
              <div className="form-group">
                <label className="form-label font-semibold">{t('Pilih Router Tujuan')}</label>
                <select
                  className="form-input"
                  value={purchaseForm.routerId}
                  onChange={e => setPurchaseForm(prev => ({ ...prev, routerId: e.target.value }))}
                  required
                >
                  {routers.map(r => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label font-semibold">{t('Pilih Paket Hotspot')}</label>
                <select
                  className="form-input"
                  value={purchaseForm.packageId}
                  onChange={e => setPurchaseForm(prev => ({ ...prev, packageId: e.target.value }))}
                  required
                >
                  {packages.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} - {money(p.price)} ({p.speed})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid-2 gap-4">
                <div className="form-group">
                  <label className="form-label font-semibold">{t('Nama Batch Voucher')}</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={t('Contoh: Batch-KiosSiti-1')}
                    value={purchaseForm.name}
                    onChange={e => setPurchaseForm(prev => ({ ...prev, name: e.target.value }))}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label font-semibold">{t('Jumlah Voucher (Qty)')}</label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    className="form-input"
                    value={purchaseForm.qty}
                    onChange={e => setPurchaseForm(prev => ({ ...prev, qty: parseInt(e.target.value) || 0 }))}
                    required
                  />
                </div>
              </div>

              {/* Advanced collapse toggle */}
              <div className="p-3 rounded-md" style={{ backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)' }}>
                <span className="text-xs font-semibold text-muted uppercase tracking-wider block mb-2">{t('Kustomisasi Kode Voucher (Opsional)')}</span>
                
                <div className="grid-3 gap-2 mb-2">
                  <div>
                    <label className="text-xxs text-muted block mb-1">{t('Mode Voucher')}</label>
                    <select
                      className="form-input py-1 text-xs"
                      value={purchaseForm.userMode}
                      onChange={e => setPurchaseForm(prev => ({ ...prev, userMode: e.target.value }))}
                    >
                      <option value="vc">{t('Hanya Kode (User=Pass)')}</option>
                      <option value="up">{t('User & Password Terpisah')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xxs text-muted block mb-1">{t('Panjang Karakter')}</label>
                    <input
                      type="number"
                      min="4"
                      max="12"
                      className="form-input py-1 text-xs"
                      value={purchaseForm.userLength}
                      onChange={e => setPurchaseForm(prev => ({ ...prev, userLength: parseInt(e.target.value) || 6 }))}
                    />
                  </div>

                  <div>
                    <label className="text-xxs text-muted block mb-1">{t('Jenis Karakter')}</label>
                    <select
                      className="form-input py-1 text-xs"
                      value={purchaseForm.charType}
                      onChange={e => setPurchaseForm(prev => ({ ...prev, charType: e.target.value }))}
                    >
                      <option value="mix">{t('Campuran (Huruf+Angka)')}</option>
                      <option value="num">{t('Hanya Angka')}</option>
                      <option value="upper">{t('Hanya Huruf Besar')}</option>
                    </select>
                  </div>
                </div>

                <div className="form-group mb-0">
                  <label className="text-xxs text-muted block mb-1">{t('Prefix Kode (Contoh: SITI-)')}</label>
                  <input
                    type="text"
                    className="form-input py-1 text-xs"
                    placeholder={t('Misal: SITI-')}
                    value={purchaseForm.prefix}
                    onChange={e => setPurchaseForm(prev => ({ ...prev, prefix: e.target.value }))}
                  />
                </div>
              </div>

              {/* pricing summary */}
              <div className="p-4 rounded-md" style={{ backgroundColor: 'rgba(99, 102, 241, 0.05)', border: '1px dashed var(--primary-clr)' }}>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span>{t('Harga eceran')} ({purchaseForm.qty} x {money(selectedPkg?.price ?? 0)}):</span>
                  <span>{money(retailPrice)}</span>
                </div>
                <div className="flex justify-between items-center text-xs mb-2" style={{ color: 'var(--success)' }}>
                  <span>{t('Diskon komisi reseller ({rate}%):', { rate: ratePercent(commissionRate) })}</span>
                  <span>-{money(netDiscount)}</span>
                </div>
                <div className="flex justify-between items-center font-bold text-sm mb-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
                  <span>{t('Total Harus Dibayar:')}</span>
                  <span style={{ color: 'var(--primary-clr)' }}>{money(resellerPrice)}</span>
                </div>
                <div className="flex justify-between items-center text-xxs text-muted">
                  <span>{t('Saldo Reseller Anda:')}</span>
                  <span className={balance < resellerPrice ? 'text-danger font-bold' : ''}>
                    {money(balance)}
                  </span>
                </div>
              </div>

              <div className="flex gap-3 justify-end mt-3">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowPurchaseModal(false)}
                >
                  {t('Batal')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={purchaseLoading || balance < resellerPrice || resellerPrice <= 0}
                >
                  {t(purchaseLoading ? 'Memproses...' : balance < resellerPrice ? 'Saldo Tidak Cukup' : 'Beli & Potong Saldo')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: VOUCHER BATCH DETAILS */}
      {showDetailsModal && (
        <div className="modal-overlay" style={{ zIndex: 1000 }}>
          <div className="modal modal-lg">
            <div className="modal-header">
              <div>
                <h3 className="text-lg font-bold mb-0">{t('Detail batch:')} {selectedBatch?.name}</h3>
                <span className="text-xxs text-muted font-mono">{selectedBatch?.router.name} • {selectedBatch?.profileName}</span>
              </div>
              <button className="modal-close" onClick={() => setShowDetailsModal(false)}>×</button>
            </div>

            {detailsLoading ? (
              <div className="modal-body text-center py-10">
                <div className="spinner mb-3" style={{ margin: '0 auto' }}></div>
                <p className="text-muted text-sm">{t('Mengambil detail voucher...')}</p>
              </div>
            ) : (
              <div className="modal-body flex flex-col gap-4">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted">{t('Daftar akun voucher hotspot ({n} lembar)', { n: selectedBatchVouchers.length })}</span>
                  <button 
                    className="btn btn-secondary btn-sm flex items-center gap-1.5"
                    onClick={() => selectedBatch && downloadBatchTxt(selectedBatch, selectedBatchVouchers)}
                  >
                    <Download style={{ width: '14px', height: '14px' }} />
                    <span>{t('Download TXT')}</span>
                  </button>
                </div>

                <div className="card" style={{ padding: '0', maxHeight: '350px', overflowY: 'auto', border: '1px solid var(--glass-border)' }}>
                  <table style={{ margin: 0 }}>
                    <thead style={{ position: 'sticky', top: 0, background: 'var(--card-bg)', zIndex: 1 }}>
                      <tr>
                        <th>{t('Username / Kode')}</th>
                        <th>{t('Password')}</th>
                        <th>{t('Status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBatchVouchers.map(v => (
                        <tr key={v.id}>
                          <td className="font-mono text-sm text-primary font-bold">{v.username}</td>
                          <td className="font-mono text-sm">{v.password}</td>
                          <td>
                            <span className={`badge ${v.routerPending ? 'badge-warning' : v.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>
                              {t(v.routerPending ? 'Belum masuk router' : v.status === 'active' ? 'Aktif (Belum pakai)' : v.status === 'expired' ? 'Kedaluwarsa' : 'Sudah Terpakai')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end mt-3">
                  <button className="btn btn-secondary" onClick={() => setShowDetailsModal(false)}>
                    {t('Tutup')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
