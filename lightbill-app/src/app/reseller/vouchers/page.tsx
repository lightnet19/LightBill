'use client';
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
import { zoned } from '@/lib/isp-zone';

interface Voucher {
  id: string;
  username: string;
  password: string;
  status: string;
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

      // Set defaults for purchase form
      if (data.routers.length > 0) {
        setPurchaseForm(prev => ({ ...prev, routerId: data.routers[0].id }));
      }
      if (data.hotspotPackages.length > 0) {
        setPurchaseForm(prev => ({ ...prev, packageId: data.hotspotPackages[0].id }));
      }
    } catch {
      setError('Kesalahan koneksi internet.');
    } finally {
      setLoading(false);
    }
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
        alert('Gagal mendownload data voucher.');
      }
    } catch {
      alert('Kesalahan koneksi saat mendownload.');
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
          <span>Kembali ke Dashboard</span>
        </button>
        <button className="btn btn-primary flex items-center gap-2" onClick={() => setShowPurchaseModal(true)}>
          <Plus style={{ width: '18px', height: '18px' }} />
          <span>Beli Batch Voucher Baru</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error flex items-start gap-2">
          <AlertCircle className="shrink-0" style={{ width: '18px', height: '18px' }} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success flex items-start gap-2">
          <CheckCircle className="shrink-0" style={{ width: '18px', height: '18px', color: 'var(--success)' }} />
          <span>{success}</span>
        </div>
      )}

      {/* Main List */}
      <div className="card" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
        <div className="flex justify-between items-center flex-wrap gap-3 mb-4 pb-3" style={{ borderBottom: '1px solid var(--glass-border)' }}>
          <h3 className="text-lg font-bold flex items-center gap-2 mb-0">
            <Ticket style={{ width: '18px', height: '18px', color: 'var(--primary-clr)' }} />
            <span>Koleksi Voucher Batch Anda</span>
          </h3>
          <div className="relative" style={{ width: '250px' }}>
            <span className="absolute" style={{ left: '12px', top: '10px', color: 'var(--text-muted)' }}><Search style={{ width: '14px', height: '14px' }} /></span>
            <input
              type="text"
              className="form-input py-1.5 pl-8 text-xs"
              placeholder="Cari nama batch / profile..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="text-center py-10">
            <div className="spinner mb-3" style={{ margin: '0 auto' }}></div>
            <p className="text-muted text-sm">Memuat data batch...</p>
          </div>
        ) : filteredBatches.length === 0 ? (
          <div className="text-center py-10">
            <p className="text-muted mb-4">Tidak ada voucher batch yang ditemukan.</p>
            <button className="btn btn-secondary btn-sm" onClick={() => setShowPurchaseModal(true)}>Mulai Beli Voucher</button>
          </div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Nama Batch</th>
                  <th>Paket Hotspot</th>
                  <th>Jumlah (Qty)</th>
                  <th>Harga Satuan</th>
                  <th>Tanggal Pembelian</th>
                  <th className="text-right">Aksi</th>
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
                      <strong className="text-sm">{batch.qty} pcs</strong>
                      {!!batch.routerPending && <div className="text-xs text-warning">{batch.routerPending} belum masuk router</div>}
                    </td>
                    <td>Rp {batch.price.toLocaleString('id-ID')}</td>
                    <td className="text-xs text-muted">
                      {new Date(batch.createdAt).toLocaleDateString('id-ID', zoned({
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      }))}
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-2">
                        <button 
                          className="btn btn-secondary btn-sm flex items-center gap-1.5"
                          onClick={() => viewBatchDetails(batch.id)}
                          title="Lihat Detail Voucher"
                        >
                          <Eye style={{ width: '14px', height: '14px' }} />
                          <span>Lihat</span>
                        </button>
                        <button 
                          className="btn btn-secondary btn-sm flex items-center gap-1.5"
                          onClick={() => handleDownloadDirect(batch)}
                          title="Download Berkas TXT"
                        >
                          <Download style={{ width: '14px', height: '14px' }} />
                          <span>TXT</span>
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
              <h3 className="text-lg font-bold mb-0">Beli Batch Voucher</h3>
              <button className="modal-close" onClick={() => setShowPurchaseModal(false)}>×</button>
            </div>
            
            <form onSubmit={handlePurchaseSubmit} className="modal-body flex flex-col gap-4">
              <FormError message={error} />
              <div className="form-group">
                <label className="form-label font-semibold">Pilih Router Tujuan</label>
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
                <label className="form-label font-semibold">Pilih Paket Hotspot</label>
                <select
                  className="form-input"
                  value={purchaseForm.packageId}
                  onChange={e => setPurchaseForm(prev => ({ ...prev, packageId: e.target.value }))}
                  required
                >
                  {packages.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} - Rp {p.price.toLocaleString('id-ID')} ({p.speed})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid-2 gap-4">
                <div className="form-group">
                  <label className="form-label font-semibold">Nama Batch Voucher</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Contoh: Batch-KiosSiti-1"
                    value={purchaseForm.name}
                    onChange={e => setPurchaseForm(prev => ({ ...prev, name: e.target.value }))}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label font-semibold">Jumlah Voucher (Qty)</label>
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
                <span className="text-xs font-semibold text-muted uppercase tracking-wider block mb-2">Kustomisasi Kode Voucher (Opsional)</span>
                
                <div className="grid-3 gap-2 mb-2">
                  <div>
                    <label className="text-xxs text-muted block mb-1">Mode Voucher</label>
                    <select
                      className="form-input py-1 text-xs"
                      value={purchaseForm.userMode}
                      onChange={e => setPurchaseForm(prev => ({ ...prev, userMode: e.target.value }))}
                    >
                      <option value="vc">Hanya Kode (User=Pass)</option>
                      <option value="up">User & Password Terpisah</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xxs text-muted block mb-1">Panjang Karakter</label>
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
                    <label className="text-xxs text-muted block mb-1">Jenis Karakter</label>
                    <select
                      className="form-input py-1 text-xs"
                      value={purchaseForm.charType}
                      onChange={e => setPurchaseForm(prev => ({ ...prev, charType: e.target.value }))}
                    >
                      <option value="mix">Campuran (Huruf+Angka)</option>
                      <option value="num">Hanya Angka</option>
                      <option value="upper">Hanya Huruf Besar</option>
                    </select>
                  </div>
                </div>

                <div className="form-group mb-0">
                  <label className="text-xxs text-muted block mb-1">Prefix Kode (Contoh: SITI-)</label>
                  <input
                    type="text"
                    className="form-input py-1 text-xs"
                    placeholder="Misal: SITI-"
                    value={purchaseForm.prefix}
                    onChange={e => setPurchaseForm(prev => ({ ...prev, prefix: e.target.value }))}
                  />
                </div>
              </div>

              {/* pricing summary */}
              <div className="p-4 rounded-md" style={{ backgroundColor: 'rgba(99, 102, 241, 0.05)', border: '1px dashed var(--primary-clr)' }}>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span>Harga Retail ({purchaseForm.qty} x Rp {selectedPkg?.price.toLocaleString('id-ID') || 0}):</span>
                  <span>Rp {retailPrice.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-center text-xs mb-2" style={{ color: 'var(--success)' }}>
                  <span>Diskon Komisi Reseller ({ratePercent(commissionRate)}%):</span>
                  <span>-Rp {netDiscount.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-center font-bold text-sm mb-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
                  <span>Total Harus Dibayar:</span>
                  <span style={{ color: 'var(--primary-clr)' }}>Rp {resellerPrice.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-center text-xxs text-muted">
                  <span>Saldo Reseller Anda:</span>
                  <span className={balance < resellerPrice ? 'text-danger font-bold' : ''}>
                    Rp {balance.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              <div className="flex gap-3 justify-end mt-3">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowPurchaseModal(false)}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={purchaseLoading || balance < resellerPrice || resellerPrice <= 0}
                >
                  {purchaseLoading ? 'Memproses...' : balance < resellerPrice ? 'Saldo Tidak Cukup' : 'Beli & Potong Saldo'}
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
                <h3 className="text-lg font-bold mb-0">Detail Batch: {selectedBatch?.name}</h3>
                <span className="text-xxs text-muted font-mono">{selectedBatch?.router.name} • {selectedBatch?.profileName}</span>
              </div>
              <button className="modal-close" onClick={() => setShowDetailsModal(false)}>×</button>
            </div>

            {detailsLoading ? (
              <div className="modal-body text-center py-10">
                <div className="spinner mb-3" style={{ margin: '0 auto' }}></div>
                <p className="text-muted text-sm">Mengambil detail voucher...</p>
              </div>
            ) : (
              <div className="modal-body flex flex-col gap-4">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted">Daftar Akun Voucher Hotspot ({selectedBatchVouchers.length} lembar)</span>
                  <button 
                    className="btn btn-secondary btn-sm flex items-center gap-1.5"
                    onClick={() => selectedBatch && downloadBatchTxt(selectedBatch, selectedBatchVouchers)}
                  >
                    <Download style={{ width: '14px', height: '14px' }} />
                    <span>Download TXT</span>
                  </button>
                </div>

                <div className="card" style={{ padding: '0', maxHeight: '350px', overflowY: 'auto', border: '1px solid var(--glass-border)' }}>
                  <table style={{ margin: 0 }}>
                    <thead style={{ position: 'sticky', top: 0, background: 'var(--card-bg)', zIndex: 1 }}>
                      <tr>
                        <th>Username / Kode</th>
                        <th>Password</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBatchVouchers.map(v => (
                        <tr key={v.id}>
                          <td className="font-mono text-sm text-primary font-bold">{v.username}</td>
                          <td className="font-mono text-sm">{v.password}</td>
                          <td>
                            <span className={`badge ${v.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>
                              {v.status === 'active' ? 'Aktif (Belum pakai)' : 'Sudah Terpakai'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end mt-3">
                  <button className="btn btn-secondary" onClick={() => setShowDetailsModal(false)}>
                    Tutup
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
